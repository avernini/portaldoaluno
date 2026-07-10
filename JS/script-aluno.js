// =========================================================================
// MÉTODO FALA — ENGENHARIA LÓGICA E SUPORTE EXCLUSIVO DO ALUNO (COMPLETO)
// =========================================================================
// 🔒 SPRINT 1 & 2 — SECURE COMPILATION & RPC PROTOCOL
// As chaves fixas foram removidas. O objeto 'falaDb' é herdado nativamente de 'supabase-config.js'.
// 🔧 Referência explícita a window.falaDb (evita "falaDb is not defined" em ambientes
// de preview/bundler que isolam o escopo de cada <script>).
const falaDb = window.falaDb;

let idAlunoLogadoSessao = null;
let nomeAlunoLogadoSessao = "";
let saldoCreditosAtual = 0;

let ID_PROFESSOR_METODO_FALA = null;
let bancoNotificacoes = [];

window.addEventListener('DOMContentLoaded', async () => {
    try {
        const { data: { session }, error: sessionError } = await falaDb.auth.getSession();
        if (sessionError || !session) throw new Error("Sessão inválida.");

        idAlunoLogadoSessao = session.user.id;
        
        await tentarExecutar(descobrirIdProfessorDinamicamente, "Busca ID Professor");
        await tentarExecutar(carregarFichaEPerfilDoAluno, "Carga Perfil");
        await tentarExecutar(carregarMensagensSuportePrivado, "Carga Mensagens");
        await tentarExecutar(carregarNotificacoesDoBanco, "Carga Notificações Persistentes");
        await tentarExecutar(carregarLinhaTempoMateriaisEstudo, "Carga Materiais");
        
        inicializarCanaisEscutaRealtime();

        document.addEventListener('click', (e) => {
            const dropSininho = document.getElementById('dropdown-sininho-container');
            const btnSininho = document.getElementById('btn-dropdown-sininho-notificacoes');
            if (dropSininho && btnSininho && !btnSininho.contains(e.target) && !dropSininho.contains(e.target)) {
                dropSininho.classList.add('hidden');
            }
        });

        const btnBell = document.getElementById('btn-dropdown-sininho-notificacoes');
        if (btnBell) {
            btnBell.addEventListener('click', () => {
                const drop = document.getElementById('dropdown-sininho-container');
                drop.classList.toggle('hidden');
            });
        }

    } catch (err) {
        console.error("Erro perimetral de inicialização:", err.message);
        window.location.href = 'index.html';
    }
});

// SANITIZADORES CONTRA INJEÇÃO (XSS) E VALIDAÇÃO DE ESCOPO DE LIKS (URL SCHEME MATCH)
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

// 🛡️ NOVO PROTOCOLO SECURE WINDOW LINK: Valida esquema antes de abrir popups
function abrirLinkExternoSeguro(url) {
    if (!url) return;
    const urlLimpa = url.trim();
    if (urlLimpa.startsWith('http://') || urlLimpa.startsWith('https://')) {
        window.open(encodeURI(urlLimpa), '_blank');
    } else {
        alert("🔒 Bloqueio de Segurança: O link associado a este material possui um esquema inválido ou inseguro.");
    }
}
window.abrirLinkExternoSeguro = abrirLinkExternoSeguro;

async function tentarExecutar(funcao, rotulo) {
    try {
        await funcao();
        console.log(`✅ [${rotulo}] processado sem inconformidades.`);
    } catch (e) {
        console.error(`❌ Erro crítico em [${rotulo}]:`, e.message);
    }
}

function deslogarPortalAluno() {
    sessionStorage.clear();
    falaDb.auth.signOut().then(() => {
        window.location.href = "index.html";
    });
}
window.deslogarPortalAluno = deslogarPortalAluno;

// =========================================================================
// 🚀 INJEÇÃO ANDRAGÓGICA (SERVER-SIDE RPC INTERACTION) — ABSOLUTELY BLINDADO
// =========================================================================
async function registrarFaltaAlunoVoluntaria() {
    if (!idAlunoLogadoSessao || !ID_PROFESSOR_METODO_FALA) {
        alert("Erro de sincronização. Aguarde um instante e tente novamente.");
        return;
    }

    if (saldoCreditosAtual <= 0) {
        alert("Aviso: Você não possui créditos de reposição disponíveis para esta ausência. Entre em contato direto com o suporte do Professor Anderson.");
        return;
    }

    const motivoAusencia = prompt(`Olá, ${nomeAlunoLogadoSessao}.\nDeseja informar o motivo da sua ausência para o Professor Anderson? (Opcional):\n\nSe não quiser detalhar, clique apenas em OK.`);
    if (motivoAusencia === null) return;

    const confirmar = confirm(`Confirma o abatimento de 1 crédito do seu saldo para agendar essa reposição?\n\nSaldo Atual: ${saldoCreditosAtual}\nNovo Saldo: ${saldoCreditosAtual - 1}`);
    if (!confirmar) return;

    try {
        // 🛡️ CORREÇÃO CRÍTICA SECURE ENGINE: O cálculo e alteração foram migrados 100% para a RPC no servidor
        const { error: rpcError } = await falaDb.rpc('registrar_falta_aluno', {
            motivo: motivoAusencia.trim() !== "" ? motivoAusencia.trim() : null
        });

        if (rpcError) throw rpcError;

        alert("Ausência registrada com sucesso! Seu saldo foi recalculado no servidor e o professor notificado.");
        await carregarFichaEPerfilDoAluno();
        await carregarMensagensSuportePrivado();

    } catch (err) {
        console.error("Erro crítico na transação de créditos (RPC):", err.message);
        alert("A operação foi recusada pelo servidor de segurança: " + err.message);
    }
}
window.registrarFaltaAlunoVoluntaria = registrarFaltaAlunoVoluntaria;

// =========================================================================
// 📊 ENGINE DE CARREGAMENTO DE ESTADOS E REQUISIÇÕES SECURE-RLS
// =========================================================================
async function descobrirIdProfessorDinamicamente() {
    const { data, error } = await falaDb
        .from('perfis')
        .select('id')
        .in('tipo_usuario', ['professor', 'admin'])
        .limit(1)
        .maybeSingle();
    
    if (!error && data) {
        ID_PROFESSOR_METODO_FALA = data.id;
    } else {
        ID_PROFESSOR_METODO_FALA = "00000000-0000-0000-0000-000000000000"; 
    }
}

async function carregarFichaEPerfilDoAluno() {
    const { data: perfil, error } = await falaDb
        .from('perfis')
        .select('*')
        .eq('id', idAlunoLogadoSessao)
        .single();

    if (error) throw error;

    nomeAlunoLogadoSessao = perfil.nome || "Estudante Ativo";
    saldoCreditosAtual = Number(perfil.creditos_reposicao) || 0;

    // Vincula dados de identidade visual à topbar de forma blindada contra XSS
    document.getElementById('display-nome-aluno-perfil-top').textContent = nomeAlunoLogadoSessao;
    document.getElementById('display-email-aluno-perfil-top').textContent = perfil.email || '';
    document.getElementById('avatar-inicial-aluno').textContent = nomeAlunoLogadoSessao.charAt(0).toUpperCase();

    // Atualiza badges da sidebar
    document.getElementById('display-aulas-concluidas-contador-sidebar').textContent = Number(perfil.aulas_concluidas) || 0;
    document.getElementById('display-creditos-reposicao-contador-sidebar').textContent = saldoCreditosAtual;
}

async function carregarLinhaTempoMateriaisEstudo() {
    const { data: materiais, error } = await falaDb
        .from('materiais')
        .select('*')
        .eq('aluno_id', idAlunoLogadoSessao)
        .order('criado_em', { ascending: false });

    if (error) throw error;

    const boxDestaqueTitulo = document.getElementById('titulo-destaque-material-didatico');
    const boxDestaqueBtn = document.getElementById('container-botao-destaque-material-action');
    const containerLista = document.getElementById('linha-tempo-materiais-completa-container');

    containerLista.innerHTML = "";

    if (!materiais || materiais.length === 0) {
        boxDestaqueTitulo.textContent = "Nenhuma diretriz liberada ainda";
        boxDestaqueBtn.innerHTML = "";
        containerLista.innerHTML = `<p class="text-[10px] font-bold text-darkSlate/30 italic p-4 text-center bg-white rounded-2xl border border-softSand/60 col-span-2">Nenhuma sessão registrada nesta ficha.</p>`;
        return;
    }

    // 1. Renderiza o Destaque Principal (Aula mais Recente)
    const materialMaisRecente = materiais[0];
    boxDestaqueTitulo.textContent = `Aula Ativa: ${materialMaisRecente.codigo_aula || ''} — ${materialMaisRecente.titulo_desafio || ''}`;
    
    boxDestaqueBtn.innerHTML = "";
    const btnOpenDestaque = document.createElement('button');
    btnOpenDestaque.className = "bg-white text-deepBlue hover:bg-softSand text-[9px] font-black px-4 py-2.5 rounded-xl uppercase tracking-widest transition shadow-sm border-none cursor-pointer inline-flex items-center justify-center gap-1.5";
    btnOpenDestaque.innerHTML = `<i class="ph ph-laptop-bold text-sm"></i> Iniciar Imersão`;
    btnOpenDestaque.addEventListener('click', () => abrirLinkExternoSeguro(materialMaisRecente.link_url));
    boxDestaqueBtn.appendChild(btnOpenDestaque);

    // Popula o seletor de tarefas na aba de desafios pendentes
    const seletorTarefas = document.getElementById('seletor-tarefas-pendentes-aluno-envio');
    seletorTarefas.innerHTML = "";

    // 2. Renderiza a malha do histórico
    materiais.forEach((mat, index) => {
        const dataFm = new Date(mat.criado_em).toLocaleDateString('pt-BR');
        
        // Popula o combo-box de envios se houver título
        const opt = document.createElement('option');
        opt.value = mat.titulo_desafio;
        opt.textContent = `${mat.codigo_aula || 'Aula'} — ${mat.titulo_desafio}`;
        seletorTarefas.appendChild(opt);

        const card = document.createElement('div');
        card.className = "bg-white border border-softSand/80 rounded-2xl p-4 flex flex-col gap-3 shadow-3xs hover:border-darkSlate/10 transition";
        card.innerHTML = `
            <div class="flex items-center justify-between border-b border-softSand/40 pb-2">
                <span class="bg-alabaster text-deepBlue font-mono font-black text-[9px] px-2 py-0.5 rounded border border-softSand">${sanitize(mat.codigo_aula || 'FALA')}</span>
                <span class="text-[9px] font-bold text-darkSlate/30">${sanitize(dataFm)}</span>
            </div>
            <div class="flex-1">
                <h4 class="font-montserrat text-xs font-black text-deepBlue uppercase tracking-wide truncate">${sanitize(mat.titulo_desafio)}</h4>
                <p class="text-[10px] text-darkSlate/50 font-medium mt-0.5 leading-relaxed">Diretriz andragógica customizada.</p>
            </div>
            <button id="btn-open-hist-${index}" class="w-full text-center bg-alabaster hover:bg-softSand text-darkSlate text-[9px] font-black py-2 rounded-xl uppercase tracking-wider transition border border-softSand cursor-pointer">Rever Conteúdo</button>
        `;
        containerLista.appendChild(card);
        
        document.getElementById(`btn-open-hist-${index}`).addEventListener('click', () => abrirLinkExternoSeguro(mat.link_url));
    });

    await carregarHistoricoEntregasEStatusTarefas();
}

async function carregarHistoricoEntregasEStatusTarefas() {
    const { data: entregas, error } = await falaDb
        .from('respostas_tarefas')
        .select('*')
        .eq('aluno_id', idAlunoLogadoSessao)
        .order('criado_em', { ascending: false });

    if (error) throw error;

    const tbody = document.getElementById('tabela-historico-entregas-tarefas-body');
    tbody.innerHTML = "";

    if (!entregas || entregas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" class="p-4 text-center text-xs text-darkSlate/40 italic bg-white font-medium">Nenhum artefato despachado para a fila de triagem ainda.</td></tr>`;
        return;
    }

    entregas.forEach((resposta, idx) => {
        const tr = document.createElement('tr');
        tr.className = "hover:bg-alabaster/40 transition-colors border-b border-softSand/30 last:border-0 font-medium text-xs text-darkSlate/80";
        
        let badgeStatus = `<span class="bg-amber-50 text-amber-600 border border-amber-200 text-[8px] font-black uppercase px-2 py-0.5 rounded-full inline-block">Em Triagem</span>`;
        if (resposta.status === 'corrigido') {
            badgeStatus = `<span class="bg-emerald-50 text-emerald-600 border border-emerald-200 text-[8px] font-black uppercase px-2 py-0.5 rounded-full inline-block">Missão Cumprida</span>`;
        }

        tr.innerHTML = `
            <td class="p-2.5 font-bold text-deepBlue max-w-[140px] truncate">${sanitize(resposta.titulo_desafio)}</td>
            <td class="p-2.5">${badgeStatus}</td>
            <td class="p-2.5 text-center">
                <button id="btn-open-artif-${idx}" class="text-[8px] font-black uppercase text-deepBlue hover:underline bg-transparent border-none cursor-pointer">Abrir</button>
            </td>
        `;
        tbody.appendChild(tr);

        document.getElementById(`btn-open-artif-${idx}`).addEventListener('click', () => abrirLinkExternoSeguro(resposta.link_entrega));
    });
}

async function submeterRespostaTarefaAoSupabase() {
    const seletor = document.getElementById('seletor-tarefas-pendentes-aluno-envio');
    const inputUrl = document.getElementById('input-url-entrega-tarefa-aluno');

    const titulo = seletor.value;
    const urlEntrega = inputUrl.value.trim();

    if (!titulo || !urlEntrega) {
        alert("Preencha o link da entrega e selecione a missão correspondente.");
        return;
    }

    try {
        const { error } = await falaDb
            .from('respostas_tarefas')
            .insert({
                aluno_id: idAlunoLogadoSessao,
                titulo_desafio: titulo,
                link_entrega: urlEntrega,
                status: 'pendente'
            });

        if (error) throw error;

        inputUrl.value = "";
        await carregarHistoricoEntregasEStatusTarefas();
        alert("Artefato devidamente despachado na fila de triagem do professor!");
    } catch (err) {
        console.error("Erro no insert da tarefa:", err.message);
        alert("Erro de comunicação ao persistir o artefato.");
    }
}
window.submeterRespostaTarefaAoSupabase = submeterRespostaTarefaAoSupabase;

// =========================================================================
// 💬 COMUNICAÇÃO: CANAL DE MENTORIA TEXTUAL E REALTIME CHAT
// =========================================================================
async function carregarMensagensSuportePrivado() {
    if (!idAlunoLogadoSessao) return;
    try {
        const { data: mensagens, error } = await falaDb
            .from('mensagens')
            .select('*')
            .or(`and(enviado_por.eq.${idAlunoLogadoSessao},recebido_por.eq.${ID_PROFESSOR_METODO_FALA}),and(enviado_por.eq.${ID_PROFESSOR_METODO_FALA},recebido_por.eq.${idAlunoLogadoSessao})`)
            .order('criado_em', { ascending: true });

        if (error) throw error;

        const container = document.getElementById('baloes-mensagens-suporte-container');
        container.innerHTML = "";

        if (!mensagens || mensagens.length === 0) {
            container.innerHTML = `<p class="text-xs text-darkSlate/40 text-center m-auto font-medium">Inicie o canal enviando uma dúvida técnica ou andragógica.</p>`;
            return;
        }

        mensagens.forEach(msg => {
            const souEu = msg.enviado_por === idAlunoLogadoSessao;
            const divBalao = document.createElement('div');
            divBalao.className = `max-w-[80%] rounded-2xl p-3 text-xs font-medium shadow-3xs leading-relaxed ${souEu ? 'bg-deepBlue text-white rounded-br-none self-end' : 'bg-white text-darkSlate border border-softSand rounded-bl-none self-start'}`;
            divBalao.innerHTML = `<p class="leading-relaxed break-words whitespace-pre-wrap">${higienizarTexto(msg.texto)}</p>`;
            container.appendChild(divBalao);
        });

        container.scrollTop = container.scrollHeight;
    } catch (err) {
        console.error("Erro na carga do chat de suporte:", err.message);
    }
}

async function enviarMensagemSuporteAluno() {
    const campo = document.getElementById('input-texto-mensagem-chat-aluno');
    const texto = campo.value.trim();
    if (!texto || !idAlunoLogadoSessao) return;

    try {
        const { error } = await falaDb
            .from('mensagens')
            .insert({
                enviado_por: idAlunoLogadoSessao,
                recebido_por: ID_PROFESSOR_METODO_FALA,
                texto: texto
            });

        if (error) throw error;
        campo.value = "";
        await carregarMensagensSuportePrivado();
    } catch (err) {
        console.error("Erro ao despachar mensagem:", err.message);
    }
}
window.enviarMensagemSuporteAluno = enviarMensagemSuporteAluno;

// =========================================================================
// 🔕 ENGINE DE NOTIFICAÇÕES PERSISTENTES (DROPDOWN REALTIME)
// =========================================================================
async function carregarNotificacoesDoBanco() {
    try {
        const { data: list, error } = await falaDb
            .from('notificacoes')
            .select('*')
            .eq('aluno_id', idAlunoLogadoSessao)
            .order('criado_em', { ascending: false });

        if (error) throw error;

        bancoNotificacoes = list || [];
        renderizarNotificacoesDropdownUI();
    } catch (err) {
        console.error("Erro ao ler notificações:", err.message);
    }
}

function renderizarNotificacoesDropdownUI() {
    const total = bancoNotificacoes.length;
    const badge = document.getElementById('badge-contador-notificacoes-ativas');
    
    if (total > 0) {
        badge.textContent = total;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }

    const containerList = document.getElementById('lista-notificacoes-display-dropdown');
    containerList.innerHTML = "";

    if (total === 0) {
        containerList.innerHTML = `<p class="text-[9px] text-darkSlate/40 italic py-4 text-center font-medium">Nenhum alerta pedagógico ativo.</p>`;
        return;
    }

    bancoNotificacoes.forEach(notif => {
        const div = document.createElement('div');
        div.className = "p-2 rounded-xl bg-alabaster border border-softSand/60 text-[9px] text-deepBlue font-semibold leading-normal animate-fadeIn flex items-start gap-1.5";
        div.innerHTML = `<i class="ph ph-chat-centered-text-bold text-xs text-terracotta shrink-0 mt-0.5"></i> <span>${sanitize(notif.mensagem)}</span>`;
        containerList.appendChild(div);
    });
}

async function limparNotificacoesAluno() {
    if (bancoNotificacoes.length === 0) return;
    try {
        const { error } = await falaDb
            .from('notificacoes')
            .delete()
            .eq('aluno_id', idAlunoLogadoSessao);

        if (error) throw error;
        bancoNotificacoes = [];
        renderizarNotificacoesDropdownUI();
    } catch (err) {
        console.error("Erro ao expurgar notificações:", err.message);
    }
}
window.limparNotificacoesAluno = limparNotificacoesAluno;

// =========================================================================
// 📡 CANAIS DE ESCUTA EM TEMPO REAL (REALTIME BROKERS)
// =========================================================================
function inicializarCanaisEscutaRealtime() {
    // Escuta do Chat
    falaDb.channel('chat-aluno-realtime')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensagens' }, payload => {
            const n = payload.new;
            if ((n.enviado_por === idAlunoLogadoSessao && n.recebido_por === ID_PROFESSOR_METODO_FALA) ||
                (n.enviado_por === ID_PROFESSOR_METODO_FALA && n.recebido_por === idAlunoLogadoSessao)) {
                carregarMensagensSuportePrivado();
            }
        }).subscribe();

    // Escuta de Novas Diretrizes/Materiais
    falaDb.channel('materiais-aluno-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'materiais' }, () => {
            carregarLinhaTempoMateriaisEstudo();
        }).subscribe();

    // Escuta de Notificações
    falaDb.channel('notificacoes-aluno-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notificacoes' }, () => {
            carregarNotificacoesDoBanco();
        }).subscribe();

    // Escuta de Atualização de Perfil (Ficha Metrológica e Créditos alterados pelo Professor)
    falaDb.channel('perfil-aluno-realtime')
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'perfis', filter: `id=eq.${idAlunoLogadoSessao}` }, () => {
            carregarFichaEPerfilDoAluno();
        }).subscribe();
}

// =========================================================================
// 🎛️ ENGINE DE INTERFACE: ALTERNADOR DE VISUALIZAÇÃO DE ABAS MOBILE/DESK
// =========================================================================
function alternarAbaAluno(abaAlvo) {
    const abas = ['materiais', 'tarefas', 'chat'];
    
    abas.forEach(a => {
        const secao = document.getElementById(`secao-aba-aluno-${a}`);
        const navDesk = document.getElementById(`btn-nav-desk-${a}`);
        const navMob = document.getElementById(`btn-nav-mob-${a}`);

        if (a === abaAlvo) {
            secao.classList.remove('hidden');
            secao.classList.add('block');
            
            // Classes de Destaque Ativo (Desktop)
            navDesk.className = "w-full text-left px-4 py-3 rounded-xl text-xs font-bold uppercase tracking-wider transition-all inline-flex items-center gap-3 bg-deepBlue text-white shadow-md border-none cursor-pointer";
            // Classes de Destaque Ativo (Mobile)
            navMob.className = "flex flex-col items-center gap-0.5 text-white bg-transparent border-none cursor-pointer";
        } else {
            secao.classList.remove('block');
            secao.classList.add('hidden');
            
            // Classes de Item Inativo (Desktop)
            navDesk.className = "w-full text-left px-4 py-3 rounded-xl text-xs font-bold uppercase tracking-wider transition-all inline-flex items-center gap-3 text-darkSlate/60 hover:text-deepBlue hover:bg-white border-none bg-transparent cursor-pointer";
            // Classes de Item Inativo (Mobile)
            navMob.className = "flex flex-col items-center gap-0.5 text-softSand/60 bg-transparent border-none cursor-pointer";
        }
    });
}
window.alternarAbaAluno = alternarAbaAluno;