import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { BlockDialog, type DialogInit } from './components/BlockDialog';
import { Toasts } from './components/Toasts';
import { DEMO_EMAIL } from './lib/demo';
import { isConfigured, isDemo, supabase } from './lib/supabase';
import { browserTz, hm, todayIn } from './lib/time';
import { useReminders } from './reminders';
import { AppProvider, useApp, useToasts } from './state';
import Insights from './views/Insights';
import Setup from './views/Setup';
import Tasks from './views/Tasks';
import Today from './views/Today';

type View = 'today' | 'tasks' | 'insights' | 'setup';
// Routes: #today (the current day), #today/YYYY-MM-DD (a specific day), #tasks, #insights, #setup.
const isDateKey = (d: string | undefined): d is string =>
  !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const readRoute = (): { view: View; date?: string } => {
  const [v, d] = location.hash.slice(1).split('/');
  if (v === 'tasks' || v === 'insights' || v === 'setup') return { view: v };
  return { view: 'today', date: v === 'today' && isDateKey(d) ? d : undefined };
};

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const { toasts, toast, dismiss } = useToasts();

  useEffect(() => {
    if (isDemo) { setSession({ user: { id: 'demo-user', email: DEMO_EMAIL } } as Session); return; }
    if (!isConfigured) { setSession(null); return; }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <>
      {!isConfigured ? <NotConfigured /> : session === undefined ? <div className="center mute">Loading…</div> : !session ? <Login /> : (
        <AppProvider session={session} toast={toast}><Shell /></AppProvider>
      )}
      <Toasts toasts={toasts} dismiss={dismiss} />
    </>
  );
}

function Shell() {
  const { tz, saveProfile, cats } = useApp();
  const [view, setView] = useState<View>(() => readRoute().view);
  const [date, setDate] = useState(() => readRoute().date ?? todayIn(tz));
  const [dlg, setDlg] = useState<DialogInit | null>(null);
  useEffect(() => {
    const on = () => {
      const r = readRoute();
      setView(r.view);
      if (r.date) setDate(r.date);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  // Keep the viewed day in the URL so a reload (or a bookmark) opens the same day.
  useEffect(() => {
    if (view !== 'today') return;
    const want = date === todayIn(tz) ? '#today' : `#today/${date}`;
    if (location.hash !== want) history.replaceState(null, '', want);
  }, [view, date, tz]);
  // Follow midnight: if you were looking at "today", move to the new today.
  useEffect(() => {
    let last = todayIn(tz);
    const t = setInterval(() => {
      const now = todayIn(tz);
      if (now !== last) { const prev = last; last = now; setDate((d) => (d === prev ? now : d)); }
    }, 30000);
    return () => clearInterval(t);
  }, [tz]);

  const go = (v: 'today', d?: string) => { if (d) setDate(d); location.hash = `#${v}`; };
  useReminders(go, (d, s, e) => setDlg({ kind: 'actual', date: d, start: hm(s), end: hm(e), category_id: cats.find((c) => !c.is_protected)?.id ?? null, title: '' }));

  const dev = browserTz();
  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand"><img src="/icon.svg" alt="" width={22} height={22} />Daybook{isDemo && <span className="demo-pill">Demo data</span>}</div>
          <nav className="tabs">
            {(['today', 'tasks', 'insights', 'setup'] as View[]).map((v) => (
              <a key={v} href={`#${v}`} aria-current={view === v ? 'page' : undefined}>{v[0].toUpperCase() + v.slice(1)}</a>
            ))}
          </nav>
        </div>
      </header>
      {dev !== tz && (
        <div className="tzbar wrap sm">
          Times are shown in <b>{tz}</b>. This device is in <b>{dev}</b>.
          <button className="link" onClick={() => saveProfile({ time_zone: dev })}>Switch to {dev}</button>
        </div>
      )}
      {view === 'today' && <Today date={date} setDate={setDate} />}
      {view === 'tasks' && <Tasks />}
      {view === 'insights' && <Insights />}
      {view === 'setup' && <Setup />}
      {dlg && <BlockDialog init={dlg} onClose={() => setDlg(null)} />}
    </>
  );
}

function Login() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const signIn = async () => {
    setBusy(true); setErr('');
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
    if (error) { setErr(error.message); setBusy(false); }
  };
  return (
    <div className="center">
      <div className="card narrow login">
        <img src="/icon.svg" alt="" width={56} height={56} />
        <h1>Daybook</h1>
        <p className="mute">Plan your day, log what really happened, reflect before sleep, and see where your time goes.</p>
        <button className="google" onClick={signIn} disabled={busy}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
          {busy ? 'Opening Google…' : 'Continue with Google'}
        </button>
        {err && <p className="err sm">{err}</p>}
      </div>
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="center">
      <div className="card narrow">
        <h2>Connect Supabase first</h2>
        <p className="mute">Copy <code>.env.example</code> to <code>.env.local</code>, add your Supabase URL and anon key, then restart <code>npm run dev</code>. The README has the full setup.</p>
      </div>
    </div>
  );
}
