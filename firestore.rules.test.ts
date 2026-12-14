/**
 * Security Rules Verification Suite for RISE (Dirty Dozen Adversarial Payloads)
 * Designed for @firebase/rules-unit-testing against Firestore Emulator.
 */
import assert from 'node:assert/strict';

export interface RuleTestCase {
  id: string;
  description: string;
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  operation: 'create' | 'update' | 'get' | 'list';
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}

export const dirtyDozenCases: RuleTestCase[] = [
  {
    id: 'DD-01',
    description: 'Unauthenticated task create must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: null,
    operation: 'create',
    payload: { ownerId: 'user_1', title: 'Test', stage: 'tasks' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    description: 'Unverified email write must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: false },
    operation: 'create',
    payload: { ownerId: 'user_1', title: 'Test', stage: 'tasks' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    description: 'Cross-tenant task list must be denied',
    path: '/users/user_1/tasks',
    auth: { uid: 'user_2', email_verified: true },
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    description: 'OwnerId spoofing on create must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'create',
    payload: { ownerId: 'user_2', title: 'Spoofed', stage: 'tasks' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    description: 'Shadow field injection must be denied by hasOnly',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'create',
    payload: { ownerId: 'user_1', title: 'Valid', stage: 'tasks', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    description: 'Invalid path variable ID poisoning must be denied',
    path: '/users/user_1/tasks/bad$id!@#',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'create',
    payload: { ownerId: 'user_1', title: 'Valid', stage: 'tasks' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    description: 'Oversized title (>200 chars) must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'create',
    payload: { ownerId: 'user_1', title: 'x'.repeat(201), stage: 'tasks' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    description: 'Client-forged createdAt timestamp must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'create',
    payload: { ownerId: 'user_1', title: 'Forged time', createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    description: 'Mutating immutable ownerId on update must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'update',
    payload: { ownerId: 'user_2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    description: 'Archiving a non-completed task must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'update',
    payload: { stage: 'ongoing', archived: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    description: 'Invalid stage enum must be denied',
    path: '/users/user_1/tasks/task_1',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'update',
    payload: { stage: 'backlog' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    description: 'Out-of-bounds windowWidth preference must be denied',
    path: '/users/user_1/preferences/layout',
    auth: { uid: 'user_1', email_verified: true },
    operation: 'update',
    payload: { windowWidth: 5000 },
    expected: 'PERMISSION_DENIED',
  },
];

assert.equal(dirtyDozenCases.length, 12);
