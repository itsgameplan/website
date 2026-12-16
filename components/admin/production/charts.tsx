"use client";

import { memo, useCallback, useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import Link from "next/link";

/** Colour slots 1 to 6: the colours, dashes and textures per theme are in app/admin/production.css. */
export type Slot = 1 | 2 | 3 | 4 | 5 | 6;
/** `null` = nothing known for that day: drawn as a gap, never as 0. */
export type ChartSeries = { key: string; label: string; slot: Slot; values: (number | null)[] };
type Kind = "columns" | "lines";
type Reference = { value: number; label: string };

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");
const round = (n: number) => Math.round(n * 100) / 100;
const text = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
  return (day: string) => f.format(new Date(`${day}T00:00:00Z`));
};
const shortDay = text({ day: "numeric", month: "short" });
const fullDay = text({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
const monthName = text({ month: "short" });

// rough width of 11px text, enough to thin labels and to keep them inside the drawing
const CHAR = 6.3;

/* ── scale ── */

/** Clean ticks from 0. A step must give a different text on every tick, so a rounding `axis` never prints "0, 0, 1, 1". */
function ticksFor(max: number, whole: boolean, label: (n: number) => string, most: number): number[] {
  if (!(max > 0)) return [0];
  for (let e = Math.floor(Math.log10(max)) - 1; ; e++) {
    for (const m of [1, 2, 2.5, 5]) {
      const step = Number((m * 10 ** e).toPrecision(3));
      const count = Math.ceil(max / step - 1e-9);
      if (count > most || (whole && !Number.isInteger(step))) continue;
      const ticks = Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12)));
      if (step >= max || new Set(ticks.map(label)).size === ticks.length) return ticks;
    }
  }
}

/** Days that get a label below the axis. Counted back from the last day, so the newest one is always named. */
function dayLabels(days: string[], band: number): { i: number; text: string }[] {
  if (days.length <= 92) {
    const every = [1, 2, 3, 7, 14, 28].find((s) => s * band >= 52) ?? Math.ceil(52 / band);
    return days.map((day, i) => ({ i, text: shortDay(day) })).filter(({ i }) => (days.length - 1 - i) % every === 0);
  }
  const starts = days.flatMap((day, i) => (day.endsWith("-01") ? [{ i, month: Number(day.slice(5, 7)) - 1, day }] : []));
  const every = [1, 2, 3, 6].find((s) => s * 30 * band >= 40) ?? 12;
  return starts.filter((s) => s.month % every === 0).map((s) => ({ i: s.i, text: s.month ? monthName(s.day) : s.day.slice(0, 4) }));
}

/* ── marks ── */

// one 8 by 8 tile per slot; shown only where colour alone can't tell the slots apart (see --pi-texture)
const RISE = "M-2 2L2-2M0 8L8 0M6 10L10 6", FALL = "M-2 6L2 10M0 0L8 8M6-2L10 2";
const TILES: Record<Slot, string> = { 1: "", 2: RISE, 3: FALL, 4: "M2 2h.01M6 6h.01", 5: RISE + FALL, 6: "M-2 2L2-2M-2 6L6-2M0 8L8 0M2 10L10 2M6 10L10 6" };

/** A column (or a part of one) standing on `bottom`, with rounded upper corners when it is the top part. */
function columnPath(x: number, w: number, top: number, bottom: number, rounded: boolean) {
  const r = rounded ? Math.min(4, w / 3, bottom - top) : 0;
  const n = round;
  return `M${n(x)} ${n(bottom)}V${n(top + r)}q0 ${n(-r)} ${n(r)} ${n(-r)}H${n(x + w - r)}q${n(r)} 0 ${n(r)} ${n(r)}V${n(bottom)}z`;
}

type MarksProps = { kind: Kind; series: ChartSeries[]; count: number; left: number; band: number; base: number; scale: number; openAt: number; id: string };

/** The data itself; memoised so moving the pointer doesn't rebuild a year of columns. */
const Marks = memo(function Marks(props: MarksProps) {
  return props.kind === "columns" ? <Columns {...props} /> : <Lines {...props} />;
});

function Columns({ series, count, left, band, base, scale, openAt, id }: MarksProps) {
  // a gap between columns while there is room for one; a full year on a phone closes up
  const w = band >= 2 ? Math.min(24, Math.max(band - 2, band * 0.6)) : band;
  const closed = series.map(() => ""), open = series.map(() => "");
  let zeros = "";
  for (let i = 0; i < count; i++) {
    const x = left + band * i + (band - w) / 2;
    const values = series.map((s) => Math.max(0, s.values[i] ?? 0));
    const last = values.findLastIndex((v) => v > 0);
    if (last < 0 && series.some((s) => s.values[i] != null)) zeros += `M${round(x)} ${base - 1}h${round(w)}`;
    let y = base;
    values.forEach((v, k) => {
      if (!v) return;
      const top = y - v * scale;
      // the gap between stacked parts is taken from the lower part, so the total height stays exact
      const gap = k < last && y - top > 4 ? 2 : 0;
      (i === openAt ? open : closed)[k] += columnPath(x, w, top + gap, y, k === last);
      y = top;
    });
  }
  return (
    <>
      <defs>
        {series.filter((s) => TILES[s.slot]).map((s) => (
          <pattern key={s.key} id={`${id}-${s.slot}`} width="8" height="8" patternUnits="userSpaceOnUse"><path className="pi-tile" d={TILES[s.slot]} /></pattern>
        ))}
      </defs>
      {zeros && <path className="pi-zero" d={zeros} />}
      {[closed, open].map((paths, o) => series.map((s, k) => paths[k] && (
        <g key={`${o}${s.key}`} className={cx(`pi-s${s.slot}`, o === 1 && "pi-open")}>
          <path className="pi-fill" d={paths[k]} />
          {TILES[s.slot] && w >= 4 && <path className="pi-texture" d={paths[k]} fill={`url(#${id}-${s.slot})`} />}
        </g>
      )))}
    </>
  );
}

function Lines({ series, count, left, band, base, scale, openAt }: MarksProps) {
  return series.map((s) => {
    const at = (i: number) => (i >= 0 && i < count && s.values[i] != null ? `${round(left + band * (i + 0.5))} ${round(base - Math.max(0, s.values[i]!) * scale)}` : null);
    let closed = "", open = "";
    const alone: number[] = [];
    for (let i = 0; i < count; i++) {
      const here = at(i), before = at(i - 1);
      if (!here) continue;
      if (!before && !at(i + 1)) alone.push(i);
      else if (i === openAt) { if (before) open += `M${before}L${here}`; }
      else closed += before && i - 1 !== openAt ? `L${here}` : `M${here}`;
      if (before && i - 1 === openAt) open += `M${before}L${here}`;
    }
    return (
      <g key={s.key} className={`pi-s${s.slot}`}>
        {closed && <path className="pi-line" d={closed} />}
        {open && <path className="pi-line pi-open" d={open} />}
        {/* a day between two gaps has no line to belong to */}
        {alone.map((i) => <circle key={i} className={cx("pi-dot", i === openAt && "pi-open")} cx={left + band * (i + 0.5)} cy={base - Math.max(0, s.values[i]!) * scale} r={band < 8 ? 2.5 : 4} />)}
      </g>
    );
  });
}

/* ── legend ── */

/** The colour of a series beside its name: a small block for columns, a short line for lines. */
function Swatch({ slot, kind }: { slot: Slot; kind: Kind }) {
  return kind === "columns" ? (
    <svg className={`pi-swatch pi-s${slot}`} width="12" height="12" viewBox="0 0 8 8" aria-hidden="true"><rect className="pi-fill" width="8" height="8" rx="2" /><path className="pi-texture pi-tile" d={TILES[slot]} /></svg>
  ) : (
    <svg className={`pi-swatch pi-s${slot}`} width="24" height="12" aria-hidden="true"><path className="pi-line" d="M1 6H23" /></svg>
  );
}

const ReferenceSwatch = () => <svg className="pi-swatch" width="24" height="12" aria-hidden="true"><path className="pi-ref" d="M0 6H24" /></svg>;

export function Legend({ items, kind = "columns", reference }: { items: { key: string; label: string; slot: Slot }[]; kind?: Kind; reference?: string }) {
  return (
    <ul className="pi-legend" role="list">
      {items.map((s) => <li key={s.key}><Swatch slot={s.slot} kind={kind} />{s.label}</li>)}
      {reference && <li><ReferenceSwatch />{reference}</li>}
    </ul>
  );
}

/* ── chart per day ── */

export type DayChartProps = {
  kind: Kind;
  /** consecutive days, YYYY-MM-DD */
  days: string[];
  series: ChartSeries[];
  /** full number, in the tooltip and the table */
  format: (n: number) => string;
  /** short number beside the axis */
  axis?: (n: number) => string;
  reference?: Reference;
  /** accessible name */
  label: string;
  /** of the drawing, day names included */
  height?: number;
  emptyText?: string;
  /** a day that is still running: lighter, and "so far" in the tooltip */
  unfinished?: string;
};

export function DayChart(props: DayChartProps) {
  const { kind, days, series, format, reference, label, height = 220, emptyText = "Nothing to show for these days." } = props;
  const [table, setTable] = useState(false);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (!days.length || !series.some((s) => s.values.some((v) => v != null))) return <p className="pi-empty">{emptyText}</p>;

  const referenceText = reference && `${reference.label} ${format(reference.value)}`;
  const referenceFits = !referenceText || !width || referenceText.length * CHAR < width * 0.6;
  return (
    <div className="pi-chart" role="group" aria-label={label}>
      <div className="pi-chart-head">
        {(series.length > 1 || (!referenceFits && !table)) && <Legend items={series} kind={kind} reference={referenceFits || table ? undefined : reference?.label} />}
        <button type="button" className="pi-toggle" aria-pressed={table} onClick={() => { setTable(!table); setActive(null); }}>Table</button>
      </div>
      {table ? <DayTable {...props} height={height} /> : (
        <div ref={measure} className="pi-plot" style={{ height }}>
          {width > 0 && <Plot {...props} height={height} width={width} active={active} setActive={setActive} referenceText={referenceFits ? referenceText : reference && format(reference.value)} />}
        </div>
      )}
    </div>
  );
}

/** What is known of a day. The total is of the known parts only, and says so when a part is missing. */
function readDay({ kind, days, series, format, unfinished }: DayChartProps, i: number) {
  const values = series.map((s) => s.values[i] ?? null);
  const known = values.filter((v) => v !== null);
  return {
    title: fullDay(days[i]) + (days[i] === unfinished ? ", so far" : ""),
    rows: series.map((s, k) => ({ ...s, text: values[k] === null ? "No data" : format(values[k]) })),
    total: kind === "columns" && series.length > 1 && known.length
      ? { label: known.length < series.length ? "Known total" : "Total", text: format(known.reduce((a, b) => a + b, 0)) }
      : null,
  };
}

type PlotProps = DayChartProps & { height: number; width: number; active: number | null; setActive: (change: (now: number | null) => number | null) => void; referenceText?: string };

function Plot(props: PlotProps) {
  const { kind, days, series, format, axis = format, reference, label, height, width, setActive, referenceText, unfinished } = props;
  const id = useId().replace(/[^\w-]/g, "");
  const count = days.length;
  const active = props.active !== null && props.active < count ? props.active : null;

  const peaks = days.map((_, i) => {
    const values = series.map((s) => Math.max(0, s.values[i] ?? 0));
    return kind === "columns" ? values.reduce((a, b) => a + b, 0) : Math.max(...values);
  });
  const max = Math.max(reference?.value ?? 0, ...peaks);
  const whole = series.every((s) => s.values.every((v) => v === null || Number.isInteger(v)));
  const ticks = ticksFor(max, whole, axis, height < 150 ? 3 : 5);
  const top = reference ? 20 : 8, base = height - 24;
  const left = Math.ceil(Math.max(...ticks.map((t) => axis(t).length)) * CHAR) + 10;
  const band = Math.max(0, width - left) / count;
  const scale = (base - top) / (ticks.at(-1) || 1);
  const x = (i: number) => left + band * (i + 0.5);
  const y = (v: number) => base - Math.max(0, v) * scale;

  const day = active === null ? null : readDay(props, active);
  const spoken = day
    ? `${day.title}: ${[...day.rows, ...(day.total ? [day.total] : [])].map((r) => `${r.label} ${r.text}`).join(", ")}`
    : "Use the left and right arrow keys to read each day";

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - left) / band);
    setActive(() => Math.min(count - 1, Math.max(0, i)));
  };
  const key = (e: KeyboardEvent) => {
    const move: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, PageDown: -7, PageUp: 7, Home: -count, End: count };
    if (e.key === "Escape" && active !== null) {
      e.stopPropagation(); // closes the tooltip, not a dialog around the chart
      setActive(() => null);
    } else if (e.key in move && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      setActive((now) => (now === null ? (e.key === "Home" ? 0 : count - 1) : Math.min(count - 1, Math.max(0, now + move[e.key]))));
    }
  };

  return (
    // a slider over the days: screen readers read the value text once per move, without a live region
    <div className="pi-hit" role="slider" tabIndex={0} aria-label={`${label}, day`} aria-orientation="horizontal" aria-valuemin={1} aria-valuemax={count} aria-valuenow={(active ?? count - 1) + 1} aria-valuetext={spoken}
      onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(() => null); }}
      onFocus={() => setActive((now) => now ?? count - 1)} onBlur={() => setActive(() => null)} onKeyDown={key}>
      <svg width={width} height={height} aria-hidden="true">
        {ticks.map((t) => (
          <g key={t}>
            <path className={t ? "pi-grid" : "pi-base"} d={`M${left} ${Math.round(y(t)) + 0.5}H${width}`} />
            <text className="pi-tick" x={left - 8} y={y(t)} dy=".35em" textAnchor="end">{axis(t)}</text>
          </g>
        ))}
        {dayLabels(days, band).map((l) => {
          const half = (l.text.length * CHAR) / 2;
          return <text key={l.i} className="pi-tick" x={Math.max(half, Math.min(width - half, x(l.i)))} y={height - 6} textAnchor="middle">{l.text}</text>;
        })}
        {active !== null && kind === "columns" && <rect className="pi-band" x={left + band * active} y={top} width={Math.max(band, 2)} height={base - top} />}
        {active !== null && kind === "lines" && <path className="pi-cross" d={`M${x(active)} ${top}V${base}`} />}
        {reference && kind === "lines" && <path className="pi-ref" d={`M${left} ${y(reference.value)}H${width}`} />}
        <Marks kind={kind} series={series} count={count} left={left} band={band} base={base} scale={scale} openAt={unfinished ? days.indexOf(unfinished) : -1} id={id} />
        {reference && kind === "columns" && <path className="pi-ref" d={`M${left} ${y(reference.value)}H${width}`} />}
        {reference && <text className="pi-ref-text" x={width} y={y(reference.value) - 6} textAnchor="end">{referenceText}</text>}
        {active !== null && kind === "lines" && series.map((s) => s.values[active] != null && (
          <circle key={s.key} className={`pi-dot pi-s${s.slot}`} cx={x(active)} cy={y(s.values[active])} r={4.5} />
        ))}
      </svg>
      {day && active !== null && (
        // beside the day, on the side with more room; on a phone neither side is wide enough, so it sits above the drawing
        <div className={cx("pi-tip", width < 480 && "is-above")} style={width < 480 ? undefined : { maxWidth: Math.max(x(active), width - x(active)) - 12, ...(x(active) > width / 2 ? { right: width - x(active) + 12 } : { left: x(active) + 12 }) }}>
          <p>{day.title}</p>
          <dl>
            {day.rows.map((r) => <div key={r.key}><dt>{series.length > 1 && <Swatch slot={r.slot} kind={kind} />}{r.label}</dt><dd>{r.text}</dd></div>)}
            {day.total && <div className="pi-tip-total"><dt>{day.total.label}</dt><dd>{day.total.text}</dd></div>}
            {reference && <div className="pi-tip-total"><dt>{reference.label}</dt><dd>{format(reference.value)}</dd></div>}
          </dl>
        </div>
      )}
    </div>
  );
}

function DayTable(props: DayChartProps & { height: number }) {
  const { kind, days, series, format, reference, label, height } = props;
  const totals = kind === "columns" && series.length > 1;
  return (
    <div className="pi-table" role="region" aria-label={`${label}, table`} tabIndex={0} style={{ maxHeight: Math.max(height, 220) }}>
      <table>
        <thead><tr><th scope="col">Day</th>{series.map((s) => <th key={s.key} scope="col">{s.label}</th>)}{totals && <th scope="col">Total</th>}</tr></thead>
        <tbody>
          {days.map((d, i) => {
            const day = readDay(props, i);
            return (
              <tr key={d}>
                <th scope="row">{day.title}</th>
                {day.rows.map((r) => <td key={r.key}>{r.text}</td>)}
                {totals && <td>{day.total ? `${day.total.text}${day.total.label === "Total" ? "" : " known"}` : "No data"}</td>}
              </tr>
            );
          })}
        </tbody>
        {reference && <tfoot><tr><th scope="row">{reference.label}</th><td colSpan={series.length + (totals ? 1 : 0)}>{format(reference.value)}</td></tr></tfoot>}
      </table>
    </div>
  );
}

/* ── ranking ── */

export type BarItem = { key: string; label: string; value: number; text: string; detail?: string; href?: string; tag?: ReactNode; slot?: Slot };

export function BarList({ items, label, emptyText = "Nothing to show.", max }: { items: BarItem[]; label: string; emptyText?: string; max?: number }) {
  const [all, setAll] = useState(false);
  if (!items.length) return <p className="pi-empty">{emptyText}</p>;
  const longest = Math.max(...items.map((item) => item.value));
  const more = max !== undefined && items.length > max;
  return (
    <div className="pi-bars">
      <ol role="list" aria-label={label}>
        {(more && !all ? items.slice(0, max) : items).map((item) => (
          <li key={item.key}>
            <div className="pi-bar-text">
              <span className="pi-bar-name">{item.href ? <Link href={item.href}>{item.label}</Link> : item.label}{item.tag}</span>
              <span className="pi-bar-value">{item.text}</span>
            </div>
            <div className="pi-bar-track" aria-hidden="true">
              {item.value > 0 && <span className={`pi-s${item.slot ?? 1}`} style={{ width: `${(item.value / longest) * 100}%` }} />}
            </div>
            {item.detail && <small>{item.detail}</small>}
          </li>
        ))}
      </ol>
      {more && <button type="button" className="pi-toggle" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}
    </div>
  );
}

/* ── meter ── */

/** Above 100 the track stretches to the value and 100 itself gets a tick, so the excess is visible. Print the percentage beside it: the meter has no text of its own. */
export function Meter({ percent, label, tone = "ok", marks = [] }: { percent: number | null; label: string; tone?: "ok" | "warn" | "high" | "over"; marks?: number[] }) {
  if (percent === null) return <div className="pi-meter is-unknown" role="img" aria-label={`${label}: not known`} />;
  const value = Math.max(0, percent), end = Math.max(100, value);
  const ticks = [...new Set(value > 100 ? [...marks, 100] : marks)].filter((m) => m > 0 && m < end);
  return (
    <div className={`pi-meter pi-tone-${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={end} aria-valuenow={value} aria-valuetext={`${Math.round(value)}%`}>
      <span style={{ width: `${(value / end) * 100}%` }} />
      {ticks.map((m) => <i key={m} className={cx(m === 100 && "is-full")} style={{ left: `${(m / end) * 100}%` }} />)}
    </div>
  );
}
