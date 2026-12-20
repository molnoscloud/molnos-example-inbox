import { config } from './config.mjs';

/**
 * @description Resolve the caller's verified identity from a Bearer token
 * supplied by the app (never trusted from the request body).
 *
 * Why a custom header: app-facing functions run unauthenticated at the
 * MolnOS layer (`allowUnauthenticated: true`), because the base `user`
 * role cannot invoke functions — it holds no `functions.function.execute`.
 * This also means databases calls inside the function run as the trusted
 * internal caller authorized by the function's declared bindings, not as
 * the end user (whose role is read-only and could not `table.write`).
 * The user's access token travels in `x-user-token`, a header MolnOS
 * does not treat as invocation auth; the function introspects it against
 * the Identity service via `GET /identity/whoami`. A missing/forged token
 * fails whoami and the handler returns 401.
 *
 * Falls back to the `authorization` header for robustness (an invocation
 * that *is* authenticated still works), but the reference client only
 * uses `x-user-token`.
 *
 * Returns the identity object on success (the `email` lives in
 * `metadata.email`), or null if the token is missing/invalid.
 */
export async function getCaller(headers) {
  const raw = headers?.['x-user-token'] ?? headers?.authorization;
  if (typeof raw !== 'string' || !raw.trim()) return null;

  const authorization = raw.trim().toLowerCase().startsWith('bearer ')
    ? raw.trim()
    : `Bearer ${raw.trim()}`;

  let response;
  try {
    response = await fetch(`${config.apiBaseUrl}/identity/whoami`, {
      headers: { authorization }
    });
  } catch (error) {
    // Surface a self-explanatory error: the artifact cannot read env
    // vars, so `apiBaseUrl` is baked in at build time — a wrong value
    // fails every call exactly here.
    throw new Error(
      `identity introspection request failed at ${config.apiBaseUrl}/identity/whoami (${error?.message ?? error})`
    );
  }

  if (!response.ok) return null;

  // MikroServe returns JSON; guard the parse anyway.
  const identity = await response.json().catch(() => null);
  return identity?.metadata?.email ? identity : null;
}
