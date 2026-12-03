import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../src/errors.js';
import { createRbac } from '../src/rbac.js';

const rbac = createRbac();

test('admin wildcard grants every permission', () => {
  const admin = { id: 'u1', role: 'admin', status: 'active' };
  assert.equal(rbac.can(admin, 'users:write'), true);
  assert.equal(rbac.can(admin, 'forms:delete'), true);
  assert.equal(rbac.can(admin, 'submissions:read:own', { ownerId: 'someone-else' }), true);
});

test('manager can manage owned resources but not another manager resource', () => {
  const manager = { id: 'u2', role: 'manager', status: 'active' };
  assert.equal(rbac.can(manager, 'forms:write:own', { ownerId: 'u2' }), true);
  assert.equal(rbac.can(manager, 'forms:write:own', { ownerId: 'u3' }), false);
  assert.equal(rbac.can(manager, 'forms:write:own'), false);
  assert.equal(rbac.can(manager, 'users:read'), true);
  assert.equal(rbac.can(manager, 'users:write'), false);
});

test('employee access requires assignment or ownership', () => {
  const employee = { id: 'u3', role: 'employee', status: 'active' };
  assert.equal(rbac.can(employee, 'forms:read:assigned', { assigned: true }), true);
  assert.equal(rbac.can(employee, 'forms:read:assigned', { assigned: false }), false);
  assert.equal(rbac.can(employee, 'submissions:read:own', { ownerId: 'u3' }), true);
  assert.equal(rbac.can(employee, 'submissions:read:own', { ownerId: 'u4' }), false);
  assert.equal(rbac.can(employee, 'users:read'), false);
});

test('disabled users and unknown permissions are denied', () => {
  assert.equal(rbac.can({ id: 'u1', role: 'admin', status: 'disabled' }, 'users:write'), false);
  assert.equal(rbac.can({ id: 'u1', role: 'admin', status: 'active' }, 'unknown:permission'), true);
  assert.equal(rbac.can({ id: 'u3', role: 'employee', status: 'active' }, 'unknown:permission'), false);
});

test('requirePermission throws an AuthError', () => {
  assert.throws(
    () => rbac.requirePermission({ id: 'u3', role: 'employee', status: 'active' }, 'users:write'),
    (error) => error instanceof AuthError && error.status === 403
  );
});
