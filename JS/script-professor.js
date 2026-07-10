// =========================================================================
// MÉTODO FALA — ENGENHARIA LÓGICA E INTEGRAÇÕES DO PROFESSOR (FULL INTEGRATED)
// =========================================================================
// 🔒 SPRINT 1 — SECURE COMPILATION:
// As chaves fixas foram removidas. O objeto 'falaDb' é herdado nativamente de 'supabase-config.js'.
// 🔧 Referência explícita a window.falaDb (evita "falaDb is not defined" em ambientes
// de preview/bundler que isolam o escopo de cada <script>).
const falaDb = window.falaDb;

const GOOGLE_CLIENT_ID = "276374304194-1vjip09949qfna7qmt3at1pf1cvbfura.apps.googleusercontent.com";
// GOOGLE_API_KEY removida: não era utilizada em nenhuma chamada (todo o fluxo do Drive usa OAuth Bearer token via googleAccessToken). Chave revogada por segurança.
const GOOGLE_FOLDER_ID = "12hvoy5TxF2_krU4o0xixynGy7Q6PnBYx";

let cacheGlobalAlunos = [];
let cacheGlobalTarefasPendentes = [];
let googleAccessToken = null;
let urlPublicaGeradaNoDrive = null;
let tarefaSelecionadaIdParaFeedback = null;

let idAlunoSelecionadoAtivoChat = null;
let idProfessorLogadoSessao = null;
let idAlunoSelecionadoDetalhesPainel = null;

// =========================================================================
// 🛡️ ENCERRAMENTO SEGURO DE SESSÃO NO ESCOPO GLOBAL BLINDADA
// =========================================================================
function encerrarSessaoProfessor() {
    sessionStorage.clear(); 
    falaDb.auth.signOut().then(() => {
        window.location.href = "index.html";
    });
}
window.encerrarSessaoProfessor = encerrarSessaoProfessor;

// =========================================================================
// 🚀 INJEÇÃO ANDRAGÓGICA (SPRINT 2): AJUSTE MANUAL DE CRÉDITOS DO PROFESSOR
// =========================================================================
async function ajustarCreditosAlunosFicha(perfilId, delta) {
    try {
        const aluno = cacheGlobalAlunos.find(a => a.id === perfilId);
        if (!aluno) return;

        let saldoAtual = Number(aluno.creditos_reposicao) || 0;
        let novoSaldo = saldoAtual + delta;
        if (novoSaldo < 0) novoSaldo = 0;

        const { error } = await falaDb
            .from('perfis')
            .update({ creditos_reposicao: novoSaldo })
            .eq('id', perfilId);

        if (error) throw error;

        console.log(`Créditos do aluno ${perfilId} ajustados para: ${novoSaldo}`);
        await carregarListaGeralAlunosBackoffice();
    } catch (err) {
        console.error("Erro ao mitigar créditos:", err.message);
        alert("Falha ao ajustar créditos no banco de dados.");
    }
}
window.ajustarCreditosAlunosFicha = ajustarCreditosAlunosFicha;

// =========================================================================
// 🔄 INICIALIZADOR CRÍTICO E ROTEAMENTO DEFENSIVO DE SEGURANÇA
// =========================================================================
async function validarSessaoEAutenticidadeDocente() {
    try {
        const { data: { session }, error: sessionError } = await falaDb.auth.getSession();
        if (sessionError || !session) {
            window.location.href = 'index.html';
            return;
        }

        const emailSessao = session.user.email;
        document.getElementById('professor-email-display').textContent = emailSessao;

        const { data: perfil, error: perfilError } = await falaDb
            .from('perfis')
            .select('tipo_usuario, id')
            .eq('id', session.user.id)
            .single();

        if (perfilError || !perfil || (perfil.tipo_usuario !== 'professor' && perfil.tipo_usuario !== 'admin')) {
            alert("Acesso negado: Este ecossistema é restrito a docentes autorizados.");
            window.location.href = 'index.html';
            return;
        }

        idProfessorLogadoSessao = perfil.id;

        // Recupera token do Google Drive em cache temporário de sessão se houver
        const tokenSalvo = sessionStorage.getItem('google_drive_token_professor');
        if (tokenSalvo) {
            googleAccessToken = tokenSalvo;
            document.getElementById('status-google-drive-conexao').innerHTML = "🟢 <span class='text-emerald-700 font-bold'>Autenticado!</span> Drive API ativa.";
        }

        await carregarListaGeralAlunosBackoffice();
        await escutarNotificacoesTarefasFilaTriagem();
        await escutarNotificacoesFilaWhitelist();
        
        // Polling de segurança para checar novas mensagens e tarefas
        setInterval(escutarNotificacoesTarefasFilaTriagem, 10000);

    } catch (err) {
        console.error("Falha na validação perimetral:", err.message);
        window.location.href = 'index.html';
    }
}
window.addEventListener('DOMContentLoaded', validarSessaoEAutenticidadeDocente);

// SANITIZADOR PREVENTIVO CONTRA ATAQUES DE INJEÇÃO (XSS)
function sanitize(string) {
    const temp = document.createElement('div');
    temp.textContent = string;
    return temp.innerHTML;
}

function higienizarTexto(texto) {
    if (!texto) return '';
    const div = document.createElement('div');
    div.textContent = texto;
    return div.innerHTML;
}

// =========================================================================
// 🛰️ FLUXO OAUTH INTEGRADO COM O GOOGLE DRIVE STORAGE (CLIENT-SIDE)
// =========================================================================
function inicializarFluxoOAuthGoogleDrive() {
    const urlOAuth = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${GOOGLE_CLIENT_ID}&redirect_uri=${encodeURIComponent(window.location.href.split('#')[0])}&response_type=token&scope=${encodeURIComponent('https://www.googleapis.com/auth/drive.file')}`;
    window.location.href = urlOAuth;
}
window.inicializarFluxoOAuthGoogleDrive = inicializarFluxoOAuthGoogleDrive;

function interceptarTokenGoogleDriveCallbackUrl() {
    const hash = window.location.hash;
    if (hash && hash.includes('access_token=')) {
        const params = new URLSearchParams(hash.replace('#', ''));
        const token = params.get('access_token');
        if (token) {
            googleAccessToken = token;
            sessionStorage.setItem('google_drive_token_professor', token);
            document.getElementById('status-google-drive-conexao').innerHTML = "🟢 <span class='text-emerald-700 font-bold'>Autenticado!</span> Drive API ativa.";
            window.location.hash = ""; // Limpa a URL limpadamente
        }
    }
}
window.addEventListener('DOMContentLoaded', interceptarTokenGoogleDriveCallbackUrl);

// =========================================================================
// 📊 DASHBOARD: CARREGAMENTO DA BASE ANDRAGÓGICA (ALUNOS)
// =========================================================================
async function carregarListaGeralAlunosBackoffice() {
    try {
        const { data: perfis, error } = await falaDb
            .from('perfis')
            .select('*')
            .order('nome', { ascending: true });

        if (error) throw error;

        // Isola os alunos comuns dos administradores na interface
        cacheGlobalAlunos = perfis.filter(p => p.tipo_usuario === 'aluno' || !p.tipo_usuario);
        
        document.getElementById('contador-total-alunos-badge').textContent = `${cacheGlobalAlunos.length} Alunos`;
        
        // Popula seletor dinâmico de alunos no formulário de atribuições
        const select = document.getElementById('seletor-aluno-cadastro-material');
        select.innerHTML = `<option value="" disabled selected>Selecione o aluno ativo...</option>`;
        
        cacheGlobalAlunos.forEach(aluno => {
            const opt = document.createElement('option');
            opt.value = aluno.id;
            opt.textContent = `${aluno.nome} (${aluno.email})`;
            select.appendChild(opt);
        });

        renderizarCardsFichasAlunosDashboard();
    } catch (err) {
        console.error("Erro ao processar listagem de alunos:", err.message);
    }
}

function renderizarCardsFichasAlunosDashboard() {
    const container = document.getElementById('grid-cards-alunos-container');
    container.innerHTML = "";

    if (cacheGlobalAlunos.length === 0) {
        container.innerHTML = `<p class="text-xs text-darkSlate/40 italic text-center py-6">Nenhum aluno localizado no ecossistema.</p>`;
        return;
    }

    cacheGlobalAlunos.forEach(aluno => {
        const id = aluno.id;
        const card = document.createElement('div');
        card.className = "bg-alabaster/40 border border-softSand rounded-2xl p-4 space-y-3.5 transition-all hover:border-darkSlate/20 relative";
        
        let badgeHTML = `<span class="bg-emerald-50 text-emerald-600 border border-emerald-200 text-[8px] font-black uppercase px-2 py-0.5 rounded-full">Fluência Ativa</span>`;
        if (Number(aluno.creditos_reposicao) <= 0) {
            badgeHTML = `<span class="bg-amber-50 text-amber-600 border border-amber-200 text-[8px] font-black uppercase px-2 py-0.5 rounded-full">Créditos Esgotados</span>`;
        }

        card.innerHTML = `
            <div class="flex items-center justify-between gap-2 border-b border-softSand/50 pb-2.5">
                <div class="flex flex-col min-w-0">
                    <h3 class="font-montserrat text-xs font-black text-deepBlue uppercase tracking-wide truncate">${sanitize(aluno.nome)}</h3>
                    <span class="text-[9px] text-darkSlate/40 truncate">${sanitize(aluno.email)}</span>
                </div>
                <div class="shrink-0">${badgeHTML}</div>
            </div>
            
            <div class="space-y-1">
                <label class="text-[9px] font-bold uppercase block text-terracotta"><i class="ph ph-clock-bold"></i> Horário Fixo / Próxima Sessão</label>
                <input type="text" id="agenda-${id}" value="${sanitize(aluno.agenda_aulas || '')}" placeholder="Ex: Segundas e Quartas às 19:00" class="w-full text-xs font-semibold bg-alabaster/60 border border-softSand rounded-xl px-3 py-2 text-deepBlue focus:outline-none focus:border-deepBlue font-medium transition">
            </div>
            
            <div class="space-y-1">
                <label class="text-[9px] font-bold uppercase block text-darkSlate/50">Link Permanente da Sala (Google Meet)</label>
                <input type="text" id="meet-${id}" value="${sanitize(aluno.link_meet || '')}" placeholder="https://meet.google.com/abc-defg-hij" class="w-full text-xs bg-alabaster/60 border border-softSand rounded-xl px-3 py-2 text-darkSlate focus:outline-none font-medium transition">
            </div>
            
            <div class="grid grid-cols-2 gap-3">
                <div class="space-y-1">
                    <label class="text-[9px] font-bold uppercase block text-darkSlate/50">Aulas Dadas</label>
                    <input type="number" id="concluidas-${id}" value="${Number(aluno.aulas_concluidas) || 0}" class="w-full text-center text-xs border border-softSand rounded-xl py-2 font-bold text-deepBlue bg-alabaster/50 focus:outline-none">
                </div>
                <div class="space-y-1">
                    <label class="text-[9px] font-bold uppercase block text-darkSlate/50">Créditos Reposição</label>
                    <div class="flex items-center justify-between bg-alabaster/50 border border-softSand rounded-xl px-2 py-0.5">
                        <button onclick="ajustarCreditosAlunosFicha('${id}', -1)" class="text-xs font-black text-darkSlate/40 hover:text-terracotta transition border-none bg-transparent cursor-pointer font-mono p-1">-</button>
                        <span class="text-xs font-black text-deepBlue font-mono">${Number(aluno.creditos_reposicao) || 0}</span>
                        <button onclick="ajustarCreditosAlunosFicha('${id}', 1)" class="text-xs font-black text-darkSlate/40 hover:text-emerald-600 transition border-none bg-transparent cursor-pointer font-mono p-1">+</button>
                    </div>
                </div>
            </div>

            <div class="flex gap-2 pt-1">
                <button id="btn-salvar-card-${id}" class="flex-1 bg-deepBlue hover:bg-darkSlate text-white text-[9px] font-black py-2.5 rounded-xl uppercase tracking-wider transition-colors cursor-pointer border-none">Salvar Ficha</button>
                <button onclick="acionarAtalhoChatRapidoDocente('${id}', '${sanitize(aluno.nome)}')" class="bg-alabaster hover:bg-softSand text-darkSlate text-xs p-2 rounded-xl border border-softSand shadow-3xs transition-colors cursor-pointer"><i class="ph ph-chat-centered-dots-bold"></i></button>
            </div>
        `;
        container.appendChild(card);

        document.getElementById(`btn-salvar-card-${id}`).addEventListener('click', () => {
            salvarMudancasFichaAlunoSupabase(id);
        });
    });
}

async function salvarMudancasFichaAlunoSupabase(perfilId) {
    try {
        const agenda = document.getElementById(`agenda-${perfilId}`).value;
        const meet = document.getElementById(`meet-${perfilId}`).value;
        const concluidas = document.getElementById(`concluidas-${perfilId}`).value;

        const { error } = await falaDb
            .from('perfis')
            .update({
                agenda_aulas: agenda,
                link_meet: meet,
                aulas_concluidas: Number(concluidas) || 0
            })
            .eq('id', perfilId);

        if (error) throw error;

        alert("Ficha andragógica salva e atualizada com sucesso!");
        await carregarListaGeralAlunosBackoffice();
    } catch (err) {
        console.error("Erro ao salvar cadastro do aluno:", err.message);
        alert("Erro ao persistir atualizações cadastrais.");
    }
}

function detectarMudancaSelecaoAlunoFormulario(id) {
    idAlunoSelecionadoDetalhesPainel = id;
    console.log("Foco andragógico alterado para o aluno ID:", id);
}

// =========================================================================
// 💬 COMUNICAÇÃO: CANAL DE ALINHAMENTO MENTOR-ALUNO (CHAT DIRECT)
// =========================================================================
function acionarAtalhoChatRapidoDocente(alunoId, alunoNome) {
    alternarAbasPainelDocente('comunicacao');
    abrirCanalConversaAlunoAtivo(alunoId, alunoNome);
}
window.acionarAtalhoChatRapidoDocente = acionarAtalhoChatRapidoDocente;

function renderizarListaAlunosCanalChatLateral() {
    const listaLateralChat = document.getElementById('lista-lateral-chat-alunos');
    listaLateralChat.innerHTML = "";

    cacheGlobalAlunos.forEach(aluno => {
        const btnGeral = document.createElement('button');
        btnGeral.className = `w-full text-left p-2.5 rounded-xl flex flex-col gap-0.5 border-none transition-all cursor-pointer ${idAlunoSelecionadoAtivoChat === aluno.id ? 'bg-white shadow-2xs border border-softSand' : 'bg-transparent hover:bg-white/50'}`;
        btnGeral.innerHTML = `
            <span class="font-montserrat text-[11px] font-black text-deepBlue uppercase truncate">${sanitize(aluno.nome)}</span>
            <span class="text-[9px] text-darkSlate/40 truncate">${sanitize(aluno.email)}</span>
        `;
        btnGeral.addEventListener('click', () => {
            abrirCanalConversaAlunoAtivo(aluno.id, aluno.nome);
        });
        listaLateralChat.appendChild(btnGeral);
    });
}

async function abrirCanalConversaAlunoAtivo(alunoId, alunoNome) {
    idAlunoSelecionadoAtivoChat = alunoId;
    document.getElementById('nome-aluno-chat-header-ativo').textContent = alunoNome;
    document.getElementById('chat-placeholder-vazio').classList.add('hidden');
    
    renderizarListaAlunosCanalChatLateral();
    await carregarHistoricoMensagensCanalAtivo();
    
    // Subscreve em tempo real para escutar o chat específico
    falaDb.channel('chat-professor-realtime')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensagens' }, payload => {
            const novaMsg = payload.new;
            if ((novaMsg.enviado_por === idAlunoSelecionadoAtivoChat && novaMsg.recebido_por === idProfessorLogadoSessao) ||
                (novaMsg.enviado_por === idProfessorLogadoSessao && novaMsg.recebido_por === idAlunoSelecionadoAtivoChat)) {
                carregarHistoricoMensagensCanalAtivo();
            }
        }).subscribe();
}

async function carregarHistoricoMensagensCanalAtivo() {
    if (!idAlunoSelecionadoAtivoChat) return;
    try {
        const { data: mensagens, error } = await falaDb
            .from('mensagens')
            .select('*')
            .or(`and(enviado_por.eq.${idProfessorLogadoSessao},recebido_por.eq.${idAlunoSelecionadoAtivoChat}),and(enviado_por.eq.${idAlunoSelecionadoAtivoChat},recebido_por.eq.${idProfessorLogadoSessao})`)
            .order('criado_em', { ascending: true });

        if (error) throw error;

        const container = document.getElementById('container-baloes-mensagens-chat');
        container.innerHTML = "";

        if (mensagens.length === 0) {
            container.innerHTML = `<p class="text-xs text-darkSlate/40 text-center m-auto font-medium">Nenhuma diretriz enviada para este canal ainda.</p>`;
            return;
        }

        mensagens.forEach(msg => {
            const souEu = msg.enviado_por === idProfessorLogadoSessao;
            const divBalao = document.createElement('div');
            divBalao.className = `max-w-[80%] rounded-2xl p-3 text-xs font-medium shadow-3xs leading-relaxed ${souEu ? 'bg-deepBlue text-white rounded-br-none self-end' : 'bg-white text-darkSlate border border-softSand rounded-bl-none self-start'}`;
            divBalao.innerHTML = `<p class="leading-relaxed break-words whitespace-pre-wrap">${higienizarTexto(msg.texto)}</p>`;
            container.appendChild(divBalao);
        });

        container.scrollTop = container.scrollHeight;
    } catch (err) {
        console.error("Erro ao puxar mensagens do chat:", err.message);
    }
}

async function enviarMensagemChatDocente() {
    const campo = document.getElementById('input-texto-mensagem-chat-professor');
    const texto = campo.value.trim();
    if (!texto || !idAlunoSelecionadoAtivoChat) return;

    try {
        const { error } = await falaDb
            .from('mensagens')
            .insert({
                enviado_por: idProfessorLogadoSessao,
                recebido_por: idAlunoSelecionadoAtivoChat,
                texto: texto
            });

        if (error) throw error;
        campo.value = "";
        await carregarHistoricoMensagensCanalAtivo();
    } catch (err) {
        console.error("Erro ao disparar mensagem:", err.message);
    }
}
window.enviarMensagemChatDocente = enviarMensagemChatDocente;

// =========================================================================
// 🛡️ SECURITY & WHITELIST MANAGEMENT (PORTAL DE ACESSO EXCLUSIVO)
// =========================================================================
async function escutarNotificacoesFilaWhitelist() {
    try {
        const { data: lista, error } = await falaDb
            .from('emails_autorizados')
            .select('*')
            .order('criado_em', { ascending: false });

        if (error) throw error;

        document.getElementById('badge-contador-whitelist').textContent = `${lista.length} e-mails`;
        
        const tbody = document.getElementById('tabela-emails-whitelist-body-container');
        tbody.innerHTML = "";

        if (lista.length === 0) {
            tbody.innerHTML = `<tr><td colspan="3" class="p-4 text-center text-xs text-darkSlate/40 italic bg-white font-medium">Nenhum e-mail adicionado à lista branca de produção.</td></tr>`;
            return;
        }

        lista.forEach(itemObj => {
            const tr = document.createElement('tr');
            tr.className = "hover:bg-alabaster/50 transition-colors border-b border-softSand/30 last:border-0 font-medium text-xs text-darkSlate/80";
            
            const dataFm = new Date(itemObj.criado_em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

            tr.innerHTML = `
                <td class="p-2.5 font-bold text-deepBlue">${sanitize(itemObj.email)}</td>
                <td class="p-2.5 text-darkSlate/50">${sanitize(dataFm)}</td>
                <td class="p-2.5 text-center">
                    <button id="btn-del-wl-${itemObj.id}" class="bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wide transition-colors cursor-pointer">Revogar</button>
                </td>
            `;
            tbody.appendChild(tr);

            document.getElementById(`btn-del-wl-${itemObj.id}`).addEventListener('click', () => {
                removerEmailDaWhitelistSupabase(itemObj.id);
            });
        });

    } catch (err) {
        console.error("Erro na carga da whitelist:", err.message);
    }
}

async function adicionarEmailNaWhitelistSupabase() {
    const input = document.getElementById('input-email-whitelist-novo');
    const email = input.value.trim().toLowerCase();
    if (!email) return;

    try {
        const { error } = await falaDb
            .from('emails_autorizados')
            .insert({ email: email });

        if (error) throw error;
        input.value = "";
        await escutarNotificacoesFilaWhitelist();
        alert("E-mail corporativo devidamente autorizado no ecossistema FALA!");
    } catch (err) {
        console.error("Erro ao incluir e-mail:", err.message);
        alert("Falha de persistência: Este e-mail já existe ou a operação foi interceptada.");
    }
}
window.adicionarEmailNaWhitelistSupabase = adicionarEmailNaWhitelistSupabase;

async function removerEmailDaWhitelistSupabase(id) {
    if (!confirm("Tem certeza que deseja banir/revogar o acesso deste e-mail do sistema?")) return;
    try {
        const { error } = await falaDb
            .from('emails_autorizados')
            .delete()
            .eq('id', id);

        if (error) throw error;
        await escutarNotificacoesFilaWhitelist();
    } catch (err) {
        console.error("Erro ao deletar credencial:", err.message);
    }
}

// =========================================================================
// 📥 TRIAGEM: GERENCIADOR DE ENTREGAS E TAREFAS DOS ALUNOS
// =========================================================================
async function escutarNotificacoesTarefasFilaTriagem() {
    try {
        const { data: tarefas, error } = await falaDb
            .from('respostas_tarefas')
            .select('*, perfis(nome, horario_fixo)')
            .eq('status', 'pendente')
            .order('criado_em', { ascending: true });

        if (error) throw error;

        cacheGlobalTarefasPendentes = tarefas;
        const total = tarefas.length;
        
        const badge = document.getElementById('badge-contador-triagem');
        if (total > 0) {
            badge.textContent = total;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }

        // Alerta dinâmico baseado em criticidade de urgência 24h
        const containerAlerta = document.getElementById('alerta-urgencia-professor');
        containerAlerta.innerHTML = "";
        containerAlerta.className = "hidden";

        if (total > 0) {
            const tarefaUrgente = tarefas[0];
            const alunoObj = tarefaUrgente.perfis;
            if (alunoObj && alunoObj.horario_fixo) {
                // 🛡️ CORREÇÃO DE SEGURANÇA (XSS MITIGATION): Injeção via textContent e nós de texto
                const alertaBox = document.createElement('div');
                alertaBox.className = "p-4 rounded-xl text-white font-montserrat font-black text-xs uppercase tracking-wide flex items-center gap-3 bg-gradient-to-r from-red-600 to-terracotta border border-white/10 shadow-md animate-pulse mb-3";
                
                const iconeAviso = document.createElement('i');
                iconeAviso.className = "ph ph-warning-circle-bold text-base";
                
                const textoAlerta = document.createTextNode(`Urgência Pedagógica 24h: A aula de ${alunoObj.nome} acontecerá em breve (${alunoObj.horario_fixo}) e a entrega necessita de triagem imediata!`);
                
                alertaBox.appendChild(iconeAviso);
                alertaBox.appendChild(textoAlerta);
                containerAlerta.appendChild(alertaBox);
                containerAlerta.classList.remove('hidden');
            }
        }

        const tbody = document.getElementById('tabela-fila-triagem-tarefas-body');
        tbody.innerHTML = "";

        if (total === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="p-6 text-center text-darkSlate/40 font-medium italic bg-white">Nenhuma tarefa pendente de triagem.</td></tr>`;
            return;
        }

        tarefas.forEach(tarefa => {
            const alunoObj = tarefa.perfis || { nome: 'Aluno Desconhecido' };
            const tituloDesafio = tarefa.titulo_desafio || 'Desafio Técnico';
            const dataFormatada = new Date(tarefa.criado_em).toLocaleDateString('pt-BR');

            const tr = document.createElement('tr');
            tr.className = "hover:bg-alabaster/40 transition-colors border-b border-softSand/30 last:border-0";
            tr.innerHTML = `
                <td class="p-3 font-montserrat text-xs font-black text-deepBlue uppercase tracking-wide">${sanitize(alunoObj.nome)}</td>
                <td class="p-3 font-semibold text-darkSlate/90 max-w-xs truncate">${sanitize(tituloDesafio)}</td>
                <td class="p-3 text-darkSlate/50 font-bold uppercase tracking-wide">${sanitize(dataFormatada)}</td>
                <td class="p-3">
                    <button onclick="window.open('${encodeURI(tarefa.link_entrega || '#')}', '_blank')" class="text-deepBlue hover:text-terracotta font-bold inline-flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-lg border border-softSand shadow-3xs transition-colors cursor-pointer text-[11px]">
                        <i class="ph ph-google-drive-logo text-sm text-[#34A853]"></i> Abrir Artefato
                    </button>
                </td>
                <td class="p-3 text-center">
                    <button id="btn-corrigir-${tarefa.id}" class="bg-deepBlue hover:bg-darkSlate text-white text-[9px] font-black px-3 py-2 rounded-xl uppercase tracking-wider shadow-sm transition-colors cursor-pointer border-none">Concluir Missão</button>
                </td>
            `;
            tbody.appendChild(tr);
            
            document.getElementById(`btn-corrigir-${tarefa.id}`).addEventListener('click', () => {
                concluirCorrecaoMissao(tarefa.id);
            });
        });

    } catch (err) {
        console.error("Erro crítico ao rodar fila de triagem:", err.message);
    }
}

async function concluirCorrecaoMissao(respostaId) {
    const confirmar = confirm("Deseja confirma a entrega desta tarefa e marcar como 'Missão Cumprida' para o aluno?");
    if (!confirmar) return;
    try {
        const { error } = await falaDb
            .from('respostas_tarefas')
            .update({ status: 'corrigido', feedback: 'Homologado pelo professor via Backoffice.' })
            .eq('id', respostaId);

        if (error) throw error;
        await escutarNotificacoesTarefasFilaTriagem();
        alert("Entrega homologada com sucesso!");
    } catch (err) {
        console.error("Erro ao fechar missão:", err.message);
    }
}

// =========================================================================
// 📤 INTEGRATION ENGINE: CARREGAMENTO DRIVE API & PERSISTÊNCIA SUPABASE
// =========================================================================
function gerenciarSelecaoArquivoProfessor(event) {
    const file = event.target.files[0];
    if (!file) return;

    const label = document.getElementById('zona-drop-upload-drive');
    label.innerHTML = `🟢 <span class="text-emerald-600 font-black">ARQUIVO CARREGADO!</span><br><span class="text-darkSlate/60 text-[10px] font-medium">${sanitize(file.name)}</span>`;
    
    if (!googleAccessToken) {
        alert("Aviso: Você escolheu o arquivo local, mas a API do Google Drive está desconectada. Autentique o Drive na barra lateral primeiro.");
        return;
    }

    const leitor = new FileReader();
    leitor.onload = async function(e) {
        const conteudoHtml = e.target.result;
        await executarUploadBinarioGoogleDrive(file.name, conteudoHtml);
    };
    leitor.readAsText(file);
}
window.gerenciarSelecaoArquivoProfessor = gerenciarSelecaoArquivoProfessor;

async function executarUploadBinarioGoogleDrive(nomeArquivo, corpoTexto) {
    try {
        const metadados = { name: nomeArquivo, parents: [GOOGLE_FOLDER_ID] };
        const boundary = "foo_bar_boundary";
        
        const corpoMultipart = [
            `--${boundary}`,
            'Content-Type: application/json; charset=UTF-8',
            '',
            JSON.stringify(metadados),
            `--${boundary}`,
            'Content-Type: text/html',
            '',
            corpoTexto,
            `--${boundary}--`
        ].join('\r\n');

        const resposta = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${googleAccessToken}`,
                'Content-Type': `multipart/related; boundary=${boundary}`
            },
            body: corpoMultipart
        });

        if (!resposta.ok) throw new Error("A requisição na API do Google falhou.");

        const dadosArquivoCriado = await resposta.json();
        const fileId = dadosArquivoCriado.id;
        console.log("Arquivo gerado no Google Drive com sucesso. ID:", fileId);

        // Altera permissão para público ("anyone with the link") conforme regra do produto
        await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${googleAccessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: "reader", type: "anyone" })
        });

        // Captura metadados para extrair o WebViewLink direto
        const respostaMeta = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=webViewLink`, {
            headers: { 'Authorization': `Bearer ${googleAccessToken}` }
        });
        const dadosMeta = await respostaMeta.json();
        
        urlPublicaGeradaNoDrive = dadosMeta.webViewLink;
        document.getElementById('input-url-material-didactico').value = urlPublicaGeradaNoDrive;
        alert("Sucesso! Arquivo compilado e hospedado no Cloud Storage do Google Drive!");

    } catch (err) {
        console.error("Erro no upload multipart:", err.message);
        alert("Falha no barramento de upload do Google: " + err.message);
    }
}

async function salvarMaterialDidaticoNoSupabase() {
    if (!idAlunoSelecionadoDetalhesPainel) {
        alert("Escolha um aluno na lista antes de enviar o material.");
        return;
    }

    const urlMaterial = document.getElementById('input-url-material-didactico').value.trim();
    const tituloDesafio = document.getElementById('input-titulo-desafio-aula').value.trim();
    const codigoAula = document.getElementById('input-codigo-identificador-aula').value.trim();

    if (!urlMaterial || !tituloDesafio || !codigoAula) {
        alert("Todos os metadados didáticos (URL, Título e Código) devem ser preenchidos.");
        return;
    }

    try {
        const { error: erroMaterial } = await falaDb
            .from('materiais')
            .insert({
                aluno_id: idAlunoSelecionadoDetalhesPainel,
                codigo_aula: codigoAula,
                link_url: urlMaterial,
                titulo_desafio: tituloDesafio
            });

        if (erroMaterial) throw erroMaterial;

        // Dispara uma notificação em tempo real integrada à trilha andragógica do aluno
        await falaDb.from('notificacoes').insert({
            aluno_id: idAlunoSelecionadoDetalhesPainel,
            mensagem: `Nova diretriz de evolução liberada pelo professor: Aula ${codigoAula}`
        });

        alert("Diretrizes de evolução devidamente consolidadas no perfil do aluno!");
        
        // Reseta o formulário
        document.getElementById('input-url-material-didactico').value = "";
        document.getElementById('input-titulo-desafio-aula').value = "";
        document.getElementById('input-codigo-identificador-aula').value = "";
        document.getElementById('zona-drop-upload-drive').innerHTML = `
            <i class="ph ph-cloud-arrow-up-bold text-xl text-darkSlate/40"></i>
            <span class="text-[10px] font-bold text-darkSlate/60 uppercase tracking-wide">Selecionar arquivo de aula</span>
        `;
    } catch (err) {
        console.error("Erro ao registrar material didático:", err.message);
        alert("Erro ao persistir informações no banco de dados.");
    }
}
window.salvarMaterialDidaticoNoSupabase = salvarMaterialDidaticoNoSupabase;

// =========================================================================
// 🎛️ ENGINE DE INTERFACE: GERENCIADOR DE ABAS DO BACKOFFICE
// =========================================================================
function alternarAbasPainelDocente(abaAlvo) {
    const abas = ['dashboard', 'triagem', 'comunicacao', 'whitelist'];
    abas.forEach(a => {
        const secao = document.getElementById(`secao-aba-${a}`);
        const nav = document.getElementById(`nav-${a}`);
        
        if (a === abaAlvo) {
            secao.classList.remove('hidden');
            secao.classList.add('block');
            nav.className = "w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all inline-flex items-center gap-2.5 bg-terracotta text-white shadow-sm shadow-terracotta/10 border-none cursor-pointer relative";
            document.getElementById('breadcrumb-aba-ativa').textContent = nav.textContent.trim().split('\n')[0];
        } else {
            secao.classList.remove('block');
            secao.classList.add('hidden');
            nav.className = "w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all inline-flex items-center gap-2.5 text-softSand/70 hover:text-white hover:bg-darkSlate/40 border-none bg-transparent cursor-pointer relative";
        }
    });

    if (abaAlvo === 'comunicacao') {
        renderizerListaAlunosCanalChatLateral();
    }
}
window.alternarAbasPainelDocente = alternarAbasPainelDocente;