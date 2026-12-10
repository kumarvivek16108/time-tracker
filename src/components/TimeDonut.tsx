import { useState } from 'react';
import { dur } from '../lib/time';

export interface DonutItem { id: string; name: string; color: string; mins: number }

const R = 70, W = 22, SIZE = 2 * R + W + 4, C = 2 * Math.PI * R, GAP = 2;
const MAX_NAMED = 4; // a donut stays readable up to ~6 segments: 4 named + Other + Unlogged

/** Where the time went: logged time by category plus unlogged time, as a share of all the hours in the period. */
export function TimeDonut({ items, unlogged }: { items: DonutItem[]; unlogged: number }) {
  const [hi, setHi] = useState<string | null>(null);
  const logged = items.reduce((n, i) => n + i.mins, 0);
  const total = logged + unlogged;
  if (!total) return <p className="mute">No time in this period yet.</p>;

  const sorted = [...items].sort((a, b) => b.mins - a.mins);
  const fold = sorted.length > MAX_NAMED + 1;
  const named = fold ? sorted.slice(0, MAX_NAMED) : sorted;
  const rest = fold ? sorted.slice(MAX_NAMED) : [];
  const segOf = (id: string) => (rest.some((r) => r.id === id) ? 'other' : id);
  const segs = [
    ...named.map((i) => ({ ...i, fill: i.color })),
    ...(rest.length ? [{ id: 'other', name: `Other (${rest.length})`, mins: rest.reduce((n, i) => n + i.mins, 0), fill: 'var(--donut-other)' }] : []),
    ...(unlogged > 0 ? [{ id: 'unlogged', name: 'Unlogged', mins: unlogged, fill: 'url(#donut-hatch)' }] : []),
  ];
  const pct = (m: number) => `${Math.round((m / total) * 100)}%`;
  let at = 0;

  const rows = [...sorted.map((i) => ({ ...i, seg: segOf(i.id), sw: i.color })), ...(unlogged > 0 ? [{ id: 'unlogged', name: 'Unlogged', mins: unlogged, seg: 'unlogged', sw: '' }] : [])];

  return (
    <div className={`donut${hi ? ' has-hi' : ''}`}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} role="img"
        aria-label={`${pct(logged)} of the time logged. ${segs.map((s) => `${s.name} ${pct(s.mins)}`).join(', ')}.`}>
        <defs>
          <pattern id="donut-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" className="hatch-bg" />
            <line x1="0" y1="0" x2="0" y2="6" className="hatch-ln" strokeWidth="2" />
          </pattern>
        </defs>
        <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
          {segs.map((s) => {
            const len = (s.mins / total) * C, off = at;
            at += len;
            return (
              <circle key={s.id} className={`seg${hi === s.id ? ' on' : ''}`} cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none"
                stroke={s.fill} strokeWidth={W} strokeDasharray={`${Math.max(0, len - (segs.length > 1 ? GAP : 0))} ${C}`} strokeDashoffset={-off}
                onMouseEnter={() => setHi(s.id)} onMouseLeave={() => setHi(null)}>
                <title>{`${s.name}: ${dur(s.mins)} (${pct(s.mins)})`}</title>
              </circle>
            );
          })}
        </g>
        <text x="50%" y="47%" textAnchor="middle" className="donut-n">{pct(logged)}</text>
        <text x="50%" y="60%" textAnchor="middle" className="donut-l">logged</text>
      </svg>
      <div className="dl">
        {rows.map((r) => (
          <div key={r.id} className={`dl-r${hi === r.seg ? ' on' : ''}`} onMouseEnter={() => setHi(r.seg)} onMouseLeave={() => setHi(null)}>
            <span className={`sw${r.id === 'unlogged' ? ' hatch' : ''}`} style={r.sw ? ({ '--c': r.sw } as React.CSSProperties) : undefined} />
            <span className="dl-n">{r.name}</span>
            <span className="dl-v">{dur(r.mins)}</span>
            <span className="dl-p">{pct(r.mins)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
