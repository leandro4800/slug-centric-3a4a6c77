// Documentação da API externa (v1). A tela do painel e o arquivo de documentação
// saem daqui, então os dois sempre dizem a mesma coisa.

export type Permissao = "leitura" | "revisao" | "admin";

export interface EnderecoDoc {
  metodo: "GET" | "POST" | "PATCH" | "DELETE";
  caminho: string;
  titulo: string;
  descricao: string;
  permissao: Permissao;
  parametros?: { nome: string; descricao: string }[];
  corpo?: string;
  resposta: string;
}

const PERIODO = [
  { nome: "inicio", descricao: "Data inicial AAAA-MM-DD (horário de Brasília). Padrão: 30 dias atrás." },
  { nome: "fim", descricao: "Data final AAAA-MM-DD, incluída. Padrão: hoje. Máximo de 366 dias." },
];
const COACH = {
  nome: "coach",
  descricao: "Sem este parâmetro, vale o perfil do coach dono da chave. Use o endereço do coach (ex.: alphateam) ou \"todos\" para a plataforma inteira.",
};

export const ENDERECOS: EnderecoDoc[] = [
  {
    metodo: "GET", caminho: "/resumo", titulo: "Resumo geral", permissao: "leitura",
    descricao: "Todas as contagens abaixo em uma única chamada.",
    parametros: [COACH, ...PERIODO, { nome: "dias", descricao: "Janela, em dias, para considerar um aluno ativo. Padrão: 30." }],
    resposta: `{
  "coach": "coach_da_chave",
  "periodo": { "inicio": "2026-12-02", "fim": "2026-12-31" },
  "usuarios": { "total": 30, "alunos": 28, "coaches": 1 },
  "cadastros": { "total": 4, "alunos": 4 },
  "alunos": { "dias": 30, "ativos": 12, "inativos": 16 },
  "assinaturas": { "ativas": 27, "ativas_pagas": 11, "ativas_gratuitas": 16, "inadimplentes": 0, "canceladas": 2, "novas_no_periodo": 4, "canceladas_no_periodo": 1 },
  "planos_gerados": { "treinos_gerados": 9, "exercicios_prescritos": 71, "alunos_com_treino_novo": 3, "dietas_geradas": 2, "dietas_publicadas": 1 }
}`,
  },
  {
    metodo: "GET", caminho: "/usuarios", titulo: "Listar usuários", permissao: "leitura",
    descricao: "Usuários do coach da chave. Status é o acesso da conta (ativo/desativado), não frequência de treino. Último acesso é o último login ou renovação da sessão.",
    parametros: [
      { nome: "busca", descricao: "Busca por nome ou e-mail; até 100 caracteres." },
      { nome: "tipo", descricao: "aluno, coach, admin ou todos." },
      { nome: "status", descricao: "ativo, desativado ou todos." },
      { nome: "pagina", descricao: "A partir de 1. Padrão: 1." },
      { nome: "por_pagina", descricao: "1 a 100. Padrão: 50." },
    ],
    resposta: `{ "total": 1, "pagina": 1, "por_pagina": 50, "usuarios": [{ "id": "UUID", "nome": "Ana Souza", "email": "ana@exemplo.com", "tipo": "aluno", "status": "ativo", "cadastrado_em": "2026-12-31T12:00:00Z", "ultimo_acesso": null }] }`,
  },
  {
    metodo: "GET", caminho: "/cadastros", titulo: "Novos cadastros por período", permissao: "leitura",
    descricao: "Cadastros no período, com a série por dia, semana ou mês.",
    parametros: [COACH, ...PERIODO, { nome: "agrupar", descricao: "dia (padrão), semana ou mes." }],
    resposta: `{
  "coach": "plataforma",
  "periodo": { "inicio": "2026-10-01", "fim": "2026-12-31" },
  "agrupar": "mes",
  "total": 16,
  "alunos": 15,
  "serie": [
    { "periodo": "2026-10-01", "total": 9, "alunos": 9 },
    { "periodo": "2026-11-01", "total": 7, "alunos": 6 }
  ]
}`,
  },
  {
    metodo: "GET", caminho: "/alunos/atividade", titulo: "Alunos ativos e inativos", permissao: "leitura",
    descricao: "Ativo é o aluno que concluiu pelo menos um treino na janela de dias. Os demais contam como inativos.",
    parametros: [COACH, { nome: "dias", descricao: "Janela em dias, de 1 a 365. Padrão: 30." }],
    resposta: `{ "coach": "alphateam", "dias": 30, "ativos": 12, "inativos": 18 }`,
  },
  {
    metodo: "GET", caminho: "/assinaturas", titulo: "Assinaturas ativas e canceladas", permissao: "leitura",
    descricao: "Situação atual das assinaturas e as entradas e saídas dentro do período.",
    parametros: [COACH, ...PERIODO],
    resposta: `{
  "coach": "plataforma",
  "periodo": { "inicio": "2026-12-02", "fim": "2026-12-31" },
  "ativas": 104, "ativas_pagas": 11, "ativas_gratuitas": 93,
  "inadimplentes": 0, "canceladas": 0,
  "novas_no_periodo": 3, "canceladas_no_periodo": 0
}`,
  },
  {
    metodo: "GET", caminho: "/planos-gerados", titulo: "Treinos e dietas gerados", permissao: "leitura",
    descricao: "Treinos (um por aluno e dia de treino) e dietas criados no período.",
    parametros: [COACH, ...PERIODO],
    resposta: `{
  "coach": "coach_da_chave",
  "periodo": { "inicio": "2026-12-02", "fim": "2026-12-31" },
  "treinos_gerados": 9, "exercicios_prescritos": 71, "alunos_com_treino_novo": 3,
  "dietas_geradas": 2, "dietas_publicadas": 1
}`,
  },
  {
    metodo: "GET", caminho: "/revisoes", titulo: "Planos aguardando revisão", permissao: "revisao",
    descricao: "Fila do coach dono da chave, do mais antigo para o mais novo.",
    parametros: [
      { nome: "status", descricao: "aguardando_revisao (padrão), ajustes_solicitados, aprovado ou todos." },
      { nome: "tipo", descricao: "treino ou dieta." },
      { nome: "limite", descricao: "De 1 a 100. Padrão: 50." },
    ],
    resposta: `{
  "total": 1,
  "planos": [
    {
      "id": "7b0c1a52-2f0e-4c5b-9a55-0d2f3f6f1c11",
      "tipo": "treino",
      "status": "aguardando_revisao",
      "aluno": { "id": "d3e00000-7eaa-4a11-9000-000000000009", "primeiro_nome": "Juliana" },
      "criado_em": "2026-12-31T11:22:20Z",
      "horas_na_fila": 3,
      "atrasado": false
    }
  ]
}`,
  },
  {
    metodo: "GET", caminho: "/revisoes/{id}", titulo: "Detalhe do plano + perfil do aluno", permissao: "revisao",
    descricao: "O plano item a item, o perfil do aluno, o alerta clínico calculado pelas lesões e o histórico do plano. O campo equipamentos_disponiveis vem vazio porque o app ainda não pergunta isso ao aluno.",
    resposta: `{
  "id": "7b0c1a52-2f0e-4c5b-9a55-0d2f3f6f1c11",
  "tipo": "treino",
  "status": "aguardando_revisao",
  "aluno": {
    "id": "d3e00000-7eaa-4a11-9000-000000000009", "primeiro_nome": "Juliana",
    "sexo": "F", "idade": 45, "peso_kg": 63.7, "altura_cm": 162, "gordura_pct": 27.7,
    "objetivo": "manutencao", "nivel": "iniciante", "frequencia_semanal": 4,
    "lesoes": ["tendinite no ombro direito"], "limitacoes": [], "cirurgias": null,
    "doencas": [], "medicamentos": null,
    "restricoes_alimentares": ["lactose"], "alimentos_que_evita": "Fritura",
    "equipamentos_disponiveis": null
  },
  "alerta_clinico": {
    "tem_restricao": true, "gravidade": "moderada",
    "regioes": ["Ombro / manguito rotador"],
    "exercicios_contraindicados": ["desenvolvimento por tras", "..."]
  },
  "plano": {
    "cardio": "20 min de caminhada",
    "itens": [
      {
        "item_id": "f231dba6-3d03-476c-b162-aa5546dcb94a",
        "dia": "Seg — A — Pernas", "ordem": 0, "exercicio": "Cadeira Extensora",
        "series": "3", "repeticoes": "12-15", "cadencia": "3-1-X-0",
        "tempo_descanso_segundos": 90, "tecnica_avancada": null,
        "observacao": "", "detalhes_execucao": "..."
      }
    ]
  },
  "auditoria": [
    { "acao": "criado", "autor_tipo": "usuario", "autor_nome": "Leandro", "detalhes": { "exercicios": 17 }, "created_at": "2026-12-31T11:22:20Z" }
  ]
}`,
  },
  {
    metodo: "PATCH", caminho: "/revisoes/{id}/itens/{item_id}", titulo: "Editar um item do plano", permissao: "revisao",
    descricao: "Treino: exercicio, series, repeticoes, cadencia, observacao, detalhes_execucao, tempo_descanso_segundos, tecnica_avancada. Dieta (o item é a refeição): nome, horario, descricao_ia. Trocar para um exercício contraindicado para as lesões do aluno é recusado (422) com uma sugestão segura.",
    corpo: `{ "series": "4", "observacao": "Subir uma série; boa recuperação" }`,
    resposta: `{ "id": "7b0c1a52-...", "item": { "item_id": "f231dba6-...", "exercicio": "Cadeira Extensora", "series": "4", "observacao": "Subir uma série; boa recuperação" } }`,
  },
  {
    metodo: "DELETE", caminho: "/revisoes/{id}/itens/{item_id}", titulo: "Remover um exercício do treino", permissao: "revisao",
    descricao: "Só para treinos. O plano não pode ficar sem exercícios.",
    resposta: `{ "id": "7b0c1a52-...", "item_id": "f231dba6-...", "removido": true }`,
  },
  {
    metodo: "POST", caminho: "/revisoes/{id}/solicitar-ajustes", titulo: "Solicitar ajustes", permissao: "revisao",
    descricao: "Devolve o plano com observações. Ele continua oculto para o aluno.",
    corpo: `{ "observacoes": "Reduzir o volume de pernas e trocar o agachamento livre." }`,
    resposta: `{ "id": "7b0c1a52-...", "status": "ajustes_solicitados" }`,
  },
  {
    metodo: "POST", caminho: "/revisoes/{id}/aprovar", titulo: "Aprovar e liberar ao aluno", permissao: "revisao",
    descricao: "Único caminho que libera o plano: o treino aprovado substitui o atual do aluno, ou a dieta é publicada. Depois disso o plano não aceita mais edições por aqui (409).",
    corpo: `{ "observacoes": "Aprovado sem alterações." }`,
    resposta: `{ "id": "7b0c1a52-...", "tipo": "treino", "status": "aprovado", "itens_liberados": 17 }`,
  },
  {
    metodo: "GET", caminho: "/planos", titulo: "Catálogo de planos", permissao: "leitura",
    descricao: "Planos do coach da chave, com valor em centavos e em reais, período, benefícios e se estão ativos. Benefícios são o texto do plano, separado por linhas.",
    parametros: [{ nome: "ativo", descricao: "true ou false; omitido lista todos." }],
    resposta: `{ "total": 1, "planos": [{ "id": "UUID", "nome": "Mensal", "preco_centavos": 1990, "preco": "R$ 19,90", "periodo": "mensal", "beneficios": ["Treino e acompanhamento"], "ativo": true, "venda_no_cartao": true, "criado_em": "2026-12-31T12:00:00Z" }] }`,
  },
  {
    metodo: "POST", caminho: "/planos", titulo: "Criar plano", permissao: "admin",
    descricao: "Cria no app e na cobrança do cartão. Preço em centavos (100 a 5.000.000); períodos mensal, trimestral, semestral ou anual. Benefícios: até 20 frases, 200 caracteres cada. O cartão mantém a taxa de 2,99% já usada pelo app. Se a cobrança falhar, o plano não é criado.",
    corpo: `{ "nome": "Mensal", "preco_centavos": 1990, "periodo": "mensal", "beneficios": ["Treino e acompanhamento"], "ativo": true }`,
    resposta: `{ "id": "UUID", "nome": "Mensal", "preco_centavos": 1990, "preco": "R$ 19,90", "periodo": "mensal", "beneficios": ["Treino e acompanhamento"], "ativo": true, "venda_no_cartao": true }`,
  },
  {
    metodo: "PATCH", caminho: "/planos/{id}", titulo: "Editar plano", permissao: "admin",
    descricao: "Nome, preço, período, benefícios e ativo. Mudar preço ou período exige confirmacao: ALTERAR PRECO. O novo preço de cartão vale para novas assinaturas; não muda o contrato de quem já assinou. Se nada mudou, alterado=false.",
    corpo: `{ "preco_centavos": 2990, "confirmacao": "ALTERAR PRECO" }`,
    resposta: `{ "id": "UUID", "nome": "Mensal", "preco_centavos": 2990, "preco": "R$ 29,90", "periodo": "mensal", "beneficios": ["Treino e acompanhamento"], "ativo": true, "venda_no_cartao": true, "alterado": true }`,
  },
  {
    metodo: "GET", caminho: "/usuarios/{id}", titulo: "Detalhe do aluno", permissao: "admin",
    descricao: "Dados pessoais, objetivo, nível, lesões, limitações, restrições alimentares e assinatura atual. Exige admin porque traz dados de saúde. Nunca retorna senha, token de acesso ou chave de serviço.",
    resposta: `{ "id": "UUID", "nome": "Ana Souza", "email": "ana@exemplo.com", "tipo": "aluno", "status": "ativo", "telefone": null, "idade": 30, "objetivo": "hipertrofia", "nivel": "iniciante", "peso_kg": 63.7, "lesoes": [], "limitacoes": [], "restricoes_alimentares": ["lactose"], "assinatura": { "id": "UUID", "status": "active", "origem": "gratuito", "valor_centavos": 0, "vencimento": null } }`,
  },
  {
    metodo: "PATCH", caminho: "/usuarios/{id}", titulo: "Editar dados do aluno", permissao: "admin",
    descricao: "Nome, telefone, nascimento (AAAA-MM-DD), sexo (M/F), objetivo (hipertrofia/cutting/manutencao/forca) e status (ativo/desativado). Não aceita mudar e-mail, senha, tipo ou coach. Só altera alunos, nunca coaches ou admins. Desativação bloqueia novos logins; sessões já abertas encerram quando o token expirar. Conta ligada a outro coach não pode ser desativada por aqui.",
    corpo: `{ "nome": "Ana Souza", "objetivo": "forca" }`,
    resposta: `{ "id": "UUID", "alterado": true, "campos": { "nome": "Ana Souza", "objetivo": "forca" } }`,
  },
  {
    metodo: "POST", caminho: "/usuarios/{id}/desativar", titulo: "Desativar aluno", permissao: "admin",
    descricao: "Bloqueia novos logins sem apagar a conta. Não cancela cobranças; cancele a assinatura separadamente. Só alunos, e recusa conta ligada a outro coach.",
    corpo: `{}`, resposta: `{ "id": "UUID", "status": "desativado", "alterado": true }`,
  },
  {
    metodo: "POST", caminho: "/usuarios/{id}/reativar", titulo: "Reativar aluno", permissao: "admin",
    descricao: "Permite que o aluno faça login novamente. Não cria ou reativa assinatura.",
    corpo: `{}`, resposta: `{ "id": "UUID", "status": "ativo", "alterado": true }`,
  },
  {
    metodo: "DELETE", caminho: "/usuarios/{id}", titulo: "Excluir aluno", permissao: "admin",
    descricao: "Exige confirmacao: EXCLUIR. Recusa coach/admin e aluno com cobrança paga em andamento. Se há vínculo com outro coach, remove só o vínculo deste coach (conta_removida=false). Caso contrário apaga a conta; a auditoria é mantida. É irreversível.",
    corpo: `{ "confirmacao": "EXCLUIR", "motivo": "Solicitação do aluno" }`,
    resposta: `{ "id": "UUID", "excluido": true, "conta_removida": true }`,
  },
  {
    metodo: "GET", caminho: "/assinaturas/lista", titulo: "Lista de assinaturas", permissao: "leitura",
    descricao: "Aluno, plano, valor, status e vencimento. Assinatura gratuita mostra valor zero e vencimento null. Valores pagos são o preço atual do plano; receita recebida está em /metricas.",
    parametros: [{ nome: "status", descricao: "ativa, cancelada, inadimplente, incompleta ou todas." }, { nome: "pagina", descricao: "A partir de 1." }, { nome: "por_pagina", descricao: "1 a 100; padrão 50." }],
    resposta: `{ "total": 1, "pagina": 1, "por_pagina": 50, "assinaturas": [{ "id": "UUID", "aluno": { "id": "UUID", "nome": "Ana Souza", "email": "ana@exemplo.com" }, "plano": { "id": "UUID", "nome": "Mensal", "periodo": "mensal" }, "valor_centavos": 1990, "valor": "R$ 19,90", "status": "active", "origem": "stripe", "vencimento": "2027-01-31T12:00:00Z", "cancelada_em": null }] }`,
  },
  {
    metodo: "POST", caminho: "/assinaturas/{id}/cancelar", titulo: "Cancelar assinatura", permissao: "admin",
    descricao: "Exige confirmacao: CANCELAR. No cartão, o padrão é fim_do_periodo (para preservar o período já pago); agora cancela imediatamente. Gratuitas cancelam imediatamente. Cancela também a cobrança Stripe, não só o status do app. Outro meio de cobrança não é suportado (409).",
    corpo: `{ "confirmacao": "CANCELAR", "quando": "fim_do_periodo", "motivo": "Solicitação do aluno" }`,
    resposta: `{ "id": "UUID", "status": "active", "cancelamento": "agendado", "acesso_ate": "2027-01-31T12:00:00Z" }`,
  },
  {
    metodo: "POST", caminho: "/assinaturas/{id}/estender", titulo: "Dias de cortesia", permissao: "admin",
    descricao: "Adiciona dias (1 a 365) a uma assinatura ativa, a partir do vencimento ou de agora se já passou. No cartão adia a cobrança sem cobrar diferença. Gratuita sem vencimento retorna 409.",
    corpo: `{ "dias": 7, "motivo": "Cortesia" }`,
    resposta: `{ "id": "UUID", "status": "active", "vencimento_anterior": "2027-01-31T12:00:00Z", "vencimento": "2027-02-07T12:00:00Z", "dias_adicionados": 7 }`,
  },
  {
    metodo: "PATCH", caminho: "/revisoes/{id}", titulo: "Editar itens em lote", permissao: "revisao",
    descricao: "Até 50 itens; cada um traz item_id e os campos a editar (mesmas regras do endereço de item). remover é uma lista de item_id, só para treino. Confere campos e lesões antes de alterar; aplica em ordem, com auditoria por item. Se um item falhar, o erro informa quantos já foram aplicados — não repita o lote inteiro sem conferir. Não aprova nem libera o plano.",
    corpo: `{ "itens": [{ "item_id": "UUID", "series": "4", "observacao": "Reduzir intensidade" }], "remover": [] }`,
    resposta: `{ "id": "UUID", "aplicados": 1, "itens": [{ "item_id": "UUID", "series": "4", "observacao": "Reduzir intensidade" }] }`,
  },
  {
    metodo: "GET", caminho: "/metricas", titulo: "Métricas do período", permissao: "leitura",
    descricao: "Cadastros, alunos ativos, receita paga (bruta e líquida), churn e conteúdo gerado. Receita vem de pagamentos pagos, não do preço do catálogo. Ativos concluíram treino na janela dias. Churn = cancelamentos ÷ base de assinaturas no início (cadastros anteriores ao início que estavam ativos ou foram cancelados depois do início); se não há base, percentual=null.",
    parametros: [COACH, ...PERIODO, { nome: "dias", descricao: "Janela de atividade de treino (1 a 365, padrão 30)." }],
    resposta: `{ "coach": "coach_da_chave", "periodo": { "inicio": "2026-12-02", "fim": "2026-12-31" }, "cadastros": { "total": 4, "alunos": 4 }, "alunos": { "total": 30, "dias": 30, "ativos": 12, "inativos": 18 }, "receita": { "pagamentos": 2, "bruta_centavos": 3980, "bruta": "R$ 39,80", "liquida_centavos": 3662, "liquida": "R$ 36,62" }, "churn": { "cancelamentos": 1, "base_inicio": 27, "percentual": 3.7 }, "planos_gerados": { "treinos_gerados": 9, "dietas_geradas": 2 } }`,
  },
  {
    metodo: "POST", caminho: "/notificacoes", titulo: "Enviar aviso no app", permissao: "admin",
    descricao: "Envie usuario_id (um aluno) OU todos: true (todos os alunos do coach). Usa a notificação do app; depende de o aluno ter notificações ativas. Retorna quantos foram encaminhados e quantos não têm notificações. Enviados não é confirmação de entrega no celular.",
    corpo: `{ "titulo": "Seu acompanhamento", "mensagem": "Confira seu plano no app.", "usuario_id": "UUID" }`,
    resposta: `{ "para": "um_aluno", "destinatarios": 1, "enviados": 1, "sem_notificacoes_ativas": 0 }`,
  },
  {
    metodo: "GET", caminho: "/auditoria", titulo: "Histórico de ações da API", permissao: "admin",
    descricao: "Quem fez, quando, alvo, valores antes/depois e resultado (pendente, ok ou falhou). A fila tem também seu próprio histórico por plano. Não retorna segredos.",
    parametros: [{ nome: "pagina", descricao: "A partir de 1." }, { nome: "por_pagina", descricao: "1 a 100; padrão 50." }],
    resposta: `{ "total": 1, "pagina": 1, "por_pagina": 50, "registros": [{ "id": "UUID", "acao": "plano.preco_alterado", "alvo_tipo": "plano", "alvo_id": "UUID", "autor_nome": "Chave Muse", "antes": { "preco_centavos": 1990 }, "depois": { "preco_centavos": 2990 }, "destrutiva": true, "resultado": "ok", "created_at": "2026-12-31T12:00:00Z" }] }`,
  },

];

export const EVENTOS_DOC: { evento: string; quando: string; dados: string }[] = [
  { evento: "cadastro.novo", quando: "Um novo usuário se cadastra.", dados: `{ "usuario_id": "...", "nome": "Ana Souza", "email": "ana@exemplo.com", "coach_slug": "alphateam", "coach_nome": "Alpha Team", "criado_em": "2026-12-31T12:00:00Z" }` },
  { evento: "assinatura.nova", quando: "Um aluno entra ou volta a ter assinatura ativa.", dados: `{ "assinatura_id": "...", "aluno_id": "...", "aluno_nome": "Ana Souza", "coach_slug": "alphateam", "plano": "Mensal", "origem": "stripe", "status": "active", "retorno": false, "ocorreu_em": "2026-12-31T12:00:00Z" }` },
  { evento: "assinatura.cancelada", quando: "Uma assinatura é cancelada ou encerrada por falta de pagamento.", dados: `{ "assinatura_id": "...", "aluno_id": "...", "aluno_nome": "Ana Souza", "coach_slug": "alphateam", "plano": "Mensal", "origem": "stripe", "status": "canceled", "ocorreu_em": "2026-12-31T12:00:00Z" }` },
  { evento: "plano.aguardando_revisao", quando: "Um treino ou dieta gerado automaticamente entra na fila.", dados: `{ "revisao_id": "...", "tipo": "treino", "status": "aguardando_revisao", "aluno_id": "...", "coach_slug": "alphateam", "criado_em": "2026-12-31T12:00:00Z" }` },
  { evento: "plano.revisao_atrasada", quando: "O plano passou do prazo sem revisão. Ele continua parado.", dados: `{ "revisao_id": "...", "tipo": "dieta", "status": "aguardando_revisao", "aluno_id": "...", "coach_slug": "alphateam", "criado_em": "2026-12-30T08:00:00Z" }` },
];

export const ERROS_DOC = [
  { status: 400, quando: "Parâmetro ou corpo inválido." },
  { status: 401, quando: "Chave ausente, inválida ou revogada." },
  { status: 403, quando: "A chave não tem a permissão necessária." },
  { status: 404, quando: "Endereço ou plano não encontrado." },
  { status: 409, quando: "O plano já saiu da fila (aprovado ou substituído)." },
  { status: 429, quando: "Limite de 60 chamadas por minuto excedido. Aguarde o tempo informado." },
  { status: 422, quando: "Exercício contraindicado para as lesões do aluno." },
];

export function exemploCurl(baseUrl: string, e: EnderecoDoc): string {
  const caminho = e.caminho.replace("{id}", "ID_DO_PLANO").replace("{item_id}", "ID_DO_ITEM");
  const linhas = [`curl ${e.metodo === "GET" ? "" : `-X ${e.metodo} `}"${baseUrl}${caminho}" \\`, `  -H "x-api-key: SUA_CHAVE"`];
  if (e.corpo) {
    linhas[1] += " \\";
    linhas.push(`  -H "Content-Type: application/json" \\`, `  -d '${e.corpo}'`);
  }
  return linhas.join("\n");
}

export function documentacaoMarkdown(baseUrl: string): string {
  const partes = [
    "# API do Alpha Coach (v1)",
    "",
    `Endereço base: \`${baseUrl}\``,
    "",
    "## Autenticação",
    "Envie a chave gerada no painel em todas as chamadas: `Authorization: Bearer SUA_CHAVE` (ou `X-API-Key: SUA_CHAVE`).",
    "Há três permissões independentes: `leitura` (contagens e listas), `revisao` (fila de planos) e `admin` (gestão e detalhe de alunos). `admin` não inclui as outras automaticamente: marque cada uma no painel.",
    "Datas usam o horário de Brasília. Erros voltam como `{ \"erro\": { \"codigo\": \"...\", \"mensagem\": \"...\" } }`.",
    "",
    "Limite: 60 chamadas por chave, por minuto de relógio. Exceder retorna 429 com Retry-After e aguarde_segundos. Espere antes de repetir.",
    "Toda escrita é auditada; exclusão, cancelamento e mudança de preço exigem a palavra confirmacao documentada. Nenhuma senha ou chave do banco é retornada.",
    "## Endereços",
  ];
  for (const e of ENDERECOS) {
    partes.push("", `### ${e.metodo} ${e.caminho}`, `${e.titulo}. ${e.descricao}`, "", `Permissão: \`${e.permissao}\``);
    if (e.parametros?.length) {
      partes.push("", "Parâmetros:");
      for (const p of e.parametros) partes.push(`- \`${p.nome}\`: ${p.descricao}`);
    }
    partes.push("", "Requisição:", "```bash", exemploCurl(baseUrl, e), "```", "", "Resposta:", "```json", e.resposta, "```");
  }
  partes.push(
    "", "## Avisos automáticos (webhooks)",
    "Cada aviso é um POST em JSON para o endereço cadastrado no painel, no formato `{ \"id\": \"...\", \"evento\": \"...\", \"ocorrido_em\": \"...\", \"dados\": { ... } }`.",
    "A assinatura segue o padrão Standard Webhooks: cabeçalhos `webhook-id`, `webhook-timestamp` e `webhook-signature`. Confira com o segredo `whsec_...` mostrado ao cadastrar o endereço.",
    "São até 3 tentativas por aviso; responda com 2xx em até 10 segundos.",
  );
  for (const ev of EVENTOS_DOC) partes.push("", `### ${ev.evento}`, ev.quando, "```json", ev.dados, "```");
  partes.push("", "## Erros");
  for (const er of ERROS_DOC) partes.push(`- \`${er.status}\`: ${er.quando}`);
  return partes.join("\n") + "\n";
}
