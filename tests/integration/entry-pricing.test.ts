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
  CHARGEABLE_SQL, EFFECTIVE_RATE_SQL, ENTRY_AMOUNT_SQL, PROFILE_JOIN_SQL, RETAINER_MINUTES_SQL, ROUNDED_MINUTES_SQL, isChargeable, priceEntry,
} from "../../lib/entry-pricing";
import { claimEntries } from "../../lib/charge-documents-server";
import { feePausesAfterReopenSql, loadRecurringFees, recurringCharges } from "../../lib/recurring-fees";
import { resolveRounding } from "../../lib/rounding";
import { loadSettlementClients } from "../../lib/settlements-server";
import { eq, run } from "../unit/_state-harness";

const SCHEMA = `
  CREATE TEMP TABLE user_profiles (user_id text, default_rate float8, default_billing_rounding text);
  CREATE TEMP TABLE clients (id text PRIMARY KEY, user_id text, name text, currency text, default_rate float8,
    billing_rounding text, retainer_monthly_fee float8, is_retainer boolean, retainer_hours float8, overage_rate float8,
    retainer_start_month text, is_active boolean, created_at timestamp,
    closed_at date, fee_pauses jsonb NOT NULL DEFAULT '[]');
  CREATE TEMP TABLE projects (id text, user_id text, client_id text, name text, billing_rounding text,
    fixed_monthly_enabled boolean, fixed_monthly_fee float8, fixed_monthly_start_date date, fixed_monthly_end_date date,
    closed_at date, created_at timestamp, fee_pauses jsonb NOT NULL DEFAULT '[]');
  CREATE TEMP TABLE client_rates (id text PRIMARY KEY, user_id text, client_id text, kind text, name text, rate float8,
    is_default boolean, unit text, project_id text, created_at timestamp DEFAULT now());
  CREATE TEMP TABLE time_entries (id text, user_id text, project_id text, date date, duration int, quantity float8,
    rate float8, billing_kind text, discount_percent float8, is_billable boolean, written_off_at timestamp,
    charge_document_id text, retainer_overage_minutes int, retainer_overage_rate float8, end_time timestamp DEFAULT now(),
    created_at timestamp DEFAULT now(), retainer_covered_minutes int);
  CREATE TEMP TABLE charge_documents (id text, status text, client_id text);
  CREATE TEMP TABLE charge_document_lines (user_id text, document_id text, project_id text, period_month text, source_type text);`;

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
        await db.query(`INSERT INTO clients (id,user_id,name,currency,default_rate,billing_rounding) VALUES ($1,'u','C','ILS',$2,$3)`, [`c${c}`, c % 2 ? 123.45 : null, modes[c]]);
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
        `INSERT INTO time_entries (id,user_id,project_id,date,duration,quantity,rate,billing_kind,discount_percent,is_billable,written_off_at) SELECT id,'u',project_id,'2026-05-01',duration,quantity,rate,billing_kind,discount_percent,is_billable,written_off_at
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
        INSERT INTO charge_documents VALUES ('live','pending','il'),('dead','canceled','il');
        INSERT INTO charge_document_lines VALUES ('u','live','pi','2026-04','fixed_monthly'),('u','dead','pi','2026-05','fixed_monthly')`);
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
      await db.query(`UPDATE projects SET closed_at = '2026-06-10' WHERE id = 'p2'`);
      eq(await check(line("p2", "2026-06")), "no error", "the closing month is still charged");
      eq(await check(line("p2", "2026-07")), "COMPUTED_LINE_INVALID", "a closed project stops charging");
    }],
    ["retainer: hours are covered oldest first, then charged at the overage rate", async () => {
      await db.query(`
        INSERT INTO clients (id,user_id,name,currency,default_rate,is_retainer,retainer_hours,retainer_monthly_fee,overage_rate,retainer_start_month,is_active)
          VALUES ('rt','u','R','ILS',100,true,10,3000,150,'2026-05',true);
        INSERT INTO projects (id,user_id,client_id,name) VALUES ('rp','u','rt','P'),('rp2','u','rt','P2');
        INSERT INTO time_entries (id,user_id,project_id,date,duration,quantity,rate,billing_kind,is_billable) VALUES
          ('r0','u','rp','2026-04-30',60,NULL,NULL,'hourly',true),
          ('r1','u','rp','2026-05-02',360,NULL,NULL,'hourly',true),
          ('r2','u','rp2','2026-05-05',360,NULL,120,'hourly',true),
          ('r3','u','rp','2026-05-09',60,NULL,NULL,'hourly',true),
          ('rf','u','rp','2026-05-01',600,NULL,NULL,'hourly',false),
          ('ri','u','rp','2026-05-03',0,2,40,'item',true),
          ('r4','u','rp','2026-06-01',60,NULL,NULL,'hourly',true)`);
      const load = async () => {
        const { rows } = await db.query(
          `SELECT te.id, ${EFFECTIVE_RATE_SQL} AS rate, ${RETAINER_MINUTES_SQL} AS "retainerMinutes", ${ENTRY_AMOUNT_SQL}::float8 AS amount,
                  te.duration, te.billing_kind AS "billingKind", te.quantity, te.charge_document_id,
                  ${ROUNDED_MINUTES_SQL}::int AS "roundedMinutes", c.billing_rounding AS "billingRounding"
             FROM time_entries te JOIN projects p ON p.id = te.project_id JOIN clients c ON c.id = p.client_id ${PROFILE_JOIN_SQL}
            WHERE c.id = 'rt'`);
        for (const r of rows) eq(priceEntry(r).amount, r.amount, `SQL = JS for ${r.id}`);
        return new Map(rows.map((r) => [r.id as string, r]));
      };
      const before = await load();
      const amounts = (m: typeof before) => ["r0", "r1", "r2", "r3", "ri", "r4"].map((id) => m.get(id)!.amount).join();
      eq(amounts(before), "100,0,300,150,80,0", "April is hourly; 2h of r2 and all of r3 exceed; June starts over");

      // Billing the LATER entry first must not make the same hours free twice.
      const r2 = before.get("r2")!;
      eq(await claimEntries(db, "u", "doc", [{ id: "r2", rate: r2.rate, retainerMinutes: r2.retainerMinutes, roundedMinutes: r2.roundedMinutes }]), true, "claimed");
      eq(await claimEntries(db, "u", "doc2", [{ id: "r2", rate: 1, retainerMinutes: 0 }]), false, "claimed once only");
      eq(amounts(await load()), "100,0,300,150,80,0", "same prices after r2 is billed");
      // Coarser rounding later: r1 6h stays 6h, r2 keeps the 4h it used when billed.
      await db.query(`UPDATE time_entries SET duration = 350 WHERE id = 'r2'; UPDATE clients SET billing_rounding = 'hour_up' WHERE id = 'rt'`);
      eq((await load()).get("r3")!.amount, 150, "billed hours don't grow with the rounding");
      eq((await db.query(`SELECT retainer_covered_minutes AS m FROM time_entries WHERE id = 'r2'`)).rows[0].m, 240, "covered hours frozen");
      await db.query(`UPDATE time_entries SET duration = 360 WHERE id = 'r2'; UPDATE clients SET billing_rounding = NULL WHERE id = 'rt'`);
      await db.query(`UPDATE clients SET overage_rate = NULL WHERE id = 'rt'`);
      eq(amounts(await load()), "100,0,300,100,80,0", "no overage rate = the entry's own; billed work keeps its price");
      await db.query(`UPDATE clients SET retainer_hours = NULL WHERE id = 'rt'`);
      eq((await load()).get("r3")!.amount, 0, "no hour limit = all covered");
      // Billed before the client was on a retainer: charged in full, uses no hours.
      await db.query(`UPDATE clients SET retainer_hours = 10 WHERE id = 'rt';
        UPDATE time_entries SET retainer_overage_minutes = NULL, retainer_overage_rate = NULL, retainer_covered_minutes = NULL WHERE id = 'r2'`);
      const legacy = await load();
      eq(legacy.get("r2")!.amount, 720, "billed hourly work keeps its price");
      eq(legacy.get("r3")!.amount, 0, "and leaves the hours for the rest");
    }],
    ["retainer: the fee is billed once a month, from its first month", async () => {
      const line = (periodMonth: string, amount = 3000) => ({ sourceType: "retainer" as const, periodMonth, amount, label: "x" });
      const check = (...lines: ReturnType<typeof line>[]) => failure(validateComputedLines(db, "u", "rt", lines));
      eq(await check(line("2026-05")), "no error", "billable");
      eq(await check(line("2026-04")), "COMPUTED_LINE_INVALID", "before it started");
      eq(await check(line("2026-05", 1)), "COMPUTED_LINE_INVALID", "fabricated amount");
      eq(await check(line("2026-05"), line("2026-05")), "PERIOD_ALREADY_BILLED", "twice in one request");
      const due = async () => (await loadSettlementClients(db, () => "2026-05-31", "u")).find((c) => c.clientId === "rt");
      await db.query(`ALTER TABLE clients ADD settlement_billing_day int, ADD settlement_reminded_at date; UPDATE clients SET settlement_billing_day = 28 WHERE id = 'rt'`);
      eq((await due())!.unbilledTotal, 3180, "settlement = fee + unbilled work (r0 100 + item 80)");
      await db.query(`INSERT INTO charge_documents VALUES ('rd','pending','rt'); INSERT INTO charge_document_lines VALUES ('u','rd',NULL,'2026-05','retainer')`);
      eq(await check(line("2026-05")), "PERIOD_ALREADY_BILLED", "on a live document");
      eq(await check(line("2026-06")), "no error", "next month");
      eq((await due())!.unbilledTotal, 180, "fee billed, work left");
      const fees = await loadRecurringFees(db, { userId: "u", clientId: "rt" });
      eq(recurringCharges(fees, "2026-04-01", "2026-06-30").length, 2, "May and June");
      eq((await loadRecurringFees(db, { userId: "u", clientId: "rt", projectId: "rp" })).length, 0, "a project filter leaves the retainer out");
      eq((await loadRecurringFees(db, { userId: "someone-else" })).length, 0, "other tenant");
    }],
    ["reopening skips the closed months and keeps the ones before them", async () => {
      const months = async (projectId: string) =>
        recurringCharges(await loadRecurringFees(db, { userId: "u", projectId }), "2026-01-01", "2026-12-31").map((l) => l.month.slice(5)).join();
      const reopen = (table: string, id: string, today: string) =>
        db.query(`UPDATE ${table} SET fee_pauses = ${feePausesAfterReopenSql("$2")}, closed_at = NULL WHERE id = $1`, [id, today]);
      await db.query(`INSERT INTO clients (id,user_id,name,currency,is_active) VALUES ('fc','u','F','ILS',true);
        INSERT INTO projects (id,user_id,client_id,name,fixed_monthly_enabled,fixed_monthly_fee,fixed_monthly_start_date,closed_at)
          VALUES ('fp','u','fc','F',true,100,'2026-01-01','2026-03-31')`);
      eq(await months("fp"), "01,02,03", "closed in March");
      await reopen("projects", "fp", "2026-06-30");
      eq(await months("fp"), "01,02,03,06,07,08,09,10,11,12", "April and May are skipped");
      await reopen("projects", "fp", "2026-06-30");
      eq((await db.query(`SELECT jsonb_array_length(fee_pauses) AS n FROM projects WHERE id = 'fp'`)).rows[0].n, 1, "an open project gets no pause");
      await db.query(`UPDATE projects SET closed_at = '2026-07-02' WHERE id = 'fp'`);
      await reopen("projects", "fp", "2026-08-01");
      eq(await months("fp"), "01,02,03,06,07,08,09,10,11,12", "closed and reopened next month: nothing skipped");
      await db.query(`UPDATE clients SET closed_at = '2026-08-15', is_active = false WHERE id = 'fc'`);
      eq(await months("fp"), "01,02,03,06,07,08", "a deactivated client stops all its fees");
      await reopen("clients", "fc", "2026-11-05");
      eq(await months("fp"), "01,02,03,06,07,08,11,12", "and resumes when restored");
    }],
  ]);
  db.release();
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
