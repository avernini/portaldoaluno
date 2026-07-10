// =========================================================================
// MÉTODO FALA — INTERFACE LÓGICA DE AUTENTICAÇÃO VIA GOOGLE ID TOKEN (OFICIAL)
// =========================================================================
// 🔒 SPRINT 1 — SECURE COMPILATION: 
// As chaves fixas foram removidas. O objeto 'falaDb' é herdado nativamente do 'supabase-config.js'.
// 🔧 Referência explícita a window.falaDb (evita "falaDb is not defined" em ambientes
// de preview/bundler que isolam o escopo de cada <script>).
const falaDb = window.falaDb;

const GOOGLE_CLIENT_ID = "276374304194-1vjip09949qfna7qmt3at1pf1cvbfura.apps.googleusercontent.com";

function inicializarAutenticacaoSegura() {
    if (typeof google !== 'undefined' && google.accounts && google.accounts.id) {
        
        google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: processarRespostaAutenticacao,
            auto_select: false
        });

        google.accounts.id.renderButton(
            document.getElementById("botaoGoogleContainer"),
            { 
                theme: "filled_blue", 
                size: "large", 
                text: "signin_with",
                shape: "pill",
                width: "320"
            }
        );
        
        console.log("Módulo de autenticação do Google inicializado com sucesso.");
    } else {
        setTimeout(inicializarAutenticacaoSegura, 300);
    }
}

window.addEventListener('DOMContentLoaded', inicializarAutenticacaoSegura);

async function processarRespostaAutenticacao(resposta) {
    if (!resposta || !resposta.credential) {
        alert("Falha de comunicação com o provedor de identidade do Google.");
        return;
    }

    try {
        const { data: authData, error: authError } = await falaDb.auth.signInWithIdToken({
            provider: 'google',
            token: resposta.credential
        });

        if (authError) throw authError;

        const usuarioAutenticado = authData.user;
        if (!usuarioAutenticado) throw new Error("Usuário não identificado na sessão.");
        
        const emailLogado = usuarioAutenticado.email.trim().toLowerCase();

        // Verificação defensiva na tabela emails_autorizados
        const { data: emailAutorizado, error: erroWhitelist } = await falaDb
            .from('emails_autorizados')
            .select('email')
            .eq('email', emailLogado)
            .maybeSingle();

        if (erroWhitelist) throw erroWhitelist;

        // Se o e-mail NÃO estiver na tabela, bloqueia e chuta o usuário do ecossistema
        if (!emailAutorizado) {
            const containerBotao = document.getElementById("botaoGoogleContainer");
            
            const avisoAntigo = document.getElementById("aviso-whitelist-bloqueio");
            if (avisoAntigo) avisoAntigo.remove();

            // 🛡️ CORREÇÃO DE SEGURANÇA (XSS MITIGATION): Uso rigoroso de textContent e elementos isolados
            const caixaAlerta = document.createElement("div");
            caixaAlerta.id = "aviso-whitelist-bloqueio";
            caixaAlerta.className = "p-3 mb-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-semibold leading-relaxed animate-fadeIn flex items-center justify-center";
            
            const iconeMao = document.createElement("i");
            iconeMao.className = "ph ph-hand-palm-bold text-sm text-rose-500 mr-1.5";
            
            const textoAlerta = document.createTextNode(" Acesso Restrito: Este e-mail não foi pré-autorizado pelo professor.");
            
            caixaAlerta.appendChild(iconeMao);
            caixaAlerta.appendChild(textoAlerta);
            
            if (containerBotao && containerBotao.parentNode) {
                containerBotao.parentNode.insertBefore(caixaAlerta, containerBotao);
            }

            // Derruba a sessão imediatamente no Supabase para segurança absoluta
            await falaDb.auth.signOut();
            sessionStorage.clear();
            return; 
        }

        // Se autorizado, busca o escopo andragógico do perfil
        const { data: perfil, error: perfilError } = await falaDb
            .from('perfis')
            .select('tipo_usuario, id')
            .eq('id', usuarioAutenticado.id)
            .single();

        if (perfilError && perfilError.code !== 'PGRST116') { 
            throw perfilError;
        }

        if (perfil) {
            if (authData.session) {
                sessionStorage.setItem('sb-gtnotdxftxaddmywinmc-auth-token', JSON.stringify(authData.session));
            }
            
            sessionStorage.setItem('fala_session_email', emailLogado);
            sessionStorage.setItem('fala_session_id', perfil.id);
            sessionStorage.setItem('usuario_id', perfil.id);
            sessionStorage.setItem('usuario_tipo', perfil.tipo_usuario || 'aluno');

            if (perfil.tipo_usuario === 'professor' || perfil.tipo_usuario === 'admin') {
                window.location.href = 'professor.html';
            } else {
                window.location.href = 'aluno.html';
            }
        } else {
            alert("Conta autenticada! Para concluir sua entrada, finalize seu cadastro rápido.");
            window.location.href = `cadastro.html`;
        }

    } catch (err) {
        console.error("Erro no fluxo crítico de autenticação:", err.message);
        alert("Ocorreu um erro ao validar sua sessão com o servidor: " + err.message);
    }
}