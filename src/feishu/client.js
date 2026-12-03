import { normalizeConfig, publicConfig } from '../config.js';
import { FeishuError } from '../errors.js';
import { normalizeEmail } from '../util.js';

function normalizeAuthProfile(data = {}) {
  return {
    openId: data.open_id || '',
    unionId: data.union_id || '',
    userId: data.user_id || '',
    name: data.name || data.en_name || '',
    email: normalizeEmail(data.email || data.enterprise_email || ''),
    avatarUrl: data.avatar_url || data.avatar?.avatar_240 || null,
    jobTitle: data.job_title || '',
    active: true
  };
}

function normalizeContactProfile(item = {}) {
  const status = item.status || {};
  return {
    openId: item.open_id || '',
    unionId: item.union_id || '',
    userId: item.user_id || '',
    name: item.name || item.en_name || '',
    email: normalizeEmail(item.email || item.enterprise_email || ''),
    avatarUrl: item.avatar?.avatar_240 || item.avatar?.avatar_72 || null,
    jobTitle: item.job_title || '',
    active: !(status.is_resigned || status.is_frozen || status.is_exited) && status.is_activated !== false
  };
}

function mockProfile(code) {
  const raw = String(code || '').slice(5);
  const email = normalizeEmail(raw.split('|')[0]);
  const name = raw.split('|')[1] || 'Feishu Demo User';
  return {
    openId: `ou_mock_${email.replace(/[^a-z0-9]/g, '_')}`,
    unionId: `on_mock_${email.replace(/[^a-z0-9]/g, '_')}`,
    userId: `mock_${email.split('@')[0]}`,
    name,
    email,
    avatarUrl: null,
    jobTitle: 'Feishu mock account',
    active: true
  };
}

/**
 * Small Feishu Open Platform client. It only covers the operations needed by
 * the auth module: JSAPI code exchange, contact traversal and an optional
 * interactive card send.
 */
export class FeishuClient {
  constructor(inputConfig, { fetchImpl = globalThis.fetch, clock = Date.now } = {}) {
    this.config = inputConfig?.enabled === undefined ? normalizeConfig(inputConfig) : inputConfig;
    if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
    this.fetchImpl = fetchImpl;
    this.clock = clock;
    this.cache = {
      appToken: null,
      appTokenExpiresAt: 0,
      tenantToken: null,
      tenantTokenExpiresAt: 0
    };
  }

  async request(path, { method = 'GET', body, token, headers = {} } = {}) {
    const requestHeaders = { Accept: 'application/json', ...headers };
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json; charset=utf-8';
    if (token) requestHeaders.Authorization = `Bearer ${token}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
    let response;
    try {
      response = await this.fetchImpl(`${this.config.openApiBase}${path}`, {
        method,
        headers: requestHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
    } catch (error) {
      throw new FeishuError('Feishu API could not be reached.', { detail: error.message });
    } finally {
      clearTimeout(timer);
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // The HTTP status remains useful when the body is not JSON.
    }
    if (!response.ok) {
      throw new FeishuError(payload?.msg || `Feishu API returned HTTP ${response.status}.`, {
        status: response.status,
        code: payload?.code ?? null,
        detail: payload
      });
    }
    if (payload && payload.code !== undefined && Number(payload.code) !== 0) {
      throw new FeishuError(payload.msg || 'Feishu API request failed.', {
        status: response.status,
        code: payload.code,
        detail: payload
      });
    }
    return payload || {};
  }

  async getAppAccessToken() {
    if (!this.config.enabled) throw new FeishuError('Feishu integration is not configured.');
    if (this.cache.appToken && this.clock() < this.cache.appTokenExpiresAt) return this.cache.appToken;
    const payload = await this.request('/open-apis/auth/v3/app_access_token/internal', {
      method: 'POST',
      body: { app_id: this.config.appId, app_secret: this.config.appSecret }
    });
    if (!payload.app_access_token) throw new FeishuError('Feishu did not return an app access token.');
    this.cache.appToken = payload.app_access_token;
    this.cache.appTokenExpiresAt = this.clock() + Math.max(30, Number(payload.expire || 7200) - 60) * 1000;
    return this.cache.appToken;
  }

  async getTenantAccessToken() {
    if (!this.config.enabled) throw new FeishuError('Feishu integration is not configured.');
    if (this.cache.tenantToken && this.clock() < this.cache.tenantTokenExpiresAt) return this.cache.tenantToken;
    const payload = await this.request('/open-apis/auth/v3/tenant_access_token/internal', {
      method: 'POST',
      body: { app_id: this.config.appId, app_secret: this.config.appSecret }
    });
    if (!payload.tenant_access_token) throw new FeishuError('Feishu did not return a tenant access token.');
    this.cache.tenantToken = payload.tenant_access_token;
    this.cache.tenantTokenExpiresAt = this.clock() + Math.max(30, Number(payload.expire || 7200) - 60) * 1000;
    return this.cache.tenantToken;
  }

  /**
   * Exchange the short-lived code returned by tt.requestAccess for a Feishu
   * user profile. The app access token flow is intentionally server-side only.
   */
  async exchangeCode(code) {
    if (this.config.mock && String(code || '').startsWith('mock:')) return mockProfile(code);
    if (!this.config.enabled) throw new FeishuError('Feishu integration is not configured.');
    if (!code) throw new FeishuError('A Feishu authorization code is required.');
    const appToken = await this.getAppAccessToken();
    const payload = await this.request('/open-apis/authen/v1/access_token', {
      method: 'POST',
      token: appToken,
      body: { grant_type: 'authorization_code', code }
    });
    const data = payload.data || {};
    let profile = normalizeAuthProfile(data);
    if (!profile.name && data.access_token) {
      const info = await this.request('/open-apis/authen/v1/user_info', { token: data.access_token });
      profile = normalizeAuthProfile(info.data || {});
    }
    if (!profile.openId) throw new FeishuError('Feishu did not return a user identity.');
    return profile;
  }

  async listDepartments() {
    const token = await this.getTenantAccessToken();
    const result = [{ departmentId: '0', name: 'Root' }];
    let pageToken = '';
    do {
      const query = new URLSearchParams({
        department_id_type: 'open_department_id',
        user_id_type: 'open_id',
        fetch_child: 'true',
        page_size: '50'
      });
      if (pageToken) query.set('page_token', pageToken);
      const payload = await this.request(`/open-apis/contact/v3/departments/0/children?${query}`, { token });
      const data = payload.data || {};
      for (const item of data.items || []) {
        if (item.open_department_id) result.push({ departmentId: item.open_department_id, name: item.name || '' });
      }
      pageToken = data.has_more ? data.page_token : '';
    } while (pageToken);
    return result;
  }

  async listUsersForDepartment(departmentId) {
    const token = await this.getTenantAccessToken();
    const users = [];
    let pageToken = '';
    do {
      const query = new URLSearchParams({
        department_id: departmentId,
        department_id_type: 'open_department_id',
        user_id_type: 'open_id',
        page_size: '50'
      });
      if (pageToken) query.set('page_token', pageToken);
      const payload = await this.request(`/open-apis/contact/v3/users/find_by_department?${query}`, { token });
      const data = payload.data || {};
      users.push(...(data.items || []));
      pageToken = data.has_more ? data.page_token : '';
    } while (pageToken);
    return users;
  }

  async listContactProfiles() {
    if (!this.config.enabled) throw new FeishuError('Feishu integration is not configured.');
    if (!this.config.contactSyncEnabled) throw new FeishuError('Feishu contact sync is disabled.');
    const departments = await this.listDepartments();
    const seen = new Set();
    const profiles = [];
    for (const department of departments) {
      const users = await this.listUsersForDepartment(department.departmentId);
      for (const item of users) {
        const profile = normalizeContactProfile(item);
        if (!profile.openId || seen.has(profile.openId)) continue;
        seen.add(profile.openId);
        profiles.push(profile);
      }
    }
    return profiles;
  }

  async sendCard(openId, card) {
    if (!this.config.enabled || !this.config.botEnabled) {
      return { sent: false, skipped: true, reason: 'feishu_bot_disabled' };
    }
    if (!openId) return { sent: false, skipped: true, reason: 'missing_open_id' };
    const token = await this.getTenantAccessToken();
    const payload = await this.request('/open-apis/im/v1/messages?receive_id_type=open_id', {
      method: 'POST',
      token,
      body: {
        receive_id: openId,
        msg_type: 'interactive',
        content: JSON.stringify(card)
      }
    });
    return { sent: true, messageId: payload.data?.message_id || null };
  }

  publicConfig() {
    return publicConfig(this.config);
  }
}
