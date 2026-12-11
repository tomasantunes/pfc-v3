// Month-end totals: one row per month, with the return, expense and balance of
// each account. Rows are saved on the 1st of each month for the previous month.
//
// Period: movements dated from the start date (inclusive) to the end date
// (exclusive). Saving on Dec 1st covers Nov 1st - Nov 30th.
//
// Return:  banks -> money that came in (positive movements);
//          T212 / Revolut stocks -> profit from sales;
//          Coinbase -> current profit (value - deposit) of the latest snapshot;
//          savings -> increase of the balance during the period.
// Expense: banks -> movements flagged as expense;
//          T212 / Revolut stocks -> losses from sales;
//          Coinbase -> coinbase_expenses;
//          savings -> decrease of the balance during the period.
// Balance: banks -> balance of the last movement before the end date;
//          snapshots (T212, Revolut stocks, Coinbase, savings, Santander) ->
//          latest one taken before the end date + SNAPSHOT_GRACE_DAYS, because
//          the snapshots for a month are entered in the first days of the next.

const TOTALS_FIELDS = [
  "bpi_return", "bpi_expense", "bpi_balance",
  "t212_return", "t212_expense", "t212_balance",
  "coinbase_return", "coinbase_expense", "coinbase_balance",
  "santander_return", "santander_expense", "santander_balance",
  "savings_return", "savings_expense", "savings_balance",
  "revolut_return", "revolut_expense", "revolut_balance",
  "net_worth",
];

const ACCOUNT_FIELDS = TOTALS_FIELDS.filter((f) => f != "net_worth");

const SNAPSHOT_GRACE_DAYS = 7;

// Revolut rows that never touched the balance.
const REVOLUT_COMPLETED = "UPPER(COALESCE(estado, '')) NOT REGEXP 'PEND|REVERT|RECUS|DECLIN|FAIL|CANCEL'";

function n(value) {
  return Number(value || 0);
}

function round2(value) {
  return Number(n(value).toFixed(2));
}

async function one(con, sql, params) {
  const [rows] = await con.query(sql, params || []);
  return rows.length > 0 ? rows[0] : {};
}

// Builds "AND <column> < <cutoff>" for a balance query. A null cutoff means
// "now": the latest value, whatever its date.
function before(column, cutoff, graceDays) {
  if (cutoff === null) return {sql: "", params: []};
  if (graceDays) return {sql: ` AND ${column} < DATE(?) + INTERVAL ${graceDays} DAY`, params: [cutoff]};
  return {sql: ` AND ${column} < DATE(?)`, params: [cutoff]};
}

// Balances as of the cutoff date (YYYY-MM-DD), or the latest ones when null.
async function getBalances(con, cutoff) {
  const g = SNAPSHOT_GRACE_DAYS;
  const bpiB = before("data_mov", cutoff);
  const santB = before("created_at", cutoff, g);
  const santMovB = before("data_mov", cutoff);
  const revB = before("data_fim", cutoff);
  const revStocksB = before("created_at", cutoff, g);
  const t212B = before("created_at", cutoff, g);
  const coinB = before("created_at", cutoff, g);
  const savB = before("created_at", cutoff, g);
  const polyB = before("created_at", cutoff, g);

  const [bpi, santander, santanderMov, revolutRows, revolutStocks, t212, coinbase, savings, polymarket] = await Promise.all([
    one(con, `SELECT saldo FROM bpi_mov WHERE saldo IS NOT NULL${bpiB.sql} ORDER BY data_mov DESC, id DESC LIMIT 1`, bpiB.params),
    one(con, `SELECT balance FROM santander WHERE 1 = 1${santB.sql} ORDER BY created_at DESC, id DESC LIMIT 1`, santB.params),
    one(con, `SELECT saldo FROM santander_mov WHERE saldo IS NOT NULL${santMovB.sql} ORDER BY data_mov DESC, id DESC LIMIT 1`, santMovB.params),
    con.query(`SELECT produto, moeda, saldo FROM revolut_mov WHERE saldo IS NOT NULL AND data_fim IS NOT NULL AND ${REVOLUT_COMPLETED}${revB.sql} ORDER BY data_fim DESC, id DESC`, revB.params),
    one(con, `SELECT balance FROM revolut_portfolio_snapshot_headers WHERE 1 = 1${revStocksB.sql} ORDER BY created_at DESC, id DESC LIMIT 1`, revStocksB.params),
    one(con, `SELECT balance FROM t212_portfolio_snapshot_headers WHERE 1 = 1${t212B.sql} ORDER BY created_at DESC, id DESC LIMIT 1`, t212B.params),
    one(con, `
      SELECT h.balance, COALESCE(SUM(a.value - a.deposit), 0) AS profit
      FROM coinbase_portfolio_snapshot_headers h
      LEFT JOIN coinbase_portfolio_snapshot_assets a ON a.snapshot_id = h.id
      WHERE h.id = (SELECT id FROM coinbase_portfolio_snapshot_headers WHERE 1 = 1${coinB.sql} ORDER BY created_at DESC, id DESC LIMIT 1)
      GROUP BY h.id, h.balance`, coinB.params),
    one(con, `SELECT cash + vouchers + gift_cards + savings_accounts_total + loyalty_balance + other_wallets_balance AS balance FROM savings WHERE 1 = 1${savB.sql} ORDER BY created_at DESC, id DESC LIMIT 1`, savB.params),
    one(con, `SELECT balance FROM polymarket_portfolio_snapshot WHERE 1 = 1${polyB.sql} ORDER BY created_at DESC, id DESC LIMIT 1`, polyB.params),
  ]);

  // Revolut keeps one balance per product (current account, savings...) and
  // currency: add up the latest balance of each.
  const seen = {};
  let revolutCash = 0;
  for (const row of revolutRows[0]) {
    const key = row.produto + "|" + row.moeda;
    if (seen[key]) continue;
    seen[key] = true;
    revolutCash += n(row.saldo);
  }

  return {
    bpi: n(bpi.saldo),
    // The balance entered on the Santander page; before the first entry, the
    // balance of the last imported movement.
    santander: santander.balance !== undefined ? n(santander.balance) : n(santanderMov.saldo),
    revolut: revolutCash + n(revolutStocks.balance),
    t212: n(t212.balance),
    coinbase: n(coinbase.balance),
    coinbaseProfit: n(coinbase.profit),
    savings: n(savings.balance),
    polymarket: n(polymarket.balance),
  };
}

// Return and expense of each account for movements dated in [start, end).
async function getFlows(con, start, end) {
  const bankSql = (table) => `
    SELECT
      COALESCE(SUM(CASE WHEN valor > 0 THEN valor ELSE 0 END), 0) AS inflow,
      COALESCE(SUM(CASE WHEN valor < 0 AND is_expense = 1 THEN ABS(valor) ELSE 0 END), 0) AS expense
    FROM ${table}
    WHERE data_mov >= DATE(?) AND data_mov < DATE(?)`;

  const salesSql = (table) => `
    SELECT
      COALESCE(SUM(CASE WHEN \`return\` > 0 THEN \`return\` ELSE 0 END), 0) AS gain,
      COALESCE(SUM(CASE WHEN \`return\` < 0 THEN ABS(\`return\`) ELSE 0 END), 0) AS loss
    FROM ${table}
    WHERE type = 'sell' AND date_mov >= DATE(?) AND date_mov < DATE(?)`;

  const [bpi, santander, revolutCash, revolutSales, t212Sales, coinbaseExpenses] = await Promise.all([
    one(con, bankSql("bpi_mov"), [start, end]),
    one(con, bankSql("santander_mov"), [start, end]),
    one(con, `
      SELECT
        COALESCE(SUM(CASE WHEN montante > 0 THEN montante ELSE 0 END), 0) AS inflow,
        COALESCE(SUM(CASE WHEN montante < 0 AND is_expense = 1 THEN ABS(montante) ELSE 0 END), 0) AS expense
      FROM revolut_mov
      WHERE ${REVOLUT_COMPLETED} AND data_inicio >= DATE(?) AND data_inicio < DATE(?)`, [start, end]),
    one(con, salesSql("revolut_account_activity"), [start, end]),
    one(con, salesSql("t212_account_activity"), [start, end]),
    one(con, "SELECT COALESCE(SUM(ABS(value)), 0) AS expense FROM coinbase_expenses WHERE date >= DATE(?) AND date < DATE(?)", [start, end]),
  ]);

  return {bpi, santander, revolutCash, revolutSales, t212Sales, coinbaseExpenses};
}

// Net worth from the balances, the same accounts as /get-net-worth adds up.
function computedNetWorth(balances) {
  return balances.bpi + balances.t212 + balances.coinbase + balances.polymarket +
    balances.santander + balances.savings + balances.revolut;
}

// A null netWorth means there's no saved one: it's worked out from the balances.
function buildTotals(flows, balances, previousSavings, netWorth) {
  const savingsChange = previousSavings === null ? 0 : balances.savings - previousSavings;
  const totals = {
    bpi_return: n(flows.bpi.inflow),
    bpi_expense: n(flows.bpi.expense),
    bpi_balance: balances.bpi,
    t212_return: n(flows.t212Sales.gain),
    t212_expense: n(flows.t212Sales.loss),
    t212_balance: balances.t212,
    coinbase_return: balances.coinbaseProfit,
    coinbase_expense: n(flows.coinbaseExpenses.expense),
    coinbase_balance: balances.coinbase,
    santander_return: n(flows.santander.inflow),
    santander_expense: n(flows.santander.expense),
    santander_balance: balances.santander,
    savings_return: Math.max(savingsChange, 0),
    savings_expense: Math.max(-savingsChange, 0),
    savings_balance: balances.savings,
    revolut_return: n(flows.revolutCash.inflow) + n(flows.revolutSales.gain),
    revolut_expense: n(flows.revolutCash.expense) + n(flows.revolutSales.loss),
    revolut_balance: balances.revolut,
    net_worth: (netWorth === null || netWorth === undefined) ? computedNetWorth(balances) : n(netWorth),
  };
  for (const key of TOTALS_FIELDS) {
    totals[key] = round2(totals[key]);
  }
  return totals;
}

// Totals for a net worth being saved now. Must run before the new net worth
// snapshot is inserted, so the period starts at the previous save.
async function computeTotals(con, netWorth) {
  const lastTotals = await one(con, "SELECT DATE(dt_saved_at) AS start, savings_balance FROM totals ORDER BY dt_saved_at DESC, id DESC LIMIT 1");
  let start = lastTotals.start;
  if (!start) {
    const lastSnapshot = await one(con, "SELECT DATE(created_at) AS start FROM net_worth_snapshots ORDER BY created_at DESC LIMIT 1");
    start = lastSnapshot.start;
  }
  if (!start) {
    start = (await one(con, "SELECT CURDATE() - INTERVAL 1 MONTH AS start")).start;
  }
  const end = (await one(con, "SELECT CURDATE() AS today")).today;

  const [flows, balances] = await Promise.all([getFlows(con, start, end), getBalances(con, null)]);
  const previousSavings = lastTotals.start ? n(lastTotals.savings_balance) : null;
  return buildTotals(flows, balances, previousSavings, netWorth);
}

async function insertTotals(con, totals, savedAt) {
  const fields = TOTALS_FIELDS.slice();
  const values = fields.map((key) => totals[key]);
  if (savedAt) {
    fields.push("dt_saved_at");
    values.push(savedAt);
  }
  const sql = "INSERT INTO totals (" + fields.join(", ") + ") VALUES (" + fields.map(() => "?").join(", ") + ")";
  await con.query(sql, values);
}

function monthStart(year, month) {
  const d = new Date(Date.UTC(year, month - 1, 1));
  return d.toISOString().slice(0, 10);
}

// Recalculates every month from the oldest movement or snapshot up to last
// month. A month's row is the one saved between the 1st of the next month and
// the end of the next month (shifted by SNAPSHOT_GRACE_DAYS); if there's none,
// a row is added, dated the 1st of the next month. The date of existing rows
// is kept, and so is their net worth unless it's 0 or empty. A missing net
// worth comes from the net worth saved for that month or, if there's none,
// from the month's balances.
async function recalculateAllTotals(con) {
  const first = await one(con, `
    SELECT MIN(d) AS first_date FROM (
      SELECT MIN(data_mov) AS d FROM bpi_mov
      UNION ALL SELECT MIN(data_mov) FROM santander_mov
      UNION ALL SELECT MIN(DATE(data_inicio)) FROM revolut_mov
      UNION ALL SELECT MIN(date_mov) FROM t212_account_activity
      UNION ALL SELECT MIN(date_mov) FROM revolut_account_activity
      UNION ALL SELECT MIN(date) FROM coinbase_expenses
      UNION ALL SELECT MIN(DATE(created_at)) FROM t212_portfolio_snapshot_headers
      UNION ALL SELECT MIN(DATE(created_at)) FROM revolut_portfolio_snapshot_headers
      UNION ALL SELECT MIN(DATE(created_at)) FROM coinbase_portfolio_snapshot_headers
      UNION ALL SELECT MIN(DATE(created_at)) FROM savings
      UNION ALL SELECT MIN(DATE(created_at)) FROM santander
    ) dates`);

  const summary = {months: 0, inserted: 0, updated: 0, duplicates: [], net_worth_filled: [], first_month: null, last_month: null};
  if (!first.first_date) return summary;

  const today = String((await one(con, "SELECT CURDATE() AS today")).today);
  const lastStart = today.slice(0, 8) + "01"; // 1st of the current month: not complete yet
  let year = Number(String(first.first_date).slice(0, 4));
  let month = Number(String(first.first_date).slice(5, 7));

  let previousSavings = (await getBalances(con, monthStart(year, month))).savings;
  const g = SNAPSHOT_GRACE_DAYS;

  while (monthStart(year, month) < lastStart) {
    const start = monthStart(year, month);
    const nextYear = month == 12 ? year + 1 : year;
    const nextMonth = month == 12 ? 1 : month + 1;
    const end = monthStart(nextYear, nextMonth);

    const [flows, balances] = await Promise.all([getFlows(con, start, end), getBalances(con, end)]);

    // Net worth saved for that month, if any.
    const snapshot = await one(con,
      `SELECT net_worth FROM net_worth_snapshots
       WHERE created_at >= DATE(?) + INTERVAL ${g} DAY - INTERVAL 1 MONTH AND created_at < DATE(?) + INTERVAL ${g} DAY
       ORDER BY created_at DESC LIMIT 1`, [end, end]);
    const savedNetWorth = n(snapshot.net_worth) != 0 ? snapshot.net_worth : null;

    const [existing] = await con.query(
      `SELECT id, dt_saved_at, net_worth FROM totals
       WHERE dt_saved_at >= DATE(?) + INTERVAL ${g} DAY - INTERVAL 1 MONTH AND dt_saved_at < DATE(?) + INTERVAL ${g} DAY
       ORDER BY dt_saved_at DESC, id DESC`, [end, end]);

    if (existing.length > 0) {
      const row = existing[0];
      const keepNetWorth = n(row.net_worth) != 0;
      const totals = buildTotals(flows, balances, previousSavings, keepNetWorth ? row.net_worth : savedNetWorth);
      const fields = keepNetWorth ? ACCOUNT_FIELDS : TOTALS_FIELDS;
      await con.query(
        "UPDATE totals SET " + fields.map((f) => f + " = ?").join(", ") + " WHERE id = ?",
        [...fields.map((f) => totals[f]), row.id]);
      if (!keepNetWorth) {
        summary.net_worth_filled.push({month: start.slice(0, 7), net_worth: totals.net_worth, source: savedNetWorth === null ? "balances" : "saved"});
      }
      summary.updated++;
      if (existing.length > 1) {
        summary.duplicates.push({month: start.slice(0, 7), rows: existing.map((r) => r.dt_saved_at)});
      }
    }
    else {
      const totals = buildTotals(flows, balances, previousSavings, savedNetWorth);
      summary.net_worth_filled.push({month: start.slice(0, 7), net_worth: totals.net_worth, source: savedNetWorth === null ? "balances" : "saved"});
      await insertTotals(con, totals, end + " 00:00:00");
      summary.inserted++;
    }

    previousSavings = balances.savings;
    summary.months++;
    summary.first_month = summary.first_month || start.slice(0, 7);
    summary.last_month = start.slice(0, 7);
    year = nextYear;
    month = nextMonth;
  }

  return summary;
}

module.exports = {
  TOTALS_FIELDS,
  computeTotals,
  insertTotals,
  recalculateAllTotals,
  default: {
    TOTALS_FIELDS,
    computeTotals,
    insertTotals,
    recalculateAllTotals,
  }
};
