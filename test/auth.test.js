import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuth } from '../src/auth.js';
import { createAuthHandler } from '../src/http/handler.js';
import { MemoryStore } from '../src/stores/memory.js';

function profile(email, name = 'Feishu User') {
  return {
    openId: `ou_${email.replace(/[^a-z0-9]/g, '_')}`,
    unionId: `on_${email.replace(/[^a-z0-9]/g, '_')}`,
    userId: `uid_${email.split('@')[0]}`,
    name,
    email,
    avatarUrl: null,
    jobTitle: 'Operator',
    active: true
  };
}

function fakeFeishu({ contacts = [] } = {}) {
  return {
    async exchangeCode(code) {
      const email = String(code).replace(/^mock:/, '').split('|')[0];
      return profile(email, String(code).split('|')[1] || 'Feishu User');
    },
    async listContactProfiles() {
      return contacts;
    }
  };
}

function testConfig(overrides = {}) {
  return {
    mock: true,
    appId: 'cli_mock',
    appSecret: 'not-used',
    adminEmails: 'boss@example.com',
    managerEmails: 'manager@example.com',
    sessionTtlMs: 60_000,
    ...overrides
  };
}

test('Feishu login creates a bootstrapped administrator and session', async () => {
  const store = new MemoryStore();
  const auth = createAuth({ config: testConfig(), store, feishu: fakeFeishu() });
  const result = await auth.loginWithFeishuCode('mock:boss@example.com|Boss');
  assert.equal(result.user.email, 'boss@example.com');
  assert.equal(result.user.role, 'admin');
  assert.equal(result.created, true);
  const cookie = result.cookie.split(';')[0];
  const authenticated = await auth.authenticate({ headers: { cookie } });
  assert.equal(authenticated.user.id, result.user.id);
  assert.equal(authenticated.session.csrfToken, result.csrfToken);
});

test('existing local users are linked without losing their role', async () => {
  const store = new MemoryStore();
  const local = await store.createUser({
    id: 'usr_manager',
    email: 'manager@example.com',
    name: 'Local Manager',
    role: 'manager',
    status: 'active',
    source: 'local'
  });
  const auth = createAuth({ config: testConfig(), store, feishu: fakeFeishu() });
  const result = await auth.loginWithFeishuCode('mock:manager@example.com');
  assert.equal(result.linked, true);
  assert.equal(result.user.id, local.id);
  assert.equal(result.user.role, 'manager');
  assert.equal(store.findUserById(local.id).feishuOpenId, 'ou_manager_example_com');
});

test('an employee can be promoted by the role bootstrap list', async () => {
  const store = new MemoryStore();
  await store.createUser({
    id: 'usr_employee',
    email: 'boss@example.com',
    name: 'Existing Employee',
    role: 'employee',
    status: 'active',
    source: 'local'
  });
  const auth = createAuth({ config: testConfig(), store, feishu: fakeFeishu() });
  const result = await auth.loginWithFeishuCode('mock:boss@example.com');
  assert.equal(result.user.role, 'admin');
  assert.equal(result.linked, true);
});

test('contact sync creates employees and preserves explicit roles', async () => {
  const store = new MemoryStore();
  await store.createUser({
    id: 'usr_existing',
    email: 'existing@example.com',
    name: 'Existing Manager',
    role: 'manager',
    status: 'active',
    source: 'local'
  });
  const contacts = [
    profile('existing@example.com', 'Existing Manager'),
    profile('new@example.com', 'New Employee'),
    profile('boss@example.com', 'Boss')
  ];
  const auth = createAuth({ config: testConfig(), store, feishu: fakeFeishu({ contacts }) });
  const result = await auth.syncContacts();
  assert.deepEqual(
    { total: result.total, created: result.created, updated: result.updated },
    { total: 3, created: 2, updated: 1 }
  );
  assert.equal(store.findUserByEmail('existing@example.com').role, 'manager');
  assert.equal(store.findUserByEmail('new@example.com').role, 'employee');
  assert.equal(store.findUserByEmail('boss@example.com').role, 'admin');
});

test('Fetch handler performs login, session lookup and CSRF-protected logout', async () => {
  const store = new MemoryStore();
  const auth = createAuth({ config: testConfig(), store, feishu: fakeFeishu() });
  const handler = createAuthHandler(auth);

  const loginResponse = await handler(new Request('http://localhost/api/auth/feishu', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'mock:boss@example.com|Boss' })
  }));
  assert.equal(loginResponse.status, 200);
  const loginBody = await loginResponse.json();
  const cookie = loginResponse.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);

  const sessionResponse = await handler(new Request('http://localhost/api/auth/session', {
    headers: { cookie: cookie.split(';')[0] }
  }));
  const sessionBody = await sessionResponse.json();
  assert.equal(sessionBody.user.email, 'boss@example.com');
  assert.equal(sessionBody.csrfToken, loginBody.csrfToken);

  const logoutResponse = await handler(new Request('http://localhost/api/auth/logout', {
    method: 'POST',
    headers: {
      cookie: cookie.split(';')[0],
      'x-csrf-token': loginBody.csrfToken
    }
  }));
  assert.equal(logoutResponse.status, 200);
  assert.match(logoutResponse.headers.get('set-cookie'), /Max-Age=0/);
});
