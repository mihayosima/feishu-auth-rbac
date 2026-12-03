export class FeishuBrowserError extends Error {
  constructor(message, { code = null, detail = null } = {}) {
    super(message);
    this.name = 'FeishuBrowserError';
    this.code = code;
    this.detail = detail;
  }
}

let sdkPromise = null;

export function isFeishuClient(userAgent = globalThis.navigator?.userAgent || '') {
  return /Lark|Feishu|飞书/i.test(userAgent);
}

export function loadFeishuSdk(url, { timeoutMs = 10_000 } = {}) {
  if (globalThis.window?.tt?.requestAccess) return Promise.resolve();
  if (sdkPromise) return sdkPromise;
  if (typeof document === 'undefined') {
    return Promise.reject(new FeishuBrowserError('The Feishu SDK can only be loaded in a browser.'));
  }
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    const timer = setTimeout(() => {
      script.remove();
      reject(new FeishuBrowserError('Feishu SDK load timed out.'));
    }, timeoutMs);
    script.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      reject(new FeishuBrowserError('Feishu SDK could not be loaded.'));
    };
    document.head.appendChild(script);
  }).catch((error) => {
    sdkPromise = null;
    throw error;
  });
  return sdkPromise;
}

function bridge() {
  return globalThis.window?.tt?.requestAccess ? globalThis.window.tt : globalThis.window?.h5sdk;
}

async function waitForBridge({ timeoutMs = 8_000 } = {}) {
  const h5sdk = globalThis.window?.h5sdk;
  if (h5sdk?.ready) {
    await Promise.race([
      new Promise((resolve) => h5sdk.ready(resolve)),
      new Promise((_, reject) => setTimeout(() => reject(new FeishuBrowserError('Feishu JSAPI did not become ready.')), timeoutMs))
    ]);
  }
  const value = bridge();
  if (!value?.requestAccess) throw new FeishuBrowserError('Feishu requestAccess is unavailable.');
  return value;
}

/**
 * Run tt.requestAccess inside the Feishu client and return its one-time code.
 * This function intentionally performs no network request itself.
 */
export async function requestFeishuAccessCode({
  appId,
  jsSdkUrl = 'https://lf-scm-cn.feishucdn.com/lark/op/h5-js-sdk-1.5.44.js',
  timeoutMs = 10_000
} = {}) {
  await loadFeishuSdk(jsSdkUrl, { timeoutMs });
  const api = await waitForBridge({ timeoutMs });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new FeishuBrowserError('Feishu authorization timed out.')), timeoutMs);
    api.requestAccess({
      appID: appId,
      scopeList: [],
      success(result) {
        clearTimeout(timer);
        if (result?.code) resolve(result.code);
        else reject(new FeishuBrowserError('Feishu did not return an access code.'));
      },
      fail(result) {
        clearTimeout(timer);
        reject(new FeishuBrowserError(result?.errMsg || 'Feishu authorization was cancelled.'));
      }
    });
  });
}

export async function loginWithFeishu({
  appId,
  jsSdkUrl,
  endpoint = '/api/auth/feishu',
  fetchImpl = globalThis.fetch,
  request = {}
} = {}) {
  if (typeof fetchImpl !== 'function') throw new FeishuBrowserError('A fetch implementation is required.');
  const code = await requestFeishuAccessCode({ appId, jsSdkUrl, ...request });
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code })
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // Keep the HTTP status below.
  }
  if (!response.ok) {
    const error = new FeishuBrowserError(payload?.error?.message || `Login request failed with HTTP ${response.status}.`, {
      code: payload?.error?.code || null,
      detail: payload?.error || null
    });
    throw error;
  }
  return payload;
}

export async function getFeishuPublicConfig({
  endpoint = '/api/feishu/config',
  fetchImpl = globalThis.fetch
} = {}) {
  const response = await fetchImpl(endpoint, { credentials: 'same-origin' });
  if (!response.ok) throw new FeishuBrowserError(`Feishu config request failed with HTTP ${response.status}.`);
  return response.json();
}
