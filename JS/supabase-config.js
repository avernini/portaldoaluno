// JS/supabase-config.js
const SUPABASE_URL = window.__ENV__?.SUPABASE_URL || "";
const SUPABASE_ANON_KEY = window.__ENV__?.SUPABASE_ANON_KEY || "";

const falaDb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);