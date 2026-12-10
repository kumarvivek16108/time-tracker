import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { addDays, dur, localInstant, minsBetween } from '../lib/time';
import type { Block, Kind } from '../lib/types';
import { useApp } from '../state';

export interface DialogInit {
  kind: Kind;
  date: string;        // local day the block starts on
  start: string;       // 'HH:mm'
  end: string;         // 'HH:mm' (earlier than start = next day)
  category_id: string | null;
  title: string;
  block?: Block;       // set when editing
}

// onClose receives the saved block's category when the dialog closes after a save (nothing on cancel/delete).
export function BlockDialog({ init, onClose }: { init: DialogInit; onClose: (savedCategory?: string | null) => void }) {
  const { tz, cats, catOf, bump, toast, fail } = useApp();
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => { titleRef.current?.focus(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const editing = !!init.block;
  const s = f.start && f.date ? localInstant(f.date, f.start, tz) : null;
  let e = f.end && f.date ? localInstant(f.date, f.end, tz) : null;
  const nextDay = !!(s && e && e <= s);
  if (nextDay && e) e = localInstant(addDays(f.date, 1), f.end, tz);
  const len = s && e ? minsBetween(s, e) : 0;
  const err = !s || !e ? 'Pick a start and an end time.' : len > 24 * 60 ? 'A block can be at most 24 hours.' : len < 1 ? 'The block is too short.' : '';

  const row = (kind: Kind) => ({ kind, category_id: f.category_id, title: f.title.trim(), start_at: s!.toISOString(), end_at: e!.toISOString() });

  async function save(ev?: React.FormEvent) {
    ev?.preventDefault();
    if (err || busy) return;
    setBusy(true);
    try {
      if (init.block) await api.updateBlock(init.block.id, row(f.kind));
      else await api.addBlocks([row(f.kind)]);
      bump(); onClose(f.category_id);
    } catch (x) { fail(x); setBusy(false); }
  }
  async function doneAsPlanned() {
    if (err || busy) return;
    setBusy(true);
    try { await api.addBlocks([row('actual')]); bump(); onClose(f.category_id); toast({ title: 'Logged as planned', body: f.title || catOf(f.category_id).name }); }
    catch (x) { fail(x); setBusy(false); }
  }
  async function remove() {
    const b = init.block;
    if (!b || busy) return;
    setBusy(true);
    try {
      await api.deleteBlock(b.id); bump(); onClose();
      toast({ title: 'Block deleted', body: b.title || catOf(b.category_id).name, actions: [{ label: 'Undo', run: () => { api.addBlocks([{ kind: b.kind, category_id: b.category_id, title: b.title, start_at: b.start_at, end_at: b.end_at }]).then(bump).catch(fail); } }] });
    } catch (x) { fail(x); setBusy(false); }
  }

  const title = editing ? (f.kind === 'plan' ? 'Edit planned block' : 'Edit logged block') : f.kind === 'plan' ? 'Plan a block' : 'Log what I did';
  const catChoices = f.category_id && !cats.some((c) => c.id === f.category_id) ? [catOf(f.category_id), ...cats] : cats;

  return (
    <div className="overlay" onMouseDown={(x) => x.target === x.currentTarget && onClose()}>
      <form className="card dialog" onSubmit={save} noValidate>
        <h2>{title}</h2>
        <div className="segmented" role="group" aria-label="Type">
          {(['plan', 'actual'] as Kind[]).map((k) => (
            <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{k === 'plan' ? 'Plan' : 'Actual'}</button>
          ))}
        </div>
        <label className="f" htmlFor="b-cat">Category</label>
        <select id="b-cat" value={f.category_id ?? ''} onChange={(x) => setF({ ...f, category_id: x.target.value || null })}>
          {catChoices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="f" htmlFor="b-title">What (optional)</label>
        <input id="b-title" ref={titleRef} maxLength={120} value={f.title} placeholder="e.g. DSA: graphs, Japa, school pickup" onChange={(x) => setF({ ...f, title: x.target.value })} />
        <div className="three">
          <div><label className="f" htmlFor="b-date">Date</label><input id="b-date" type="date" value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} /></div>
          <div><label className="f" htmlFor="b-s">Start</label><input id="b-s" type="time" step={300} value={f.start} onChange={(x) => setF({ ...f, start: x.target.value })} /></div>
          <div><label className="f" htmlFor="b-e">End</label><input id="b-e" type="time" step={300} value={f.end} onChange={(x) => setF({ ...f, end: x.target.value })} /></div>
        </div>
        <p className={err ? 'err' : 'mute sm'} style={{ minHeight: 20, margin: '8px 0 0' }}>
          {err || `${dur(len)}${nextDay ? ' · ends the next day' : ''}`}
        </p>
        <div className="acts">
          <button type="submit" className="pri" disabled={!!err || busy}>Save</button>
          {editing && init.kind === 'plan' && <button type="button" onClick={doneAsPlanned} disabled={!!err || busy}>Done as planned</button>}
          {editing && <button type="button" className="ghost danger" onClick={remove} disabled={busy}>Delete</button>}
          <button type="button" className="ghost sp" onClick={() => onClose()}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
