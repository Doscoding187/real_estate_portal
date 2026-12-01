import { config } from 'dotenv';
import { resolve } from 'path';

// Load .env.test when NODE_ENV=test
if (process.env.NODE_ENV === 'test') {
  // Preserve values selected by Database Authority in the parent test runner.
  // A worktree .env.test must not replace its target or role identity.
  config({ path: resolve(process.cwd(), '.env.test'), override: false });
  const safeDatabaseTarget = (value: string | undefined): string => {
    if (!value) return 'undefined';
    try {
      const target = new URL(value);
      return `${target.protocol}//${target.hostname}:${target.port || '3306'}${target.pathname}`;
    } catch {
      return '[invalid database target]';
    }
  };
  console.log('[Test Setup] Loaded .env.test');
  console.log('[Test Setup] Database target:', safeDatabaseTarget(process.env.DATABASE_URL));
}

import { beforeAll } from 'vitest';
import mysql from 'mysql2/promise';

declare global {
  // eslint-disable-next-line no-var
  var __TEST_SQL_MIGRATIONS_READY__: Promise<void> | undefined;
}

function readRowValue<T = unknown>(
  row: Record<string, unknown> | undefined,
  key: string,
): T | undefined {
  if (!row) return undefined;
  return (row[key] ?? row[key.toLowerCase()] ?? row[key.toUpperCase()]) as T | undefined;
}

// Global setup for all tests
beforeAll(async () => {
  if (process.env.SKIP_DB_INIT === '1') {
    console.log('[Test Setup] SKIP_DB_INIT=1; skipping database initialization');
    return;
  }

  // Ensure database is initialized for tests using the proxy
  if (process.env.NODE_ENV === 'test') {
    try {
      if (process.env.DATABASE_URL) {
        if (!globalThis.__TEST_SQL_MIGRATIONS_READY__) {
          globalThis.__TEST_SQL_MIGRATIONS_READY__ = (async () => {
            const lockName = 'vitest_sql_migrations_lock_v1';
            const connection = await mysql.createConnection(process.env.DATABASE_URL!);
            let acquiredLock = false;

            const queryCount = async (query: string) => {
              const [rows] = await connection.query(query);
              const row = Array.isArray(rows) ? (rows[0] as any) : undefined;
              return Number(row?.c ?? 0);
            };

            const hasCanonicalShowingsSchema = async () => {
              const [statusRows] = await connection.query<Array<Record<string, unknown>>>(
                `
                  SELECT column_type
                  FROM information_schema.columns
                  WHERE table_schema = DATABASE()
                    AND table_name = 'showings'
                    AND column_name = 'status'
                `,
              );

              const requiredColumnCount = await queryCount(`
                SELECT COUNT(*) AS c
                FROM information_schema.columns
                WHERE table_schema = DATABASE()
                  AND table_name = 'showings'
                  AND column_name IN (
                    'listingId',
                    'propertyId',
                    'leadId',
                    'agentId',
                    'visitorId',
                    'createdByUserId',
                    'visitorName',
                    'scheduledAt',
                    'durationMinutes',
                    'status',
                    'notes',
                    'feedback'
                  )
              `);
              const hasScheduledTime = await queryCount(`
                SELECT COUNT(*) AS c
                FROM information_schema.columns
                WHERE table_schema = DATABASE()
                  AND table_name = 'showings'
                  AND column_name = 'scheduledTime'
              `);
              const hasAgentScheduledIndex = await queryCount(`
                SELECT COUNT(*) AS c
                FROM information_schema.statistics
                WHERE table_schema = DATABASE()
                  AND table_name = 'showings'
                  AND index_name = 'idx_showings_agent_scheduled_at'
              `);
              const hasListingIndex = await queryCount(`
                SELECT COUNT(*) AS c
                FROM information_schema.statistics
                WHERE table_schema = DATABASE()
                  AND table_name = 'showings'
                  AND index_name = 'idx_showings_listing'
              `);
              const hasPropertyIndex = await queryCount(`
                SELECT COUNT(*) AS c
                FROM information_schema.statistics
                WHERE table_schema = DATABASE()
                  AND table_name = 'showings'
                  AND index_name = 'idx_showings_property'
              `);

              const statusType = String(readRowValue(statusRows[0], 'column_type') ?? '');

              return (
                requiredColumnCount === 12 &&
                hasScheduledTime === 0 &&
                hasAgentScheduledIndex > 0 &&
                hasListingIndex > 0 &&
                hasPropertyIndex > 0 &&
                statusType.includes("'no_show'") &&
                statusType.includes("'rescheduled'")
              );
            };

            const hasCommissionSettlementSchema = async () =>
              (await queryCount(`
                SELECT COUNT(*) AS c
                FROM information_schema.tables
                WHERE table_schema = DATABASE()
                  AND table_name IN (
                    'agency_commission_settlements',
                    'agency_commission_settlement_payments'
                  )
              `)) === 2;

            try {
              const [lockRows] = await connection.query(
                `SELECT GET_LOCK('${lockName}', 180) AS lock_acquired`,
              );
              acquiredLock = Number((lockRows as any)?.[0]?.lock_acquired ?? 0) === 1;

              if (!acquiredLock) {
                throw new Error('Could not acquire migration lock for test DB setup');
              }

              const readyBefore =
                (await hasCanonicalShowingsSchema()) && (await hasCommissionSettlementSchema());
              if (!readyBefore) {
                const { runSqlMigrations } = await import('./server/migrations/runSqlMigrations');
                await runSqlMigrations({
                  filePattern: /^\d+_.*\.sql$/,
                });
              }

              const readyAfter = await hasCanonicalShowingsSchema();
              if (!readyAfter || !(await hasCommissionSettlementSchema())) {
                throw new Error(
                  'Required agency workflow schema is still missing after running SQL migrations',
                );
              }

              console.log('[Test Setup] SQL migrations ensured for test DB');
            } finally {
              if (acquiredLock) {
                await connection.query(`DO RELEASE_LOCK('${lockName}')`);
              }
              await connection.end();
            }
          })();
        }
        await globalThis.__TEST_SQL_MIGRATIONS_READY__;
      }

      // Dynamic import to ensure env vars are loaded first
      const { getDb } = await import('./server/db-connection');
      await getDb();
      console.log('[Test Setup] Global database connection initialized');
    } catch (err) {
      console.error('[Test Setup] Failed to initialize database:', err);
      throw err;
    }
  }
}, 60_000);
