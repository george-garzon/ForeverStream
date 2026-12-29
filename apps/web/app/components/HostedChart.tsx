"use client";

import { useState } from "react";
import type { Metric, Point } from "../hosted";

export const number = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
const when = (t: number, step: number) =>
  new Date(t).toLocaleString("en-US", step === 1 ? { hour: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });

/** The next round number at or above the largest bar: 1, 2, 2.5 or 5 times a power of ten. */
function niceMax(n: number) {
  const power = 10 ** Math.floor(Math.log10(n || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((m) => m >= n)!;
}

export function BarChart({ label, total, metric, points, step }: { label: string; total: string; metric: Metric; points: Point[]; step: number }) {
  const [at, setAt] = useState<number | null>(null);
  const max = metric === "onAirHours" ? step : niceMax(Math.max(...points.map((p) => p[metric])));
  // A week of hourly bars needs the day as well as the hour.
  const long = step === 1 && points.length > 24;
  const end = (t: number) => when(t, long ? 24 : step);
  const hovered = at === null ? null : points[at];
  return (
    <div className="card dash-chart">
      <h3>{label}</h3>
      <div className="dash-total">{total}</div>
      <div className="dash-plot" role="img" aria-label={`${label}, ${points.length} bars. The figures are in the table below.`} onPointerLeave={() => setAt(null)}>
        {[max, max / 2, 0].map((v) => <span key={v} className="dash-grid" style={{ bottom: `${(v / max) * 100}%` }}><small>{number(v, 1)}</small></span>)}
        <div className="dash-bars">
          {points.map((p, i) => (
            <span key={p.t} className={at === i ? "is-on" : undefined} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
              <i style={{ height: `${(p[metric] / max) * 100}%` }} />
            </span>
          ))}
        </div>
        {hovered && (
          <div className="dash-tip" style={{ left: `${Math.min(88, Math.max(12, ((at! + 0.5) / points.length) * 100))}%` }}>
            <b>{number(hovered[metric], 1)}</b> {long && `${end(hovered.t)}, `}{when(hovered.t, step)}
          </div>
        )}
      </div>
      <div className="dash-ends"><span>{end(points[0].t)}</span><span>{end(points.at(-1)!.t)}</span></div>
      <details>
        <summary>Show as a table</summary>
        <div className="dash-table">
          <table>
            <thead><tr><th>{step === 1 ? "Hour (UTC)" : "Day (UTC)"}</th><th>{label}</th></tr></thead>
            <tbody>{points.map((p) => <tr key={p.t}><td>{long && `${end(p.t)}, `}{when(p.t, step)}</td><td>{number(p[metric], 1)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
