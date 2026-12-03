import { AuthError, forbidden, unauthorized } from './errors.js';
import { isExpired, randomToken, safeEqual, sha256 } from './util.js';

export function parseCookies(header = '') {
  const cookies = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

function headerValue(request, name) {
  if (!request?.headers) return '';
  if (typeof request.headers.get === 'function') return request.headers.get(name) || '';
  return request.headers[name] || request.headers[name.toLowerCase()] || '';
}

function requestMeta(request) {
  return {
    userAgent: String(headerValue(request, 'user-agent') || '').slice(0, 300),
    ip: String(request?.socket?.remoteAddress || request?.ip || '')
  };
}

/**
 * Opaque server-side sessions. Only a SHA-256 hash of the cookie token is
 * stored; the raw token never appears in the database.
 */
export class SessionManager {
  constructor({ store, config, clock = Date.now }) {
    if (!store) throw new TypeError('A session store is required.');
    if (!config) throw new TypeError('A normalized config is required.');
    this.store = store;
    this.config = config;
    this.clock = clock;
  }

  async create(user, request = null) {
    const token = randomToken(32);
    const csrfToken = randomToken(32);
    const now = this.clock();
    const expiresAt = new Date(now + this.config.sessionTtlMs).toISOString();
    const meta = requestMeta(request);
    const session = {
      tokenHash: sha256(token),
      userId: user.id,
      csrfToken,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      lastSeenAt: new Date(now).toISOString(),
      userAgent: meta.userAgent,
      ip: meta.ip
    };
    await this.store.createSession(session);
    return {
      user,
      session,
      token,
      csrfToken,
      expiresAt,
      cookie: this.serializeCookie(token, expiresAt)
    };
  }

  async authenticate(request) {
    const token = this.readToken(request);
    if (!token) return null;
    const session = await this.store.getSession(sha256(token));
    if (!session) return null;
    if (isExpired(session.expiresAt, this.clock) || session.user.status !== 'active') {
      await this.store.deleteSession(session.tokenHash);
      return null;
    }
    return { user: session.user, session };
  }

  async requireUser(request) {
    const authenticated = await this.authenticate(request);
    if (!authenticated) throw unauthorized();
    return authenticated;
  }

  async destroy(request) {
    const token = this.readToken(request);
    if (token) await this.store.deleteSession(sha256(token));
    return this.clearCookie();
  }

  async destroyAllForUser(userId) {
    return this.store.deleteSessionsForUser(userId);
  }

  async cleanupExpired() {
    return this.store.deleteExpiredSessions(this.clock());
  }

  requireCsrf(request, session) {
    if (!session) throw unauthorized();
    const provided = String(headerValue(request, 'x-csrf-token') || '');
    if (!provided || !safeEqual(provided, session.csrfToken)) {
      throw forbidden('CSRF validation failed.');
    }
    return true;
  }

  readToken(request) {
    const header = headerValue(request, 'cookie');
    return parseCookies(header)[this.config.cookieName] || '';
  }

  serializeCookie(token, expiresAt) {
    const maxAge = Math.max(0, Math.floor((new Date(expiresAt).getTime() - this.clock()) / 1000));
    const parts = [
      `${this.config.cookieName}=${encodeURIComponent(token)}`,
      `Path=${this.config.cookiePath}`,
      'HttpOnly',
      `SameSite=${this.config.cookieSameSite}`,
      `Max-Age=${maxAge}`
    ];
    if (this.config.cookieSecure) parts.push('Secure');
    return parts.join('; ');
  }

  clearCookie() {
    const parts = [
      `${this.config.cookieName}=`,
      `Path=${this.config.cookiePath}`,
      'HttpOnly',
      `SameSite=${this.config.cookieSameSite}`,
      'Max-Age=0'
    ];
    if (this.config.cookieSecure) parts.push('Secure');
    return parts.join('; ');
  }
}

export function assertSessionCsrf(request, session) {
  if (!session) throw new AuthError(401, 'AUTH_REQUIRED', 'Authentication is required.');
  const provided = String(headerValue(request, 'x-csrf-token') || '');
  if (!provided || !safeEqual(provided, session.csrfToken)) {
    throw forbidden('CSRF validation failed.');
  }
}
