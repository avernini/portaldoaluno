// JS/supabase-config.js
// 🔒 Centralização das credenciais do banco de dados
const SUPABASE_URL = "https://gtnotdxftxaddmywinmc.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd0bm90ZHhmdHhhZGRteXdpbm1jIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIwMjgxNzgsImV4cCI6MjA5NzYwNDE3OH0.vfUiucDyOYZtfvLeHiL7STwh_9BvSIXFNVO8IkSVssU";

// Inicializa o cliente globalmente para o portal
// 🔧 Atribuído explicitamente a "window" para garantir visibilidade global
// mesmo em ambientes de preview/bundlers que isolam o escopo de cada <script>.
window.falaDb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);