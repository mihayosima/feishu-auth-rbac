import { roleForEmail } from './config.js';
import { createId, normalizeEmail, syntheticEmail } from './util.js';

function mergedRole(existingRole, email, config) {
  const assigned = roleForEmail(config, email);
  // Existing explicit roles are never downgraded. An employee can be
  // promoted by the bootstrap list, which is useful for the first sync.
  return existingRole === 'employee' && assigned !== 'employee' ? assigned : existingRole;
}

function emailForUpdate(store, existing, profile) {
  if (!profile.email || profile.email === existing.email) return existing.email;
  const conflict = store.findUserByEmail(profile.email);
  return conflict && conflict.id !== existing.id ? existing.email : profile.email;
}

/**
 * Link or create a local user from a Feishu profile.
 *
 * Matching order is stable:
 *   1. open_id
 *   2. union_id
 *   3. user_id
 *   4. email, only when the local account is not linked to another Feishu user
 *
 * Existing admin/manager roles are preserved. This is deliberate: Feishu is an
 * identity provider, not the authoritative source of application roles.
 */
export async function upsertFeishuUser(store, profile, config) {
  if (!profile?.openId) throw new TypeError('Feishu profile openId is required.');
  let existing = store.findUserByFeishu({
    openId: profile.openId,
    unionId: profile.unionId,
    userId: profile.userId
  });
  if (!existing && profile.email) {
    const byEmail = store.findUserByEmail(profile.email);
    if (byEmail && (!byEmail.feishuOpenId || byEmail.feishuOpenId === profile.openId)) {
      existing = byEmail;
    }
  }

  if (existing) {
    const email = emailForUpdate(store, existing, profile);
    const nextStatus = profile.active === false && existing.source === 'feishu'
      ? 'disabled'
      : existing.status;
    const next = await store.updateUser(existing.id, {
      email,
      name: profile.name || existing.name,
      role: mergedRole(existing.role, profile.email, config),
      status: nextStatus,
      source: 'feishu',
      jobTitle: profile.jobTitle || existing.jobTitle || '',
      avatarUrl: profile.avatarUrl || existing.avatarUrl || null,
      feishuOpenId: profile.openId,
      feishuUnionId: profile.unionId || existing.feishuUnionId || null,
      feishuUserId: profile.userId || existing.feishuUserId || null,
      feishuSyncedAt: new Date().toISOString()
    });
    return { user: next, created: false, linked: !existing.feishuOpenId };
  }

  let email = normalizeEmail(profile.email);
  if (!email || store.findUserByEmail(email)) email = syntheticEmail(profile);
  if (store.findUserByEmail(email)) email = syntheticEmail({ ...profile, openId: createId('feishu') });

  const user = await store.createUser({
    id: createId('usr'),
    email,
    name: profile.name || 'Feishu user',
    role: roleForEmail(config, profile.email),
    status: profile.active === false ? 'disabled' : 'active',
    source: 'feishu',
    team: '',
    jobTitle: profile.jobTitle || '',
    locale: config.defaultLocale,
    avatarUrl: profile.avatarUrl || null,
    feishuOpenId: profile.openId,
    feishuUnionId: profile.unionId || null,
    feishuUserId: profile.userId || null,
    feishuSyncedAt: new Date().toISOString()
  });
  return { user, created: true, linked: false };
}

export async function syncFeishuContacts(store, client, config) {
  const profiles = await client.listContactProfiles();
  const result = { total: profiles.length, created: 0, updated: 0, linked: 0, skipped: 0 };
  const write = async (tx) => {
    for (const profile of profiles) {
      try {
        const saved = await upsertFeishuUser(tx, profile, config);
        if (saved.created) result.created += 1;
        else result.updated += 1;
        if (saved.linked) result.linked += 1;
      } catch (error) {
        result.skipped += 1;
        result.errors = result.errors || [];
        result.errors.push({ openId: profile.openId, message: error.message });
      }
    }
  };
  if (typeof store.transaction === 'function') await store.transaction(write);
  else await write(store);

  const lastSyncedAt = new Date().toISOString();
  await store.setState('feishu.contacts.lastSyncedAt', lastSyncedAt);
  return { ...result, lastSyncedAt };
}
