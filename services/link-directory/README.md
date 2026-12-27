# Link directory

A small web service that remembers each host's current tunnel address, so friend links keep working when it changes.
How it works and what it stores: [`docs/sharing.md`](../../docs/sharing.md).

It runs on Google Cloud Run with Firestore, on the free Starter Tier of a Google AI Pro account.

- Node.js 24, `npm ci --omit=dev`, `npm start`. It listens on `PORT`.
- Anyone may call it without signing in. Requests are checked by signature, not by account.
- One instance only. Limits and the cache are kept in memory.
- `firestore.rules` closes the database to everyone but the service.
- `FIRESTORE_DATABASE`: set it only when the database is not the default one.
- `directory.js` is a copy of `src/directory.js`. A test fails when they differ.

There are no secrets to set.

## Limits

- Firestore's free quota is 20,000 writes and 50,000 reads a day. A host writes once per tunnel start or link change, and once a day while sharing. Opening a link is served from memory when it can be.
- 500 new hosts a day, 5 per address.
- When a limit is reached or the service is down, links use the address they were made with.
