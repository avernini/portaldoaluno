/**
 * Portal do Aluno — Método FALA
 * Histórico de Aulas HTML em Sandbox, Gravador Nativo de Fala e Chat Realtime.
 */
(function () {
    "use strict";

    const falaDb = FalaCore.criarClienteSupabase();
    const esc = FalaCore.escapeHtml;

    let perfilAluno = null;
    let docenteResponsavel = null;
    let linkAgendamentoDocente = null;
    let saldoCreditosAluno = { mensal: 1, extras: 0, saldo: 1 };
    let cacheProgramacaoAulas = [];
    let aulaParaReagendar = null;
    let cacheAulasMateriais = [];
    let cacheTarefas = [];
    let cacheEntregas = [];
    let abaAtual = "inicio";
    let qtdAulasNovas = 0;
    let qtdTarefasPendentes = 0;
    let qtdMensagensNaoLidas = 0;
    let cacheNotificacoesAtivasAluno = [];

    // Controle de gravação ativa no navegador
    let mediaRecorderAtivo = null;
    let streamMicrofoneAtivo = null;
    let timerGravacaoInterval = null;
    const gravacoesPorTarefa = new Map(); // tarefaId -> { blob, url, mimeType, ext }

    // Controle de upload de foto de perfil
    let arquivoFotoSelecionado = null;
    let urlPreviewFotoTemp = null;

    // =========================================================================
    // INICIALIZAÇÃO E CONTROLE DE ACESSO DO ALUNO
    // =========================================================================
    window.addEventListener("DOMContentLoaded", async () => {
        configurarEventosEstaticos();

        try {
            const { data: { session }, error: sessionError } = await falaDb.auth.getSession();
            if (sessionError || !session?.user) {
                window.location.replace("index.html");
                return;
            }

            const { data: perfil, error: perfilError } = await falaDb
                .from("perfis")
                .select("id, email, tipo_usuario, nome, whatsapp, profissao, frustracao, avatar_url, cadastro_concluido, nivel_cefr, horario_fixo, link_aula, link_contrato, aulas_concluidas, total_aulas_contrato, objetivo, prazo_reposicao_dias, status")
                .eq("id", session.user.id)
                .maybeSingle();

            if (perfilError || !perfil || perfil.status === "inativo") {
                await falaDb.auth.signOut();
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

            perfilAluno = perfil;
            document.getElementById("app-body").classList.remove("hidden");

            preencherCabecalhoEPainelInicial();

            await Promise.all([
                carregarDocenteResponsavel(),
                carregarCreditosEProgramacao(),
                carregarHistoricoAulas(),
                carregarLaboratorioFala(),
                carregarMensagensChat(),
                carregarResumoFinanceiroAluno()
            ]);

            inicializarRealtimeAluno();
        } catch {
            window.location.replace("index.html");
        }
    });

    function configurarEventosEstaticos() {
        document.getElementById("btn-mobile-menu-aluno")?.addEventListener("click", () => {
            const sb = document.getElementById("sidebar-aluno");
            sb?.classList.toggle("hidden");
            sb?.classList.toggle("flex");
        });

        document.querySelectorAll(".nav-btn-aluno, .nav-btn-mobile").forEach((btn) => {
            btn.addEventListener("click", () => {
                alternarAbaAluno(btn.dataset.aba);
                if (window.innerWidth < 1024) {
                    const sb = document.getElementById("sidebar-aluno");
                    sb?.classList.add("hidden");
                    sb?.classList.remove("flex");
                }
            });
        });

        document.getElementById("btn-atalho-ver-historico")?.addEventListener("click", () => alternarAbaAluno("aulas"));
        document.getElementById("btn-atalho-ir-lab")?.addEventListener("click", () => alternarAbaAluno("laboratorio"));
        document.getElementById("btn-sininho-aluno")?.addEventListener("click", () => {
            if (cacheNotificacoesAtivasAluno.length > 0 && typeof cacheNotificacoesAtivasAluno[0].acao === "function") {
                cacheNotificacoesAtivasAluno[0].acao();
            } else {
                alternarAbaAluno("aulas");
            }
        });
        document.getElementById("btn-limpar-notificacoes-aluno")?.addEventListener("click", (e) => {
            e.stopPropagation();
            limparNotificacoesAluno();
        });

        document.getElementById("btn-toggle-programacao")?.addEventListener("click", () => {
            const lista = document.getElementById("lista-programacao-aluno");
            const txt = document.getElementById("txt-toggle-programacao");
            const icone = document.getElementById("icone-toggle-programacao");
            const btn = document.getElementById("btn-toggle-programacao");
            if (!lista) return;
            const estavaOculta = lista.classList.toggle("hidden");
            if (txt) txt.textContent = estavaOculta ? "Expandir" : "Recolher";
            if (icone) icone.className = `ph ${estavaOculta ? "ph-caret-down-bold" : "ph-caret-up-bold"} text-xs`;
            btn?.setAttribute("aria-expanded", String(!estavaOculta));
        });

        document.getElementById("btn-logout-aluno")?.addEventListener("click", async () => {
            pararMicrofoneSeAtivo();
            await FalaCore.encerrarSessao(falaDb);
        });

        document.getElementById("btn-fechar-aula-modal-aluno")?.addEventListener("click", fecharModalAulaHtml);
        document.getElementById("form-chat-aluno")?.addEventListener("submit", enviarMensagemAoProfessor);

        // Menu e modal de Foto de Perfil
        document.getElementById("wrapper-avatar-aluno")?.addEventListener("click", (e) => {
            if (e.target.closest("#menu-avatar-aluno")) return;
            document.getElementById("menu-avatar-aluno")?.classList.toggle("hidden");
        });
        document.getElementById("btn-abrir-modal-foto")?.addEventListener("click", abrirModalFotoPerfil);
        document.getElementById("btn-fechar-modal-foto")?.addEventListener("click", fecharModalFotoPerfil);
        document.getElementById("btn-escolher-foto")?.addEventListener("click", () => {
            document.getElementById("input-foto-perfil")?.click();
        });
        document.getElementById("input-foto-perfil")?.addEventListener("change", gerenciarSelecaoFotoPerfil);
        document.getElementById("btn-salvar-foto")?.addEventListener("click", salvarFotoPerfil);
        document.getElementById("btn-remover-foto")?.addEventListener("click", removerFotoPerfil);

        // Modal de Reagendamento (Regra 3h) e Aviso de Falta
        document.getElementById("btn-fechar-modal-reagendar")?.addEventListener("click", fecharModalReagendar);
        document.getElementById("btn-cancelar-reagendar")?.addEventListener("click", fecharModalReagendar);
        document.getElementById("btn-concluir-modal-reagendar")?.addEventListener("click", fecharModalReagendar);
        document.getElementById("btn-confirmar-reagendar")?.addEventListener("click", confirmarReagendamento3h);
        document.getElementById("btn-apenas-falta-modal")?.addEventListener("click", confirmarApenasFaltaPeloModal);

        document.getElementById("btn-fechar-modal-falta")?.addEventListener("click", fecharModalAvisarFalta);
        document.getElementById("btn-cancelar-falta")?.addEventListener("click", fecharModalAvisarFalta);
        document.getElementById("btn-confirmar-falta")?.addEventListener("click", confirmarAvisoFalta);

        // Modal de Meus Dados Cadastrais
        document.getElementById("btn-abrir-modal-dados")?.addEventListener("click", abrirModalDadosAluno);
        document.getElementById("btn-admin-editar-dados")?.addEventListener("click", abrirModalDadosAluno);
        document.getElementById("btn-fechar-modal-dados")?.addEventListener("click", fecharModalDadosAluno);
        document.getElementById("btn-cancelar-dados")?.addEventListener("click", fecharModalDadosAluno);
        document.getElementById("dados-whatsapp")?.addEventListener("input", function () {
            aplicarMascaraWhatsApp(this);
        });
        document.getElementById("form-dados-aluno")?.addEventListener("submit", salvarDadosAluno);
    }

    // =========================================================================
    // 1. MEU ESPAÇO (SAUDAÇÃO, PRÓXIMA AULA, SALA E PROGRESSO)
    // =========================================================================
    function preencherCabecalhoEPainelInicial() {
        const nomeCompleto = FalaCore.limparTextoLinhaUnica(perfilAluno.nome || "Estudante", 100);
        const primeiroNome = nomeCompleto.split(" ")[0] || "Estudante";

        document.getElementById("aluno-header-nome").textContent = primeiroNome;
        document.getElementById("aluno-avatar-fallback").textContent = primeiroNome.charAt(0).toUpperCase();
        document.getElementById("saudacao-principal-aluno").textContent = `Olá, ${primeiroNome}!`;
        document.getElementById("aluno-badge-cefr").textContent = `Nível ${perfilAluno.nivel_cefr || "A1"}`;

        if (perfilAluno.objetivo) {
            document.getElementById("sidebar-objetivo-aluno").textContent = perfilAluno.objetivo;
        }

        atualizarAvatarNoHeader();

        // Próxima Aula e Sala Ao Vivo
        const txtHorario = document.getElementById("txt-proximo-horario");
        const txtStatusAula = document.getElementById("txt-status-proxima-aula");
        if (perfilAluno.horario_fixo) {
            txtHorario.textContent = perfilAluno.horario_fixo;
            const dias = FalaCore.extrairDiasSemana(perfilAluno.horario_fixo);
            const hoje = new Date().getDay();
            if (dias.includes(hoje)) {
                txtStatusAula.textContent = "Hoje é dia de encontro ao vivo! Prepare seu fone e microfone.";
            } else {
                txtStatusAula.textContent = "Seu link fixo está pronto para o próximo encontro programado.";
            }
        } else {
            txtHorario.textContent = "Agenda em definição com o professor";
        }

        const containerSala = document.getElementById("container-botao-sala");
        const linkSala = FalaCore.validarUrlHttps(perfilAluno.link_aula, 500);
        containerSala.innerHTML = "";
        containerSala.className = "pt-2 flex flex-wrap items-center gap-3";

        if (linkSala) {
            const a = document.createElement("a");
            a.href = linkSala;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.className = "inline-flex items-center justify-center gap-2.5 bg-terracotta hover:bg-[#c44e2d] text-white font-montserrat font-black text-xs px-6 py-4 rounded-2xl uppercase tracking-wider shadow-lg transition-all";
            a.innerHTML = `<i class="ph ph-video-camera-bold text-lg"></i> Entrar na Sala Ao Vivo`;
            containerSala.appendChild(a);
        } else {
            const aviso = document.createElement("span");
            aviso.className = "inline-flex items-center gap-2 bg-white/10 text-softSand/80 text-xs font-semibold px-4 py-3 rounded-xl";
            aviso.innerHTML = `<i class="ph ph-clock text-base text-terracotta"></i> O link da sua sala será disponibilizado pelo professor em breve.`;
            containerSala.appendChild(aviso);
        }

        const btnMaterial = document.createElement("button");
        btnMaterial.type = "button";
        btnMaterial.id = "btn-acessar-material-sala";
        btnMaterial.className = "inline-flex items-center justify-center gap-2.5 bg-terracotta hover:bg-[#c44e2d] text-white font-montserrat font-black text-xs px-6 py-4 rounded-2xl uppercase tracking-wider shadow-lg transition-all";
        btnMaterial.innerHTML = `<i class="ph ph-book-open-text-bold text-lg"></i> Acessar Material`;
        btnMaterial.addEventListener("click", () => {
            if (cacheAulasMateriais.length > 0) {
                const ultima = cacheAulasMateriais[0];
                const numLabel = ultima.numero_aula ? `Aula ${String(ultima.numero_aula).padStart(2, "0")}` : "Material";
                abrirAulaInterativa(ultima, numLabel);
            } else {
                alternarAbaAluno("aulas");
                FalaCore.mostrarToast("Nenhum material publicado ainda.", "aviso");
            }
        });
        containerSala.appendChild(btnMaterial);

        // Progresso do Pacote
        const concluidas = Math.max(0, Number(perfilAluno.aulas_concluidas) || 0);
        const total = Math.max(1, Number(perfilAluno.total_aulas_contrato) || 24);
        const pct = Math.min(100, Math.round((concluidas / total) * 100));
        const restantes = Math.max(0, total - concluidas);

        document.getElementById("kpi-aulas-feitas").textContent = `${concluidas} / ${total}`;
        document.getElementById("kpi-percentual-pacote").textContent = `${pct}%`;
        document.getElementById("barra-progresso-pacote").style.width = `${pct}%`;
        document.getElementById("kpi-aulas-restantes").textContent = restantes > 0
            ? `Restam ${restantes} encontro(s) neste ciclo.`
            : "Ciclo atual concluído! Fale com seu professor sobre a renovação.";

        renderDadosAdministrativo();
    }

    // =========================================================================
    // 2. HISTÓRICO DE AULAS & VISUALIZADOR ISOLADO HTML
    // =========================================================================
    async function carregarHistoricoAulas() {
        const { data, error } = await falaDb
            .from("materiais")
            .select("*")
            .eq("aluno_id", perfilAluno.id)
            .order("numero_aula", { ascending: false, nullsFirst: false })
            .order("data_aula", { ascending: false })
            .order("criado_em", { ascending: false });

        if (error) return;
        cacheAulasMateriais = data || [];

        document.getElementById("contador-aulas-menu").textContent = String(cacheAulasMateriais.length);

        if (cacheAulasMateriais.length > 0) {
            const ultima = cacheAulasMateriais[0];
            const prefixo = ultima.numero_aula ? `Aula ${String(ultima.numero_aula).padStart(2, "0")} — ` : "";
            document.getElementById("atalho-ultima-aula-titulo").textContent = `${prefixo}${ultima.titulo || ultima.tema}`;
            document.getElementById("atalho-ultima-aula-resumo").textContent = ultima.resumo || "Clique abaixo para abrir e interagir com o material completo desta aula.";
        }

        if (abaAtual === "aulas") {
            marcarTodosMateriaisComoVistos();
        } else {
            atualizarContagemAulasNovas();
        }

        renderTimelineAulas();
    }

    function obterChaveMateriaisVistos() {
        return `fala_materiais_vistos_${perfilAluno.id}`;
    }

    function atualizarContagemAulasNovas() {
        try {
            const raw = localStorage.getItem(obterChaveMateriaisVistos());
            if (!raw) {
                const limite7Dias = Date.now() - (7 * 24 * 60 * 60 * 1000);
                qtdAulasNovas = cacheAulasMateriais.filter((m) => {
                    const ts = new Date(m.criado_em || m.data_aula || 0).getTime();
                    return ts >= limite7Dias;
                }).length;
            } else {
                const vistos = new Set(JSON.parse(raw));
                qtdAulasNovas = cacheAulasMateriais.filter((m) => !vistos.has(m.id)).length;
            }
        } catch {
            qtdAulasNovas = 0;
        }
        atualizarSininhoAluno();
    }

    function marcarTodosMateriaisComoVistos() {
        try {
            const ids = cacheAulasMateriais.map((m) => m.id);
            localStorage.setItem(obterChaveMateriaisVistos(), JSON.stringify(ids));
        } catch {
            // Ignora erro de localStorage
        }
        qtdAulasNovas = 0;
        atualizarSininhoAluno();
    }

    function renderTimelineAulas() {
        const container = document.getElementById("timeline-aulas-aluno");
        if (!container) return;
        container.innerHTML = "";

        if (cacheAulasMateriais.length === 0) {
            container.innerHTML = `
                <div class="bg-white border border-softSand rounded-3xl p-10 text-center space-y-2 shadow-xs">
                    <i class="ph ph-books text-3xl text-terracotta"></i>
                    <p class="font-montserrat text-sm font-black text-deepBlue uppercase">Seu histórico começa na primeira aula</p>
                    <p class="text-xs text-darkSlate/60 max-w-md mx-auto">Após cada encontro, seu professor publicará aqui o material interativo para você revisar quando quiser.</p>
                </div>
            `;
            return;
        }

        cacheAulasMateriais.forEach((aula) => {
            const dataFmt = aula.data_aula
                ? aula.data_aula.split("-").reverse().join("/")
                : (aula.data || new Date(aula.criado_em).toLocaleDateString("pt-BR"));

            const numLabel = aula.numero_aula
                ? `Aula ${String(aula.numero_aula).padStart(2, "0")}`
                : "Material";

            const card = document.createElement("article");
            card.className = "bg-white border border-softSand hover:border-terracotta/50 rounded-3xl p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all";
            card.innerHTML = `
                <div class="space-y-2 min-w-0">
                    <div class="flex items-center gap-2.5 flex-wrap">
                        <span class="bg-deepBlue text-white font-montserrat font-black text-[10px] px-2.5 py-1 rounded-lg uppercase">${esc(numLabel)}</span>
                        <span class="text-xs font-bold text-darkSlate/50">${esc(dataFmt)}</span>
                    </div>
                    <h2 class="font-montserrat text-base font-black text-deepBlue uppercase tracking-wide">${esc(aula.titulo || aula.tema)}</h2>
                    ${aula.resumo ? `<p class="text-xs text-darkSlate/70 leading-relaxed">${esc(aula.resumo)}</p>` : ""}
                </div>
                <div class="shrink-0">
                    <button type="button" class="btn-abrir-aula-aluno w-full sm:w-auto bg-terracotta hover:bg-[#c44e2d] text-white font-montserrat font-black text-xs px-5 py-3.5 rounded-2xl uppercase tracking-wider shadow-sm flex items-center justify-center gap-2 transition-all">
                        <i class="ph ph-play-circle-bold text-lg"></i> Abrir Aula
                    </button>
                </div>
            `;

            card.querySelector(".btn-abrir-aula-aluno")?.addEventListener("click", () => abrirAulaInterativa(aula, numLabel));
            container.appendChild(card);
        });
    }

    async function abrirAulaInterativa(aula, numLabel) {
        marcarTodosMateriaisComoVistos();
        if (!aula.arquivo_path) {
            const linkExterno = FalaCore.validarUrlHttps(aula.url_externa || aula.link_url);
            if (linkExterno) window.open(linkExterno, "_blank", "noopener,noreferrer");
            return;
        }

        try {
            FalaCore.mostrarToast("Carregando aula interativa...");
            const { data: blob, error } = await falaDb.storage.from("materiais").download(aula.arquivo_path);
            if (error || !blob) throw error;

            const htmlConteudo = await blob.text();
            document.getElementById("badge-num-aula-modal").textContent = numLabel;
            document.getElementById("titulo-aula-modal-aluno").textContent = aula.titulo || aula.tema || "Aula";
            document.getElementById("iframe-aula-aluno").srcdoc = htmlConteudo;
            document.getElementById("modal-aula-html-aluno").classList.remove("hidden");
        } catch {
            FalaCore.mostrarToast("Não foi possível abrir o material da aula agora.", "erro");
        }
    }

    function fecharModalAulaHtml() {
        try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
        document.getElementById("iframe-aula-aluno").srcdoc = "";
        document.getElementById("modal-aula-html-aluno").classList.add("hidden");
    }

    // =========================================================================
    // 3. LABORATÓRIO DE FALA (GRAVADOR DE VOZ NO NAVEGADOR + ENTREGAS)
    // =========================================================================
    async function carregarLaboratorioFala() {
        const [tarefasRes, entregasRes] = await Promise.all([
            falaDb.from("tarefas").select("*").eq("aluno_id", perfilAluno.id).order("criado_em", { ascending: false }),
            falaDb.from("entregas").select("*, tarefas(titulo, descricao, arquivo_path)").eq("aluno_id", perfilAluno.id).order("entregue_em", { ascending: false })
        ]);

        cacheTarefas = tarefasRes.data || [];
        cacheEntregas = entregasRes.data || [];

        const idsTarefasEntregues = new Set(cacheEntregas.map((e) => e.tarefa_id));
        const pendentes = cacheTarefas.filter((t) => !idsTarefasEntregues.has(t.id));
        qtdTarefasPendentes = pendentes.length;
        atualizarSininhoAluno();

        const badgeMenu = document.getElementById("badge-tarefas-pendentes");
        const badgeMobile = document.getElementById("badge-mobile-tarefas");
        if (pendentes.length > 0) {
            badgeMenu.textContent = String(pendentes.length);
            badgeMenu.classList.remove("hidden");
            if (badgeMobile) {
                badgeMobile.textContent = String(pendentes.length);
                badgeMobile.classList.remove("hidden");
            }
            document.getElementById("atalho-lab-titulo").textContent = `${pendentes.length} Prática(s) Aguardando Sua Voz`;
            document.getElementById("atalho-lab-desc").textContent = `Próximo desafio: "${pendentes[0].titulo}".`;
        } else {
            badgeMenu.classList.add("hidden");
            badgeMobile?.classList.add("hidden");
            document.getElementById("atalho-lab-titulo").textContent = "Laboratório em Dia!";
            document.getElementById("atalho-lab-desc").textContent = "Você não possui gravações pendentes no momento.";
        }

        renderTarefasPendentes(pendentes);
        await renderEntregasRealizadas(cacheEntregas);
    }

    function renderTarefasPendentes(pendentes) {
        const container = document.getElementById("lista-tarefas-pendentes-aluno");
        if (!container) return;
        container.innerHTML = "";

        if (pendentes.length === 0) {
            container.innerHTML = `
                <div class="bg-white border border-softSand rounded-3xl p-8 text-center space-y-1 shadow-xs">
                    <p class="font-montserrat text-xs font-black text-deepBlue uppercase">Nenhuma prática pendente</p>
                    <p class="text-xs text-darkSlate/55">Bom trabalho! Quando o professor enviar um novo desafio oral, ele aparecerá aqui.</p>
                </div>
            `;
            return;
        }

        pendentes.forEach((tarefa) => {
            const prazoFmt = tarefa.prazo ? FalaCore.formatarDataBr(tarefa.prazo) : null;
            const card = document.createElement("div");
            card.className = "bg-white border border-softSand rounded-3xl p-6 shadow-xs space-y-5";
            card.innerHTML = `
                <div class="space-y-2">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                        <h3 class="font-montserrat text-base font-black text-deepBlue uppercase">${esc(tarefa.titulo)}</h3>
                        ${prazoFmt ? `<span class="text-[10px] font-bold bg-alabaster border border-softSand px-2.5 py-1 rounded-lg text-darkSlate/70">Sugerido até ${esc(prazoFmt)}</span>` : ""}
                    </div>
                    <p class="text-xs text-darkSlate/80 leading-relaxed whitespace-pre-line">${esc(tarefa.descricao || "")}</p>
                    ${tarefa.arquivo_path
                        ? `<div class="pt-1">
                            <button type="button" class="btn-abrir-tarefa-html bg-deepBlue hover:bg-darkSlate text-white text-xs font-montserrat font-black px-4 py-2.5 rounded-xl uppercase tracking-wider inline-flex items-center gap-2 shadow-sm">
                                <i class="ph ph-file-html text-base text-terracotta"></i> Abrir Tarefa Interativa (HTML)
                            </button>
                           </div>`
                        : ""
                    }
                </div>

                <!-- Painel de Gravação -->
                <div class="bg-alabaster/70 border border-softSand rounded-2xl p-4 space-y-4">
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <div class="flex items-center gap-2.5">
                            <button type="button" class="btn-gravar bg-terracotta hover:bg-[#c44e2d] text-white text-xs font-montserrat font-black px-4 py-2.5 rounded-xl uppercase tracking-wider flex items-center gap-2 shadow-sm">
                                <i class="ph ph-microphone-bold text-base"></i> Gravar Voz
                            </button>
                            <button type="button" class="btn-parar hidden bg-rose-600 hover:bg-rose-700 text-white text-xs font-montserrat font-black px-4 py-2.5 rounded-xl uppercase tracking-wider flex items-center gap-2">
                                <span class="w-2.5 h-2.5 rounded-full bg-white rec-dot"></span> Parar (<span class="txt-timer">00:00</span>)
                            </button>
                        </div>

                        <label class="cursor-pointer text-[11px] font-bold text-deepBlue hover:text-terracotta underline flex items-center gap-1">
                            <i class="ph ph-upload-simple-bold"></i> Ou anexar áudio pronto
                            <input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.webm" class="input-upload-audio hidden">
                        </label>
                    </div>

                    <div class="box-preview-audio hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-softSand">
                        <audio controls class="player-preview h-10 w-full sm:max-w-xs"></audio>
                        <button type="button" class="btn-descartar-audio text-[11px] font-bold text-rose-600 hover:underline self-start sm:self-center">
                            Descartar e regravar
                        </button>
                    </div>

                    <input type="text" maxlength="500" placeholder="Alguma observação opcional sobre sua prática?" class="input-nota-entrega w-full text-xs bg-white border border-softSand rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-deepBlue">
                </div>

                <div class="flex justify-end">
                    <button type="button" class="btn-enviar-entrega bg-deepBlue hover:bg-darkSlate text-white font-montserrat font-black text-xs px-6 py-3.5 rounded-xl uppercase tracking-wider shadow-sm">
                        ${tarefa.arquivo_path ? "Enviar Entrega ao Professor" : "Enviar Gravação ao Professor"}
                    </button>
                </div>
            `;

            card.querySelector(".btn-abrir-tarefa-html")?.addEventListener("click", () => {
                abrirAulaInterativa({ arquivo_path: tarefa.arquivo_path, titulo: tarefa.titulo }, "Tarefa");
            });

            vincularControlesGravacaoCard(card, tarefa);
            container.appendChild(card);
        });
    }

    function escolherMimeGravacaoSuportado() {
        const candidatos = [
            { mime: "audio/webm;codecs=opus", base: "audio/webm", ext: "webm" },
            { mime: "audio/webm", base: "audio/webm", ext: "webm" },
            { mime: "audio/mp4", base: "audio/mp4", ext: "m4a" },
            { mime: "audio/ogg;codecs=opus", base: "audio/ogg", ext: "ogg" }
        ];
        if (typeof MediaRecorder === "undefined") return null;
        for (const c of candidatos) {
            if (!MediaRecorder.isTypeSupported || MediaRecorder.isTypeSupported(c.mime)) {
                return c;
            }
        }
        return { mime: "", base: "audio/webm", ext: "webm" };
    }

    function pararMicrofoneSeAtivo() {
        if (timerGravacaoInterval) {
            clearInterval(timerGravacaoInterval);
            timerGravacaoInterval = null;
        }
        if (mediaRecorderAtivo && mediaRecorderAtivo.state !== "inactive") {
            try { mediaRecorderAtivo.stop(); } catch { /* ignore */ }
        }
        if (streamMicrofoneAtivo) {
            streamMicrofoneAtivo.getTracks().forEach((t) => t.stop());
            streamMicrofoneAtivo = null;
        }
    }

    function vincularControlesGravacaoCard(card, tarefa) {
        const btnGravar = card.querySelector(".btn-gravar");
        const btnParar = card.querySelector(".btn-parar");
        const txtTimer = card.querySelector(".txt-timer");
        const inputUpload = card.querySelector(".input-upload-audio");
        const boxPreview = card.querySelector(".box-preview-audio");
        const playerPreview = card.querySelector(".player-preview");
        const btnDescartar = card.querySelector(".btn-descartar-audio");
        const inputNota = card.querySelector(".input-nota-entrega");
        const btnEnviar = card.querySelector(".btn-enviar-entrega");

        function definirAudioPronto(blob, baseMime, ext) {
            const anterior = gravacoesPorTarefa.get(tarefa.id);
            if (anterior?.url) URL.revokeObjectURL(anterior.url);

            const url = URL.createObjectURL(blob);
            gravacoesPorTarefa.set(tarefa.id, { blob, url, mimeType: baseMime, ext });
            playerPreview.src = url;
            boxPreview.classList.remove("hidden");
        }

        btnGravar.addEventListener("click", async () => {
            pararMicrofoneSeAtivo();
            const formato = escolherMimeGravacaoSuportado();
            if (!formato || !navigator.mediaDevices?.getUserMedia) {
                FalaCore.mostrarToast("Seu navegador não suporta gravação direta. Use a opção de anexar áudio.", "aviso");
                return;
            }

            try {
                streamMicrofoneAtivo = await navigator.mediaDevices.getUserMedia({ audio: true });
                const opcoes = formato.mime ? { mimeType: formato.mime } : undefined;
                const recorder = new MediaRecorder(streamMicrofoneAtivo, opcoes);
                mediaRecorderAtivo = recorder;
                const chunks = [];

                recorder.ondataavailable = (e) => {
                    if (e.data && e.data.size > 0) chunks.push(e.data);
                };

                recorder.onstop = () => {
                    if (streamMicrofoneAtivo) {
                        streamMicrofoneAtivo.getTracks().forEach((t) => t.stop());
                        streamMicrofoneAtivo = null;
                    }
                    btnParar.classList.add("hidden");
                    btnGravar.classList.remove("hidden");
                    if (chunks.length > 0) {
                        const tipoReal = (recorder.mimeType || formato.base).split(";")[0] || formato.base;
                        const blobFinal = new Blob(chunks, { type: tipoReal });
                        if (blobFinal.size > 10 * 1024 * 1024) {
                            FalaCore.mostrarToast("A gravação ultrapassou o limite de 10 MB. Grave um áudio mais curto.", "erro");
                            return;
                        }
                        definirAudioPronto(blobFinal, tipoReal, formato.ext);
                    }
                };

                recorder.start();
                btnGravar.classList.add("hidden");
                btnParar.classList.remove("hidden");

                let segundos = 0;
                txtTimer.textContent = "00:00";
                timerGravacaoInterval = setInterval(() => {
                    segundos++;
                    const m = String(Math.floor(segundos / 60)).padStart(2, "0");
                    const s = String(segundos % 60).padStart(2, "0");
                    txtTimer.textContent = `${m}:${s}`;
                    if (segundos >= 300) {
                        pararMicrofoneSeAtivo();
                    }
                }, 1000);
            } catch {
                FalaCore.mostrarToast("Permita o acesso ao microfone no navegador para gravar sua fala.", "erro");
            }
        });

        btnParar.addEventListener("click", () => {
            pararMicrofoneSeAtivo();
        });

        inputUpload.addEventListener("change", () => {
            const file = inputUpload.files?.[0];
            if (!file) return;
            if (file.size > 10 * 1024 * 1024) {
                FalaCore.mostrarToast("O arquivo de áudio deve ter no máximo 10 MB.", "erro");
                inputUpload.value = "";
                return;
            }
            const extMatch = file.name.match(/\.([a-z0-9]+)$/i);
            const ext = extMatch ? extMatch[1].toLowerCase() : "mp3";
            const baseMime = (file.type || "audio/mpeg").split(";")[0];
            definirAudioPronto(file, baseMime, ext);
        });

        btnDescartar.addEventListener("click", () => {
            const atual = gravacoesPorTarefa.get(tarefa.id);
            if (atual?.url) URL.revokeObjectURL(atual.url);
            gravacoesPorTarefa.delete(tarefa.id);
            playerPreview.src = "";
            boxPreview.classList.add("hidden");
            inputUpload.value = "";
        });

        btnEnviar.addEventListener("click", async () => {
            if (btnEnviar.disabled) return;
            const itemAudio = gravacoesPorTarefa.get(tarefa.id);
            const notaTexto = FalaCore.limparTextoLinhaUnica(inputNota.value, 500) || null;

            if (!itemAudio?.blob && !(tarefa.arquivo_path && notaTexto)) {
                FalaCore.mostrarToast(
                    tarefa.arquivo_path
                        ? "Grave um áudio ou escreva uma observação confirmando a conclusão da tarefa."
                        : "Grave sua voz ou anexe um arquivo de áudio antes de enviar.",
                    "aviso"
                );
                return;
            }

            btnEnviar.disabled = true;
            btnEnviar.textContent = itemAudio?.blob ? "ENVIANDO ÁUDIO..." : "ENVIANDO ENTREGA...";

            try {
                let storagePath = null;
                if (itemAudio?.blob) {
                    storagePath = `${perfilAluno.id}/${tarefa.id}-${Date.now()}.${itemAudio.ext}`;
                    const { error: upErr } = await falaDb.storage
                        .from("entregas")
                        .upload(storagePath, itemAudio.blob, {
                            contentType: itemAudio.mimeType,
                            upsert: false
                        });
                    if (upErr) throw upErr;
                }

                const { error: insErr } = await falaDb.from("entregas").insert([{
                    tarefa_id: tarefa.id,
                    aluno_id: perfilAluno.id,
                    arquivo_path: storagePath,
                    resposta_texto: notaTexto,
                    status: "aguardando_correcao"
                }]);

                if (insErr) throw insErr;

                if (itemAudio?.url) URL.revokeObjectURL(itemAudio.url);
                gravacoesPorTarefa.delete(tarefa.id);

                FalaCore.mostrarToast("Entrega enviada com sucesso ao seu professor!");
                await carregarLaboratorioFala();
            } catch {
                FalaCore.mostrarToast("Não foi possível enviar sua entrega. Tente novamente.", "erro");
                btnEnviar.disabled = false;
                btnEnviar.textContent = tarefa.arquivo_path ? "Enviar Entrega ao Professor" : "Enviar Gravação ao Professor";
            }
        });
    }

    async function renderEntregasRealizadas(entregas) {
        const container = document.getElementById("lista-entregas-realizadas-aluno");
        if (!container) return;
        container.innerHTML = "";

        if (entregas.length === 0) {
            container.innerHTML = `<p class="text-xs text-darkSlate/45 py-6 text-center">Suas práticas enviadas e os feedbacks do professor aparecerão aqui.</p>`;
            return;
        }

        for (const ent of entregas) {
            const corrigida = ent.status === "corrigida";
            const titulo = ent.tarefas?.titulo || "Prática Oral";
            const dataFmt = new Date(ent.entregue_em).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric"
            });

            let signedUrl = null;
            if (ent.arquivo_path) {
                const { data: signed } = await falaDb.storage.from("entregas").createSignedUrl(ent.arquivo_path, 3600);
                signedUrl = signed?.signedUrl || null;
            }

            const card = document.createElement("div");
            card.className = "bg-white border border-softSand rounded-3xl p-6 shadow-xs space-y-4";
            card.innerHTML = `
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h3 class="font-montserrat text-sm font-black text-deepBlue uppercase">${esc(titulo)}</h3>
                        <span class="text-[11px] text-darkSlate/50">Enviado em ${esc(dataFmt)}</span>
                    </div>
                    ${corrigida
                        ? `<span class="bg-emerald-100 text-emerald-800 text-[10px] font-black px-3 py-1 rounded-full uppercase">Avaliada pelo Professor</span>`
                        : `<span class="bg-amber-100 text-amber-800 text-[10px] font-black px-3 py-1 rounded-full uppercase">Aguardando Avaliação</span>`
                    }
                </div>

                ${signedUrl ? `<audio controls preload="metadata" src="${esc(signedUrl)}" class="h-10 w-full sm:max-w-sm"></audio>` : ""}

                ${corrigida && ent.feedback_professor
                    ? `<div class="bg-alabaster border-l-4 border-terracotta rounded-2xl p-4 space-y-1">
                        <p class="text-[10px] font-montserrat font-black uppercase text-terracotta tracking-wider">Feedback do Professor</p>
                        <p class="text-xs text-darkSlate leading-relaxed whitespace-pre-line">${esc(ent.feedback_professor)}</p>
                       </div>`
                    : ""
                }
            `;
            container.appendChild(card);
        }
    }

    // =========================================================================
    // 4. CHAT COM O PROFESSOR (REALTIME)
    // =========================================================================
    async function carregarDocenteResponsavel() {
        const { data } = await falaDb.rpc("obter_docente_responsavel");
        if (Array.isArray(data) && data.length > 0) {
            docenteResponsavel = data[0];
            const nomeProf = FalaCore.limparTextoLinhaUnica(docenteResponsavel.nome || "Professor Método FALA", 80);
            document.getElementById("docente-chat-nome").textContent = nomeProf;
            document.getElementById("docente-chat-avatar").textContent = nomeProf.charAt(0).toUpperCase();
        }
    }

    async function carregarMensagensChat() {
        const { data: mensagens, error } = await falaDb
            .from("mensagens")
            .select("*")
            .eq("aluno_id", perfilAluno.id)
            .eq("apagada", false)
            .order("criado_em", { ascending: true });

        if (error) return;
        renderMensagensChatAluno(mensagens || []);

        const naoLidas = (mensagens || []).filter((m) => m.recebido_por === perfilAluno.id && !m.lida);
        if (abaAtual === "chat") {
            qtdMensagensNaoLidas = 0;
            atualizarSininhoAluno();
            marcarMensagensProfessorComoLidas(mensagens || []);
        } else {
            qtdMensagensNaoLidas = naoLidas.length;
            atualizarSininhoAluno();
            if (naoLidas.length > 0) {
                document.getElementById("badge-msg-professor")?.classList.remove("hidden");
                document.getElementById("badge-mobile-chat")?.classList.remove("hidden");
            }
        }
    }

    function obterNotifLimpasAluno() {
        if (!perfilAluno?.id) return new Set();
        try {
            const raw = localStorage.getItem(`fala_aluno_notif_limpas_${perfilAluno.id}`);
            return new Set(raw ? JSON.parse(raw) : []);
        } catch {
            return new Set();
        }
    }

    function limparNotificacoesAluno() {
        if (!perfilAluno?.id) return;
        try {
            const limpas = Array.from(obterNotifLimpasAluno());
            cacheNotificacoesAtivasAluno.forEach((n) => {
                if (!limpas.includes(n.id)) limpas.push(n.id);
            });
            localStorage.setItem(`fala_aluno_notif_limpas_${perfilAluno.id}`, JSON.stringify(limpas.slice(-200)));
        } catch {
            // Ignora erro de localStorage
        }
        atualizarSininhoAluno();
        FalaCore.mostrarToast("Notificações limpas!");
    }

    function atualizarSininhoAluno() {
        const todas = [];

        if (qtdAulasNovas > 0) {
            todas.push({
                id: `aulas:${qtdAulasNovas}:${cacheAulasMateriais[0]?.id || ""}`,
                icone: "ph-books-bold text-terracotta",
                texto: `Você tem ${qtdAulasNovas} novo(s) material(is) de aula publicado(s).`,
                acao: () => alternarAbaAluno("aulas")
            });
        }

        if (qtdTarefasPendentes > 0) {
            todas.push({
                id: `tarefas:${qtdTarefasPendentes}:${cacheTarefas[0]?.id || ""}`,
                icone: "ph-microphone-stage-bold text-terracotta",
                texto: `Você tem ${qtdTarefasPendentes} prática(s) pendente(s) no Laboratório.`,
                acao: () => alternarAbaAluno("laboratorio")
            });
        }

        cacheEntregas
            .filter((ent) => ent.status === "corrigida")
            .slice(0, 5)
            .forEach((ent) => {
                const titulo = ent.tarefas?.titulo || "Prática oral";
                todas.push({
                    id: `corr:${ent.id}`,
                    icone: "ph-check-circle-bold text-emerald-600",
                    texto: `Feedback disponível: "${titulo}".`,
                    acao: () => alternarAbaAluno("laboratorio")
                });
            });

        if (qtdMensagensNaoLidas > 0) {
            todas.push({
                id: `chat:${qtdMensagensNaoLidas}`,
                icone: "ph-chat-circle-text-bold text-deepBlue",
                texto: `Você tem ${qtdMensagensNaoLidas} mensagem(ns) não lida(s) do professor.`,
                acao: () => alternarAbaAluno("chat")
            });
        }

        cacheProgramacaoAulas.forEach((a) => {
            if (a.status !== "remarcada" || (a.resumo || "").includes("Reposição confirmada")) return;
            const prazo = calcularPrazoReposicao(a);
            if (prazo.expirado) return;
            const dtRem = new Date(a.data_hora);
            const dataRem = dtRem.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
            const horaRem = dtRem.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
            todas.push({
                id: `rep:${a.id}`,
                icone: "ph-calendar-plus-bold text-purple-700",
                texto: `Reposição pendente (${dataRem}): escolha o horário até ${prazo.limiteBr}.`,
                acao: () => abrirSeletorHorariosReposicao(a, `${dataRem} às ${horaRem}`)
            });
        });

        const limpas = obterNotifLimpasAluno();
        const ativas = todas.filter((n) => !limpas.has(n.id));
        cacheNotificacoesAtivasAluno = ativas;

        const badge = document.getElementById("badge-notificacao-aluno");
        const btnLimpar = document.getElementById("btn-limpar-notificacoes-aluno");
        const listaEl = document.getElementById("lista-notificacoes-aluno");

        if (badge) {
            if (ativas.length <= 0) {
                badge.classList.add("hidden");
            } else {
                badge.classList.remove("hidden");
                badge.textContent = ativas.length > 99 ? "99+" : String(ativas.length);
            }
        }

        if (btnLimpar) {
            btnLimpar.classList.toggle("hidden", ativas.length === 0);
        }

        if (listaEl) {
            listaEl.innerHTML = "";
            if (ativas.length === 0) {
                listaEl.innerHTML = `<p class="p-3.5 text-center text-darkSlate/50 font-medium">Nenhuma notificação pendente.</p>`;
            } else {
                ativas.forEach((n) => {
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "w-full text-left p-3 hover:bg-alabaster transition-colors flex items-start gap-2.5";

                    const icone = document.createElement("i");
                    icone.className = `ph ${n.icone} text-base shrink-0 mt-0.5`;

                    const span = document.createElement("span");
                    span.className = "font-medium text-darkSlate leading-snug";
                    span.textContent = n.texto;

                    btn.appendChild(icone);
                    btn.appendChild(span);
                    btn.addEventListener("click", () => n.acao());
                    listaEl.appendChild(btn);
                });
            }
        }
    }

    async function marcarMensagensProfessorComoLidas(mensagens) {
        const idsNaoLidas = mensagens
            .filter((m) => m.recebido_por === perfilAluno.id && !m.lida)
            .map((m) => m.id);

        if (idsNaoLidas.length > 0) {
            await falaDb.from("mensagens").update({ lida: true }).in("id", idsNaoLidas);
        }
        document.getElementById("badge-msg-professor")?.classList.add("hidden");
        document.getElementById("badge-mobile-chat")?.classList.add("hidden");
    }

    function renderMensagensChatAluno(mensagens) {
        const container = document.getElementById("corpo-chat-aluno");
        if (!container) return;
        container.innerHTML = "";

        if (mensagens.length === 0) {
            container.innerHTML = `<p class="text-xs text-darkSlate/40 text-center py-10">Envie uma mensagem para falar diretamente com seu professor.</p>`;
            return;
        }

        mensagens.forEach((msg) => {
            const souEu = msg.enviado_por === perfilAluno.id;
            const wrapper = document.createElement("div");
            wrapper.className = `group flex flex-col w-full max-w-[82%] ${souEu ? "ml-auto items-end" : "mr-auto items-start"}`;

            const balao = document.createElement("div");
            balao.className = `p-3 rounded-2xl text-xs leading-relaxed ${souEu ? "bg-terracotta text-white rounded-br-none" : "bg-deepBlue text-softSand rounded-bl-none"}`;
            balao.textContent = msg.texto;

            const rodape = document.createElement("div");
            rodape.className = "flex items-center gap-2 mt-1 px-1";

            const hora = document.createElement("span");
            hora.className = "text-[9px] text-darkSlate/40";
            hora.textContent = new Date(msg.criado_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
            rodape.appendChild(hora);

            if (souEu) {
                const btnApagar = document.createElement("button");
                btnApagar.type = "button";
                btnApagar.title = "Apagar mensagem";
                btnApagar.className = "opacity-60 sm:opacity-0 sm:group-hover:opacity-100 text-darkSlate/40 hover:text-rose-600 transition-opacity text-[11px] leading-none";
                btnApagar.innerHTML = `<i class="ph ph-trash"></i>`;
                btnApagar.addEventListener("click", () => apagarMensagemAluno(msg.id));
                rodape.appendChild(btnApagar);
            }

            wrapper.appendChild(balao);
            wrapper.appendChild(rodape);
            container.appendChild(wrapper);
        });

        container.scrollTop = container.scrollHeight;
    }

    async function apagarMensagemAluno(msgId) {
        if (!confirm("Apagar esta mensagem?")) return;
        try {
            const { error } = await falaDb
                .from("mensagens")
                .update({ apagada: true })
                .eq("id", msgId)
                .eq("enviado_por", perfilAluno.id);
            if (error) throw error;
            FalaCore.mostrarToast("Mensagem apagada.");
            await carregarMensagensChat();
        } catch {
            FalaCore.mostrarToast("Não foi possível apagar a mensagem.", "erro");
        }
    }

    async function enviarMensagemAoProfessor(event) {
        event.preventDefault();
        if (!docenteResponsavel?.id) {
            await carregarDocenteResponsavel();
        }
        if (!docenteResponsavel?.id) {
            FalaCore.mostrarToast("Professor indisponível no momento.", "erro");
            return;
        }

        const input = document.getElementById("input-chat-aluno");
        const btn = document.getElementById("btn-enviar-chat-aluno");
        const texto = FalaCore.limparTextoMultilinha(input.value, 2000);
        if (!texto || btn.disabled) return;

        input.value = "";
        btn.disabled = true;

        try {
            const { error } = await falaDb.from("mensagens").insert([{
                aluno_id: perfilAluno.id,
                enviado_por: perfilAluno.id,
                recebido_por: docenteResponsavel.id,
                texto
            }]);
            if (error) throw error;
            await carregarMensagensChat();
        } catch {
            input.value = texto;
            FalaCore.mostrarToast("Não foi possível enviar sua mensagem.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    function inicializarRealtimeAluno() {
        falaDb
            .channel("aluno-hub-realtime")
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "mensagens", filter: `aluno_id=eq.${perfilAluno.id}` }, (payload) => {
                carregarMensagensChat();
                if (payload.new?.enviado_por !== perfilAluno.id && abaAtual !== "chat") {
                    document.getElementById("badge-msg-professor")?.classList.remove("hidden");
                    document.getElementById("badge-mobile-chat")?.classList.remove("hidden");
                    FalaCore.mostrarToast("Nova mensagem do seu professor!");
                }
            })
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "mensagens", filter: `aluno_id=eq.${perfilAluno.id}` }, (payload) => {
                if (payload.new?.apagada) {
                    carregarMensagensChat();
                }
            })
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "entregas", filter: `aluno_id=eq.${perfilAluno.id}` }, (payload) => {
                if (payload.new?.status === "corrigida") {
                    carregarLaboratorioFala();
                    FalaCore.mostrarToast("Seu professor avaliou sua gravação no Laboratório!");
                }
            })
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "materiais", filter: `aluno_id=eq.${perfilAluno.id}` }, () => {
                carregarHistoricoAulas();
                FalaCore.mostrarToast("Novo material de aula publicado pelo professor!");
            })
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "tarefas", filter: `aluno_id=eq.${perfilAluno.id}` }, () => {
                carregarLaboratorioFala();
                FalaCore.mostrarToast("Nova atividade adicionada no Laboratório de Fala!");
            })
            .subscribe();
    }

    // =========================================================================
    // NAVEGAÇÃO ENTRE ABAS DO ALUNO
    // =========================================================================
    function alternarAbaAluno(abaAlvo) {
        abaAtual = abaAlvo;
        const abas = ["inicio", "aulas", "laboratorio", "chat", "administrativo"];

        abas.forEach((aba) => {
            const el = document.getElementById(`aba-${aba}`);
            if (el) {
                el.classList.add("hidden");
                el.classList.remove("flex");
            }

            const btn = document.getElementById(`btn-aluno-${aba}`);
            if (btn) {
                btn.className = aba === "inicio"
                    ? "nav-btn-aluno w-full flex items-center gap-3.5 hover:bg-sidebarActive/30 px-4 py-3 rounded-xl font-medium transition-all text-slate-300 hover:text-white text-left text-sm group"
                    : "nav-btn-aluno w-full flex items-center justify-between hover:bg-sidebarActive/30 px-4 py-3 rounded-xl font-medium transition-all text-slate-300 hover:text-white text-left text-sm group";

                const icone = btn.querySelector(".nav-icon");
                if (icone) {
                    icone.classList.remove("text-terracotta");
                    icone.classList.add("text-slate-400", "group-hover:text-white");
                }
            }
            const btnMobile = document.getElementById(`btn-mobile-${aba}`);
            if (btnMobile) {
                btnMobile.className = "nav-btn-mobile relative flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-softSand/65 hover:text-white transition-colors font-semibold";
            }
        });

        const target = document.getElementById(`aba-${abaAlvo}`);
        if (target) {
            target.classList.remove("hidden");
            if (abaAlvo === "chat") target.classList.add("flex");
        }

        const btnAtivo = document.getElementById(`btn-aluno-${abaAlvo}`);
        if (btnAtivo) {
            btnAtivo.className = abaAlvo === "inicio"
                ? "nav-btn-aluno w-full flex items-center gap-3.5 bg-sidebarActive/70 border border-slate-700/40 text-white px-4 py-3 rounded-xl font-bold transition-all text-left text-sm group"
                : "nav-btn-aluno w-full flex items-center justify-between bg-sidebarActive/70 border border-slate-700/40 text-white px-4 py-3 rounded-xl font-bold transition-all text-left text-sm group";

            const iconeAtivo = btnAtivo.querySelector(".nav-icon");
            if (iconeAtivo) {
                iconeAtivo.classList.remove("text-slate-400", "group-hover:text-white");
                iconeAtivo.classList.add("text-terracotta");
            }
        }

        const btnMobileAtivo = document.getElementById(`btn-mobile-${abaAlvo}`);
        if (btnMobileAtivo) {
            btnMobileAtivo.className = "nav-btn-mobile relative flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-terracotta transition-colors font-bold";
        }

        if (abaAlvo === "chat") {
            carregarMensagensChat();
        } else if (abaAlvo === "aulas") {
            marcarTodosMateriaisComoVistos();
        }
    }

    // =========================================================================
    // 5. FOTO DE PERFIL DO ALUNO (BUCKET PRIVADO/PÚBLICO 'avatars')
    // =========================================================================
    const TIPOS_FOTO_PERMITIDOS = Object.freeze({
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp"
    });
    const PREFIXO_BUCKET_AVATARS = `${FalaCore.SUPABASE_URL}/storage/v1/object/public/avatars/`;

    function atualizarAvatarNoHeader() {
        const img = document.getElementById("aluno-header-avatar");
        const fallback = document.getElementById("aluno-avatar-fallback");
        const avatarSeguro = FalaCore.validarUrlAvatar(perfilAluno?.avatar_url);

        if (avatarSeguro) {
            img.src = avatarSeguro;
            img.classList.remove("hidden");
            fallback.classList.add("hidden");
        } else {
            img.removeAttribute("src");
            img.classList.add("hidden");
            fallback.classList.remove("hidden");
        }
    }

    function extrairPathBucketAvatars(avatarUrl) {
        if (!avatarUrl || typeof avatarUrl !== "string") return null;
        if (!avatarUrl.startsWith(PREFIXO_BUCKET_AVATARS)) return null;
        const pathSemQuery = avatarUrl.slice(PREFIXO_BUCKET_AVATARS.length).split("?")[0];
        return pathSemQuery || null;
    }

    function abrirModalFotoPerfil() {
        document.getElementById("menu-avatar-aluno")?.classList.add("hidden");
        arquivoFotoSelecionado = null;
        if (urlPreviewFotoTemp) {
            URL.revokeObjectURL(urlPreviewFotoTemp);
            urlPreviewFotoTemp = null;
        }
        document.getElementById("input-foto-perfil").value = "";
        document.getElementById("btn-salvar-foto").disabled = true;

        const imgPreview = document.getElementById("preview-foto-img");
        const fallbackPreview = document.getElementById("preview-foto-fallback");
        const nomeBase = FalaCore.limparTextoLinhaUnica(perfilAluno?.nome || "A", 50);
        fallbackPreview.textContent = nomeBase.charAt(0).toUpperCase() || "A";

        const avatarAtual = FalaCore.validarUrlAvatar(perfilAluno?.avatar_url);
        const btnRemover = document.getElementById("btn-remover-foto");
        if (avatarAtual) {
            imgPreview.src = avatarAtual;
            imgPreview.classList.remove("hidden");
            fallbackPreview.classList.add("hidden");
            btnRemover.classList.remove("hidden");
        } else {
            imgPreview.removeAttribute("src");
            imgPreview.classList.add("hidden");
            fallbackPreview.classList.remove("hidden");
            btnRemover.classList.add("hidden");
        }

        document.getElementById("modal-foto-perfil-aluno").classList.remove("hidden");
    }

    function fecharModalFotoPerfil() {
        if (urlPreviewFotoTemp) {
            URL.revokeObjectURL(urlPreviewFotoTemp);
            urlPreviewFotoTemp = null;
        }
        arquivoFotoSelecionado = null;
        document.getElementById("modal-foto-perfil-aluno").classList.add("hidden");
    }

    function gerenciarSelecaoFotoPerfil(event) {
        const file = event.target.files?.[0];
        if (!file) return;

        if (!TIPOS_FOTO_PERMITIDOS[file.type]) {
            FalaCore.mostrarToast("Formato inválido. Use apenas JPG, PNG ou WebP.", "erro");
            event.target.value = "";
            return;
        }
        if (file.size > 2 * 1024 * 1024) {
            FalaCore.mostrarToast("A imagem deve ter no máximo 2 MB.", "erro");
            event.target.value = "";
            return;
        }

        if (urlPreviewFotoTemp) URL.revokeObjectURL(urlPreviewFotoTemp);
        urlPreviewFotoTemp = URL.createObjectURL(file);
        arquivoFotoSelecionado = file;

        const imgPreview = document.getElementById("preview-foto-img");
        imgPreview.src = urlPreviewFotoTemp;
        imgPreview.classList.remove("hidden");
        document.getElementById("preview-foto-fallback").classList.add("hidden");
        document.getElementById("btn-salvar-foto").disabled = false;
    }

    async function salvarFotoPerfil() {
        if (!arquivoFotoSelecionado || !perfilAluno?.id) return;
        const btn = document.getElementById("btn-salvar-foto");
        if (btn.disabled) return;

        const ext = TIPOS_FOTO_PERMITIDOS[arquivoFotoSelecionado.type] || "jpg";
        const novoPath = `${perfilAluno.id}/avatar-${Date.now()}.${ext}`;
        const pathAntigo = extrairPathBucketAvatars(perfilAluno.avatar_url);

        btn.disabled = true;
        btn.textContent = "ENVIANDO FOTO...";

        try {
            const { error: uploadError } = await falaDb.storage
                .from("avatars")
                .upload(novoPath, arquivoFotoSelecionado, {
                    contentType: arquivoFotoSelecionado.type,
                    upsert: false
                });

            if (uploadError) throw uploadError;

            const { data: pubData } = falaDb.storage.from("avatars").getPublicUrl(novoPath);
            const novaUrl = FalaCore.validarUrlAvatar(pubData?.publicUrl);
            if (!novaUrl) throw new Error("URL de avatar inválida.");

            const { error: dbError } = await falaDb
                .from("perfis")
                .update({ avatar_url: novaUrl })
                .eq("id", perfilAluno.id);

            if (dbError) throw dbError;

            if (pathAntigo) {
                await falaDb.storage.from("avatars").remove([pathAntigo]);
            }

            perfilAluno.avatar_url = novaUrl;
            atualizarAvatarNoHeader();
            fecharModalFotoPerfil();
            FalaCore.mostrarToast("Foto de perfil atualizada com sucesso!");
        } catch {
            FalaCore.mostrarToast("Não foi possível salvar sua foto. Tente novamente.", "erro");
            btn.disabled = false;
        } finally {
            btn.textContent = "Salvar Foto";
        }
    }

    async function removerFotoPerfil() {
        if (!perfilAluno?.id) return;
        const btn = document.getElementById("btn-remover-foto");
        const pathAntigo = extrairPathBucketAvatars(perfilAluno.avatar_url);
        btn.disabled = true;

        try {
            const { error } = await falaDb
                .from("perfis")
                .update({ avatar_url: null })
                .eq("id", perfilAluno.id);

            if (error) throw error;

            if (pathAntigo) {
                await falaDb.storage.from("avatars").remove([pathAntigo]);
            }

            perfilAluno.avatar_url = null;
            atualizarAvatarNoHeader();
            fecharModalFotoPerfil();
            FalaCore.mostrarToast("Foto removida.");
        } catch {
            FalaCore.mostrarToast("Não foi possível remover a foto.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    // =========================================================================
    // 6. PROGRAMAÇÃO DE AULAS, CRÉDITOS (REGRA 3H) E GOOGLE CALENDAR
    // =========================================================================
    async function carregarCreditosEProgramacao() {
        const [saldoRes, aulasRes, gcalRes] = await Promise.all([
            falaDb.from("saldo_creditos").select("mensal, extras, saldo").eq("aluno_id", perfilAluno.id).maybeSingle(),
            falaDb.from("aulas").select("*").eq("aluno_id", perfilAluno.id).order("data_hora", { ascending: true }),
            falaDb.rpc("obter_link_agendamento_docente")
        ]);

        saldoCreditosAluno = saldoRes.data || { mensal: 1, extras: 0, saldo: 1 };
        cacheProgramacaoAulas = aulasRes.data || [];
        linkAgendamentoDocente = FalaCore.validarUrlHttps(gcalRes.data, 1000);

        const totalSaldo = Number(saldoCreditosAluno.saldo) || 0;
        const elSaldo = document.getElementById("kpi-saldo-creditos");
        if (elSaldo) {
            elSaldo.textContent = `${totalSaldo} disponível(is) (${saldoCreditosAluno.mensal || 0} mês + ${saldoCreditosAluno.extras || 0} extra)`;
        }

        const badgeProg = document.getElementById("badge-creditos-programacao");
        if (badgeProg) {
            badgeProg.textContent = `Créditos Disponíveis: ${totalSaldo}`;
        }

        renderProgramacaoAulasAluno();
        atualizarBotaoAvisarFaltaCardPrincipal();
        atualizarSininhoAluno();
    }

    function calcularPrazoReposicao(aula) {
        const diasPrazo = Math.max(1, Number(perfilAluno?.prazo_reposicao_dias) || 60);
        const baseStr = aula.cancelada_em || aula.data_hora;
        const dtBase = new Date(baseStr);
        const dtLimite = new Date(dtBase.getTime() + diasPrazo * 24 * 60 * 60 * 1000);
        const diasRestantes = Math.ceil((dtLimite.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
        return {
            diasPrazo,
            dtLimite,
            limiteBr: dtLimite.toLocaleDateString("pt-BR"),
            diasRestantes,
            expirado: diasRestantes <= 0
        };
    }

    function atualizarBotaoAvisarFaltaCardPrincipal() {
        const containerSala = document.getElementById("container-botao-sala");
        if (!containerSala) return;
        document.getElementById("btn-card-avisar-falta")?.remove();

        const agoraMs = Date.now();
        const tresHorasMs = 3 * 60 * 60 * 1000;
        const temCredito = (Number(saldoCreditosAluno.saldo) || 0) >= 1;

        // Banner discreto de reposição pendente (fora dos 3 botões principais do card)
        const banner = document.getElementById("banner-reposicao-pendente");
        const textoBanner = document.getElementById("texto-banner-reposicao");
        const btnBanner = document.getElementById("btn-banner-escolher-reposicao");
        const remarcadaPendente = cacheProgramacaoAulas.find((a) => {
            if (a.status !== "remarcada" || (a.resumo || "").includes("Reposição confirmada")) return false;
            return !calcularPrazoReposicao(a).expirado;
        });

        if (banner && textoBanner && btnBanner) {
            if (remarcadaPendente) {
                const prazo = calcularPrazoReposicao(remarcadaPendente);
                const dtRem = new Date(remarcadaPendente.data_hora);
                const dataRem = dtRem.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
                const horaRem = dtRem.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
                textoBanner.textContent = `Você tem uma aula remarcada (${dataRem}) para reagendar até ${prazo.limiteBr} (faltam ${prazo.diasRestantes} dia(s)).`;
                btnBanner.onclick = () => abrirSeletorHorariosReposicao(remarcadaPendente, `${dataRem} às ${horaRem}`);
                banner.classList.remove("hidden");
            } else {
                banner.classList.add("hidden");
            }
        }

        const proximaAula = cacheProgramacaoAulas.find(
            (a) => a.status === "agendada" && new Date(a.data_hora).getTime() > agoraMs
        );
        if (!proximaAula) return;

        const dt = new Date(proximaAula.data_hora);
        const dataFmt = dt.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
        const horaFmt = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        const podeReagendar = (dt.getTime() - agoraMs) >= tresHorasMs && temCredito;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "btn-card-avisar-falta";
        btn.className = "inline-flex items-center justify-center gap-2 bg-rose-500/20 hover:bg-rose-600 text-rose-100 hover:text-white border border-rose-400/35 font-montserrat font-bold text-xs px-5 py-4 rounded-2xl uppercase tracking-wider transition-all";
        btn.innerHTML = `<i class="ph ph-calendar-x-bold text-base"></i> Avisar Falta`;
        btn.title = `Aula de ${dataFmt} às ${horaFmt}`;
        btn.addEventListener("click", () => {
            if (podeReagendar) {
                abrirModalReagendar(proximaAula, `${dataFmt} às ${horaFmt}`);
            } else {
                abrirModalAvisarFalta(proximaAula, `${dataFmt} às ${horaFmt}`);
            }
        });
        containerSala.appendChild(btn);
    }

    function renderProgramacaoAulasAluno() {
        const container = document.getElementById("lista-programacao-aluno");
        if (!container) return;
        container.innerHTML = "";

        if (cacheProgramacaoAulas.length === 0) {
            container.innerHTML = `<p class="text-xs text-darkSlate/50 py-4 text-center">Sua programação datada aparecerá aqui assim que o professor gerar o ciclo mensal.</p>`;
            return;
        }

        const agoraMs = Date.now();
        const tresHorasMs = 3 * 60 * 60 * 1000;
        const temCredito = (Number(saldoCreditosAluno.saldo) || 0) >= 1;

        const mapaBadges = {
            agendada: { txt: "Agendada", cls: "bg-blue-50 text-blue-700 border-blue-200" },
            realizada: { txt: "Realizada", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
            falta: { txt: "Falta", cls: "bg-rose-50 text-rose-700 border-rose-200" },
            remarcada: { txt: "Remarcada", cls: "bg-purple-50 text-purple-700 border-purple-200" },
            reposicao: { txt: "Reposição", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
            ferias_credito: { txt: "5ª Semana • Férias", cls: "bg-amber-50 text-amber-800 border-amber-200" },
            recesso_ferias: { txt: "Recesso / Férias", cls: "bg-amber-100 text-amber-900 border-amber-300" },
            cancelada: { txt: "Cancelada", cls: "bg-slate-100 text-slate-600 border-slate-200" }
        };

        cacheProgramacaoAulas.forEach((aula) => {
            const dt = new Date(aula.data_hora);
            const dataFmt = dt.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
            const horaFmt = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
            const ehFeriado = aula.status === "recesso_ferias" && (aula.resumo || "").startsWith("Feriado");
            const badge = ehFeriado
                ? { txt: "Feriado", cls: "bg-rose-100 text-rose-700 border-rose-200" }
                : (mapaBadges[aula.status] || mapaBadges.agendada);

            const faltaMais3h = (dt.getTime() - agoraMs) >= tresHorasMs;
            const ehFuturaAgendada = aula.status === "agendada" && dt.getTime() > agoraMs;
            const remarcadaSemReposicao = aula.status === "remarcada" && !(aula.resumo || "").includes("Reposição confirmada");
            const prazoRep = remarcadaSemReposicao ? calcularPrazoReposicao(aula) : null;

            const row = document.createElement("div");
            row.className = `flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border ${ehFeriado ? "border-rose-200 bg-rose-50/40" : "border-softSand bg-alabaster/40"}`;
            row.innerHTML = `
                <div class="flex items-center gap-3 flex-wrap">
                    <span class="text-xs font-black text-deepBlue capitalize">${esc(dataFmt)} • ${esc(horaFmt)}</span>
                    <span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${badge.cls}">${esc(badge.txt)}</span>
                    ${ehFeriado && aula.resumo ? `<span class="text-[10px] font-bold text-rose-600">${esc(aula.resumo)}</span>` : ""}
                </div>
                <div class="flex items-center gap-2 flex-wrap">
                    ${ehFuturaAgendada && faltaMais3h && temCredito
                        ? `<button type="button" class="btn-reagendar-aula bg-white hover:bg-terracotta hover:text-white text-terracotta border border-terracotta/40 text-[10px] font-black px-3 py-1.5 rounded-xl uppercase transition-colors">Avisar Falta / Reagendar</button>`
                        : ehFuturaAgendada
                            ? `<span class="text-[10px] text-darkSlate/45 font-semibold">${!faltaMais3h ? "Menos de 3h" : "Sem créditos"}</span>
                               <button type="button" class="btn-avisar-falta bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[10px] font-bold px-3 py-1.5 rounded-xl uppercase transition-colors">Avisar Falta</button>`
                            : ""
                    }
                    ${remarcadaSemReposicao && prazoRep && !prazoRep.expirado
                        ? `<span class="text-[10px] text-purple-800 font-semibold">Até ${esc(prazoRep.limiteBr)}</span>
                           <button type="button" class="btn-escolher-horario-reposicao bg-deepBlue hover:bg-darkSlate text-white text-[10px] font-black px-3 py-1.5 rounded-xl uppercase flex items-center gap-1"><i class="ph ph-calendar-plus-bold text-terracotta"></i> Escolher Horário</button>`
                        : remarcadaSemReposicao && prazoRep?.expirado
                            ? `<span class="text-[10px] text-rose-600 font-bold">Prazo de ${prazoRep.diasPrazo} dias expirado</span>`
                            : ""
                    }
                </div>
            `;

            row.querySelector(".btn-reagendar-aula")?.addEventListener("click", () => abrirModalReagendar(aula, `${dataFmt} às ${horaFmt}`));
            row.querySelector(".btn-avisar-falta")?.addEventListener("click", () => abrirModalAvisarFalta(aula, `${dataFmt} às ${horaFmt}`));
            row.querySelector(".btn-escolher-horario-reposicao")?.addEventListener("click", () => abrirSeletorHorariosReposicao(aula, `${dataFmt} às ${horaFmt}`));
            container.appendChild(row);
        });
    }

    function abrirModalReagendar(aula, textoData) {
        aulaParaReagendar = aula;
        document.getElementById("titulo-modal-reagendar").textContent = "Não vou / Reagendar";
        document.getElementById("subtitulo-reagendar-aula").textContent = textoData;
        document.getElementById("input-motivo-reagendar").value = "";
        document.getElementById("box-confirmacao-reagendar").classList.remove("hidden");
        document.getElementById("box-sucesso-gcal").classList.add("hidden");
        document.getElementById("modal-reagendar-aula").classList.remove("hidden");
    }

    function abrirSeletorHorariosReposicao(aula, textoData) {
        aulaParaReagendar = aula;
        document.getElementById("titulo-modal-reagendar").textContent = "Escolher Horário (60 min)";
        document.getElementById("subtitulo-reagendar-aula").textContent = `Reposição referente à aula de ${textoData}`;
        document.getElementById("box-confirmacao-reagendar").classList.add("hidden");
        document.getElementById("box-sucesso-gcal").classList.remove("hidden");
        document.getElementById("modal-reagendar-aula").classList.remove("hidden");
        carregarHorariosDisponiveisGcal(aula.id);
    }

    function fecharModalReagendar() {
        document.getElementById("modal-reagendar-aula").classList.add("hidden");
        aulaParaReagendar = null;
    }

    async function confirmarApenasFaltaPeloModal() {
        if (!aulaParaReagendar) return;
        const btn = document.getElementById("btn-apenas-falta-modal");
        if (btn.disabled) return;

        const motivo = FalaCore.limparTextoLinhaUnica(document.getElementById("input-motivo-reagendar").value, 300) || null;
        btn.disabled = true;
        btn.textContent = "ENVIANDO...";

        try {
            const { error } = await falaDb.rpc("avisar_falta_aluno", {
                p_aula_id: aulaParaReagendar.id,
                p_motivo: motivo
            });
            if (error) throw new Error(error.message || "Não foi possível registrar a falta.");

            FalaCore.mostrarToast("Ausência avisada ao professor (seu crédito foi mantido)!");
            fecharModalReagendar();
            await Promise.all([carregarCreditosEProgramacao(), carregarMensagensChat()]);
        } catch (err) {
            FalaCore.mostrarToast(err.message || "Erro ao registrar ausência.", "erro");
        } finally {
            btn.disabled = false;
            btn.textContent = "Apenas Avisar Falta (Guardar Crédito)";
        }
    }

    async function confirmarReagendamento3h() {
        if (!aulaParaReagendar) return;
        const btn = document.getElementById("btn-confirmar-reagendar");
        if (btn.disabled) return;

        const aulaId = aulaParaReagendar.id;
        const motivo = FalaCore.limparTextoLinhaUnica(document.getElementById("input-motivo-reagendar").value, 300) || null;
        btn.disabled = true;
        btn.textContent = "PROCESSANDO...";

        try {
            const { error } = await falaDb.rpc("solicitar_reagendamento_aluno", {
                p_aula_id: aulaId,
                p_motivo: motivo
            });

            if (error) {
                throw new Error(error.message || "Não foi possível reagendar.");
            }

            document.getElementById("titulo-modal-reagendar").textContent = "Escolher Horário (60 min)";
            document.getElementById("box-confirmacao-reagendar").classList.add("hidden");
            document.getElementById("box-sucesso-gcal").classList.remove("hidden");

            await carregarCreditosEProgramacao();
            await carregarHorariosDisponiveisGcal(aulaId);
        } catch (err) {
            FalaCore.mostrarToast(err.message || "Não foi possível reagendar esta aula.", "erro");
        } finally {
            btn.disabled = false;
            btn.textContent = "Reagendar Aula (-1 Crédito)";
        }
    }

    async function carregarHorariosDisponiveisGcal(aulaId) {
        const listaEl = document.getElementById("lista-horarios-reposicao");
        const avisoSem = document.getElementById("aviso-sem-gcal");
        if (!listaEl) return;

        listaEl.innerHTML = `<p class="text-xs text-darkSlate/50 text-center py-4">Buscando horários livres na agenda...</p>`;
        avisoSem?.classList.add("hidden");

        try {
            const { data, error } = await falaDb.functions.invoke("gcal-reposicao", {
                body: { action: "listar_horarios" }
            });

            if (error || !data?.ok) {
                listaEl.innerHTML = "";
                if (avisoSem) {
                    avisoSem.textContent = data?.error || "Sua aula foi remarcada! Combine o novo horário diretamente pelo Chat com o professor.";
                    avisoSem.classList.remove("hidden");
                }
                return;
            }

            const slots = data.slots || [];
            if (slots.length === 0) {
                listaEl.innerHTML = "";
                if (avisoSem) {
                    avisoSem.textContent = "Nenhum horário livre encontrado nos próximos 14 dias. Combine pelo Chat com o professor.";
                    avisoSem.classList.remove("hidden");
                }
                return;
            }

            listaEl.innerHTML = "";
            slots.forEach((slot) => {
                const btnSlot = document.createElement("button");
                btnSlot.type = "button";
                btnSlot.className = "w-full flex items-center justify-between bg-alabaster hover:bg-deepBlue hover:text-white border border-softSand rounded-2xl px-4 py-3 text-xs font-bold text-deepBlue transition-colors group";
                btnSlot.innerHTML = `
                    <span class="capitalize">${esc(slot.dia_semana)} • ${esc(slot.data_br)}</span>
                    <span class="bg-terracotta text-white text-[10px] font-black px-2.5 py-1 rounded-lg">${esc(slot.hora)}</span>
                `;
                btnSlot.addEventListener("click", async () => {
                    listaEl.querySelectorAll("button").forEach((b) => { b.disabled = true; });
                    btnSlot.classList.add("opacity-60");
                    try {
                        const { data: agRes, error: agErr } = await falaDb.functions.invoke("gcal-reposicao", {
                            body: { action: "agendar", aula_id: aulaId, slot_inicio: slot.inicio }
                        });
                        if (agErr || !agRes?.ok) {
                            throw new Error(agRes?.error || "Não foi possível confirmar este horário.");
                        }
                        FalaCore.mostrarToast(`Reposição confirmada para ${slot.data_br} às ${slot.hora}!`);
                        fecharModalReagendar();
                        await Promise.all([carregarCreditosEProgramacao(), carregarMensagensChat()]);
                    } catch (err) {
                        FalaCore.mostrarToast(err.message || "Erro ao agendar reposição.", "erro");
                        await carregarHorariosDisponiveisGcal(aulaId);
                    }
                });
                listaEl.appendChild(btnSlot);
            });
        } catch {
            listaEl.innerHTML = "";
            if (avisoSem) {
                avisoSem.textContent = "Sua aula foi remarcada! Combine o novo horário diretamente pelo Chat com o professor.";
                avisoSem.classList.remove("hidden");
            }
        }
    }

    let aulaParaAvisarFalta = null;

    function abrirModalAvisarFalta(aula, textoData) {
        aulaParaAvisarFalta = aula;
        document.getElementById("subtitulo-avisar-falta").textContent = textoData;
        document.getElementById("input-motivo-falta").value = "";
        document.getElementById("modal-avisar-falta").classList.remove("hidden");
    }

    function fecharModalAvisarFalta() {
        document.getElementById("modal-avisar-falta").classList.add("hidden");
        aulaParaAvisarFalta = null;
    }

    async function confirmarAvisoFalta() {
        if (!aulaParaAvisarFalta) return;
        const btn = document.getElementById("btn-confirmar-falta");
        if (btn.disabled) return;

        const motivo = FalaCore.limparTextoLinhaUnica(document.getElementById("input-motivo-falta").value, 300) || null;
        btn.disabled = true;
        btn.textContent = "ENVIANDO...";

        try {
            const { error } = await falaDb.rpc("avisar_falta_aluno", {
                p_aula_id: aulaParaAvisarFalta.id,
                p_motivo: motivo
            });
            if (error) throw new Error(error.message || "Não foi possível registrar a falta.");

            FalaCore.mostrarToast("Ausência avisada ao professor!");
            fecharModalAvisarFalta();
            await Promise.all([carregarCreditosEProgramacao(), carregarMensagensChat()]);
        } catch (err) {
            FalaCore.mostrarToast(err.message || "Erro ao registrar ausência.", "erro");
        } finally {
            btn.disabled = false;
            btn.textContent = "Confirmar Falta";
        }
    }

    function aplicarMascaraWhatsApp(input) {
        let valor = input.value.replace(/\D/g, "").slice(0, 11);
        if (valor.length === 0) {
            input.value = "";
            return;
        }
        if (valor.length <= 2) {
            valor = "(" + valor;
        } else if (valor.length <= 7) {
            valor = "(" + valor.substring(0, 2) + ") " + valor.substring(2);
        } else {
            valor = "(" + valor.substring(0, 2) + ") " + valor.substring(2, 7) + "-" + valor.substring(7, 11);
        }
        input.value = valor;
    }

    function abrirModalDadosAluno() {
        document.getElementById("menu-avatar-aluno")?.classList.add("hidden");
        document.getElementById("dados-email").value = perfilAluno.email || "";
        document.getElementById("dados-nome").value = perfilAluno.nome || "";
        document.getElementById("dados-whatsapp").value = perfilAluno.whatsapp || "";
        document.getElementById("dados-profissao").value = perfilAluno.profissao || "";
        document.getElementById("dados-objetivo").value = FalaCore.OBJETIVOS_PERMITIDOS.includes(perfilAluno.objetivo)
            ? perfilAluno.objetivo
            : FalaCore.OBJETIVOS_PERMITIDOS[0];
        document.getElementById("dados-frustracao").value = perfilAluno.frustracao || "";
        document.getElementById("modal-dados-aluno").classList.remove("hidden");
    }

    function fecharModalDadosAluno() {
        document.getElementById("modal-dados-aluno").classList.add("hidden");
    }

    async function salvarDadosAluno(e) {
        e.preventDefault();
        const btn = document.getElementById("btn-salvar-dados");
        if (btn.disabled) return;

        const nome = FalaCore.limparTextoLinhaUnica(document.getElementById("dados-nome").value, 100);
        const whatsapp = document.getElementById("dados-whatsapp").value.trim();
        const profissao = FalaCore.limparTextoLinhaUnica(document.getElementById("dados-profissao").value, 100);
        const objetivo = document.getElementById("dados-objetivo").value;
        const frustracao = FalaCore.limparTextoMultilinha(document.getElementById("dados-frustracao").value, 1000);

        if (!nome) {
            FalaCore.mostrarToast("Informe seu nome completo.", "aviso");
            return;
        }
        if (!/^\(\d{2}\)\s\d{4,5}-\d{4}$/.test(whatsapp)) {
            FalaCore.mostrarToast("Informe um WhatsApp válido com DDD.", "aviso");
            return;
        }
        if (!profissao) {
            FalaCore.mostrarToast("Informe sua profissão ou área.", "aviso");
            return;
        }
        if (!FalaCore.OBJETIVOS_PERMITIDOS.includes(objetivo)) {
            FalaCore.mostrarToast("Selecione um objetivo válido.", "aviso");
            return;
        }
        if (!frustracao) {
            FalaCore.mostrarToast("Preencha seu foco ou obstáculo pedagógico.", "aviso");
            return;
        }

        btn.disabled = true;
        btn.textContent = "SALVANDO...";

        try {
            const { error } = await falaDb
                .from("perfis")
                .update({ nome, whatsapp, profissao, objetivo, frustracao })
                .eq("id", perfilAluno.id);

            if (error) throw error;

            perfilAluno.nome = nome;
            perfilAluno.whatsapp = whatsapp;
            perfilAluno.profissao = profissao;
            perfilAluno.objetivo = objetivo;
            perfilAluno.frustracao = frustracao;

            preencherCabecalhoEPainelInicial();
            fecharModalDadosAluno();
            FalaCore.mostrarToast("Dados cadastrais atualizados!");
        } catch {
            FalaCore.mostrarToast("Não foi possível atualizar seus dados agora.", "erro");
        } finally {
            btn.disabled = false;
            btn.textContent = "Salvar Dados";
        }
    }

    async function carregarResumoFinanceiroAluno() {
        try {
            const { data, error } = await falaDb.rpc("meu_resumo_financeiro");
            if (error || !data) return;

            const status = String(data.status_financeiro || "Pendente");
            const valor = Number(data.valor_mensalidade) || 0;
            const dia = Number(data.dia_vencimento) || 10;

            const badgeStatus = document.getElementById("admin-status-financeiro");
            if (badgeStatus) {
                badgeStatus.textContent = status;
                const mapaCores = {
                    "Pago": "bg-emerald-50 text-emerald-700 border-emerald-200",
                    "Isento": "bg-blue-50 text-blue-700 border-blue-200",
                    "Pendente": "bg-amber-50 text-amber-800 border-amber-200",
                    "Atrasado": "bg-rose-50 text-rose-700 border-rose-200"
                };
                badgeStatus.className = `inline-flex items-center px-3 py-1 rounded-full text-xs font-black uppercase border ${mapaCores[status] || "bg-slate-100 text-slate-700 border-slate-200"}`;
            }

            const valorEl = document.getElementById("admin-valor-mensalidade");
            if (valorEl) {
                valorEl.textContent = valor > 0
                    ? valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
                    : "A definir";
            }

            const diaEl = document.getElementById("admin-dia-vencimento");
            if (diaEl) {
                diaEl.textContent = `Todo dia ${String(dia).padStart(2, "0")}`;
            }
        } catch {
            // Mantém valores padrão se falhar
        }
    }

    function renderDadosAdministrativo() {
        if (!perfilAluno) return;
        const concluidas = Math.max(0, Number(perfilAluno.aulas_concluidas) || 0);
        const total = Math.max(1, Number(perfilAluno.total_aulas_contrato) || 24);
        const horario = FalaCore.limparTextoLinhaUnica(perfilAluno.horario_fixo || "Agenda em definição", 100);

        const resumoContrato = document.getElementById("admin-resumo-contrato");
        if (resumoContrato) {
            resumoContrato.textContent = `Horário fixo: ${horario} • Progresso: ${concluidas} de ${total} aulas realizadas.`;
        }

        const containerContrato = document.getElementById("admin-container-contrato");
        if (containerContrato) {
            containerContrato.innerHTML = "";
            const linkContrato = FalaCore.validarUrlHttps(perfilAluno.link_contrato, 1000);
            if (linkContrato) {
                const a = document.createElement("a");
                a.href = linkContrato;
                a.target = "_blank";
                a.rel = "noopener noreferrer";
                a.className = "inline-flex items-center gap-2 bg-terracotta hover:bg-[#c44e2d] text-white font-montserrat font-black text-xs px-5 py-3 rounded-2xl uppercase tracking-wider shadow-sm transition-colors";
                a.innerHTML = `<i class="ph ph-file-text-bold text-base"></i> Acessar Contrato`;
                containerContrato.appendChild(a);
            } else {
                const span = document.createElement("span");
                span.className = "inline-flex items-center gap-1.5 text-xs font-semibold text-darkSlate/50 bg-alabaster border border-softSand px-4 py-2.5 rounded-xl";
                span.textContent = "Contrato não anexado ainda";
                containerContrato.appendChild(span);
            }
        }

        const setText = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val || "—";
        };
        setText("admin-dado-nome", perfilAluno.nome);
        setText("admin-dado-email", perfilAluno.email);
        setText("admin-dado-whatsapp", perfilAluno.whatsapp);
        setText("admin-dado-profissao", perfilAluno.profissao);
        setText("admin-dado-objetivo", perfilAluno.objetivo);
    }
})();
