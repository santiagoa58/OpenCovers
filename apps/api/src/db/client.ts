import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ??
    "postgres://postgres:postgres@localhost:5432/opencovers",
  max: Number(process.env.DATABASE_POOL_MAX ?? 10),
  connectionTimeoutMillis: Number(process.env.DATABASE_CONNECTION_TIMEOUT_MS ?? 10_000),
});

// TODO(db): the pool has no 'error' listener, so a dropped idle connection (database restart) emits an unhandled event that crashes the
// process, and there is no statement timeout. Add pool.on("error", ...) and a statement_timeout.
export const db = drizzle(pool, { schema });
