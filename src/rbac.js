import { forbidden, unauthorized } from './errors.js';

export const ROLES = Object.freeze(['admin', 'manager', 'employee']);

/**
 * These are examples, not a fixed domain model. Applications can supply their
 * own role -> permission map while keeping the same guard API.
 */
export const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  admin: Object.freeze(['*']),
  manager: Object.freeze([
    'profile:read',
    'users:read',
    'forms:read',
    'forms:write:own',
    'submissions:read:own',
    'reminders:send'
  ]),
  employee: Object.freeze([
    'profile:read',
    'forms:read:assigned',
    'submissions:create:assigned',
    'submissions:read:own'
  ])
});

function normalizePermissions(map) {
  const normalized = new Map();
  for (const role of ROLES) {
    const values = map[role] || DEFAULT_ROLE_PERMISSIONS[role] || [];
    if (!Array.isArray(values)) throw new TypeError(`Permissions for role "${role}" must be an array.`);
    normalized.set(role, Object.freeze(values.map((value) => String(value).trim()).filter(Boolean)));
  }
  return normalized;
}

function ownerIdFrom(context = {}) {
  if (context.ownerId !== undefined && context.ownerId !== null) return context.ownerId;
  if (context.resource && typeof context.resource === 'object') {
    return context.resource[context.ownerField || 'ownerId'];
  }
  return undefined;
}

function hasModifier(permission, modifier) {
  return permission.endsWith(`:${modifier}`);
}

function grantMatches(grant, permission) {
  if (grant === '*' || grant === permission) return true;
  if (grant.endsWith(':*')) {
    const prefix = grant.slice(0, -1);
    return permission.startsWith(prefix);
  }
  return false;
}

/**
 * Create an RBAC guard.
 *
 * `can(user, 'forms:write:own', { ownerId: user.id })` evaluates both the
 * permission and the ownership constraint. The caller is responsible for
 * supplying the resource ownership facts; this module never reads form tables.
 */
export function createRbac({ rolePermissions = DEFAULT_ROLE_PERMISSIONS } = {}) {
  if (!rolePermissions || typeof rolePermissions !== 'object') {
    throw new TypeError('rolePermissions must be an object.');
  }
  const grants = normalizePermissions(rolePermissions);

  function permissionsFor(user) {
    return grants.get(user?.role) || Object.freeze([]);
  }

  function can(user, permission, context = {}) {
    if (!user || user.status === 'disabled') return false;
    const requested = String(permission || '').trim();
    if (!requested) return false;
    const granted = permissionsFor(user);

    const permitted = granted.some((grant) => grantMatches(grant, requested));
    if (!permitted) return false;

    // A global wildcard is an explicit administrative override, including for
    // ownership-scoped permissions such as submissions:read:own.
    if (granted.includes('*')) return true;

    if (hasModifier(requested, 'own')) {
      const ownerId = ownerIdFrom(context);
      return ownerId !== undefined && ownerId !== null && String(ownerId) === String(user.id);
    }
    if (hasModifier(requested, 'assigned')) {
      return context.assigned === true;
    }
    return true;
  }

  function requirePermission(user, permission, context = {}) {
    if (!user) throw unauthorized();
    if (!can(user, permission, context)) throw forbidden();
    return user;
  }

  function requireRole(user, roles) {
    if (!user) throw unauthorized();
    const allowed = Array.isArray(roles) ? roles : [roles];
    if (!allowed.includes(user.role)) throw forbidden();
    return user;
  }

  return Object.freeze({
    roles: ROLES,
    can,
    permissionsFor,
    requirePermission,
    requireRole,
    authorize: requirePermission
  });
}

export const defaultRbac = createRbac();
