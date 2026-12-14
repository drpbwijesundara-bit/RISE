import crypto from 'node:crypto';
import { ensureSchema, getSql, isDatabaseConfigured } from '../db/netlifyDb';
import type {
  LayoutPreferences,
  RiseTask,
  TaskPriority,
  WorkflowStage,
} from '../types/rise';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;
const VALID_TASK_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_STAGES = new Set<WorkflowStage>(['tasks', 'ongoing', 'pending', 'completed']);
const VALID_PRIORITIES = new Set<TaskPriority>(['normal', 'high']);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscode(passcode: string, storedHash: string): boolean {
  const [salt, hexHash] = storedHash.split(':');
  if (!salt || !hexHash) return false;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(passcode, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+([a-fA-F0-9]{32,128})$/.exec(header.trim());
  return match ? match[1] : null;
}

async function authenticateWorkspace(request: Request): Promise<string | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const sql = getSql();
  const rows = (await sql`
    SELECT workspace_id
    FROM rise_sessions
    WHERE token_hash = ${tokenHash} AND expires_at > NOW()
    LIMIT 1
  `) as { workspace_id: string }[];
  return rows[0]?.workspace_id ?? null;
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.json();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeStage(val: unknown): WorkflowStage {
  return typeof val === 'string' && VALID_STAGES.has(val as WorkflowStage)
    ? (val as WorkflowStage)
    : 'tasks';
}

function sanitizePriority(val: unknown): TaskPriority {
  return typeof val === 'string' && VALID_PRIORITIES.has(val as TaskPriority)
    ? (val as TaskPriority)
    : 'normal';
}

function sanitizeNumber(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function mapTaskRow(row: Record<string, unknown>, workspaceId: string): RiseTask {
  return {
    id: String(row.id),
    ownerId: workspaceId,
    title: String(row.title ?? ''),
    notes: String(row.notes ?? ''),
    stage: sanitizeStage(row.stage),
    priority: sanitizePriority(row.priority),
    archived: Boolean(row.archived),
    order: Number(row.sort_order ?? 1000),
    startedAtMs: Number(row.started_at_ms ?? 0),
    pendingAtMs: Number(row.pending_at_ms ?? 0),
    completedAtMs: Number(row.completed_at_ms ?? 0),
    archivedAtMs: Number(row.archived_at_ms ?? 0),
    createdAtMs: Number(row.created_at_ms ?? Date.now()),
    updatedAtMs: Number(row.updated_at_ms ?? Date.now()),
  };
}

export async function handleApiRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (path === '/api/health' && method === 'GET') {
    const configured = isDatabaseConfigured();
    if (!configured) {
      return jsonResponse({
        ok: true,
        provider: 'netlify-database',
        databaseConfigured: false,
      });
    }
    try {
      await ensureSchema();
      return jsonResponse({
        ok: true,
        provider: 'netlify-database',
        databaseConfigured: true,
      });
    } catch {
      return jsonResponse(
        {
          ok: false,
          provider: 'netlify-database',
          databaseConfigured: true,
          error: 'Database connection check failed.',
        },
        503
      );
    }
  }

  if (!isDatabaseConfigured()) {
    return jsonResponse(
      {
        error: 'Netlify Database (NETLIFY_DATABASE_URL) is not configured in this environment.',
        databaseConfigured: false,
      },
      503
    );
  }

  try {
    await ensureSchema();
    const sql = getSql();

    // Workspace Connect / Create
    if (path === '/api/workspace/connect' && method === 'POST') {
      const body = await parseJsonBody(request);
      if (!body) return jsonResponse({ error: 'Invalid request payload.' }, 400);

      const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : '';
      const passcode = typeof body.passcode === 'string' ? body.passcode : '';
      const mode = body.mode === 'create' ? 'create' : 'signin';

      if (!VALID_ID_RE.test(workspaceId)) {
        return jsonResponse(
          { error: 'Workspace ID must be 3–64 characters (letters, numbers, _ or -).' },
          400
        );
      }
      if (passcode.length < 6 || passcode.length > 128) {
        return jsonResponse({ error: 'Passcode must be 6–128 characters.' }, 400);
      }

      const existing = (await sql`
        SELECT id, passcode_hash
        FROM rise_workspaces
        WHERE id = ${workspaceId}
        LIMIT 1
      `) as { id: string; passcode_hash: string }[];

      if (mode === 'create') {
        if (existing.length > 0) {
          return jsonResponse({ error: 'Workspace ID already exists. Sign in instead.' }, 409);
        }
        const passcodeHash = hashPasscode(passcode);
        await sql`
          INSERT INTO rise_workspaces (id, passcode_hash)
          VALUES (${workspaceId}, ${passcodeHash})
        `;
      } else {
        if (existing.length === 0 || !verifyPasscode(passcode, existing[0].passcode_hash)) {
          return jsonResponse({ error: 'Invalid workspace ID or passcode.' }, 401);
        }
      }

      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = sha256Hex(token);
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();

      await sql`
        INSERT INTO rise_sessions (token_hash, workspace_id, expires_at)
        VALUES (${tokenHash}, ${workspaceId}, ${expiresAt})
      `;

      return jsonResponse({ token, workspaceId }, mode === 'create' ? 201 : 200);
    }

    if (path === '/api/workspace/logout' && method === 'POST') {
      const token = extractBearerToken(request);
      if (token) {
        const tokenHash = sha256Hex(token);
        await sql`DELETE FROM rise_sessions WHERE token_hash = ${tokenHash}`;
      }
      return jsonResponse({ ok: true });
    }

    // All task and preference endpoints require an authenticated workspace session
    const workspaceId = await authenticateWorkspace(request);
    if (!workspaceId) {
      return jsonResponse({ error: 'Workspace session required.' }, 401);
    }

    if (path === '/api/tasks' && method === 'GET') {
      const rows = (await sql`
        SELECT *
        FROM rise_tasks
        WHERE workspace_id = ${workspaceId}
        ORDER BY sort_order ASC, created_at_ms DESC
        LIMIT 500
      `) as Record<string, unknown>[];

      return jsonResponse({
        tasks: rows.map((r) => mapTaskRow(r, workspaceId)),
      });
    }

    if (path === '/api/tasks' && method === 'POST') {
      const body = await parseJsonBody(request);
      if (!body) return jsonResponse({ error: 'Invalid request payload.' }, 400);

      const id =
        typeof body.id === 'string' && VALID_TASK_ID_RE.test(body.id)
          ? body.id
          : `task_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
      if (!title) return jsonResponse({ error: 'Task title is required.' }, 400);

      const notes = typeof body.notes === 'string' ? body.notes.slice(0, 800) : '';
      const stage = sanitizeStage(body.stage);
      const priority = sanitizePriority(body.priority);
      const archived = stage === 'completed' ? Boolean(body.archived) : false;
      const sortOrder = sanitizeNumber(body.order, 1000, -1e9, 1e9);
      const now = Date.now();
      const startedAtMs = sanitizeNumber(body.startedAtMs, 0, 0, 1e14);
      const pendingAtMs = sanitizeNumber(body.pendingAtMs, 0, 0, 1e14);
      const completedAtMs = sanitizeNumber(body.completedAtMs, 0, 0, 1e14);
      const archivedAtMs = archived ? sanitizeNumber(body.archivedAtMs, now, 0, 1e14) : 0;

      const [inserted] = (await sql`
        INSERT INTO rise_tasks (
          id, workspace_id, title, notes, stage, priority, archived,
          sort_order, started_at_ms, pending_at_ms, completed_at_ms,
          archived_at_ms, created_at_ms, updated_at_ms
        )
        VALUES (
          ${id}, ${workspaceId}, ${title}, ${notes}, ${stage}, ${priority}, ${archived},
          ${sortOrder}, ${startedAtMs}, ${pendingAtMs}, ${completedAtMs},
          ${archivedAtMs}, ${now}, ${now}
        )
        RETURNING *
      `) as Record<string, unknown>[];

      return jsonResponse({ task: mapTaskRow(inserted, workspaceId) }, 201);
    }

    if (path === '/api/tasks/import' && method === 'POST') {
      const body = await parseJsonBody(request);
      const items = Array.isArray(body?.tasks) ? body.tasks.slice(0, 100) : [];
      const now = Date.now();
      let imported = 0;

      for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const t = raw as Record<string, unknown>;
        const title = typeof t.title === 'string' ? t.title.trim().slice(0, 200) : '';
        if (!title) continue;

        const rawId = typeof t.id === 'string' ? t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) : '';
        const id = rawId || `task_${now}_${crypto.randomBytes(4).toString('hex')}`;
        const notes = typeof t.notes === 'string' ? t.notes.slice(0, 800) : '';
        const stage = sanitizeStage(t.stage);
        const priority = sanitizePriority(t.priority);
        const archived = stage === 'completed' ? Boolean(t.archived) : false;
        const sortOrder = sanitizeNumber(t.order, 1000, -1e9, 1e9);
        const startedAtMs = sanitizeNumber(t.startedAtMs, 0, 0, 1e14);
        const pendingAtMs = sanitizeNumber(t.pendingAtMs, 0, 0, 1e14);
        const completedAtMs = sanitizeNumber(t.completedAtMs, 0, 0, 1e14);
        const archivedAtMs = archived ? sanitizeNumber(t.archivedAtMs, now, 0, 1e14) : 0;
        const createdAtMs = sanitizeNumber(t.createdAtMs, now, 0, 1e14);

        await sql`
          INSERT INTO rise_tasks (
            id, workspace_id, title, notes, stage, priority, archived,
            sort_order, started_at_ms, pending_at_ms, completed_at_ms,
            archived_at_ms, created_at_ms, updated_at_ms
          )
          VALUES (
            ${id}, ${workspaceId}, ${title}, ${notes}, ${stage}, ${priority}, ${archived},
            ${sortOrder}, ${startedAtMs}, ${pendingAtMs}, ${completedAtMs},
            ${archivedAtMs}, ${createdAtMs}, ${now}
          )
          ON CONFLICT (id) DO NOTHING
        `;
        imported += 1;
      }

      return jsonResponse({ imported });
    }

    if (path === '/api/tasks/archive-completed' && method === 'POST') {
      const now = Date.now();
      await sql`
        UPDATE rise_tasks
        SET archived = TRUE, archived_at_ms = ${now}, updated_at_ms = ${now}
        WHERE workspace_id = ${workspaceId} AND stage = 'completed' AND archived = FALSE
      `;
      return jsonResponse({ ok: true });
    }

    const taskMatch = /^\/api\/tasks\/([a-zA-Z0-9_-]{1,128})$/.exec(path);
    if (taskMatch) {
      const taskId = taskMatch[1];

      if (method === 'PATCH') {
        const body = await parseJsonBody(request);
        if (!body) return jsonResponse({ error: 'Invalid request payload.' }, 400);

        const existingRows = (await sql`
          SELECT * FROM rise_tasks
          WHERE id = ${taskId} AND workspace_id = ${workspaceId}
          LIMIT 1
        `) as Record<string, unknown>[];

        if (existingRows.length === 0) {
          return jsonResponse({ error: 'Task not found.' }, 404);
        }

        const current = mapTaskRow(existingRows[0], workspaceId);
        const title =
          typeof body.title === 'string'
            ? body.title.trim().slice(0, 200) || current.title
            : current.title;
        const notes =
          typeof body.notes === 'string' ? body.notes.slice(0, 800) : current.notes;
        const stage = body.stage !== undefined ? sanitizeStage(body.stage) : current.stage;
        const priority =
          body.priority !== undefined ? sanitizePriority(body.priority) : current.priority;
        const archived =
          stage === 'completed'
            ? body.archived !== undefined
              ? Boolean(body.archived)
              : current.archived
            : false;
        const sortOrder =
          body.order !== undefined
            ? sanitizeNumber(body.order, current.order, -1e9, 1e9)
            : current.order;
        const startedAtMs =
          body.startedAtMs !== undefined
            ? sanitizeNumber(body.startedAtMs, current.startedAtMs, 0, 1e14)
            : current.startedAtMs;
        const pendingAtMs =
          body.pendingAtMs !== undefined
            ? sanitizeNumber(body.pendingAtMs, current.pendingAtMs, 0, 1e14)
            : current.pendingAtMs;
        const completedAtMs =
          body.completedAtMs !== undefined
            ? sanitizeNumber(body.completedAtMs, current.completedAtMs, 0, 1e14)
            : current.completedAtMs;
        const archivedAtMs =
          body.archivedAtMs !== undefined
            ? sanitizeNumber(body.archivedAtMs, current.archivedAtMs, 0, 1e14)
            : archived
              ? current.archivedAtMs
              : 0;
        const updatedAtMs = Date.now();

        const [updated] = (await sql`
          UPDATE rise_tasks
          SET
            title = ${title},
            notes = ${notes},
            stage = ${stage},
            priority = ${priority},
            archived = ${archived},
            sort_order = ${sortOrder},
            started_at_ms = ${startedAtMs},
            pending_at_ms = ${pendingAtMs},
            completed_at_ms = ${completedAtMs},
            archived_at_ms = ${archivedAtMs},
            updated_at_ms = ${updatedAtMs}
          WHERE id = ${taskId} AND workspace_id = ${workspaceId}
          RETURNING *
        `) as Record<string, unknown>[];

        return jsonResponse({ task: mapTaskRow(updated, workspaceId) });
      }

      if (method === 'DELETE') {
        await sql`
          DELETE FROM rise_tasks
          WHERE id = ${taskId} AND workspace_id = ${workspaceId}
        `;
        return jsonResponse({ ok: true });
      }
    }

    if (path === '/api/preferences' && method === 'GET') {
      const rows = (await sql`
        SELECT * FROM rise_preferences
        WHERE workspace_id = ${workspaceId}
        LIMIT 1
      `) as Record<string, unknown>[];

      if (rows.length === 0) {
        return jsonResponse({ preferences: null });
      }
      const r = rows[0];
      const preferences: LayoutPreferences = {
        layoutMode: r.layout_mode === 'manual' ? 'manual' : 'auto',
        windowWidth: Number(r.window_width),
        windowHeight: Number(r.window_height),
        manualTasksRatio: Number(r.manual_tasks_ratio),
        manualMiddleRatio: Number(r.manual_middle_ratio),
        manualOngoingSubRatio: Number(r.manual_ongoing_sub_ratio),
        theme: r.theme === 'dark' ? 'dark' : 'light',
        showArchived: Boolean(r.show_archived),
      };
      return jsonResponse({ preferences });
    }

    if (path === '/api/preferences' && method === 'PUT') {
      const body = await parseJsonBody(request);
      if (!body) return jsonResponse({ error: 'Invalid request payload.' }, 400);

      const layoutMode = body.layoutMode === 'manual' ? 'manual' : 'auto';
      const windowWidth = Math.round(sanitizeNumber(body.windowWidth, 448, 340, 720));
      const windowHeight = Math.round(sanitizeNumber(body.windowHeight, 740, 520, 1040));
      let manualTasksRatio = sanitizeNumber(body.manualTasksRatio, 0.34, 0.15, 0.75);
      let manualMiddleRatio = sanitizeNumber(body.manualMiddleRatio, 0.42, 0.15, 0.75);
      if (manualTasksRatio + manualMiddleRatio > 0.85) {
        const scale = 0.85 / (manualTasksRatio + manualMiddleRatio);
        manualTasksRatio = Number((manualTasksRatio * scale).toFixed(4));
        manualMiddleRatio = Number((manualMiddleRatio * scale).toFixed(4));
      }
      const manualOngoingSubRatio = sanitizeNumber(body.manualOngoingSubRatio, 0.5, 0.2, 0.8);
      const theme = body.theme === 'dark' ? 'dark' : 'light';
      const showArchived = Boolean(body.showArchived);
      const updatedAtMs = Date.now();

      await sql`
        INSERT INTO rise_preferences (
          workspace_id, layout_mode, window_width, window_height,
          manual_tasks_ratio, manual_middle_ratio, manual_ongoing_sub_ratio,
          theme, show_archived, updated_at_ms
        )
        VALUES (
          ${workspaceId}, ${layoutMode}, ${windowWidth}, ${windowHeight},
          ${manualTasksRatio}, ${manualMiddleRatio}, ${manualOngoingSubRatio},
          ${theme}, ${showArchived}, ${updatedAtMs}
        )
        ON CONFLICT (workspace_id) DO UPDATE SET
          layout_mode = EXCLUDED.layout_mode,
          window_width = EXCLUDED.window_width,
          window_height = EXCLUDED.window_height,
          manual_tasks_ratio = EXCLUDED.manual_tasks_ratio,
          manual_middle_ratio = EXCLUDED.manual_middle_ratio,
          manual_ongoing_sub_ratio = EXCLUDED.manual_ongoing_sub_ratio,
          theme = EXCLUDED.theme,
          show_archived = EXCLUDED.show_archived,
          updated_at_ms = EXCLUDED.updated_at_ms
      `;

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Not found.' }, 404);
  } catch (err) {
    console.error('RISE API error:', err instanceof Error ? err.message : 'Unknown error');
    return jsonResponse({ error: 'Internal server error.' }, 500);
  }
}
