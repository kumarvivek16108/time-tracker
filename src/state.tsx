import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { api } from './lib/api';
import { DB_SCHEMA, isDemo, supabase } from './lib/supabase';
import { browserTz } from './lib/time';
import type { Category, Profile, Running } from './lib/types';

export interface ToastAction { label: string; run: () => void }
export interface Toast { id: number; title: string; body?: string; actions?: ToastAction[]; sticky?: boolean }

interface AppState {
  uid: string;
  email: string;
  profile: Profile;
  tz: string;
  cats: Category[];          // active (not archived), in order
  allCats: Map<string, Category>;
  catOf: (id: string | null) => Category;
  running: Running | null;
  version: number;           // bumps on any data change (own or realtime) → views refetch
  bump: () => void;
  saveProfile: (patch: Partial<Profile>) => Promise<void>;
  reloadCats: () => Promise<void>;
  setRunning: (r: Running | null) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  fail: (e: unknown) => void;
}

const Ctx = createContext<AppState | null>(null);
export const useApp = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
};

const NONE: Category = { id: 'none', name: 'Uncategorised', color: '#8e8e93', is_protected: false, sort_order: 999, archived: false };

/** Toast list lives outside the data context so toasts work on the loading screen too. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const n = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++n.current;
    setToasts((all) => [...all.slice(-3), { ...t, id }]);
    if (!t.sticky) setTimeout(() => dismiss(id), 6000);
  }, [dismiss]);
  return { toasts, toast, dismiss };
}

export function AppProvider({ session, toast, children }: { session: Session; toast: AppState['toast']; children: ReactNode }) {
  const uid = session.user.id;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [running, setRunning] = useState<Running | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const fail = useCallback((e: unknown) => toast({ title: 'Something went wrong', body: e instanceof Error ? e.message : String(e) }), [toast]);

  const reloadCats = useCallback(async () => setCats(await api.categories()), []);

  // Initial load. The DB trigger creates the profile; on a very first sign-in it can lag a moment.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        // First open in Daybook creates settings + starter categories; later opens just read them.
        const p = await api.ensureSetup(browserTz()).catch((e: Error) => {
          throw new Error(/schema|ensure_setup|does not exist|not found/i.test(e.message)
            ? `${e.message}. Run supabase/migrations/0001_init.sql and add “daybook” to Exposed schemas (Project Settings → Data API).`
            : e.message);
        });
        const [c, r] = await Promise.all([api.categories(), api.running()]);
        if (!live) return;
        setProfile(p); setCats(c); setRunning(r);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { live = false; };
  }, [uid]);

  // Realtime: changes from another device (or tab) refresh this one.
  useEffect(() => {
    // Demo mode imitates realtime: every write echoes back as a refresh, like Supabase does.
    if (isDemo) { const on = () => bump(); addEventListener('daybook:demo-change', on); return () => removeEventListener('daybook:demo-change', on); }
    const ch = supabase.channel(`daybook-${uid}`);
    const filter = `user_id=eq.${uid}`, schema = DB_SCHEMA;
    ch.on('postgres_changes', { event: '*', schema, table: 'blocks', filter }, bump)
      .on('postgres_changes', { event: '*', schema, table: 'reflections', filter }, bump)
      .on('postgres_changes', { event: '*', schema, table: 'categories', filter }, () => { reloadCats(); bump(); })
      .on('postgres_changes', { event: '*', schema, table: 'running_timers', filter }, () => api.running().then(setRunning).catch(() => {}))
      .on('postgres_changes', { event: 'UPDATE', schema, table: 'settings', filter: `id=eq.${uid}` }, (p) => setProfile(p.new as Profile))
      .subscribe();
    // Tasks on their own channel: until migration 0003 runs the table doesn't exist, and that must not break the channel above.
    const tch = supabase.channel(`daybook-tasks-${uid}`)
      .on('postgres_changes', { event: '*', schema, table: 'tasks', filter }, bump)
      .subscribe();
    // Coming back to the tab after sleep: refetch in case realtime missed something.
    const onVis = () => { if (!document.hidden) { bump(); api.running().then(setRunning).catch(() => {}); } };
    document.addEventListener('visibilitychange', onVis);
    return () => { supabase.removeChannel(ch); supabase.removeChannel(tch); document.removeEventListener('visibilitychange', onVis); };
  }, [uid, bump, reloadCats]);

  const saveProfile = useCallback(async (patch: Partial<Profile>) => {
    setProfile((p) => (p ? { ...p, ...patch } : p));
    try { setProfile(await api.updateProfile(uid, patch)); } catch (e) { fail(e); }
  }, [uid, fail]);

  const value = useMemo<AppState | null>(() => {
    if (!profile) return null;
    const allCats = new Map(cats.map((c) => [c.id, c]));
    return {
      uid, email: session.user.email ?? '', profile, tz: profile.time_zone || browserTz(),
      cats: cats.filter((c) => !c.archived), allCats,
      catOf: (id) => (id && allCats.get(id)) || NONE,
      running, version, bump, saveProfile, reloadCats, setRunning, toast, fail,
    };
  }, [uid, session, profile, cats, running, version, bump, saveProfile, reloadCats, toast, fail]);

  if (error) return <div className="center"><div className="card narrow"><h2>Could not load Daybook</h2><p className="mute">{error}</p><button onClick={() => supabase.auth.signOut()}>Sign out</button></div></div>;
  if (!value) return <div className="center mute">Loading your day…</div>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Fetch something and refetch whenever the deps or the shared data version change. */
export function useData<T>(load: () => Promise<T>, deps: unknown[]): { data: T | undefined; loading: boolean } {
  const { version, fail } = useApp();
  const [state, setState] = useState<{ data: T | undefined; loading: boolean }>({ data: undefined, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    load().then((data) => live && setState({ data, loading: false })).catch((e) => { if (live) { setState((s) => ({ ...s, loading: false })); fail(e); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);
  return state;
}

/** Current time, re-rendering every `ms`. */
export function useNow(ms: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
