import { addDays, clipToDay, dayWindow, fmtDay, fmtTime } from './time';
import type { Block, Category, Reflection } from './types';

type Cell = string | number;

const csvCell = (v: Cell) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCSV = (rows: Cell[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

/** Tab-separated text: pastes straight into Google Sheets / Excel as columns. */
export const toTSV = (rows: Cell[][]) =>
  rows.map((r) => r.map((v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');

export function downloadText(filename: string, text: string, mime: string) {
  const blob = new Blob([mime === 'text/csv' ? '﻿' + text : text], { type: `${mime};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const BLOCK_HEADER = [
  'Date', 'Weekday', 'Type', 'Category', 'Protected', 'Title', 'Start', 'End', 'Minutes', 'Hours', 'Start (UTC)', 'End (UTC)', 'Time zone',
];

/**
 * One row per block per local day. A block that crosses midnight (sleep) is split
 * so that summing Minutes by Date in a sheet gives correct daily totals.
 */
export function blockRows(blocks: Block[], from: string, to: string, tz: string, cats: Map<string, Category>, includePlan: boolean): Cell[][] {
  const rows: Cell[][] = [BLOCK_HEADER];
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const [ws, we] = dayWindow(k, tz);
    for (const b of clipToDay(blocks, ws, we)) {
      if (b.kind === 'plan' && !includePlan) continue;
      const c = b.category_id ? cats.get(b.category_id) : undefined;
      const s = new Date(ws.getTime() + b.s * 60000), e = new Date(ws.getTime() + b.e * 60000);
      const mins = Math.round(b.e - b.s);
      rows.push([
        k, fmtDay(k, { weekday: 'short' }), b.kind === 'plan' ? 'Planned' : 'Actual', c?.name ?? 'Uncategorised', c?.is_protected ? 'Yes' : 'No',
        b.title, fmtTime(s, tz), e.getTime() === we.getTime() ? '24:00' : fmtTime(e, tz), mins, (mins / 60).toFixed(2),
        s.toISOString(), e.toISOString(), tz,
      ]);
    }
  }
  return rows;
}

export function reflectionRows(rs: Reflection[]): Cell[][] {
  return [
    ['Date', 'Weekday', 'Rating (1-5)', 'What went well', 'Where time leaked', "What I'll change tomorrow"],
    ...[...rs].sort((a, b) => a.day.localeCompare(b.day)).map((r) => [r.day, fmtDay(r.day, { weekday: 'short' }), r.rating ?? '', r.went_well, r.time_leaks, r.change_tomorrow]),
  ];
}
