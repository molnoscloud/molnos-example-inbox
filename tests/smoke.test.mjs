// Smoke tests — no live MolnOS instance required.
//
// These guard the things this repo has actually broken before: the
// baked-in API endpoints that must agree with each other
// (functions/config.mjs, site/script.js, molnos.json redirectUris),
// and a deploy manifest that is internally consistent.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { config } from '../functions/config.mjs';

const read = (relativePath) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');
const readJson = (relativePath) => JSON.parse(read(relativePath));

const manifest = readJson('molnos.json');
const scriptJs = read('site/script.js');

describe('molnos.json', () => {
  it('declares the inbox-demo context and every resource the app needs', () => {
    assert.equal(manifest.context.name, 'inbox-demo');
    for (const fn of ['get-message-list', 'get-message', 'post-message']) {
      assert.ok(manifest.resources.functions[fn], `missing function ${fn}`);
    }
    assert.ok(manifest.resources.databases['inbox-messages']);
    assert.ok(manifest.resources.storage['inbox-bucket']);
    assert.ok(manifest.resources.sites['inbox-site']);
    assert.ok(manifest.resources.schemas['inbox-message']);
    assert.ok(manifest.resources.applications['inbox-app']);
  });

  it('points every function at an artifact that exists after build', () => {
    for (const [name, fn] of Object.entries(manifest.resources.functions)) {
      assert.ok(
        existsSync(new URL(`../${fn.source}`, import.meta.url)),
        `${name}: missing ${fn.source}`
      );
    }
  });
});

describe('baked-in endpoints agree with each other', () => {
  const scriptMatch = scriptJs.match(/const API_BASE_URL = '([^']+)';/);
  assert.ok(
    scriptMatch,
    'site/script.js must define API_BASE_URL as a literal'
  );

  it('functions and site target the same API base URL', () => {
    assert.equal(config.apiBaseUrl, scriptMatch[1]);
  });

  it('the application redirect URI shares that origin and the site path', () => {
    const redirect =
      manifest.resources.applications['inbox-app'].redirectUris[0];
    assert.equal(new URL(redirect).origin, new URL(config.apiBaseUrl).origin);
    assert.equal(
      new URL(redirect).pathname,
      '/sites/projects/inbox-site/auth-callback.html'
    );
  });

  it('the API base URL is a valid absolute HTTP(S) URL', () => {
    assert.match(config.apiBaseUrl, /^https?:\/\//);
  });
});
