import { useEffect, useRef, useState } from 'react';
import { Info } from '../components/Info';
import { api } from '../lib/api';
import type { Task, TaskStatus } from '../lib/types';
import { useApp } from '../state';

const NEXT: Record<TaskStatus, TaskStatus> = { todo: 'doing', doing: 'done', done: 'todo' };
const LABEL: Record<TaskStatus, string> = { todo: 'To do', doing: 'In progress', done: 'Done' };
const ORDER: TaskStatus[] = ['doing', 'todo', 'done'];

function StatusIcon({ s }: { s: TaskStatus }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" fill={s === 'done' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" />
      {s === 'doing' && <path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor" />}
      {s === 'done' && <path d="m5 8.2 2 2 4-4.2" fill="none" stroke="var(--panel)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

export default function Tasks() {
  const { version, bump, toast, fail } = useApp();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [missing, setMissing] = useState('');
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.tasks().then((t) => { if (live) { setTasks(t); setMissing(''); } }).catch((e: Error) => {
      if (!live) return;
      // Most likely the tasks table isn't there yet (migration 0003 not run).
      if (/tasks|schema|does not exist|not find/i.test(e.message)) setMissing(e.message); else fail(e);
      setTasks((t) => t ?? []);
    });
    return () => { live = false; };
  }, [version, fail]);

  const patch = (id: string, p: Partial<Task>) => setTasks((ts) => ts && ts.map((t) => (t.id === id ? { ...t, ...p } : t)));

  async function add(titles: string[]) {
    const rows = titles.map((t) => t.trim().slice(0, 200)).filter(Boolean).map((title) => ({ title, status: 'todo' as const }));
    if (!rows.length) return;
    setText('');
    try { const added = await api.addTasks(rows); setTasks((ts) => [...(ts ?? []).filter((t) => !added.some((a) => a.id === t.id)), ...added]); bump(); }
    catch (e) { setText(titles.join('\n')); fail(e); }
  }
  async function setStatus(t: Task, status: TaskStatus) {
    patch(t.id, { status });
    try { await api.updateTask(t.id, { status }); } catch (e) { patch(t.id, { status: t.status }); fail(e); }
  }
  async function rename(t: Task, title: string) {
    setEditing(null);
    title = title.trim().slice(0, 200);
    if (!title || title === t.title) return;
    patch(t.id, { title });
    try { await api.updateTask(t.id, { title }); } catch (e) { patch(t.id, { title: t.title }); fail(e); }
  }
  async function remove(gone: Task[]) {
    const ids = gone.map((t) => t.id);
    setTasks((ts) => ts && ts.filter((t) => !ids.includes(t.id)));
    try {
      await api.deleteTasks(ids); bump();
      toast({
        title: gone.length > 1 ? `${gone.length} tasks deleted` : 'Task deleted', body: gone.length > 1 ? undefined : gone[0].title,
        actions: [{ label: 'Undo', run: () => { api.addTasks(gone.map(({ title, status }) => ({ title, status }))).then(bump).catch(fail); } }],
      });
    } catch (e) { bump(); fail(e); }
  }

  const all = tasks ?? [];
  const done = all.filter((t) => t.status === 'done');
  return (
    <main className="wrap">
      <h1 className="pt">Tasks</h1>
      <section className="card tasks">
        <h2>Things to do<Info text="Jot down everything on your mind, so nothing is forgotten when you plan the day. Type a task and press Enter. Paste several lines to add several tasks. Click a task's circle to move it through To do → In progress → Done; double-click its text to edit it." /></h2>
        {missing ? (
          <p className="restore sm" style={{ marginTop: 12 }}>
            Tasks need a one-time database update: run <code>supabase/migrations/0003_tasks.sql</code> in the Supabase SQL editor, then reload this page.
          </p>
        ) : (
          <input value={text} maxLength={2000} placeholder="Add a task and press Enter, e.g. Revise LRU cache design" style={{ marginTop: 12 }} disabled={!tasks}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add([text]); } }}
            onPaste={(e) => {
              const lines = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ xX]?\])\s*/, '')).filter((l) => l.trim());
              if (lines.length > 1) { e.preventDefault(); add(lines); }
            }} />
        )}
        {tasks && !missing && !all.length && <p className="mute" style={{ marginTop: 14 }}>Nothing here yet. Empty your head: add every task you can think of.</p>}
        {ORDER.map((st) => {
          const list = all.filter((t) => t.status === st);
          if (!list.length) return null;
          return (
            <div key={st} className="tk-grp">
              <div className="tk-h">
                <span>{LABEL[st]} <span className="mute">{list.length}</span></span>
                {st === 'done' && <button className="link sm" onClick={() => remove(done)}>Clear done</button>}
              </div>
              <div className="tk-list">
                {list.map((t) => (
                  <span key={t.id} className={`tk st-${t.status}`}>
                    <button className="tk-st" title={`${LABEL[t.status]}. Click to mark ${LABEL[NEXT[t.status]].toLowerCase()}`} aria-label={`${t.title}: ${LABEL[t.status]}. Mark ${LABEL[NEXT[t.status]]}`}
                      onClick={() => setStatus(t, NEXT[t.status])}><StatusIcon s={t.status} /></button>
                    {editing === t.id
                      ? <EditTitle value={t.title} onDone={(v) => rename(t, v)} onCancel={() => setEditing(null)} />
                      : <span className="tk-t" title="Double-click to edit" onDoubleClick={() => setEditing(t.id)}>{t.title}</span>}
                    <button className="tk-x" aria-label={`Delete ${t.title}`} title="Delete" onClick={() => remove([t])}>×</button>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </section>
    </main>
  );
}

function EditTitle({ value, onDone, onCancel }: { value: string; onDone: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const end = (save: boolean) => { if (finished.current) return; finished.current = true; if (save) onDone(v); else onCancel(); };
  return (
    <input ref={ref} className="tk-in" value={v} maxLength={200} size={Math.max(8, v.length)} aria-label="Task"
      onChange={(e) => setV(e.target.value)} onBlur={() => end(true)}
      onKeyDown={(e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }} />
  );
}
