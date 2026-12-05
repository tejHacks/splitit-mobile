import { readFileSync } from 'node:fs';

export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Db extends Sql {
  /** Runs fn inside BEGIN/COMMIT; any throw rolls everything back. */
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

// BIGINT (OID 20) comes back as a string by default. Kobo amounts stay far below
// Number.MAX_SAFE_INTEGER (that's ₦90 trillion), so plain numbers are safe.
const parseBigint = (v: string) => Number(v);

/** Real Postgres, e.g. a free Neon or Supabase database. */
export async function connectPostgres(url: string): Promise<Db> {
  const pg = (await import('pg')).default;
  pg.types.setTypeParser(20, parseBigint);
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  await pool.query(schema);
  return {
    async query(text, params) {
      return (await pool.query(text, params)).rows;
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: async (t, p) => (await client.query(t, p)).rows });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Embedded Postgres (WASM). dataDir undefined = in memory (tests). */
export async function connectPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(dataDir, { parsers: { 20: parseBigint } });
  await db.exec(schema);
  const wrap = (q: { query: typeof db.query }): Sql => ({
    async query(text, params) {
      return (await q.query(text, params)).rows as never[];
    },
  });
  return {
    ...wrap(db),
    tx: (fn) => db.transaction((t) => fn(wrap(t))),
    close: () => db.close(),
  };
}
