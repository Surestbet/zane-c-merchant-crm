import { createClient } from '@supabase/supabase-js';

// Supabase publishable/anon key. This key is designed for browser use.
// Database access must remain protected by Row Level Security policies.
const supabaseUrl = 'https://pkgxchjqghscdybpjycb.supabase.co';
const supabaseAnonKey = 'sb_publishable_9J1zUnt6nz6iHTjZhxmvxQ_fQdsNRYa';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
