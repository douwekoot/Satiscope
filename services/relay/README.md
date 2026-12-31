# Relay

Sharing through satiscope.app ([plan](../../docs/relay-plan.md)): a Cloudflare Worker with one Durable Object per shared
world. Live at view.satiscope.app. The app does not offer it yet.

The data is encrypted and signed on the host's PC. The relay checks who may send and read, passes messages on and keeps
the last copy. The protocol is `src/relayproto.js`, shared with the companion and the viewer.

| File | Does |
|---|---|
| `share.js` | One shared world: host sign-in, links, devices, parts, changes to the Work list, expiry |
| `registry.js` | Counts shares and caps new ones |
| `worker.js` | The Cloudflare parts: routes, sockets, rate limit |
| `smoke.js` | A run against `wrangler dev` with real sockets |

## Limits

| What | Limit |
|---|---|
| Watchers of one share | 20 |
| Devices per friend link | 3 |
| Friend links and the link for everyone | 20 |
| One message | 2 MB |
| Kept per share | 8 MB |
| Sockets that have not proved anything | 10 per share, 10 seconds; the oldest makes room for a new one |
| Messages from a host | 20 a second |
| Changes to the Work list | 1 a second per share |
| Connections per address | 60 a minute, per Cloudflare location |
| Shares | 2,000, and 100 new a day |
| Copy kept after the host last connected | 30 days |

Setting `RELAY_OFF` to `1` turns the relay off. Request logs are off.

## Running it

```sh
npm install
npm run dev      # on http://127.0.0.1:8787
node smoke.js    # in a second window
```

The rules are tested without Cloudflare in `test/relay.test.js`.

## Measured

Under `wrangler dev` on Linux, 300 updates of 45 KB with one viewer took 4.3 ms of processor time each. That is the whole
local runtime, so it is an upper figure. Measure again once deployed. Cloudflare does not bill a Durable Object that is
idle and can hibernate, so 2 hours of play use a few GB-seconds of the free 13,000 a day.

## Deploying

Publishing is public, so it needs the owner's go-ahead. Once, by the owner:

1. Make a free Cloudflare account and add `satiscope.app`.
2. Before changing anything at Name.com, check that Cloudflare copied every DNS record: the four `A` records on
   `satiscope.app`, the `CNAME` records on `www` and `docs` ([website notes](../../docs/website.md)), GitHub's
   verification `TXT` record and any mail record. Set the website records to **DNS only**.
3. At Name.com, set the name servers to the two Cloudflare shows. Check that the website and the docs still open.
4. Make an API token from the **Edit Cloudflare Workers** template, for this account and `satiscope.app` only. Keep it
   out of the repository.

Then, with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` set:

```sh
npm run view:site                              # in the repo's root
cd services/relay && npm ci && npm run deploy
```

After a check on `view.satiscope.app`, set `RELAY` in `src/relayproto.js` to `'https://view.satiscope.app'` and release.
Until then the app offers tunnels only. A new viewer goes out with the same two commands.
