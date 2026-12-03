/**
 * Reference in-memory store. It is useful for tests, examples and single
 * process development. Production deployments should use SqliteStore or
 * implement the same small interface with their own database.
 */
export class MemoryStore {
  #users = new Map();
  #sessions = new Map();
  #state = new Map();

  constructor() {
    this.kind = 'memory';
  }

  async createUser(user) {
    if (!user?.id) throw new TypeError('A user id is required.');
    if (this.findUserByEmail(user.email)) {
      throw new Error(`A user with email ${user.email} already exists.`);
    }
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
    this.#users.set(record.id, record);
    return { ...record };
  }

  async updateUser(id, patch) {
    const current = this.#users.get(id);
    if (!current) return null;
    const next = { ...current, ...patch, id, updatedAt: new Date().toISOString() };
    if (next.email) {
      const other = this.findUserByEmail(next.email);
      if (other && other.id !== id) throw new Error(`A user with email ${next.email} already exists.`);
      next.email = String(next.email).toLowerCase();
    }
    this.#users.set(id, next);
    return { ...next };
  }

  findUserById(id) {
    const user = this.#users.get(id);
    return user ? { ...user } : null;
  }

  findUserByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return null;
    for (const user of this.#users.values()) {
      if (user.email === normalized) return { ...user };
    }
    return null;
  }

  findUserByFeishu({ openId, unionId, userId } = {}) {
    for (const user of this.#users.values()) {
      if (openId && user.feishuOpenId === openId) return { ...user };
    }
    for (const user of this.#users.values()) {
      if (unionId && user.feishuUnionId === unionId) return { ...user };
    }
    for (const user of this.#users.values()) {
      if (userId && user.feishuUserId === userId) return { ...user };
    }
    return null;
  }

  listUsers() {
    return [...this.#users.values()]
      .map((user) => ({ ...user }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async createSession(session) {
    if (!session?.tokenHash || !session?.userId) throw new TypeError('Session token and user are required.');
    this.#sessions.set(session.tokenHash, { ...session });
    return { ...session };
  }

  getSession(tokenHash) {
    const session = this.#sessions.get(tokenHash);
    if (!session) return null;
    const user = this.#users.get(session.userId);
    if (!user) return null;
    return { ...session, user: { ...user } };
  }

  async deleteSession(tokenHash) {
    return this.#sessions.delete(tokenHash);
  }

  async deleteSessionsForUser(userId) {
    let count = 0;
    for (const [hash, session] of this.#sessions) {
      if (session.userId === userId) {
        this.#sessions.delete(hash);
        count += 1;
      }
    }
    return count;
  }

  async deleteExpiredSessions(now = Date.now()) {
    let count = 0;
    for (const [hash, session] of this.#sessions) {
      if (new Date(session.expiresAt).getTime() <= now) {
        this.#sessions.delete(hash);
        count += 1;
      }
    }
    return count;
  }

  async getState(key) {
    return this.#state.get(key) ?? null;
  }

  async setState(key, value) {
    this.#state.set(key, { value, updatedAt: new Date().toISOString() });
    return this.getState(key);
  }

  async transaction(fn) {
    return fn(this);
  }

  async close() {}

  clear() {
    this.#users.clear();
    this.#sessions.clear();
    this.#state.clear();
  }
}
