import crypto from 'node:crypto';

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
}

export function createId(prefix = 'id', bytes = 8) {
  return `${prefix}_${crypto.randomBytes(bytes).toString('base64url')}`;
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function nowIso(clock = Date.now) {
  return new Date(clock()).toISOString();
}

export function isExpired(value, clock = Date.now) {
  return new Date(value).getTime() <= clock();
}

export function syntheticEmail(profile) {
  const token = String(profile.openId || profile.unionId || createId('feishu'))
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 48);
  return `feishu-${token || crypto.randomBytes(6).toString('hex')}@feishu.local`;
}
