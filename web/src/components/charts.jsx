/**
 * Small chart kit for the control centre — plain SVG, no library. Every chart reads its colours from CSS
 * variables (light and dark themes), animates in with CSS (and not at all under reduced motion), and carries
 * its numbers for screen readers (a visually hidden table). Values are drawn as given — nothing is smoothed
 * into numbers that do not exist.
 */
import { useId, useMemo, useRef, useState } from 'react';

const fmt = (n) => Number(n ?? 0).toLocaleString('uz-UZ');

/** Monotone cubic path through the points (no overshoot below zero or above the peaks). */
function smoothPath(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  const n = pts.length;
  const dx = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    m.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
  }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${pts[i][0] + h},${pts[i][1] + h * t[i]} ${pts[i + 1][0] - h},${pts[i + 1][1] - h * t[i + 1]} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

function DataTable({ caption, labels, series }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Sana</th>
          {series.map((s) => (
            <th key={s.name} scope="col">
              {s.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {labels.map((l, i) => (
          <tr key={l}>
            <th scope="row">{l}</th>
            {series.map((s) => (
              <td key={s.name}>{fmt(s.values[i])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const shortDay = (d) => {
  const [, m, day] = String(d).split('-');
  return day && m ? `${Number(day)}.${m}` : String(d);
};

/**
 * Area/line chart of one or more series over the same days. Hover or touch shows the day's values;
 * arrow keys move between days when the chart has focus.
 */
export function AreaChart({ labels, series, height = 200, caption, format = fmt, testId }) {
  const gid = useId().replace(/:/g, '');
  const W = 640;
  const H = height;
  const pad = { l: 34, r: 10, t: 12, b: 24 };
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const max = useMemo(() => niceMax(Math.max(1, ...series.flatMap((s) => s.values))), [series]);
  const x = (i) => pad.l + (labels.length <= 1 ? 0 : (i * (W - pad.l - pad.r)) / (labels.length - 1));
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, max / 2, max];
  const pick = (clientX) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (labels.length - 1));
    setHover(Math.max(0, Math.min(labels.length - 1, i)));
  };
  const total = series.map((s) => `${s.name}: ${fmt(s.values.reduce((a, b) => a + b, 0))}`).join(', ');
  return (
    <div className="cc-chart" data-testid={testId}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${caption}. ${labels.length} kun: ${total}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys move the highlighted day (the tooltip) for keyboard users; screen readers get the table below.
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((h) => Math.min(labels.length - 1, (h ?? -1) + 1));
          if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? labels.length) - 1));
          if (e.key === 'Escape') setHover(null);
        }}
        onBlur={() => setHover(null)}
      >
        <defs>
          {series.map((s, k) => (
            <linearGradient key={s.name} id={`${gid}-g${k}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.32" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((t) => (
          <g key={t} className="cc-grid">
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end">
              {format(Math.round(t))}
            </text>
          </g>
        ))}
        {series.map((s, k) => {
          const pts = s.values.map((v, i) => [x(i), y(v)]);
          const line = smoothPath(pts);
          const area = `${line} L${x(labels.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
          return (
            <g key={s.name} className="cc-series" style={{ '--d': `${k * 120}ms` }}>
              {!s.dashed && <path d={area} fill={`url(#${gid}-g${k})`} className="cc-area" />}
              <path d={line} fill="none" stroke={s.color} strokeWidth="2.4" strokeDasharray={s.dashed ? '5 5' : undefined} className="cc-line" pathLength="1" />
            </g>
          );
        })}
        {labels.map((l, i) =>
          i === 0 || i === labels.length - 1 || i === Math.floor(labels.length / 2) ? (
            <text key={l} className="cc-axis" x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}>
              {shortDay(l)}
            </text>
          ) : null,
        )}
        {hover !== null && (
          <g className="cc-hover">
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} />
            {series.map((s) => (
              <circle key={s.name} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r="4.5" fill={s.color} />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="cc-tip" style={{ left: `${(x(hover) / W) * 100}%` }} role="status">
          <strong>{shortDay(labels[hover])}</strong>
          {series.map((s) => (
            <span key={s.name}>
              <i style={{ background: s.color }} aria-hidden /> {s.name}: {format(s.values[hover] ?? 0)}
            </span>
          ))}
        </div>
      )}
      <div className="cc-legend" aria-hidden>
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} /> {s.name}
          </span>
        ))}
      </div>
      <DataTable caption={caption} labels={labels} series={series} />
    </div>
  );
}

/** Vertical bars (one series), with the values on hover/focus. */
export function BarChart({ labels, values, color = 'var(--cc-violet)', height = 150, caption, format = fmt, testId }) {
  const W = 640;
  const H = height;
  const pad = { l: 8, r: 8, t: 10, b: 22 };
  const max = niceMax(Math.max(1, ...values));
  const bw = (W - pad.l - pad.r) / Math.max(1, values.length);
  return (
    <div className="cc-chart" data-testid={testId}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${caption}: jami ${fmt(values.reduce((a, b) => a + b, 0))}`}>
        <line className="cc-baseline" x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} />
        {values.map((v, i) => {
          const h = ((H - pad.t - pad.b) * v) / max;
          return (
            <g key={labels[i]} className="cc-bar" style={{ '--i': i }}>
              <rect x={pad.l + i * bw + bw * 0.18} y={H - pad.b - h} width={bw * 0.64} height={Math.max(h, v ? 2 : 0)} rx="4" fill={color}>
                <title>{`${shortDay(labels[i])}: ${format(v)}`}</title>
              </rect>
            </g>
          );
        })}
        {labels.map((l, i) =>
          i === 0 || i === labels.length - 1 ? (
            <text key={l} className="cc-axis" x={pad.l + i * bw + bw / 2} y={H - 6} textAnchor="middle">
              {shortDay(l)}
            </text>
          ) : null,
        )}
      </svg>
      <DataTable caption={caption} labels={labels} series={[{ name: caption, values }]} />
    </div>
  );
}

/** Ring of parts (schools by status…). Empty parts are left out of the ring, kept in the legend. */
export function Donut({ parts, size = 168, thickness = 18, label, sub, testId }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="cc-donut" data-testid={testId}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--cc-track)" strokeWidth={thickness} />
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => {
              const len = (p.value / total) * c;
              const el = (
                <circle
                  key={p.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={thickness}
                  strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                  strokeDashoffset={-offset}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                  className="cc-donut-part"
                />
              );
              offset += len;
              return el;
            })}
        <text x="50%" y="48%" textAnchor="middle" className="cc-donut-value">
          {fmt(total)}
        </text>
        <text x="50%" y="62%" textAnchor="middle" className="cc-donut-sub">
          {sub}
        </text>
      </svg>
      <ul className="cc-donut-legend">
        {parts.map((p) => (
          <li key={p.label}>
            <i style={{ background: p.color }} aria-hidden />
            <span>{p.label}</span>
            <b>{fmt(p.value)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A gauge ring 0–100 (the AI System Health score). */
export function Ring({ value, size = 132, stroke = 12, tone = 'ok', label, testId }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="cc-ring" data-tone={tone} data-testid={testId} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${v} / 100`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--cc-track)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="cc-ring-value"
          style={{ '--c': c }}
        />
      </svg>
      <span className="cc-ring-text">
        <b>{v}</b>
        <small>{label}</small>
      </span>
    </div>
  );
}

/** A tiny trend line for a tile. */
export function Sparkline({ values, color = 'var(--cc-blue)', height = 34 }) {
  const W = 120;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i * W) / Math.max(1, values.length - 1), height - 3 - ((height - 6) * v) / max]);
  return (
    <svg className="cc-spark" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden>
      <path d={smoothPath(pts)} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
