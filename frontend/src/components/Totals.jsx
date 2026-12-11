import React, {useState, useEffect} from 'react';
import Navbar from './Navbar';
import axios from 'axios';
import config from '../config';
import {i18n} from '../libs/translations';
import Swal from 'sweetalert2';
import withReactContent from 'sweetalert2-react-content';

const MySwal = withReactContent(Swal);

const ACCOUNTS = [
  {key: "bpi", label: "BPI"},
  {key: "t212", label: "Trading212"},
  {key: "coinbase", label: "Coinbase"},
  {key: "santander", label: "Santander"},
  {key: "savings", label: "Savings"},
  {key: "revolut", label: "Revolut"},
];

const METRICS = [
  {key: "return", label: "Return"},
  {key: "expense", label: "Expense"},
  {key: "balance", label: "Balance"},
];

const FIELDS = [
  ...ACCOUNTS.flatMap((a) => METRICS.map((m) => a.key + "_" + m.key)),
  "net_worth",
];

function fmt(value) {
  return Number(value || 0).toFixed(2);
}

export default function Totals() {
  const [rows, setRows] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({});

  function getTotals() {
    axios.get(config.BASE_URL + "/get-totals")
    .then(function(response) {
      if (response.data.status == "OK") {
        setRows(response.data.data);
      }
      else {
        MySwal.fire(response.data.error);
      }
    })
    .catch(function(err) {
      MySwal.fire(err.message);
    });
  }

  function startEditing(row) {
    var values = {dt_saved_at: row.dt_saved_at};
    for (var f of FIELDS) {
      values[f] = fmt(row[f]);
    }
    setDraft(values);
    setEditingId(row.id);
  }

  function cancelEditing() {
    setEditingId(null);
    setDraft({});
  }

  function changeDraft(field, value) {
    setDraft({...draft, [field]: value});
  }

  function saveRow() {
    axios.post(config.BASE_URL + "/update-totals", {id: editingId, ...draft})
    .then(function(response) {
      if (response.data.status == "OK") {
        MySwal.fire(i18n("Totals have been updated."));
        cancelEditing();
        getTotals();
      }
      else {
        MySwal.fire(response.data.error);
      }
    })
    .catch(function(err) {
      MySwal.fire(err.message);
    });
  }

  function recalculateTotals() {
    MySwal.fire({
      title: i18n("Recalculate all months?"),
      text: i18n("Return, expense and balance of every month until last month will be recalculated from the movements and snapshots. Manual edits to these values will be overwritten. Net worth is kept."),
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: i18n("Recalculate"),
      cancelButtonText: i18n("Cancel"),
    })
    .then(function(choice) {
      if (!choice.isConfirmed) return;
      MySwal.fire({title: i18n("Recalculating..."), allowOutsideClick: false, didOpen: () => MySwal.showLoading()});
      axios.post(config.BASE_URL + "/recalculate-totals")
      .then(function(response) {
        if (response.data.status == "OK") {
          var s = response.data.data;
          cancelEditing();
          getTotals();
          MySwal.fire({
            title: i18n("Totals recalculated"),
            icon: s.duplicates.length > 0 ? "warning" : "success",
            html: (
              <div>
                {s.months < 1 ? <p>{i18n("No movements or snapshots found.")}</p> :
                  <table className="table table-sm text-start">
                    <tbody>
                      <tr><td>{i18n("Months")}</td><td>{s.months} ({s.first_month} — {s.last_month})</td></tr>
                      <tr><td>{i18n("Rows updated")}</td><td>{s.updated}</td></tr>
                      <tr><td>{i18n("Rows added")}</td><td>{s.inserted}</td></tr>
                    </tbody>
                  </table>
                }
                {s.net_worth_filled.filter((f) => f.source == "balances").length > 0 &&
                  <div className="text-start">
                    <p><b>{i18n("No net worth was saved for these months, so it was calculated from the account balances:")}</b></p>
                    <ul>
                      {s.net_worth_filled.filter((f) => f.source == "balances").map((f) => <li key={f.month}>{f.month}: {Number(f.net_worth).toFixed(2)}</li>)}
                    </ul>
                  </div>
                }
                {s.duplicates.length > 0 &&
                  <div className="text-start">
                    <p><b>{i18n("These months have more than one row. Only the latest was updated:")}</b></p>
                    <ul>
                      {s.duplicates.map((d) => <li key={d.month}>{d.month}: {d.rows.join(", ")}</li>)}
                    </ul>
                  </div>
                }
              </div>
            ),
          });
        }
        else {
          MySwal.fire(response.data.error);
        }
      })
      .catch(function(err) {
        MySwal.fire(err.message);
      });
    });
  }

  useEffect(() => {
    getTotals();
  }, []);

  return (
    <>
      <Navbar />
      <div className="container-fluid">
        <h3 className="mt-3">{i18n("Totals")}</h3>
        <p><small>{i18n("A row is added each time you save the net worth on the Home page.")}</small></p>
        <div className="mb-3">
          <button type="button" className="btn btn-secondary" onClick={recalculateTotals} disabled={editingId !== null}>{i18n("Recalculate All Months")}</button>
        </div>
        <div className="table-responsive">
          <table className="table table-sm table-bordered align-middle" style={{fontSize: "0.85em"}}>
            <thead>
              <tr>
                <th rowSpan="2">{i18n("Saved at")}</th>
                {ACCOUNTS.map((a) => (
                  <th key={a.key} colSpan={METRICS.length} className="text-center">{i18n(a.label)}</th>
                ))}
                <th rowSpan="2">{i18n("Net Worth")}</th>
                <th rowSpan="2">{i18n("Actions")}</th>
              </tr>
              <tr>
                {ACCOUNTS.map((a) => METRICS.map((m) => (
                  <th key={a.key + "_" + m.key}>{i18n(m.label)}</th>
                )))}
              </tr>
            </thead>
            <tbody>
              {rows.length < 1 &&
                <tr><td colSpan={FIELDS.length + 2}>{i18n("No totals saved yet.")}</td></tr>
              }
              {rows.map((row) => (
                editingId == row.id ? (
                  <tr key={row.id}>
                    <td>
                      <input type="text" className="form-control form-control-sm" style={{minWidth: "11em"}} value={draft.dt_saved_at} onChange={(e) => changeDraft("dt_saved_at", e.target.value)} />
                    </td>
                    {FIELDS.map((f) => (
                      <td key={f}>
                        <input type="text" className="form-control form-control-sm" style={{minWidth: "6em"}} value={draft[f]} onChange={(e) => changeDraft(f, e.target.value)} />
                      </td>
                    ))}
                    <td className="text-nowrap">
                      <button className="btn btn-sm btn-primary me-1" onClick={saveRow}>{i18n("Save")}</button>
                      <button className="btn btn-sm btn-secondary" onClick={cancelEditing}>{i18n("Cancel")}</button>
                    </td>
                  </tr>
                ) : (
                  <tr key={row.id}>
                    <td className="text-nowrap">{row.dt_saved_at}</td>
                    {FIELDS.map((f) => (
                      <td key={f} className="text-end">{fmt(row[f])}</td>
                    ))}
                    <td>
                      <button className="btn btn-sm btn-primary" onClick={() => startEditing(row)} disabled={editingId !== null}>{i18n("Edit")}</button>
                    </td>
                  </tr>
                )
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
