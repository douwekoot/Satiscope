# Relay

Sharing through satiscope.app ([plan](../../docs/relay-plan.md)): a Cloudflare Worker with one Durable Object per shared
world. **Not deployed yet.**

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
| Sockets that have not proved anything | 10 per share, 10 seconds |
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

Needs a Cloudflare account that holds `satiscope.app`, and the viewer's files. Steps follow with the viewer.
