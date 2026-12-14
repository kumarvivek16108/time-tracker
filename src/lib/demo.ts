/**
 * Demo mode (development only): `npm run demo`.
 * An in-memory stand-in for `api` with ~60 days of generated, realistic data, so Insights can be
 * designed and tested without touching Supabase. Nothing is saved; a reload regenerates the same data.
 */
import type { Block, Category, Profile, Reflection, Running, Task, TemplateBlock } from './types';
import { addDays, browserTz, localInstant, todayIn } from './time';

const DAYS = 60;
const MIN = 60000;

// Deterministic random numbers, so every reload shows the same demo data.
let seed = 20261210;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

const C = { sadhana: 'c1', prep: 'c2', sleep: 'c3', meals: 'c4', family: 'c5', social: 'c6', chores: 'c7', rest: 'c8', distraction: 'c9' };
const starterCategories = (): Category[] => [
  ['c1', 'Sādhana (spiritual)', '#ff9500', true],
  ['c2', 'Interview prep', '#007aff', false],
  ['c3', 'Sleep', '#5856d6', true],
  ['c4', 'Meals & self-care', '#34c759', false],
  ['c5', 'Family & kid', '#ff2d55', true],
  ['c6', 'Relatives & social', '#a2845e', false],
  ['c7', 'Chores & errands', '#8e8e93', false],
  ['c8', 'Rest & leisure', '#30b0c7', false],
  ['c9', 'Distraction', '#ff3b30', false],
].map(([id, name, color, is_protected], i) => ({ id, name, color, is_protected, sort_order: i + 1, archived: false }) as Category);

type Item = [cat: string, title: string, start: string, end: string];
const PREP = ['DSA: arrays & hashing', 'DSA: graphs', 'DSA: dynamic programming', 'System design: caching', 'System design: rate limiter', 'Mock interview', 'Behavioural stories (STAR)', 'Resume & applications', 'Company research', 'LeetCode contest review'];
const weekday = (): Item[] => [
  [C.sadhana, 'Morning practice', '06:00', '07:00'],
  [C.meals, 'Breakfast', '07:00', '07:45'],
  [C.prep, pick(PREP), '08:00', '10:00'],
  [C.prep, pick(PREP), '10:15', '12:30'],
  [C.meals, 'Lunch', '12:30', '13:15'],
  [C.prep, pick(PREP), '13:30', '16:30'],
  [C.chores, 'Errands', '16:30', '17:30'],
  [C.family, 'Time with kid', '17:30', '20:00'],
  [C.meals, 'Dinner', '20:00', '20:45'],
  [C.rest, 'Reading', '21:00', '22:00'],
  [C.sadhana, 'Evening practice', '22:00', '22:30'],
  [C.sleep, 'Sleep', '23:00', '06:00'],
];
const weekend = (): Item[] => [
  [C.sadhana, 'Morning practice', '06:30', '07:30'],
  [C.meals, 'Breakfast', '07:30', '08:30'],
  [C.prep, pick(PREP), '09:00', '12:00'],
  [C.meals, 'Lunch', '12:30', '13:30'],
  [C.family, 'Family outing', '14:00', '17:00'],
  [C.social, pick(['Visit relatives', 'Friends over', 'Call parents']), '17:00', '19:00'],
  [C.chores, 'Groceries & cleaning', '19:00', '20:00'],
  [C.meals, 'Dinner', '20:00', '21:00'],
  [C.rest, 'Movie', '21:00', '22:30'],
  [C.sleep, 'Sleep', '23:30', '06:30'],
];
const LEAKS = ['Phone / Instagram', 'YouTube rabbit hole', 'News & Twitter', 'Long chat with a friend', 'Napped too long'];

let n = 0;
const id = () => `demo-${++n}`;
/** Like a Supabase realtime echo: tell the app something changed, shortly after a write. */
const echo = () => setTimeout(() => dispatchEvent(new Event('daybook:demo-change')), 150);
const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), 60));

function build() {
  const tz = browserTz();
  const categories = starterCategories();
  const blocks: Block[] = [];
  const reflections: Reflection[] = [];
  const add = (kind: Block['kind'], category_id: string, title: string, s: Date, e: Date) =>
    blocks.push({ id: id(), kind, category_id, title, start_at: s.toISOString(), end_at: e.toISOString() });

  const today = todayIn(tz), now = Date.now();
  let cursor = 0;        // end of the last logged block, so actual blocks never overlap
  let lateNight = false; // went to bed late, so the next morning's sādhana suffers
  for (let i = 0; i < DAYS; i++) {
    const day = addDays(today, i - DAYS + 1);
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    const plan = dow === 0 || dow === 6 ? weekend() : weekday();
    const at = (hhmm: string, start?: string) => localInstant(start && hhmm < start ? addDays(day, 1) : day, hhmm, tz);
    // Discipline improves over the two months, with good and bad days.
    const q = Math.min(0.97, Math.max(0.25, 0.55 + 0.3 * (i / DAYS) + between(-0.2, 0.15)));
    const noPlan = rnd() < 0.08, noLog = i < DAYS - 1 && rnd() < 0.05;
    if (!noPlan) for (const [c, t, s, e] of plan) add('plan', c, t, at(s), at(e, s));
    if (noLog) { lateNight = false; continue; }

    let minutesOff = 0, keptAll = true;
    for (const [c, t, s, e] of plan) {
      const ps = at(s).getTime(), pe = at(e, s).getTime();
      let keep = c === C.prep ? 0.35 + 0.6 * q : c === C.sadhana ? (lateNight ? 0.35 : 0.6 + 0.35 * q) : c === C.rest ? 0.7 : 0.92;
      if (c === C.sleep) keep = 1;
      if (rnd() > keep) { if (c === C.sadhana || c === C.family) keptAll = false; minutesOff += (pe - ps) / MIN; continue; }
      let as = Math.max(ps + between(-10, 45 * (1.2 - q)) * MIN, cursor);
      let ae = pe + between(-35, 25) * MIN;
      if (c === C.sleep) {
        as = Math.max(ps + between(-15, 120 * (1.1 - q)) * MIN, cursor);
        ae = pe + between(-10, 50) * MIN;
        lateNight = as - ps > 60 * MIN;
        // Going to bed late usually means scrolling first.
        if (lateNight && as < now && rnd() < 0.7) {
          const s = Math.max(cursor, as - between(30, 75) * MIN);
          if (as - s >= 15 * MIN) { add('actual', C.distraction, pick(LEAKS), new Date(s), new Date(as)); minutesOff += (as - s) / MIN; }
        }
      }
      if (as >= now) break;
      ae = Math.min(ae, now);
      // Lost focus: part of a prep block goes to a distraction.
      if (c === C.prep && rnd() < (1 - q) * 0.9 && ae - as > 60 * MIN) {
        const leak = between(20, 75) * MIN;
        add('actual', C.distraction, pick(LEAKS), new Date(as), new Date(as + leak));
        as += leak; minutesOff += leak / MIN;
      }
      if (ae - as < 10 * MIN) continue;
      add('actual', c, t, new Date(as), new Date(ae));
      cursor = ae;
    }

    if (day !== today && rnd() < 0.7) {
      const score = q - minutesOff / 900 + (keptAll ? 0.1 : -0.15);
      const rating = Math.max(1, Math.min(5, Math.round(1 + score * 4.5)));
      reflections.push({
        day,
        rating: rnd() < 0.9 ? rating : null,
        went_well: rating >= 3 ? pick(['Finished the DSA set on time.', 'Good mock interview, clear answers.', 'Morning practice felt calm.', 'Quality evening with the family.', 'Deep focus for two hours straight.']) : pick(['Kept sādhana despite a slow day.', 'At least had dinner with family.', '']),
        time_leaks: rating <= 3 ? pick(['Phone after lunch.', 'Slept late, so the morning slipped.', 'Too many tabs open during prep.', 'Unplanned errand took two hours.']) : pick(['', 'A little YouTube after dinner.']),
        change_tomorrow: pick(['Phone in another room during prep.', 'In bed by 23:00.', 'Start prep with the hardest problem.', 'Plan the evening before dinner.', '']),
      });
    }
  }

  const profile: Profile = {
    id: 'demo-user', time_zone: tz, day_start_hour: 4, reflect_at: '21:30', nudge_minutes: 60,
    remind_blocks: false, nudge_untracked: false,
    template: weekday().map(([category_id, title, start, end]): TemplateBlock => ({ category_id, title, start, end })),
  };

  const tasks: Task[] = ([
    ['Revise LRU cache design', 'doing'], ['Book dentist appointment', 'todo'], ['Call bank about card', 'todo'],
    ['Finish graphs problem set', 'todo'], ['Buy gift for kid', 'todo'], ['Update resume', 'done'],
  ] as const).map(([title, status], i) => ({ id: id(), title, status, created_at: new Date(now - (10 - i) * 3600000).toISOString() }));

  return { tz, categories, blocks, reflections, tasks, profile, running: null as Running | null };
}
let store: ReturnType<typeof build> | null = null;
/** Generated on first use, so production bundles can drop this module entirely. */
const db = () => (store ??= build());

export const DEMO_EMAIL = 'demo@daybook.local';

export const demoApi = {
  async ensureSetup(_tz: string) { return delay(db().profile); },
  async profile(_uid: string) { return delay(db().profile); },
  async updateProfile(_uid: string, patch: Partial<Profile>) { const d = db(); d.profile = { ...d.profile, ...patch }; return delay(d.profile); },

  async categories() { return delay(db().categories); },
  async addCategory(c: Partial<Category>) {
    const { categories } = db();
    const row = { id: id(), name: '', color: '#8e8e93', is_protected: false, sort_order: categories.length + 1, archived: false, ...c } as Category;
    categories.push(row); return delay(row);
  },
  async updateCategory(cid: string, patch: Partial<Category>) { Object.assign(db().categories.find((c) => c.id === cid) ?? {}, patch); },

  async blocks(from: Date, to: Date) {
    const f = from.toISOString(), t = to.toISOString();
    return delay(db().blocks.filter((b) => b.start_at < t && b.end_at > f).sort((a, b) => a.start_at.localeCompare(b.start_at)));
  },
  async addBlocks(rows: Omit<Block, 'id'>[]) { const out = rows.map((r) => ({ ...r, id: id() })); db().blocks.push(...out); return delay(out); },
  async updateBlock(bid: string, patch: Partial<Omit<Block, 'id'>>) { Object.assign(db().blocks.find((b) => b.id === bid) ?? {}, patch); },
  async deleteBlocks(ids: string[]) { const d = db(); d.blocks = d.blocks.filter((b) => !ids.includes(b.id)); },
  async deleteBlock(bid: string) { const { blocks } = db(); const i = blocks.findIndex((b) => b.id === bid); if (i >= 0) blocks.splice(i, 1); },

  async reflections(fromDay: string, toDay: string) {
    return delay(db().reflections.filter((r) => r.day >= fromDay && r.day <= toDay).sort((a, b) => b.day.localeCompare(a.day)));
  },
  async saveReflection(_uid: string, r: Reflection) {
    const { reflections } = db();
    const i = reflections.findIndex((x) => x.day === r.day);
    if (i >= 0) reflections[i] = { ...r }; else reflections.push({ ...r });
    echo();
  },

  async running() { return delay(db().running); },
  async startRunning(_uid: string, r: Running) { db().running = r; },
  async clearRunning(_uid: string) { db().running = null; },

  async tasks() { return delay(db().tasks); },
  async addTasks(rows: Pick<Task, 'title' | 'status'>[]) {
    const out = rows.map((r) => ({ ...r, id: id(), created_at: new Date().toISOString() }));
    db().tasks.push(...out); echo(); return delay(out);
  },
  async updateTask(tid: string, patch: Partial<Pick<Task, 'title' | 'status'>>) { Object.assign(db().tasks.find((t) => t.id === tid) ?? {}, patch); echo(); },
  async deleteTasks(ids: string[]) { const d = db(); d.tasks = d.tasks.filter((t) => !ids.includes(t.id)); echo(); },

  async exportAll(_uid: string) {
    const { profile, categories, blocks, reflections, tasks } = db();
    return delay({ app: 'daybook', version: 1, exported_at: new Date().toISOString(), settings: profile as Profile | null, categories, blocks, reflections, tasks: tasks as unknown[] });
  },
};
