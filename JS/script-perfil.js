// =========================================================================
// MÉTODO FALA — MÓDULO PRIVADO DE ATUALIZAÇÕES CADASTRÁIS (PERFIL SECURE)
// =========================================================================
// 🔧 Referência explícita a window.falaDb (evita "falaDb is not defined" em ambientes
// de preview/bundler que isolam o escopo de cada <script>).
const falaDb = window.falaDb;

let idUsuarioLogadoSessao = null;
let tipoUsuarioSessao = 'aluno';

window.addEventListener('DOMContentLoaded', async () => {
    try {
        const { data: { session }, error: sessionError } = await falaDb.auth.getSession();
        if (sessionError || !session) {
            window.location.href = "index.html";
            return;
        }

        idUsuarioLogadoSessao = session.user.id;

        // Resgata o tipo de usuário salvo na sessão para o roteamento do botão de retorno
        tipoUsuarioSessao = sessionStorage.getItem('usuario_tipo') || 'aluno';

        await carregarDadosCadastraisFormulario();
        inicializarControlesAvatarEInterface();

    } catch (err) {
        console.error("Erro perimetral de sessão na tela de perfil:", err.message);
        window.location.href = "index.html";
    }
});

// SANITIZADORES CONTRA ATAQUES INJEÇÃO (XSS)
function sanitize(string) {
    const temp = document.createElement('div');
    temp.textContent = string;
    return temp.innerHTML;
}

// 📊 BUSCA E RETORNO DOS DADOS DO PERFIL
async function carregarDadosCadastraisFormulario() {
    try {
        const { data: perfil, error } = await falaDb
            .from('perfis')
            .select('*')
            .eq('id', idUsuarioLogadoSessao)
            .single();

        if (error) throw error;

        // Injeta o nome no destaque visual (Seguro contra XSS)
        const nomeReal = perfil.nome || "Estudante Ativo";
        document.getElementById('nome-destaque').textContent = nomeReal.toUpperCase();

        // Popula os inputs do formulário de dados pessoais
        document.getElementById('campo-nome').value = perfil.nome || '';
        document.getElementById('campo-whatsapp').value = perfil.whatsapp || '';
        document.getElementById('campo-profissao').value = perfil.profissao || '';
        document.getElementById('campo-email').value = perfil.email || '';

        // Popula as preferências andragógicas
        if (perfil.objetivo_ingles) {
            document.getElementById('campo-objetivo').value = perfil.objetivo_ingles;
        }
        document.getElementById('campo-frustracao').value = perfil.frustracao_trava || '';
        
        // Configura imagem do avatar se existir
        const imgAvatar = document.getElementById('avatar-foto');
        const divLetra = document.getElementById('avatar-letra');
        
        if (perfil.avatar_url && perfil.avatar_url.trim() !== "") {
            imgAvatar.src = encodeURI(perfil.avatar_url.trim());
            imgAvatar.classList.remove('hidden');
            divLetra.classList.add('hidden');
        } else {
            imgAvatar.classList.add('hidden');
            divLetra.classList.remove('hidden');
            divLetra.textContent = nomeReal.charAt(0).toUpperCase();
        }

    } catch (err) {
        console.error("Erro na leitura cadastral:", err.message);
        alert("Erro técnico ao requisitar ficha cadastral do servidor.");
    }
}

// 🛡️ SALVAMENTO RESTRITO — PRINCÍPIO DO PRIVILÉGIO MÍNIMO
document.getElementById('form-perfil').addEventListener('submit', async (event) => {
    event.preventDefault();

    const nome = document.getElementById('campo-nome').value.trim();
    const whatsapp = document.getElementById('campo-whatsapp').value.trim();
    const profissao = document.getElementById('campo-profissao').value.trim();
    const objetivo = document.getElementById('campo-objetivo').value;
    const frustracao = document.getElementById('campo-frustracao').value.trim();

    try {
        // 🔒 BLINDAGEM MÁXIMA: Criamos um payload explícito contendo APENAS colunas editáveis comuns.
        // Se tentássemos enviar campos como tipo_usuario ou creditos_reposicao, o seu Trigger derrubaria a requisição.
        const { error } = await falaDb
            .from('perfis')
            .update({
                nome: nome,
                whatsapp: whatsapp,
                profissao: profissao,
                objetivo_ingles: objetivo,
                frustracao_trava: frustracao
            })
            .eq('id', idUsuarioLogadoSessao);

        if (error) throw error;

        alert("Sucesso: Suas atualizações cadastrais foram consolidadas com sucesso!");
        await carregarDadosCadastraisFormulario();

    } catch (err) {
        console.error("Falha no barramento de escrita do perfil:", err.message);
        alert("Erro de permissão: A alteração violou as regras restritas do servidor de segurança.");
    }
});

// CONTROLE VISUAL DE DROPDOWNS E EVENTOS DE INTERFACE
function inicializarControlesAvatarEInterface() {
    const containerAvatar = document.getElementById('container-avatar-click');
    const dropdownAvatar = document.getElementById('dropdown-avatar');
    const inputArquivo = document.getElementById('input-foto-arquivo');

    // Abre/fecha menu de avatar
    containerAvatar.addEventListener('click', (e) => {
        e.stopPropagation();
        dropdownAvatar.classList.toggle('hidden');
    });

    document.addEventListener('click', () => {
        dropdownAvatar.classList.add('hidden');
    });

    // Eventos do botão de voltar
    const voltarAba = () => {
        if (tipoUsuarioSessao === 'professor' || tipoUsuarioSessao === 'admin') {
            window.location.href = 'professor.html';
        } else {
            window.location.href = 'aluno.html';
        }
    };

    document.getElementById('btn-voltar-painel').addEventListener('click', voltarAba);
    document.getElementById('logo-voltar').addEventListener('click', voltarAba);

    // Atalhos de gatilho do arquivo de upload de foto
    document.getElementById('btn-upload-foto').addEventListener('click', () => {
        inputArquivo.click();
    });

    inputArquivo.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        // Validação preventiva simples de tamanho local (Ex: Max 2MB)
        if (file.size > 2 * 1024 * 1024) {
            alert("Aviso Regulamentar: A imagem escolhida excede o limite permitido de 2MB.");
            return;
        }

        // Simulação do upload de imagem inserindo em formato Base64 direto na coluna do perfil (Prática comum para SPAs estáticas)
        const leitor = new FileReader();
        leitor.onloadend = async () => {
            const base64Url = leitor.result;
            try {
                const { error } = await falaDb
                    .from('perfis')
                    .update({ avatar_url: base64Url })
                    .eq('id', idUsuarioLogadoSessao);

                if (error) throw error;
                await carregarDadosCadastraisFormulario();
            } catch (err) {
                alert("Erro ao persistir avatar digital.");
            }
        };
        leitor.readAsDataURL(file);
    });

    // Remoção de foto de avatar
    document.getElementById('btn-remover-foto').addEventListener('click', async () => {
        if (!confirm("Confirmar a exclusão da sua foto de perfil ativa?")) return;
        try {
            const { error } = await falaDb
                .from('perfis')
                .update({ avatar_url: null })
                .eq('id', idUsuarioLogadoSessao);

            if (error) throw error;
            await carregarDadosCadastraisFormulario();
        } catch (err) {
            alert("Erro ao remover avatar digital do servidor.");
        }
    });
}