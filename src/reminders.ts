import { useEffect, useRef } from 'react';
import { api } from './lib/api';
import { clipToDay, dayWindow, dur, hm, minsBetween, todayIn } from './lib/time';
import type { DayBlock, Reflection } from './lib/types';
import { useApp, useData, useNow } from './state';

let audio: AudioContext | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { try { audio ??= new AudioContext(); } catch { /* no audio */ } }, { once: true });
}
function beep() {
  try {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 660;
    g.gain.setValueAtTime(0.12, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.4);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.4);
  } catch { /* ignore */ }
}

/**
 * In-app reminders while Daybook is open: a planned block starting, untracked time,
 * and the evening reflection. Also shows a system notification when the tab is hidden
 * and the user allowed notifications.
 */
export function useReminders(go: (view: 'today', date?: string) => void, openLog: (date: string, s: number, e: number) => void) {
  const { uid, tz, profile, running, setRunning, toast, catOf, fail } = useApp();
  const now = useNow(20000);
  const day = todayIn(tz, now);
  const [ws, we] = dayWindow(day, tz);
  const { data: blocks, loading: l1 } = useData(() => api.blocks(ws, we), [ws.getTime()]);
  const { data: refl, loading: l2 } = useData<Reflection | null>(() => api.reflections(day, day).then((r) => r[0] ?? null), [day]);
  const fired = useRef(new Set<string>());

  useEffect(() => {
    if (l1 || l2 || !blocks) return; // wait for today's data before judging anything
    const n = minsBetween(ws, now);
    const d: DayBlock[] = clipToDay(blocks, ws, we);
    const fire = (id: string, title: string, body: string, actions: { label: string; run: () => void }[]) => {
      if (fired.current.has(id)) return;
      fired.current.add(id);
      toast({ title, body, actions, sticky: true });
      beep();
      try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) new Notification(title, { body, icon: '/icon.svg' }); } catch { /* ignore */ }
    };

    if (profile.remind_blocks) {
      for (const b of d) {
        if (b.kind !== 'plan' || n < b.s || n >= b.s + 3) continue;
        if (running && running.category_id === b.category_id) continue;
        const name = b.title ? `${catOf(b.category_id).name}: ${b.title}` : catOf(b.category_id).name;
        fire(`p:${b.id}:${b.start_at}`, `Planned now: ${name}`, `${hm(b.s)}–${hm(b.e)}`, running
          ? [{ label: 'Open Today', run: () => go('today', day) }]
          : [{ label: 'Start timer', run: () => {
              const r = { category_id: b.category_id, title: b.title, started_at: new Date().toISOString() };
              setRunning(r); api.startRunning(uid, r).catch(fail); go('today', day);
            } }]);
      }
    }

    const st = profile.day_start_hour * 60;
    if (profile.nudge_untracked && !running && n >= st) {
      const last = d.filter((b) => b.kind === 'actual' && b.s <= n).reduce((m, b) => Math.max(m, b.e), st);
      const gap = n - last;
      if (gap >= profile.nudge_minutes) {
        fire(`n:${day}:${Math.floor(n / profile.nudge_minutes)}`, `${dur(gap)} not logged`, `What have you been doing since ${hm(last)}?`, [
          { label: 'Log it', run: () => openLog(day, last, Math.floor(n)) },
        ]);
      }
    }

    const [rh, rm] = profile.reflect_at.split(':').map(Number);
    const hasRefl = !!(refl && (refl.went_well || refl.time_leaks || refl.change_tomorrow));
    if (n >= rh * 60 + rm && !hasRefl) {
      fire(`r:${day}`, 'Time for your evening reflection', 'Look at Plan vs Actual and write what to change tomorrow.', [
        { label: 'Reflect now', run: () => { go('today', day); setTimeout(() => document.getElementById('r-went_well')?.focus(), 200); } },
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, blocks, refl, running, profile, l1, l2]);
}
