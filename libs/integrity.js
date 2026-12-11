// Account integrity check: sums every imported movement and verifies that the
// result matches the balance reported by the bank after the last movement.
//
// Each movement must provide:
//   date    - used to group movements of the same day (string, YYYY-MM-DD...)
//   delta   - effect of the movement on the balance (number)
//   balance - balance reported by the bank after the movement (number)
//   description, id

function toCents(value) {
  return Math.round(Number(value) * 100);
}

function fromCents(cents) {
  return Number((cents / 100).toFixed(2));
}

// Movements of the same day can be stored in any order (imports run
// asynchronously), so inside each day we follow the balance chain: the next
// movement is the one whose balance equals the previous balance plus its delta.
function orderByBalanceChain(movements) {
  var groups = [];
  var byDay = {};
  for (var m of movements) {
    var day = String(m.date).slice(0, 10);
    if (!byDay[day]) {
      byDay[day] = [];
      groups.push(byDay[day]);
    }
    byDay[day].push(m);
  }

  var ordered = [];
  var prev = null;
  for (var group of groups) {
    var remaining = group.slice();
    while (remaining.length > 0) {
      var idx = -1;
      if (prev !== null) {
        idx = remaining.findIndex((m) => prev + m.deltaCents == m.balanceCents);
      }
      else {
        // First movement overall: pick one that no other movement of the day leads into.
        idx = remaining.findIndex((m) => !remaining.some((o) => o !== m && o.balanceCents == m.balanceCents - m.deltaCents));
      }
      if (idx < 0) idx = 0;
      var next = remaining.splice(idx, 1)[0];
      ordered.push(next);
      prev = next.balanceCents;
    }
  }
  return ordered;
}

function checkAccount(name, movements) {
  var items = movements.map((m) => ({
    ...m,
    deltaCents: toCents(m.delta),
    balanceCents: toCents(m.balance),
  }));

  if (items.length < 1) {
    return {
      account: name,
      count: 0,
      ok: true,
      empty: true,
      breaks: [],
    };
  }

  items = orderByBalanceChain(items);

  var first = items[0];
  var last = items[items.length - 1];
  var openingCents = first.balanceCents - first.deltaCents;
  var sumCents = items.reduce((acc, m) => acc + m.deltaCents, 0);
  var expectedCents = openingCents + sumCents;
  var actualCents = last.balanceCents;

  var breaks = [];
  var running = openingCents;
  for (var m of items) {
    var expected = running + m.deltaCents;
    if (expected != m.balanceCents) {
      breaks.push({
        id: m.id,
        date: m.date,
        description: m.description,
        previous_balance: fromCents(running),
        value: fromCents(m.deltaCents),
        expected_balance: fromCents(expected),
        actual_balance: fromCents(m.balanceCents),
        difference: fromCents(m.balanceCents - expected),
      });
    }
    running = m.balanceCents;
  }

  return {
    account: name,
    count: items.length,
    first_date: first.date,
    last_date: last.date,
    opening_balance: fromCents(openingCents),
    sum: fromCents(sumCents),
    expected_balance: fromCents(expectedCents),
    actual_balance: fromCents(actualCents),
    difference: fromCents(actualCents - expectedCents),
    ok: expectedCents == actualCents && breaks.length == 0,
    breaks: breaks,
  };
}

module.exports = {
  checkAccount,
  default: {
    checkAccount,
  }
};
