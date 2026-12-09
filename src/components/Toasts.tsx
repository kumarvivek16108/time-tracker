import type { Toast } from '../state';

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          <b>{t.title}</b>
          {t.body && <div className="sm">{t.body}</div>}
          {(t.actions?.length || t.sticky) && (
            <div className="acts">
              {t.actions?.map((a, i) => (
                <button key={a.label} className={i === 0 ? 'pri' : ''} onClick={() => { a.run(); dismiss(t.id); }}>{a.label}</button>
              ))}
              <button onClick={() => dismiss(t.id)}>Dismiss</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
