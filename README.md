# Feishu Auth RBAC

Reusable **Feishu / Lark H5 SSO + opaque sessions + role-based access control** toolkit for Node.js.

This repository extracts the authentication and permission layer used by KEPIN Table Builder into a standalone, dependency-free module. It is deliberately not tied to that product's forms, database or frontend.

## Features

- Feishu JSAPI `tt.requestAccess` browser helper;
- server-side code exchange with the Feishu Open Platform;
- Feishu contact matching by `open_id`, `union_id`, `user_id` or email;
- contact directory sync, including nested departments;
- opaque, server-side sessions with CSRF protection and HttpOnly cookies;
- role model: `admin`, `manager`, `employee`;
- configurable permission policies, including ownership and assignment scopes;
- framework-neutral Fetch API handler;
- plain `node:http` adapter;
- in-memory store for tests and SQLite store for Node 22+;
- no runtime npm dependencies;
- tests using the built-in Node test runner.

## Requirements

- Node.js **22+**. The SQLite store uses `node:sqlite`.
- A Feishu enterprise self-built application.
- HTTPS in production. Feishu H5 trusted domains cannot be a plain HTTP IP.

## Repository layout

```text
src/
  auth.js                 compose service
  config.js               env/config normalization
  errors.js               typed errors
  rbac.js                 role/permission guards
  sessions.js             opaque session manager
  users.js                Feishu user upsert + contact sync
  feishu/client.js        Feishu Open Platform client
  http/handler.js         framework-neutral Fetch handler
  http/node.js            node:http adapter
  stores/memory.js        in-memory store
  stores/sqlite.js        SQLite store
  browser/feishu-login.js browser-only JSAPI helper
examples/server.js        runnable demo API + login page
test/                     Node test suite
```

## Quick start

```js
import http from 'node:http';
import {
  createAuth,
  createAuthHandler,
  createNodeHandler,
  normalizeConfig,
  SqliteStore
} from 'feishu-auth-rbac';

const config = normalizeConfig({
  ...process.env,
  cookieSecure: true
});

const store = new SqliteStore({ filename: 'auth.db' });
const auth = createAuth({ config, store });
const api = createNodeHandler(createAuthHandler(auth));

http.createServer(api).listen(3000);
```

The auth handler exposes:

```text
POST /api/auth/feishu         exchange a JSAPI code, create session
GET  /api/auth/session        current user + CSRF token
POST /api/auth/logout         clear the session
GET  /api/feishu/config       public appId / SDK / feature flags
POST /api/feishu/sync         sync contacts (admin permission + CSRF)
GET  /api/feishu/contacts/state last sync metadata
```

## Browser integration

The browser helper is a separate export so server code never touches `window`:

```html
<script type="module">
  import {
    getFeishuPublicConfig,
    loginWithFeishu
  } from '/browser/feishu-login.js';

  const config = await getFeishuPublicConfig();
  const result = await loginWithFeishu({
    appId: config.appId,
    jsSdkUrl: config.jsSdkUrl
  });
  console.log(result.user, result.csrfToken);
</script>
```

`loginWithFeishu` does three things:

1. loads the Feishu H5 JSSDK;
2. calls `tt.requestAccess` and obtains a one-time code;
3. posts `{ code }` to `/api/auth/feishu` with `credentials: 'same-origin'`.

Use it **inside the Feishu client**. Opening the page in Chrome does not provide `window.tt` and is expected to fail.

## Feishu console setup

Create an **enterprise self-built application** in the Feishu Open Platform:

1. Enable **Web App** capability.
2. Set desktop and mobile homepage to your HTTPS URL, including trailing slash:
   ```text
   https://app.example.com/
   ```
3. Add the domain to **H5 trusted domain**:
   ```text
   app.example.com
   ```
4. Add the redirect URL, including trailing slash:
   ```text
   https://app.example.com/
   ```
5. Add the permissions needed for contacts:
   ```text
   contact:contact.base:readonly
   contact:department.organize:readonly
   contact:user.base:readonly
   contact:user.email:readonly
   contact:user.employee_id:readonly
   ```
6. For reminder cards also add:
   ```text
   im:message:send_as_bot
   ```
7. Set **contact permission scope** to all members if you want nested department sync.
8. Publish a version and have a tenant administrator install it.
9. Add the app to the user's availability scope.

The most common cause of "Feishu login fails" is testing outside Feishu, using the old HTTP URL, forgetting to publish after changing the homepage, or having a redirect URL without the trailing slash.

## Configuration

`normalizeConfig` accepts either camelCase properties or the corresponding environment variables:

| Option | Environment | Default |
|---|---|---|
| `appId` | `FEISHU_APP_ID` | empty |
| `appSecret` | `FEISHU_APP_SECRET` | empty |
| `h5BaseUrl` | `FEISHU_H5_URL` / `APP_ORIGIN` | `http://127.0.0.1:3000` |
| `cookieName` | `SESSION_COOKIE_NAME` | `feishu_auth_session` |
| `cookieSecure` | `COOKIE_SECURE` | `false` |
| `sessionTtlMs` | `SESSION_TTL_DAYS` | 7 days |
| `adminEmails` | `FEISHU_ADMIN_EMAILS` | empty |
| `managerEmails` | `FEISHU_MANAGER_EMAILS` | empty |
| `contactSyncEnabled` | `FEISHU_CONTACT_SYNC_ENABLED` | `true` |
| `botEnabled` | `FEISHU_BOT_ENABLED` | `false` |
| `mock` | `FEISHU_MOCK` | `false` |

`adminEmails` and `managerEmails` are comma-separated, case-insensitive email lists. They are **bootstrap mappings**, not a live sync of Feishu administrator roles.

## RBAC

Default example policy:

```js
import { createRbac } from 'feishu-auth-rbac';

const rbac = createRbac();

rbac.can(admin, 'users:write');                       // true
rbac.can(manager, 'forms:write:own', { ownerId: manager.id });
rbac.can(employee, 'forms:read:assigned', { assigned: true });
rbac.requirePermission(user, 'users:write');          // throws AuthError(403)
```

Permission semantics:

- `*` is an administrative wildcard and bypasses ownership checks;
- `resource:*` matches a namespace;
- `resource:action:own` requires `context.ownerId === user.id`;
- `resource:action:assigned` requires `context.assigned === true`;
- disabled users are denied;
- unknown permissions are denied for non-admin roles.

Supply your own policy without changing the auth layer:

```js
const auth = createAuth({
  config,
  store,
  rolePermissions: {
    admin: ['*'],
    manager: ['profile:read', 'projects:write:own', 'members:read'],
    employee: ['profile:read', 'tasks:read:assigned']
  }
});
```

The module does not know what a "form", "project" or "task" is. Callers pass the ownership/assignment facts when checking a permission.

## User matching and role preservation

When a Feishu profile arrives, the store is searched in this order:

```text
feishu_open_id -> feishu_union_id -> feishu_user_id -> email
```

Email linking only happens when the local account is not already linked to another Feishu identity.

Existing roles are preserved:

- `admin` stays admin;
- `manager` stays manager;
- an `employee` can be promoted by the admin/manager email list;
- existing roles are never automatically downgraded.

This makes Feishu an identity provider, not the authoritative source of application roles. Manage roles in your own admin UI after the first sync.

## Contact sync

`POST /api/feishu/sync` requires a user with the `users:write` permission and a valid CSRF token. The default admin policy satisfies this.

```js
const result = await auth.syncContacts();
// { total, created, updated, linked, skipped, lastSyncedAt }
```

The client recursively requests `/contact/v3/departments/0/children` with `fetch_child=true`, then pages through users per department. Contact sync is disabled automatically when `contactSyncEnabled` is false.

## Stores

Both stores implement the same async interface:

```text
createUser, updateUser
findUserById, findUserByEmail, findUserByFeishu
listUsers
createSession, getSession, deleteSession
deleteSessionsForUser, deleteExpiredSessions
getState, setState
transaction
close
```

- `MemoryStore`: tests and demos.
- `SqliteStore`: local Node deployments; pass `{ filename }` or an existing `DatabaseSync`.
- Implement the interface for PostgreSQL, MySQL, D1, etc. without touching auth logic.

The SQLite store creates `users`, `sessions` and `integration_state` tables automatically. Use your own migration system if you need schema ownership.

## Security notes

- Session tokens are random, returned only in the HttpOnly cookie, and stored as SHA-256 hashes.
- `Secure` must be enabled in production (`cookieSecure: true`).
- Mutating requests require the session CSRF token in `x-csrf-token`.
- The app secret is only used server-side and is never returned by `/feishu/config`.
- The module deliberately does not implement local password login. Add a separate password provider if you need a break-glass account.
- Always enforce RBAC on the server. The browser helper only performs identity exchange.

## Tests

```bash
npm test
```

The suite covers RBAC, session expiry/CSRF/cookies, user linking, role bootstrap, contact sync and the Fetch handler.

## Extracted from

KEPIN Table Builder. The module keeps the behavior that proved useful in production while removing product-specific forms, SQLite schema and frontend code.

## License

Internal / UNLICENSED until a license is selected for distribution.
