import React from 'react';
import axios from 'axios';
import config from '../config';
import {i18n} from '../libs/translations';
import Swal from 'sweetalert2';
import withReactContent from 'sweetalert2-react-content';

const MySwal = withReactContent(Swal);

function fmt(value) {
  return Number(value).toFixed(2);
}

function AccountResult({result}) {
  if (result.empty) {
    return (
      <div className="mb-3">
        <h5>{result.account}</h5>
        <p>{i18n("No imported movements found.")}</p>
      </div>
    );
  }

  return (
    <div className="mb-3">
      <h5>
        {result.account}&nbsp;
        <span className={"badge " + (result.ok ? "bg-success" : "bg-danger")}>
          {result.ok ? i18n("OK") : i18n("Inconsistent")}
        </span>
      </h5>
      <table className="table table-sm text-start">
        <tbody>
          <tr><td>{i18n("Movements")}</td><td>{result.count}</td></tr>
          <tr><td>{i18n("Period")}</td><td>{String(result.first_date).slice(0, 10)} — {String(result.last_date).slice(0, 10)}</td></tr>
          <tr><td>{i18n("Opening balance")}</td><td>{fmt(result.opening_balance)}</td></tr>
          <tr><td>{i18n("Sum of movements")}</td><td>{fmt(result.sum)}</td></tr>
          <tr><td>{i18n("Expected balance")}</td><td>{fmt(result.expected_balance)}</td></tr>
          <tr><td>{i18n("Final balance")}</td><td>{fmt(result.actual_balance)}</td></tr>
          <tr><td>{i18n("Difference")}</td><td className={result.difference == 0 ? "" : "text-danger"}>{fmt(result.difference)}</td></tr>
        </tbody>
      </table>
      {result.breaks.length > 0 &&
        <>
          <p className="text-start"><b>{i18n("Movements where the balance doesn't match")}:</b></p>
          <div style={{maxHeight: "250px", overflowY: "auto"}}>
            <table className="table table-sm text-start" style={{fontSize: "0.85em"}}>
              <thead>
                <tr>
                  <th>{i18n("Date")}</th>
                  <th>{i18n("Description")}</th>
                  <th>{i18n("Previous balance")}</th>
                  <th>{i18n("Value")}</th>
                  <th>{i18n("Expected balance")}</th>
                  <th>{i18n("Balance")}</th>
                  <th>{i18n("Difference")}</th>
                </tr>
              </thead>
              <tbody>
                {result.breaks.map((b) => (
                  <tr key={b.id}>
                    <td>{String(b.date).slice(0, 10)}</td>
                    <td>{b.description}</td>
                    <td>{fmt(b.previous_balance)}</td>
                    <td>{fmt(b.value)}</td>
                    <td>{fmt(b.expected_balance)}</td>
                    <td>{fmt(b.actual_balance)}</td>
                    <td className="text-danger">{fmt(b.difference)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      }
    </div>
  );
}

export function testAccountIntegrity(endpoint) {
  axios.get(config.BASE_URL + endpoint)
  .then(function(response) {
    if (response.data.status == "OK") {
      var results = response.data.data;
      var allOk = results.every((r) => r.ok);
      MySwal.fire({
        title: i18n("Account Integrity"),
        icon: allOk ? "success" : "warning",
        width: "60em",
        html: (
          <div>
            <p>{allOk ? i18n("The sum of all movements matches the final balance.") : i18n("The sum of all movements doesn't match the final balance. Some movements may be missing.")}</p>
            {results.map((r) => <AccountResult key={r.account} result={r} />)}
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
}

export default function AccountIntegrityButton({endpoint, className}) {
  return (
    <div className={className || "mb-3"}>
      <button type="button" className="btn btn-secondary" onClick={() => testAccountIntegrity(endpoint)}>{i18n("Test Account Integrity")}</button>
    </div>
  );
}
