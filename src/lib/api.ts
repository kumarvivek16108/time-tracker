import { demoApi } from './demo';
import { isDemo, supabase } from './supabase';
import type { Block, Category, Profile, Reflection, Running, Task } from './types';

type Res<T> = { data: T | null; error: { message: string } | null };
const must = <T,>(r: Res<T>): T => {
  if (r.error) {
    if (r.error.message.includes('categories_user_name_uq')) throw new Error('A category with this name already exists (names are not case-sensitive).');
    throw new Error(r.error.message);
  }
  return r.data as T;
};

const BLOCK_COLS = 'id,kind,category_id,title,start_at,end_at';
const TASK_COLS = 'id,title,status,created_at';

const remoteApi = {
  /** Creates this user's Daybook settings + starter categories on first open; returns their settings. */
  async ensureSetup(timeZone: string) {
    return must(await supabase.rpc('ensure_setup', { p_time_zone: timeZone }).single()) as Profile;
  },
  async profile(uid: string) {
    return must(await supabase.from('settings').select('*').eq('id', uid).maybeSingle()) as Profile | null;
  },
  async updateProfile(uid: string, patch: Partial<Profile>) {
    return must(await supabase.from('settings').update(patch).eq('id', uid).select().single()) as Profile;
  },

  async categories() {
    return must(await supabase.from('categories').select('*').order('sort_order').order('created_at')) as Category[];
  },
  async addCategory(c: Partial<Category>) {
    return must(await supabase.from('categories').insert(c).select().single()) as Category;
  },
  async updateCategory(id: string, patch: Partial<Category>) {
    must(await supabase.from('categories').update(patch).eq('id', id));
  },

  /** Blocks overlapping [from, to). */
  async blocks(from: Date, to: Date) {
    return must(
      await supabase
        .from('blocks')
        .select(BLOCK_COLS)
        .lt('start_at', to.toISOString())
        .gt('end_at', from.toISOString())
        .order('start_at')
        .limit(5000),
    ) as Block[];
  },
  async addBlocks(rows: Omit<Block, 'id'>[]) {
    return must(await supabase.from('blocks').insert(rows).select(BLOCK_COLS)) as Block[];
  },
  async updateBlock(id: string, patch: Partial<Omit<Block, 'id'>>) {
    must(await supabase.from('blocks').update(patch).eq('id', id));
  },
  async deleteBlock(id: string) {
    must(await supabase.from('blocks').delete().eq('id', id));
  },
  async deleteBlocks(ids: string[]) {
    if (ids.length) must(await supabase.from('blocks').delete().in('id', ids));
  },

  async reflections(fromDay: string, toDay: string) {
    return must(
      await supabase.from('reflections').select('day,rating,went_well,time_leaks,change_tomorrow').gte('day', fromDay).lte('day', toDay).order('day', { ascending: false }),
    ) as Reflection[];
  },
  async saveReflection(uid: string, r: Reflection) {
    must(await supabase.from('reflections').upsert({ ...r, user_id: uid }, { onConflict: 'user_id,day' }));
  },

  async running() {
    return must(await supabase.from('running_timers').select('category_id,title,started_at').maybeSingle()) as Running | null;
  },
  async startRunning(uid: string, r: Running) {
    must(await supabase.from('running_timers').upsert({ ...r, user_id: uid }));
  },
  async clearRunning(uid: string) {
    must(await supabase.from('running_timers').delete().eq('user_id', uid));
  },

  async tasks() {
    return must(await supabase.from('tasks').select(TASK_COLS).order('created_at').limit(5000)) as Task[];
  },
  async addTasks(rows: Pick<Task, 'title' | 'status'>[]) {
    return must(await supabase.from('tasks').insert(rows).select(TASK_COLS)) as Task[];
  },
  async updateTask(id: string, patch: Partial<Pick<Task, 'title' | 'status'>>) {
    must(await supabase.from('tasks').update(patch).eq('id', id));
  },
  async deleteTasks(ids: string[]) {
    if (ids.length) must(await supabase.from('tasks').delete().in('id', ids));
  },

  /** Everything this user owns, for the JSON backup. */
  async exportAll(uid: string) {
    const [profile, categories, blocks, reflections, tasks] = await Promise.all([
      remoteApi.profile(uid),
      remoteApi.categories(),
      supabase.from('blocks').select('*').order('start_at').limit(100000).then(must),
      supabase.from('reflections').select('*').order('day').limit(100000).then(must),
      // Before migration 0003 there is no tasks table; the backup still works without it.
      Promise.resolve(supabase.from('tasks').select('*').order('created_at').limit(100000)).then(must).catch(() => [] as unknown[]),
    ]);
    return { app: 'daybook', version: 1, exported_at: new Date().toISOString(), settings: profile, categories, blocks, reflections, tasks };
  },
};

export const api: typeof remoteApi = isDemo ? demoApi : remoteApi;
