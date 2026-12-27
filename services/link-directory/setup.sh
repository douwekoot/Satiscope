#!/usr/bin/env bash
# Puts the link directory online in its own Google Cloud project, for Cloud Shell. Safe to run again: it also updates.
#   bash setup.sh         set up or update, check every limit, then ask before it opens to the internet
#   bash setup.sh check   only the checks
#   bash setup.sh close   take it off the internet (links then use the address they were made with)
# It stops at the first thing that is not right. Nothing is public before the spend cap and all limits are confirmed.
set -euo pipefail
cd "$(dirname "$0")"

NAME=satiscope-links            # the project's name and the service's name
REGION=europe-west4
MAX_CAP=5                       # refuse a spend cap above this, in the currency of the billing account
CLOUD_RUN=services/152E-C115-5142 # Google's id for Cloud Run in budgets
MODE=${1:-setup}

step() { printf '\n== %s\n' "$*"; }
ok() { printf '   OK  %s\n' "$*"; }
stop() { printf '\n   STOP  %s\n   Nothing after this point was done.\n' "$*" >&2; exit 1; }
# Google needs a moment before a new setting works everywhere.
again() { local i; for i in $(seq 1 "$1"); do "${@:2}" && return 0; sleep "${WAIT:-10}"; done; return 1; }

case $MODE in setup|check|close) ;; *) stop "Unknown option: $MODE" ;; esac

step 'Project'
P=$(gcloud projects list --filter="name=$NAME AND lifecycleState=ACTIVE" --format='value(projectId)')
[ -n "$P" ] || stop "There is no project named $NAME."
[ "$(wc -l <<<"$P")" = 1 ] || stop "There is more than one project named $NAME."
NUM=$(gcloud projects describe "$P" --format='value(projectNumber)')
SA=link-directory@$P.iam.gserviceaccount.com
g() { gcloud "$@" --project="$P" --quiet; }
api() { curl -sS -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "x-goog-user-project: $P" -H 'Content-Type: application/json' "$@"; }
ok "$P"

if [ "$MODE" = close ]; then
    g run services update "$NAME" --region="$REGION" --invoker-iam-check
    ok 'The service is closed. Run setup.sh again to open it.'
    exit 0
fi

if [ "$MODE" = setup ]; then
    step 'Google services this uses'
    g services enable cloudbilling.googleapis.com billingbudgets.googleapis.com run.googleapis.com storage.googleapis.com \
        firestore.googleapis.com firebaserules.googleapis.com iam.googleapis.com logging.googleapis.com
    ok 'On'
fi

check_cap() {
    local account budgets cap
    account=$(g billing projects describe "$P" --format='value(billingAccountName)')
    [ -n "$account" ] || stop 'Billing is not linked to this project.'
    budgets=
    read_budgets() { budgets=$(api "https://billingbudgets.googleapis.com/v1/$account/budgets?pageSize=1000") && jq -e '.error | not' <<<"$budgets" >/dev/null; }
    again 12 read_budgets || stop "The budgets cannot be read: $(jq -r '.error.message // "no answer"' <<<"$budgets")"
    cap=$(jq -r --arg n "projects/$NUM" --arg i "projects/$P" --arg s "$CLOUD_RUN" '[.budgets[]? | select(.spendCap
        and (.budgetFilter.projects | length == 1 and (.[0] == $n or .[0] == $i)) and .budgetFilter.services == [$s])][0] // empty
        | [.spendCap.outputState, (.amount.specifiedAmount.units // "0"), .amount.specifiedAmount.currencyCode] | join(" ")' <<<"$budgets")
    [ -n "$cap" ] || stop "There is no spend cap on Cloud Run for only this project. An alert budget is not enough."
    read -r state units currency <<<"$cap"
    [ "$state" = CONFIGURED ] || stop "The spend cap is not active. Its state is $state."
    [ "$units" -ge 1 ] && [ "$units" -le "$MAX_CAP" ] || stop "The spend cap is $units $currency. It must be 1 to $MAX_CAP."
    ok "Active: Cloud Run stops at $units $currency a month"
}
step 'Spend cap'
check_cap

if [ "$MODE" = setup ]; then
    step 'Database'
    g firestore databases describe --database='(default)' >/dev/null 2>&1 \
        || g firestore databases create --database='(default)' --location="$REGION" --type=firestore-native --edition=standard >/dev/null
    g firestore fields ttls update expireAt --collection-group=links --enable-ttl --async >/dev/null 2>&1 || true # checked below
    rules=$(jq -n --rawfile r firestore.rules '{source: {files: [{name: "firestore.rules", content: $r}]}}')
    set_rules() {
        local set rel="projects/$P/releases/cloud.firestore" body
        set=$(api -d "$rules" "https://firebaserules.googleapis.com/v1/projects/$P/rulesets" | jq -r '.name // empty')
        [ -n "$set" ] || return 1
        body=$(jq -n --arg n "$rel" --arg s "$set" '{name: $n, rulesetName: $s}')
        api -d "$body" "https://firebaserules.googleapis.com/v1/projects/$P/releases" | jq -e .rulesetName >/dev/null \
            || api -X PATCH -d "{\"release\": $body}" "https://firebaserules.googleapis.com/v1/$rel" | jq -e .rulesetName >/dev/null
    }
    again 6 set_rules || stop 'The database rules could not be set.'
    ok 'Made, with rules that refuse everyone but the service'

    step 'Account of the service'
    g iam service-accounts describe "$SA" >/dev/null 2>&1 || g iam service-accounts create link-directory --display-name='Link directory'
    bind() { g projects add-iam-policy-binding "$P" --member="serviceAccount:$SA" --role=roles/datastore.user --condition=None >/dev/null; }
    again 6 bind || stop 'The account did not get its role.'
    ok "$SA"

    step 'Request logs off (they hold addresses of visitors, and logs can cost money)'
    g logging sinks describe _Default --format=json | jq -e '.exclusions[]? | select(.name == "request-logs")' >/dev/null \
        || g logging sinks update _Default --add-exclusion='name=request-logs,filter=log_id("run.googleapis.com/requests")' >/dev/null
    ok 'Off'

    step 'Service, still closed to the internet'
    npm ci --omit=dev --no-fund --no-audit --ignore-scripts
    g beta run deploy "$NAME" --source=. --no-build --base-image=nodejs24 --region="$REGION" --service-account="$SA" \
        --no-allow-unauthenticated --invoker-iam-check --max=1 --max-instances=1 --min=0 --min-instances=0 \
        --cpu=1 --memory=512Mi --cpu-throttling --no-cpu-boost --concurrency=80 --timeout=15
fi

URL=$(g run services describe "$NAME" --region="$REGION" --format='value(status.url)')
PROBE=/v1/aaaaaaaaaaaaaaaaaaaaaa/aaaaaaaaaaaaaaaa # a link that does not exist

step 'Limits, as Google has them now'
s=$(g run services describe "$NAME" --region="$REGION" --format=json)
has() { jq -e --arg sa "$SA" "$1" <<<"$s" >/dev/null || stop "$2"; }
has '.metadata.annotations["run.googleapis.com/maxScale"] == "1"' 'The service may run more than one instance.'
has '.spec.template.metadata.annotations["autoscaling.knative.dev/maxScale"] == "1"' 'This version may run more than one instance.'
has '[.metadata.annotations["run.googleapis.com/minScale"], .spec.template.metadata.annotations["autoscaling.knative.dev/minScale"]] | all(. == null or . == "0")' 'An instance always runs, which costs money.'
has '.spec.template.metadata.annotations["run.googleapis.com/cpu-throttling"] != "false"' 'Billing is not per request.'
has '.spec.template.spec.containers | length == 1 and (.[0].resources.limits | (.cpu == "1" or .cpu == "1000m") and .memory == "512Mi")' 'The instance is not the small one.'
ok 'One small instance at most, billed per request'
has '.spec.template.spec.serviceAccountName == $sa' 'The service runs under another account.'
roles=$(g projects get-iam-policy "$P" --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)')
[ "$roles" = roles/datastore.user ] || stop "The account of the service has other roles: $roles"
[ -z "$(g iam service-accounts keys list --iam-account="$SA" --managed-by=user --format='value(name)')" ] || stop 'The account of the service has a key. Delete it.'
ok 'Its account can only use the database, and has no keys'
g firestore fields ttls list --collection-group=links --format=json | jq -e '.[] | select(.name | endswith("/expireAt")) | .ttlConfig.state | . == "ACTIVE" or . == "CREATING"' >/dev/null \
    || stop 'Old records are not deleted by themselves.'
ok 'Old records are deleted by themselves'
for m in GET PATCH; do
    code=$(curl -s -o /dev/null -w '%{http_code}' -X $m -H 'Content-Type: application/json' ${BODY:-} "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/links/probe")
    [ "$code" = 403 ] || stop "Strangers get answer $code from the database, not 403."
    BODY='-d {}'
done
ok 'The database refuses strangers'
g logging sinks describe _Default --format=json | jq -e '.exclusions[]? | select(.name == "request-logs" and .disabled != true)' >/dev/null || stop 'Request logs are on.'
ok 'No request logs'

open=$(jq -r '.metadata.annotations["run.googleapis.com/invoker-iam-disabled"] // "false"' <<<"$s")
if [ "$open" != true ]; then
    code=$(curl -s -o /dev/null -w '%{http_code}' "$URL$PROBE")
    [ "$code" = 403 ] || stop "The service should be closed, but answers $code."
    ok 'The service refuses strangers'
fi
# This answer needs the daily count: without it the service answers 500.
works() { [ "$(curl -s -H "Authorization: Bearer $(gcloud auth print-identity-token)" "$URL$PROBE")" = '{"gone":false}' ]; }
again 18 works || stop 'The service does not answer as it should.'
api "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/limits/read" | jq -e '.fields.used' >/dev/null || stop 'The daily limit is not being counted.'
ok 'The service works and counts its daily limit'

if [ "$open" != true ]; then
    [ "$MODE" = setup ] || { printf '\nAll limits are active. The service is still closed.\n'; exit 0; }
    printf '\nAll limits are active. Type  open  and press Enter to open the service to the internet: '
    read -r answer
    [ "$answer" = open ] || stop 'The service stays closed. Run this again when you want to open it.'
    check_cap
    g run services update "$NAME" --region="$REGION" --no-invoker-iam-check
fi

step 'From the internet'
public() { [ "$(curl -s "$URL$PROBE")" = '{"gone":false}' ]; }
sleep "${WAIT:-10}"
again 12 public || stop 'The service does not answer from the internet.'
ok 'It answers'
codes=$(for _ in $(seq 40); do curl -s -o /dev/null -w '%{http_code}\n' "$URL$PROBE"; done)
grep -q 429 <<<"$codes" || stop 'The limit per visitor does not work. Close the service with: bash setup.sh close'
ok 'Too many requests from one visitor are refused'

printf '\nDone. The address of the service, to send to Claude:\n\n   %s\n\n' "$URL"
