/**
 * Painel Docente — Método FALA
 * Lógica completa desacoplada, sem handlers inline dinâmicos e integrada ao Supabase blindado.
 */
(function () {
    "use strict";

    const falaDb = FalaCore.criarClienteSupabase();
    const esc = FalaCore.escapeHtml;

    let idProfessorLogado = null;
    let cacheAlunos = []; // perfis + gestao_alunos combinados
    let cacheConvitesPendentes = [];
    let cacheEntregasPendentes = [];
    let cacheMateriais = [];

    let idAlunoAtivoChat = null;
    let qtdMensagensNaoLidasProf = 0;
    let primeiroAlunoNaoLidoId = null;
    let qtdPacotesTerminandoProf = 0;
    let cacheAlertasOperacionais = [];
    let cacheNotificacoesAtivasProf = [];
    let cacheEventosGcalSemana = [];
    let cacheProgramacaoAtual = [];
    let contextoGeracaoPendente = null;
    let gcalTokenClient = null;
    let entregaSelecionadaModal = null;
    let alunoSelecionadoDiario = null;
    let alunoSelecionadoCredito = null;

    let modoEntradaHtml = "arquivo"; // 'arquivo' | 'codigo'
    let conteudoHtmlArquivoCarregado = "";
    let conteudoHtmlTarefaCarregado = "";

    // =========================================================================
    // INICIALIZAÇÃO E AUTENTICAÇÃO DOCENTE
    // =========================================================================
    window.addEventListener("DOMContentLoaded", async () => {
        configurarEventosEstaticos();

        const elData = document.getElementById("data-hoje-header");
        if (elData) {
            elData.textContent = new Date().toLocaleDateString("pt-BR", {
                weekday: "long",
                day: "2-digit",
                month: "long"
            });
        }

        const inputDataAula = document.getElementById("data-aula-material");
        if (inputDataAula) {
            inputDataAula.value = FalaCore.hojeBrLocal();
        }
        const inputProgInicio = document.getElementById("prog-data-inicio");
        if (inputProgInicio) {
            inputProgInicio.value = FalaCore.hojeBrLocal();
        }
        ["data-aula-material", "prog-data-inicio", "tarefa-prazo", "diario-data-aula", "recesso1-inicio", "recesso1-fim", "recesso2-inicio", "recesso2-fim"].forEach((id) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener("input", () => FalaCore.aplicarMascaraDataBr(el));
            if (typeof window.flatpickr === "function") {
                window.flatpickr(el, {
                    locale: window.flatpickr.l10ns?.pt || "pt",
                    dateFormat: "d/m/Y",
                    allowInput: true,
                    disableMobile: true
                });
            }
        });
        carregarRecessosSalvos();

        try {
            const { data: { session }, error: sessionError } = await falaDb.auth.getSession();
            if (sessionError || !session?.user) {
                window.location.replace("index.html");
                return;
            }

            const { data: perfil, error: perfilError } = await falaDb
                .from("perfis")
                .select("id, tipo_usuario, nome, avatar_url, status, link_agendamento")
                .eq("id", session.user.id)
                .maybeSingle();

            if (perfilError || !perfil || perfil.tipo_usuario !== "professor" || perfil.status !== "ativo") {
                window.location.replace("aluno.html");
                return;
            }

            idProfessorLogado = session.user.id;
            document.getElementById("app-body").classList.remove("hidden");

            const nomeBase = FalaCore.limparTextoLinhaUnica(
                perfil.nome || session.user.user_metadata?.full_name || session.user.email?.split("@")[0] || "Docente",
                60
            );
            const primeiroNome = nomeBase.split(" ")[0] || "Docente";
            document.getElementById("prof-header-nome").textContent = primeiroNome;
            document.getElementById("prof-avatar-fallback").textContent = primeiroNome.charAt(0).toUpperCase();

            const avatarSeguro = FalaCore.validarUrlAvatar(perfil.avatar_url || session.user.user_metadata?.avatar_url);
            if (avatarSeguro) {
                const img = document.getElementById("prof-header-avatar");
                img.src = avatarSeguro;
                img.classList.remove("hidden");
                document.getElementById("prof-avatar-fallback").classList.add("hidden");
            }

            await recarregarDadosPainel();
            inicializarCanaisRealtime();
        } catch {
            window.location.replace("index.html");
        }
    });

    function configurarEventosEstaticos() {
        // Menu mobile
        document.getElementById("btn-mobile-menu")?.addEventListener("click", () => {
            document.getElementById("sidebar-professor")?.classList.toggle("hidden");
            document.getElementById("sidebar-professor")?.classList.toggle("flex");
        });

        // Navegação entre abas
        document.querySelectorAll(".nav-btn-prof").forEach((btn) => {
            btn.addEventListener("click", () => {
                alternarAbaProfessor(btn.dataset.aba);
                if (window.innerWidth < 1024) {
                    document.getElementById("sidebar-professor")?.classList.add("hidden");
                    document.getElementById("sidebar-professor")?.classList.remove("flex");
                }
            });
        });

        document.getElementById("btn-atalho-agenda")?.addEventListener("click", () => alternarAbaProfessor("agenda"));
        const irParaChatNaoLido = () => {
            alternarAbaProfessor("caixa-entrada");
            if (primeiroAlunoNaoLidoId) {
                const aluno = cacheAlunos.find((a) => a.id === primeiroAlunoNaoLidoId);
                if (aluno) abrirChatAluno(aluno.id, aluno.nome || aluno.email);
            }
        };
        document.getElementById("btn-sininho-ir-lab")?.addEventListener("click", () => {
            if (cacheNotificacoesAtivasProf.length > 0 && typeof cacheNotificacoesAtivasProf[0].acao === "function") {
                cacheNotificacoesAtivasProf[0].acao();
            } else {
                alternarAbaProfessor("visao-geral");
            }
        });
        document.getElementById("btn-limpar-notificacoes-prof")?.addEventListener("click", (e) => {
            e.stopPropagation();
            limparNotificacoesProfessor();
        });

        // Logout
        document.getElementById("btn-logout-professor")?.addEventListener("click", async () => {
            await FalaCore.encerrarSessao(falaDb);
        });

        // Modal de Novo Convite
        const abrirConvite = () => {
            alternarAbaProfessor("gestao-alunos");
            document.getElementById("modal-novo-convite").classList.remove("hidden");
        };
        document.getElementById("btn-header-novo-convite")?.addEventListener("click", abrirConvite);
        document.getElementById("btn-abrir-modal-convite")?.addEventListener("click", abrirConvite);
        document.getElementById("btn-fechar-modal-convite")?.addEventListener("click", fecharModalConvite);
        document.getElementById("btn-cancelar-convite")?.addEventListener("click", fecharModalConvite);
        document.getElementById("form-novo-convite")?.addEventListener("submit", salvarNovoConvite);

        // Filtro de alunos
        document.getElementById("filtro-busca-aluno")?.addEventListener("input", filtrarCardsAlunos);

        // Modal Diário & Relatório Pós-Aula
        document.getElementById("btn-fechar-modal-diario")?.addEventListener("click", fecharModalDiario);
        document.getElementById("btn-salvar-notas-diario")?.addEventListener("click", salvarNotasPedagogicasDiario);
        document.getElementById("form-relatorio-pos-aula")?.addEventListener("submit", salvarRelatorioPosAula);
        document.getElementById("btn-presenca-sim")?.addEventListener("click", () => registrarPresencaRapida(true));
        document.getElementById("btn-presenca-falta")?.addEventListener("click", () => registrarPresencaRapida(false));

        // Aulas HTML (Upload / Código / Preview / Publicação)
        document.getElementById("tab-modo-arquivo")?.addEventListener("click", () => alternarModoHtml("arquivo"));
        document.getElementById("tab-modo-codigo")?.addEventListener("click", () => alternarModoHtml("codigo"));
        document.getElementById("textarea-codigo-html")?.addEventListener("input", (e) => {
            autoPreencherMetadadosDoHtml(e.target.value);
        });

        const boxUpload = document.getElementById("box-upload-html");
        const inputHtml = document.getElementById("file-input-html");
        boxUpload?.addEventListener("click", () => inputHtml?.click());
        boxUpload?.addEventListener("dragover", (e) => e.preventDefault());
        boxUpload?.addEventListener("drop", (e) => {
            e.preventDefault();
            if (e.dataTransfer?.files?.length) {
                lerArquivoHtmlSelecionado(e.dataTransfer.files[0]);
            }
        });
        inputHtml?.addEventListener("change", () => {
            if (inputHtml.files?.length) lerArquivoHtmlSelecionado(inputHtml.files[0]);
        });

        document.getElementById("select-aluno-material")?.addEventListener("change", sugerirProximoNumeroAula);
        document.getElementById("filtro-materiais-aluno")?.addEventListener("change", renderHistoricoMateriaisPublicados);
        document.getElementById("btn-preview-html")?.addEventListener("click", abrirPreviewFormularioAtual);
        document.getElementById("form-publicar-material")?.addEventListener("submit", publicarAulaHtml);
        document.getElementById("btn-fechar-preview-html")?.addEventListener("click", fecharPreviewHtml);
        document.getElementById("btn-abrir-preview-nova-aba")?.addEventListener("click", () => {
            const htmlAtual = document.getElementById("iframe-preview-html")?.srcdoc;
            if (htmlAtual) abrirHtmlEmNovaAba(htmlAtual);
        });

        // Laboratório de Fala
        document.getElementById("btn-toggle-nova-tarefa")?.addEventListener("click", () => {
            document.getElementById("form-nova-tarefa")?.classList.toggle("hidden");
        });
        document.getElementById("btn-cancelar-nova-tarefa")?.addEventListener("click", () => {
            document.getElementById("form-nova-tarefa")?.classList.add("hidden");
        });
        const boxTarefaHtml = document.getElementById("box-upload-tarefa-html");
        const inputTarefaHtml = document.getElementById("file-input-tarefa-html");
        boxTarefaHtml?.addEventListener("click", () => inputTarefaHtml?.click());
        boxTarefaHtml?.addEventListener("dragover", (e) => e.preventDefault());
        boxTarefaHtml?.addEventListener("drop", (e) => {
            e.preventDefault();
            if (e.dataTransfer?.files?.length) lerArquivoHtmlTarefa(e.dataTransfer.files[0]);
        });
        inputTarefaHtml?.addEventListener("change", () => {
            if (inputTarefaHtml.files?.length) lerArquivoHtmlTarefa(inputTarefaHtml.files[0]);
        });
        document.getElementById("btn-preview-tarefa-html")?.addEventListener("click", () => {
            if (conteudoHtmlTarefaCarregado) {
                const titulo = document.getElementById("tarefa-titulo").value.trim() || "Preview da Tarefa HTML";
                abrirVisualizadorHtml(titulo, conteudoHtmlTarefaCarregado);
            }
        });
        document.getElementById("btn-limpar-tarefa-html")?.addEventListener("click", limparAnexoTarefaHtml);

        document.getElementById("form-nova-tarefa")?.addEventListener("submit", criarNovaTarefaFala);
        document.getElementById("btn-fechar-modal-correcao")?.addEventListener("click", fecharModalCorrecao);
        document.getElementById("btn-confirmar-feedback")?.addEventListener("click", confirmarFeedbackEntrega);

        // Chat Realtime
        document.getElementById("form-envio-chat-docente")?.addEventListener("submit", enviarMensagemDocente);

        // Google Calendar Sync + Programação + Créditos
        document.getElementById("btn-sincronizar-gcal")?.addEventListener("click", () => carregarEventosGoogleCalendarAutomatico(true));
        document.getElementById("select-aluno-programacao")?.addEventListener("change", carregarProgramacaoAluno);
        document.getElementById("btn-gerar-programacao")?.addEventListener("click", gerarProgramacao4Semanas);
        document.getElementById("filtro-aluno-tarefas-postadas")?.addEventListener("change", carregarTarefasPostadas);
        document.getElementById("filtro-aluno-historico-feedbacks")?.addEventListener("change", carregarHistoricoFeedbacks);
        document.getElementById("btn-exportar-pdf-aulas")?.addEventListener("click", exportarRelatorioAulasPdf);
        document.getElementById("btn-fechar-modal-geracao-prog")?.addEventListener("click", fecharModalGeracaoProg);
        document.getElementById("btn-prog-cancelar-geracao")?.addEventListener("click", fecharModalGeracaoProg);
        document.getElementById("btn-prog-manter-historico")?.addEventListener("click", () => confirmarModoGeracaoProg("manter"));
        document.getElementById("btn-prog-gerar-zero")?.addEventListener("click", () => confirmarModoGeracaoProg("zero"));
        document.getElementById("btn-salvar-recessos")?.addEventListener("click", salvarRecessosProfessor);
        document.getElementById("btn-aplicar-recessos-existentes")?.addEventListener("click", aplicarRecessosAulasExistentes);
        document.getElementById("btn-fechar-modal-credito")?.addEventListener("click", fecharModalCredito);
        document.getElementById("btn-cancelar-credito")?.addEventListener("click", fecharModalCredito);
        document.getElementById("form-dar-credito")?.addEventListener("submit", concederCreditoExtraAluno);
    }

    // =========================================================================
    // CARREGAMENTO CENTRAL DE DADOS
    // =========================================================================
    async function recarregarDadosPainel() {
        await Promise.all([
            carregarAlunosEConvites(),
            carregarEntregasPendentes(),
            carregarTarefasPostadas(),
            carregarMateriaisPublicados()
        ]);
        await atualizarIndicadoresMensagensNaoLidas();
        carregarEventosGoogleCalendarAutomatico(false);
    }

    async function carregarAlunosEConvites() {
        const [perfisRes, gestaoRes, convitesRes, creditosRes] = await Promise.all([
            falaDb.from("perfis").select("*").eq("tipo_usuario", "aluno").order("nome", { ascending: true }),
            falaDb.from("gestao_alunos").select("*"),
            falaDb.from("convites").select("*").eq("papel", "aluno").order("criado_em", { ascending: false }),
            falaDb.from("saldo_creditos").select("aluno_id, mensal, extras, saldo")
        ]);

        const perfis = perfisRes.data || [];
        const mapaGestao = new Map((gestaoRes.data || []).map((g) => [g.aluno_id, g]));
        const mapaCreditos = new Map((creditosRes.data || []).map((c) => [c.aluno_id, c]));
        const emailsComPerfil = new Set(perfis.map((p) => (p.email || "").toLowerCase()));

        cacheAlunos = perfis.map((p) => {
            const g = mapaGestao.get(p.id) || {};
            const cr = mapaCreditos.get(p.id) || { mensal: 1, extras: 0, saldo: 1 };
            return {
                ...p,
                valor_mensalidade: Number(g.valor_mensalidade) || 0,
                dia_vencimento: Number(g.dia_vencimento) || 10,
                status_financeiro: g.status_financeiro || "Pendente",
                faltas_seguidas: Number(g.faltas_seguidas) || 0,
                notas_pedagogicas: g.notas_pedagogicas || "",
                saldo_creditos: Number(cr.saldo) || 0,
                creditos_mensal: Number(cr.mensal) || 0,
                creditos_extras: Number(cr.extras) || 0
            };
        });

        cacheConvitesPendentes = (convitesRes.data || []).filter(
            (c) => !c.usado_em && !emailsComPerfil.has((c.email || "").toLowerCase())
        );

        const ativos = cacheAlunos.filter((a) => a.status !== "inativo");
        document.getElementById("card-ativos-total").textContent = String(ativos.length).padStart(2, "0");

        renderVisaoGeralHoje(ativos);
        renderAgendaSemanal(ativos);
        renderConvitesPendentes();
        renderGridGestaoAlunos(cacheAlunos);
        renderFinanceiroAlunos(cacheAlunos);
        popularDropdownsAlunos(ativos);
        popularListaLateralChat(cacheAlunos);
    }

    // =========================================================================
    // 1. VISÃO GERAL & AGENDA SEMANAL (SUPORTE A MÚLTIPLOS DIAS)
    // =========================================================================
    async function renderVisaoGeralHoje(alunosAtivos) {
        const containerHoje = document.getElementById("lista-aulas-hoje");
        const containerRadar = document.getElementById("lista-alertas-radar");
        const kpiHoje = document.getElementById("card-aulas-hoje-total");

        const extrairMinutosHorario = (str) => {
            const m = String(str || "").match(/(\d{1,2}):(\d{2})/);
            if (!m) return 9999;
            return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
        };

        const diaAtual = new Date().getDay();
        const alunosHoje = alunosAtivos
            .filter((a) => FalaCore.extrairDiasSemana(a.horario_fixo).includes(diaAtual))
            .sort((a, b) => extrairMinutosHorario(a.horario_fixo) - extrairMinutosHorario(b.horario_fixo));
        kpiHoje.textContent = String(alunosHoje.length).padStart(2, "0");

        containerHoje.innerHTML = "";
        if (alunosHoje.length === 0) {
            const msg = diaAtual === 0 || diaAtual === 6
                ? "Fim de semana livre! Nenhuma aula agendada."
                : "Nenhuma aula fixa programada para hoje.";
            containerHoje.innerHTML = `<p class="text-xs text-darkSlate/50 py-8 text-center bg-alabaster/40 rounded-2xl">${esc(msg)}</p>`;
        } else {
            alunosHoje.forEach((a) => {
                const linkSala = FalaCore.validarUrlHttps(a.link_aula, 500);
                const div = document.createElement("div");
                div.className = "flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-alabaster/50 border border-softSand hover:border-terracotta/50 transition-all";
                div.innerHTML = `
                    <div class="flex items-center gap-3">
                        <span class="bg-deepBlue text-white font-montserrat font-black text-[10px] px-2.5 py-1.5 rounded-lg">${esc(a.nivel_cefr || "A1")}</span>
                        <div>
                            <p class="text-xs font-black text-deepBlue uppercase">${esc(a.nome || a.email)}</p>
                            <p class="text-[11px] font-semibold text-terracotta">${esc(a.horario_fixo || "")}</p>
                        </div>
                    </div>
                    <div class="flex items-center gap-2">
                        <button type="button" data-diario-id="${esc(a.id)}" class="btn-abrir-diario bg-white hover:bg-softSand/40 text-deepBlue border border-softSand text-[10px] font-bold px-3 py-2 rounded-xl uppercase tracking-wider">Diário</button>
                        ${linkSala
                            ? `<a href="${esc(linkSala)}" target="_blank" rel="noopener noreferrer" class="bg-terracotta hover:bg-[#c44e2d] text-white text-[10px] font-black px-3.5 py-2 rounded-xl uppercase tracking-wider flex items-center gap-1.5"><i class="ph ph-video-camera-bold"></i> Entrar na Sala</a>`
                            : `<span class="text-[10px] text-darkSlate/40 font-semibold px-2">Sem link</span>`
                        }
                    </div>
                `;
                div.querySelector(".btn-abrir-diario")?.addEventListener("click", () => abrirModalDiario(a.id));
                containerHoje.appendChild(div);
            });
        }

        const alertas = [];
        let pacotesTerminando = 0;
        alunosAtivos.forEach((a) => {
            const nome = a.nome || a.email;
            if (!a.cadastro_concluido) {
                alertas.push({ id: `diag:${a.id}`, tipo: "amber", texto: `${nome} ainda não preencheu o diagnóstico inicial.` });
            }
            if ((a.faltas_seguidas || 0) >= 2) {
                alertas.push({ id: `faltas:${a.id}:${a.faltas_seguidas}`, tipo: "rose", texto: `${nome} acumula ${a.faltas_seguidas} faltas seguidas.` });
            }
            const concluidas = Number(a.aulas_concluidas) || 0;
            const total = Number(a.total_aulas_contrato) || 24;
            if (total - concluidas <= 2 && total > 0) {
                pacotesTerminando++;
                alertas.push({ id: `pacote:${a.id}:${concluidas}:${total}`, tipo: "amber", texto: `Pacote de ${nome} próximo do fim (${concluidas}/${total}).` });
            }
            if (a.status_financeiro === "Atrasado") {
                alertas.push({ id: `fin:${a.id}:${a.status_financeiro}`, tipo: "rose", texto: `Mensalidade em atraso: ${nome}.` });
            }
        });
        qtdPacotesTerminandoProf = pacotesTerminando;
        atualizarSininho();

        try {
            const inicioHoje = new Date();
            inicioHoje.setHours(0, 0, 0, 0);
            const agoraIso = new Date().toISOString();
            const mapaAlunosAtivos = new Map(alunosAtivos.map((a) => [a.id, a.nome || a.email]));

            const [faltasRes, tarefasAtrasadasRes, entregasRes, remarcadasRes] = await Promise.all([
                falaDb
                    .from("aulas")
                    .select("aluno_id, data_hora, motivo_cancelamento")
                    .eq("status", "falta")
                    .gte("data_hora", inicioHoje.toISOString())
                    .order("data_hora", { ascending: true })
                    .limit(10),
                falaDb
                    .from("tarefas")
                    .select("id, aluno_id, titulo, prazo")
                    .not("prazo", "is", null)
                    .lt("prazo", agoraIso)
                    .order("prazo", { ascending: false })
                    .limit(20),
                falaDb.from("entregas").select("tarefa_id"),
                falaDb
                    .from("aulas")
                    .select("id, aluno_id, data_hora, cancelada_em, resumo")
                    .eq("status", "remarcada")
                    .order("data_hora", { ascending: true })
                    .limit(30)
            ]);

            const mapaObjAlunos = new Map(alunosAtivos.map((a) => [a.id, a]));
            (remarcadasRes.data || []).forEach((r) => {
                if ((r.resumo || "").includes("Reposição confirmada")) return;
                const al = mapaObjAlunos.get(r.aluno_id);
                if (!al) return;
                const nome = al.nome || al.email;
                const prazoDias = Math.max(1, Number(al.prazo_reposicao_dias) || 60);
                const dtBase = new Date(r.cancelada_em || r.data_hora);
                const dtLimite = new Date(dtBase.getTime() + prazoDias * 24 * 60 * 60 * 1000);
                const diasRestantes = Math.ceil((dtLimite.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
                const limiteBr = dtLimite.toLocaleDateString("pt-BR");

                if (diasRestantes <= 0) {
                    alertas.unshift({
                        id: `rep-venc:${r.id}`,
                        tipo: "rose",
                        texto: `Prazo de reposição vencido: ${nome} (venceu em ${limiteBr}).`
                    });
                } else if (diasRestantes <= 15) {
                    alertas.push({
                        id: `rep-prazo:${r.id}`,
                        tipo: "amber",
                        texto: `Reposição pendente: ${nome} tem ${diasRestantes} dia(s) para reagendar (até ${limiteBr}).`
                    });
                }
            });

            (faltasRes.data || []).forEach((f) => {
                const nome = mapaAlunosAtivos.get(f.aluno_id);
                if (!nome) return;
                const dt = new Date(f.data_hora);
                const dataFmt = dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
                const horaFmt = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
                const motivo = f.motivo_cancelamento ? ` — ${f.motivo_cancelamento}` : "";
                alertas.unshift({
                    id: `falta:${f.aluno_id}:${f.data_hora}`,
                    tipo: "rose",
                    texto: `Aviso de falta: ${nome} (${dataFmt} às ${horaFmt})${motivo}.`
                });
            });

            const idsEntregues = new Set((entregasRes.data || []).map((e) => e.tarefa_id));
            (tarefasAtrasadasRes.data || []).forEach((t) => {
                const nome = mapaAlunosAtivos.get(t.aluno_id);
                if (!nome || idsEntregues.has(t.id)) return;
                alertas.push({
                    id: `tarefa:${t.id}`,
                    tipo: "amber",
                    texto: `Tarefa atrasada: ${nome} — "${t.titulo}" (prazo ${FalaCore.formatarDataBr(t.prazo)}).`
                });
            });
        } catch {
            // Mantém alertas locais caso falhe consulta extra
        }

        cacheAlertasOperacionais = alertas;
        atualizarSininho();

        const dispensados = obterRadarDispensados();
        const alertasVisiveis = alertas.filter((al) => !dispensados.has(al.id));

        containerRadar.innerHTML = "";
        if (alertasVisiveis.length === 0) {
            containerRadar.innerHTML = `<p class="text-darkSlate/50 py-8 text-center bg-alabaster/40 rounded-2xl">Tudo em ordem com seus alunos!</p>`;
        } else {
            alertasVisiveis.slice(0, 10).forEach((al) => {
                const cor = al.tipo === "rose" ? "bg-rose-50 border-rose-200 text-rose-800" : "bg-amber-50 border-amber-200 text-amber-800";
                const item = document.createElement("div");
                item.className = `p-3 rounded-xl border ${cor} font-semibold leading-snug flex items-start justify-between gap-2`;

                const span = document.createElement("span");
                span.textContent = al.texto;

                const btnX = document.createElement("button");
                btnX.type = "button";
                btnX.title = "Dispensar aviso";
                btnX.setAttribute("aria-label", "Dispensar aviso");
                btnX.className = "shrink-0 opacity-70 hover:opacity-100 hover:bg-black/10 px-1.5 py-0.5 rounded text-xs font-black leading-none transition-all cursor-pointer";
                btnX.textContent = "✕";
                btnX.addEventListener("click", () => {
                    dispensarAlertaRadar(al.id);
                    item.remove();
                    if (containerRadar.children.length === 0) {
                        containerRadar.innerHTML = `<p class="text-darkSlate/50 py-8 text-center bg-alabaster/40 rounded-2xl">Tudo em ordem com seus alunos!</p>`;
                    }
                });

                item.appendChild(span);
                item.appendChild(btnX);
                containerRadar.appendChild(item);
            });
        }
    }

    function obterRadarDispensados() {
        try {
            const raw = localStorage.getItem("fala_radar_dispensados");
            return new Set(raw ? JSON.parse(raw) : []);
        } catch {
            return new Set();
        }
    }

    function dispensarAlertaRadar(id) {
        try {
            const lista = Array.from(obterRadarDispensados());
            if (!lista.includes(id)) lista.push(id);
            localStorage.setItem("fala_radar_dispensados", JSON.stringify(lista.slice(-200)));
        } catch {
            // Ignora erro de localStorage
        }
    }

    function renderAgendaSemanal(alunosAtivos) {
        const grid = document.getElementById("grid-agenda-semanal");
        if (!grid) return;
        grid.innerHTML = "";

        const dias = [
            { num: 1, nome: "Segunda-feira" },
            { num: 2, nome: "Terça-feira" },
            { num: 3, nome: "Quarta-feira" },
            { num: 4, nome: "Quinta-feira" },
            { num: 5, nome: "Sexta-feira" }
        ];
        const hojeNum = new Date().getDay();

        dias.forEach((dia) => {
            const alunosDoDia = alunosAtivos.filter((a) => FalaCore.extrairDiasSemana(a.horario_fixo).includes(dia.num));
            const ehHoje = dia.num === hojeNum;

            const col = document.createElement("div");
            col.className = `bg-white rounded-3xl border ${ehHoje ? "border-terracotta ring-1 ring-terracotta/30" : "border-softSand"} p-4 flex flex-col space-y-3 shadow-xs min-h-[320px]`;

            const header = document.createElement("div");
            header.className = "border-b border-softSand pb-2.5 flex items-center justify-between";
            header.innerHTML = `
                <span class="font-montserrat text-xs font-black uppercase ${ehHoje ? "text-terracotta" : "text-deepBlue"}">${esc(dia.nome)}</span>
                ${ehHoje ? '<span class="text-[8px] font-black bg-terracotta text-white px-1.5 py-0.5 rounded uppercase">Hoje</span>' : ""}
            `;
            col.appendChild(header);

            const body = document.createElement("div");
            body.className = "flex-1 flex flex-col space-y-2.5";

            const normalizar = (txt) => String(txt || "")
                .toLowerCase()
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .trim();

            const paraMinutos = (hhmm) => {
                const m = String(hhmm || "").match(/(\d{1,2}):(\d{2})/);
                if (!m) return null;
                return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
            };

            const alunosComHora = alunosDoDia.map((a) => {
                const horaMatch = (a.horario_fixo || "").match(/(\d{1,2}:\d{2})/);
                const horaTexto = horaMatch ? horaMatch[1].padStart(5, "0") : (a.horario_fixo || "09:00");
                const completo = normalizar(a.nome || a.email);
                const primeiro = completo.split(/\s+/)[0] || "";
                return { aluno: a, horaTexto, mins: paraMinutos(horaTexto), completo, primeiro };
            });

            const ehBloqueioOuDuplicado = (ev) => {
                const t = normalizar(ev.titulo);
                if (!t) return true;
                if (/^(not available|lunch|lunch time|almoco|indisponivel|ocupado|bloqueado|folga)\b/.test(t)) {
                    return true;
                }
                if (/\b(not available|lunch time)\b/.test(t)) return true;
                if (t.includes("reposicao")) return false;

                const evMins = paraMinutos(ev.horaTexto);
                return alunosComHora.some((item) => {
                    const mesmoNome =
                        (item.completo && t.includes(item.completo)) ||
                        (item.primeiro.length >= 3 && t.includes(item.primeiro));
                    const mesmoHorario =
                        evMins !== null && item.mins !== null && Math.abs(evMins - item.mins) < 45;
                    return mesmoNome || mesmoHorario;
                });
            };

            const chavesEvVistas = new Set();
            const eventosDoDia = cacheEventosGcalSemana.filter((ev) => {
                if (ev.diaSemana !== dia.num || ehBloqueioOuDuplicado(ev)) return false;
                const chave = `${ev.horaTexto}|${normalizar(ev.titulo)}`;
                if (chavesEvVistas.has(chave)) return false;
                chavesEvVistas.add(chave);
                return true;
            });

            const itensDia = [];

            alunosComHora.forEach((item) => {
                itensDia.push({ tipo: "aluno", horaTexto: item.horaTexto, mins: item.mins ?? 9999, aluno: item.aluno });
            });

            eventosDoDia.forEach((ev) => {
                const evMins = paraMinutos(ev.horaTexto);
                itensDia.push({ tipo: "gcal", horaTexto: ev.horaTexto, mins: evMins ?? -1, ev });
            });

            itensDia.sort((x, y) => x.mins - y.mins);

            if (itensDia.length === 0) {
                body.innerHTML = `<div class="flex-1 flex items-center justify-center text-center p-4"><span class="text-[11px] text-darkSlate/35 font-medium">Horário livre</span></div>`;
            } else {
                itensDia.forEach((item) => {
                    if (item.tipo === "aluno") {
                        const a = item.aluno;
                        const linkSala = FalaCore.validarUrlHttps(a.link_aula, 500);
                        const card = document.createElement("div");
                        card.className = "bg-alabaster border border-softSand rounded-2xl p-3 space-y-2";
                        card.innerHTML = `
                            <div class="flex items-center justify-between">
                                <span class="text-[10px] font-black text-terracotta bg-terracotta/10 px-2 py-0.5 rounded">${esc(item.horaTexto)}</span>
                                <span class="text-[9px] font-black text-deepBlue bg-white px-1.5 py-0.5 rounded border border-softSand">${esc(a.nivel_cefr || "A1")}</span>
                            </div>
                            <p class="text-xs font-bold text-deepBlue uppercase truncate">${esc(a.nome || a.email)}</p>
                            <div class="flex items-center gap-1.5 pt-1">
                                <button type="button" class="btn-card-diario flex-1 bg-white hover:bg-softSand/40 text-deepBlue border border-softSand text-[9px] font-bold py-1.5 rounded-lg uppercase">Diário</button>
                                ${linkSala ? `<a href="${esc(linkSala)}" target="_blank" rel="noopener noreferrer" class="flex-1 bg-deepBlue text-white text-[9px] font-bold py-1.5 rounded-lg uppercase text-center">Sala</a>` : ""}
                            </div>
                        `;
                        card.querySelector(".btn-card-diario")?.addEventListener("click", () => abrirModalDiario(a.id));
                        body.appendChild(card);
                    } else {
                        const ev = item.ev;
                        const linkEv = FalaCore.validarUrlHttps(ev.htmlLink, 500);
                        const cardEv = document.createElement("div");
                        cardEv.className = "bg-alabaster border border-softSand rounded-2xl p-3 space-y-2";
                        cardEv.innerHTML = `
                            <div class="flex items-center justify-between gap-1">
                                <span class="text-[10px] font-black text-terracotta bg-terracotta/10 px-2 py-0.5 rounded">${esc(ev.horaTexto)}</span>
                                <span class="text-[9px] font-black text-deepBlue bg-white px-1.5 py-0.5 rounded border border-softSand uppercase">Agenda</span>
                            </div>
                            <p class="text-xs font-bold text-deepBlue uppercase truncate" title="${esc(ev.titulo)}">${esc(ev.titulo)}</p>
                            ${linkEv ? `<a href="${esc(linkEv)}" target="_blank" rel="noopener noreferrer" class="block w-full bg-white hover:bg-softSand/40 text-deepBlue border border-softSand text-[9px] font-bold py-1.5 rounded-lg uppercase text-center">Ver Evento</a>` : ""}
                        `;
                        body.appendChild(cardEv);
                    }
                });
            }

            col.appendChild(body);
            grid.appendChild(col);
        });
    }

    async function carregarEventosGoogleCalendarAutomatico(mostrarAviso = false) {
        const btn = document.getElementById("btn-sincronizar-gcal");
        const statusEl = document.getElementById("status-sync-gcal");
        if (btn) btn.disabled = true;

        try {
            const { data, error } = await falaDb.functions.invoke("gcal-reposicao", {
                body: { action: "listar_eventos_semana" }
            });
            if (error || !data?.ok) {
                throw new Error(data?.error || "Não foi possível carregar o Google Calendar.");
            }

            cacheEventosGcalSemana = data.eventos || [];

            if (statusEl) {
                statusEl.textContent = "Google Calendar conectado";
                statusEl.classList.remove("hidden");
            }

            renderAgendaSemanal(cacheAlunos.filter((a) => a.status !== "inativo"));
            if (mostrarAviso) {
                FalaCore.mostrarToast("Agenda atualizada com o Google Calendar!");
            }
        } catch (err) {
            if (mostrarAviso) {
                FalaCore.mostrarToast(err.message || "Erro ao atualizar agenda.", "erro");
            }
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    // =========================================================================
    // 2. CONVITES AUTORIZADOS E GESTÃO DE ALUNOS
    // =========================================================================
    function fecharModalConvite() {
        document.getElementById("modal-novo-convite")?.classList.add("hidden");
    }

    function gerarTextoConviteWhatsApp(email, nome) {
        const urlPortal = new URL("index.html", window.location.href).href;
        const saudacao = nome ? `Olá, ${nome}!` : "Olá!";
        return `${saudacao} Seu acesso individual ao Portal Método FALA já está liberado para o e-mail ${email}. Acesse pelo link e clique em Entrar com Google: ${urlPortal}`;
    }

    async function copiarTextoAreaTransferencia(texto) {
        try {
            await navigator.clipboard.writeText(texto);
            FalaCore.mostrarToast("Mensagem de convite copiada para o WhatsApp!");
        } catch {
            FalaCore.mostrarToast("Convite salvo! Envie o link do portal ao aluno.", "aviso");
        }
    }

    async function salvarNovoConvite(event) {
        event.preventDefault();
        const btn = document.getElementById("btn-salvar-convite");
        if (btn.disabled) return;

        const email = FalaCore.validarEmail(document.getElementById("convite-email").value);
        const nome = FalaCore.limparTextoLinhaUnica(document.getElementById("convite-nome").value, 100) || null;
        const nivel = document.getElementById("convite-nivel").value;
        const horario = FalaCore.limparTextoLinhaUnica(document.getElementById("convite-horario").value, 100) || null;
        const linkRaw = document.getElementById("convite-link").value.trim();
        const link = linkRaw ? FalaCore.validarUrlHttps(linkRaw, 500) : null;
        const totalAulas = Math.max(1, parseInt(document.getElementById("convite-total-aulas").value, 10) || 24);
        const valor = Math.max(0, parseFloat(document.getElementById("convite-mensalidade").value) || 0);
        const vencimento = Math.min(31, Math.max(1, parseInt(document.getElementById("convite-vencimento").value, 10) || 10));

        if (!email) {
            FalaCore.mostrarToast("Informe um endereço de e-mail válido.", "aviso");
            return;
        }
        if (linkRaw && !link) {
            FalaCore.mostrarToast("O link da sala deve começar com https://", "erro");
            return;
        }

        btn.disabled = true;
        try {
            const { error } = await falaDb.from("convites").upsert([{
                email,
                papel: "aluno",
                modalidade: "individual",
                nome_sugerido: nome,
                nivel_cefr: FalaCore.NIVEIS_CEFR.includes(nivel) ? nivel : "A1",
                horario_fixo: horario,
                link_aula: link,
                total_aulas_contrato: totalAulas,
                valor_mensalidade: valor,
                dia_vencimento: vencimento,
                usado_em: null
            }], { onConflict: "email" });

            if (error) throw error;

            await copiarTextoAreaTransferencia(gerarTextoConviteWhatsApp(email, nome));
            event.target.reset();
            fecharModalConvite();
            await carregarAlunosEConvites();
        } catch {
            FalaCore.mostrarToast("Não foi possível registrar o convite.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    function renderConvitesPendentes() {
        const secao = document.getElementById("secao-convites-pendentes");
        const lista = document.getElementById("lista-convites-pendentes");
        const badge = document.getElementById("contador-convites-pendentes");
        if (!secao || !lista) return;

        if (cacheConvitesPendentes.length === 0) {
            secao.classList.add("hidden");
            return;
        }

        secao.classList.remove("hidden");
        badge.textContent = String(cacheConvitesPendentes.length);
        lista.innerHTML = "";

        cacheConvitesPendentes.forEach((conv) => {
            const item = document.createElement("div");
            item.className = "bg-alabaster/70 border border-softSand rounded-2xl p-3.5 flex items-center justify-between gap-2";
            item.innerHTML = `
                <div class="min-w-0">
                    <p class="text-xs font-bold text-deepBlue truncate">${esc(conv.nome_sugerido || "Novo Aluno")}</p>
                    <p class="text-[11px] text-darkSlate/60 truncate">${esc(conv.email)}</p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button type="button" class="btn-copiar-conv bg-white hover:bg-softSand/50 text-deepBlue border border-softSand p-2 rounded-xl" title="Copiar convite WhatsApp">
                        <i class="ph ph-copy-bold text-sm"></i>
                    </button>
                    <button type="button" class="btn-remover-conv bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 p-2 rounded-xl" title="Revogar convite">
                        <i class="ph ph-trash-bold text-sm"></i>
                    </button>
                </div>
            `;
            item.querySelector(".btn-copiar-conv")?.addEventListener("click", () => {
                copiarTextoAreaTransferencia(gerarTextoConviteWhatsApp(conv.email, conv.nome_sugerido));
            });
            item.querySelector(".btn-remover-conv")?.addEventListener("click", async () => {
                const { error } = await falaDb.from("convites").delete().eq("email", conv.email);
                if (!error) {
                    FalaCore.mostrarToast("Convite removido.");
                    await carregarAlunosEConvites();
                }
            });
            lista.appendChild(item);
        });
    }

    function filtrarCardsAlunos() {
        const termo = (document.getElementById("filtro-busca-aluno")?.value || "").toLowerCase().trim();
        if (!termo) {
            renderGridGestaoAlunos(cacheAlunos);
            return;
        }
        const filtrados = cacheAlunos.filter((a) =>
            (a.nome || "").toLowerCase().includes(termo) ||
            (a.email || "").toLowerCase().includes(termo)
        );
        renderGridGestaoAlunos(filtrados);
    }

    function renderGridGestaoAlunos(listaAlunos) {
        const container = document.getElementById("grid-alunos-supabase");
        if (!container) return;
        container.innerHTML = "";

        if (listaAlunos.length === 0) {
            container.innerHTML = `
                <div class="col-span-full bg-white border border-softSand rounded-3xl p-10 text-center space-y-2">
                    <p class="font-montserrat text-sm font-black text-deepBlue uppercase">Nenhum aluno ativo ainda</p>
                    <p class="text-xs text-darkSlate/60">Clique em "Autorizar Novo Aluno" para liberar o primeiro acesso por e-mail Google.</p>
                </div>
            `;
            return;
        }

        listaAlunos.forEach((aluno) => {
            const id = aluno.id;
            const card = document.createElement("div");
            let cardClass = "bg-white border border-softSand rounded-3xl p-5 space-y-4 shadow-xs";

            let badgeHTML = `<span class="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase">Ativo</span>`;
            if (aluno.status === "inativo") {
                badgeHTML = `<span class="bg-slate-200 text-slate-700 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase">Inativo</span>`;
            } else if (!aluno.cadastro_concluido) {
                badgeHTML = `<span class="bg-amber-100 text-amber-800 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase">1º Acesso Pendente</span>`;
            } else if ((aluno.faltas_seguidas || 0) >= 2) {
                cardClass += " alerta-evasao-pulse";
                badgeHTML = `<span class="bg-rose-100 text-rose-800 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase">${aluno.faltas_seguidas} Faltas</span>`;
            }
            card.className = cardClass;

            const nivelAtual = aluno.nivel_cefr || "A1";
            const optionsNivel = FalaCore.NIVEIS_CEFR
                .map((nv) => `<option value="${esc(nv)}" ${nv === nivelAtual ? "selected" : ""}>Nível ${esc(nv)}</option>`)
                .join("");

            const statusAtual = aluno.status || "ativo";
            const avatarAluno = FalaCore.validarUrlAvatar(aluno.avatar_url);
            const inicialAluno = esc((aluno.nome || aluno.email || "A").charAt(0).toUpperCase());

            card.innerHTML = `
                <div class="flex items-start justify-between gap-2 border-b border-softSand pb-3">
                    <div class="flex items-center gap-3 min-w-0">
                        ${avatarAluno
                            ? `<img src="${esc(avatarAluno)}" alt="Foto" class="w-10 h-10 rounded-full object-cover border border-softSand shrink-0 bg-alabaster">`
                            : `<div class="w-10 h-10 rounded-full bg-deepBlue text-white font-montserrat font-black text-xs flex items-center justify-center shrink-0">${inicialAluno}</div>`
                        }
                        <div class="flex flex-col min-w-0">
                            <h3 class="font-montserrat text-sm font-black text-deepBlue uppercase tracking-wide leading-tight truncate">${esc(aluno.nome || "Aguardando Cadastro")}</h3>
                            <span class="text-[10px] text-darkSlate/55 truncate">${esc(aluno.email)}</span>
                            ${aluno.whatsapp ? `<span class="text-[10px] font-semibold text-terracotta mt-0.5">${esc(aluno.whatsapp)}</span>` : ""}
                        </div>
                    </div>
                    <div class="shrink-0">${badgeHTML}</div>
                </div>

                <div class="grid grid-cols-2 gap-3">
                    <div class="space-y-1">
                        <label class="text-[9px] font-bold uppercase block text-darkSlate/60">Nível CEFR</label>
                        <select data-campo="nivel" class="w-full text-xs font-bold bg-alabaster border border-softSand rounded-xl px-2.5 py-2 text-deepBlue focus:outline-none">
                            ${optionsNivel}
                        </select>
                    </div>
                    <div class="space-y-1">
                        <label class="text-[9px] font-bold uppercase block text-darkSlate/60">Acesso</label>
                        <select data-campo="status" class="w-full text-xs font-bold bg-alabaster border border-softSand rounded-xl px-2.5 py-2 text-deepBlue focus:outline-none">
                            <option value="ativo" ${statusAtual === "ativo" ? "selected" : ""}>Ativo</option>
                            <option value="pausado" ${statusAtual === "pausado" ? "selected" : ""}>Pausado</option>
                            <option value="inativo" ${statusAtual === "inativo" ? "selected" : ""}>Bloqueado</option>
                        </select>
                    </div>
                </div>

                <div class="space-y-1">
                    <label class="text-[9px] font-bold uppercase block text-terracotta"><i class="ph ph-clock-bold"></i> Horário Fixo</label>
                    <input type="text" data-campo="horario" maxlength="100" value="${esc(aluno.horario_fixo || "")}" placeholder="Ex: Terça e Quinta 19:30" class="w-full text-xs font-semibold bg-alabaster border border-softSand rounded-xl px-3 py-2 text-deepBlue focus:outline-none focus:border-terracotta">
                </div>

                <div class="space-y-1">
                    <label class="text-[9px] font-bold uppercase block text-darkSlate/60">Link Permanente da Sala</label>
                    <input type="url" data-campo="link" maxlength="500" value="${esc(aluno.link_aula || "")}" placeholder="https://meet.google.com/..." class="w-full text-xs bg-alabaster border border-softSand rounded-xl px-3 py-2">
                </div>

                <div class="space-y-1">
                    <label class="text-[9px] font-bold uppercase block text-darkSlate/60">Link do Contrato (Google Drive)</label>
                    <input type="url" data-campo="contrato" maxlength="1000" value="${esc(aluno.link_contrato || "")}" placeholder="https://drive.google.com/..." class="w-full text-xs bg-alabaster border border-softSand rounded-xl px-3 py-2">
                </div>

                <div class="flex items-center justify-between bg-alabaster/70 border border-softSand rounded-xl px-3 py-2">
                    <div class="text-[10px]">
                        <span class="font-bold uppercase text-darkSlate/60 block">Créditos Reagendamento</span>
                        <span class="font-black text-deepBlue text-xs">${Number(aluno.saldo_creditos) || 0} disponível(is)</span>
                        <span class="text-[9px] text-darkSlate/50">(${aluno.creditos_mensal || 0} mês + ${aluno.creditos_extras || 0} extra)</span>
                    </div>
                    <button type="button" class="btn-dar-credito bg-terracotta/15 hover:bg-terracotta text-terracotta hover:text-white text-[10px] font-black px-2.5 py-1.5 rounded-lg uppercase transition-colors">
                        + Crédito
                    </button>
                </div>

                <div class="grid grid-cols-3 gap-2.5">
                    <div class="space-y-1">
                        <label class="text-[9px] font-bold uppercase block text-darkSlate/60">Concluídas</label>
                        <input type="number" min="0" data-campo="concluidas" value="${Number(aluno.aulas_concluidas) || 0}" class="w-full text-center text-xs border border-softSand rounded-xl py-2 font-bold text-deepBlue bg-alabaster">
                    </div>
                    <div class="space-y-1">
                        <label class="text-[9px] font-bold uppercase block text-darkSlate/60">Pacote</label>
                        <input type="number" min="1" data-campo="total" value="${Number(aluno.total_aulas_contrato) || 24}" class="w-full text-center text-xs bg-alabaster border border-softSand rounded-xl py-2 font-bold">
                    </div>
                    <div class="space-y-1">
                        <label class="text-[9px] font-bold uppercase block text-darkSlate/60" title="Prazo em dias para reagendar aula remarcada">Prazo Rep. (d)</label>
                        <input type="number" min="1" max="365" data-campo="prazo_rep" value="${Number(aluno.prazo_reposicao_dias) || 60}" class="w-full text-center text-xs bg-alabaster border border-softSand rounded-xl py-2 font-bold text-deepBlue">
                    </div>
                </div>

                <div class="grid grid-cols-2 gap-2 pt-1">
                    <button type="button" class="btn-prontuario bg-alabaster hover:bg-softSand/50 text-deepBlue border border-softSand text-[10px] py-2.5 rounded-xl font-bold uppercase flex items-center justify-center gap-1">
                        <i class="ph ph-notebook-bold text-terracotta"></i> Prontuário
                    </button>
                    <button type="button" class="btn-salvar-ficha bg-deepBlue hover:bg-darkSlate text-white text-[10px] py-2.5 rounded-xl font-bold uppercase flex items-center justify-center gap-1 shadow-sm">
                        <i class="ph ph-floppy-disk-bold text-terracotta"></i> Salvar
                    </button>
                </div>
            `;

            card.querySelector(".btn-dar-credito")?.addEventListener("click", () => abrirModalCredito(aluno));
            card.querySelector(".btn-prontuario")?.addEventListener("click", () => abrirModalDiario(id));
            card.querySelector(".btn-salvar-ficha")?.addEventListener("click", (ev) => salvarFichaAluno(id, card, ev.currentTarget));
            container.appendChild(card);
        });
    }

    async function salvarFichaAluno(id, cardEl, btn) {
        if (btn.disabled) return;

        const nivel = cardEl.querySelector('[data-campo="nivel"]').value;
        const status = cardEl.querySelector('[data-campo="status"]').value;
        const horario = FalaCore.limparTextoLinhaUnica(cardEl.querySelector('[data-campo="horario"]').value, 100) || null;
        const linkRaw = cardEl.querySelector('[data-campo="link"]').value.trim();
        const link = linkRaw ? FalaCore.validarUrlHttps(linkRaw, 500) : null;
        const contratoRaw = cardEl.querySelector('[data-campo="contrato"]').value.trim();
        const linkContrato = contratoRaw ? FalaCore.validarUrlHttps(contratoRaw, 1000) : null;
        const concluidas = Math.max(0, parseInt(cardEl.querySelector('[data-campo="concluidas"]').value, 10) || 0);
        const total = Math.max(1, parseInt(cardEl.querySelector('[data-campo="total"]').value, 10) || 24);
        const prazoRep = Math.min(365, Math.max(1, parseInt(cardEl.querySelector('[data-campo="prazo_rep"]')?.value, 10) || 60));

        if (linkRaw && !link) {
            FalaCore.mostrarToast("O link da sala deve começar com https://", "erro");
            return;
        }
        if (contratoRaw && !linkContrato) {
            FalaCore.mostrarToast("O link do contrato deve começar com https://", "erro");
            return;
        }

        btn.disabled = true;
        try {
            const { error } = await falaDb
                .from("perfis")
                .update({
                    nivel_cefr: FalaCore.NIVEIS_CEFR.includes(nivel) ? nivel : "A1",
                    status: ["ativo", "pausado", "inativo"].includes(status) ? status : "ativo",
                    horario_fixo: horario,
                    link_aula: link,
                    link_contrato: linkContrato,
                    aulas_concluidas: concluidas,
                    total_aulas_contrato: total,
                    prazo_reposicao_dias: prazoRep
                })
                .eq("id", id);

            if (error) throw error;
            FalaCore.mostrarToast("Ficha do aluno atualizada!");
            await carregarAlunosEConvites();
        } catch {
            FalaCore.mostrarToast("Erro ao atualizar ficha do aluno.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    // =========================================================================
    // 3. DIÁRIO E PRONTUÁRIO PRIVADO (SALVO EM gestao_alunos)
    // =========================================================================
    function abrirModalDiario(alunoId) {
        const aluno = cacheAlunos.find((a) => a.id === alunoId);
        if (!aluno) return;
        alunoSelecionadoDiario = aluno;

        document.getElementById("titulo-modal-diario").textContent = (aluno.nome || aluno.email).toUpperCase();
        document.getElementById("badge-nivel-diario").textContent = aluno.nivel_cefr || "A1";
        document.getElementById("diario-notas-aluno").value = aluno.notas_pedagogicas || "";

        const profObj = [aluno.profissao, aluno.objetivo].filter(Boolean).join(" • ");
        document.getElementById("diag-profissao-objetivo").textContent = profObj || "Diagnóstico inicial ainda não preenchido pelo aluno.";
        document.getElementById("diag-frustracao").textContent = aluno.frustracao ? `"${aluno.frustracao}"` : "";

        const inputDataRel = document.getElementById("diario-data-aula");
        if (inputDataRel) {
            const hojeBr = FalaCore.hojeBrLocal();
            inputDataRel.value = hojeBr;
            inputDataRel._flatpickr?.setDate(hojeBr, false, "d/m/Y");
        }

        document.getElementById("modal-diario-aluno").classList.remove("hidden");
        carregarRelatoriosEvolucaoPrivada(aluno.id);
    }

    async function carregarRelatoriosEvolucaoPrivada(alunoId) {
        const container = document.getElementById("lista-evolucao-privada");
        const badgeEvolucao = document.getElementById("badge-evolucao-resumo");
        if (!container) return;

        container.innerHTML = `<p class="text-xs text-darkSlate/45 py-3 text-center">Carregando histórico...</p>`;

        const { data, error } = await falaDb
            .from("anotacoes_professor")
            .select("*")
            .eq("aluno_id", alunoId)
            .order("data_aula", { ascending: false })
            .order("criado_em", { ascending: false });

        if (error) {
            container.innerHTML = `<p class="text-xs text-rose-600 py-3 text-center">Erro ao carregar relatórios.</p>`;
            return;
        }

        const lista = data || [];
        if (badgeEvolucao) {
            const comNota = lista.filter((r) => r.nota_fluencia != null);
            if (comNota.length >= 2) {
                const primeira = comNota[comNota.length - 1].nota_fluencia;
                const ultima = comNota[0].nota_fluencia;
                badgeEvolucao.textContent = `Evolução: ${primeira}★ → ${ultima}★ (${lista.length} aulas)`;
                badgeEvolucao.classList.remove("hidden");
            } else if (comNota.length === 1) {
                badgeEvolucao.textContent = `Atual: ${comNota[0].nota_fluencia}★ (1 aula registrada)`;
                badgeEvolucao.classList.remove("hidden");
            } else {
                badgeEvolucao.classList.add("hidden");
            }
        }

        container.innerHTML = "";
        if (lista.length === 0) {
            container.innerHTML = `<p class="text-xs text-darkSlate/45 py-3 text-center">Nenhum relatório pós-aula salvo ainda.</p>`;
            return;
        }

        lista.forEach((rel) => {
            const dataFmt = rel.data_aula ? rel.data_aula.split("-").reverse().join("/") : new Date(rel.criado_em).toLocaleDateString("pt-BR");
            const estrelas = rel.nota_fluencia ? "★".repeat(rel.nota_fluencia) + "☆".repeat(5 - rel.nota_fluencia) : "";

            const item = document.createElement("div");
            item.className = "bg-alabaster/70 border border-softSand rounded-2xl p-3.5 space-y-1.5 text-xs";
            item.innerHTML = `
                <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                        <span class="font-black text-deepBlue">${esc(dataFmt)}</span>
                        ${estrelas ? `<span class="text-terracotta font-bold tracking-wider">${esc(estrelas)}</span>` : ""}
                    </div>
                    <button type="button" class="btn-del-relatorio text-rose-500 hover:text-rose-700 p-1" title="Excluir registro">
                        <i class="ph ph-trash text-sm"></i>
                    </button>
                </div>
                ${rel.conquistas ? `<p class="text-emerald-800"><strong class="uppercase text-[10px]">Conquistas:</strong> ${esc(rel.conquistas)}</p>` : ""}
                ${rel.pontos_ajuste ? `<p class="text-amber-800"><strong class="uppercase text-[10px]">Ajustes:</strong> ${esc(rel.pontos_ajuste)}</p>` : ""}
                ${rel.texto ? `<p class="text-darkSlate/75 italic">${esc(rel.texto)}</p>` : ""}
            `;

            item.querySelector(".btn-del-relatorio")?.addEventListener("click", async () => {
                const { error: delErr } = await falaDb.from("anotacoes_professor").delete().eq("id", rel.id);
                if (!delErr) {
                    FalaCore.mostrarToast("Registro removido.");
                    await carregarRelatoriosEvolucaoPrivada(alunoId);
                }
            });
            container.appendChild(item);
        });
    }

    async function salvarRelatorioPosAula(event) {
        event.preventDefault();
        if (!alunoSelecionadoDiario) return;
        const btn = document.getElementById("btn-salvar-relatorio-aula");
        if (btn.disabled) return;

        const dataAulaRaw = document.getElementById("diario-data-aula").value.trim();
        const dataAula = dataAulaRaw ? FalaCore.dataBrParaIso(dataAulaRaw) : FalaCore.hojeIsoLocal();
        if (!dataAula) {
            FalaCore.mostrarToast("Informe a data da aula no formato DD/MM/AAAA.", "aviso");
            return;
        }
        const nota = parseInt(document.getElementById("diario-nota-fluencia").value, 10) || 3;
        const conquistas = FalaCore.limparTextoMultilinha(document.getElementById("diario-conquistas").value, 2000) || null;
        const ajustes = FalaCore.limparTextoMultilinha(document.getElementById("diario-pontos-ajuste").value, 2000) || null;
        const obs = FalaCore.limparTextoLinhaUnica(document.getElementById("diario-obs-aula").value, 2000) || null;

        if (!conquistas && !ajustes && !obs) {
            FalaCore.mostrarToast("Preencha pelo menos um campo do relatório (Conquistas, Ajustes ou Observação).", "aviso");
            return;
        }

        btn.disabled = true;
        try {
            const { error } = await falaDb.from("anotacoes_professor").insert([{
                aluno_id: alunoSelecionadoDiario.id,
                data_aula: dataAula,
                nota_fluencia: Math.min(5, Math.max(1, nota)),
                conquistas,
                pontos_ajuste: ajustes,
                texto: obs
            }]);
            if (error) throw error;

            FalaCore.mostrarToast("Relatório pós-aula salvo no seu histórico privado!");
            document.getElementById("diario-conquistas").value = "";
            document.getElementById("diario-pontos-ajuste").value = "";
            document.getElementById("diario-obs-aula").value = "";
            await carregarRelatoriosEvolucaoPrivada(alunoSelecionadoDiario.id);
        } catch {
            FalaCore.mostrarToast("Erro ao salvar relatório da aula.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    function fecharModalDiario() {
        document.getElementById("modal-diario-aluno").classList.add("hidden");
        alunoSelecionadoDiario = null;
    }

    async function salvarNotasPedagogicasDiario() {
        if (!alunoSelecionadoDiario) return;
        const btn = document.getElementById("btn-salvar-notas-diario");
        const notas = FalaCore.limparTextoMultilinha(document.getElementById("diario-notas-aluno").value, 10000);
        btn.disabled = true;

        try {
            const { error } = await falaDb.from("gestao_alunos").upsert([{
                aluno_id: alunoSelecionadoDiario.id,
                notas_pedagogicas: notas,
                atualizado_em: new Date().toISOString()
            }], { onConflict: "aluno_id" });

            if (error) throw error;
            FalaCore.mostrarToast("Prontuário privado salvo!");
            fecharModalDiario();
            await carregarAlunosEConvites();
        } catch {
            FalaCore.mostrarToast("Erro ao salvar prontuário.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    async function registrarPresencaRapida(presente) {
        if (!alunoSelecionadoDiario) return;
        const a = alunoSelecionadoDiario;

        try {
            const novasAulas = (Number(a.aulas_concluidas) || 0) + 1;
            const novoStatusAula = presente ? "realizada" : "falta";

            // Se já houver aula agendada/reposição para hoje na programação, atualiza ela em vez de duplicar
            const inicioHoje = new Date();
            inicioHoje.setHours(0, 0, 0, 0);
            const fimHoje = new Date();
            fimHoje.setHours(23, 59, 59, 999);

            const { data: aulaHoje } = await falaDb
                .from("aulas")
                .select("id")
                .eq("aluno_id", a.id)
                .in("status", ["agendada", "reposicao"])
                .gte("data_hora", inicioHoje.toISOString())
                .lte("data_hora", fimHoje.toISOString())
                .order("data_hora", { ascending: true })
                .limit(1)
                .maybeSingle();

            const opAula = aulaHoje?.id
                ? falaDb.from("aulas").update({ status: novoStatusAula }).eq("id", aulaHoje.id)
                : falaDb.from("aulas").insert([{ aluno_id: a.id, data_hora: new Date().toISOString(), status: novoStatusAula }]);

            if (presente) {
                await Promise.all([
                    falaDb.from("perfis").update({ aulas_concluidas: novasAulas }).eq("id", a.id),
                    falaDb.from("gestao_alunos").upsert([{ aluno_id: a.id, faltas_seguidas: 0, atualizado_em: new Date().toISOString() }], { onConflict: "aluno_id" }),
                    opAula
                ]);
                FalaCore.mostrarToast("+1 aula concluída registrada!");
            } else {
                const novasFaltas = (Number(a.faltas_seguidas) || 0) + 1;
                await Promise.all([
                    falaDb.from("perfis").update({ aulas_concluidas: novasAulas }).eq("id", a.id),
                    falaDb.from("gestao_alunos").upsert([{ aluno_id: a.id, faltas_seguidas: novasFaltas, atualizado_em: new Date().toISOString() }], { onConflict: "aluno_id" }),
                    opAula
                ]);
                FalaCore.mostrarToast("Falta registrada e contabilizada como aula dada (+1)!", "aviso");
            }
            fecharModalDiario();
            await carregarAlunosEConvites();
            if (document.getElementById("select-aluno-programacao")?.value === a.id) {
                await carregarProgramacaoAluno();
            }
        } catch {
            FalaCore.mostrarToast("Erro ao registrar frequência.", "erro");
        }
    }

    // =========================================================================
    // 4. AULAS HTML (UPLOAD PRIVADO NO SUPABASE STORAGE + PREVIEW SANDBOX)
    // =========================================================================
    function alternarModoHtml(modo) {
        modoEntradaHtml = modo;
        const tabArq = document.getElementById("tab-modo-arquivo");
        const tabCod = document.getElementById("tab-modo-codigo");
        const boxArq = document.getElementById("box-upload-html");
        const boxCod = document.getElementById("box-colar-html");

        if (modo === "arquivo") {
            tabArq.className = "text-terracotta border-b-2 border-terracotta pb-0.5 px-1";
            tabCod.className = "text-darkSlate/40 hover:text-darkSlate pb-0.5 px-1";
            boxArq.classList.remove("hidden");
            boxCod.classList.add("hidden");
        } else {
            tabCod.className = "text-terracotta border-b-2 border-terracotta pb-0.5 px-1";
            tabArq.className = "text-darkSlate/40 hover:text-darkSlate pb-0.5 px-1";
            boxCod.classList.remove("hidden");
            boxArq.classList.add("hidden");
        }
    }

    function autoPreencherMetadadosDoHtml(htmlStr, forcar = false) {
        if (!htmlStr || typeof htmlStr !== "string") return;
        try {
            const doc = new DOMParser().parseFromString(htmlStr, "text/html");
            const inputTema = document.getElementById("tema-aula-material");
            const inputResumo = document.getElementById("resumo-aula-material");

            if (inputTema && (forcar || !inputTema.value.trim())) {
                const h1 = doc.querySelector("header h1") || doc.querySelector("h1");
                const rawTitle = h1?.textContent || doc.title.replace(/^M[ÉE]TODO\s+FALA\s*[–-]\s*(Masterclass:\s*)?/i, "");
                const tituloLimpo = FalaCore.limparTextoLinhaUnica(rawTitle, 200);
                if (tituloLimpo) inputTema.value = tituloLimpo;
            }

            if (inputResumo && (forcar || !inputResumo.value.trim())) {
                const subtitulo = FalaCore.limparTextoLinhaUnica(doc.querySelector("header h1 + p")?.textContent || "", 200);
                const sec1Desc = FalaCore.limparTextoLinhaUnica(doc.querySelector("#sec1 h2 + p")?.textContent || "", 280);
                const combinado = [subtitulo, sec1Desc].filter(Boolean).join(" — ");
                const resumoLimpo = FalaCore.limparTextoLinhaUnica(combinado, 500);
                if (resumoLimpo) inputResumo.value = resumoLimpo;
            }
        } catch {
            // Ignora silenciosamente caso o HTML ainda esteja incompleto
        }
    }

    function lerArquivoHtmlSelecionado(file) {
        if (!/\.html?$/i.test(file.name)) {
            FalaCore.mostrarToast("Selecione um arquivo com extensão .html ou .htm.", "erro");
            return;
        }
        if (file.size > 10 * 1024 * 1024) {
            FalaCore.mostrarToast("O arquivo HTML excede o limite de 10 MB.", "erro");
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            conteudoHtmlArquivoCarregado = String(reader.result || "");
            autoPreencherMetadadosDoHtml(conteudoHtmlArquivoCarregado, true);
            document.getElementById("txt-dropzone-html").textContent = `Arquivo pronto: ${file.name} (${Math.ceil(file.size / 1024)} KB)`;
            FalaCore.mostrarToast("Arquivo HTML carregado e informações extraídas automaticamente!");
        };
        reader.onerror = () => {
            FalaCore.mostrarToast("Não foi possível ler o arquivo selecionado.", "erro");
        };
        reader.readAsText(file, "UTF-8");
    }

    function obterConteudoHtmlAtual() {
        return modoEntradaHtml === "arquivo"
            ? conteudoHtmlArquivoCarregado.trim()
            : document.getElementById("textarea-codigo-html").value.trim();
    }

    function abrirVisualizadorHtml(titulo, htmlString) {
        const modal = document.getElementById("modal-preview-html");
        const iframe = document.getElementById("iframe-preview-html");
        document.getElementById("titulo-preview-html").textContent = titulo || "Material da Aula";
        iframe.srcdoc = htmlString;
        modal.classList.remove("hidden");
    }

    function fecharPreviewHtml() {
        try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
        const modal = document.getElementById("modal-preview-html");
        const iframe = document.getElementById("iframe-preview-html");
        iframe.srcdoc = "";
        modal.classList.add("hidden");
    }

    function abrirPreviewFormularioAtual() {
        const html = obterConteudoHtmlAtual();
        if (!html) {
            FalaCore.mostrarToast("Carregue um arquivo .html ou cole o código primeiro.", "aviso");
            return;
        }
        const tema = document.getElementById("tema-aula-material").value.trim() || "Pré-visualização da Aula";
        abrirVisualizadorHtml(tema, html);
    }

    function sugerirProximoNumeroAula() {
        const alunoId = document.getElementById("select-aluno-material").value;
        if (!alunoId) return;
        const aulasDoAluno = cacheMateriais.filter((m) => m.aluno_id === alunoId);
        const maiorNum = aulasDoAluno.reduce((max, m) => Math.max(max, Number(m.numero_aula) || 0), 0);
        document.getElementById("numero-aula-material").value = String(maiorNum + 1);
    }

    async function publicarAulaHtml(event) {
        event.preventDefault();
        const btn = document.getElementById("btn-publicar-material");
        if (btn.disabled) return;

        const alunoId = document.getElementById("select-aluno-material").value;
        const numeroAula = Math.max(1, parseInt(document.getElementById("numero-aula-material").value, 10) || 1);
        const dataAula = FalaCore.dataBrParaIso(document.getElementById("data-aula-material").value);
        const titulo = FalaCore.limparTextoLinhaUnica(document.getElementById("tema-aula-material").value, 200);
        const resumo = FalaCore.limparTextoLinhaUnica(document.getElementById("resumo-aula-material").value, 500) || null;
        const htmlConteudo = obterConteudoHtmlAtual();

        if (!alunoId || !titulo || !dataAula) {
            FalaCore.mostrarToast("Preencha o aluno, número, título e uma data válida (DD/MM/AAAA).", "aviso");
            return;
        }
        if (!htmlConteudo) {
            FalaCore.mostrarToast("Selecione um arquivo .html ou cole o código da aula.", "aviso");
            return;
        }

        btn.disabled = true;
        const textoOriginal = btn.innerHTML;
        btn.textContent = "PUBLICANDO NO HISTÓRICO...";

        try {
            const storagePath = `${alunoId}/${crypto.randomUUID()}.html`;
            const blob = new Blob([htmlConteudo], { type: "text/html;charset=utf-8" });

            const { error: uploadError } = await falaDb.storage
                .from("materiais")
                .upload(storagePath, blob, { contentType: "text/html", upsert: false });

            if (uploadError) throw uploadError;

            const dataFormatadaBr = dataAula.split("-").reverse().join("/");

            const { error: insertError } = await falaDb.from("materiais").insert([{
                aluno_id: alunoId,
                numero_aula: numeroAula,
                data_aula: dataAula,
                data: dataFormatadaBr,
                titulo,
                tema: titulo,
                resumo,
                tipo: "outro",
                formato: "Documento",
                formato_aula: "html",
                arquivo_path: storagePath
            }]);

            if (insertError) throw insertError;

            FalaCore.mostrarToast("Aula HTML publicada no histórico do aluno!");
            enviarNotificacaoEmailAluno("material", alunoId, titulo, resumo);
            conteudoHtmlArquivoCarregado = "";
            document.getElementById("tema-aula-material").value = "";
            document.getElementById("resumo-aula-material").value = "";
            document.getElementById("textarea-codigo-html").value = "";
            document.getElementById("file-input-html").value = "";
            document.getElementById("txt-dropzone-html").textContent = "Arraste o arquivo .html da aula ou clique para selecionar";

            await carregarMateriaisPublicados();
            sugerirProximoNumeroAula();
        } catch (err) {
            FalaCore.mostrarToast("Falha ao publicar a aula HTML.", "erro");
        } finally {
            btn.disabled = false;
            btn.innerHTML = textoOriginal;
        }
    }

    async function carregarMateriaisPublicados() {
        const { data } = await falaDb
            .from("materiais")
            .select("*")
            .order("data_aula", { ascending: false })
            .order("criado_em", { ascending: false });

        cacheMateriais = data || [];
        renderHistoricoMateriaisPublicados();
    }

    function renderHistoricoMateriaisPublicados() {
        const container = document.getElementById("lista-materiais-publicados");
        const filtro = document.getElementById("filtro-materiais-aluno")?.value || "todos";
        if (!container) return;

        const lista = filtro === "todos"
            ? cacheMateriais
            : cacheMateriais.filter((m) => m.aluno_id === filtro);

        container.innerHTML = "";
        if (lista.length === 0) {
            container.innerHTML = `<p class="p-8 text-center text-darkSlate/40">Nenhuma aula publicada para este filtro.</p>`;
            return;
        }

        lista.forEach((mat) => {
            const aluno = cacheAlunos.find((a) => a.id === mat.aluno_id);
            const nomeAluno = aluno ? (aluno.nome || aluno.email) : "Aluno";
            const dataExibicao = mat.data_aula ? mat.data_aula.split("-").reverse().join("/") : (mat.data || "");

            const row = document.createElement("div");
            row.className = "p-4 hover:bg-alabaster/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3";
            row.innerHTML = `
                <div class="space-y-0.5 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        ${mat.numero_aula ? `<span class="bg-deepBlue text-white text-[10px] font-montserrat font-black px-2 py-0.5 rounded uppercase">Aula ${String(mat.numero_aula).padStart(2, "0")}</span>` : ""}
                        <span class="font-bold text-deepBlue text-sm truncate">${esc(mat.titulo || mat.tema)}</span>
                        <span class="text-[10px] font-semibold text-terracotta uppercase">• ${esc(nomeAluno)}</span>
                    </div>
                    <p class="text-[11px] text-darkSlate/55">${esc(dataExibicao)}${mat.resumo ? ` — ${esc(mat.resumo)}` : ""}</p>
                </div>
                <div class="flex items-center gap-2 shrink-0 flex-wrap">
                    <button type="button" class="btn-abrir-aula bg-alabaster hover:bg-softSand/60 text-deepBlue border border-softSand text-[10px] font-bold px-3 py-2 rounded-xl uppercase flex items-center gap-1">
                        <i class="ph ph-eye-bold text-terracotta"></i> Abrir Aula
                    </button>
                    <button type="button" class="btn-apresentar-aba bg-deepBlue hover:bg-darkSlate text-white text-[10px] font-bold px-3 py-2 rounded-xl uppercase flex items-center gap-1" title="Abrir isolada em nova guia para compartilhar no Google Meet">
                        <i class="ph ph-arrow-square-out-bold text-terracotta"></i> Nova Aba (Meet)
                    </button>
                    <button type="button" class="btn-excluir-aula bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-[10px] font-bold px-3 py-2 rounded-xl uppercase">
                        Excluir
                    </button>
                </div>
            `;

            row.querySelector(".btn-abrir-aula")?.addEventListener("click", () => abrirMaterialArmazenado(mat, false));
            row.querySelector(".btn-apresentar-aba")?.addEventListener("click", () => abrirMaterialArmazenado(mat, true));
            row.querySelector(".btn-excluir-aula")?.addEventListener("click", () => excluirMaterialPublicado(mat));
            container.appendChild(row);
        });
    }

    function abrirHtmlEmNovaAba(htmlText) {
        const blob = new Blob([htmlText], { type: "text/html;charset=utf-8" });
        const blobUrl = URL.createObjectURL(blob);
        window.open(blobUrl, "_blank", "noopener,noreferrer");
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }

    async function abrirMaterialArmazenado(mat, emNovaAba = false) {
        if (!mat.arquivo_path) {
            const urlExt = FalaCore.validarUrlHttps(mat.url_externa || mat.link_url);
            if (urlExt) window.open(urlExt, "_blank", "noopener,noreferrer");
            return;
        }
        try {
            const { data: blob, error } = await falaDb.storage.from("materiais").download(mat.arquivo_path);
            if (error || !blob) throw error;
            const htmlText = await blob.text();
            if (emNovaAba) {
                abrirHtmlEmNovaAba(htmlText);
            } else {
                abrirVisualizadorHtml(mat.titulo || mat.tema, htmlText);
            }
        } catch {
            FalaCore.mostrarToast("Não foi possível carregar o arquivo HTML da aula.", "erro");
        }
    }

    async function excluirMaterialPublicado(mat) {
        if (!confirm(`Excluir a aula "${mat.titulo || mat.tema}" do histórico do aluno?`)) return;
        try {
            if (mat.arquivo_path) {
                await falaDb.storage.from("materiais").remove([mat.arquivo_path]);
            }
            const { error } = await falaDb.from("materiais").delete().eq("id", mat.id);
            if (error) throw error;
            FalaCore.mostrarToast("Aula removida do histórico.");
            await carregarMateriaisPublicados();
        } catch {
            FalaCore.mostrarToast("Erro ao excluir material.", "erro");
        }
    }

    // =========================================================================
    // 5. LABORATÓRIO DE FALA (TAREFAS TEXT/HTML + GRAVAÇÕES DE VOZ EM entregas)
    // =========================================================================
    function lerArquivoHtmlTarefa(file) {
        if (!/\.html?$/i.test(file.name)) {
            FalaCore.mostrarToast("Selecione um arquivo .html ou .htm para a tarefa.", "erro");
            return;
        }
        if (file.size > 10 * 1024 * 1024) {
            FalaCore.mostrarToast("O arquivo HTML da tarefa excede 10 MB.", "erro");
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            conteudoHtmlTarefaCarregado = String(reader.result || "");
            document.getElementById("txt-dropzone-tarefa-html").textContent = `Anexado: ${file.name} (${Math.ceil(file.size / 1024)} KB)`;
            const btnPrev = document.getElementById("btn-preview-tarefa-html");
            btnPrev?.classList.remove("hidden");
            btnPrev?.classList.add("inline-flex");
            document.getElementById("btn-limpar-tarefa-html")?.classList.remove("hidden");

            try {
                const doc = new DOMParser().parseFromString(conteudoHtmlTarefaCarregado, "text/html");
                const inputTit = document.getElementById("tarefa-titulo");
                const inputDesc = document.getElementById("tarefa-descricao");
                if (inputTit && !inputTit.value.trim()) {
                    const h1 = doc.querySelector("header h1") || doc.querySelector("h1");
                    const raw = h1?.textContent || doc.title.replace(/^M[ÉE]TODO\s+FALA\s*[–-]\s*(Masterclass:\s*)?/i, "");
                    const limpo = FalaCore.limparTextoLinhaUnica(raw, 200);
                    if (limpo) inputTit.value = limpo;
                }
                if (inputDesc && !inputDesc.value.trim()) {
                    const sub = FalaCore.limparTextoLinhaUnica(doc.querySelector("header h1 + p")?.textContent || "", 200);
                    if (sub) inputDesc.value = `Complete a atividade interativa (${sub}) e envie sua gravação de voz ou comentário.`;
                }
            } catch { /* ignore */ }
        };
        reader.readAsText(file, "UTF-8");
    }

    function limparAnexoTarefaHtml() {
        conteudoHtmlTarefaCarregado = "";
        const inp = document.getElementById("file-input-tarefa-html");
        if (inp) inp.value = "";
        document.getElementById("txt-dropzone-tarefa-html").textContent = "Clique ou arraste o arquivo .html da tarefa (opcional)";
        document.getElementById("btn-preview-tarefa-html")?.classList.add("hidden");
        document.getElementById("btn-preview-tarefa-html")?.classList.remove("inline-flex");
        document.getElementById("btn-limpar-tarefa-html")?.classList.add("hidden");
    }

    async function criarNovaTarefaFala(event) {
        event.preventDefault();
        const btn = document.getElementById("btn-salvar-nova-tarefa");
        if (btn.disabled) return;

        const alunoId = document.getElementById("tarefa-aluno-id").value;
        const titulo = FalaCore.limparTextoLinhaUnica(document.getElementById("tarefa-titulo").value, 200);
        const descricao = FalaCore.limparTextoMultilinha(document.getElementById("tarefa-descricao").value, 3000);
        const prazoRaw = document.getElementById("tarefa-prazo").value.trim();
        const prazoIso = prazoRaw ? FalaCore.dataBrParaIso(prazoRaw) : null;
        if (prazoRaw && !prazoIso) {
            FalaCore.mostrarToast("Informe o prazo no formato DD/MM/AAAA.", "aviso");
            return;
        }
        const prazo = prazoIso ? new Date(`${prazoIso}T23:59:59`).toISOString() : null;

        if (!alunoId || !titulo || !descricao) {
            FalaCore.mostrarToast("Informe aluno, título e instruções da prática.", "aviso");
            return;
        }

        btn.disabled = true;
        try {
            let arquivoPath = null;
            if (conteudoHtmlTarefaCarregado) {
                arquivoPath = `tarefas/${alunoId}/${crypto.randomUUID()}.html`;
                const blob = new Blob([conteudoHtmlTarefaCarregado], { type: "text/html;charset=utf-8" });
                const { error: upErr } = await falaDb.storage
                    .from("materiais")
                    .upload(arquivoPath, blob, { contentType: "text/html", upsert: false });
                if (upErr) throw upErr;
            }

            const { error } = await falaDb.from("tarefas").insert([{
                aluno_id: alunoId,
                titulo,
                descricao,
                prazo,
                arquivo_path: arquivoPath
            }]);
            if (error) throw error;

            FalaCore.mostrarToast("Tarefa enviada ao aluno!");
            enviarNotificacaoEmailAluno("tarefa", alunoId, titulo, descricao);
            event.target.reset();
            limparAnexoTarefaHtml();
            await carregarTarefasPostadas();
        } catch {
            FalaCore.mostrarToast("Erro ao criar atividade de fala.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    async function carregarTarefasPostadas() {
        const container = document.getElementById("lista-tarefas-postadas-prof");
        const badge = document.getElementById("badge-total-tarefas-postadas");
        if (!container) return;

        const filtroAluno = document.getElementById("filtro-aluno-tarefas-postadas")?.value || "todos";
        let query = falaDb
            .from("tarefas")
            .select("id, aluno_id, titulo, descricao, prazo, arquivo_path, criado_em, entregas(id, status)")
            .order("criado_em", { ascending: false });

        if (filtroAluno && filtroAluno !== "todos") {
            query = query.eq("aluno_id", filtroAluno);
        }

        const { data: tarefas, error } = await query;

        if (error) return;
        const lista = tarefas || [];
        if (badge) badge.textContent = String(lista.length);

        container.innerHTML = "";
        if (lista.length === 0) {
            container.innerHTML = `<p class="p-6 text-center text-darkSlate/45">Nenhuma tarefa postada ainda. Use o formulário acima para enviar a primeira.</p>`;
            return;
        }

        lista.forEach((t) => {
            const aluno = cacheAlunos.find((a) => a.id === t.aluno_id);
            const nomeAluno = aluno ? (aluno.nome || aluno.email) : "Aluno";
            const entrega = Array.isArray(t.entregas) && t.entregas.length > 0 ? t.entregas[0] : null;
            const statusBadge = entrega
                ? entrega.status === "corrigida"
                    ? `<span class="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">Corrigida</span>`
                    : `<span class="bg-amber-100 text-amber-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">Entregue</span>`
                : `<span class="bg-slate-100 text-slate-600 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">Aguardando Aluno</span>`;

            const row = document.createElement("div");
            row.className = "p-4 hover:bg-alabaster/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3";
            row.innerHTML = `
                <div class="space-y-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        ${t.arquivo_path ? `<span class="bg-deepBlue text-white text-[9px] font-black px-2 py-0.5 rounded uppercase">HTML</span>` : ""}
                        <span class="font-bold text-deepBlue text-sm">${esc(t.titulo)}</span>
                        <span class="text-[10px] font-semibold text-terracotta uppercase">• ${esc(nomeAluno)}</span>
                        ${statusBadge}
                    </div>
                    <p class="text-[11px] text-darkSlate/65 line-clamp-2">${esc(t.descricao || "")}</p>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    ${t.arquivo_path ? `<button type="button" class="btn-abrir-tarefa-html bg-alabaster hover:bg-softSand/60 text-deepBlue border border-softSand text-[10px] font-bold px-3 py-1.5 rounded-xl uppercase">Abrir HTML</button>` : ""}
                    <button type="button" class="btn-excluir-tarefa bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-[10px] font-bold px-3 py-1.5 rounded-xl uppercase">
                        Excluir
                    </button>
                </div>
            `;

            row.querySelector(".btn-abrir-tarefa-html")?.addEventListener("click", () => {
                abrirMaterialArmazenado({ arquivo_path: t.arquivo_path, titulo: t.titulo });
            });

            row.querySelector(".btn-excluir-tarefa")?.addEventListener("click", async () => {
                if (!confirm(`Excluir a tarefa "${t.titulo}"?`)) return;
                if (t.arquivo_path) {
                    await falaDb.storage.from("materiais").remove([t.arquivo_path]);
                }
                const { error: delErr } = await falaDb.from("tarefas").delete().eq("id", t.id);
                if (delErr) {
                    FalaCore.mostrarToast("Erro ao excluir tarefa.", "erro");
                } else {
                    FalaCore.mostrarToast("Tarefa excluída.");
                    await carregarTarefasPostadas();
                    await carregarEntregasPendentes();
                }
            });

            container.appendChild(row);
        });
    }

    async function carregarEntregasPendentes() {
        const { data, error } = await falaDb
            .from("entregas")
            .select("id, tarefa_id, aluno_id, resposta_texto, arquivo_path, status, entregue_em, tarefas(titulo, descricao)")
            .eq("status", "aguardando_correcao")
            .order("entregue_em", { ascending: true });

        if (error) return;
        cacheEntregasPendentes = data || [];

        document.getElementById("card-pendentes-total").textContent = String(cacheEntregasPendentes.length).padStart(2, "0");
        atualizarSininho();
        await Promise.all([renderFilaEntregas(), carregarHistoricoFeedbacks()]);
    }

    const DOIS_DIAS_MS = 2 * 24 * 60 * 60 * 1000;

    function obterNotifLimpasProf() {
        try {
            const raw = localStorage.getItem("fala_prof_notif_limpas");
            const obj = raw ? JSON.parse(raw) : {};
            const agora = Date.now();
            const validos = {};
            Object.entries(obj).forEach(([k, ts]) => {
                if (typeof ts === "number" && (agora - ts) < DOIS_DIAS_MS) {
                    validos[k] = ts;
                }
            });
            return validos;
        } catch {
            return {};
        }
    }

    function limparNotificacoesProfessor() {
        try {
            const limpas = obterNotifLimpasProf();
            const agora = Date.now();
            cacheNotificacoesAtivasProf.forEach((n) => {
                limpas[n.id] = agora;
            });
            localStorage.setItem("fala_prof_notif_limpas", JSON.stringify(limpas));
        } catch {
            // Ignora erro de localStorage
        }
        atualizarSininho();
        FalaCore.mostrarToast("Notificações limpas! O que não for resolvido volta em 2 dias.");
    }

    function atualizarSininho() {
        const todas = [];

        if (cacheEntregasPendentes.length > 0) {
            todas.push({
                id: `lab:${cacheEntregasPendentes.length}`,
                icone: "ph-microphone-stage-bold text-terracotta",
                texto: `Você possui ${cacheEntregasPendentes.length} gravação(ões) aguardando feedback no Laboratório.`,
                acao: () => alternarAbaProfessor("laboratorio")
            });
        }

        if (qtdMensagensNaoLidasProf > 0) {
            todas.push({
                id: `chat:${qtdMensagensNaoLidasProf}:${primeiroAlunoNaoLidoId || ""}`,
                icone: "ph-chat-circle-text-bold text-deepBlue",
                texto: `Você possui ${qtdMensagensNaoLidasProf} mensagem(ns) não lida(s) de alunos.`,
                acao: () => {
                    alternarAbaProfessor("caixa-entrada");
                    if (primeiroAlunoNaoLidoId) {
                        const aluno = cacheAlunos.find((a) => a.id === primeiroAlunoNaoLidoId);
                        if (aluno) abrirChatAluno(aluno.id, aluno.nome || aluno.email);
                    }
                }
            });
        }

        cacheAlertasOperacionais.forEach((al) => {
            let acao = () => alternarAbaProfessor("visao-geral");
            if (al.id.startsWith("fin:")) acao = () => alternarAbaProfessor("financeiro");
            else if (al.id.startsWith("tarefa:")) acao = () => alternarAbaProfessor("laboratorio");

            todas.push({
                id: al.id,
                icone: al.tipo === "rose" ? "ph-warning-octagon-bold text-rose-600" : "ph-warning-circle-bold text-amber-600",
                texto: al.texto,
                acao
            });
        });

        const limpas = obterNotifLimpasProf();
        const ativas = todas.filter((n) => !limpas[n.id]);
        cacheNotificacoesAtivasProf = ativas;

        const badge = document.getElementById("badge-notificacao");
        const btnLimpar = document.getElementById("btn-limpar-notificacoes-prof");
        const listaEl = document.getElementById("lista-notificacoes-prof");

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

    async function enviarNotificacaoEmailAluno(tipo, alunoId, titulo, resumo) {
        if (!alunoId) return;
        try {
            await falaDb.functions.invoke("notificar-aluno-email", {
                body: {
                    tipo,
                    aluno_id: alunoId,
                    titulo: titulo || "",
                    resumo: resumo || ""
                }
            });
        } catch {
            // Não interrompe o fluxo principal se e-mail falhar ou estiver sem secret
        }
    }

    async function renderFilaEntregas() {
        const tbody = document.getElementById("tabela-fila-correcao");
        const contadorBadge = document.getElementById("badge-contador-tarefas");
        const alertaBox = document.getElementById("container-alerta-24h");
        if (!tbody) return;

        contadorBadge.textContent = `${cacheEntregasPendentes.length} PENDENTES`;
        alertaBox.classList.add("hidden");
        tbody.innerHTML = "";

        if (cacheEntregasPendentes.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="p-8 text-center text-darkSlate/40">Nenhuma entrega pendente de correção no momento.</td></tr>`;
            return;
        }

        const agora = new Date();

        for (const entrega of cacheEntregasPendentes) {
            const aluno = cacheAlunos.find((a) => a.id === entrega.aluno_id) || { nome: "Aluno", horario_fixo: "" };
            const tituloTarefa = entrega.tarefas?.titulo || "Prática de Fala";

            // Alerta de urgência 24h antes da próxima aula
            const diasAluno = FalaCore.extrairDiasSemana(aluno.horario_fixo);
            const horaMatch = (aluno.horario_fixo || "").match(/(\d{1,2}):(\d{2})/);
            if (diasAluno.length && horaMatch) {
                const hrs = parseInt(horaMatch[1], 10);
                const mins = parseInt(horaMatch[2], 10);
                diasAluno.forEach((diaSemana) => {
                    const prox = new Date(agora);
                    prox.setHours(hrs, mins, 0, 0);
                    let diffDias = (diaSemana - agora.getDay() + 7) % 7;
                    if (diffDias === 0 && prox < agora) diffDias = 7;
                    prox.setDate(prox.getDate() + diffDias);
                    const ms = prox - agora;
                    if (ms > 0 && ms <= 24 * 60 * 60 * 1000) {
                        alertaBox.textContent = `Urgência 24h: A aula de ${aluno.nome} está próxima (${aluno.horario_fixo}) e a gravação "${tituloTarefa}" aguarda feedback!`;
                        alertaBox.className = "p-4 rounded-2xl text-white font-montserrat font-black text-xs uppercase tracking-wide flex items-center gap-3 shadow-md alerta-24h-critico";
                        alertaBox.classList.remove("hidden");
                    }
                });
            }

            let signedAudioUrl = null;
            if (entrega.arquivo_path) {
                const { data: signed } = await falaDb.storage
                    .from("entregas")
                    .createSignedUrl(entrega.arquivo_path, 3600);
                signedAudioUrl = signed?.signedUrl || null;
            }

            const dataFmt = new Date(entrega.entregue_em).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                hour: "2-digit",
                minute: "2-digit"
            });

            const tr = document.createElement("tr");
            tr.className = "hover:bg-alabaster/40 transition-colors";
            tr.innerHTML = `
                <td class="p-4 font-bold text-deepBlue">${esc(aluno.nome || aluno.email)}</td>
                <td class="p-4 font-semibold text-darkSlate">${esc(tituloTarefa)}</td>
                <td class="p-4 text-darkSlate/60">${esc(dataFmt)}</td>
                <td class="p-4 space-y-1.5">
                    ${signedAudioUrl
                        ? `<audio controls preload="metadata" src="${esc(signedAudioUrl)}" class="h-9 max-w-[250px]"></audio>`
                        : `<span class="text-darkSlate/50 italic">Entrega em texto</span>`
                    }
                    ${entrega.resposta_texto ? `<p class="text-[11px] text-darkSlate/70 max-w-xs truncate">${esc(entrega.resposta_texto)}</p>` : ""}
                </td>
                <td class="p-4 text-center">
                    <button type="button" class="btn-dar-feedback bg-terracotta hover:bg-[#c44e2d] text-white text-[10px] font-black px-3.5 py-2 rounded-xl uppercase tracking-wider shadow-sm">
                        Avaliar
                    </button>
                </td>
            `;

            tr.querySelector(".btn-dar-feedback")?.addEventListener("click", () => {
                abrirModalCorrecao(entrega, aluno.nome || aluno.email, tituloTarefa);
            });
            tbody.appendChild(tr);
        }
    }

    async function carregarHistoricoFeedbacks() {
        const container = document.getElementById("lista-historico-feedbacks-prof");
        const badge = document.getElementById("badge-contador-corrigidas");
        if (!container) return;

        const filtroAluno = document.getElementById("filtro-aluno-historico-feedbacks")?.value || "todos";
        let query = falaDb
            .from("entregas")
            .select("id, tarefa_id, aluno_id, resposta_texto, arquivo_path, feedback_professor, status, entregue_em, corrigida_em, tarefas(titulo)")
            .eq("status", "corrigida")
            .order("corrigida_em", { ascending: false })
            .limit(30);

        if (filtroAluno && filtroAluno !== "todos") {
            query = query.eq("aluno_id", filtroAluno);
        }

        const { data, error } = await query;

        if (error) return;
        const lista = data || [];
        if (badge) badge.textContent = `${lista.length} CORRIGIDAS`;

        container.innerHTML = "";
        if (lista.length === 0) {
            container.innerHTML = `<p class="p-6 text-center text-darkSlate/45">Nenhum feedback enviado ainda.</p>`;
            return;
        }

        for (const entrega of lista) {
            const aluno = cacheAlunos.find((a) => a.id === entrega.aluno_id) || { nome: "Aluno", email: "" };
            const nomeAluno = aluno.nome || aluno.email || "Aluno";
            const tituloTarefa = entrega.tarefas?.titulo || "Prática de Fala";
            const dtRef = entrega.corrigida_em || entrega.entregue_em;
            const dataFmt = dtRef ? new Date(dtRef).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit"
            }) : "";

            let signedAudioUrl = "";
            if (entrega.arquivo_path) {
                const { data: urlData } = await falaDb.storage
                    .from("entregas")
                    .createSignedUrl(entrega.arquivo_path, 3600);
                signedAudioUrl = urlData?.signedUrl || "";
            }

            const row = document.createElement("div");
            row.className = "p-5 space-y-2.5 hover:bg-alabaster/30 transition-colors";
            row.innerHTML = `
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="bg-deepBlue text-white text-[10px] font-black px-2.5 py-0.5 rounded uppercase">${esc(nomeAluno)}</span>
                        <span class="font-bold text-deepBlue">${esc(tituloTarefa)}</span>
                    </div>
                    <div class="flex items-center gap-2">
                        <span class="text-[11px] text-darkSlate/50">${esc(dataFmt)}</span>
                        <button type="button" class="btn-editar-feedback bg-alabaster hover:bg-softSand/60 text-deepBlue border border-softSand text-[10px] font-bold px-3 py-1 rounded-xl uppercase">
                            Editar
                        </button>
                    </div>
                </div>
                ${signedAudioUrl ? `<audio controls preload="metadata" src="${esc(signedAudioUrl)}" class="h-9 max-w-[280px]"></audio>` : ""}
                ${entrega.resposta_texto ? `<p class="text-[11px] text-darkSlate/65 italic">Aluno: "${esc(entrega.resposta_texto)}"</p>` : ""}
                <div class="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 text-xs text-deepBlue leading-relaxed whitespace-pre-line">
                    <span class="block text-[9px] font-black uppercase text-emerald-700 tracking-wider mb-1">Seu Feedback Enviado</span>
                    ${esc(entrega.feedback_professor || "")}
                </div>
            `;

            row.querySelector(".btn-editar-feedback")?.addEventListener("click", () => {
                abrirModalCorrecao(entrega, nomeAluno, tituloTarefa);
            });
            container.appendChild(row);
        }
    }

    function abrirModalCorrecao(entrega, nomeAluno, tituloTarefa) {
        entregaSelecionadaModal = entrega;
        document.getElementById("titulo-modal-correcao").textContent = `Feedback: ${nomeAluno.toUpperCase()}`;
        document.getElementById("subtitulo-modal-correcao").textContent = `Atividade: ${tituloTarefa}`;
        document.getElementById("campo-feedback-pedagogico").value = entrega.feedback_professor || "";

        const boxNota = document.getElementById("box-nota-aluno-modal");
        if (entrega.resposta_texto) {
            boxNota.textContent = `Comentário do aluno: "${entrega.resposta_texto}"`;
            boxNota.classList.remove("hidden");
        } else {
            boxNota.classList.add("hidden");
        }

        document.getElementById("modal-correcao-tarefa").classList.remove("hidden");
    }

    function fecharModalCorrecao() {
        document.getElementById("modal-correcao-tarefa").classList.add("hidden");
        document.getElementById("campo-feedback-pedagogico").value = "";
        entregaSelecionadaModal = null;
    }

    async function confirmarFeedbackEntrega() {
        if (!entregaSelecionadaModal) return;
        const fb = FalaCore.limparTextoMultilinha(document.getElementById("campo-feedback-pedagogico").value, 5000);
        const btn = document.getElementById("btn-confirmar-feedback");
        if (!fb || btn.disabled) {
            FalaCore.mostrarToast("Escreva o feedback antes de concluir.", "aviso");
            return;
        }

        btn.disabled = true;
        try {
            const { error } = await falaDb
                .from("entregas")
                .update({
                    status: "corrigida",
                    feedback_professor: fb,
                    corrigida_em: new Date().toISOString()
                })
                .eq("id", entregaSelecionadaModal.id);

            if (error) throw error;
            FalaCore.mostrarToast("Feedback enviado ao aluno!");
            enviarNotificacaoEmailAluno(
                "feedback",
                entregaSelecionadaModal.aluno_id,
                entregaSelecionadaModal.tarefas?.titulo || "Prática de Fala",
                feedback
            );
            fecharModalCorrecao();
            await carregarEntregasPendentes();
        } catch {
            FalaCore.mostrarToast("Erro ao registrar feedback.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    // =========================================================================
    // 6. FINANCEIRO DOCENTE (ISOLADO EM gestao_alunos)
    // =========================================================================
    function renderFinanceiroAlunos(alunos) {
        const tbody = document.getElementById("tabela-financeiro-alunos");
        if (!tbody) return;
        tbody.innerHTML = "";

        let totalRecebido = 0;
        let totalPendente = 0;
        let totalAtrasado = 0;

        if (alunos.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="p-8 text-center text-darkSlate/40">Nenhum aluno cadastrado.</td></tr>`;
        } else {
            alunos.forEach((a) => {
                const valor = Number(a.valor_mensalidade) || 0;
                const diaVenc = Number(a.dia_vencimento) || 10;
                const status = a.status_financeiro || "Pendente";

                if (status === "Pago") totalRecebido += valor;
                else if (status === "Atrasado") totalAtrasado += valor;
                else if (status === "Pendente") totalPendente += valor;

                const tr = document.createElement("tr");
                tr.className = "hover:bg-alabaster/40 transition-colors";
                tr.innerHTML = `
                    <td class="p-4 font-bold text-deepBlue">${esc(a.nome || a.email)}</td>
                    <td class="p-4">
                        <input type="number" step="0.01" min="0" data-fin="valor" value="${valor.toFixed(2)}" class="w-28 bg-alabaster border border-softSand rounded-lg px-2.5 py-1.5 font-bold text-deepBlue">
                    </td>
                    <td class="p-4">
                        <input type="number" min="1" max="31" data-fin="dia" value="${diaVenc}" class="w-16 text-center bg-alabaster border border-softSand rounded-lg px-2 py-1.5 font-bold">
                    </td>
                    <td class="p-4 font-semibold text-darkSlate/70">${Number(a.aulas_concluidas) || 0} / ${Number(a.total_aulas_contrato) || 24}</td>
                    <td class="p-4">
                        <select data-fin="status" class="text-xs font-bold rounded-lg px-2.5 py-1.5 border border-softSand bg-alabaster">
                            <option value="Pago" ${status === "Pago" ? "selected" : ""}>Pago</option>
                            <option value="Pendente" ${status === "Pendente" ? "selected" : ""}>Pendente</option>
                            <option value="Atrasado" ${status === "Atrasado" ? "selected" : ""}>Atrasado</option>
                            <option value="Isento" ${status === "Isento" ? "selected" : ""}>Isento</option>
                        </select>
                    </td>
                    <td class="p-4 text-center">
                        <div class="flex items-center justify-center gap-2">
                            <button type="button" class="btn-fin-salvar bg-deepBlue hover:bg-darkSlate text-white text-[10px] font-bold px-3 py-1.5 rounded-lg uppercase">Salvar</button>
                            ${status !== "Pago" ? `<button type="button" class="btn-fin-baixa bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black px-3 py-1.5 rounded-lg uppercase">Dar Baixa</button>` : ""}
                        </div>
                    </td>
                `;

                tr.querySelector(".btn-fin-salvar")?.addEventListener("click", () => salvarLinhaFinanceira(a.id, tr));
                tr.querySelector(".btn-fin-baixa")?.addEventListener("click", () => darBaixaFinanceiro(a.id, tr));
                tbody.appendChild(tr);
            });
        }

        const fmt = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
        document.getElementById("fin-total-recebido").textContent = fmt(totalRecebido);
        document.getElementById("fin-total-pendente").textContent = fmt(totalPendente);
        document.getElementById("fin-total-atrasado").textContent = fmt(totalAtrasado);
        document.getElementById("card-recebido-mes-kpi").textContent = fmt(totalRecebido);
    }

    async function salvarLinhaFinanceira(alunoId, trEl, statusForcado = null) {
        const valor = Math.max(0, parseFloat(trEl.querySelector('[data-fin="valor"]').value) || 0);
        const dia = Math.min(31, Math.max(1, parseInt(trEl.querySelector('[data-fin="dia"]').value, 10) || 10));
        const status = statusForcado || trEl.querySelector('[data-fin="status"]').value;

        try {
            const { error } = await falaDb.from("gestao_alunos").upsert([{
                aluno_id: alunoId,
                valor_mensalidade: valor,
                dia_vencimento: dia,
                status_financeiro: status,
                atualizado_em: new Date().toISOString()
            }], { onConflict: "aluno_id" });

            if (error) throw error;
            FalaCore.mostrarToast("Dados financeiros atualizados!");
            await carregarAlunosEConvites();
        } catch {
            FalaCore.mostrarToast("Erro ao salvar dados financeiros.", "erro");
        }
    }

    function darBaixaFinanceiro(alunoId, trEl) {
        salvarLinhaFinanceira(alunoId, trEl, "Pago");
    }

    // =========================================================================
    // 7. DROPDOWNS E CHAT REALTIME
    // =========================================================================
    function popularDropdownsAlunos(alunosAtivos) {
        const idsSelect = ["select-aluno-material", "tarefa-aluno-id", "select-aluno-programacao"];
        idsSelect.forEach((selId) => {
            const sel = document.getElementById(selId);
            if (!sel) return;
            const valorAnterior = sel.value;
            sel.innerHTML = `<option value="" disabled selected>Selecione o aluno...</option>`;
            alunosAtivos.forEach((a) => {
                const opt = document.createElement("option");
                opt.value = a.id;
                opt.textContent = a.nome || a.email;
                sel.appendChild(opt);
            });
            if (valorAnterior && alunosAtivos.some((a) => a.id === valorAnterior)) {
                sel.value = valorAnterior;
            }
        });

        ["filtro-materiais-aluno", "filtro-aluno-tarefas-postadas", "filtro-aluno-historico-feedbacks"].forEach((selId) => {
            const selFiltro = document.getElementById(selId);
            if (!selFiltro) return;
            const ant = selFiltro.value || "todos";
            selFiltro.innerHTML = `<option value="todos">Todos os alunos</option>`;
            alunosAtivos.forEach((a) => {
                const opt = document.createElement("option");
                opt.value = a.id;
                opt.textContent = a.nome || a.email;
                selFiltro.appendChild(opt);
            });
            selFiltro.value = ant;
        });
    }

    function popularListaLateralChat(alunos) {
        const container = document.getElementById("lista-conversas-alunos-emails");
        if (!container) return;
        container.innerHTML = "";

        if (alunos.length === 0) {
            container.innerHTML = `<p class="p-4 text-xs text-darkSlate/40 text-center">Nenhum aluno disponível.</p>`;
            return;
        }

        alunos.forEach((a) => {
            const nome = a.nome || a.email;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.dataset.chatAluno = a.id;
            btn.className = "w-full text-left p-4 hover:bg-alabaster transition-colors flex items-center justify-between gap-2 outline-none";
            btn.innerHTML = `
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-8 h-8 rounded-full bg-darkSlate text-white font-montserrat font-black flex items-center justify-center text-[10px] shrink-0">${esc(nome.charAt(0).toUpperCase())}</div>
                    <span class="font-semibold truncate uppercase">${esc(nome)}</span>
                </div>
                <span id="dot-nao-lida-${esc(a.id)}" class="hidden w-2.5 h-2.5 rounded-full bg-terracotta shrink-0"></span>
            `;
            btn.addEventListener("click", () => abrirChatAluno(a.id, nome));
            container.appendChild(btn);
        });
    }

    async function abrirChatAluno(alunoId, nome) {
        idAlunoAtivoChat = alunoId;
        document.getElementById("chat-header-nome").textContent = nome.toUpperCase();
        document.getElementById("chat-header-sigla").textContent = nome.charAt(0).toUpperCase();
        document.getElementById(`dot-nao-lida-${alunoId}`)?.classList.add("hidden");
        document.getElementById("badge-chat-nao-lido")?.classList.add("hidden");

        await carregarMensagensChat();
    }

    async function carregarMensagensChat() {
        if (!idAlunoAtivoChat || !idProfessorLogado) return;
        const { data: mensagens, error } = await falaDb
            .from("mensagens")
            .select("*")
            .eq("aluno_id", idAlunoAtivoChat)
            .eq("apagada", false)
            .order("criado_em", { ascending: true });

        if (error) return;
        renderBaloesChat(mensagens || []);

        // Marca mensagens recebidas pelo professor como lidas
        const naoLidasIds = (mensagens || [])
            .filter((m) => m.recebido_por === idProfessorLogado && !m.lida)
            .map((m) => m.id);

        if (naoLidasIds.length > 0) {
            await falaDb.from("mensagens").update({ lida: true }).in("id", naoLidasIds);
            await atualizarIndicadoresMensagensNaoLidas();
        }
    }

    async function atualizarIndicadoresMensagensNaoLidas() {
        if (!idProfessorLogado) return;
        const { data, error } = await falaDb
            .from("mensagens")
            .select("aluno_id")
            .eq("recebido_por", idProfessorLogado)
            .eq("lida", false)
            .eq("apagada", false);

        if (error) return;
        const lista = data || [];
        qtdMensagensNaoLidasProf = lista.length;
        primeiroAlunoNaoLidoId = lista[0]?.aluno_id || null;
        const alunosComNaoLida = new Set(lista.map((m) => m.aluno_id));
        const badgeMenu = document.getElementById("badge-chat-nao-lido");
        if (alunosComNaoLida.size > 0) {
            badgeMenu?.classList.remove("hidden");
        } else {
            badgeMenu?.classList.add("hidden");
        }

        document.querySelectorAll('[id^="dot-nao-lida-"]').forEach((dot) => {
            const alunoId = dot.id.replace("dot-nao-lida-", "");
            if (alunosComNaoLida.has(alunoId)) {
                dot.classList.remove("hidden");
            } else {
                dot.classList.add("hidden");
            }
        });
        atualizarSininho();
    }

    function renderBaloesChat(mensagens) {
        const container = document.getElementById("corpo-historico-mensagens");
        if (!container) return;
        container.innerHTML = "";

        if (mensagens.length === 0) {
            container.innerHTML = `<p class="text-xs text-darkSlate/40 text-center py-10">Nenhuma mensagem trocada com este aluno ainda.</p>`;
            return;
        }

        mensagens.forEach((msg) => {
            const souEu = msg.enviado_por === idProfessorLogado;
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

            const btnApagar = document.createElement("button");
            btnApagar.type = "button";
            btnApagar.title = "Apagar mensagem";
            btnApagar.className = "opacity-60 sm:opacity-0 sm:group-hover:opacity-100 text-darkSlate/40 hover:text-rose-600 transition-opacity text-[11px] leading-none";
            btnApagar.innerHTML = `<i class="ph ph-trash"></i>`;
            btnApagar.addEventListener("click", () => apagarMensagemDocente(msg.id));

            rodape.appendChild(hora);
            rodape.appendChild(btnApagar);

            wrapper.appendChild(balao);
            wrapper.appendChild(rodape);
            container.appendChild(wrapper);
        });

        container.scrollTop = container.scrollHeight;
    }

    async function apagarMensagemDocente(msgId) {
        if (!confirm("Apagar esta mensagem?")) return;
        try {
            const { error } = await falaDb
                .from("mensagens")
                .update({ apagada: true })
                .eq("id", msgId);
            if (error) throw error;
            FalaCore.mostrarToast("Mensagem apagada.");
            await carregarMensagensChat();
            await atualizarIndicadoresMensagensNaoLidas();
        } catch {
            FalaCore.mostrarToast("Não foi possível apagar a mensagem.", "erro");
        }
    }

    async function enviarMensagemDocente(event) {
        event.preventDefault();
        if (!idAlunoAtivoChat || !idProfessorLogado) {
            FalaCore.mostrarToast("Selecione um aluno na lateral primeiro.", "aviso");
            return;
        }

        const input = document.getElementById("input-texto-mensagem-docente");
        const btn = document.getElementById("btn-enviar-msg");
        const texto = FalaCore.limparTextoMultilinha(input.value, 2000);
        if (!texto || btn.disabled) return;

        input.value = "";
        btn.disabled = true;

        try {
            const { error } = await falaDb.from("mensagens").insert([{
                aluno_id: idAlunoAtivoChat,
                enviado_por: idProfessorLogado,
                recebido_por: idAlunoAtivoChat,
                texto
            }]);
            if (error) throw error;
            await carregarMensagensChat();
        } catch {
            input.value = texto;
            FalaCore.mostrarToast("Não foi possível enviar a mensagem.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    function inicializarCanaisRealtime() {
        falaDb
            .channel("docente-hub-realtime")
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "mensagens" }, (payload) => {
                const nova = payload.new;
                if (nova.aluno_id === idAlunoAtivoChat) {
                    carregarMensagensChat();
                } else if (nova.recebido_por === idProfessorLogado) {
                    document.getElementById("badge-chat-nao-lido")?.classList.remove("hidden");
                    document.getElementById(`dot-nao-lida-${nova.aluno_id}`)?.classList.remove("hidden");
                    atualizarIndicadoresMensagensNaoLidas();
                    FalaCore.mostrarToast("Nova mensagem recebida de um aluno!", "aviso");
                }
            })
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "mensagens" }, (payload) => {
                if (payload.new?.apagada && payload.new?.aluno_id === idAlunoAtivoChat) {
                    carregarMensagensChat();
                }
                atualizarIndicadoresMensagensNaoLidas();
            })
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "entregas" }, () => {
                carregarEntregasPendentes();
                FalaCore.mostrarToast("Nova gravação de fala enviada no Laboratório!", "aviso");
            })
            .subscribe();
    }

    // =========================================================================
    // NAVEGAÇÃO ENTRE ABAS
    // =========================================================================
    function alternarAbaProfessor(abaAlvo) {
        const abas = ["visao-geral", "agenda", "gestao-alunos", "postar-materiais", "laboratorio", "financeiro", "caixa-entrada"];

        abas.forEach((aba) => {
            const el = document.getElementById(`aba-${aba}`);
            if (el) {
                el.classList.add("hidden");
                el.classList.remove("flex");
            }

            const btn = document.getElementById(`btn-prof-${aba}`);
            if (btn) {
                btn.className = aba === "caixa-entrada"
                    ? "nav-btn-prof w-full flex items-center justify-between hover:bg-sidebarActive/30 px-4 py-3 rounded-xl font-medium transition-all text-slate-300 hover:text-white text-left text-sm group"
                    : "nav-btn-prof w-full flex items-center gap-3.5 hover:bg-sidebarActive/30 px-4 py-3 rounded-xl font-medium transition-all text-slate-300 hover:text-white text-left text-sm group";

                const icone = btn.querySelector(".nav-icon");
                if (icone) {
                    icone.classList.remove("text-terracotta");
                    icone.classList.add("text-slate-400", "group-hover:text-white");
                }
            }
        });

        const target = document.getElementById(`aba-${abaAlvo}`);
        if (target) {
            target.classList.remove("hidden");
            if (abaAlvo === "caixa-entrada") target.classList.add("flex");
        }

        const btnAtivo = document.getElementById(`btn-prof-${abaAlvo}`);
        if (btnAtivo) {
            btnAtivo.className = abaAlvo === "caixa-entrada"
                ? "nav-btn-prof w-full flex items-center justify-between bg-sidebarActive/70 border border-slate-700/40 text-white px-4 py-3 rounded-xl font-bold transition-all text-left text-sm group"
                : "nav-btn-prof w-full flex items-center gap-3.5 bg-sidebarActive/70 border border-slate-700/40 text-white px-4 py-3 rounded-xl font-bold transition-all text-left text-sm group";

            const iconeAtivo = btnAtivo.querySelector(".nav-icon");
            if (iconeAtivo) {
                iconeAtivo.classList.remove("text-slate-400", "group-hover:text-white");
                iconeAtivo.classList.add("text-terracotta");
            }
        }
    }

    // =========================================================================
    // 8. CRÉDITOS EXTRAS E PROGRAMAÇÃO 4 SEMANAS / FÉRIAS
    // =========================================================================

    function abrirModalCredito(aluno) {
        alunoSelecionadoCredito = aluno;
        document.getElementById("subtitulo-modal-credito").textContent = `${aluno.nome || aluno.email} (Saldo atual: ${aluno.saldo_creditos || 0})`;
        document.getElementById("credito-quantidade").value = "1";
        document.getElementById("credito-validade").value = "60";
        document.getElementById("credito-motivo").value = "";
        document.getElementById("modal-dar-credito").classList.remove("hidden");
    }

    function fecharModalCredito() {
        document.getElementById("modal-dar-credito").classList.add("hidden");
        alunoSelecionadoCredito = null;
    }

    async function concederCreditoExtraAluno(event) {
        event.preventDefault();
        if (!alunoSelecionadoCredito) return;
        const btn = document.getElementById("btn-confirmar-credito");
        if (btn.disabled) return;

        const qtd = Math.min(20, Math.max(1, parseInt(document.getElementById("credito-quantidade").value, 10) || 1));
        const validade = Math.min(365, Math.max(1, parseInt(document.getElementById("credito-validade").value, 10) || 60));
        const motivo = FalaCore.limparTextoLinhaUnica(document.getElementById("credito-motivo").value, 200) || null;

        btn.disabled = true;
        try {
            const { error } = await falaDb.rpc("conceder_credito_professor", {
                p_aluno: alunoSelecionadoCredito.id,
                p_quantidade: qtd,
                p_motivo: motivo,
                p_dias_validade: validade
            });
            if (error) throw error;

            FalaCore.mostrarToast(`+${qtd} crédito(s) concedido(s) com sucesso!`);
            fecharModalCredito();
            await carregarAlunosEConvites();
        } catch {
            FalaCore.mostrarToast("Não foi possível conceder o crédito.", "erro");
        } finally {
            btn.disabled = false;
        }
    }

    async function carregarProgramacaoAluno() {
        const alunoId = document.getElementById("select-aluno-programacao")?.value;
        const tbody = document.getElementById("tabela-programacao-aulas");
        const resumo = document.getElementById("resumo-banco-ferias-prof");
        if (!tbody) return;

        if (!alunoId) {
            cacheProgramacaoAtual = [];
            resumo?.classList.add("hidden");
            resumo?.classList.remove("grid");
            document.getElementById("btn-exportar-pdf-aulas")?.classList.add("hidden");
            document.getElementById("btn-exportar-pdf-aulas")?.classList.remove("inline-flex");
            tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-darkSlate/45">Selecione um aluno acima para ver ou gerar a programação de aulas.</td></tr>`;
            return;
        }

        const btnPdf = document.getElementById("btn-exportar-pdf-aulas");
        btnPdf?.classList.remove("hidden");
        btnPdf?.classList.add("inline-flex");

        const alunoSelecionado = cacheAlunos.find((a) => a.id === alunoId);
        const inputMeta = document.getElementById("prog-meta-aulas");
        if (inputMeta && alunoSelecionado) {
            inputMeta.value = String(Math.max(1, Number(alunoSelecionado.total_aulas_contrato) || 24));
        }

        const { data: aulas, error } = await falaDb
            .from("aulas")
            .select("*")
            .eq("aluno_id", alunoId)
            .order("data_hora", { ascending: true });

        if (error) {
            FalaCore.mostrarToast("Erro ao carregar programação do aluno.", "erro");
            return;
        }

        const lista = aulas || [];
        cacheProgramacaoAtual = lista;
        const ehFeriadoRow = (a) => a.status === "recesso_ferias" && (a.resumo || "").startsWith("Feriado");
        const statusContaAulaDada = (s) => s === "realizada" || s === "falta";
        const realizadas = lista.filter((a) => statusContaAulaDada(a.status)).length;
        const agendadas = lista.filter((a) => a.status === "agendada" || a.status === "reposicao" || a.status === "ferias_credito").length;
        const feriasGerado = lista.filter((a) => (a.eh_quinta_semana && a.status !== "recesso_ferias" && a.status !== "cancelada") || a.status === "ferias_credito").length;
        const feriasUsado = lista.filter((a) => a.status === "recesso_ferias" && !ehFeriadoRow(a)).length;
        const feriasSaldo = Math.max(0, feriasGerado - feriasUsado);

        if (resumo) {
            resumo.classList.remove("hidden");
            resumo.classList.add("grid");
            document.getElementById("prog-kpi-agendadas").textContent = `${realizadas} dadas • ${agendadas} rest.`;
            document.getElementById("prog-kpi-ferias-gerado").textContent = String(feriasGerado);
            document.getElementById("prog-kpi-ferias-usado").textContent = String(feriasUsado);
            document.getElementById("prog-kpi-ferias-saldo").textContent = String(feriasSaldo);
        }

        tbody.innerHTML = "";
        if (lista.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-darkSlate/45">Nenhuma aula programada ainda. Clique em "Gerar" acima.</td></tr>`;
            return;
        }

        const opcoesStatus = [
            { val: "agendada", label: "Agendada" },
            { val: "realizada", label: "Realizada (Aula Dada)" },
            { val: "falta", label: "Falta" },
            { val: "remarcada", label: "Remarcada (Crédito)" },
            { val: "reposicao", label: "Reposição" },
            { val: "ferias_credito", label: "5ª Semana (Banco Férias)" },
            { val: "recesso_ferias", label: "Recesso / Férias" },
            { val: "cancelada", label: "Cancelada" }
        ];

        const statusNumerados = new Set(["agendada", "realizada", "reposicao", "falta", "ferias_credito"]);
        let numeroAulaSeq = 0;

        const atualizarStatusAulaProg = async (aulaObj, novoStatus) => {
            const statusAnterior = aulaObj.status;
            const { error: upErr } = await falaDb.from("aulas").update({ status: novoStatus }).eq("id", aulaObj.id);
            if (upErr) {
                FalaCore.mostrarToast("Erro ao alterar status.", "erro");
                return;
            }

            const contavaAntes = statusContaAulaDada(statusAnterior);
            const contaAgora = statusContaAulaDada(novoStatus);
            if (contavaAntes !== contaAgora) {
                const delta = contaAgora ? 1 : -1;
                const atualConcluidas = Math.max(0, Number(alunoSelecionado?.aulas_concluidas) || 0);
                const novoTotalConcluidas = Math.max(0, atualConcluidas + delta);
                await falaDb.from("perfis").update({ aulas_concluidas: novoTotalConcluidas }).eq("id", alunoId);
                if (alunoSelecionado) alunoSelecionado.aulas_concluidas = novoTotalConcluidas;
                await carregarAlunosEConvites();
            }

            FalaCore.mostrarToast(novoStatus === "realizada" ? "Aula marcada como dada!" : "Status atualizado!");
            await carregarProgramacaoAluno();
        };

        lista.forEach((aula) => {
            const dt = new Date(aula.data_hora);
            const dataFmt = dt.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
            const horaFmt = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
            const ehFeriado = ehFeriadoRow(aula);

            const contaNoPacote = statusNumerados.has(aula.status);
            if (contaNoPacote) numeroAulaSeq++;
            const badgeNum = contaNoPacote
                ? `<span class="inline-block bg-deepBlue text-white text-[10px] font-black px-2 py-0.5 rounded-md mr-1.5 uppercase">Aula ${String(numeroAulaSeq).padStart(2, "0")}</span>`
                : `<span class="inline-block bg-slate-200 text-slate-600 text-[9px] font-bold px-2 py-0.5 rounded-md mr-1.5 uppercase">—</span>`;

            const podeMarcarDada = aula.status === "agendada" || aula.status === "reposicao" || aula.status === "ferias_credito";

            const tr = document.createElement("tr");
            tr.className = ehFeriado
                ? "bg-rose-50/50"
                : aula.status === "realizada"
                    ? "bg-emerald-50/40"
                    : aula.eh_quinta_semana
                        ? "bg-amber-50/50"
                        : "hover:bg-alabaster/40";
            tr.innerHTML = `
                <td class="p-3.5 font-bold text-deepBlue capitalize">
                    ${badgeNum}${esc(dataFmt)} • <span class="text-terracotta">${esc(horaFmt)}</span>
                    ${aula.resumo ? `<p class="text-[10px] ${ehFeriado ? "font-bold text-rose-600" : "font-normal text-darkSlate/60"} normal-case mt-0.5">${esc(aula.resumo)}</p>` : ""}
                    ${aula.motivo_cancelamento ? `<p class="text-[10px] font-normal text-rose-700 normal-case mt-0.5">Motivo: ${esc(aula.motivo_cancelamento)}</p>` : ""}
                </td>
                <td class="p-3.5">
                    ${ehFeriado
                        ? `<span class="bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">Feriado</span>`
                        : aula.status === "reposicao"
                            ? `<span class="bg-indigo-100 text-indigo-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">Reposição</span>`
                            : aula.eh_quinta_semana
                                ? `<span class="bg-amber-100 text-amber-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">5ª Semana</span>`
                                : `<span class="bg-slate-100 text-slate-700 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">4 Semanas</span>`
                    }
                </td>
                <td class="p-3.5">
                    <select class="sel-status-prog text-xs font-bold rounded-lg px-2.5 py-1.5 border border-softSand bg-white text-deepBlue">
                        ${opcoesStatus.map((o) => `<option value="${o.val}" ${aula.status === o.val ? "selected" : ""}>${o.label}</option>`).join("")}
                    </select>
                </td>
                <td class="p-3.5 text-center">
                    <div class="inline-flex items-center gap-1.5">
                        ${podeMarcarDada
                            ? `<button type="button" class="btn-aula-dada bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black px-2.5 py-1.5 rounded-lg uppercase tracking-wider flex items-center gap-1" title="Marcar como aula dada">
                                <i class="ph ph-check-bold"></i> Aula Dada
                               </button>`
                            : ""
                        }
                        <button type="button" class="btn-del-prog text-rose-600 hover:bg-rose-50 p-1.5 rounded-lg" title="Remover data">
                            <i class="ph ph-trash-bold text-sm"></i>
                        </button>
                    </div>
                </td>
            `;

            tr.querySelector(".sel-status-prog")?.addEventListener("change", (e) => {
                atualizarStatusAulaProg(aula, e.target.value);
            });

            tr.querySelector(".btn-aula-dada")?.addEventListener("click", () => {
                atualizarStatusAulaProg(aula, "realizada");
            });

            tr.querySelector(".btn-del-prog")?.addEventListener("click", async () => {
                const { error: delErr } = await falaDb.from("aulas").delete().eq("id", aula.id);
                if (!delErr) {
                    await carregarProgramacaoAluno();
                }
            });

            tbody.appendChild(tr);
        });
    }

    function fecharModalGeracaoProg() {
        document.getElementById("modal-confirmar-geracao-prog")?.classList.add("hidden");
        contextoGeracaoPendente = null;
    }

    async function confirmarModoGeracaoProg(modo) {
        if (!contextoGeracaoPendente) return;
        if (modo === "zero") {
            const ok = confirm("Tem certeza que deseja apagar TODAS as aulas atuais deste aluno (inclusive dadas, faltas e reagendadas) e gerar do zero?");
            if (!ok) return;
        }
        const ctx = contextoGeracaoPendente;
        fecharModalGeracaoProg();
        await executarGeracaoProgramacao(modo, ctx);
    }

    async function gerarProgramacao4Semanas() {
        const alunoId = document.getElementById("select-aluno-programacao")?.value;
        const dataInicioStr = FalaCore.dataBrParaIso(document.getElementById("prog-data-inicio")?.value || "");
        const metaAulas = Math.min(200, Math.max(1, parseInt(document.getElementById("prog-meta-aulas")?.value, 10) || 24));

        if (!alunoId || !dataInicioStr) {
            FalaCore.mostrarToast("Selecione o aluno e informe a data inicial (DD/MM/AAAA).", "aviso");
            return;
        }

        const aluno = cacheAlunos.find((a) => a.id === alunoId);
        const diasSemana = FalaCore.extrairDiasSemana(aluno?.horario_fixo || "");
        if (diasSemana.length === 0) {
            FalaCore.mostrarToast("Defina o Horário Fixo do aluno (ex: Terça e Quinta 19:00) antes de gerar a programação.", "aviso");
            return;
        }

        const horaMatch = (aluno.horario_fixo || "").match(/(\d{1,2}):(\d{2})/);
        const hrs = horaMatch ? parseInt(horaMatch[1], 10) : 9;
        const mins = horaMatch ? parseInt(horaMatch[2], 10) : 0;

        const { data: existentes } = await falaDb.from("aulas").select("id, data_hora, status").eq("aluno_id", alunoId);
        const listaExistentes = existentes || [];
        const ctx = { alunoId, aluno, dataInicioStr, metaAulas, diasSemana, hrs, mins };

        if (listaExistentes.length === 0) {
            await executarGeracaoProgramacao("zero", ctx);
            return;
        }

        const preservadas = listaExistentes.filter((a) =>
            ["realizada", "falta", "remarcada", "reposicao", "cancelada"].includes(a.status)
        ).length;
        const futurasEditaveis = listaExistentes.length - preservadas;

        contextoGeracaoPendente = ctx;
        const nomeAluno = aluno.nome || aluno.email || "Aluno";
        document.getElementById("subtitulo-modal-geracao-prog").textContent = `${nomeAluno} • Meta: ${metaAulas} aulas`;
        document.getElementById("resumo-modal-geracao-prog").textContent =
            `Este aluno já possui ${listaExistentes.length} registro(s) (${preservadas} dada(s)/falta(s)/reagendada(s) e ${futurasEditaveis} agendada(s)/recesso). Como deseja gerar o novo cronograma?`;
        document.getElementById("modal-confirmar-geracao-prog")?.classList.remove("hidden");
    }

    async function executarGeracaoProgramacao(modo, ctx) {
        const { alunoId, dataInicioStr, metaAulas, diasSemana, hrs, mins } = ctx;
        const [anoIni, mesIni, diaIni] = dataInicioStr.split("-").map((n) => parseInt(n, 10));
        const dataCorteInicio = new Date(anoIni, mesIni - 1, diaIni, 0, 0, 0, 0);

        if (modo === "zero") {
            const { error: delAllErr } = await falaDb.from("aulas").delete().eq("aluno_id", alunoId);
            if (delAllErr) {
                FalaCore.mostrarToast("Erro ao limpar programação anterior.", "erro");
                return;
            }
        } else if (modo === "manter") {
            const { error: delFutErr } = await falaDb
                .from("aulas")
                .delete()
                .eq("aluno_id", alunoId)
                .in("status", ["agendada", "ferias_credito", "recesso_ferias"])
                .gte("data_hora", dataCorteInicio.toISOString());
            if (delFutErr) {
                FalaCore.mostrarToast("Erro ao atualizar aulas futuras.", "erro");
                return;
            }
        }

        const { data: existentes } = await falaDb.from("aulas").select("data_hora, status").eq("aluno_id", alunoId);
        const datasExistentes = new Set();
        let efetivasTotal = 0;
        const statusEfetivos = new Set(["agendada", "realizada", "reposicao", "falta", "ferias_credito"]);
        (existentes || []).forEach((x) => {
            const d = new Date(x.data_hora);
            datasExistentes.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
            if (statusEfetivos.has(x.status)) efetivasTotal++;
        });

        if (efetivasTotal >= metaAulas) {
            FalaCore.mostrarToast(`O histórico mantido já soma ${efetivasTotal} aula(s) para o pacote de ${metaAulas}.`, "aviso");
            await carregarProgramacaoAluno();
            return;
        }

        const recessos = obterConfigRecessos(false);
        const cursor = new Date(anoIni, mesIni - 1, 1, hrs, mins, 0, 0);
        const dataLimiteSeguranca = new Date(anoIni, mesIni - 1 + 24, 0, 23, 59, 59, 999);

        const contagemMesDia = new Map();
        const novasAulas = [];

        while (cursor <= dataLimiteSeguranca && efetivasTotal < metaAulas) {
            const dow = cursor.getDay();
            if (diasSemana.includes(dow)) {
                const chaveMesDia = `${cursor.getFullYear()}-${cursor.getMonth()}-${dow}`;
                const ocorrencia = (contagemMesDia.get(chaveMesDia) || 0) + 1;
                contagemMesDia.set(chaveMesDia, ocorrencia);

                if (cursor >= dataCorteInicio) {
                    const isoDate = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
                    if (!datasExistentes.has(isoDate)) {
                        const ehQuinta = ocorrencia >= 5;
                        const infoRecesso = obterMotivoRecessoOuFeriado(isoDate, recessos);
                        let status = "agendada";
                        let resumo = null;
                        if (infoRecesso) {
                            status = "recesso_ferias";
                            resumo = infoRecesso.motivo;
                        } else if (ehQuinta) {
                            status = "agendada";
                            resumo = "5ª semana do mês (crédito Banco de Férias)";
                            efetivasTotal++;
                        } else {
                            efetivasTotal++;
                        }
                        novasAulas.push({
                            aluno_id: alunoId,
                            data_hora: cursor.toISOString(),
                            status,
                            eh_quinta_semana: ehQuinta,
                            resumo
                        });
                    }
                }
            }
            cursor.setDate(cursor.getDate() + 1);
        }

        if (novasAulas.length === 0) {
            FalaCore.mostrarToast("Todas as datas necessárias já estão geradas.", "aviso");
            await carregarProgramacaoAluno();
            return;
        }

        const { error } = await falaDb.from("aulas").insert(novasAulas);
        if (error) {
            FalaCore.mostrarToast("Erro ao gerar programação de aulas.", "erro");
            return;
        }

        const qtdAgendadas = novasAulas.filter((a) => a.status === "agendada").length;
        const qtdQuinta = novasAulas.filter((a) => a.eh_quinta_semana && a.status === "agendada").length;
        const qtdRecesso = novasAulas.filter((a) => a.status === "recesso_ferias").length;
        FalaCore.mostrarToast(`${qtdAgendadas} aula(s) agendada(s) gerada(s) (${qtdQuinta} de 5ª semana e ${qtdRecesso} feriado/recesso)!`);
        await carregarProgramacaoAluno();
    }

    function exportarRelatorioAulasPdf() {
        const alunoId = document.getElementById("select-aluno-programacao")?.value;
        const aluno = cacheAlunos.find((a) => a.id === alunoId);
        if (!alunoId || !aluno) {
            FalaCore.mostrarToast("Selecione um aluno primeiro.", "aviso");
            return;
        }
        if (cacheProgramacaoAtual.length === 0) {
            FalaCore.mostrarToast("Este aluno não possui aulas geradas para exportar.", "aviso");
            return;
        }

        const mapaStatusLabel = {
            agendada: "Agendada",
            realizada: "Realizada (Aula Dada)",
            falta: "Falta",
            remarcada: "Remarcada",
            reposicao: "Reposição",
            ferias_credito: "5ª Semana",
            recesso_ferias: "Recesso / Férias",
            cancelada: "Cancelada"
        };
        const statusNumerados = new Set(["agendada", "realizada", "reposicao", "falta", "ferias_credito"]);
        let seq = 0;

        const linhasHtml = cacheProgramacaoAtual.map((aula) => {
            const dt = new Date(aula.data_hora);
            const dataFmt = dt.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
            const horaFmt = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
            const ehFeriado = aula.status === "recesso_ferias" && (aula.resumo || "").startsWith("Feriado");

            const conta = statusNumerados.has(aula.status);
            if (conta) seq++;
            const numTxt = conta ? `Aula ${String(seq).padStart(2, "0")}` : "—";

            const regraTxt = ehFeriado
                ? "Feriado"
                : aula.status === "reposicao"
                    ? "Reposição"
                    : aula.eh_quinta_semana
                        ? "5ª Semana"
                        : "4 Semanas";

            const statusTxt = ehFeriado ? "Feriado" : (mapaStatusLabel[aula.status] || aula.status);
            const obsTxt = [aula.resumo, aula.motivo_cancelamento ? `Motivo: ${aula.motivo_cancelamento}` : ""].filter(Boolean).join(" • ");

            return `
                <tr class="${ehFeriado ? "feriado" : aula.status === "realizada" ? "dada" : ""}">
                    <td><strong>${esc(numTxt)}</strong></td>
                    <td>${esc(dataFmt)} • ${esc(horaFmt)}</td>
                    <td>${esc(regraTxt)}</td>
                    <td>${esc(statusTxt)}</td>
                    <td>${esc(obsTxt || "—")}</td>
                </tr>
            `;
        }).join("");

        const dadas = cacheProgramacaoAtual.filter((a) => a.status === "realizada" || a.status === "falta").length;
        const restantes = cacheProgramacaoAtual.filter((a) => a.status === "agendada" || a.status === "reposicao" || a.status === "ferias_credito").length;
        const hojeBr = FalaCore.hojeBrLocal();

        const htmlDoc = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Relatório de Aulas - ${esc(aluno.nome || aluno.email)}</title>
<style>
  body { font-family: Arial, sans-serif; color: #202B33; margin: 28px; background: #fff; }
  .header { background: #0B2230; color: #fff; padding: 18px 22px; border-radius: 12px; display: flex; justify-content: space-between; align-items: center; }
  .brand { font-weight: 900; letter-spacing: 2px; font-size: 18px; }
  .brand span { color: #D95A36; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 16px 0; }
  .card { background: #F7F4EE; border: 1px solid #E8E2D5; border-radius: 10px; padding: 10px 12px; }
  .card small { display: block; font-size: 10px; text-transform: uppercase; color: #64748B; font-weight: bold; }
  .card strong { font-size: 14px; color: #0B2230; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; }
  th { background: #0B2230; color: #fff; text-align: left; padding: 9px 10px; font-size: 10px; text-transform: uppercase; }
  td { border-bottom: 1px solid #E8E2D5; padding: 8px 10px; }
  tr.dada { background: #ECFDF5; }
  tr.feriado { background: #FFF1F2; color: #BE123C; font-weight: bold; }
  .acoes { margin-bottom: 14px; text-align: right; }
  .btn-print { background: #D95A36; color: #fff; border: 0; padding: 10px 18px; border-radius: 8px; font-weight: bold; cursor: pointer; }
  @media print { .acoes { display: none; } body { margin: 12px; } }
</style>
</head>
<body>
  <div class="acoes"><button class="btn-print" onclick="window.print()">Salvar como PDF / Imprimir</button></div>
  <div class="header">
    <div>
      <div class="brand">MÉTODO <span>FALA</span></div>
      <div style="font-size:12px; opacity:0.85; margin-top:4px;">Relatório de Programação e Frequência de Aulas</div>
    </div>
    <div style="text-align:right; font-size:11px;">Emitido em ${esc(hojeBr)}</div>
  </div>
  <div class="meta">
    <div class="card"><small>Aluno(a)</small><strong>${esc(aluno.nome || aluno.email)}</strong></div>
    <div class="card"><small>Nível / Horário</small><strong>${esc(aluno.nivel_cefr || "A1")} • ${esc(aluno.horario_fixo || "—")}</strong></div>
    <div class="card"><small>Aulas Dadas / Faltas</small><strong>${dadas}</strong></div>
    <div class="card"><small>Aulas Restantes</small><strong>${restantes}</strong></div>
  </div>
  <table>
    <thead>
      <tr><th>#</th><th>Data &amp; Hora</th><th>Regra</th><th>Status</th><th>Observação</th></tr>
    </thead>
    <tbody>${linhasHtml}</tbody>
  </table>
  <script>setTimeout(() => window.print(), 300);</script>
</body>
</html>`;

        const blob = new Blob([htmlDoc], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank", "noopener,noreferrer");
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    function calcularPascoa(ano) {
        const a = ano % 19;
        const b = Math.floor(ano / 100);
        const c = ano % 100;
        const d = Math.floor(b / 4);
        const e = b % 4;
        const f = Math.floor((b + 8) / 25);
        const g = Math.floor((b - f + 1) / 3);
        const h = (19 * a + b - d - g + 15) % 30;
        const i = Math.floor(c / 4);
        const k = c % 4;
        const l = (32 + 2 * e + 2 * i - h - k) % 7;
        const m = Math.floor((a + 11 * h + 22 * l) / 451);
        const mes = Math.floor((h + l - 7 * m + 114) / 31);
        const dia = ((h + l - 7 * m + 114) % 31) + 1;
        return new Date(ano, mes - 1, dia);
    }

    function formatarIsoLocalDate(dt) {
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    }

    function obterFeriadoNacionalBr(isoDate) {
        const [anoStr, mesStr, diaStr] = isoDate.split("-");
        const ano = parseInt(anoStr, 10);
        const mmdd = `${mesStr}-${diaStr}`;
        const fixos = {
            "01-01": "Confraternização Universal",
            "04-21": "Tiradentes",
            "05-01": "Dia do Trabalho",
            "09-07": "Independência do Brasil",
            "10-12": "Nossa Senhora Aparecida",
            "11-02": "Finados",
            "11-15": "Proclamação da República",
            "11-20": "Dia da Consciência Negra",
            "12-25": "Natal"
        };
        if (fixos[mmdd]) return `Feriado Nacional: ${fixos[mmdd]}`;

        const pascoa = calcularPascoa(ano);
        const deslocar = (dias) => {
            const dt = new Date(pascoa.getTime());
            dt.setDate(dt.getDate() + dias);
            return formatarIsoLocalDate(dt);
        };
        if (isoDate === deslocar(-48)) return "Feriado Nacional: Carnaval (Segunda)";
        if (isoDate === deslocar(-47)) return "Feriado Nacional: Carnaval (Terça)";
        if (isoDate === deslocar(-2)) return "Feriado Nacional: Sexta-feira Santa";
        if (isoDate === deslocar(60)) return "Feriado Nacional: Corpus Christi";
        return null;
    }

    function obterConfigRecessos(validar = false) {
        const lerPar = (idIni, idFim, nome) => {
            const rawIni = document.getElementById(idIni)?.value.trim() || "";
            const rawFim = document.getElementById(idFim)?.value.trim() || "";
            if (!rawIni && !rawFim) return null;
            const ini = FalaCore.dataBrParaIso(rawIni);
            const fim = FalaCore.dataBrParaIso(rawFim);
            if (!ini || !fim) {
                if (validar) throw new Error(`Preencha início e término válidos (DD/MM/AAAA) no ${nome}.`);
                return null;
            }
            if (ini > fim) {
                if (validar) throw new Error(`A data inicial do ${nome} deve ser anterior ou igual ao término.`);
                return null;
            }
            return { ini, fim, rawIni, rawFim };
        };
        return {
            r1: lerPar("recesso1-inicio", "recesso1-fim", "Recesso 1"),
            r2: lerPar("recesso2-inicio", "recesso2-fim", "Recesso 2")
        };
    }

    function obterMotivoRecessoOuFeriado(isoDate, recessos) {
        if (recessos?.r1 && isoDate >= recessos.r1.ini && isoDate <= recessos.r1.fim) {
            return { tipo: "recesso", motivo: "Recesso 1 (Férias)" };
        }
        if (recessos?.r2 && isoDate >= recessos.r2.ini && isoDate <= recessos.r2.fim) {
            return { tipo: "recesso", motivo: "Recesso 2 (Férias)" };
        }
        const feriado = obterFeriadoNacionalBr(isoDate);
        if (feriado) {
            return { tipo: "feriado", motivo: feriado };
        }
        return null;
    }

    function carregarRecessosSalvos() {
        try {
            const raw = localStorage.getItem("fala_recessos_docente");
            if (!raw) return;
            const dados = JSON.parse(raw);
            const setVal = (id, val) => {
                const el = document.getElementById(id);
                if (!el || !val) return;
                el.value = val;
                el._flatpickr?.setDate(val, false, "d/m/Y");
            };
            setVal("recesso1-inicio", dados.r1Ini);
            setVal("recesso1-fim", dados.r1Fim);
            setVal("recesso2-inicio", dados.r2Ini);
            setVal("recesso2-fim", dados.r2Fim);
        } catch {
            // Ignora erro de localStorage
        }
    }

    function salvarRecessosProfessor(silencioso = false) {
        try {
            const cfg = obterConfigRecessos(true);
            localStorage.setItem("fala_recessos_docente", JSON.stringify({
                r1Ini: cfg.r1?.rawIni || "",
                r1Fim: cfg.r1?.rawFim || "",
                r2Ini: cfg.r2?.rawIni || "",
                r2Fim: cfg.r2?.rawFim || ""
            }));
            if (!silencioso) {
                FalaCore.mostrarToast("Períodos de recesso salvos!");
            }
            return cfg;
        } catch (err) {
            FalaCore.mostrarToast(err.message || "Datas de recesso inválidas.", "aviso");
            return null;
        }
    }

    async function aplicarRecessosAulasExistentes() {
        const cfg = salvarRecessosProfessor(true);
        if (!cfg) return;

        const alunoId = document.getElementById("select-aluno-programacao")?.value;
        if (!alunoId) {
            FalaCore.mostrarToast("Selecione um aluno na programação para atualizar as aulas.", "aviso");
            return;
        }

        const { data: aulas, error } = await falaDb
            .from("aulas")
            .select("id, data_hora, status, eh_quinta_semana, resumo")
            .eq("aluno_id", alunoId)
            .in("status", ["agendada", "recesso_ferias"]);

        if (error || !aulas) {
            FalaCore.mostrarToast("Não foi possível consultar as aulas deste aluno.", "erro");
            return;
        }

        let atualizadas = 0;
        for (const aula of aulas) {
            const isoDate = formatarIsoLocalDate(new Date(aula.data_hora));
            const info = obterMotivoRecessoOuFeriado(isoDate, cfg);
            if (aula.status === "agendada" && info) {
                const { error: upErr } = await falaDb
                    .from("aulas")
                    .update({ status: "recesso_ferias", resumo: info.motivo })
                    .eq("id", aula.id);
                if (!upErr) atualizadas++;
            } else if (aula.status === "recesso_ferias" && !info && !aula.eh_quinta_semana) {
                const { error: upErr } = await falaDb
                    .from("aulas")
                    .update({ status: "agendada", resumo: null })
                    .eq("id", aula.id);
                if (!upErr) atualizadas++;
            }
        }

        FalaCore.mostrarToast(
            atualizadas > 0
                ? `${atualizadas} aula(s) atualizada(s) conforme os recessos e feriados!`
                : "Nenhuma aula precisou ser alterada."
        );
        await carregarProgramacaoAluno();
    }
})();
