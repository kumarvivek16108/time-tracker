import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** A small ⓘ button that shows its text in a tooltip on hover, focus or tap. */
export function Info({ text }: { text: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(280, window.innerWidth - 24);
    const x = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), window.innerWidth - w - 12);
    const below = r.bottom + 8;
    setPos({ x, y: below + 90 > window.innerHeight ? r.top - 8 - 80 : below });
  };
  const hide = () => setPos(null);

  useEffect(() => {
    if (!pos) return;
    const off = (e: Event) => { if (!btn.current?.contains(e.target as Node)) hide(); };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    document.addEventListener('pointerdown', off);
    window.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', off); window.removeEventListener('scroll', hide, true); document.removeEventListener('keydown', key); };
  }, [pos]);

  return (
    <>
      <button ref={btn} type="button" className="info" aria-label={text} aria-expanded={!!pos}
        onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={() => (pos ? hide() : show())}>
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="8" cy="4.9" r=".95" fill="currentColor" />
          <path d="M8 7.2v4.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {pos && createPortal(<div className="tip" role="tooltip" style={{ left: pos.x, top: pos.y }}>{text}</div>, document.body)}
    </>
  );
}
