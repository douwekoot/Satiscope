# Sharing through satiscope.app: plan

Roadmap task `relay-plan`. Written 2026-12-31. **Not approved yet, nothing is built.**

## Summary

- The host's PC sends the shared data out to a relay. No tunnel and no open port.
- The data is encrypted on the host's PC. The key is in the friend's link, so the relay cannot read it.
- The relay keeps the last copy, so friends can look while the host's PC is off.
- It runs on Cloudflare's free plan. Expected cost: €0 a month up to a few hundred hosts.
- It adds a second provider. The link service stays on Google for tunnel links.
- Cloudflare tunnel and your own tunnel stay as options and work as they do now.

## Parts

| Part | Where | What it does |
|---|---|---|
| Host | the companion | Keeps one connection to the relay. Encrypts and sends the shared world's data. |
| Relay | a Cloudflare Worker, one Durable Object per shared world | Checks who may send and read. Passes data on and stores the last copy. |
| Viewer | `view.satiscope.app`, served by the same Worker | The app, built as static files. It decrypts in the browser and answers the app's own `/api` calls, as the public demo does. |

A friend link looks like `https://view.satiscope.app/#h=<share>&t=<secret>`. The part after `#` is never sent to a server.
It stays the same for as long as the link lasts. **Open in app** keeps working: the companion reads and decrypts the same data.

## What passes through and what is stored

The same data a friend gets today, and nothing more: Dashboard, Overview, Doctor, Map, Work, Power, Transport, Resources
and AWESOME Sink. Inventories only with **Show inventories** on. A world you aren't playing is uploaded from its last
state or newest save.

The data is encrypted in three sets, each with its own key:

| Set | Holds | Link for everyone | Friend link |
|---|---|---|---|
| Guest | the pages above, without plugin data, one day of history | yes | yes |
| Friend | plugin data and alerts, 31 days of history | no | yes |
| Inventories | what players carry, only with **Show inventories** on | no | yes |

| Stored on the relay | Readable by the relay |
|---|---|
| Last copy of the three sets and the Work list | No |
| Per link: a fingerprint of its password, its copy of the keys, view or edit, end date, when it was first opened, its devices | All but the keys |
| The host's public key | Yes |

The relay also sees IP addresses, message sizes, times and how many are watching. It does not store IP addresses.
Request logs are off. The stored data is pinned to the EU. The Worker in front of it runs wherever the visitor is.

Not uploaded: friend names, settings, backups, saves, tokens, the HD map from your game files. The viewer shows the same
map and icons as the demo.

## Sending and the PC being off

- While someone watches: the parts that changed are sent every 3 seconds, compressed. Whole parts, no diffs.
- Everyone holds one open connection, the browser and the app alike. Asking every 3 seconds would use up the free plan.
- While nobody watches: one copy every 5 minutes.
- A copy is saved on the relay every 5 minutes and when the game or Satiscope closes.
- With the PC off, friends see the last copy and the time it was made. After a crash it is at most 5 minutes old.
- Editing the Work list needs the host's PC on. With it off, the list is read only.

## Switching sharing on and off

This differs from tunnel sharing. **These are the choices to approve.**

- The switch stays on after a restart, and there is no auto-off. Otherwise nothing would be there with the PC off.
- Switching it off deletes the copy on the relay. Links stop showing it at once and say the host is not sharing.
  Cloudflare keeps a recoverable encrypted copy for up to 30 days.
- **Edit Work** for the link for everyone goes back to **View** after 4 hours or a restart. Otherwise it would now stay
  on for good.
- The copy is also deleted 30 days after the PC last connected.
- New shares use satiscope.app. Existing tunnel links keep working until the host switches.

## Security

- **Sending:** the share's ID is the fingerprint of the host's public key. The host signs a fresh challenge on connect.
- **Forgery:** every upload is signed, including its set, key version, number and time. A friend who has the key can't
  fake data or bring back old data.
- **Reading:** each link proves itself to the relay. A second secret, which the relay never gets, decrypts the data.
- **Revoking:** open connections are closed, the keys are replaced and the data is uploaded again. If the relay can't be
  reached, this is done when it can.
- **Link rules:** as today, and enforced by the relay, so they hold with the PC off. Opened within 24 hours, up to 3
  devices per friend, optional end date.
- **Edits:** encrypted with the link's own key, with a one-time number and an expiry, so the relay can't make one up or
  replay one. The host checks the right again.
- **One viewer for every share:** a hole in it would expose every link saved in that browser. So there is one current
  viewer that also reads older data. It checks every value like a friend's factory in the app today. It runs no inline
  script and nothing from others, including Cloudflare's own add-ons. A host can't upload code or pick an old viewer.
- **Abuse:** anyone can make a share. There are caps on new shares, size per share, total storage and watchers (20), a
  rate limit per address, and a switch that turns the relay off.

Two limits to know:

- Whoever controls `view.satiscope.app` could change the viewer to read keys. The encryption protects stored data and a
  broken-into relay, not a dishonest operator.
- The free limits are for the whole account. An attacker can use them up and take satiscope.app sharing down until
  midnight UTC. It costs nothing, and tunnel links keep working.

## Cost

Assumed per host: 2 hours of play a day, 2 friends watching all that time, a 500-machine factory.

| Hosts playing each day | Cloudflare (recommended) | Google Cloud Run (today's provider) |
|---|---|---|
| 5 | €0 | $5 to $25 a month |
| 100 | €0 | about $135 a month |
| 1,000 | about $6 a month | $750 or more a month |

Measured on the companion with made-up factories, compressed. One update is about 45 KB at 500 machines and 290 KB at
4,000. A friend watching a 500-machine factory gets about 54 MB an hour. The layout changes rarely and is 70 KB at 500
machines, 430 KB at 4,000. How much processor time Cloudflare counts per message is not known. Measuring it is the first
thing the build does.

**Cloudflare:** data out is free, so factory size does not change the price. The free plan cannot send a bill: past a
limit, requests fail until midnight UTC. The first limit is 100,000 requests a day, about 700 hosts at the use above.
That holds only with open connections. An app that asked every 3 seconds would cap it near 20 hosts. Above that the paid plan is $5 a month and has its own spending limit. That would be above today's €1 cap, so it would
need your yes first.

**Google:** an open connection bills the whole instance, about $0.09 an hour after 50 free hours. Data out is $0.12 per
GiB. The €1 cap would switch sharing off within the first days of any month with a few users.

**A rented server** (Hetzner, about €6 a month, 20 TB included) has a fixed price but we would have to maintain it.

### Student offers

The recommendation needs none, so nothing changes when you stop being a student.

| Offer | Would cover | Afterwards |
|---|---|---|
| Heroku, $13 a month for 24 months | a small server | normal price, charged to the card |
| Azure for Students, $100 credit | a few months | normal price |
| Google AI Pro, $10 credit a month | about the smallest case | normal price when the subscription ends |

## What you would have to do

1. Make a free Cloudflare account.
2. Move the `satiscope.app` name servers from Name.com to Cloudflare. The website and docs records are copied first.
3. Create one access key for publishing the Worker.

Step 2 is needed: the link says `satiscope.app`, and the rate limit only works on our own domain.

## Build order

1. Relay Worker with its limits, tested locally. No account needed. Measure the processor time per message first.
2. Host side: keys, encryption, sending, saving.
3. Viewer build, and reading a relay link in the app. Installed 1.1 apps can't open the new links until they update.
4. Multiplayer page: satiscope.app as the default, tunnels under options.
5. Docs, privacy text, then a test with your PC and a phone.

## Sources

Checked 2026-12-31.

- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Cloudflare spending limits](https://developers.cloudflare.com/billing/manage/spend-management/)
- [Cloud Run pricing](https://cloud.google.com/run/pricing)
- [Cloud Run WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets)
- [Google network pricing](https://cloud.google.com/vpc/network-pricing)
- [Hetzner prices](https://hostmath.dev/guides/hetzner-price-increase-2026) (third party)
- [Heroku student offer](https://www.heroku.com/github-students/)
