var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');
var mysql = require("mysql2");
var mysql2 = require('mysql2/promise');
var secretConfig = require('./secret-config');
var session = require('express-session');
const readerXLS = require('xlsx');
var fileUpload = require('express-fileupload');
const fs = require("fs");
const csv = require('fast-csv');

var authRouter = require('./routes/auth');
var bpiRouter = require('./routes/bpi');
var expensesRouter = require('./routes/expenses');
var returnsRouter = require('./routes/returns');
var savingsRouter = require('./routes/savings');
var polymarketRouter = require('./routes/polymarket');
var santanderRouter = require('./routes/santander');
var revolutRouter = require('./routes/revolut');
var t212Router = require('./routes/trading212');
var coinbaseRouter = require('./routes/coinbase');
var binanceRouter = require('./routes/binance');
var estimatedDataRouter = require('./routes/estimated-data');
var creditAndDebtRouter = require('./routes/credit_and_debt');
var budgetsRouter = require('./routes/budgets');
var goalsRouter = require('./routes/goals');
var externalRouter = require('./routes/external');
var inventoryRouter = require('./routes/inventory');
var yearlyExpenseCalendarRouter = require('./routes/yearly_expense_calendar');
var aiRouter = require('./routes/ai');
var expenseTrackerRouter = require('./routes/expense-tracker');
var monthlyReportRouter = require('./routes/monthly-report');
var totalsRouter = require('./routes/totals');

var app = express();

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(logger('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use(fileUpload({
  limits: { fileSize: 50 * 1024 * 1024 },
  useTempFiles : true,
  tempFileDir : '/tmp/'
}));

app.use(session({
  secret: secretConfig.SESSION_KEY,
  resave: false,
  saveUninitialized: true
}));

app.use('/', authRouter);
app.use('/', bpiRouter);
app.use('/', expensesRouter);
app.use('/', returnsRouter);
app.use('/', savingsRouter);
app.use('/', polymarketRouter);
app.use('/', santanderRouter);
app.use('/', revolutRouter);
app.use('/', t212Router);
app.use('/', coinbaseRouter);
app.use('/', binanceRouter);
app.use('/', estimatedDataRouter);
app.use('/', creditAndDebtRouter);
app.use('/', budgetsRouter);
app.use('/', goalsRouter);
app.use('/', externalRouter);
app.use('/', inventoryRouter);
app.use('/', yearlyExpenseCalendarRouter);
app.use('/', aiRouter);
app.use('/', expenseTrackerRouter);
app.use('/', monthlyReportRouter);
app.use('/', totalsRouter);
app.use(express.static(path.resolve(__dirname) + '/frontend/dist'));

// catch 404 and forward to error handler
app.use(function(req, res, next) {
  next(createError(404));
});

// error handler
app.use(function(err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  // render the error page
  res.status(err.status || 500);
  res.render('error');
});

module.exports = app;
