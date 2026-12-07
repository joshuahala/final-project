import pg from "pg";
import { SUPABASE_CA } from "./supabaseCa.js";

const MAX_ROWS = 200;

/**
 * Runs SQL written by the AI against ONE user's data.
 *
 * Isolation comes from database privileges, not from trusting the SQL:
 *  - We connect as `ai_runner`, a login that owns and can read nothing. Its only power is to
 *    call ai_prepare(uid) and to switch into `ai_reader`.
 *  - ai_prepare copies just that user's rows into temp tables named `event` and `category`
 *    (dropped at commit) and lets `ai_reader` read them.
 *  - `ai_reader` has no access to any real table, so even SQL that fiddles with settings or roles
 *    can only ever see the copy. Real tables, other users' rows and auth.* are out of reach.
 * A fresh connection per call keeps temp tables and role changes from leaking between requests.
 */
export async function runAiQuery(userId: string, sql: string): Promise<unknown[]> {
  const url = process.env.AI_DATABASE_URL;
  if (!url) throw new Error("AI isn't set up (missing AI_DATABASE_URL on the server).");

  const client = new pg.Client({
    connectionString: url,
    ssl: { ca: SUPABASE_CA },
    connectionTimeoutMillis: 8000,
    query_timeout: 10000,
  });
  // A dropped connection emits "error"; without a listener Node would crash the whole server.
  // The failing query still rejects, so the caller sees the error.
  client.on("error", () => {});
  await client.connect();
  try {
    await client.query("begin");
    await client.query("select public.ai_prepare($1::uuid)", [userId]);
    await client.query("set local transaction_read_only = on");
    await client.query("set local role ai_reader");
    await client.query("set local statement_timeout = '5s'");
    await client.query("set local search_path = pg_temp, pg_catalog");
    // Passing a parameter makes this the extended protocol, which refuses multiple statements.
    const { rows } = await client.query(
      `select coalesce(jsonb_agg(t), '[]'::jsonb) as data from (select * from (${sql}) as sub limit $1::int) t`,
      [MAX_ROWS],
    );
    await client.query("commit");
    return rows[0].data as unknown[];
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    await client.end().catch(() => {});
  }
}
