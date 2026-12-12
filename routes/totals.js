var express = require('express');
var router = express.Router();
const database = require('../libs/database');
const {EDITABLE_FIELDS, refreshNetWorth, recalculateAllTotals} = require('../libs/totals');

var {con, con2} = database.getMySQLConnections();

router.get("/get-totals", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  try {
    var [rows] = await con2.query("SELECT * FROM totals ORDER BY dt_saved_at DESC, id DESC");
    res.json({status: "OK", data: rows});
  }
  catch (err) {
    console.log(err);
    res.json({status: "NOK", error: "There was an error getting the totals."});
  }
});

router.post("/update-totals", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  var id = req.body.id;
  var fields = [];
  var values = [];

  for (var key of EDITABLE_FIELDS) {
    if (req.body[key] === undefined) continue;
    var value = Number(req.body[key]);
    if (req.body[key] === "" || isNaN(value)) {
      res.json({status: "NOK", error: "Invalid value for " + key + "."});
      return;
    }
    fields.push(key + " = ?");
    values.push(value);
  }

  if (req.body.dt_saved_at !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(String(req.body.dt_saved_at).trim())) {
      res.json({status: "NOK", error: "Invalid date. Use YYYY-MM-DD HH:MM:SS."});
      return;
    }
    fields.push("dt_saved_at = ?");
    values.push(String(req.body.dt_saved_at).trim());
  }

  if (!id || fields.length < 1) {
    res.json({status: "NOK", error: "Nothing to update."});
    return;
  }

  values.push(id);

  const connection = await con2.getConnection();
  try {
    await connection.beginTransaction();
    var [result] = await connection.query("UPDATE totals SET " + fields.join(", ") + " WHERE id = ?", values);
    if (result.affectedRows < 1) {
      await connection.rollback();
      res.json({status: "NOK", error: "Totals row not found."});
      return;
    }
    await refreshNetWorth(connection, id);
    await connection.commit();
    res.json({status: "OK", data: "Totals have been updated."});
  }
  catch (err) {
    await connection.rollback();
    console.log(err);
    res.json({status: "NOK", error: "There was an error updating the totals."});
  }
  finally {
    connection.release();
  }
});

router.post("/recalculate-totals", async (req, res) => {
  if (!req.session.isLoggedIn) {
    res.json({status: "NOK", error: "Invalid Authorization."});
    return;
  }

  // All months are rewritten together, or none if something fails.
  const connection = await con2.getConnection();
  try {
    await connection.beginTransaction();
    var summary = await recalculateAllTotals(connection);
    await connection.commit();
    res.json({status: "OK", data: summary});
  }
  catch (err) {
    await connection.rollback();
    console.log(err);
    res.json({status: "NOK", error: "There was an error recalculating the totals."});
  }
  finally {
    connection.release();
  }
});

module.exports = router;
