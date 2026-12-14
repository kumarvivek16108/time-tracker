import { useEffect, useMemo, useRef, useState } from 'react';
import { BlockDialog, type DialogInit } from '../components/BlockDialog';
import { Info } from '../components/Info';
import { TimeDonut } from '../components/TimeDonut';
import { api } from '../lib/api';
import {
  addDays, clipToDay, dateKeyOf, dayWindow, dur, fmtDay, fmtTime, hm, localInstant, minsBetween, sumMins, todayIn, totalByCat, unionMins,
} from '../lib/time';
import type { Block, DayBlock, Reflection } from '../lib/types';
import { useApp, useData, useNow } from '../state';

const PX = 0.9; // pixels per minute in the ledger

export default function Today({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const { tz, cats } = useApp();
  const now = useNow(30000);
  const isToday = date === todayIn(tz, now);
  const [ws, we] = useMemo(() => dayWindow(date, tz), [date, tz]);
  // Fetch from the previous day too, so "copy yesterday's plan" has its data.
  const yKey = addDays(date, -1);
  const [yws] = useMemo(() => dayWindow(yKey, tz), [yKey, tz]);
  const { data: blocks = [] } = useData(() => api.blocks(yws, we), [yws.getTime(), we.getTime()]);
  const { data: refl, loading: reflLoading } = useData(() => api.reflections(date, date).then((r) => r[0] ?? null), [date]);
  // While a new day loads, the previous day's reflection is still in `refl`; never hand it to this day's card.
  const reflForDay = refl && refl.day === date ? refl : null;
  const [dlg, setDlg] = useState<DialogInit | null>(null);

  const day = useMemo(() => clipToDay(blocks, ws, we), [blocks, ws, we]);
  const plan = day.filter((b) => b.kind === 'plan'), actual = day.filter((b) => b.kind === 'actual');
  const yPlan = useMemo(() => clipToDay(blocks.filter((b) => b.kind === 'plan' && dateKeyOf(b.start_at, tz) === yKey), ...dayWindow(yKey, tz)), [blocks, yKey, tz]);

  const lastCat = useRef<string | null>(null);
  const defCat = () => lastCat.current ?? cats.find((c) => !c.is_protected)?.id ?? cats[0]?.id ?? null;
  const open = (kind: 'plan' | 'actual', s: number, e: number) =>
    setDlg({ kind, date, start: hm(s % 1440), end: hm(e % 1440), category_id: defCat(), title: '' });
  const edit = (b: Block) => setDlg({
    kind: b.kind, block: b, date: dateKeyOf(b.start_at, tz), start: fmtTime(b.start_at, tz), end: fmtTime(b.end_at, tz), category_id: b.category_id, title: b.title,
  });

  const nowMin = isToday ? minsBetween(ws, now) : null;

  return (
    <main className="wrap">
      <div className="dnav">
        <h1>{isToday ? `Today, ${fmtDay(date, { day: 'numeric', month: 'short' })}` : fmtDay(date)}</h1>
        <button aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>‹</button>
        {!isToday && <button onClick={() => setDate(todayIn(tz))}>Today</button>}
        <button aria-label="Next day" onClick={() => setDate(addDays(date, 1))}>›</button>
      </div>
      <Tracker />
      <div className="grid2">
        <section>
          <Ledger key={date} date={date} plan={plan} actual={actual} ws={ws} dayLen={minsBetween(ws, we)} nowMin={nowMin}
            onEmpty={(kind, m) => open(kind, m, Math.min(minsBetween(ws, we), m + 60))} onBlock={edit} />
          <Tools date={date} plan={plan} yPlan={yPlan} ws={ws} nowMin={nowMin} actual={actual}
            onAdd={(kind) => {
              if (kind === 'plan') { const s = Math.ceil((nowMin ?? 540) / 15) * 15; open('plan', s, s + 60); return; }
              const last = actual.reduce((m, b) => Math.max(m, b.e), (nowMin ?? 600) - 60);
              const end = nowMin ?? last + 60;
              open('actual', Math.min(last, end - 15), Math.max(end, last + 15));
            }} />
        </section>
        <aside>
          <Summary date={date} plan={plan} actual={actual} nowMin={nowMin} dayLen={minsBetween(ws, we)} />
          <ReflectionCard key={date} date={date} saved={reflForDay} ready={!reflLoading} onPlanTomorrow={() => { setDate(addDays(date, 1)); scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </aside>
      </div>
      {dlg && <BlockDialog init={dlg} onClose={(saved) => { if (saved !== undefined) lastCat.current = saved; setDlg(null); }} />}
    </main>
  );
}

/* ---------------- timer ---------------- */
/** How often each category was logged in the last two weeks, recent days counting more. Loaded once per day. */
function useCategoryUse() {
  const { tz } = useApp();
  const today = todayIn(tz, useNow(60000));
  const [score, setScore] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    const now = Date.now();
    api.blocks(dayWindow(addDays(today, -13), tz)[0], new Date(now)).then((bs) => {
      if (!live) return;
      const sc: Record<string, number> = {};
      for (const b of bs) {
        if (b.kind !== 'actual' || !b.category_id) continue;
        const daysAgo = (now - new Date(b.end_at).getTime()) / 864e5;
        sc[b.category_id] = (sc[b.category_id] ?? 0) + 0.5 ** (daysAgo / 7); // a week-old use counts half
      }
      setScore(sc);
    }).catch(() => {}); // ranking is a nicety; the chips still work in default order
    return () => { live = false; };
  }, [today, tz]);
  // A category started here jumps up straight away, without waiting for tomorrow's reload.
  const used = (id: string) => setScore((sc) => ({ ...sc, [id]: (sc[id] ?? 0) + 1 }));
  return { score, used };
}

function Tracker() {
  const { uid, cats, catOf, running, setRunning, bump, toast, fail } = useApp();
  const [label, setLabel] = useState('');
  const now = useNow(1000);
  const { score, used } = useCategoryUse();
  const ranked = useMemo(() => [...cats].sort((a, b) => (score[b.id] ?? 0) - (score[a.id] ?? 0)), [cats, score]); // stable: ties keep Setup order
  const [allCats, setAllCats] = useState(false);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  // Only offer "All" when some chips are hidden.
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    // Collapsed: is anything clipped? Expanded: keep the button so it can collapse again.
    const check = () => setOverflows(allCats || el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check); ro.observe(el);
    return () => ro.disconnect();
  }, [allCats, ranked, running]);

  async function start(category_id: string) {
    setAllCats(false);
    used(category_id);
    try {
      if (running) await stop(true);
      const r = { category_id, title: label.trim(), started_at: new Date().toISOString() };
      setRunning(r);
      await api.startRunning(uid, r);
      setLabel('');
    } catch (e) { fail(e); }
  }
  async function stop(quiet = false, discard = false) {
    const r = running;
    if (!r) return;
    setRunning(null);
    try {
      await api.clearRunning(uid);
      if (discard) return;
      const s = new Date(r.started_at);
      let e = new Date();
      if (minsBetween(s, e) > 24 * 60) e = new Date(s.getTime() + 24 * 3600000);
      if (minsBetween(s, e) < 1) { if (!quiet) toast({ title: 'Under a minute, not logged' }); return; }
      await api.addBlocks([{ kind: 'actual', category_id: r.category_id, title: r.title, start_at: s.toISOString(), end_at: e.toISOString() }]);
      bump();
      if (!quiet) toast({ title: 'Logged', body: `${r.title || catOf(r.category_id).name} · ${dur(minsBetween(s, e))}` });
    } catch (x) { fail(x); }
  }

  if (running) {
    const c = catOf(running.category_id);
    const secs = Math.max(0, Math.floor((now.getTime() - new Date(running.started_at).getTime()) / 1000));
    const t = `${Math.floor(secs / 3600)}:${String(Math.floor(secs / 60) % 60).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    return (
      <section className="card trk running" style={{ '--c': c.color } as React.CSSProperties}>
        <div>
          <div className="mute sm">Tracking since {new Date(running.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          <div className="t">{t}</div>
          <div className="strong">{running.title ? `${c.name}: ${running.title}` : c.name}</div>
        </div>
        <div className="stack">
          <button className="pri" onClick={() => stop()}>Stop &amp; log</button>
          <button className="ghost" onClick={() => confirm('Discard this timer without logging it?') && stop(true, true)}>Discard</button>
        </div>
      </section>
    );
  }
  return (
    <section className="card trk">
      <div style={{ gridColumn: '1 / -1' }}>
        <h2>What are you doing now?<Info text="Tap a category to start a timer; stop it when you switch to something else. The timer keeps running across your devices. Your most used categories (last two weeks) come first; “All” shows the rest." /></h2>
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} placeholder="Optional label, e.g. System design mock" style={{ marginTop: 10 }} />
        <div className="chips-row">
          <div ref={chipsRef} id="trk-chips" className={`chips${allCats ? '' : ' one'}`}>
            {ranked.map((c) => (
              <button key={c.id} className="chip" style={{ '--c': c.color } as React.CSSProperties} onClick={() => start(c.id)}><i />{c.name}</button>
            ))}
          </div>
          {overflows && (
            <button className="chip more" aria-expanded={allCats} aria-controls="trk-chips" onClick={() => setAllCats((v) => !v)}
              title={allCats ? 'Show only your most used categories' : 'Show all categories'}>
              {allCats ? 'Less' : `All ${cats.length}`}
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ transform: allCats ? 'rotate(180deg)' : undefined }}><path d="m3 4.5 3 3 3-3" /></svg>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------------- ledger ---------------- */
function lanes(bs: DayBlock[]) {
  const a = [...bs].sort((x, y) => x.s - y.s || y.e - x.e);
  const out: (DayBlock & { l: number; n: number })[] = [];
  let g: (DayBlock & { l: number; n: number })[] = [], end = -1;
  const flush = () => {
    const ln: number[] = [];
    for (const b of g) { let i = ln.findIndex((e) => e <= b.s); if (i < 0) { i = ln.length; ln.push(0); } ln[i] = b.e; b.l = i; }
    for (const b of g) { b.n = ln.length; out.push(b); }
    g = [];
  };
  for (const b of a) { if (g.length && b.s >= end) { flush(); end = -1; } g.push({ ...b, l: 0, n: 1 }); end = Math.max(end, b.e); }
  if (g.length) flush();
  return out;
}

const SNAP = 15; // minutes; drags and resizes land on :00, :15, :30, :45
const snapTo = (from: number, delta: number) => (Math.abs(delta) < SNAP / 2 ? from : Math.round((from + delta) / SNAP) * SNAP);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

type DragMode = 'move' | 'start' | 'end';
interface Drag {
  b: DayBlock; mode: DragMode; pid: number; y0: number;
  live: boolean;          // false until the pointer really moves (mouse) or a long-press (touch)
  s: number; e: number;   // proposed start/end, minutes from midnight
  ok: boolean;            // false if it would overlap another block in the same column
  timer?: ReturnType<typeof setTimeout>;
}

const Eye = ({ off }: { off?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" />
    {off && <path d="M2.5 13.5 13.5 2.5" />}
  </svg>
);

function Ledger({ plan, actual, ws, dayLen, nowMin, onEmpty, onBlock }: {
  date: string; plan: DayBlock[]; actual: DayBlock[]; ws: Date; dayLen: number; nowMin: number | null;
  onEmpty: (kind: 'plan' | 'actual', m: number) => void; onBlock: (b: Block) => void;
}) {
  const { profile, catOf, bump, toast, fail } = useApp();
  const [showPlan, setShowPlan] = useState(() => localStorage.getItem('daybook:hidePlan') !== '1');
  const togglePlan = () => setShowPlan((v) => { localStorage.setItem('daybook:hidePlan', v ? '1' : '0'); return !v; });
  let lo = profile.day_start_hour * 60;
  for (const b of [...(showPlan ? plan : []), ...actual]) if (b.s < lo) lo = Math.floor(b.s / 60) * 60;
  const H = (dayLen - lo) * PX;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const first = Math.min(...plan.map((b) => b.s), ...actual.map((b) => b.s), lo + 120);
    el.scrollTop = Math.max(0, ((nowMin ?? first + 30) - lo - 90) * PX);
    // only on mount (keyed by date)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----- drag to move / resize ----- */
  const [drag, setDragState] = useState<Drag | null>(null);
  const dr = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => { dr.current = d; setDragState(d); };
  const justDragged = useRef(false);
  // Where a dropped block was moved to, shown until the refetched data catches up (no jump back).
  const [moved, setMoved] = useState<Record<string, { s: number; e: number; start_at: number; end_at: number }>>({});
  useEffect(() => {
    setMoved((m) => {
      const ids = Object.keys(m);
      if (!ids.length) return m;
      const all = [...plan, ...actual];
      const keep = ids.filter((id) => { const b = all.find((x) => x.id === id); return b && (+new Date(b.start_at) !== m[id].start_at || +new Date(b.end_at) !== m[id].end_at); });
      return keep.length === ids.length ? m : Object.fromEntries(keep.map((id) => [id, m[id]]));
    });
  }, [plan, actual]);
  // While a touch drag is live, stop the page from scrolling under the finger.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const stop = (e: TouchEvent) => { if (dr.current?.live) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  const wsT = ws.getTime(), weT = wsT + dayLen * 60000;
  /** Proposed position for a pointer offset of dy pixels, kept clear of neighbours where possible. */
  function propose(d: Drag, dy: number) {
    const { b, mode } = d, dm = dy / PX, len = b.e - b.s;
    const others = (b.kind === 'plan' ? plan : actual).filter((o) => o.id !== b.id);
    // Blocks that already overlapped before the drag don't count (old data may overlap).
    const before = new Set(others.filter((o) => o.s < b.e && o.e > b.s).map((o) => o.id));
    let s = b.s, e = b.e;
    if (mode === 'move') {
      // Land on the 15-minute grid, or flush against a neighbour's edge (e.g. right after a block ending 20:35),
      // whichever free spot is nearest the pointer. Neighbour edges only pull within one step.
      const raw = b.s + dm, hi = dayLen - len;
      const free = (x: number) => !others.some((o) => !before.has(o.id) && o.s < x + len && o.e > x);
      const cands = [clamp(snapTo(b.s, dm), lo, hi)];
      for (const o of others) for (const x of [o.e, o.s - len]) if (x >= lo && x <= hi && Math.abs(x - raw) <= SNAP) cands.push(x);
      const okC = cands.filter(free);
      s = okC.length ? okC.reduce((a, x) => (Math.abs(x - raw) < Math.abs(a - raw) ? x : a)) : cands[0];
      e = s + len;
    }
    if (mode === 'start') {
      const floor = Math.max(lo, ...others.filter((o) => !before.has(o.id) && o.e <= b.s).map((o) => o.e));
      s = clamp(snapTo(b.s, dm), floor, b.e - Math.min(SNAP, len));
    }
    if (mode === 'end') {
      const ceil = Math.min(dayLen, ...others.filter((o) => !before.has(o.id) && o.s >= b.e).map((o) => o.s));
      e = clamp(snapTo(b.e, dm), b.s + Math.min(SNAP, len), ceil);
    }
    const ok = !others.some((o) => !before.has(o.id) && o.s < e && o.e > s);
    return { s, e, ok };
  }

  function onDown(ev: React.PointerEvent<HTMLButtonElement>, b: DayBlock) {
    if (ev.button !== 0 || dr.current) return;
    justDragged.current = false;
    const edge = (ev.target as HTMLElement).closest<HTMLElement>('.rh')?.dataset.edge as 'start' | 'end' | undefined;
    // A block that runs in from yesterday or on into tomorrow can only be resized at its visible edge.
    if (!edge && (+new Date(b.start_at) < wsT || +new Date(b.end_at) > weT)) return;
    const d: Drag = { b, mode: edge ?? 'move', pid: ev.pointerId, y0: ev.clientY, live: false, s: b.s, e: b.e, ok: true };
    if (ev.pointerType === 'mouse') ev.preventDefault(); // no text selection while dragging
    else d.timer = setTimeout(() => { // touch/pen: long-press to pick up, so a normal swipe still scrolls
      const cur = dr.current;
      if (cur && cur.pid === d.pid) { navigator.vibrate?.(8); setDrag({ ...cur, live: true }); }
    }, 350);
    ev.currentTarget.setPointerCapture(ev.pointerId);
    setDrag(d);
  }
  function onMove(ev: React.PointerEvent) {
    const d = dr.current;
    if (!d || ev.pointerId !== d.pid) return;
    const dy = ev.clientY - d.y0;
    if (!d.live) {
      if (Math.abs(dy) < (ev.pointerType === 'mouse' ? 4 : 10)) return;
      if (ev.pointerType !== 'mouse') { clearTimeout(d.timer); setDrag(null); return; } // it's a scroll
    }
    const p = propose(d, dy);
    if (d.live && p.s === d.s && p.e === d.e && p.ok === d.ok) return;
    setDrag({ ...d, live: true, ...p });
  }
  async function onUp(ev: React.PointerEvent) {
    const d = dr.current;
    if (!d || ev.pointerId !== d.pid) return;
    clearTimeout(d.timer);
    setDrag(null);
    if (!d.live) return; // a plain click: opens the editor as before
    justDragged.current = true;
    const { b } = d;
    if (!d.ok) { toast({ title: "Blocks can't overlap", body: 'Drop it in a free slot.' }); return; }
    if (d.s === b.s && d.e === b.e) return;
    const os = +new Date(b.start_at), oe = +new Date(b.end_at);
    const ns = d.mode === 'move' ? os + (d.s - b.s) * 60000 : d.mode === 'start' ? wsT + d.s * 60000 : os;
    const ne = d.mode === 'move' ? oe + (d.s - b.s) * 60000 : d.mode === 'end' ? wsT + d.e * 60000 : oe;
    setMoved((m) => ({ ...m, [b.id]: { s: d.s, e: d.e, start_at: ns, end_at: ne } }));
    try {
      await api.updateBlock(b.id, { start_at: new Date(ns).toISOString(), end_at: new Date(ne).toISOString() });
      bump();
      toast({
        title: d.mode === 'move' ? 'Block moved' : 'Block resized', body: `${b.title || catOf(b.category_id).name} · ${hm(d.s)}–${hm(d.e)}`,
        actions: [{ label: 'Undo', run: () => { api.updateBlock(b.id, { start_at: b.start_at, end_at: b.end_at }).then(bump).catch(fail); } }],
      });
    } catch (x) {
      setMoved((m) => { const { [b.id]: _, ...rest } = m; return rest; });
      fail(x);
    }
  }
  function onCancel(ev: React.PointerEvent) {
    const d = dr.current;
    if (d && ev.pointerId === d.pid) { clearTimeout(d.timer); setDrag(null); }
  }

  const hours = [];
  for (let h = lo; h <= dayLen; h += 60) hours.push(h);

  const col = (bs: DayBlock[], kind: 'plan' | 'actual') => (
    <div className="col" style={{ height: H }} onClick={(e) => {
      if ((e.target as HTMLElement).closest('.blk')) return;
      const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
      onEmpty(kind, Math.min(dayLen - 15, Math.floor((lo + y / PX) / 15) * 15));
    }}>
      {!bs.length && <div className="hint">{kind === 'plan' ? 'Tap here to plan a block' : 'Tap here to log a block, or use the timer'}</div>}
      {lanes(bs).map((b) => {
        const live = drag?.live && drag.b.id === b.id ? drag : null;
        const { s, e } = live ?? moved[b.id] ?? b;
        const c = catOf(b.category_id), h = Math.max(18, (e - s) * PX - 2), tiny = h < 34;
        const inYesterday = +new Date(b.start_at) < wsT, intoTomorrow = +new Date(b.end_at) > weT;
        return (
          <button key={b.id} className={`blk${tiny ? ' tiny' : ''}${c.is_protected ? ' pr' : ''}${live ? ' drag' : ''}${live && !live.ok ? ' bad' : ''}${inYesterday || intoTomorrow ? ' fixed' : ''}`}
            title={`${b.title || c.name} ${hm(s)}–${hm(e)}\nDrag to move, drag the top or bottom edge to resize, click to edit`}
            style={{ '--c': c.color, top: (s - lo) * PX + 1, height: h, left: `calc(${(b.l / b.n) * 100}% + 2px)`, width: `calc(${100 / b.n}% - 4px)` } as React.CSSProperties}
            onPointerDown={(ev) => onDown(ev, b)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
            onClick={() => { if (justDragged.current) { justDragged.current = false; return; } onBlock(b); }}>
            {!inYesterday && <span className="rh t" data-edge="start" />}
            {b.title || c.name}
            <small>{hm(s)}–{hm(e)}{live && !live.ok ? ' · overlaps' : !tiny && b.title ? ` · ${c.name}` : ''}</small>
            {!intoTomorrow && <span className="rh b" data-edge="end" />}
          </button>
        );
      })}
    </div>
  );

  const eyeBtn = (
    <button className="eye" onClick={togglePlan} aria-pressed={!showPlan} aria-label={showPlan ? 'Hide planned blocks' : 'Show planned blocks'} title={showPlan ? 'Hide plan' : 'Show plan'}>
      <Eye off={!showPlan} />{!showPlan && <span>Show plan</span>}
    </button>
  );
  return (
    <div className={`lg${showPlan ? '' : ' np'}`}>
      <div className="lg-h"><span />
        {showPlan && <div><div className="lg-t"><b>Plan</b>{eyeBtn}</div><span>{dur(sumMins(plan))} planned</span></div>}
        <div><div className="lg-t"><b>Actual</b>{!showPlan && eyeBtn}</div><span>{dur(sumMins(actual))} logged</span></div>
      </div>
      <div className="lg-b" ref={body}>
        <div className="lg-g">
          <div className="hrs" style={{ height: H }}>{hours.map((h) => <span key={h} style={{ top: (h - lo) * PX }}>{hm(h)}</span>)}</div>
          {showPlan && col(plan, 'plan')}
          {col(actual, 'actual')}
        </div>
        {nowMin != null && nowMin >= lo && <div className="nowl" style={{ top: (nowMin - lo) * PX + 10 }} />}
      </div>
    </div>
  );
}

/* ---------------- tool buttons ---------------- */
function Tools({ date, plan, yPlan, ws, actual, onAdd }: {
  date: string; plan: DayBlock[]; yPlan: DayBlock[]; ws: Date; nowMin: number | null; actual: DayBlock[]; onAdd: (k: 'plan' | 'actual') => void;
}) {
  const { tz, profile, saveProfile, bump, toast, fail } = useApp();
  // Only blocks that start on this day belong to it; last night's sleep (started yesterday) is left alone.
  const own = (bs: DayBlock[]) => bs.filter((b) => new Date(b.start_at) >= ws);
  const myPlan = own(plan), myLog = own(actual);
  const strip = (b: DayBlock) => ({ kind: b.kind, category_id: b.category_id, title: b.title, start_at: b.start_at, end_at: b.end_at });

  async function fill(src: { category_id: string | null; title: string; start: string; end: string }[], what: string) {
    if (!src.length) { toast({ title: what === 'template' ? 'No template yet' : 'Nothing was planned yesterday', body: what === 'template' ? 'Plan a typical day, then tap “Save plan as template”.' : undefined }); return; }
    const old = myPlan;
    if (old.length && !confirm(`This day already has ${old.length} planned block${old.length > 1 ? 's' : ''}. Replace them with ${what === 'template' ? 'your template' : "yesterday's plan"}?\n\nYour logged time is not touched.`)) return;
    try {
      const rows = src.map((t) => {
        const s = localInstant(date, t.start, tz);
        let e = localInstant(date, t.end, tz);
        if (e <= s) e = localInstant(addDays(date, 1), t.end, tz);
        return { kind: 'plan' as const, category_id: t.category_id, title: t.title, start_at: s.toISOString(), end_at: e.toISOString() };
      });
      await api.deleteBlocks(old.map((b) => b.id));
      const added = await api.addBlocks(rows);
      bump();
      toast({
        title: old.length ? 'Plan replaced' : 'Plan filled', body: `${src.length} blocks from ${what === 'template' ? 'your template' : 'yesterday'}`,
        actions: [{ label: 'Undo', run: async () => { try { await api.deleteBlocks(added.map((b) => b.id)); await api.addBlocks(old.map(strip)); bump(); } catch (e) { fail(e); } } }],
      });
    } catch (e) { fail(e); }
  }

  async function clear(kind: 'plan' | 'actual') {
    const bs = kind === 'plan' ? myPlan : myLog;
    const what = kind === 'plan' ? 'planned' : 'logged';
    if (!bs.length || !confirm(`Delete all ${bs.length} ${what} block${bs.length > 1 ? 's' : ''} for ${fmtDay(date, { weekday: 'long', day: 'numeric', month: 'short' })}?`)) return;
    try {
      await api.deleteBlocks(bs.map((b) => b.id)); bump();
      toast({ title: kind === 'plan' ? 'Plan cleared' : 'Log cleared', body: `${bs.length} ${what} block${bs.length > 1 ? 's' : ''} deleted`,
        actions: [{ label: 'Undo', run: async () => { try { await api.addBlocks(bs.map(strip)); bump(); } catch (e) { fail(e); } } }] });
    } catch (e) { fail(e); }
  }

  const asTemplate = (bs: DayBlock[]) => bs.map((b) => ({ category_id: b.category_id, title: b.title, start: fmtTime(b.start_at, tz), end: fmtTime(b.end_at, tz) }));
  return (
    <div className="tools">
      <button className="pri" onClick={() => onAdd('plan')}>+ Plan a block</button>
      <button onClick={() => onAdd('actual')}>+ Log what I did</button>
      <button onClick={() => fill(asTemplate(yPlan), 'yesterday')}>Copy yesterday's plan</button>
      <button onClick={() => fill(profile.template, 'template')}>Use my template</button>
      <button className="ghost" onClick={() => {
        if (!myPlan.length) { toast({ title: 'Plan is empty', body: 'Add some blocks first.' }); return; }
        saveProfile({ template: asTemplate(myPlan) }).then(() => toast({ title: 'Template saved', body: `${myPlan.length} blocks. “Use my template” on any day will lay them out again.` }));
      }}>Save plan as template</button>
      {myPlan.length > 0 && <button className="ghost danger" onClick={() => clear('plan')}>Clear plan</button>}
      {myLog.length > 0 && <button className="ghost danger" onClick={() => clear('actual')}>Clear log</button>}
    </div>
  );
}

/* ---------------- summary ---------------- */
function Summary({ date, plan, actual, nowMin, dayLen }: { date: string; plan: DayBlock[]; actual: DayBlock[]; nowMin: number | null; dayLen: number }) {
  const { profile, cats, catOf } = useApp();
  const [pie, setPie] = useState(() => localStorage.getItem('daybook:summaryView') === 'pie');
  const view = (p: boolean) => { setPie(p); localStorage.setItem('daybook:summaryView', p ? 'pie' : 'bars'); };
  const P = totalByCat(plan), A = totalByCat(actual);
  const ids = [...cats.map((c) => c.id), ...Object.keys({ ...P, ...A }).filter((id) => !cats.some((c) => c.id === id))].filter((id) => P[id] || A[id]);
  const mx = Math.max(60, ...ids.map((id) => Math.max(P[id] || 0, A[id] || 0)));
  const tp = sumMins(plan), hit = ids.reduce((n, id) => n + Math.min(P[id] || 0, A[id] || 0), 0);
  const st = profile.day_start_hour * 60, until = nowMin ?? dayLen;
  const inSpan = actual.map((b) => ({ s: Math.max(b.s, st), e: Math.min(b.e, until) })).filter((b) => b.e > b.s);
  const un = Math.max(0, until - st - unionMins(inSpan));
  // Pie: the whole day (24h). Unlogged = time already passed with nothing logged; the rest of today is "still to come".
  const passedLogged = unionMins(actual.map((b) => ({ s: b.s, e: Math.min(b.e, until) })).filter((b) => b.e > b.s));
  const pieItems = ids.filter((id) => A[id]).map((id) => { const c = catOf(id === 'none' ? null : id); return { id, name: c.name, color: c.color, mins: A[id] }; });
  return (
    <section className="card">
      <div className="sum-h">
        <h2>{nowMin != null ? 'Today so far' : 'Day summary'}<Info text={pie
          ? 'The whole day as a ring: logged time by category, time that has passed with nothing logged, and (today) the hours still to come. Hover a slice or a row for its hours.'
          : 'Each row shows actual / planned time. The pale bar is planned, the solid bar is actual. “Plan followed” counts only time that matched the plan in the same category.'} /></h2>
        <div className="segmented sum-v" role="group" aria-label="Summary view">
          <button type="button" aria-pressed={!pie} onClick={() => view(false)} title="Bars: actual vs planned">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor"><rect x="1" y="2" width="12" height="2.2" rx="1.1" /><rect x="1" y="6" width="8" height="2.2" rx="1.1" /><rect x="1" y="10" width="10" height="2.2" rx="1.1" /></svg>Bars
          </button>
          <button type="button" aria-pressed={pie} onClick={() => view(true)} title="Pie: the whole day">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeDasharray="20 12" /></svg>Pie
          </button>
        </div>
      </div>
      <div className="figs">
        <div><div className="fig-n">{tp ? `${Math.round((hit / tp) * 100)}%` : '–'}</div><div className="fig-l">of plan followed</div></div>
        <div><div className="fig-n">{dur(sumMins(actual))}</div><div className="fig-l">logged</div></div>
        <div><div className="fig-n">{dur(un)}</div><div className="fig-l">not accounted for</div></div>
      </div>
      {pie ? <TimeDonut items={pieItems} unlogged={Math.max(0, until - passedLogged)} ahead={Math.max(0, dayLen - until)} maxNamed={7} stacked /> : ids.length ? ids.map((id) => {
        const c = catOf(id === 'none' ? null : id), p = P[id] || 0, a = A[id] || 0, df = a - p;
        return (
          <div className="row" key={id} style={{ '--c': c.color } as React.CSSProperties}>
            <div className="nm"><span className="sw" />{c.name}</div>
            <div className="v">{dur(a)} / {dur(p)} {p > 0 && <span className={df >= -15 ? 'up' : 'dn'}>{df >= 0 ? '+' : '−'}{dur(Math.abs(df))}</span>}</div>
            <div className="bars"><div className="bar p"><i style={{ width: `${(p / mx) * 100}%` }} /></div><div className="bar"><i style={{ width: `${(a / mx) * 100}%` }} /></div></div>
          </div>
        );
      }) : <p className="mute">Nothing planned or logged yet for {fmtDay(date, { day: 'numeric', month: 'short' })}.</p>}
    </section>
  );
}

/* ---------------- reflection ---------------- */
const EMPTY = (day: string): Reflection => ({ day, rating: null, went_well: '', time_leaks: '', change_tomorrow: '' });

function ReflectionCard({ date, saved, ready, onPlanTomorrow }: { date: string; saved: Reflection | null; ready: boolean; onPlanTomorrow: () => void }) {
  const { uid, fail } = useApp();
  const [r, setR] = useState<Reflection>(saved ?? EMPTY(date));
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  const [big, setBig] = useState<keyof Reflection | null>(null);
  // Lock the form only until this day's reflection has loaded once. Later refetches (each save
  // echoes back through realtime) must never disable it, or the textarea loses focus mid-typing.
  const [loaded, setLoaded] = useState(ready);
  useEffect(() => { if (ready) setLoaded(true); }, [ready]);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<Reflection | null>(null);
  const box = useRef<HTMLElement>(null);
  // Take server updates (e.g. from the phone) only when nothing is being edited here.
  useEffect(() => {
    const typing = !!box.current?.contains(document.activeElement) || big != null;
    if (saved && saved.day === date && !dirty.current && !typing) setR(saved);
  }, [saved, date, big]);

  const save = async (next: Reflection) => {
    try {
      await api.saveReflection(uid, next);
      // Only "clean" if nothing newer was typed while this save was in flight.
      if (pending.current === next) { pending.current = null; dirty.current = false; setState('saved'); }
    } catch (e) { fail(e); setState(''); }
  };
  const persist = (next: Reflection) => {
    clearTimeout(timer.current);
    setState('saving');
    pending.current = next;
    timer.current = setTimeout(() => save(next), 700);
  };
  // Every edit is stamped with this card's own date, so it can only ever save to the day on screen.
  const change = (patch: Partial<Reflection>) => { dirty.current = true; const next = { ...r, ...patch, day: date }; setR(next); persist(next); };
  // Leaving the day (or the page) mid-typing: save what's pending instead of dropping it.
  useEffect(() => () => { clearTimeout(timer.current); if (pending.current) api.saveReflection(uid, pending.current).catch(fail); }, [uid, fail]);

  const fields: [keyof Reflection, string][] = [['went_well', 'What went well'], ['time_leaks', 'Where time leaked / what went wrong'], ['change_tomorrow', "What I'll change tomorrow"]];
  const status = !loaded ? 'Loading…' : state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : '';
  const bigLabel = fields.find(([k]) => k === big)?.[1] ?? '';
  return (
    <section className="card" style={{ marginTop: 16 }} ref={box}>
      <h2>Evening reflection<Info text="Before sleep: look at Plan vs Actual, then write honestly. It saves as you type. Use the expand button in a box's corner for more room." /></h2>
      <fieldset disabled={!loaded} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <label className="f">How was the day?</label>
      <div className="segmented">
        {[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} aria-pressed={r.rating === n} onClick={() => change({ rating: r.rating === n ? null : n })}>{n}</button>)}
      </div>
      {fields.map(([k, label]) => (
        <div key={k}>
          <label className="f" htmlFor={`r-${k}`}>{label}</label>
          <div className="ta-wrap">
            <textarea id={`r-${k}`} value={String(r[k] ?? '')} onChange={(e) => change({ [k]: e.target.value } as Partial<Reflection>)} />
            <button type="button" className="ta-max" aria-label={`Expand “${label}”`} title="Expand" onClick={() => setBig(k)}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M8.5 1.5h4v4M5.5 12.5h-4v-4M12.5 1.5 8 6M1.5 12.5 6 8" /></svg>
            </button>
          </div>
        </div>
      ))}
      </fieldset>
      <div className="acts"><span className="mute sm">{status}</span><button className="sp" onClick={onPlanTomorrow}>Plan tomorrow →</button></div>
      {big && (
        <BigText label={bigLabel} value={String(r[big] ?? '')} status={status}
          onChange={(v) => change({ [big]: v } as Partial<Reflection>)}
          onClose={() => { const k = big; setBig(null); requestAnimationFrame(() => document.getElementById(`r-${k}`)?.focus()); }} />
      )}
    </section>
  );
}

/** A roomy editor for one reflection field. Edits go through the same autosave as the small box. */
function BigText({ label, value, status, onChange, onClose }: { label: string; value: string; status: string; onChange: (v: string) => void; onClose: () => void }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ta.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(x) => x.target === x.currentTarget && onClose()}>
      <div className="card dialog big-text" role="dialog" aria-modal="true" aria-label={label}>
        <h2>{label}</h2>
        <textarea ref={ta} value={value} onChange={(e) => onChange(e.target.value)} />
        <div className="acts"><span className="mute sm">{status}</span><button className="pri sp" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
