import { createClient } from '@supabase/supabase-js';

// Supabase publishable/anon key. This key is designed for browser use.
// Database access must remain protected by Row Level Security policies.
const supabaseUrl = 'https://pkgxchjqghscdybpjycb.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBrZ3hjaGpxZ2hzY3R5YnBqeWNiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg2MTQ4NTYsImV4cCI6MjExNDE5MDg1Nn0.vpvZU-aqXWPFSnM3Lm7bBj4917osTLXrYdMXfxkLSaw';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
