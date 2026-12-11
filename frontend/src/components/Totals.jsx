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

  useEffect(() => {
    getTotals();
  }, []);

  return (
    <>
      <Navbar />
      <div className="container-fluid">
        <h3 className="mt-3">{i18n("Totals")}</h3>
        <p><small>{i18n("A row is added each time you save the net worth on the Home page.")}</small></p>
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
