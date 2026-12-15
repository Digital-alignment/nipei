// "How do I…" in the Nipëi itself: what each screen does and where things are, for the Pinu and the AI apps (tool
// como_usar). Only how the platform works, never Santuário data. Change a screen → update its line here.

export type TopicoAjuda = { id: string; titulo: string; palavras: string; texto: string };

export const AJUDA: TopicoAjuda[] = [
  { id: "entrar", titulo: "Entrar e senha", palavras: "login entrar senha google link whatsapp esqueci acesso sair aparelhos",
    texto: "Em os.nipeihu.app: Entrar com Google, Receber link no WhatsApp (só com WhatsApp verificado; serve de \"esqueci minha senha\") ou usuário e senha. Criar ou trocar a senha: Meu perfil → Segurança (mínimo 10 caracteres); ali também \"Sair de todos os outros aparelhos\" e os últimos acessos." },
  { id: "perfil", titulo: "Meu perfil", palavras: "perfil foto whatsapp verificar dados papel referente idioma ficha",
    texto: "Avatar no topo → Meu perfil. Editar: confirmar dados (com o consentimento LGPD), \"Verificar seu WhatsApp\" (código de 6 dígitos; sem isso não chegam avisos), foto. No cartão Responsabilidades: papel e \"referente de\" (temas em que a pessoa é a referência). Idioma da plataforma: aba Perfil." },
  { id: "conexoes", titulo: "Conexões (Google, Gmail, apps de IA, skills)", palavras: "conexoes conectar google drive calendar gmail gemini claude chatgpt mcp skill skills chave api desconectar",
    texto: "Meu perfil → Conexões (atalho: os.nipeihu.app/conectar). Google: Calendar na Agenda, cópia diária na pasta \"Nipëi\" do Drive, exportar para Docs/Slides/Sheets; o Google mostra \"app não verificado\": Avançado → Ir para os.nipeihu.app. Gmail: botão Ativar Gmail (gestão). Apps de IA: copiar o endereço https://os.nipeihu.app/mcp e seguir o guia de Gemini, Claude ou ChatGPT. Skills: Baixar todas (.zip) e subir no Gemini/Claude, ou copiar. Desconectar qualquer conta: na mesma aba." },
  { id: "hoje", titulo: "Hoje e Radar", palavras: "hoje radar foco planejar dia resumo pendencias primeiros passos feitas concluidas onde estou",
    texto: "Hoje é a tela inicial: campo do Pinu com atalhos (Anotar, Planejar meu dia, Resumo do dia; depois das 17 h, Planejar amanhã), Foco de hoje (até 3 tarefas), Agenda de hoje, pendências, abas Agora / Próximas / Sem data / Novidades e, no fim, Primeiros passos e Onde estou esta semana. Radar: abre as tarefas do dia uma por cartão (concluir, adiar, passos, foco, Pinu no cartão, Fazer por mim); o último cartão mostra quantas você concluiu hoje e a semana." },
  { id: "registro", titulo: "Onde fica o registro do que foi feito", palavras: "registro historico atividade feito feitas concluidas dia relatorio log o que fiz quem mudou",
    texto: "Cada tarefa guarda o histórico na aba Atividade da ficha da tarefa (quem mudou o quê e quando, inclusive pelo Pinu ou por um app de IA). O que você concluiu hoje: cartão final do Radar (\"feitas hoje\" e a semana) e a aba Tarefas da sua ficha. Concluídas de uma equipe: página da equipe → Tarefas (concluídas dos últimos 30 dias); de um projeto: aba Tarefas e a aba Atualizações (linha do tempo publicada pela equipe). Para um resumo, peça ao Pinu: \"o que eu concluí hoje/esta semana?\". O registro geral de atividade de todos fica no Painel de controle, só para o administrador." },
  { id: "tarefas", titulo: "Tarefas", palavras: "tarefa tarefas criar nova prazo prioridade responsavel checklist passos comentario quadro lista repetir mencionar",
    texto: "Menu → Tarefas: Lista, Quadro (A fazer / Fazendo / Feito, arrastando) e filtros Minhas / Equipe / Todas. Nova tarefa: equipe, prioridade, prazo, repetir, projeto e objetivo, responsáveis, checklist. Na ficha: abas Detalhes, Comentários (@Nome avisa a pessoa por WhatsApp) e Atividade; \"Enviar ao Conhecimento\"; \"Fazer por mim\" (o Hermes adianta). Pelo Pinu: \"anota: …\" cria várias de uma vez." },
  { id: "agenda", titulo: "Agenda e eventos", palavras: "agenda evento eventos calendario semana mes dia reuniao horario google calendar arrastar",
    texto: "Menu → Agenda: Dia, Semana e Mês; Minhas / Minha equipe / Todas. Arrastar uma tarefa para outro dia muda o prazo. Novo evento: botão + ou \"Novo evento\". Com o Google conectado, seus compromissos aparecem tracejados. Pinu: Organizar minha semana, Achar um horário." },
  { id: "equipes", titulo: "Equipes, pedidos e reuniões", palavras: "equipe equipes pedido pedidos reuniao ata pauta membros carga procedimento sobre coordenacao fixa",
    texto: "Menu → Equipes → uma equipe: abas Sobre, Tarefas, Pedidos, Membros (carga), Procedimentos, Conhecimento, Objetivos e Configuração (acesso, avisos e reunião fixa). Pedir algo a uma equipe: ícone de pedido no topo da equipe ou /pedidos/novo; a coordenação atribui ou recusa. Botão \"Reunião e ata\": pauta ao vivo, marcar na Agenda e Registrar a ata (cada encaminhamento \"@Nome até dd/mm\" vira tarefa). A reunião fixa (dia e hora) se define em Configuração da equipe." },
  { id: "projetos", titulo: "Projetos e objetivos", palavras: "projeto projetos atualizacao atualizacoes editar excluir visao objetivo objetivos check-in meta lider",
    texto: "Menu → Projetos → um projeto: Sobre, números e abas Tarefas, Objetivos, Pessoas e Atualizações. Atualizações: publicar até 4.000 caracteres; quem escreveu (ou a gestão) pode Editar ou Excluir. Visão holística: síntese que exporta para Google Docs ou Slides. Objetivos (em Projetos → Objetivos): meta ou marcos e check-in do responsável; Hoje lembra depois de 7 dias." },
  { id: "conhecimento", titulo: "Conhecimento", palavras: "conhecimento enviar fonte fato fatos revisar confirmar descartar perguntar base arquivo pdf link limite",
    texto: "Menu → Conhecimento: Enviar (arquivo PDF/foto/texto até 10 MB, link público ou texto colado); a IA separa em fatos e alguém da gestão ou da coordenação revisa (Confirmar / Descartar / Corrigir) antes de a IA usar. Perguntar à base: responde só com fatos confirmados; sem resposta, \"Deixar a pergunta para a comunidade\". Pelo WhatsApp: começar a mensagem com \"conhecimento:\"." },
  { id: "acervo", titulo: "Acervo", palavras: "acervo arquivo arquivos drive link pasta documento ensinar ia",
    texto: "Menu → Acervo: índice de links do Google Drive (os arquivos ficam no Drive). + Adicionar (gestão ou coordenação). \"Ensinar à IA\" manda um arquivo público do Drive ao Conhecimento. Material feito pela IA vai ao Acervo, nunca ao Conhecimento." },
  { id: "pinu", titulo: "Pinu e WhatsApp do Nipëi", palavras: "pinu assistente voz microfone anexar atalho memoria whatsapp audio encaminhar proposta confirmar",
    texto: "O Pinu abre pelo orbe do menu, pela lupa do topo ou pelos campos de Hoje, Agenda, Tarefas e Equipe. Fala, ouve, aceita uma foto/PDF por mensagem e tem atalhos. Toda mudança vem num cartão: Confirmar, Ajustar ou Cancelar. Memória: ícone de cérebro (só o que você aprova). No WhatsApp do Nipëi: escrever, encaminhar ou mandar áudio; as propostas voltam numeradas e se responde \"sim\", os números ou \"não\"." },
  { id: "financas", titulo: "Finanças", palavras: "financas lancamento gasto recibo comprovante conta contas fixo orcamento extrato conciliar relatorio reembolso",
    texto: "Menu → Finanças (quem tem acesso): Novo lançamento (a pagar/receber, conta, evento, comprovante), Contas, Gastos fixos, Importar planilha / Conciliar extrato, Orçamento, Resultado, Relatório do mês e Simulador de preço. Pelo Pinu: \"gastei 120 de gasolina\" ou a foto do recibo." },
];

const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** The topics that match the question's words (the best 3), or the list of topics when nothing matches. */
export function ajuda(pergunta: string) {
  const ws = norm(pergunta).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const nota = (t: TopicoAjuda) => ws.filter((w) => norm(`${t.titulo} ${t.palavras}`).includes(w.slice(0, 6))).length;
  const achados = AJUDA.map((t) => ({ t, n: nota(t) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3);
  return achados.length
    ? { topicos: achados.map(({ t }) => ({ titulo: t.titulo, como: t.texto })) }
    : { topicos_disponiveis: AJUDA.map((t) => t.titulo), dica: "Nenhum tópico bateu; pergunte de novo com o nome da tela ou da ação." };
}

// self-check: npx tsx src/lib/v2/ajudaNipei.ts
if (typeof process !== "undefined" && process.argv[1]?.replace(/\\/g, "/").endsWith("lib/v2/ajudaNipei.ts")) {
  const r = ajuda("Onde fica registrado o registro de atividades feitas no dia no app Nipëi OS?");
  if (r.topicos?.[0]?.titulo !== "Onde fica o registro do que foi feito") throw new Error(JSON.stringify(r).slice(0, 300));
  const e = ajuda("como edito uma atualização do projeto?");
  if (e.topicos?.[0]?.titulo !== "Projetos e objetivos") throw new Error(JSON.stringify(e).slice(0, 300));
  if (!("topicos_disponiveis" in ajuda("xyz"))) throw new Error("sem resultado");
  console.log("ajudaNipei: ok");
}
