"use client";

import { useMemo, useState } from "react";
import { daysUntil, meetingOdds, moveLabel, rangeLabel, type Forecast, type MeetingOdds, type Target } from "@/lib/fedwatch-math";
import { niceTicks } from "./dashboard/charts";
import { Card, Empty, useSize } from "./dashboard/ui";
import "./dashboard/dashboard.css";
import { T, useT } from "./prefs";

export interface FedWatchViewData {
  target: Target | null;
  lastMeeting: string | null;
  forecasts: Forecast[];
  history: Forecast[];
  fetchedAt: string;
  /** "cme": CME FedWatch API. "futures": computed here from fed funds futures (free). */
  source?: "cme" | "futures";
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", opts);

function Split({ o, big = false }: { o: MeetingOdds; big?: boolean }) {
  const parts = [
    { k: "cut", label: "Cut", v: o.cut },
    { k: "hold", label: "Hold", v: o.hold },
    { k: "hike", label: "Hike", v: o.hike },
  ].filter((p) => p.v > 0.0005);
  return (
    <div className={`pl-fw-split ${big ? "is-big" : ""}`} role="img" aria-label={parts.map((p) => `${p.label} ${pct(p.v)}`).join(", ")}>
      {parts.map((p) => (
        <span key={p.k} className={`is-${p.k}`} style={{ flexGrow: p.v }}>
          {p.v >= (big ? 0.08 : 0.18) && <b>{big ? `${p.label} ${pct(p.v)}` : `${Math.round(p.v * 100)}%`}</b>}
        </span>
      ))}
    </div>
  );
}

export function FedWatchView({ data, now }: { data: FedWatchViewData; now: string }) {
  const __t = useT();
  const nowDate = useMemo(() => new Date(now), [now]);
  const odds = useMemo(() => data.forecasts.map((f) => meetingOdds(f, data.target)), [data]);
  const [sel, setSel] = useState(0);
  if (odds.length === 0) return <Empty><T>{"No FedWatch forecasts are available right now."}</T></Empty>;
  const next = odds[0];
  const chosen = odds[Math.min(sel, odds.length - 1)];
  const days = daysUntil(next.meetingDt, nowDate);
  const lead = [
    { label: "cut", v: next.cut },
    { label: "hold", v: next.hold },
    { label: "hike", v: next.hike },
  ].sort((a, b) => b.v - a.v)[0];

  return (
    <>
      <div className="pl-grid pl-fw-top">
        <Card className="pl-fw-hero" glow={lead.label === "cut" ? "up" : lead.label === "hike" ? "down" : "blue"}>
          <div className="pl-fw-hero-head">
            <div>
              <span className="pl-fw-label"><T>{"NEXT FOMC MEETING"}</T></span>
              <h2>{fmtDate(next.meetingDt, { weekday: "short", month: "long", day: "numeric", year: "numeric" })}</h2>
              <em>{days === 0 ? <T>{"Decision today · 2:00 PM ET"}</T> : days === 1 ? <T>{"Tomorrow"}</T> : <T>{`In ${days} days`}</T>}</em>
            </div>
            <div className="pl-fw-target">
              <span className="pl-fw-label"><T>{"CURRENT TARGET"}</T></span>
              <b>{data.target ? rangeLabel(data.target) : "–"}</b>
              {data.lastMeeting && <em><T>{"Set"}</T>{" "}{fmtDate(data.lastMeeting)}</em>}
            </div>
          </div>
          <Split o={next} big />
          <div className="pl-mini-grid pl-fw-stats">
            <div><span><T>{"CUT"}</T></span><b className="pl-up">{pct(next.cut)}</b></div>
            <div><span><T>{"HOLD"}</T></span><b className="pl-blue">{pct(next.hold)}</b></div>
            <div><span><T>{"HIKE"}</T></span><b className="pl-down">{pct(next.hike)}</b></div>
            <div><span><T>{"IMPLIED RATE"}</T></span><b>{next.impliedRate != null ? `${next.impliedRate.toFixed(2)}%` : "–"}</b></div>
          </div>
          <div className="pl-fw-read">
            <T>{"Markets price a"}</T>{" "}<b className={`is-${lead.label}`}>{pct(lead.v)}</b> <T>{"chance the Fed will"}</T>{" "}<b>{<T>{lead.label}</T>}</b>
            {next.mostLikely && <> <T>{"· most likely range"}</T>{" "}<b>{rangeLabel(next.mostLikely)}</b></>}
            {next.impliedMoveBps != null && <> <T>{"· implied move"}</T>{" "}<b>{next.impliedMoveBps > 0 ? "+" : ""}{next.impliedMoveBps.toFixed(1)}<T>{"bp"}</T></b></>}
          </div>
        </Card>
        <TrendCard history={data.history} target={data.target} />
      </div>

      <div className="pl-grid pl-grid-main">
        <Card title={__t("Target rate probabilities")} info={__t("Probability of each federal funds target range at the selected meeting, implied by 30-Day Fed Funds futures.")}>
          <div className="pl-chips pl-fw-meetings">
            {odds.map((o, i) => (
              <button key={o.meetingDt} type="button" className={`pl-chip-toggle ${i === sel ? "is-on" : ""}`} onClick={() => setSel(i)}>
                {fmtDate(o.meetingDt, { month: "short", day: "numeric", year: "2-digit" })}
              </button>
            ))}
          </div>
          <ul className="pl-fw-buckets">
            {chosen.buckets.filter((b) => b.probability > 0.0005).reverse().map((b) => (
              <li key={b.lowerRt} className={b.moveBps === 0 ? "is-current" : b.moveBps < 0 ? "is-cut" : "is-hike"}>
                <span className="pl-fw-range">{rangeLabel(b)}</span>
                <span className="pl-fw-move">{data.target ? moveLabel(b.moveBps) : ""}</span>
                <div className="pl-fw-track"><span style={{ width: `${Math.max(1, b.probability * 100)}%` }} /></div>
                <b>{pct(b.probability)}</b>
              </li>
            ))}
          </ul>
        </Card>
        <Card title={__t("Meeting path")} info={__t("Most likely outcome and implied rate at each upcoming FOMC meeting.")}>
          <ul className="pl-fw-path">
            {odds.map((o) => (
              <li key={o.meetingDt}>
                <div className="pl-fw-path-top">
                  <b>{fmtDate(o.meetingDt, { month: "short", day: "numeric", year: "numeric" })}</b>
                  <span>{o.mostLikely ? rangeLabel(o.mostLikely) : "–"}</span>
                  <em>{o.impliedRate != null ? `${o.impliedRate.toFixed(2)}%` : "–"}</em>
                </div>
                <Split o={o} />
              </li>
            ))}
          </ul>
          <div className="pl-fw-legend"><i className="is-cut" /> <T>{"Cut"}</T>{" "}<i className="is-hold" /> <T>{"Hold"}</T>{" "}<i className="is-hike" /> <T>{"Hike"}</T></div>
        </Card>
      </div>

      <p className="pl-fw-source">
        {data.source === "futures" ? (
          <>
            <T>{"Source: computed by PipLedger from CBOT 30-Day Fed Funds futures (Yahoo Finance, delayed ~10 min) with CME's FedWatch method; target range from the"}</T>{" "}
            <a href="https://www.newyorkfed.org/markets/reference-rates/effr" target="_blank" rel="noopener noreferrer"><T>{"New York Fed"}</T></a><T>{". Updated"}</T>{" "}{new Date(data.fetchedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}<T>{". Can differ slightly from CME's own numbers. Not a forecast or investment advice. Compare:"}</T>{" "}
            <a href="https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html" target="_blank" rel="noopener noreferrer"><T>{"CME FedWatch"}</T></a>
            {" · "}
            <a href="https://rateprobability.com/fed" target="_blank" rel="noopener noreferrer"><T>{"RateProbability"}</T></a>
          </>
        ) : (
          <>
            <T>{"Source: CME FedWatch (CME Group), end-of-day data as of"}</T>{" "}{fmtDate(next.reportingDt)}<T>{". Probabilities are implied by 30-Day Fed Funds futures and are not a forecast or investment advice."}</T>{" "}
            <a href="https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html" target="_blank" rel="noopener noreferrer"><T>{"Open the CME FedWatch Tool"}</T></a>
          </>
        )}
      </p>
    </>
  );
}

function TrendCard({ history, target }: { history: Forecast[]; target: Target | null }) {
  const __t = useT();
  const [ref, size] = useSize<HTMLDivElement>();
  const series = useMemo(() => history.map((f) => meetingOdds(f, target)), [history, target]);
  const [hover, setHover] = useState<number | null>(null);
  if (series.length < 2 || !target) {
    return (
      <Card title={__t("How odds have moved")}>
        <Empty><T>{"History appears after a few days of data for the next meeting."}</T></Empty>
      </Card>
    );
  }
  const height = 230;
  const padL = 40;
  const padR = 12;
  const padT = 10;
  const padB = 24;
  const w = Math.max(0, size.width - padL - padR);
  const h = height - padT - padB;
  const n = series.length;
  const x = (i: number) => padL + (w * i) / (n - 1);
  const y = (v: number) => padT + h - v * h;
  const lines = [
    { k: "cut", color: "#4ade80", vals: series.map((s) => s.cut) },
    { k: "hold", color: "#93c5fd", vals: series.map((s) => s.hold) },
    { k: "hike", color: "#fb7185", vals: series.map((s) => s.hike) },
  ];
  const ticks = niceTicks(0, 1, 4).filter((t) => t <= 1);
  const h0 = hover ?? n - 1;
  return (
    <Card title={__t("How odds have moved")} info={__t("Cut, hold and hike probabilities for the next meeting on each of the last trading days.")}>
      <div className="pl-fw-trend-read">
        {fmtDate(series[h0].reportingDt, { month: "short", day: "numeric" })}:{" "}
        {lines.map((l) => (
          <span key={l.k} style={{ color: l.color }}>{l.k} {pct(l.vals[h0])}</span>
        ))}
      </div>
      <div ref={ref} className="pl-chart" style={{ height }}>
        {size.width > 0 && (
          <svg width={size.width} height={height} role="img" aria-label={__t("Probability trend")}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} className="pl-gridline" />
                <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pl-tick">{Math.round(t * 100)}%</text>
              </g>
            ))}
            {[0, Math.floor((n - 1) / 2), n - 1].map((i) => (
              <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="pl-tick">{fmtDate(series[i].reportingDt, { month: "short", day: "numeric" })}</text>
            ))}
            {lines.map((l) => {
              const d = l.vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
              return (
                <g key={l.k}>
                  <path d={d} fill="none" stroke={l.color} strokeWidth="5" opacity="0.15" />
                  <path d={d} fill="none" stroke={l.color} strokeWidth="2" strokeLinejoin="round" />
                  <circle cx={x(h0)} cy={y(l.vals[h0])} r="3.5" fill={l.color} />
                </g>
              );
            })}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} className="pl-crosshair" />}
            <rect x={padL} y={padT} width={w} height={h} fill="transparent"
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / (w || 1)) * (n - 1)))));
              }}
              onPointerLeave={() => setHover(null)} />
          </svg>
        )}
      </div>
    </Card>
  );
}
