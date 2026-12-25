/**
 * Runs the billing SQL against a real local Postgres and checks it against the
 * JS implementation, so a report, the dashboard and a charge document can't
 * drift apart. Needs TEST_DATABASE_URL (localhost only); everything lives in
 * temp tables on one connection and disappears with it.
 */
import { Pool, type PoolClient } from "pg";
import { saveClientRates } from "../../lib/client-rates-server";
import { validateComputedLines } from "../../lib/computed-lines-server";
import { REVENUE_ROWS_SQL, revenueByCurrency, type RevenueRow } from "../../lib/dashboard-revenue";
import { resolveDefaultHourlyRate } from "../../lib/default-rate";
import {
  CHARGEABLE_SQL, EFFECTIVE_RATE_SQL, ENTRY_AMOUNT_SQL, PROFILE_JOIN_SQL, isChargeable, priceEntry,
} from "../../lib/entry-pricing";
import { resolveRounding } from "../../lib/rounding";
import { eq, run } from "../unit/_state-harness";

const SCHEMA = `
  CREATE TEMP TABLE user_profiles (user_id text, default_rate float8, default_billing_rounding text);
  CREATE TEMP TABLE clients (id text, user_id text, name text, currency text, default_rate float8,
    billing_rounding text, retainer_monthly_fee float8);
  CREATE TEMP TABLE projects (id text, user_id text, client_id text, name text, billing_rounding text,
    fixed_monthly_enabled boolean, fixed_monthly_fee float8, fixed_monthly_start_date date, fixed_monthly_end_date date);
  CREATE TEMP TABLE client_rates (id text PRIMARY KEY, user_id text, client_id text, kind text, name text, rate float8,
    is_default boolean, unit text, project_id text, created_at timestamp DEFAULT now());
  CREATE TEMP TABLE time_entries (id text, user_id text, project_id text, date date, duration int, quantity float8,
    rate float8, billing_kind text, discount_percent float8, is_billable boolean, written_off_at timestamp);
  CREATE TEMP TABLE charge_documents (id text, status text);
  CREATE TEMP TABLE charge_document_lines (user_id text, document_id text, project_id text, period_month text);`;

/** Deterministic pseudo-random numbers, so a failure reproduces. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const failure = async (p: Promise<unknown>): Promise<string> =>
  p.then(() => "no error", (e: unknown) => (e instanceof Error ? e.message : String(e)));

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required");
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Refusing a non-local database");
  const pool = new Pool({ connectionString: url, max: 1 });
  const db: PoolClient = await pool.connect();
  await db.query(SCHEMA);

  await run("billing SQL on a real Postgres", [
    ["SQL and JS price 6,000 random entries identically", async () => {
      const random = generator(7);
      const pick = <T,>(list: T[]): T => list[Math.floor(random() * list.length)];
      const modes = [null, "none", "tenth_hour_up", "quarter_hour_up", "half_hour_up", "hour_up"];
      await db.query(`INSERT INTO user_profiles VALUES ('u', 77.35, 'tenth_hour_up')`);
      for (let c = 0; c < 6; c++) {
        await db.query(`INSERT INTO clients VALUES ($1,'u','C','ILS',$2,$3,NULL)`, [`c${c}`, c % 2 ? 123.45 : null, modes[c]]);
        if (c % 3 === 0) await db.query(`INSERT INTO client_rates VALUES ($1,'u',$2,'hourly','R',210.55,true)`, [`r${c}`, `c${c}`]);
        for (let p = 0; p < 6; p++) {
          await db.query(`INSERT INTO projects (id,user_id,client_id,name,billing_rounding) VALUES ($1,'u',$2,'P',$3)`, [`c${c}p${p}`, `c${c}`, modes[p]]);
        }
      }
      const rows = Array.from({ length: 6000 }, (_, i) => ({
        id: `e${i}`, project_id: `c${Math.floor(random() * 6)}p${Math.floor(random() * 6)}`,
        duration: Math.floor(random() * 1440), quantity: pick([null, 0.5, 1, 3, 2.75, 1234.567]),
        rate: pick([null, 0, 0.29, 1.005, 249.99, 350, Math.round(random() * 1e6) / 100]),
        billing_kind: pick([null, "hourly", "item"]), discount_percent: pick([null, 0, 5, 12.5, 15, 33.33, 100]),
        is_billable: random() > 0.1, written_off_at: random() > 0.9 ? "2026-01-01" : null,
      }));
      await db.query(
        `INSERT INTO time_entries SELECT id,'u',project_id,'2026-05-01',duration,quantity,rate,billing_kind,discount_percent,is_billable,written_off_at
           FROM json_populate_recordset(NULL::time_entries, $1)`, [JSON.stringify(rows)]);
      const { rows: priced } = await db.query(
        `SELECT te.*, ${EFFECTIVE_RATE_SQL} AS effective, ${ENTRY_AMOUNT_SQL}::float8 AS amount, ${CHARGEABLE_SQL} AS chargeable,
                p.billing_rounding AS pr, c.billing_rounding AS cr, up.default_billing_rounding AS ur
           FROM time_entries te JOIN projects p ON p.id = te.project_id JOIN clients c ON c.id = p.client_id ${PROFILE_JOIN_SQL}`);
      eq(priced.length, 6000, "rows");
      for (const r of priced) {
        const { amount } = priceEntry({
          billingKind: r.billing_kind, duration: r.duration, quantity: r.quantity, rate: r.effective,
          billingRounding: resolveRounding(r.pr, r.cr, r.ur), discountPercent: r.discount_percent,
        });
        eq(r.amount, amount, `amount of ${JSON.stringify(r)}`);
        eq(r.chargeable, isChargeable(r), "chargeable");
      }
      await db.query(`TRUNCATE time_entries, projects, clients, client_rates, user_profiles`);
    }],
    ["dashboard revenue keeps currencies apart and skips free work", async () => {
      await db.query(`
        INSERT INTO clients VALUES ('il','u','A','ILS',100),('us','u','B','USD',50);
        INSERT INTO projects (id,user_id,client_id,name) VALUES ('pi','u','il','P'),('pu','u','us','P');
        INSERT INTO time_entries VALUES
          ('1','u','pi','2026-05-10',60,NULL,NULL,'hourly',NULL,true,NULL),
          ('2','u','pi','2026-05-10',60,NULL,NULL,'hourly',NULL,false,NULL),
          ('3','u','pi','2026-05-10',60,NULL,NULL,'hourly',NULL,true,now()),
          ('4','u','pu','2026-05-02',0,2,10,'item',NULL,true,NULL)`);
      const { rows } = await db.query<{ r: RevenueRow[] }>(
        `SELECT ${REVENUE_ROWS_SQL} AS r`, ["u", "2026-05-01", "2026-05-10", "2026-05-10"]);
      const result = revenueByCurrency(rows[0].r, { ILS: 500, EUR: 9 }, "ILS");
      eq(result.get("ILS")!.today.total, 100, "ILS today");
      eq(result.get("ILS")!.month.total, 600, "ILS month incl. fixed fee");
      eq(result.get("USD")!.month.items, 20, "USD month");
      eq(result.get("USD")!.week.total, 0, "USD week");
      eq(result.get("EUR")!.month.total, 9, "EUR fixed only");
    }],
    ["a missing rate resolves project → client default → plain default", async () => {
      eq((await resolveDefaultHourlyRate(db, "u", "pi")).rate, 100, "plain default");
      await db.query(`INSERT INTO client_rates VALUES ('d','u','il','hourly','Default',200,true,NULL,NULL),('s','u','il','hourly','Scoped',300,false,NULL,'pi')`);
      eq((await resolveDefaultHourlyRate(db, "u", "pi")).label, "Scoped", "scoped wins");
      eq((await resolveDefaultHourlyRate(db, "someone-else", "pi")).rate, null, "other tenant");
    }],
    ["saving a client keeps rate ids", async () => {
      await saveClientRates(db, "u", "il", [
        { id: "d", kind: "hourly", name: "Renamed", rate: 210, isDefault: true },
        { kind: "item", name: "New", rate: 5, isDefault: false, unit: "page" },
      ]);
      const { rows } = await db.query(`SELECT id, name, rate FROM client_rates WHERE client_id = 'il' ORDER BY kind`);
      eq(rows.length, 2, "removed row is gone");
      eq(rows[0].id, "d", "id kept");
      eq(rows[0].name, "Renamed", "name updated");
    }],
    ["another client's rate id can't be taken over", async () => {
      await db.query(`INSERT INTO client_rates VALUES ('foreign','other','x','hourly','Theirs',1,true)`);
      await saveClientRates(db, "u", "il", [{ id: "foreign", kind: "hourly", name: "Mine", rate: 9, isDefault: true }]);
      const { rows } = await db.query(`SELECT user_id, name FROM client_rates WHERE id = 'foreign'`);
      eq(rows[0].name, "Theirs", "foreign row untouched");
    }],
    ["a fixed month can be billed once per project", async () => {
      await db.query(`UPDATE projects SET fixed_monthly_enabled = true, fixed_monthly_fee = 900, fixed_monthly_start_date = '2026-03-10' WHERE id = 'pi';
        INSERT INTO projects (id,user_id,client_id,name,fixed_monthly_enabled,fixed_monthly_fee) VALUES ('p2','u','il','Two',true,900);
        INSERT INTO charge_documents VALUES ('live','pending'),('dead','canceled');
        INSERT INTO charge_document_lines VALUES ('u','live','pi','2026-04'),('u','dead','pi','2026-05')`);
      const line = (projectId: string, periodMonth: string, amount = 900) =>
        ({ sourceType: "fixed_monthly" as const, projectId, periodMonth, amount, label: "x" });
      const check = (...lines: ReturnType<typeof line>[]) => failure(validateComputedLines(db, "u", "il", lines));
      eq(await check(line("pi", "2026-04")), "PERIOD_ALREADY_BILLED", "already billed");
      eq(await check(line("p2", "2026-04")), "no error", "other project, same month and fee");
      eq(await check(line("pi", "2026-05")), "no error", "canceled document frees the month");
      eq(await check(line("pi", "2026-05"), line("pi", "2026-05")), "PERIOD_ALREADY_BILLED", "twice in one request");
      eq(await check(line("pi", "2026-05", 1)), "COMPUTED_LINE_INVALID", "fabricated amount");
      eq(await check(line("pi", "2026-02")), "COMPUTED_LINE_INVALID", "before the start date");
      eq(await check(line("pu", "2026-05")), "COMPUTED_LINE_INVALID", "another client's project");
    }],
  ]);
  db.release();
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
