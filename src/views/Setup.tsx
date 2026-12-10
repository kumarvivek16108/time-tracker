import { useState } from 'react';
import { Info } from '../components/Info';
import { api } from '../lib/api';
import { blockRows, downloadText, reflectionRows, toCSV, toTSV } from '../lib/csv';
import { supabase } from '../lib/supabase';
import { addDays, allTimeZones, browserTz, dayWindow, dur, todayIn } from '../lib/time';
import type { Category } from '../lib/types';
import { useApp } from '../state';

export default function Setup() {
  const { profile, saveProfile, tz, email } = useApp();
  const tzs = allTimeZones();
  const dev = browserTz();
  const tmplMins = profile.template.reduce((n, t) => {
    const [sh, sm] = t.start.split(':').map(Number), [eh, em] = t.end.split(':').map(Number);
    let d = eh * 60 + em - (sh * 60 + sm); if (d <= 0) d += 1440; return n + d;
  }, 0);

  return (
    <main className="wrap">
      <h1 className="pt">Setup</h1>
      <div className="st2">
        <Categories />

        <section className="card">
          <h2>Day, time zone and reminders<Info text="All times are saved as exact moments (UTC) and shown in the time zone you pick here. Reminders appear while Daybook is open in a browser tab." /></h2>
          <div className="frm">
            <div>
              <label className="f" htmlFor="o-tz">Time zone</label>
              <select id="o-tz" value={tz} onChange={(e) => saveProfile({ time_zone: e.target.value })}>
                {!tzs.includes(tz) && <option value={tz}>{tz}</option>}
                {tzs.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
              </select>
              {dev !== tz && <p className="sm mute" style={{ margin: '6px 0 0' }}>This device is set to {dev}. <button className="link" onClick={() => saveProfile({ time_zone: dev })}>Use it</button></p>}
            </div>
            <div><label className="f" htmlFor="o-start">Day starts at</label>
              <select id="o-start" value={profile.day_start_hour} onChange={(e) => saveProfile({ day_start_hour: +e.target.value })}>
                {[0, 3, 4, 5, 6, 7, 8].map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
              </select></div>
            <div><label className="f" htmlFor="o-refl">Reflection reminder</label>
              <input id="o-refl" type="time" defaultValue={profile.reflect_at} onBlur={(e) => e.target.value && e.target.value !== profile.reflect_at && saveProfile({ reflect_at: e.target.value })} /></div>
            <div><label className="f" htmlFor="o-nudge">Nudge when nothing is logged for</label>
              <select id="o-nudge" value={profile.nudge_minutes} onChange={(e) => saveProfile({ nudge_minutes: +e.target.value })}>
                {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{dur(m)}</option>)}
              </select></div>
          </div>
          <label className="chk"><input type="checkbox" checked={profile.remind_blocks} onChange={(e) => saveProfile({ remind_blocks: e.target.checked })} /> Remind me when a planned block starts</label>
          <label className="chk"><input type="checkbox" checked={profile.nudge_untracked} onChange={(e) => saveProfile({ nudge_untracked: e.target.checked })} /> Nudge me to log untracked time</label>
          <NotifButton />
        </section>

        <Exports />

        <section className="card">
          <h2>Template</h2>
          <p className="mute sm">{profile.template.length ? `Your template has ${profile.template.length} blocks (${dur(tmplMins)} planned). Apply it from Today with “Use my template”.` : 'No template yet. Plan a typical day, then tap “Save plan as template” on Today.'}</p>
          {profile.template.length > 0 && <button onClick={() => confirm('Clear your template?') && saveProfile({ template: [] })}>Clear template</button>}
        </section>

        <section className="card">
          <h2>Account</h2>
          <p className="mute sm">Signed in as {email}.</p>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </section>
      </div>
    </main>
  );
}

function NotifButton() {
  const supported = typeof Notification !== 'undefined';
  const [perm, setPerm] = useState(supported ? Notification.permission : 'denied');
  if (!supported) return <p className="mute sm">This browser doesn't support notifications; in-app reminders still work.</p>;
  return (
    <p className="sm" style={{ margin: '8px 0 0' }}>
      {perm === 'granted' ? <span className="mute">System notifications are on (shown when the Daybook tab is in the background).</span>
        : perm === 'denied' ? <span className="mute">Notifications are blocked for this site in your browser settings; in-app reminders still work.</span>
        : <button onClick={() => Notification.requestPermission().then(setPerm)}>Turn on system notifications</button>}
    </p>
  );
}

/** Category names compare ignoring case and extra spaces ("Spiritual" = " spiritual "). */
const nameKey = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase();
const cleanName = (n: string) => n.trim().replace(/\s+/g, ' ');

function Categories() {
  const { cats, allCats, reloadCats, bump, fail, toast } = useApp();
  const [newName, setNewName] = useState('');
  const [restore, setRestore] = useState<Category | null>(null);
  const update = async (c: Category, patch: Partial<Category>) => { try { await api.updateCategory(c.id, patch); await reloadCats(); bump(); } catch (e) { fail(e); } };
  const move = async (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= cats.length) return;
    try { await Promise.all([api.updateCategory(cats[i].id, { sort_order: cats[j].sort_order || j }), api.updateCategory(cats[j].id, { sort_order: cats[i].sort_order || i })]); await reloadCats(); } catch (e) { fail(e); }
  };
  const nextOrder = () => Math.max(0, ...cats.map((c) => c.sort_order)) + 1;
  const sameName = (name: string, except?: string) => [...allCats.values()].find((c) => c.id !== except && nameKey(c.name) === nameKey(name));

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const name = cleanName(newName);
    if (!name) return;
    const twin = sameName(name);
    if (twin && !twin.archived) { toast({ title: `“${twin.name}” already exists`, body: 'Category names must be unique (capital letters don’t count as different).' }); return; }
    if (twin) { setRestore(twin); return; }
    try {
      const palette = ['#af52de', '#ffcc00', '#5ac8fa', '#00c7be', '#ff9500', '#007aff', '#34c759', '#ff2d55', '#5856d6'];
      const used = new Set(cats.map((c) => c.color.toLowerCase()));
      const hue = palette.find((h) => !used.has(h)) ?? palette[cats.length % palette.length];
      await api.addCategory({ name, color: hue, sort_order: nextOrder() });
      setNewName(''); await reloadCats();
    } catch (e) { fail(e); }
  };
  const doRestore = async (c: Category) => {
    await update(c, { archived: false, sort_order: nextOrder() });
    setRestore(null); setNewName('');
    toast({ title: `Restored “${c.name}”`, body: 'Its past time is back together with anything you log from now on.' });
  };
  const rename = (c: Category, input: HTMLInputElement) => {
    const v = cleanName(input.value);
    if (!v || v === c.name) { input.value = c.name; return; }
    const twin = sameName(v, c.id);
    if (twin) {
      input.value = c.name;
      toast({ title: `Can’t rename to “${v}”`, body: twin.archived ? `A deleted category is called “${twin.name}”. Add it below to restore it, or choose another name.` : `“${twin.name}” already exists. Category names must be unique.` });
      return;
    }
    update(c, { name: v });
  };

  return (
    <section className="card">
      <h2>Categories<Info text="Protected categories are your non-negotiables (sādhana, sleep, family). Insights track whether they were kept. Deleting a category hides it but keeps your history; adding the same name again restores it. Names are unique and not case-sensitive." /></h2>
      {cats.map((c, i) => (
        <div className="crow" key={c.id}>
          <input type="color" aria-label={`Colour of ${c.name}`} defaultValue={c.color} onBlur={(e) => e.target.value !== c.color && update(c, { color: e.target.value })} />
          <input aria-label="Name" defaultValue={c.name} maxLength={40} onBlur={(e) => rename(c, e.target)} />
          <label><input type="checkbox" checked={c.is_protected} onChange={(e) => update(c, { is_protected: e.target.checked })} />Protected</label>
          <div className="ord">
            <button className="ghost" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button className="ghost" aria-label={`Move ${c.name} down`} disabled={i === cats.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button className="ghost danger" onClick={() => confirm(`Delete “${c.name}”? Past blocks keep it; it disappears from new choices. Adding the same name later restores it.`) && update(c, { archived: true })}>Delete</button>
          </div>
        </div>
      ))}
      <form className="cadd" onSubmit={add}>
        <input aria-label="New category name" placeholder="New category name" maxLength={40} value={newName} onChange={(e) => { setNewName(e.target.value); setRestore(null); }} />
        <button type="submit" disabled={!newName.trim()}>+ Add category</button>
      </form>
      {restore && (
        <div className="restore sm">
          <span>“{restore.name}” was deleted earlier and still holds its past time. Restore it instead of starting a new one?</span>
          <button onClick={() => doRestore(restore)}>Restore</button>
          <button className="ghost" onClick={() => setRestore(null)}>Cancel</button>
        </div>
      )}
    </section>
  );
}

function Exports() {
  const { uid, tz, allCats, toast, fail } = useApp();
  const t = todayIn(tz);
  const [from, setFrom] = useState(addDays(t, -29));
  const [to, setTo] = useState(t);
  const [withPlan, setWithPlan] = useState(true);
  const [busy, setBusy] = useState(false);
  const bad = !from || !to || from > to;

  async function rows(kind: 'blocks' | 'reflections') {
    if (kind === 'reflections') return reflectionRows(await api.reflections(from, to));
    const [ws] = dayWindow(from, tz), [, we] = dayWindow(to, tz);
    return blockRows(await api.blocks(ws, we), from, to, tz, allCats, withPlan);
  }
  async function run(kind: 'blocks' | 'reflections', how: 'download' | 'copy') {
    if (bad || busy) return;
    setBusy(true);
    try {
      const r = await rows(kind);
      const name = `daybook-${kind === 'blocks' ? 'time' : 'reflections'}-${from}-to-${to}.csv`;
      if (how === 'download') { downloadText(name, toCSV(r), 'text/csv'); toast({ title: 'CSV downloaded', body: `${r.length - 1} rows` }); }
      else { await navigator.clipboard.writeText(toTSV(r)); toast({ title: 'Copied for Google Sheets', body: `${r.length - 1} rows. Click cell A1 in a sheet and paste.` }); }
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function json() {
    setBusy(true);
    try { downloadText(`daybook-backup-${t}.json`, JSON.stringify(await api.exportAll(uid), null, 1), 'application/json'); }
    catch (e) { fail(e); } finally { setBusy(false); }
  }

  return (
    <section className="card">
      <h2>Export<Info text="CSV has one row per block per day (sleep past midnight is split at midnight), so summing Minutes by Date in a sheet gives correct daily totals. “Copy for Google Sheets” copies tab-separated rows you can paste straight into a sheet." /></h2>
      <div className="frm">
        <div><label className="f" htmlFor="x-from">From</label><input id="x-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="f" htmlFor="x-to">To</label><input id="x-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      <label className="chk"><input type="checkbox" checked={withPlan} onChange={(e) => setWithPlan(e.target.checked)} /> Include planned blocks (Type column says Planned or Actual)</label>
      <div className="tools">
        <button className="pri" disabled={bad || busy} onClick={() => run('blocks', 'download')}>Download time log (CSV)</button>
        <button disabled={bad || busy} onClick={() => run('blocks', 'copy')}>Copy for Google Sheets</button>
      </div>
      <div className="tools">
        <button disabled={bad || busy} onClick={() => run('reflections', 'download')}>Download reflections (CSV)</button>
        <button disabled={bad || busy} onClick={() => run('reflections', 'copy')}>Copy reflections for Sheets</button>
      </div>
      <div className="tools"><button className="ghost" disabled={busy} onClick={json}>Download full backup (JSON)</button></div>
    </section>
  );
}
