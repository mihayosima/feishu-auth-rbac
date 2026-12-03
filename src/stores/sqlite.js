import { DatabaseSync } from 'node:sqlite';

const USER_COLUMNS = [
  'id', 'email', 'name', 'role', 'status', 'source', 'team', 'job_title', 'locale',
  'avatar_url', 'feishu_open_id', 'feishu_union_id', 'feishu_user_id',
  'feishu_synced_at', 'created_at', 'updated_at'
];

function userFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    source: row.source || 'local',
    team: row.team || '',
    jobTitle: row.job_title || '',
    locale: row.locale || 'zh-CN',
    avatarUrl: row.avatar_url || null,
    feishuOpenId: row.feishu_open_id || null,
    feishuUnionId: row.feishu_union_id || null,
    feishuUserId: row.feishu_user_id || null,
    feishuSyncedAt: row.feishu_synced_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function sessionFromRow(row) {
  if (!row) return null;
  return {
    tokenHash: row.token_hash,
    userId: row.user_id,
    csrfToken: row.csrf_token,
    createdAt: row.session_created_at || row.created_at,
    expiresAt: row.expires_at,
    lastSeenAt: row.last_seen_at,
    userAgent: row.user_agent || '',
    ip: row.ip || '',
    user: userFromRow(row)
  };
}

/**
 * SQLite-backed store using the built-in node:sqlite module (Node 22+).
 * Pass either a file path or an already opened DatabaseSync instance.
 */
export class SqliteStore {
  constructor({ filename = 'auth.db', database = null } = {}) {
    this.db = database || new DatabaseSync(filename);
    this.kind = 'sqlite';
    this.migrate();
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'employee')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
        source TEXT NOT NULL DEFAULT 'local',
        team TEXT NOT NULL DEFAULT '',
        job_title TEXT NOT NULL DEFAULT '',
        locale TEXT NOT NULL DEFAULT 'zh-CN',
        avatar_url TEXT,
        feishu_open_id TEXT UNIQUE,
        feishu_union_id TEXT UNIQUE,
        feishu_user_id TEXT UNIQUE,
        feishu_synced_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        csrf_token TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        user_agent TEXT NOT NULL DEFAULT '',
        ip TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS integration_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    return this;
  }

  async createUser(user) {
    const now = new Date().toISOString();
    const record = {
      team: '',
      jobTitle: '',
      locale: 'zh-CN',
      status: 'active',
      source: 'local',
      avatarUrl: null,
      feishuOpenId: null,
      feishuUnionId: null,
      feishuUserId: null,
      feishuSyncedAt: null,
      ...user,
      email: String(user.email || '').toLowerCase(),
      createdAt: user.createdAt || now,
      updatedAt: user.updatedAt || now
    };
    this.db.prepare(`INSERT INTO users
      (${USER_COLUMNS.join(', ')})
      VALUES (${USER_COLUMNS.map(() => '?').join(', ')})`).run(
      record.id, record.email, record.name, record.role, record.status, record.source,
      record.team || '', record.jobTitle || '', record.locale || 'zh-CN',
      record.avatarUrl || null, record.feishuOpenId || null, record.feishuUnionId || null,
      record.feishuUserId || null, record.feishuSyncedAt || null,
      record.createdAt, record.updatedAt
    );
    return this.findUserById(record.id);
  }

  async updateUser(id, patch) {
    const current = this.findUserById(id);
    if (!current) return null;
    const next = {
      ...current,
      ...patch,
      id,
      email: String(patch.email ?? current.email).toLowerCase(),
      updatedAt: new Date().toISOString()
    };
    this.db.prepare(`UPDATE users SET
      email = ?, name = ?, role = ?, status = ?, source = ?, team = ?, job_title = ?,
      locale = ?, avatar_url = ?, feishu_open_id = ?, feishu_union_id = ?,
      feishu_user_id = ?, feishu_synced_at = ?, updated_at = ?
      WHERE id = ?`).run(
      next.email, next.name, next.role, next.status, next.source, next.team || '',
      next.jobTitle || '', next.locale || 'zh-CN', next.avatarUrl || null,
      next.feishuOpenId || null, next.feishuUnionId || null, next.feishuUserId || null,
      next.feishuSyncedAt || null, next.updatedAt, id
    );
    return this.findUserById(id);
  }

  findUserById(id) {
    return userFromRow(this.db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  }

  findUserByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return null;
    return userFromRow(this.db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(normalized));
  }

  findUserByFeishu({ openId, unionId, userId } = {}) {
    let row = null;
    if (openId) row = this.db.prepare('SELECT * FROM users WHERE feishu_open_id = ?').get(openId);
    if (!row && unionId) row = this.db.prepare('SELECT * FROM users WHERE feishu_union_id = ?').get(unionId);
    if (!row && userId) row = this.db.prepare('SELECT * FROM users WHERE feishu_user_id = ?').get(userId);
    return userFromRow(row);
  }

  listUsers() {
    return this.db.prepare('SELECT * FROM users ORDER BY name COLLATE NOCASE ASC')
      .all()
      .map(userFromRow);
  }

  async createSession(session) {
    this.db.prepare(`INSERT INTO sessions
      (token_hash, user_id, csrf_token, created_at, expires_at, last_seen_at, user_agent, ip)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      session.tokenHash, session.userId, session.csrfToken, session.createdAt,
      session.expiresAt, session.lastSeenAt, session.userAgent || '', session.ip || ''
    );
    return this.getSession(session.tokenHash);
  }

  getSession(tokenHash) {
    const row = this.db.prepare(`
      SELECT
        s.token_hash, s.user_id, s.csrf_token,
        s.created_at AS session_created_at, s.expires_at, s.last_seen_at,
        s.user_agent, s.ip,
        u.*
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(tokenHash);
    return sessionFromRow(row);
  }

  async deleteSession(tokenHash) {
    return this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash).changes > 0;
  }

  async deleteSessionsForUser(userId) {
    return this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes;
  }

  async deleteExpiredSessions(now = Date.now()) {
    return this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?')
      .run(new Date(now).toISOString()).changes;
  }

  async getState(key) {
    const row = this.db.prepare('SELECT value, updated_at FROM integration_state WHERE key = ?').get(key);
    return row ? { value: row.value, updatedAt: row.updated_at } : null;
  }

  async setState(key, value) {
    const now = new Date().toISOString();
    this.db.prepare(`INSERT INTO integration_state (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
      .run(key, value, now);
    return this.getState(key);
  }

  async transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(this);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  async close() {
    this.db.close();
  }
}
