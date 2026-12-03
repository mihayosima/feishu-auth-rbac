import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/config.js';
import { SessionManager } from '../src/sessions.js';
import { MemoryStore } from '../src/stores/memory.js';

test('sessions are opaque, hashed at rest and protected by CSRF', async () => {
  let now = Date.UTC(2026, 0, 1);
  const store = new MemoryStore();
  const config = normalizeConfig({
    appId: 'cli_test',
    appSecret: 'secret',
    cookieSecure: true,
    sessionTtlMs: 60_000
  });
  const user = await store.createUser({
    id: 'usr_test',
    email: 'test@example.com',
    name: 'Test User',
    role: 'admin',
    status: 'active',
    source: 'local'
  });
  const sessions = new SessionManager({ store, config, clock: () => now });
  const created = await sessions.create(user, {
    headers: { 'user-agent': 'node-test' },
    socket: { remoteAddress: '127.0.0.1' }
  });

  assert.match(created.cookie, /HttpOnly/);
  assert.match(created.cookie, /SameSite=Lax/);
  assert.match(created.cookie, /Secure/);
  assert.ok(created.token.length > 20);
  assert.equal((await store.getSession(created.session.tokenHash)).tokenHash, created.session.tokenHash);

  const authenticated = await sessions.authenticate({ headers: { cookie: created.cookie.split(';')[0] } });
  assert.equal(authenticated.user.id, user.id);
  assert.equal(sessions.requireCsrf({ headers: { 'x-csrf-token': created.csrfToken } }, authenticated.session), true);
  assert.throws(
    () => sessions.requireCsrf({ headers: { 'x-csrf-token': 'wrong' } }, authenticated.session),
    (error) => error.code === 'FORBIDDEN'
  );

  now += 61_000;
  assert.equal(await sessions.authenticate({ headers: { cookie: created.cookie.split(';')[0] } }), null);
});

test('logout clears the cookie', async () => {
  const store = new MemoryStore();
  const config = normalizeConfig({ appId: 'cli_test', appSecret: 'secret' });
  const user = await store.createUser({
    id: 'usr_test',
    email: 'test@example.com',
    name: 'Test User',
    role: 'employee',
    status: 'active',
    source: 'local'
  });
  const sessions = new SessionManager({ store, config });
  const created = await sessions.create(user);
  const cleared = await sessions.destroy({ headers: { cookie: created.cookie.split(';')[0] } });
  assert.match(cleared, /Max-Age=0/);
  assert.equal(await sessions.authenticate({ headers: { cookie: created.cookie.split(';')[0] } }), null);
});
