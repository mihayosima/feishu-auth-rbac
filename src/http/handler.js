import { AuthError, FeishuError, toHttpError } from '../errors.js';

function json(data, status = 200, headers = {}) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
  responseHeaders.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers: responseHeaders });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new AuthError(400, 'INVALID_JSON', 'The request body must be valid JSON.');
  }
}

function normalizePath(value) {
  return `/${String(value || '').replace(/^\/+|\/+$/g, '')}`;
}

/**
 * A Web Fetch API handler. It works with Node's global Request/Response,
 * Cloudflare Workers, Bun and serverless runtimes without framework adapters.
 */
export function createAuthHandler(auth, {
  authPath = '/api/auth',
  feishuPath = '/api/feishu'
} = {}) {
  const authBase = normalizePath(authPath);
  const feishuBase = normalizePath(feishuPath);

  return async function handleAuthRequest(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    try {
      if (method === 'POST' && path === `${authBase}/feishu`) {
        const body = await readJson(request);
        if (!body.code) throw new AuthError(400, 'FEISHU_CODE_REQUIRED', 'A Feishu authorization code is required.');
        const result = await auth.loginWithFeishuCode(body.code, request);
        const headers = new Headers();
        headers.append('Set-Cookie', result.cookie);
        return json({
          user: result.user,
          csrfToken: result.csrfToken,
          expiresAt: result.expiresAt,
          created: result.created,
          linked: result.linked
        }, 200, headers);
      }

      if (method === 'GET' && path === `${authBase}/session`) {
        const authenticated = await auth.authenticate(request);
        if (!authenticated) return json({ user: null });
        return json({
          user: auth.publicUser(authenticated.user),
          csrfToken: authenticated.session.csrfToken,
          expiresAt: authenticated.session.expiresAt
        });
      }

      if (method === 'POST' && path === `${authBase}/logout`) {
        const authenticated = await auth.authenticate(request);
        if (authenticated) auth.sessions.requireCsrf(request, authenticated.session);
        const cookie = await auth.logout(request);
        const headers = new Headers();
        headers.append('Set-Cookie', cookie);
        return json({ ok: true }, 200, headers);
      }

      if (method === 'GET' && path === `${feishuBase}/config`) {
        return json(auth.publicConfig());
      }

      if (method === 'GET' && path === `${feishuBase}/contacts/state`) {
        const authenticated = await auth.requireUser(request);
        auth.rbac.requirePermission(authenticated.user, 'users:write');
        const state = await auth.store.getState('feishu.contacts.lastSyncedAt');
        return json({ state });
      }

      if (method === 'POST' && path === `${feishuBase}/sync`) {
        const authenticated = await auth.requireUser(request);
        auth.rbac.requirePermission(authenticated.user, 'users:write');
        auth.sessions.requireCsrf(request, authenticated.session);
        const result = await auth.syncContacts();
        return json(result);
      }

      return json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } }, 404);
    } catch (error) {
      if (!(error instanceof AuthError) && !(error instanceof FeishuError)) {
        console.error('[feishu-auth-rbac] request failed', error);
      }
      const mapped = toHttpError(error);
      return json(mapped.body, mapped.status);
    }
  };
}

export { json as jsonResponse };
