var express = require('express');
var router = express.Router();
const database = require('../libs/database');
const totals = require('../libs/totals');
const axios = require('axios');
const secretConfig = require('../secret-config');

var {con, con2} = database.getMySQLConnections();

router.get("/get-net-worth", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  var sql1 = "SELECT * FROM bpi_mov ORDER BY data_mov DESC, id DESC LIMIT 1";
  var result1 = await con2.query(sql1);
  var saldo_bpi = 0;
  if (result1[0].length > 0) {
    saldo_bpi = result1[0][0].saldo;
  }
  

  var sql2 = "SELECT * FROM t212_portfolio_snapshot_headers ORDER BY created_at DESC LIMIT 1";
  var result2 = await con2.query(sql2);
  var saldo_t212 = 0;
  if (result2[0].length > 0) {
    saldo_t212 = result2[0][0].balance;
  }
  

  var sql3 = "SELECT * FROM coinbase_portfolio_snapshot_headers ORDER BY created_at DESC LIMIT 1";
  var result3 = await con2.query(sql3);
  var saldo_coinbase = 0;
  if (result3[0].length > 0) {
    saldo_coinbase = result3[0][0].balance;
  }

  var sql5 = "SELECT * FROM polymarket_portfolio_snapshot ORDER BY created_at DESC LIMIT 1";
  var result5 = await con2.query(sql5);
  var saldo_polymarket = 0;
  if (result5[0].length > 0) {
    saldo_polymarket = result5[0][0].balance;
  }

  var sql6 = "SELECT * FROM santander ORDER BY created_at DESC LIMIT 1";
  var result6 = await con2.query(sql6);
  var saldo_santander = 0;
  if (result6[0].length > 0) {
    saldo_santander = result6[0][0].balance;
  }

  var sql7 = "SELECT cash + vouchers + gift_cards + savings_accounts_total + loyalty_balance + other_wallets_balance AS balance FROM savings ORDER BY created_at DESC LIMIT 1";
  var result7 = await con2.query(sql7);
  var saldo_savings = 0;
  if (result7[0].length > 0) {
    saldo_savings = result7[0][0].balance;
  }

  var sql8 = "SELECT * FROM revolut_portfolio_snapshot_headers ORDER BY created_at DESC LIMIT 1";
  var result8 = await con2.query(sql8);
  var saldo_revolut_stocks = 0;
  if (result8[0].length > 0) {
    saldo_revolut_stocks = result8[0][0].balance;
  }

  var sql9 = "SELECT * FROM revolut_mov ORDER BY id DESC LIMIT 1";
  var result9 = await con2.query(sql9);
  var saldo_revolut = 0;
  if (result9[0].length > 0) {
    saldo_revolut = result9[0][0].saldo;
  }

  var total = (Number(saldo_bpi) + Number(saldo_t212) + Number(saldo_coinbase) + Number(saldo_polymarket) + Number(saldo_santander) + Number(saldo_savings) + Number(saldo_revolut_stocks) + Number(saldo_revolut)).toFixed(2);

  res.json({status: "OK", data: total});
});

router.post("/save-net-worth", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  const { net_worth } = req.body;

  console.log("Received net worth to save:", net_worth);

  if (isNaN(net_worth)) {
    res.json({status: "NOK", error: "Invalid net worth value."});
    return;
  }

  // The totals are worked out before the new snapshot is inserted, so their
  // period starts at the previous save. Both rows are saved together.
  const connection = await con2.getConnection();
  try {
    await connection.beginTransaction();
    var monthTotals = await totals.computeTotals(connection, net_worth);
    var sql = "INSERT INTO net_worth_snapshots (net_worth) VALUES (?)";
    await connection.query(sql, [net_worth]);
    await totals.insertTotals(connection, monthTotals);
    await connection.commit();
  }
  catch (err) {
    await connection.rollback();
    console.log(err);
    res.json({status: "NOK", error: "There was an error saving the net worth."});
    return;
  }
  finally {
    connection.release();
  }

  res.json({status: "OK", data: "Net worth saved successfully."});
});

router.post("/delete-last-net-worth", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  var sql = "DELETE FROM net_worth_snapshots ORDER BY created_at DESC LIMIT 1";
  await con2.query(sql);

  // Remove the totals row that was saved with it.
  var sql2 = "DELETE FROM totals ORDER BY dt_saved_at DESC, id DESC LIMIT 1";
  await con2.query(sql2);

  res.json({status: "OK", data: "Last net worth deleted successfully."});
});

router.get("/get-net-worth-snapshots", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  var sql = "SELECT * FROM net_worth_snapshots ORDER BY created_at DESC";
  var result = await con2.query(sql);
  var snapshots = [];
  if (result[0].length > 0) {
    snapshots = result[0];
  }

  res.json({status: "OK", data: snapshots});
});

router.get("/get-crypto-profit", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  var sql2 = "SELECT * FROM polymarket_portfolio_snapshot ORDER BY created_at DESC LIMIT 1";
  var result2 = await con2.query(sql2);
  var profit_polymarket = 0;
  if (result2[0].length > 0) {
    profit_polymarket = Number(result2[0][0].profit);
  }

  const [lastCoinbaseSnapshotRows] = await con2.execute(
    `SELECT id, balance, created_at 
     FROM coinbase_portfolio_snapshot_headers
     ORDER BY created_at DESC
     LIMIT 1`
  );

  var coinbaseProfit = 0;

  if (lastCoinbaseSnapshotRows.length > 0) {
    const lastCoinbaseSnapshot = lastCoinbaseSnapshotRows[0];

    const [coinbaseAssetRows] = await con2.execute(
      `SELECT deposit, value
      FROM coinbase_portfolio_snapshot_assets
      WHERE snapshot_id = ?`,
      [lastCoinbaseSnapshot.id]
    );

    for (const asset of coinbaseAssetRows) {
      coinbaseProfit += (Number(asset.value) - Number(asset.deposit));
    }
  }

  const [lastBinanceSnapshotRows] = await con2.execute(
    `SELECT id, balance, created_at 
     FROM binance_portfolio_snapshot_headers
     ORDER BY created_at DESC
     LIMIT 1`
  );

  var binanceProfit = 0;

  if (lastBinanceSnapshotRows.length > 0) {
    const lastBinanceSnapshot = lastBinanceSnapshotRows[0];

    const [binanceAssetRows] = await con2.execute(
      `SELECT deposit, value
      FROM binance_portfolio_snapshot_assets
      WHERE snapshot_id = ?`,
      [lastBinanceSnapshot.id]
    );

    for (const asset of binanceAssetRows) {
      binanceProfit += (Number(asset.value) - Number(asset.deposit));
    }
  }

  var total_profit = (profit_polymarket + coinbaseProfit + binanceProfit).toFixed(2);
  res.json({status: "OK", data: total_profit});
});

router.get("/get-xp", (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  axios.get(secretConfig.SCIENCE_RPG_URL + "/external/get-stats", {
    params: {
      api_key: secretConfig.SCIENCE_RPG_API_KEY
    }
  })
  .then(function(response) {
    res.json({status: "OK", data: Number(response.data.data.xp)});
  })
  .catch(function(error) {
    console.error("Error fetching XP:", error);
    res.json({status: "NOK", error: "Failed to fetch XP."});
  });
});

router.get("/get-yearly-inflows", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  try {
    // First, get years that have at least one positive value in January
    var sqlYearsWithJanuaryInflows = `
      SELECT DISTINCT YEAR(data_mov) as year
      FROM bpi_mov 
      WHERE MONTH(data_mov) = 1 
      AND valor > 0
      ORDER BY year DESC
    `;
    
    var yearsResult = await con2.query(sqlYearsWithJanuaryInflows);
    
    if (yearsResult[0].length === 0) {
      res.json({
        status: "OK",
        data: {
          years: [],
          inflows: []
        }
      });
      return;
    }

    // Get the years as an array
    var validYears = yearsResult[0].map(row => row.year);
    
    // Now get the sum of positive values for each valid year
    var sqlYearlyInflows = `
      SELECT 
        YEAR(data_mov) as year,
        SUM(valor) as total_inflow
      FROM bpi_mov 
      WHERE valor > 0 
      AND YEAR(data_mov) IN (${validYears.join(',')})
      GROUP BY YEAR(data_mov)
      ORDER BY year DESC
    `;
    
    var inflowsResult = await con2.query(sqlYearlyInflows);
    
    var years = [];
    var inflows = [];
    
    if (inflowsResult[0].length > 0) {
      inflowsResult[0].forEach(row => {
        years.push(row.year);
        inflows.push(Number(row.total_inflow));
      });
    }

    res.json({
      status: "OK",
      data: {
        years: years,
        inflows: inflows
      }
    });
    
  } catch (error) {
    console.error("Error getting yearly inflows:", error);
    res.json({status: "NOK", error: "Failed to fetch yearly inflows."});
  }
});

router.get("/get-extra-revenue", (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  var sql = "SELECT * FROM extra_revenue";

  con.query(sql, function(err, result) {
    if (err) {
      console.log(err);
      return res.json({status: "NOK", data: "There was an error fetching extra revenue."});
    }

    return res.json({status: "OK", data: result});
  });
});

router.post("/insert-extra-revenue", (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  var amount = req.body.extraRevenueAmount;
  var date = req.body.extraRevenueDate;

  var sql = "INSERT INTO extra_revenue (amount, date) VALUES (?, ?)";

  con.query(sql, [amount, date], function(err, result) {
    if (err) {
      console.log(err);
      return res.json({status: "NOK", data: "There was an error inserting extra revenue."});
    }

    res.json({status: "OK", data: "Extra revenue has been inserted successfully."});
  });
});

module.exports = router;
