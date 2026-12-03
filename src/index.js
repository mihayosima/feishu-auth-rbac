export { createAuth, publicUser } from './auth.js';
export { normalizeConfig, publicConfig, roleForEmail } from './config.js';
export { AuthError, FeishuError, toHttpError } from './errors.js';
export { FeishuClient } from './feishu/client.js';
export { createAuthHandler, jsonResponse } from './http/handler.js';
export { createNodeHandler, sendWebResponse, toWebRequest } from './http/node.js';
export { createRbac, defaultRbac, DEFAULT_ROLE_PERMISSIONS, ROLES } from './rbac.js';
export { SessionManager, parseCookies } from './sessions.js';
export { MemoryStore } from './stores/memory.js';
export { SqliteStore } from './stores/sqlite.js';
export { syncFeishuContacts, upsertFeishuUser } from './users.js';
export { normalizeEmail } from './util.js';

export const VERSION = '0.1.0';
