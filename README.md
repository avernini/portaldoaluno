# Portal do Aluno — Método FALA

Hub individual de ensino de inglês para adultos (**Método FALA**), integrado ao **Supabase** (Auth com Google + Nonce, PostgreSQL com Row Level Security e Storage Privado).

## Estrutura do Projeto

- `index.html` — Autenticação com Google OAuth + `nonce` criptográfico e validação por lista de convites autorizados (`public.convites`).
- `cadastro.html` — Diagnóstico andragógico inicial no 1º acesso do aluno + registro de consentimento LGPD (`public.consentimentos`).
- `professor.html` & `js/professor.js` — Painel de controle docente (Visão Geral, Agenda multi-dias, Autorização de Alunos/Convites, Publicação e Preview seguro de Aulas `.html`, Laboratório de Fala com player de áudio, Financeiro isolado e Chat Realtime).
- `aluno.html` & `js/aluno.js` — Espaço individual do aluno (Próxima Aula e Progresso do Pacote, Histórico de Aulas `.html` em `<iframe sandbox="allow-scripts">`, Gravador nativo de voz no navegador e Chat Realtime com o professor).
- `js/fala-core.js` — Configuração central do cliente Supabase, sanitização `escapeHtml()`, validação de URLs HTTPS e utilitários compartilhados.
- `supabase/migrations/` — Migrações SQL de blindagem, RLS, schema `private`, Storage e Realtime.
- `_headers` — Cabeçalhos HTTP de segurança contra Clickjacking e MIME sniffing (Cloudflare Pages / Netlify).
