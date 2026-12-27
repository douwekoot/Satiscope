# Link directory

A small web service that remembers each host's current tunnel address, so friend links keep working when it changes.
How it works and what it stores: [`docs/sharing.md`](../../docs/sharing.md).

It runs on Google Cloud Run with Firestore, in a Google Cloud project of its own named `satiscope-links`, in `europe-west4`.

## Set up, update, close

Billing and the spend cap are set by hand first. The rest runs in Google Cloud Shell:

```sh
bash setup.sh         # set up or update, check every limit, then ask before it opens to the internet
bash setup.sh check   # only the checks
bash setup.sh close   # take it off the internet
```

The script stops when there is no active spend cap on Cloud Run for this project. An update closes the service until you open it again.

- Node.js 24. The source is deployed with its `node_modules`, so Google builds nothing (`--no-build`, a preview feature).
- `firestore.rules` closes the database to everyone but the service. The service has its own account, which can only use the database.
- `directory.js` is a copy of `src/directory.js`. A test fails when they differ.
- There are no secrets and no keys.

## Limits on cost

- **Spend cap:** 1 euro a month on Cloud Run. Google pauses the service until the next month. It counts list prices, so use inside the free tier counts too. It takes a few minutes to act.
- **One small instance** (1 CPU, 512 MB), billed per request, off when nobody uses it.
- **Daily limit** in `server.js` (`DAILY`), below Firestore's free 50,000 reads and 20,000 writes. The cap does not cover Firestore. The count is in the database, so a restart does not reset it. When it cannot be counted, the service uses nothing.
- **Slowed down in a flood:** refused requests, and all requests above 100 a second, wait a second.
- **Request logs are off.** They would hold visitors' addresses, and logs can cost money.

## Limits per visitor

- 30 lookups a minute, and 100 a day that need the database.
- 30 updates an hour, 100 a day, 12 KB each.
- 5 new hosts a day. All visitors together: 500 new hosts a day.
- Records nobody renews are deleted after 30 days.

When a limit is reached or the service is off, links use the address they were made with. Someone with many addresses can still use up the day, or keep the service busy until the spend cap is reached (about 13 hours of constant use at 1 euro). That costs no more, but links do not follow a new address until the limit ends. The host can copy a link again: a copied link holds the current address.
