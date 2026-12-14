import { neon } from '@netlify/neon';

type SqlClient = ReturnType<typeof neon>;

let cachedSql: SqlClient | null = null;
let schemaInitPromise: Promise<void> | null = null;

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.NETLIFY_DATABASE_URL && process.env.NETLIFY_DATABASE_URL.trim());
}

export function getSql(): SqlClient {
  if (!isDatabaseConfigured()) {
    throw new Error('NETLIFY_DATABASE_URL is not configured');
  }
  if (!cachedSql) {
    cachedSql = neon();
  }
  return cachedSql;
}

export async function ensureSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    const sql = getSql();
    await sql`
      CREATE TABLE IF NOT EXISTS rise_workspaces (
        id TEXT PRIMARY KEY,
        passcode_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS rise_sessions (
        token_hash TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES rise_workspaces(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_rise_sessions_workspace
      ON rise_sessions(workspace_id)
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS rise_tasks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES rise_workspaces(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        stage TEXT NOT NULL CHECK (stage IN ('tasks', 'ongoing', 'pending', 'completed')),
        priority TEXT NOT NULL CHECK (priority IN ('normal', 'high')),
        archived BOOLEAN NOT NULL DEFAULT FALSE,
        sort_order DOUBLE PRECISION NOT NULL DEFAULT 1000,
        started_at_ms BIGINT NOT NULL DEFAULT 0,
        pending_at_ms BIGINT NOT NULL DEFAULT 0,
        completed_at_ms BIGINT NOT NULL DEFAULT 0,
        archived_at_ms BIGINT NOT NULL DEFAULT 0,
        created_at_ms BIGINT NOT NULL,
        updated_at_ms BIGINT NOT NULL
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_rise_tasks_workspace_stage
      ON rise_tasks(workspace_id, stage, sort_order)
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS rise_preferences (
        workspace_id TEXT PRIMARY KEY REFERENCES rise_workspaces(id) ON DELETE CASCADE,
        layout_mode TEXT NOT NULL CHECK (layout_mode IN ('auto', 'manual')),
        window_width INTEGER NOT NULL,
        window_height INTEGER NOT NULL,
        manual_tasks_ratio DOUBLE PRECISION NOT NULL,
        manual_middle_ratio DOUBLE PRECISION NOT NULL,
        manual_ongoing_sub_ratio DOUBLE PRECISION NOT NULL,
        theme TEXT NOT NULL CHECK (theme IN ('light', 'dark')),
        show_archived BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at_ms BIGINT NOT NULL
      )
    `;
  })().catch((err) => {
    schemaInitPromise = null;
    throw err;
  });

  return schemaInitPromise;
}
