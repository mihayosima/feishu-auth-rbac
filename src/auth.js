import { normalizeConfig, publicConfig as buildPublicConfig } from './config.js';
import { AuthError, FeishuError } from './errors.js';
import { FeishuClient } from './feishu/client.js';
import { createRbac, defaultRbac } from './rbac.js';
import { SessionManager } from './sessions.js';
import { upsertFeishuUser, syncFeishuContacts } from './users.js';
import { MemoryStore } from './stores/memory.js';

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    source: user.source || 'local',
    team: user.team || '',
    jobTitle: user.jobTitle || '',
    locale: user.locale || 'zh-CN',
    avatarUrl: user.avatarUrl || null,
    feishuLinked: Boolean(user.feishuOpenId)
  };
}

/**
 * Compose the auth service from a store, Feishu client, session manager and
 * RBAC policy. All pieces are replaceable; this is intentionally not tied to
 * Express, Next.js, SQLite or a particular user table schema.
 */
export function createAuth({
  config: inputConfig = {},
  store = new MemoryStore(),
  feishu = null,
  rbac = null,
  rolePermissions = null,
  clock = Date.now
} = {}) {
  const config = inputConfig?.enabled === undefined ? normalizeConfig(inputConfig) : inputConfig;
  if (!store) throw new TypeError('A store is required.');
  const client = feishu || new FeishuClient(config);
  const guard = rbac || (rolePermissions ? createRbac({ rolePermissions }) : defaultRbac);
  const sessions = new SessionManager({ store, config, clock });

  async function loginWithFeishuCode(code, request = null) {
    if (!config.enabled) {
      throw new AuthError(503, 'FEISHU_NOT_CONFIGURED', 'Feishu login is not configured.');
    }
    const profile = await client.exchangeCode(code);
    const saved = await upsertFeishuUser(store, profile, config);
    if (saved.user.status !== 'active') {
      throw new AuthError(403, 'ACCOUNT_DISABLED', 'This account is disabled.');
    }
    const createdSession = await sessions.create(saved.user, request);
    return {
      user: publicUser(saved.user),
      created: saved.created,
      linked: saved.linked,
      csrfToken: createdSession.csrfToken,
      expiresAt: createdSession.expiresAt,
      cookie: createdSession.cookie
    };
  }

  async function authenticate(request) {
    return sessions.authenticate(request);
  }

  async function requireUser(request) {
    return sessions.requireUser(request);
  }

  async function logout(request) {
    return sessions.destroy(request);
  }

  async function syncContacts() {
    if (!config.enabled) throw new AuthError(503, 'FEISHU_NOT_CONFIGURED', 'Feishu is not configured.');
    if (!config.contactSyncEnabled) {
      throw new AuthError(409, 'FEISHU_CONTACT_SYNC_DISABLED', 'Feishu contact sync is disabled.');
    }
    try {
      return await syncFeishuContacts(store, client, config);
    } catch (error) {
      if (error instanceof FeishuError) throw error;
      throw new FeishuError(error.message);
    }
  }

  return Object.freeze({
    config,
    store,
    feishu: client,
    rbac: guard,
    sessions,
    loginWithFeishuCode,
    authenticate,
    requireUser,
    logout,
    syncContacts,
    publicConfig: () => buildPublicConfig(config),
    publicUser,
    roleForEmail: (email) => {
      const normalized = String(email || '').trim().toLowerCase();
      if (normalized && config.adminEmails.includes(normalized)) return 'admin';
      if (normalized && config.managerEmails.includes(normalized)) return 'manager';
      return 'employee';
    }
  });
}
