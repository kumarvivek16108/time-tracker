export type Kind = 'plan' | 'actual';

export interface TemplateBlock {
  category_id: string | null;
  title: string;
  start: string; // 'HH:mm' local wall-clock time
  end: string;   // 'HH:mm'; earlier than start means it ends the next day
}

export interface Profile {
  id: string;
  time_zone: string | null;
  day_start_hour: number;
  reflect_at: string;
  nudge_minutes: number;
  remind_blocks: boolean;
  nudge_untracked: boolean;
  template: TemplateBlock[];
}

export interface Category {
  id: string;
  name: string;
  color: string;
  is_protected: boolean;
  sort_order: number;
  archived: boolean;
}

export interface Block {
  id: string;
  kind: Kind;
  category_id: string | null;
  title: string;
  start_at: string; // ISO instant (UTC)
  end_at: string;
}

export interface Reflection {
  day: string; // 'yyyy-MM-dd' in the user's time zone
  rating: number | null;
  went_well: string;
  time_leaks: string;
  change_tomorrow: string;
}

export interface Running {
  category_id: string | null;
  title: string;
  started_at: string;
}

export type TaskStatus = 'todo' | 'doing' | 'done';

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  created_at: string;
}

/** A block clipped to one local day, in minutes from that day's midnight. */
export interface DayBlock extends Block {
  s: number;
  e: number;
}
