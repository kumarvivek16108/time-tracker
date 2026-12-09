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
          <p className="mute sm">Signed in as {email}. Your data is stored in your Supabase project and only you can read it.</p>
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

function Categories() {
  const { cats, reloadCats, bump, fail } = useApp();
  const update = async (c: Category, patch: Partial<Category>) => { try { await api.updateCategory(c.id, patch); await reloadCats(); bump(); } catch (e) { fail(e); } };
  const move = async (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= cats.length) return;
    try { await Promise.all([api.updateCategory(cats[i].id, { sort_order: cats[j].sort_order || j }), api.updateCategory(cats[j].id, { sort_order: cats[i].sort_order || i })]); await reloadCats(); } catch (e) { fail(e); }
  };
  const add = async () => {
    try {
      const hue = ['#ff9500', '#007aff', '#34c759', '#af52de', '#ff2d55', '#5ac8fa', '#ffcc00', '#5856d6'][cats.length % 8];
      await api.addCategory({ name: 'New category', color: hue, sort_order: Math.max(0, ...cats.map((c) => c.sort_order)) + 1 });
      await reloadCats();
    } catch (e) { fail(e); }
  };
  return (
    <section className="card">
      <h2>Categories<Info text="Protected categories are your non-negotiables (sādhana, sleep, family). Insights track whether they were kept. Deleting a category hides it but keeps your history." /></h2>
      {cats.map((c, i) => (
        <div className="crow" key={c.id}>
          <input type="color" aria-label={`Colour of ${c.name}`} defaultValue={c.color} onBlur={(e) => e.target.value !== c.color && update(c, { color: e.target.value })} />
          <input aria-label="Name" defaultValue={c.name} maxLength={40} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.name) update(c, { name: v }); else e.target.value = c.name; }} />
          <label><input type="checkbox" checked={c.is_protected} onChange={(e) => update(c, { is_protected: e.target.checked })} />Protected</label>
          <div className="ord">
            <button className="ghost" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button className="ghost" aria-label={`Move ${c.name} down`} disabled={i === cats.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button className="ghost danger" onClick={() => confirm(`Delete “${c.name}”? Past blocks keep it; it disappears from new choices.`) && update(c, { archived: true })}>Delete</button>
          </div>
        </div>
      ))}
      <button style={{ marginTop: 8 }} onClick={add}>+ Add category</button>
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
