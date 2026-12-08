/**
 * FALA Core — Configuração central, cliente Supabase e utilitários de segurança.
 * Método FALA (Fluência Adulta)
 */
(function () {
    "use strict";

    const SUPABASE_URL = "https://vdijidtfmlskqyaxjlqx.supabase.co";
    const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZkaWppZHRmbWxza3F5YXhqbHF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2NTExMDIsImV4cCI6MjExMTIyNzEwMn0.NRkU-tBXMMzqjpipryxFAaYHfnff_5TZTVlmrb-DNJ4";
    const GOOGLE_CLIENT_ID = "848575607789-sqn5a6v0ossciijg49afq0vc6ma14pmq.apps.googleusercontent.com";

    const NIVEIS_CEFR = Object.freeze(["A0", "A1", "A2", "B1", "B2", "C1", "C2"]);

    const OBJETIVOS_PERMITIDOS = Object.freeze([
        "Liderar Reuniões Globais",
        "Passar em Entrevista Internacional",
        "Realizar Apresentações/Keynotes",
        "Negociações e Fechamento de Contratos",
        "Socializar e Fazer Networking Internacional"
    ]);

    const DOMINIOS_AVATAR_PERMITIDOS = Object.freeze([
        "lh3.googleusercontent.com",
        "vdijidtfmlskqyaxjlqx.supabase.co"
    ]);

    const MAPA_ESCAPE_HTML = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    };

    /**
     * Escapa caracteres especiais HTML para uso seguro tanto em nós de texto
     * quanto dentro de atributos HTML entre aspas simples ou duplas.
     */
    function escapeHtml(valor) {
        if (valor === null || valor === undefined) return "";
        return String(valor).replace(/[&<>"']/g, (ch) => MAPA_ESCAPE_HTML[ch]);
    }

    function limparTextoLinhaUnica(texto, maxLen = 200) {
        if (typeof texto !== "string") return "";
        return texto
            .replace(/[\r\n\t\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, " ")
            .replace(/\s{2,}/g, " ")
            .trim()
            .slice(0, maxLen);
    }

    function limparTextoMultilinha(texto, maxLen = 3000) {
        if (typeof texto !== "string") return "";
        return texto
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, "")
            .replace(/\r\n/g, "\n")
            .trim()
            .slice(0, maxLen);
    }

    function validarUrlHttps(rawUrl, maxLen = 1000) {
        if (!rawUrl || typeof rawUrl !== "string") return null;
        try {
            const parsed = new URL(rawUrl.trim());
            if (parsed.protocol !== "https:") return null;
            return parsed.href.length <= maxLen ? parsed.href : null;
        } catch {
            return null;
        }
    }

    function validarUrlAvatar(rawUrl) {
        const limpa = validarUrlHttps(rawUrl, 500);
        if (!limpa) return null;
        try {
            const parsed = new URL(limpa);
            if (parsed.hostname === "lh3.googleusercontent.com") return parsed.href;
            if (
                parsed.hostname === "vdijidtfmlskqyaxjlqx.supabase.co" &&
                parsed.pathname.startsWith("/storage/v1/object/public/")
            ) {
                return parsed.href;
            }
            return null;
        } catch {
            return null;
        }
    }

    function validarEmail(rawEmail) {
        if (typeof rawEmail !== "string") return null;
        const limpo = rawEmail.trim().toLowerCase();
        if (limpo.length < 5 || limpo.length > 254) return null;
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpo) ? limpo : null;
    }

    /**
     * Extrai TODOS os dias da semana mencionados em um horário fixo
     * Ex: "Seg e Qua 19:00" -> [1, 3] | "Terça 08:30" -> [2]
     */
    function extrairDiasSemana(horarioStr) {
        if (!horarioStr || typeof horarioStr !== "string") return [];
        const s = horarioStr
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");

        const dias = new Set();
        if (/\b(domingo|dom)\b/.test(s)) dias.add(0);
        if (/\b(segunda|seg)\b/.test(s)) dias.add(1);
        if (/\b(terca|ter)\b/.test(s)) dias.add(2);
        if (/\b(quarta|qua)\b/.test(s)) dias.add(3);
        if (/\b(quinta|qui)\b/.test(s)) dias.add(4);
        if (/\b(sexta|sex)\b/.test(s)) dias.add(5);
        if (/\b(sabado|sab)\b/.test(s)) dias.add(6);

        return Array.from(dias).sort((a, b) => a - b);
    }

    function redirecionarPorPerfil(perfil) {
        if (!perfil) {
            window.location.replace("index.html");
            return;
        }
        if (perfil.tipo_usuario === "professor") {
            window.location.replace("professor.html");
            return;
        }
        if (!perfil.cadastro_concluido) {
            window.location.replace("cadastro.html");
            return;
        }
        window.location.replace("aluno.html");
    }

    function mostrarToast(mensagem, tipo = "sucesso") {
        let container = document.getElementById("toast-container");
        if (!container) {
            container = document.createElement("div");
            container.id = "toast-container";
            container.className = "fixed bottom-5 right-5 z-[9999] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0";
            document.body.appendChild(container);
        }

        const estilos = {
            sucesso: "bg-[#0B2230] border-[#D95A36] text-white",
            erro: "bg-rose-700 border-rose-300 text-white",
            aviso: "bg-amber-600 border-amber-200 text-white"
        };

        const icones = {
            sucesso: "ph-check-circle-bold text-[#D95A36]",
            erro: "ph-warning-circle-bold text-white",
            aviso: "ph-info-bold text-white"
        };

        const toast = document.createElement("div");
        toast.className = `pointer-events-auto border-l-4 ${estilos[tipo] || estilos.sucesso} px-4 py-3.5 rounded-2xl shadow-xl flex items-center gap-3 text-xs font-semibold transition-all duration-300`;

        const iconeEl = document.createElement("i");
        iconeEl.className = `ph ${icones[tipo] || icones.sucesso} text-lg shrink-0`;

        const spanEl = document.createElement("span");
        spanEl.className = "leading-snug";
        spanEl.textContent = String(mensagem || "");

        toast.appendChild(iconeEl);
        toast.appendChild(spanEl);
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = "0";
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }

    function criarClienteSupabase() {
        if (!window.supabase || typeof window.supabase.createClient !== "function") {
            throw new Error("SDK do Supabase não carregado.");
        }
        return window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: false
            }
        });
    }

    /**
     * Gera par (nonceOriginal, nonceSha256Hex) para proteger signInWithIdToken contra replay.
     */
    async function gerarParNonce() {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        const nonceOriginal = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
        const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonceOriginal));
        const nonceHash = Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, "0")).join("");
        return { nonceOriginal, nonceHash };
    }

    async function encerrarSessao(falaDb) {
        try {
            if (falaDb?.auth) {
                await falaDb.auth.signOut({ scope: "local" });
            }
        } catch {
            // Segue para garantir limpeza local da sessão
        }
        try {
            Object.keys(localStorage).forEach((chave) => {
                if (chave.startsWith("sb-") && chave.endsWith("-auth-token")) {
                    localStorage.removeItem(chave);
                }
            });
        } catch {
            // Ignora caso localStorage esteja indisponível
        }
        if (window.google?.accounts?.id) {
            try {
                google.accounts.id.disableAutoSelect();
            } catch {
                // Ignora se GSI não estiver carregado
            }
        }
        window.location.replace("index.html?logout=1");
    }

    function hojeIsoLocal() {
        const d = new Date();
        const ano = d.getFullYear();
        const mes = String(d.getMonth() + 1).padStart(2, "0");
        const dia = String(d.getDate()).padStart(2, "0");
        return `${ano}-${mes}-${dia}`;
    }

    function hojeBrLocal() {
        const [ano, mes, dia] = hojeIsoLocal().split("-");
        return `${dia}/${mes}/${ano}`;
    }

    function dataBrParaIso(valor) {
        if (!valor || typeof valor !== "string") return null;
        const limpo = valor.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(limpo)) return limpo;
        const m = limpo.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!m) return null;
        const dia = parseInt(m[1], 10);
        const mes = parseInt(m[2], 10);
        const ano = parseInt(m[3], 10);
        const dt = new Date(ano, mes - 1, dia);
        if (dt.getFullYear() !== ano || dt.getMonth() !== mes - 1 || dt.getDate() !== dia) {
            return null;
        }
        return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    }

    function formatarDataBr(valor) {
        if (!valor || typeof valor !== "string") return "";
        const limpo = valor.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(limpo)) {
            return limpo.split("-").reverse().join("/");
        }
        const dt = new Date(limpo);
        if (Number.isNaN(dt.getTime())) return "";
        return dt.toLocaleDateString("pt-BR");
    }

    function aplicarMascaraDataBr(input) {
        if (!input) return;
        let v = input.value.replace(/\D/g, "").slice(0, 8);
        if (v.length > 4) {
            v = `${v.slice(0, 2)}/${v.slice(2, 4)}/${v.slice(4)}`;
        } else if (v.length > 2) {
            v = `${v.slice(0, 2)}/${v.slice(2)}`;
        }
        input.value = v;
    }

    window.FalaCore = Object.freeze({
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        GOOGLE_CLIENT_ID,
        NIVEIS_CEFR,
        OBJETIVOS_PERMITIDOS,
        DOMINIOS_AVATAR_PERMITIDOS,
        escapeHtml,
        limparTextoLinhaUnica,
        limparTextoMultilinha,
        validarUrlHttps,
        validarUrlAvatar,
        validarEmail,
        extrairDiasSemana,
        redirecionarPorPerfil,
        mostrarToast,
        criarClienteSupabase,
        gerarParNonce,
        encerrarSessao,
        hojeIsoLocal,
        hojeBrLocal,
        dataBrParaIso,
        formatarDataBr,
        aplicarMascaraDataBr
    });
})();
