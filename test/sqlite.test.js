import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SqliteStore } from '../src/stores/sqlite.js';

test('SQLite store persists users and sessions', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'feishu-auth-rbac-'));
  const filename = path.join(dir, 'auth.db');
  const now = new Date().toISOString();
  try {
    const first = new SqliteStore({ filename });
    const user = await first.createUser({
      id: 'usr_sqlite',
      email: 'sqlite@example.com',
      name: 'SQLite User',
      role: 'employee',
      status: 'active',
      source: 'local'
    });
    assert.equal(user.email, 'sqlite@example.com');
    await first.createSession({
      tokenHash: 'hash',
      userId: user.id,
      csrfToken: 'csrf',
      createdAt: now,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      lastSeenAt: now,
      userAgent: 'node-test',
      ip: '127.0.0.1'
    });
    const session = first.getSession('hash');
    assert.equal(session.user.email, 'sqlite@example.com');
    assert.equal(session.tokenHash, 'hash');
    await first.setState('feishu.contacts.lastSyncedAt', now);
    first.db.close();

    const second = new SqliteStore({ filename });
    assert.equal(second.findUserByEmail('sqlite@example.com').name, 'SQLite User');
    assert.equal((await second.getState('feishu.contacts.lastSyncedAt')).value, now);
    await second.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
