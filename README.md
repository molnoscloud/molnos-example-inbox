# MolnOS Example: Inbox

This project demonstrates a simple messaging application: **Inbox** — running end-to-end on [MolnOS](https://molnos.cloud).

It is composed of several common cloud primitives — adapted as needed — to work on MolnOS.

![The main inbox](docs/inbox-1.png)

_The main inbox._

![Drafting a message to someone.](docs/inbox-2.png)

_Drafting a message to someone._

![Reading a message](docs/inbox-3.png)

_Reading a message._

The application allows you to privately read and write messages to other users on your MolnOS instance.

The capabilities demonstrated span the following:

- **Sites**: The web application is hosted on MolnOS as a static site.
- **Functions**: The app's backend is split into serverless functions. Functions are deployed as single-file ESM artifacts, stored content-addressed, and executed in supervised subprocesses — on both lanes (Node.js and mikro).
- **Databases**: Message data is stored in a key-value database.
- **Storage**: Any image attachments for messages are stored in object storage. Note: the browser uploads with the signed-in user's token, and the stock `user` role holds no `storage.object.write` — so attachments work out of the box for the initial (administrator) user; other users need a custom role with `storage.object.write`, or an upload function of their own. Without it, the site logs the upload failure and posts the message without images. **Mikro-lane history:** on Core ≤ 2.7.0, `multipart/form-data` was rejected server-side (`400 Invalid multipart form data: undefined is not a function` — MikroServe called a Node-only `Buffer.prototype.indexOf`, unimplemented in mikro). **Core 2.7.1 (mikroserve 1.3.3) fixes this** — attachments verified working end-to-end on the Mikro lane (upload 200; the recipient renders the image from storage).
- **Schemas**: A message schema is defined in the schema registry for validation — and actually enforced by `post-message`.
- **Auth**: To enable MolnOS users to sign into the app, Application Registrations and passwordless (email) login are used.
- **Observability**: Invocation telemetry (outcome, wall time, memory, CPU per invocation) is tracked by the Functions service and exposed via `GET /functions/{id}/invocations`. Function `console.log` lines are captured as job logs for the lifetime of the invocation.

_This is an example, not reference-style, application intended to demonstrate features. For production use, always make sure to go through in detail a solution like this one._

## What this example demonstrates about MolnOS

- **Functions trust the caller, never the request body — and the caller never carries ambient privilege.** Functions run unauthenticated at the MolnOS layer (the base `user` role holds no `functions.function.execute`, so an authenticated invocation would be refused for ordinary users, and the caller's token could not `table.write` either). The site forwards the user's access token in a custom `x-user-token` header — a header MolnOS does **not** treat as invocation auth. Each function introspects it server-side (`GET /identity/whoami`) to establish identity, and reaches the database through its declared, least-privilege bindings (the trusted-internal-caller path: no caller identity → the binding declaration is the authorization). The message sender is always the verified user; inboxes only show messages addressed to them; messages are only readable by sender and recipient.
- **Function bindings are least-privilege.** Each function declares exactly the bindings it needs (`get-message-list`/`get-message` get read-only table access; `post-message` gets write access plus schema validation). Deployments are rejected loudly at apply time if a binding is malformed or names an unsupported service.
- **Events and schemas are optional luxuries that are real here.** `post-message` validates every message against the `inbox-message` schema in the Schema Registry before storing it.
- **Identity flows are the real thing.** Passwordless sign-in via Application Registrations, a redirect URI whitelist, and a callback page that exchanges the magic-link token for session tokens against `/auth/verify`.
- **Private data stays private.** The functions are not open: a missing or forged token fails `whoami` introspection and the function answers `401`. Reads and writes are enforced by the `from`/`to` check in the function itself, and the database client only gets the table the bindings declare.

## Prerequisites

- MolnOS Core 2.0+ installed and running ([docs](https://docs.molnos.cloud))
- MolnOS CLI **2.0 or later** configured
  - If your MolnOS runs somewhere other than `http://127.0.0.1:3310`, run `molnos configure url <your_molnos_url>` (writes `~/.molnos/api_url`)
  - The scripts below call the `molnos` on your PATH; older (1.x) CLIs do not know how to resolve this repo's function artifacts and site directory from `molnos.json`
- Node.js 24 or later installed
- Dependencies of this repo installed with `npm install`
- How your MolnOS instance runs capability services:
  - **Node.js, default install** — the core spawns each capability (Databases, Storage, Functions, Sites, Observability) as a supervised child process automatically on first boot; nothing to register manually.
  - **Node.js, one process** — set `molnos.singleProcess: true` in `molnos.config.json` and everything mounts in the core process (same capability-in-process shape as the Mikro lane).
  - **Mikro lane** — always one process; `molnos install` fetches the pinned mikro runtime for `molnos start --lane=mikro`.
- Modify the `molnos.json` (IaC config file) and its `applications.redirectUris` array to point to your MolnOS instance if it is not on `http://127.0.0.1:3310`.
- An SMTP server you can send mail through (any provider works; for local testing a sink like [Mailpit](https://mailpit.axllent.org) is fine — the boot check only needs the values to exist).
- Your instance's initial user (`molnos.initialUser` in `molnos.config.json`) must be the email you want to sign in with. The first user is created at boot and receives the first magic link.

## Quick Start

**Make sure you follow any prerequisites first!**

This repo's [molnos.config.example.json](molnos.config.example.json) shows the server-side configuration MolnOS needs to run this demo — JWT and signed-URL secrets, an SMTP account, and an initial user. (MolnOS 2.0 refuses to boot with the public built-in secrets, so set real values.) The snippet goes in the `molnos.config.json` of your MolnOS install, not in this repo.

Assuming you are running MolnOS locally (else modify to your remote API endpoint below):

```bash

# Install dependencies
npm install

# Deploy infrastructure (creates app registration, bucket, database, functions, site) with a convenience command
npm run deploy

# Done! Access at http://127.0.0.1:3310/sites/projects/inbox-site/
```

Then sign in with the initial user's email, open your mailbox, and click the magic link.

**Using the mikro lane?** `molnos install` also fetches the pinned mikro runtime, so `molnos start --lane=mikro` runs this exact application — the site, the functions, everything — on the mikro runtime. No code changes: the same `molnos_core.mjs` artifact and the same function artifacts work on both lanes. See the [Configuration guide](https://docs.molnos.cloud/guides/configuration#mikro-lane-engine-environment) for the mikro environment (`MIKRO_MAX_REQUEST_BYTES` and `MIKRO_ALLOW_REEXEC`).

## Authentication

Uses **MolnOS Application Registration** with passwordless email login (magic links).

**Flow:** User enters email → MolnOS sends a magic link (via your configured SMTP) → user clicks it → browser lands on the app's `auth-callback.html` with `token` and `email` in the query string → callback exchanges them for session tokens against `/auth/verify` → tokens stored in localStorage.

- The emailed magic link points at **your application's callback URL** with `token` and `email` as query parameters. MolnOS does not redirect back to your app afterwards — your callback exchanges the token server-side (`/auth/verify`) and receives `{ accessToken, refreshToken, exp, tokenType }` as JSON, always, for both application and console flows. `exp` is the access-token lifetime in seconds.
- Redirect URIs are validated at write time: `http://` URIs are only accepted for loopback hosts (`localhost`, `127.0.0.1`, `[::1]`); everything else must use `https://` (or a `custom:` scheme for native apps). Plain-HTTP remote callbacks are rejected at registration.
- Functions and services authorize per call: your browser talks to the API for identity and storage with the session's Bearer token. Function calls are different by design — see below.

### Functions are invoked without the Bearer token

`site/script.js` calls functions with an `x-user-token` header instead of `Authorization`. This is deliberate, not an accident:

1. MolnOS base roles cannot invoke functions. The stock `user` role has read-only permissions and does not include `functions.function.execute`, so an `Authorization`-carrying invocation from a normal app-user is refused with `403` before any function code runs.
2. MolnOS does not let functions escape their caller's privileges. An authenticated invocation forwards the caller's token to bound services, so a read-only user's `table.read` would pass but `table.write` would not — the app could not save messages.
3. The escape hatch is the documented trusted-internal-caller path: with `allowUnauthenticated: true` and no invocation identity, the function's declared bindings authorize the call. `post-message` is allowed to `write` `inbox-messages` because its binding says so — and only that table.
4. Identity is re-established inside the function: it introspects the forwarded `x-user-token` against `/identity/whoami`. A forged token fails introspection and the function answers `401`. Nothing in the request body (`from`, `userEmail`, …) is trusted for identity — ever.

**Security:** Application whitelisting, redirect URI validation at write time, token-based sessions with refresh capability, identity introspected server-side in functions (never from the request body), least-privilege bindings as database authorization, app-level sender/recipient checks on every message.

## Project Structure

### Infrastructure Components

1. **Application Registration**: `inbox-app` — OAuth application credentials
2. **Database Table**: `inbox-messages` — Stores all messages
3. **Storage Bucket**: `inbox-bucket` — For image attachments (public read)
4. **Schema**: `inbox-message` — Message validation schema in the registry, enforced by `post-message`
5. **Serverless Functions** (deployed as content-addressed ESM artifacts):
   - `get-message-list`: Lists all messages addressed to the caller
   - `get-message`: Retrieves a specific message (sender or recipient only)
   - `post-message`: Validates and creates a new message
6. **Static Site**: Frontend application with auth callback

These are described in `molnos.json`, which is MolnOS' way to handle infrastructure-as-code.

The IaC configuration also uses **context attributes** to tag the deployment with metadata (`domain`, `tier`) for organizational purposes. Everything in this example deploys into the `inbox-demo` context; `molnos context destroy inbox-demo --force` removes it all again.

## Function Bindings 101

Bindings are `{ service, permissions: [{ resource?, actions?, targets? }] }`:

```json
"bindings": [
  { "service": "databases", "permissions": [
    { "resource": "table", "actions": ["read"], "targets": ["inbox-messages"] }
  ] }
]
```

- `resource` is the resource **type** (`table` for databases, `schema` for schemas, `event` for events).
- `targets` are specific **names** (here: the `inbox-messages` table).
- `actions` are matched verbatim against the called operation (`read`/`write`/`create`/`delete`/`list` for databases, `validate` for schemas, `emit` for events).
- Least privilege matters: the list/get functions can read but not write; `post-message` can write but not read; only `post-message` may validate against the schema.

Fine-grained `actions`/`targets` are enforced on every call: `databases` calls are re-checked at the target service through the per-job bindings bridge, and `schemas` `validate` (like `events` `emit`) is enforced in-process at call time, scoped to the declared schema names. A function that declares `targets: ["inbox-message"]` cannot validate against anything else — and `post-message` cannot touch any other table.

### Calling the functions with curl

Because function invocations are unauthenticated at the MolnOS layer, curl mirrors the site exactly:

```bash
# Post a message (token from signing in, e.g. via your browser's localStorage)
curl -X POST http://127.0.0.1:3310/functions/run/pstmsgfn \
  -H "x-user-token: Bearer <ACCESS_TOKEN>" \
  -H 'Content-Type: application/json' \
  -d '{"to":"friend@example.com","subject":"Hi","body":"hello","images":[]}'

# List messages addressed to you
curl http://127.0.0.1:3310/functions/run/getlstfn -H "x-user-token: Bearer <ACCESS_TOKEN>"
```

No token (or a forged one) → `{"error":"Unauthorized"}`. A token for a user that is neither sender nor recipient of a message → the same `404` as any other user would see.

## Demo Mode

For testing without a MolnOS deployment, set demo mode in your browser console:

```javascript
localStorage.setItem('DEMO_DATA', 'true')
```

## Troubleshooting

### Authentication Flow Not Working

1. **Check Application Registration:**

   ```bash
   molnos apps list
   ```

   Verify your application is registered and has the correct redirect URI.

2. **Check Application ID in site:**

   Open [site/script.js](site/script.js) and verify `APP_ID` is set correctly (`inboxapp` matches `molnos.json`).

3. **Verify Redirect URI:**
   The redirect URI must match exactly. Format: `http://127.0.0.1:3310/sites/projects/inbox-site/auth-callback.html`

4. **Check Browser Console:**
   Open browser DevTools (F12) and check for JavaScript errors during sign-in or callback.

5. **Check Email:**
   Magic link should arrive within seconds. Check spam folder if needed. Remember that MolnOS-only needs the email config to exist at boot — but an actual SMTP server (or a sink like Mailpit/aiosmtpd) must be reachable for the email to be sent.

### "Invalid or missing authentication" Errors

1. Clear browser localStorage and try signing in again:

   ```javascript
   // In browser console
   localStorage.clear()
   ```

2. Check if your access token expired. Sign out and sign in again.

3. Verify you're using the MolnOS API URL in [site/script.js](site/script.js):

   ```javascript
   const API_BASE_URL = 'http://127.0.0.1:3310';
   ```

### Functions return 500 / "Function Execution Error"

1. **Bindings on the deployed functions** — `molnos iac apply molnos.json` deploys the bindings; if you changed them by hand, check `GET /functions/{id}`.
2. **The function calls the API at `apiBaseUrl`** (see `functions/config.mjs`) — if the core is not at `http://127.0.0.1:3310`, or is behind HTTPS on the mikro lane, see the HTTPS note in that file.
3. **Rebuild and redeploy** — `npm run build && npm run deploy` after editing a function. The artifact is content-addressed; deploys are digest-based.
4. **Functions return 401** — the site forwards the access token in `x-user-token`; calling the function with neither `x-user-token` nor a `Bearer` you are sure is valid will fail `whoami` introspection by design.
5. **Functions return 403 "Service request failed"** — this happens when a full `Authorization: Bearer` header survives into the invocation (an authenticated invocation) and your role lacks the permission (e.g. `table.write`). Invoke the way the site does (`x-user-token` only), or use an administrator token.

### CLI Authentication Issues

For CLI operations (deploy, update, destroy):

```bash
molnos auth status
molnos configure url http://127.0.0.1:3310
```

## License

MIT — see [LICENSE](LICENSE).
