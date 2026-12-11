// Month-end totals: one row per saved net worth, with the return, expense and
// balance of each account.
//
// Period: everything dated after the previous save (previous totals row, or
// the previous net worth snapshot for the very first row) up to now.
//
// Return:  banks -> money that came in (positive movements);
//          T212 / Revolut stocks -> profit from sales;
//          Coinbase -> current profit (value - deposit) of the latest snapshot;
//          savings -> increase of the balance since the previous save.
// Expense: banks -> movements flagged as expense;
//          T212 / Revolut stocks -> losses from sales;
//          Coinbase -> coinbase_expenses;
//          savings -> decrease of the balance since the previous save.

const TOTALS_FIELDS = [
  "bpi_return", "bpi_expense", "bpi_balance",
  "t212_return", "t212_expense", "t212_balance",
  "coinbase_return", "coinbase_expense", "coinbase_balance",
  "santander_return", "santander_expense", "santander_balance",
  "savings_return", "savings_expense", "savings_balance",
  "revolut_return", "revolut_expense", "revolut_balance",
  "net_worth",
];

// Revolut rows that never touched the balance.
const REVOLUT_COMPLETED = "UPPER(COALESCE(estado, '')) NOT REGEXP 'PEND|REVERT|RECUS|DECLIN|FAIL|CANCEL'";

function n(value) {
  return Number(value || 0);
}

function round2(value) {
  return Number(n(value).toFixed(2));
}

async function one(con2, sql, params) {
  const [rows] = await con2.query(sql, params || []);
  return rows.length > 0 ? rows[0] : {};
}

async function getPeriodStart(con2) {
  const lastTotals = await one(con2, "SELECT * FROM totals ORDER BY dt_saved_at DESC, id DESC LIMIT 1");
  if (lastTotals.dt_saved_at) {
    return {start: lastTotals.dt_saved_at, previous: lastTotals};
  }
  const lastSnapshot = await one(con2, "SELECT created_at FROM net_worth_snapshots ORDER BY created_at DESC LIMIT 1");
  if (lastSnapshot.created_at) {
    return {start: lastSnapshot.created_at, previous: null};
  }
  const monthAgo = await one(con2, "SELECT NOW() - INTERVAL 1 MONTH AS start");
  return {start: monthAgo.start, previous: null};
}

// Must run before the new net worth snapshot is inserted, so the period
// starts at the previous save.
async function computeTotals(con2, netWorth) {
  const {start, previous} = await getPeriodStart(con2);

  const bankSql = (table) => `
    SELECT
      COALESCE(SUM(CASE WHEN valor > 0 THEN valor ELSE 0 END), 0) AS inflow,
      COALESCE(SUM(CASE WHEN valor < 0 AND is_expense = 1 THEN ABS(valor) ELSE 0 END), 0) AS expense
    FROM ${table}
    WHERE data_mov > DATE(?) AND data_mov <= CURDATE()`;

  const salesSql = (table) => `
    SELECT
      COALESCE(SUM(CASE WHEN \`return\` > 0 THEN \`return\` ELSE 0 END), 0) AS gain,
      COALESCE(SUM(CASE WHEN \`return\` < 0 THEN ABS(\`return\`) ELSE 0 END), 0) AS loss
    FROM ${table}
    WHERE type = 'sell' AND date_mov > DATE(?) AND date_mov <= CURDATE()`;

  const [
    bpi, bpiBalance,
    santander, santanderBalance,
    revolutCash, revolutCashBalance, revolutStocksBalance, revolutSales,
    t212Sales, t212Balance,
    coinbaseSnapshot, coinbaseExpenses,
    savingsBalance,
  ] = await Promise.all([
    one(con2, bankSql("bpi_mov"), [start]),
    one(con2, "SELECT saldo FROM bpi_mov ORDER BY data_mov DESC, id DESC LIMIT 1"),
    one(con2, bankSql("santander_mov"), [start]),
    one(con2, "SELECT balance FROM santander ORDER BY created_at DESC LIMIT 1"),
    one(con2, `
      SELECT
        COALESCE(SUM(CASE WHEN montante > 0 THEN montante ELSE 0 END), 0) AS inflow,
        COALESCE(SUM(CASE WHEN montante < 0 AND is_expense = 1 THEN ABS(montante) ELSE 0 END), 0) AS expense
      FROM revolut_mov
      WHERE ${REVOLUT_COMPLETED} AND data_inicio > ? AND data_inicio <= NOW()`, [start]),
    one(con2, "SELECT saldo FROM revolut_mov ORDER BY id DESC LIMIT 1"),
    one(con2, "SELECT balance FROM revolut_portfolio_snapshot_headers ORDER BY created_at DESC LIMIT 1"),
    one(con2, salesSql("revolut_account_activity"), [start]),
    one(con2, salesSql("t212_account_activity"), [start]),
    one(con2, "SELECT balance FROM t212_portfolio_snapshot_headers ORDER BY created_at DESC LIMIT 1"),
    one(con2, `
      SELECT h.balance, COALESCE(SUM(a.value - a.deposit), 0) AS profit
      FROM coinbase_portfolio_snapshot_headers h
      LEFT JOIN coinbase_portfolio_snapshot_assets a ON a.snapshot_id = h.id
      WHERE h.id = (SELECT id FROM coinbase_portfolio_snapshot_headers ORDER BY created_at DESC, id DESC LIMIT 1)
      GROUP BY h.id, h.balance`),
    one(con2, "SELECT COALESCE(SUM(ABS(value)), 0) AS expense FROM coinbase_expenses WHERE date > DATE(?) AND date <= CURDATE()", [start]),
    one(con2, "SELECT cash + vouchers + gift_cards + savings_accounts_total + loyalty_balance + other_wallets_balance AS balance FROM savings ORDER BY created_at DESC LIMIT 1"),
  ]);

  const savings = n(savingsBalance.balance);
  const savingsChange = previous ? savings - n(previous.savings_balance) : 0;

  const totals = {
    bpi_return: n(bpi.inflow),
    bpi_expense: n(bpi.expense),
    bpi_balance: n(bpiBalance.saldo),
    t212_return: n(t212Sales.gain),
    t212_expense: n(t212Sales.loss),
    t212_balance: n(t212Balance.balance),
    coinbase_return: n(coinbaseSnapshot.profit),
    coinbase_expense: n(coinbaseExpenses.expense),
    coinbase_balance: n(coinbaseSnapshot.balance),
    santander_return: n(santander.inflow),
    santander_expense: n(santander.expense),
    santander_balance: n(santanderBalance.balance),
    savings_return: Math.max(savingsChange, 0),
    savings_expense: Math.max(-savingsChange, 0),
    savings_balance: savings,
    revolut_return: n(revolutCash.inflow) + n(revolutSales.gain),
    revolut_expense: n(revolutCash.expense) + n(revolutSales.loss),
    revolut_balance: n(revolutCashBalance.saldo) + n(revolutStocksBalance.balance),
    net_worth: n(netWorth),
  };

  for (const key of TOTALS_FIELDS) {
    totals[key] = round2(totals[key]);
  }
  return totals;
}

async function insertTotals(con2, totals) {
  const sql = "INSERT INTO totals (" + TOTALS_FIELDS.join(", ") + ") VALUES (" + TOTALS_FIELDS.map(() => "?").join(", ") + ")";
  await con2.query(sql, TOTALS_FIELDS.map((key) => totals[key]));
}

module.exports = {
  TOTALS_FIELDS,
  computeTotals,
  insertTotals,
  default: {
    TOTALS_FIELDS,
    computeTotals,
    insertTotals,
  }
};
