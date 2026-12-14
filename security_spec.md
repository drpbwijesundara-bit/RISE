# RISE Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership**: Every task (`/users/{userId}/tasks/{taskId}`) and preference document (`/users/{userId}/preferences/{prefId}`) is strictly owned by `{userId}`, which must match `request.auth.uid` with `email_verified == true`.
2. **Path & ID Hardening**: Both `{userId}`, `{taskId}`, and `{prefId}` must satisfy `isValidId()` (`^[a-zA-Z0-9_\-]+$`, length 1..128). Only `prefId == 'layout'` is writable in `preferences`.
3. **Immutable Audit Fields**: `ownerId` and `createdAt` on tasks are immutable after creation.
4. **Server-Side Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
5. **Bounded Payloads**: `title` (1..200 chars), `notes` (0..800 chars), `stage` in `['tasks', 'ongoing', 'pending', 'completed']`, `priority` in `['normal', 'high']`, numeric bounds on `windowWidth` (340..720), `windowHeight` (520..1040), and split ratios (0.15..0.85).
6. **Workflow & Archive Integrity**: Only tasks in `'completed'` stage may set `archived: true`. Reopening a completed task must clear `archived: false` and `archivedAtMs: 0`.
7. **Default Deny**: All other paths are denied by the top-level catch-all rule.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Yield PERMISSION_DENIED)
1. **Unauthenticated Task Create**: `request.auth == null` creating `/users/u1/tasks/t1`.
2. **Unverified Email Write**: `email_verified == false` creating a task under own UID.
3. **Cross-Tenant Read/List**: User `u2` listing or reading `/users/u1/tasks`.
4. **OwnerId Spoofing on Create**: User `u1` creating `/users/u1/tasks/t1` with `ownerId: "u2"`.
5. **Shadow / Ghost Field Injection**: User `u1` creating a task with an extra field `isAdmin: true`.
6. **ID Poisoning**: Creating `/users/u1/tasks/bad$id!@#` or a 200-char taskId.
7. **Title Overflow / Empty Title**: `title: ""` or `title` with 201+ characters.
8. **Client Timestamp Forgery**: `createdAt` set to a forged past/future timestamp instead of `request.time`.
9. **Immutable Owner/CreatedAt Mutation**: Updating `ownerId` or `createdAt` on an existing task.
10. **Archiving Unfinished Task**: Setting `archived: true` while `stage == 'ongoing'`.
11. **Invalid Stage Enum**: Setting `stage: 'deleted'` or `'backlog'`.
12. **Out-of-Bounds Window Dimensions**: Setting `windowWidth: 5000` or `manualTasksRatio: 0.99` in `/users/u1/preferences/layout`.
