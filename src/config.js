const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULTS = Object.freeze({
  openApiBase: 'https://open.feishu.cn',
  jsSdkUrl: 'https://lf-scm-cn.feishucdn.com/lark/op/h5-js-sdk-1.5.44.js',
  h5BaseUrl: 'http://127.0.0.1:3000',
  cookieName: 'feishu_auth_session',
  cookiePath: '/',
  cookieSameSite: 'Lax',
  cookieSecure: false,
  sessionTtlMs: 7 * DAY_MS,
  defaultLocale: 'zh-CN',
  contactSyncEnabled: true,
  botEnabled: false,
  requestTimeoutMs: 15_000,
  mock: false
});

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function list(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim().toLowerCase()).filter(Boolean);
  return String(value || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function oneOf(value, values, fallback) {
  return values.includes(value) ? value : fallback;
}

/**
 * Normalise configuration from environment variables or a plain object.
 *
 * The object is deliberately framework-neutral. It can be built from
 * process.env in a Node service, or from bindings in a serverless runtime.
 */
export function normalizeConfig(input = {}) {
  const mock = bool(input.mock ?? input.FEISHU_MOCK, DEFAULTS.mock);
  const appId = String(input.appId ?? input.FEISHU_APP_ID ?? '').trim();
  const appSecret = String(input.appSecret ?? input.FEISHU_APP_SECRET ?? '').trim();
  const enabled = mock || Boolean(appId && appSecret);
  const h5BaseUrl = String(input.h5BaseUrl ?? input.FEISHU_H5_URL ?? input.APP_ORIGIN ?? DEFAULTS.h5BaseUrl)
    .trim()
    .replace(/\/+$/, '');
  const sessionTtlDays = input.sessionTtlDays ?? input.SESSION_TTL_DAYS;
  const sessionTtlMs = positiveNumber(
    input.sessionTtlMs ?? (sessionTtlDays ? Number(sessionTtlDays) * DAY_MS : undefined),
    DEFAULTS.sessionTtlMs
  );

  return Object.freeze({
    enabled,
    mock,
    appId: appId || (mock ? 'cli_mock' : ''),
    appSecret,
    openApiBase: String(input.openApiBase ?? input.FEISHU_OPEN_API_BASE ?? DEFAULTS.openApiBase).replace(/\/+$/, ''),
    jsSdkUrl: String(input.jsSdkUrl ?? input.FEISHU_JS_SDK_URL ?? DEFAULTS.jsSdkUrl),
    h5BaseUrl,
    cookieName: String(input.cookieName ?? input.SESSION_COOKIE_NAME ?? DEFAULTS.cookieName),
    cookiePath: String(input.cookiePath ?? DEFAULTS.cookiePath),
    cookieSameSite: oneOf(input.cookieSameSite, ['Lax', 'Strict', 'None'], DEFAULTS.cookieSameSite),
    cookieSecure: bool(input.cookieSecure ?? input.COOKIE_SECURE, DEFAULTS.cookieSecure),
    sessionTtlMs,
    defaultLocale: oneOf(input.defaultLocale ?? input.FEISHU_DEFAULT_LOCALE, ['en', 'zh-CN'], DEFAULTS.defaultLocale),
    adminEmails: list(input.adminEmails ?? input.FEISHU_ADMIN_EMAILS),
    managerEmails: list(input.managerEmails ?? input.FEISHU_MANAGER_EMAILS),
    contactSyncEnabled: bool(input.contactSyncEnabled ?? input.FEISHU_CONTACT_SYNC_ENABLED, DEFAULTS.contactSyncEnabled),
    botEnabled: bool(input.botEnabled ?? input.FEISHU_BOT_ENABLED, DEFAULTS.botEnabled),
    requestTimeoutMs: positiveNumber(input.requestTimeoutMs, DEFAULTS.requestTimeoutMs)
  });
}

export function roleForEmail(config, email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (normalized && config.adminEmails.includes(normalized)) return 'admin';
  if (normalized && config.managerEmails.includes(normalized)) return 'manager';
  return 'employee';
}

export function publicConfig(config) {
  return {
    enabled: config.enabled,
    appId: config.mock ? 'cli_mock' : (config.appId || null),
    jsSdkUrl: config.jsSdkUrl,
    h5Url: config.h5BaseUrl,
    contactSyncEnabled: config.enabled && config.contactSyncEnabled,
    botEnabled: config.enabled && config.botEnabled,
    mock: config.mock
  };
}
