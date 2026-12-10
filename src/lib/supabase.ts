import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** `npm run demo`: generated data in memory, no Supabase. Never true in a production build. */
export const isDemo = import.meta.env.DEV && import.meta.env.VITE_DEMO === '1';

export const isConfigured = isDemo || Boolean(url && key);

/** Daybook's tables live in their own `daybook` schema, so the project can be shared with other apps. */
export const DB_SCHEMA = 'daybook';

export const supabase = createClient(url || 'http://localhost', key || 'missing-key', {
  db: { schema: DB_SCHEMA },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
