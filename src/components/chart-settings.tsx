"use client";

// TradingView's chart settings dialog for the PipLedger chart: Symbol, Status line, Scales and
// lines, Canvas and Events tabs, a Template menu, and changes that apply instantly.

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "./prefs";
import { DEFAULT_LOOK, TZ_CHOICES, type LineStyleName, type Look, type LookTemplate } from "@/lib/chart-look";
import type { ChartStyle } from "@/lib/indicators";
import { STYLES } from "./replay-chart";

type Tab = "symbol" | "status" | "scales" | "canvas" | "events";
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "symbol", label: "Symbol", icon: <path d="M6 4v12M4 7h4v6H4zM14 4v12M12 6h4v5h-4z" /> },
  { id: "status", label: "Status line", icon: <path d="M3 6h14M3 10h9M3 14h11" /> },
  { id: "scales", label: "Scales and lines", icon: <path d="M3 16l5-6 3 3 6-8M3 3v14h14" /> },
  { id: "canvas", label: "Canvas", icon: <path d="M3 3h14v14H3zM3 10h14M10 3v14" /> },
  { id: "events", label: "Events", icon: <path d="M4 5h12v11H4zM4 8h12M7 3v3M13 3v3" /> },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="pl-tvc-sec"><h4>{title}</h4>{children}</section>;
}
function Row({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return <div className="pl-tvc-srow"><span>{label}</span><div>{children}</div></div>;
}
function Color({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <label className="pl-tvc-colorpick" title={label}><input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} /></label>;
}
function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="pl-tvc-switch">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <i />
    </label>
  );
}
function Num({ value, min, max, onChange, label, unit }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string; unit?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <span className="pl-tvc-num">
      <input type="number" inputMode="numeric" min={min} max={max} aria-label={label} value={text ?? String(value)}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(Math.round(v));
        }}
        onBlur={() => setText(null)} />
      {unit && <small>{unit}</small>}
    </span>
  );
}
function StyleSelect({ value, onChange, label }: { value: LineStyleName; onChange: (v: LineStyleName) => void; label: string }) {
  const tr = useT();
  return (
    <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value as LineStyleName)}>
      <option value="solid">{tr("Solid")}</option>
      <option value="dashed">{tr("Dashed")}</option>
      <option value="dotted">{tr("Dotted")}</option>
    </select>
  );
}

/** Dialogs go to the page root (.pl-dash, for its colours and font), so no transformed or blurred parent inside the chart can trap them. */
function Portal({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { const id = setTimeout(() => setHost(document.querySelector<HTMLElement>(".pl-dash") ?? document.body), 0); return () => clearTimeout(id); }, []);
  return host ? createPortal(children, host) : null;
}

export function ChartSettings({ look, setLook, style, setStyle, dark, hasEvents, templates, onSaveTemplate, onDeleteTemplate, onClose, onMenu }: {
  look: Look;
  setLook: (patch: Partial<Look> | null) => void;
  style: ChartStyle;
  setStyle: (s: ChartStyle) => void;
  dark: boolean;
  hasEvents: boolean;
  templates: LookTemplate[];
  onSaveTemplate: (name: string) => void;
  onDeleteTemplate: (name: string) => void;
  onClose: () => void;
  onMenu?: () => void;
}) {
  const tr = useT();
  const [tab, setTab] = useState<Tab>("symbol");
  const [tplOpen, setTplOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  // Colours that follow the theme until the trader picks one.
  const auto = {
    text: dark ? "#b2b5be" : "#131722",
    grid: dark ? "#1f222a" : "#ededef",
    sep: dark ? "#2a2e39" : "#e0e3eb",
    cross: dark ? "#9598a1" : "#787b86",
    bg: dark ? "#131722" : "#ffffff",
  };
  const reset = (k: keyof Look) => (look[k] != null ? <button type="button" className="pl-tvc-auto-btn" onClick={() => setLook({ [k]: null } as unknown as Partial<Look>)} title={tr("Back to automatic")} aria-label={tr("Back to automatic")}>↺</button> : null);

  let body: ReactNode = null;
  if (tab === "symbol") {
    body = (
      <>
        <Row label={tr("Chart style")}>
          <select value={style} aria-label={tr("Chart style")} onChange={(e) => setStyle(e.target.value as ChartStyle)}>
            {STYLES.map((s) => <option key={s.id} value={s.id}>{tr(s.label)}</option>)}
          </select>
        </Row>
        <div className="pl-tvc-secs">
          <Section title={tr("Candles")}>
            {([["Body", "bodyOn", "upBody", "downBody"], ["Borders", "borderOn", "upBorder", "downBorder"], ["Wick", "wickOn", "upWick", "downWick"]] as const).map(([label, on, up, down]) => (
              <div key={label} className={`pl-tvc-srow ${look[on] ? "" : "is-off"}`}>
                <label className="pl-tvc-check"><input type="checkbox" checked={look[on]} onChange={(e) => setLook({ [on]: e.target.checked } as unknown as Partial<Look>)} /><span>{tr(label)}</span></label>
                <div>
                  <Color value={look[up]} onChange={(v) => setLook({ [up]: v } as unknown as Partial<Look>)} label={`${tr(label)} ${tr("Up")}`} />
                  <Color value={look[down]} onChange={(v) => setLook({ [down]: v } as unknown as Partial<Look>)} label={`${tr(label)} ${tr("Down")}`} />
                </div>
              </div>
            ))}
            <div className="pl-tvc-presets">
              {([["#089981", "#f23645"], ["#26a69a", "#ef5350"], ["#22c55e", "#ef4444"], ["#ffffff", "#000000"], ["#2962ff", "#ff9800"]] as const).map(([u, d]) => (
                <button key={u + d} type="button" className="pl-tvc-preset" title={tr("Use these colours")} aria-label={`${u} / ${d}`}
                  onClick={() => setLook({ upBody: u, upBorder: u === "#ffffff" ? "#787b86" : u, upWick: u === "#ffffff" ? "#787b86" : u, downBody: d, downBorder: d, downWick: d })}>
                  <i style={{ background: u }} /><i style={{ background: d }} />
                </button>
              ))}
            </div>
            <Row label={tr("Bar spacing")}><Num value={look.spacing} min={2} max={40} label={tr("Bar spacing")} unit="px" onChange={(v) => setLook({ spacing: v })} /></Row>
          </Section>
          <Section title={tr("Time zone")}>
            <Row label={tr("Time zone")}>
              <select value={look.tz ?? ""} aria-label={tr("Time zone")} onChange={(e) => setLook({ tz: e.target.value || null })}>
                {TZ_CHOICES.map((z) => <option key={z.id ?? ""} value={z.id ?? ""}>{tr(z.label)}</option>)}
              </select>
            </Row>
            <Row label={tr("Clock")}>
              <select value={look.clock} aria-label={tr("Clock")} onChange={(e) => setLook({ clock: e.target.value as "12" | "24" })}>
                <option value="24">{tr("24-hour")}</option>
                <option value="12">{tr("12-hour")}</option>
              </select>
            </Row>
          </Section>
          <Section title={tr("Watermark")}>
            <Row label={tr("Symbol watermark")}><Switch on={look.watermark} onChange={(v) => setLook({ watermark: v })} label={tr("Symbol watermark")} /></Row>
          </Section>
        </div>
      </>
    );
  } else if (tab === "status") {
    body = (
      <div className="pl-tvc-secs">
        <Section title={tr("Status line")}>
          <Row label={tr("Symbol and timeframe")}><Switch on={look.slSymbol} onChange={(v) => setLook({ slSymbol: v })} label={tr("Symbol and timeframe")} /></Row>
          <Row label={tr("Open, high, low, close")}><Switch on={look.slOhlc} onChange={(v) => setLook({ slOhlc: v })} label={tr("Open, high, low, close")} /></Row>
          <Row label={tr("Price and change")}><Switch on={look.slChange} onChange={(v) => setLook({ slChange: v })} label={tr("Price and change")} /></Row>
          <Row label={tr("Indicator values")}><Switch on={look.slStudies} onChange={(v) => setLook({ slStudies: v })} label={tr("Indicator values")} /></Row>
          <Row label={tr("Background")}><Switch on={look.slBg} onChange={(v) => setLook({ slBg: v })} label={tr("Status line background")} /></Row>
        </Section>
      </div>
    );
  } else if (tab === "scales") {
    body = (
      <div className="pl-tvc-secs">
        <Section title={tr("Last price")}>
          <Row label={tr("Price label")}><Switch on={look.lastLabel} onChange={(v) => setLook({ lastLabel: v })} label={tr("Last price label")} /></Row>
          <Row label={tr("Price line")}><Switch on={look.lastLine} onChange={(v) => setLook({ lastLine: v })} label={tr("Last price line")} /></Row>
          <Row label={tr("Line style")}><StyleSelect value={look.lastStyle} onChange={(v) => setLook({ lastStyle: v })} label={tr("Last price line style")} /></Row>
        </Section>
        <Section title={tr("Price scale")}>
          <Row label={tr("Scale")}>
            <select value={look.scale} aria-label={tr("Price scale mode")} onChange={(e) => setLook({ scale: e.target.value as Look["scale"] })}>
              <option value="normal">{tr("Regular")}</option>
              <option value="log">{tr("Logarithmic")}</option>
              <option value="percent">{tr("Percent")}</option>
            </select>
          </Row>
        </Section>
        <Section title={tr("Crosshair")}>
          <Row label={tr("Mode")}>
            <select value={look.crossMode} aria-label={tr("Crosshair mode")} onChange={(e) => setLook({ crossMode: e.target.value as Look["crossMode"] })}>
              <option value="normal">{tr("Free")}</option>
              <option value="magnet">{tr("Magnet (snap to candles)")}</option>
            </select>
          </Row>
          <Row label={tr("Colour")}>{reset("crossColor")}<Color value={look.crossColor ?? auto.cross} onChange={(v) => setLook({ crossColor: v })} label={tr("Crosshair colour")} /></Row>
          <Row label={tr("Line style")}><StyleSelect value={look.crossStyle} onChange={(v) => setLook({ crossStyle: v })} label={tr("Crosshair line style")} /></Row>
        </Section>
      </div>
    );
  } else if (tab === "canvas") {
    body = (
      <div className="pl-tvc-secs">
        <Section title={tr("Background and text")}>
          <Row label={tr("Background")}>
            <select value={look.bgMode} aria-label={tr("Background type")} onChange={(e) => {
              const m = e.target.value as Look["bgMode"];
              setLook(m === "theme" ? { bgMode: m } : { bgMode: m, bg: look.bg ?? auto.bg, bg2: look.bg2 ?? look.bg ?? auto.bg });
            }}>
              <option value="theme">{tr("Follow the theme")}</option>
              <option value="solid">{tr("Solid")}</option>
              <option value="gradient">{tr("Gradient")}</option>
            </select>
            {look.bgMode !== "theme" && <Color value={look.bg ?? auto.bg} onChange={(v) => setLook({ bg: v })} label={tr("Background colour")} />}
            {look.bgMode === "gradient" && <Color value={look.bg2 ?? auto.bg} onChange={(v) => setLook({ bg2: v })} label={tr("Gradient bottom colour")} />}
          </Row>
          <Row label={tr("Text colour")}>{reset("text")}<Color value={look.text ?? auto.text} onChange={(v) => setLook({ text: v })} label={tr("Text colour")} /></Row>
          <Row label={tr("Text size")}><Num value={look.textSize} min={8} max={14} label={tr("Text size")} unit="8–14 px" onChange={(v) => setLook({ textSize: v })} /></Row>
          <Row label={tr("Panel separator colour")}>{reset("sep")}<Color value={look.sep ?? auto.sep} onChange={(v) => setLook({ sep: v })} label={tr("Panel separator colour")} /></Row>
        </Section>
        <Section title={tr("Grid")}>
          {([["Vertical", "vgrid", "vgridColor"], ["Horizontal", "hgrid", "hgridColor"]] as const).map(([label, on, col]) => (
            <div key={label} className={`pl-tvc-srow ${look[on] ? "" : "is-off"}`}>
              <label className="pl-tvc-check"><input type="checkbox" checked={look[on]} onChange={(e) => setLook({ [on]: e.target.checked } as unknown as Partial<Look>)} /><span>{tr(label)}</span></label>
              <div>{reset(col)}<Color value={look[col] ?? auto.grid} onChange={(v) => setLook({ [col]: v } as unknown as Partial<Look>)} label={`${tr(label)} ${tr("grid colour")}`} /></div>
            </div>
          ))}
        </Section>
        <Section title={tr("Margins")}>
          <Row label={tr("Top")}><Num value={look.mTop} min={0} max={40} label={tr("Top margin")} unit="%" onChange={(v) => setLook({ mTop: v })} /></Row>
          <Row label={tr("Bottom")}><Num value={look.mBottom} min={0} max={40} label={tr("Bottom margin")} unit="%" onChange={(v) => setLook({ mBottom: v })} /></Row>
          <Row label={tr("Right")}><Num value={look.right} min={0} max={100} label={tr("Right margin")} unit={tr("bars")} onChange={(v) => setLook({ right: v })} /></Row>
        </Section>
        <Section title={tr("Theme")}>
          <Row label={tr("Colour theme")}>
            <select value={look.theme} aria-label={tr("Colour theme")} onChange={(e) => setLook({ theme: e.target.value as Look["theme"] })}>
              <option value="auto">{tr("Same as the app")}</option>
              <option value="dark">{tr("Dark")}</option>
              <option value="light">{tr("Light")}</option>
            </select>
          </Row>
        </Section>
      </div>
    );
  } else {
    body = (
      <div className="pl-tvc-secs">
        <Section title={tr("Economic events")}>
          {!hasEvents && <p className="pl-tvc-note">{tr("Events show on the live chart.")}</p>}
          <Row label={tr("Show on the chart")}><Switch on={look.events} onChange={(v) => setLook({ events: v })} label={tr("Economic events on the chart")} /></Row>
          <Row label={<><i className="pl-impact is-high" /> {tr("High impact")}</>}><Switch on={look.evHigh} onChange={(v) => setLook({ evHigh: v })} label={tr("High impact")} /></Row>
          <Row label={<><i className="pl-impact is-medium" /> {tr("Medium impact")}</>}><Switch on={look.evMed} onChange={(v) => setLook({ evMed: v })} label={tr("Medium impact")} /></Row>
          <Row label={<><i className="pl-impact is-low" /> {tr("Low impact")}</>}><Switch on={look.evLow} onChange={(v) => setLook({ evLow: v })} label={tr("Low impact")} /></Row>
        </Section>
        <Section title={tr("Trades")}>
          <Row label={tr("Closed trades (arrows and lines)")}><Switch on={look.closed} onChange={(v) => setLook({ closed: v })} label={tr("Show closed trades (arrows and lines)")} /></Row>
        </Section>
      </div>
    );
  }

  return (
    <Portal>
    <div className="pl-tvc-chartset" role="dialog" aria-modal="true" aria-label={tr("Chart settings")}>
      <div className="pl-tvc-chartset-box">
        <header>
          {onMenu && <button type="button" className="pl-tvc-objbtn" onClick={onMenu} aria-label={tr("Chart menu")} title={tr("Chart menu")}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M3 5h14M3 10h14M3 15h14" /></svg>
          </button>}
          <b>{tr(TABS.find((t) => t.id === tab)!.label)}</b>
          <button type="button" className="pl-tvc-objbtn" onClick={onClose} aria-label={tr("Close")}>✕</button>
        </header>
        <nav className="pl-tvc-chartset-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setTab(t.id)}>
              <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{t.icon}</svg>
              {tr(t.label)}
            </button>
          ))}
        </nav>
        <div className="pl-tvc-chartset-body">{body}</div>
        <footer>
          <div className="pl-tvc-tpl">
            <button type="button" className="pl-btn" aria-expanded={tplOpen} onClick={() => setTplOpen((o) => !o)}>{tr("Template")} ▾</button>
            {tplOpen && (
              <div className="pl-tvc-tpl-menu" role="menu">
                {templates.map((t) => (
                  <div key={t.name} className="pl-tvc-tpl-item">
                    <button type="button" role="menuitem" onClick={() => { setLook(t.look); setTplOpen(false); }}>{t.name}</button>
                    <button type="button" aria-label={`${tr("Delete")} ${t.name}`} onClick={() => onDeleteTemplate(t.name)}>✕</button>
                  </div>
                ))}
                <form className="pl-tvc-tpl-save" onSubmit={(e) => { e.preventDefault(); if (tplName.trim()) { onSaveTemplate(tplName); setTplName(""); } }}>
                  <input value={tplName} onChange={(e) => setTplName(e.target.value)} maxLength={30} placeholder={tr("Template name")} aria-label={tr("Template name")} />
                  <button type="submit" className="pl-btn" disabled={!tplName.trim()}>{tr("Save")}</button>
                </form>
                <button type="button" role="menuitem" className="pl-tvc-tpl-reset" onClick={() => { setLook({ ...DEFAULT_LOOK }); setTplOpen(false); }}>{tr("Apply defaults")}</button>
              </div>
            )}
          </div>
          <small>● {tr("Changes apply instantly")}</small>
          <button type="button" className="pl-btn pl-btn-primary" onClick={onClose}>{tr("Done")}</button>
        </footer>
      </div>
    </div>
    </Portal>
  );
}

/** The chart's menu (TradingView's ☰ sheet): undo/redo, screenshot, chart type and shortcuts. */
export function ChartMenu({ canUndo, canRedo, onUndo, onRedo, onShot, style, setStyle, items, onClose }: {
  canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; onShot: () => void;
  style: ChartStyle; setStyle: (s: ChartStyle) => void;
  items: { label: string; icon: ReactNode; onClick: () => void; value?: string }[];
  onClose: () => void;
}) {
  const tr = useT();
  const [types, setTypes] = useState(false);
  const ic = (d: ReactNode) => <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
  return (
    <Portal>
    <div className="pl-tvc-menu-back" onClick={onClose}>
      <div className="pl-tvc-menu" role="menu" aria-label={tr("Chart menu")} onClick={(e) => e.stopPropagation()}>
        <div className="pl-tvc-menu-head">
          <i />
          <button type="button" className="pl-tvc-objbtn" onClick={onClose} aria-label={tr("Close")}>✕</button>
        </div>
        <div className="pl-tvc-menu-top">
          <button type="button" disabled={!canUndo} onClick={onUndo}>{ic(<path d="M7 6L3 10l4 4M3 10h9a5 5 0 0 1 0 10" />)}<span>{tr("Undo")}</span></button>
          <button type="button" disabled={!canRedo} onClick={onRedo}>{ic(<path d="M13 6l4 4-4 4M17 10H8a5 5 0 0 0 0 10" />)}<span>{tr("Redo")}</span></button>
          <button type="button" onClick={onShot}>{ic(<><path d="M3 7h3l2-2h4l2 2h3v9H3z" /><circle cx="10" cy="11" r="3" /></>)}<span>{tr("Screenshot")}</span></button>
        </div>
        <button type="button" role="menuitem" className="pl-tvc-menu-item" aria-expanded={types} onClick={() => setTypes((v) => !v)}>
          {ic(<path d="M3 15l4-5 3 3 7-8" />)}<span>{tr("Chart type")}</span><em>{tr(STYLES.find((s) => s.id === style)?.label ?? "")}</em><b>{types ? "⌄" : "›"}</b>
        </button>
        {types && (
          <div className="pl-tvc-menu-sub">
            {STYLES.map((s) => <button key={s.id} type="button" role="menuitemradio" aria-checked={style === s.id} className={style === s.id ? "is-on" : ""} onClick={() => setStyle(s.id)}>{tr(s.label)}</button>)}
          </div>
        )}
        {items.map((it) => (
          <button key={it.label} type="button" role="menuitem" className="pl-tvc-menu-item" onClick={it.onClick}>
            {it.icon}<span>{tr(it.label)}</span>{it.value && <em>{it.value}</em>}
          </button>
        ))}
      </div>
    </div>
    </Portal>
  );
}
