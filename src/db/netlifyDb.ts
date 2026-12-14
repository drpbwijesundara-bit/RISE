import { getConnectionString, getDatabase, type DatabaseConnection } from '@netlify/database';

/**
 * Netlify Database client.
 *
 * On Netlify the connection is provisioned and injected automatically (NETLIFY_DB_URL),
 * including an isolated database branch for every deploy preview. For local development
 * outside `netlify dev`, a legacy NETLIFY_DATABASE_URL connection string is also accepted.
 *
 * The schema is managed by migrations in netlify/database/migrations, which Netlify applies
 * automatically during each deploy.
 */

type SqlClient = DatabaseConnection['sql'];

let cachedSql: SqlClient | null = null;

function explicitConnectionString(): string | undefined {
  const legacy = process.env.NETLIFY_DATABASE_URL?.trim();
  return legacy ? legacy : undefined;
}

export function isDatabaseConfigured(): boolean {
  if (explicitConnectionString()) return true;
  try {
    return Boolean(getConnectionString());
  } catch {
    return false;
  }
}

export function getSql(): SqlClient {
  if (!isDatabaseConfigured()) {
    throw new Error('Netlify Database is not configured');
  }
  if (!cachedSql) {
    let connectionString: string | undefined;
    try {
      getConnectionString();
    } catch {
      connectionString = explicitConnectionString();
    }
    cachedSql = getDatabase(connectionString ? { connectionString } : undefined).sql;
  }
  return cachedSql;
}

/** Lightweight connectivity check; schema itself is created by deploy-time migrations. */
export async function ensureSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const sql = getSql();
  await sql`SELECT 1`;
}
