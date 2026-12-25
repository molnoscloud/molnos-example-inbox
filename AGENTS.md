# AGENTS.md — MolnOS Example: Inbox

Canonical example repository for [MolnOS](https://molnos.cloud). Use it as the template for new MolnOS example repositories.

## What this demonstrates

A realistic end-to-end application on MolnOS: a private inbox where users exchange messages, with image attachments. Exercises **Sites** (static frontend), **Functions** (three content-addressed, least-privilege artifacts), **Databases** (key-value messages), **Storage** (attachments, signed URLs), **Schemas** (message validation actually enforced), **Applications + passwordless auth** (magic-link sign-in via Application Registration), **Observability** (per-invocation telemetry), and **IaC** (`molnos.json` describing the whole stack, deployable with one command).

## Commands

```bash
npm install
npm run build        # bundles functions from functions/ into dist/ (esbuild)
npm run deploy       # molnos CLI: apply molnos.json against your instance (create/refresh everything)
```

Prereqs: MolnOS Core 2.0+ running (this deployment targets `http://127.0.0.1:3310`), `molnos` CLI ≥ 2.0 on PATH, Node.js 24+, and a working SMTP path for magic links (Mailpit or any provider; values only need to exist for boot). The initial user's email must be the account you sign in with.

## Repository map

```
functions/       Source of the three functions (get-message-list, get-message, post-message) + lib helpers
site/            Static frontend (index.html, script.js, auth-callback.html), served via MolnOS Sites
docs/            Screenshots used by README.md
molnos.json      IaC: context "inbox-demo"; functions w/ bindings; table, bucket (public read), schema, application, site
build.mjs        esbuild bundling: functions/*.mjs → dist/*.js (single-file ESM artifacts)
```

## House rules for MolnOS examples

1. **One command to deploy.** `npm run deploy` must work from a clean clone against a fresh MolnOS instance. No manual API steps, no post-install rituals.
2. **Security is the lesson, not decoration.** Every example shows the real pattern: browser forwards the user's token in a custom `x-user-token` header; functions *introspect* it server-side (`GET /identity/whoami`) — never trust request bodies (`from`, `userEmail`, ...) for identity; least-privilege bindings are the authorization for data access; unauthenticated function invocations go through the trusted-internal-caller path with bindings as the grant.
3. **Bindings on every function.** Declare the minimal binding set per function. If the deploy-time grantor check rejects it, fix the binding, not the check.
4. **IaC or it doesn't exist.** All resources (app registration, table, bucket, schema, functions, site) are declared in `molnos.json` with a `context` (destroyable via `molnos context destroy inbox-demo --force`). Never instruct readers to click things in the Console.
5. **Document honest limits.** 429s, bindings as static grants, attachment upload requires `storage.object.write` (initial admin user has it; other users need a custom role), observability is an in-memory ring.
6. **Screenshots or it didn't happen.** Any user-facing flow change requires refreshed `docs/*.png`.

## For AI agents working here

This repo is a *teaching artifact* — small functions, no abstractions to look clever in. Match the existing style: plain ESM, no framework, no dependencies beyond what `build.mjs` bundles. If you add a feature, update `README.md` (its "What this example demonstrates" section is the marketing copy), keep bindings minimal, and re-run `npm run build && npm run deploy` against a scratch instance before committing.
