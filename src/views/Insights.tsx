import { useMemo, useState } from 'react';
import { Info } from '../components/Info';
import { TimeDonut } from '../components/TimeDonut';
import { api } from '../lib/api';
import { addDays, clipToDay, dayWindow, dur, fmtDay, sumMins, todayIn, totalByCat, unionMins } from '../lib/time';
import { useApp, useData } from '../state';

export default function Insights() {
  const { tz, cats, catOf } = useApp();
  const [range, setRange] = useState<7 | 30>(7);
  const [off, setOff] = useState(0);
  // Hover link between the daily bars and the legend: which day and which category.
  const [hov, setHov] = useState<{ day: string; cat: string | null } | null>(null);
  const [legHi, setLegHi] = useState<string | null>(null);
  const end = addDays(todayIn(tz), -off * range);
  const keys = useMemo(() => Array.from({ length: range }, (_, i) => addDays(end, i - range + 1)), [end, range]);
  const from = dayWindow(keys[0], tz)[0], to = dayWindow(end, tz)[1];
  const { data: blocks = [] } = useData(() => api.blocks(from, to), [from.getTime(), to.getTime()]);
  const { data: refls = [] } = useData(() => api.reflections(keys[0], end), [keys[0], end]);

  const days = useMemo(() => keys.map((k) => {
    const [ws, we] = dayWindow(k, tz);
    const d = clipToDay(blocks, ws, we);
    return { key: k, plan: d.filter((b) => b.kind === 'plan'), actual: d.filter((b) => b.kind === 'actual') };
  }), [keys, blocks, tz]);

  const P: Record<string, number> = {}, A: Record<string, number> = {};
  let tp = 0, hit = 0, nnDays = 0, nnKept = 0;
  for (const d of days) {
    const p = totalByCat(d.plan), a = totalByCat(d.actual);
    for (const id in p) { P[id] = (P[id] || 0) + p[id]; hit += Math.min(p[id], a[id] || 0); }
    for (const id in a) A[id] = (A[id] || 0) + a[id];
    tp += sumMins(d.plan);
    const prot = Object.keys(p).filter((id) => catOf(id).is_protected);
    if (prot.length) { nnDays++; if (prot.every((id) => (a[id] || 0) >= 0.8 * p[id])) nnKept++; }
  }
  const active = days.filter((d) => d.actual.length).length || 1;
  const ta = days.reduce((n, d) => n + sumMins(d.actual), 0);
  const written = refls.filter((r) => r.went_well || r.time_leaks || r.change_tomorrow);
  const rated = refls.filter((r) => r.rating).map((r) => r.rating as number);
  const ids = [...new Set([...cats.map((c) => c.id), ...Object.keys({ ...P, ...A })])].filter((id) => P[id] || A[id]).sort((a, b) => (A[b] || 0) - (A[a] || 0));
  const mx = Math.max(60, ...ids.map((id) => Math.max(P[id] || 0, A[id] || 0)));
  const every = range > 14 ? 5 : 1;

  // Unlogged = hours that have already passed in the period minus the time covered by actual blocks.
  const nowMs = Date.now();
  let passed = 0, covered = 0;
  for (const d of days) {
    const [ws, we] = dayWindow(d.key, tz);
    passed += Math.max(0, Math.min(we.getTime(), nowMs) - ws.getTime()) / 60000;
    covered += unionMins(d.actual);
  }
  const unlogged = Math.max(0, passed - covered);
  const donutItems = ids.filter((id) => A[id]).map((id) => { const c = catOf(id === 'none' ? null : id); return { id, name: c.name, color: c.color, mins: A[id] }; });

  const figs: [string, string][] = [
    [tp ? `${Math.round((hit / tp) * 100)}%` : '–', 'of plan followed'],
    [dur(ta / active), 'logged per active day'],
    [nnDays ? `${nnKept}/${nnDays}` : '–', 'days non-negotiables kept'],
    [`${written.length}/${range}`, 'days reflected'],
    [rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : '–', 'average day rating'],
  ];

  return (
    <main className="wrap">
      <h1 className="pt">Insights</h1>
      <div className="seg">
        <div className="segmented" style={{ width: 'auto' }}>
          {([7, 30] as const).map((r) => <button key={r} aria-pressed={range === r} onClick={() => { setRange(r); setOff(0); }}>{r === 7 ? 'Week' : '30 days'}</button>)}
        </div>
        <button aria-label="Earlier" onClick={() => setOff(off + 1)}>‹</button>
        <button aria-label="Later" disabled={off === 0} onClick={() => setOff(off - 1)}>›</button>
        <span className="mute sm">{fmtDay(keys[0], { day: 'numeric', month: 'short' })} – {fmtDay(end, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
      </div>
      <div className="figs cards">{figs.map(([v, l]) => <div className="card" key={l}><div className="fig-n">{v}</div><div className="fig-l">{l}</div></div>)}</div>

      <section className="card">
        <h2>Hours logged each day<Info text="Bars show actual time by category on a 24-hour scale; the dashed line is the total planned for that day, sleep included. Hover a segment or a legend item to pick out one category." /></h2>
        <div className={`chart${hov?.cat || legHi ? ' has-hi' : ''}`} onMouseLeave={() => setHov(null)}>
          {days.map((d, i) => {
            const a = totalByCat(d.actual), pc = totalByCat(d.plan), p = sumMins(d.plan), hi = hov?.cat ?? legHi;
            const tip = hov?.day === d.key;
            const c = tip && hov.cat ? catOf(hov.cat === 'none' ? null : hov.cat) : null;
            return (
              <div className="c" key={d.key} onMouseEnter={() => setHov({ day: d.key, cat: null })}>
                {Object.keys(a).map((id) => (
                  <i key={id} className={hi && hi !== id ? 'dim' : undefined} onMouseEnter={() => setHov({ day: d.key, cat: id })} onMouseLeave={() => setHov({ day: d.key, cat: null })}
                    style={{ '--c': catOf(id === 'none' ? null : id).color, height: `${(a[id] / 1440) * 100}%` } as React.CSSProperties} />
                ))}
                {p > 0 && <span className="pl" style={{ bottom: `${(Math.min(p, 1440) / 1440) * 100}%` }} />}
                {tip && (
                  <div className={`tip${i < 2 ? ' l' : i > days.length - 3 ? ' r' : ''}`} role="tooltip">
                    <b>{fmtDay(d.key, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
                    {c && hov.cat && <div><span className="sw" style={{ '--c': c.color } as React.CSSProperties} /> {c.name}: <b>{dur(a[hov.cat] || 0)}</b>{pc[hov.cat] ? ` of ${dur(pc[hov.cat])} planned` : ' (not planned)'}</div>}
                    <div className="mute">Whole day: {dur(sumMins(d.actual))} logged, {dur(p)} planned</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="xl">{days.map((d, i) => <span key={d.key}>{i % every === 0 || i === range - 1 ? fmtDay(d.key, range > 7 ? { day: 'numeric' } : { weekday: 'short' }) : ''}</span>)}</div>
        <div className={`legend${hov?.cat || legHi ? ' has-hi' : ''}`}>
          {ids.filter((id) => A[id]).map((id) => { const c = catOf(id === 'none' ? null : id); return <span key={id} className={(hov?.cat ?? legHi) === id ? 'on' : undefined} onMouseEnter={() => setLegHi(id)} onMouseLeave={() => setLegHi(null)}><i className="sw" style={{ '--c': c.color } as React.CSSProperties} />{c.name}</span>; })}
          {!ta && <span className="mute">No time logged in this period yet.</span>}
        </div>
      </section>

      <section className="card">
        <h2>Where the time went<Info text="Share of all the hours that have passed in this period: logged time by category, plus unlogged time. Smaller categories are grouped as Other in the ring; the list shows every one." /></h2>
        <TimeDonut items={donutItems} unlogged={unlogged} />
      </section>

      <div className="g3">
        <section className="card">
          <h2>Planned vs actual by category<Info text="Totals for the period (actual / planned), then actual as a percentage of planned and the difference. No percentage when nothing was planned. The daily average of actual time is underneath." /></h2>
          {ids.length ? ids.map((id) => {
            const c = catOf(id === 'none' ? null : id), p = P[id] || 0, a = A[id] || 0, df = a - p;
            return (
              <div className="row" key={id} style={{ '--c': c.color } as React.CSSProperties}>
                <div className="nm"><span className="sw" />{c.name}{c.is_protected && <span className="mute sm"> · protected</span>}</div>
                <div className="v">{dur(a)} / {dur(p)}{p > 0 && <> · <b className="pp">{Math.round((a / p) * 100)}%</b> <span className={df >= 0 ? 'up' : 'dn'}>{df >= 0 ? '+' : '−'}{dur(Math.abs(df))}</span></>}<br />{dur(a / range)}/day</div>
                <div className="bars"><div className="bar p"><i style={{ width: `${(p / mx) * 100}%` }} /></div><div className="bar"><i style={{ width: `${(a / mx) * 100}%` }} /></div></div>
              </div>
            );
          }) : <p className="mute">Nothing planned or logged in this period.</p>}
        </section>
        <section className="card">
          <h2>Reflections</h2>
          {refls.length ? refls.map((r) => (
            <div className="rl" key={r.day}>
              <b>{fmtDay(r.day, { weekday: 'short', day: 'numeric', month: 'short' })}</b>{r.rating && <span className="mute sm"> · rated {r.rating}/5</span>}
              {r.went_well && <p><span className="up">Well:</span> {r.went_well}</p>}
              {r.time_leaks && <p><span className="dn">Leaked:</span> {r.time_leaks}</p>}
              {r.change_tomorrow && <p><b>Change:</b> {r.change_tomorrow}</p>}
            </div>
          )) : <p className="mute">No reflections in this period yet. Write one tonight on the Today tab.</p>}
        </section>
      </div>
    </main>
  );
}
