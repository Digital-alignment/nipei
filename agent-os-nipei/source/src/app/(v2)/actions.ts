"use server";
import fs from "fs";

import { compararSugestao, detalheCriou, sugerirPedido, sugerirTarefa, TIPO_EVENTO, type Aplicada, type SugestaoTarefa } from "@/lib/v2/sugestaoTarefa";
import { registrarEvento } from "@/lib/v2/eventos";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "@/lib/auth";
import { LANG_COOKIE, getT } from "@/lib/v2/i18n";
import { podeFinancas } from "@/lib/v2/funcoes";
import { NATUREZAS } from "@/lib/v2/dre";
import { contarUso, proporIA, type ModoIA, type PropostaIA } from "@/lib/v2/ia";
import { chaveAnexo, chaveTrecho, corrigirFato, criarFonte, definirEquipeFato, getFatos, getFontes, podeRevisar, processarFonte, responderComFatos, revisarFato } from "@/lib/v2/conhecimento";
import { ACOES, auditoriaSemanal, getAlertas, resolverAlerta, type Acao } from "@/lib/v2/auditor";
import { decidirProposta, enfileirarPropostas, getPropostas, podeDecidir, proporMudancas } from "@/lib/v2/propostas";
import {
  criarTarefasLacunas, definirResponsavel, enviarAoConhecimento, getColetivo, getDiagnostico, participa, participantes, podeEditarSecao,
  rascunhoColetivoIA, rascunhoIA, salvarColetivo, salvarRespostas, type Resposta,
  agendarReuniao, criarTarefasCalendario, criarTarefasItens, gerarCalendario, gerarPauta, itensSugeridos, salvarCalendario, salvarItens, salvarPeriodo, salvarOrcamento, type Item,
  aceitarCodigo, gerarConsolidado, montarDocumento, publicarCodigo, rascunhoCodigo, salvarCodigo, traduzirDocumento,
  criarDiagnostico, encerrarDiagnostico,
} from "@/lib/v2/diagnostico";
import { pedirTrabalho } from "@/lib/v2/trabalhos";
import { apagarPrevia, getPrevia, importaveis, numBR, salvarPrevia } from "@/lib/v2/importarFinancas";
import { salvarComprovante } from "@/lib/v2/comprovantes";
import { MAX_FOCO, getFoco, salvarFoco, salvarFocoAmanha } from "@/lib/v2/foco";
import { RECORRENCIAS, parseAtividade } from "@/lib/tarefaNote";
import { ACERVO_TIPOS, CATEGORIAS, addToEquipe, arquivoDaTarefa, alterarLancamento, anularLancamento, editarLancamento, UNIDADES, getContas, getLancamentos, pessoasReembolso, reembolsarLancamento, arquivarAcervo, can, createAcervo, createEvento, getAcervo, podeEditarAcervo, updateAcervo, createLancamento, quitarLancamento, createPessoa, createTarefa, currentUser, getEquipes, getEventos, getObjetivos, getPessoas, getProjetos, getTarefaDetalhe, getTarefas, setEquipeAcesso, setTarefaStatus, updateEvento, updateObjetivo, updateTarefa, type Status, mudarTarefa, today, addArquivo, addLink, aplicarSugestao, comentar, editChecklist, removeAnexo, setAvisosPessoa, setDescricao, setEquipeAvisos, podeVerProjeto } from "@/lib/v2/data";

// Every action re-checks who is calling and what they may do (plan §4.4) — the hidden
// buttons in the UI are only a convenience, never the guard.
async function requireUser() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

/** How a person appears in a task's activity log: first name (or login). */
const actorName = (me: { username: string; pessoa: { name: string } | null }) => me.pessoa?.name.split(" (")[0] ?? me.username;

const pick = (v: FormDataEntryValue | null, allowed: string[]) => {
  const s = String(v ?? "");
  return allowed.includes(s) ? s : "";
};
/** Finanças: the account field (any existing account, archived ones included, so editing an old entry keeps it). */
const contaDe = (form: FormData) => pick(form.get("conta"), getContas().map((c) => c.id));
// separações (plano financas fase 3): business unit, restricted fund, DRE natureza of the entry
const unidadeForm = (form: FormData) => pick(form.get("unidade"), Object.keys(UNIDADES));
const recursoForm = (form: FormData) => String(form.get("recurso") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
// "Pago com dinheiro de" (DS 10.25): only expenses can be reimbursed
const reembolsoDe = (form: FormData, tipo: string, atual = "") => (tipo === "despesa" ? pick(form.get("reembolsar"), [...pessoasReembolso().map((p) => p.id), ...(atual ? [atual] : [])]) : ""); // atual: keep who is owed even if they left the teams
const recorrencia = (form: FormData) => pick(form.get("recorrencia"), [...RECORRENCIAS]);

const safeBack = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : "/hoje";
};

export async function setStatusAction(form: FormData) {
  const me = await requireUser();
  const status = String(form.get("status")) as Status;
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  if (!t || !["todo", "doing", "done"].includes(status) || !can.editTarefa(me, t)) return;
  setTarefaStatus(t.id, status, actorName(me));
  revalidatePath("/", "layout");
  revalidatePath(`/tarefas/${t.id}`);
}

export async function createTarefaAction(form: FormData) {
  const me = await requireUser();
  const title = String(form.get("title") ?? "").trim().slice(0, 200);
  const equipe = pick(form.get("equipe"), getEquipes().map((e) => e.id));
  if (!title || !can.criarEm(me, equipe)) return;
  const prazo = String(form.get("prazo") ?? "");
  const pessoas = getPessoas().map((p) => p.id);
  const projeto = pick(form.get("projeto"), getProjetos().map((p) => p.id));
  const objetivo = pick(form.get("objetivo"), getObjetivos().map((o) => o.id));
  const checklist = String(form.get("checklist") ?? "").split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\[ ?x?\])\s*/i, "").trim().slice(0, 200)).filter(Boolean).slice(0, 30);
  const id = createTarefa({
    title,
    equipe,
    recorrencia: recorrencia(form),
    projeto,
    objetivo,
    prazo: /^\d{4}-\d{2}-\d{2}$/.test(prazo) ? prazo : "",
    responsaveis: [...new Set(form.getAll("responsaveis").map(String))].filter((id) => pessoas.includes(id)),
    priority: pick(form.get("prioridade"), ["baixa", "média", "alta", "urgente"]) || undefined,
    area: pick(form.get("area"), getEquipes().find((e) => e.id === equipe)?.areas ?? []) || undefined,
  }, actorName(me), {
    descricao: String(form.get("descricao") ?? "").replace(/\r/g, "").trim().slice(0, 4000) || undefined,
    checklist: checklist.map((texto) => ({ feito: false, texto })),
  });
  const aplicada = aplicadaDe(form);
  if (aplicada) {
    const c = compararSugestao(aplicada, { equipe, prazo: /^\d{4}-\d{2}-\d{2}$/.test(prazo) ? prazo : "", prioridade: pick(form.get("prioridade"), ["baixa", "média", "alta", "urgente"]), responsaveis: [...new Set(form.getAll("responsaveis").map(String))], projeto });
    if (c.total) registrarEvento(me.pessoa?.id, TIPO_EVENTO, detalheCriou("tarefa", c), "plataforma");
  }
  // "+" de uma coluna do Quadro: a tarefa já nasce no estado da coluna
  const estado = pick(form.get("status"), ["doing", "done"]);
  if (estado) setTarefaStatus(id, estado as Status, actorName(me));
  revalidatePath("/", "layout");
  if (form.get("outra")) {
    // keep the context (team, project, objective, where to go back) for the next task
    const q = new URLSearchParams({ criada: id, ...(equipe ? { equipe } : {}), ...(projeto ? { projeto } : {}), ...(objetivo ? { objetivo } : {}), back: safeBack(form.get("back")) });
    redirect(`/tarefas/nova?${q}`);
  }
  redirect(safeBack(form.get("back")));
}

/** Adds a person to one or more teams (checkboxes send several `equipe`). */
export async function addToEquipeAction(form: FormData) {
  const me = await requireUser();
  const todas = getEquipes();
  const escolhidas = [...new Set(form.getAll("equipe").map(String))].filter((id) => {
    const e = todas.find((x) => x.id === id);
    // a management team gives full access to everything: only management can add people to it
    return !!e && can.gerirEquipe(me, id) && !(e.gestao && !me.gestao);
  });
  await tentar(async () => {
    if (!escolhidas.length) throw new Error("Escolha pelo menos uma equipe");
    for (const id of escolhidas) addToEquipe(String(form.get("pessoa")), id, actorName(me));
  });
  const { avisarBoasVindas } = await import("@/lib/v2/rotinas");
  for (const id of escolhidas) void avisarBoasVindas(String(form.get("pessoa")), id).catch(() => {}); // DS 10.20 (production only)
  revalidatePath("/", "layout");
}

export async function dispensarBoasVindasAction(form: FormData) {
  const me = await requireUser();
  if (!me.pessoa) return;
  const { dispensarBoasVindas } = await import("@/lib/v2/data");
  dispensarBoasVindas(me.pessoa.id, String(form.get("equipe") ?? ""));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- internal notes about a person (management only)

async function notasGestao(form: FormData) {
  const me = await requireUser();
  const { podeNotasInternas } = await import("@/lib/v2/notasInternas");
  if (!podeNotasInternas(me)) throw new Error("Só a gestão vê as notas internas");
  const pessoa = getPessoas().find((p) => p.id === String(form.get("pessoa")));
  if (!pessoa) throw new Error("Pessoa não encontrada");
  return { me, pessoa };
}

export async function notaInternaAction(form: FormData) {
  await tentar(async () => {
    const { me, pessoa } = await notasGestao(form);
    const n = await import("@/lib/v2/notasInternas");
    const texto = String(form.get("texto") ?? "");
    const nota = String(form.get("nota") ?? "");
    const modo = String(form.get("modo") ?? "nova");
    if (modo === "editar") n.editarNota(pessoa.id, nota, texto, actorName(me));
    else if (modo === "comentar") n.comentarNota(pessoa.id, nota, texto, actorName(me));
    else n.addNota(pessoa.id, texto, actorName(me));
  });
  revalidatePath("/", "layout");
}

/** Gestão: take a person out of a team. Guards: nobody removes themselves from management, and the
 *  management team never ends up empty (that would lock everyone out of the admin views). */
export async function removerDaEquipeAction(form: FormData) {
  const me = await requireUser();
  const pessoa = String(form.get("pessoa")), equipeId = String(form.get("equipe"));
  const e = getEquipes().find((x) => x.id === equipeId);
  await tentar(async () => {
    if (!me.gestao || !e) throw new Error("Só a gestão remove pessoas das equipes");
    if (e.gestao && pessoa === me.pessoa?.id) throw new Error("Você não pode tirar a si mesmo da gestão");
    if (e.gestao && e.membros.filter((m) => m !== pessoa).length === 0) throw new Error("A equipe de gestão não pode ficar vazia");
    const { removeFromEquipe } = await import("@/lib/v2/data");
    removeFromEquipe(pessoa, equipeId, actorName(me));
  });
  revalidatePath("/", "layout");
}

/** Gestão: send each selected person their own registration link (Notificar limits apply: it stops at the first limit). */
export async function cadastroLoteAction(form: FormData): Promise<{ enviados?: number; semWhats?: number; parou?: string; error?: string }> {
  const me = await requireUser();
  if (!me.gestao) return { error: "Só a gestão envia em lote" };
  const ids = [...new Set(form.getAll("ids").map(String))].slice(0, 30);
  const pessoas = getPessoas().filter((p) => ids.includes(p.id));
  const { enviar, textoLink } = await import("@/lib/v2/notificar");
  const { headers } = await import("next/headers");
  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_APP_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  let enviados = 0, semWhats = 0, parou = "";
  for (const p of pessoas) {
    if (!p.whatsapp) { semWhats++; continue; }
    try { await enviar(p, textoLink(p, "cadastro", origin), "cadastro", actorName(me)); enviados++; }
    catch (e) { parou = (e as Error).message; if (/limite|Limite/.test(parou)) break; }
  }
  revalidatePath("/pessoas");
  return { enviados, semWhats, parou };
}

/** Gestão (Acervo → Agenda work plan, DS 10.24): WhatsApp to everyone who still owes answers to Lynn's homework,
 *  with their link and an optional deadline. Same limits as Notificar; suspended people and people without
 *  WhatsApp are skipped and counted. */
export async function pedirRespostasAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) redirect("/acervo");
  const prazo = /^\d{4}-\d{2}-\d{2}$/.test(String(form.get("prazo") ?? "")) ? String(form.get("prazo")) : "";
  const { planoTrabalho, pedidos, textoPedido } = await import("@/lib/v2/planoTrabalho");
  const { enviar } = await import("@/lib/v2/notificar");
  const { headers } = await import("next/headers");
  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_APP_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const p = planoTrabalho();
  let enviados = 0, pulados = 0, parou = "";
  for (const x of p ? pedidos(p, me.pessoa?.id) : []) {
    if (x.motivo) { pulados++; continue; }
    try { await enviar(x.pessoa, textoPedido(x, p!.d, prazo, origin), "alerta", actorName(me)); enviados++; }
    catch (e) { parou = (e as Error).message; if (/limite/i.test(parou)) break; }
  }
  const msg = `Pedido enviado a ${enviados} pessoa${enviados === 1 ? "" : "s"}${pulados ? ` · ${pulados} sem acesso ou sem WhatsApp` : ""}`;
  redirect(`/acervo?aba=plano&${parou ? `erro=${encodeURIComponent(`${msg}. Parou: ${parou}`.slice(0, 200))}` : `ok=${encodeURIComponent(msg)}`}`);
}

/** Gestão: suspend or restore someone's access (no login, no notices; teams and tasks stay). Never yourself. */
export async function suspensoAction(form: FormData) {
  const me = await requireUser();
  const pessoa = String(form.get("pessoa"));
  await tentar(async () => {
    if (!me.gestao) throw new Error("Só a gestão suspende acessos");
    if (pessoa === me.pessoa?.id) throw new Error("Você não pode suspender o próprio acesso");
    const { setSuspenso } = await import("@/lib/v2/data");
    setSuspenso(pessoa, form.get("suspenso") === "true", actorName(me));
  });
  revalidatePath("/", "layout");
}

/** Gestão: mark a note as an outside contact / group (or back to person). */
export async function externoAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  const { setExterno } = await import("@/lib/v2/data");
  const pessoa = getPessoas().find((p) => p.id === String(form.get("pessoa")));
  await tentar(async () => {
    if (!pessoa) throw new Error("Pessoa não encontrada");
    const externo = form.get("externo") === "true";
    if (externo && pessoa.equipes.length) throw new Error("Tire a pessoa das equipes antes de marcar como contato externo");
    setExterno(pessoa.id, externo, actorName(me));
  });
  revalidatePath("/", "layout");
}

export async function funcaoAction(form: FormData) {
  const me = await requireUser();
  const p = getPessoas().find((x) => x.id === String(form.get("pessoa")));
  if (!p || !(me.gestao || can.gerirPessoa(me, p))) return;
  const { setFuncao } = await import("@/lib/v2/data");
  await tentar(async () => setFuncao(p.id, String(form.get("funcao") ?? ""), actorName(me)));
  revalidatePath("/", "layout");
}

export async function coordenacaoAction(form: FormData) {
  const me = await requireUser();
  const pessoa = String(form.get("pessoa")), equipeId = pick(form.get("equipe"), getEquipes().map((e) => e.id));
  await tentar(async () => {
    if (!me.gestao || !equipeId) throw new Error("Só a gestão muda a coordenação");
    const { setCoordenacao } = await import("@/lib/v2/data");
    setCoordenacao(pessoa, equipeId, form.get("coordena") === "true", actorName(me));
  });
  revalidatePath("/", "layout");
}

export async function createPessoaAction(form: FormData) {
  const me = await requireUser();
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  const equipe = pick(form.get("equipe"), getEquipes().map((e) => e.id));
  if (!name || !(equipe ? can.gerirEquipe(me, equipe) : me.gestao)) return;
  const id = createPessoa(name, equipe);
  revalidatePath("/", "layout");
  redirect(getEquipes().find((e) => e.id === equipe)?.contatos ? `/pessoas/${id}/ponte` : `/pessoas/${id}`);
}

// ---------------------------------------------------------------- Pessoas: papel, referente e "Completar fichas" (DS 10.23)
const listaTemas = (v: FormDataEntryValue | null) => [...new Set(String(v ?? "").split(",").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 8).map((x) => x.slice(0, 60));
const papelLimpo = (v: FormDataEntryValue | null) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

/** Responsabilidades card: the person themselves or gestão edits role and "referente de". */
export async function camposPessoaAction(form: FormData) {
  const me = await requireUser();
  const p = getPessoas().find((x) => x.id === String(form.get("pessoa")));
  if (!p || !(me.gestao || me.pessoa?.id === p.id)) return;
  const { setCamposPessoa } = await import("@/lib/v2/data");
  setCamposPessoa(p.id, { funcao: papelLimpo(form.get("funcao")), referenteDe: listaTemas(form.get("referente")) }, actorName(me));
  revalidatePath("/", "layout");
}

const fichasEditaveis = () => getPessoas().filter((p) => !p.contato && !p.externo);

export async function sugerirFichasAction() {
  const me = await requireUser();
  if (!me.gestao) return;
  const { sugerirFichas } = await import("@/lib/v2/pessoasFicha");
  const { vault } = await import("@/lib/v2/data");
  const { getFatos } = await import("@/lib/v2/conhecimento");
  const alvo = fichasEditaveis().filter((p) => !p.funcao || !p.equipes.length || !p.referenteDe.length);
  await tentar(async () => { if (alvo.length) await sugerirFichas(vault(), alvo, { equipes: getEquipes(), tarefas: getTarefas(), fatos: getFatos().filter((f) => f.status === "confirmado"), projetos: getProjetos() }); });
  revalidatePath("/pessoas/completar");
  redirect("/pessoas/completar");
}

export async function salvarFichasAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  const { setCamposPessoa } = await import("@/lib/v2/data");
  const { normalizarFone } = await import("@/lib/v2/whatsapp");
  const equipes = getEquipes().filter((e) => !e.contatos && (!e.gestao || me.gestao)).map((e) => e.id);
  let n = 0;
  for (const p of fichasEditaveis()) {
    if (!form.has(`papel_${p.id}`)) continue; // only the rows on the page
    const email = String(form.get(`email_${p.id}`) ?? "").trim().slice(0, 120);
    const fone = String(form.get(`whats_${p.id}`) ?? "").trim();
    const mudou = setCamposPessoa(p.id, {
      funcao: papelLimpo(form.get(`papel_${p.id}`)),
      referenteDe: listaTemas(form.get(`ref_${p.id}`)),
      ...(email === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email } : {}),
      // untouched field = no change (keeps the verification); a new number is normalised (Brazil by default) and must be verified again
      ...(fone === p.whatsapp ? {} : fone === "" ? { whatsapp: "" } : normalizarFone(fone, "55") ? { whatsapp: normalizarFone(fone, "55") } : {}),
    }, actorName(me));
    const eq = pick(form.get(`equipe_${p.id}`), equipes);
    if (eq && !p.equipes.includes(eq)) addToEquipe(p.id, eq, actorName(me));
    if (mudou || eq) n++;
  }
  revalidatePath("/", "layout");
  redirect(`/pessoas/completar?ok=${n}`);
}

// ---------------------------------------------------------------- Objetivos (DS 10.22)
const podeEditarObjetivo = (me: Awaited<ReturnType<typeof requireUser>>, o: { equipe: string; responsavel: string }) =>
  me.gestao || me.coordena.includes(o.equipe) || (!!me.pessoa && o.responsavel === me.pessoa.id);

export async function objetivoAction(form: FormData) {
  const me = await requireUser();
  const id = String(form.get("id") ?? "");
  const atual = id ? getObjetivos().find((o) => o.id === id) : undefined;
  if (id ? !atual || !podeEditarObjetivo(me, atual) : !me.gestao) return;
  const titulo = String(form.get("titulo") ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  const equipes = getEquipes().filter((e) => !e.contatos).map((e) => e.id);
  const equipe = pick(form.get("equipe"), equipes);
  if (titulo.length < 3 || !equipe) return;
  const num = (k: string) => { const v = Number(String(form.get(k) ?? "").replace(",", ".")); return Number.isFinite(v) ? v : 0; };
  const tipo = form.get("tipo") === "numero" ? "numero" : "marcos";
  const { salvarObjetivo } = await import("@/lib/v2/objetivos");
  const novo = await salvarObjetivo({
    id: atual?.id, titulo, descricao: String(form.get("descricao") ?? "").trim().slice(0, 2000),
    projeto: pick(form.get("projeto"), getProjetos().map((p) => p.id)), equipe, apoio: atual?.apoio ?? [],
    responsavel: pick(form.get("responsavel"), getPessoas().filter((p) => !p.contato && !p.externo).map((p) => p.id)),
    inicio: isDate(form.get("inicio")), prazo: isDate(form.get("prazo")),
    meta: tipo === "numero" ? { inicial: num("inicial"), alvo: num("alvo"), unidade: String(form.get("unidade") ?? "").trim().slice(0, 30) } : null,
    marcos: tipo === "marcos" ? String(form.get("marcos") ?? "").split(/\r?\n/).map((x) => x.replace(/^[-*\s[\]x]+/i, "").trim()).filter(Boolean).slice(0, 8).map((x) => x.slice(0, 160)) : [],
  });
  revalidatePath("/", "layout");
  redirect(`/objetivos/${novo}`);
}

export async function checkinObjetivoAction(form: FormData) {
  const me = await requireUser();
  const o = getObjetivos().find((x) => x.id === String(form.get("id")));
  if (!o || !(me.gestao || (!!me.pessoa && o.responsavel === me.pessoa.id))) return;
  const { checkinObjetivo } = await import("@/lib/v2/objetivos");
  const v = String(form.get("valor") ?? "").replace(",", ".");
  await tentar(async () => checkinObjetivo(o.id, actorName(me), {
    valor: o.meta && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined,
    marcosFeitos: o.marcos.length ? form.getAll("marco").map(Number).filter((i) => i >= 0 && i < o.marcos.length) : undefined,
    texto: String(form.get("texto") ?? "").slice(0, 400),
  }));
  revalidatePath("/", "layout");
}

export async function fecharObjetivoAction(form: FormData) {
  const me = await requireUser();
  const o = getObjetivos().find((x) => x.id === String(form.get("id")));
  if (!o || !podeEditarObjetivo(me, o)) return;
  const { fecharObjetivo } = await import("@/lib/v2/objetivos");
  await fecharObjetivo(o.id, String(form.get("motivo") ?? ""), actorName(me));
  revalidatePath("/", "layout");
  redirect("/objetivos");
}

// ---------------------------------------------------------------- Projetos (DS 10.21)
const podeEditarProjeto = (me: Awaited<ReturnType<typeof requireUser>>, p: { equipes: string[]; lider: string }) =>
  me.gestao || p.equipes.some((e) => me.coordena.includes(e)) || (!!me.pessoa && p.lider === me.pessoa.id);

export async function projetoAction(form: FormData) {
  const me = await requireUser();
  const { PROJETO_ESTADOS, PROJETO_SOBRE, salvarProjeto } = await import("@/lib/v2/data");
  const id = String(form.get("id") ?? "");
  const atual = id ? getProjetos().find((p) => p.id === id) : undefined;
  if (id ? !atual || !podeEditarProjeto(me, atual) || !podeVerProjeto(me, atual) : !me.gestao) return;
  const nome = String(form.get("nome") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (nome.length < 3) return;
  const equipes = form.getAll("equipes").map(String).filter((e) => getEquipes().some((x) => x.id === e && !x.contatos));
  const novo = salvarProjeto({
    id: atual?.id, nome, descricao: String(form.get("descricao") ?? "").trim().slice(0, 2000), equipes,
    status: (pick(form.get("status"), [...PROJETO_ESTADOS]) || "ativo") as (typeof PROJETO_ESTADOS)[number],
    lider: pick(form.get("lider"), getPessoas().filter((p) => !p.contato && !p.externo).map((p) => p.id)),
    inicio: isDate(form.get("inicio")), fim: isDate(form.get("fim")), privado: me.gestao ? form.get("privado") === "on" : !!atual?.privado,
    sobre: Object.fromEntries(PROJETO_SOBRE.map(([k]) => [k, String(form.get(k) ?? "").replace(/\r\n/g, "\n").replace(/^## /gm, "").trim().slice(0, 1500)])) as never,
  }, actorName(me));
  revalidatePath("/", "layout");
  redirect(`/projetos/${novo}`);
}

/** Tasks without a project the person can edit (triage, DS 10.21); `de` = also re-sort the tasks of that project. */
async function semProjetoDe(me: Awaited<ReturnType<typeof requireUser>>, de = "") {
  return getTarefas().filter((t) => t.status !== "done" && (!t.projeto || (!!de && t.projeto === de)) && can.editTarefa(me, t));
}
const deProjeto = (form: FormData) => pick(form.get("de"), getProjetos().map((p) => p.id));

export async function sugerirProjetosAction(form: FormData) {
  const me = await requireUser();
  const de = deProjeto(form);
  const { sugerirProjetos } = await import("@/lib/v2/projetos");
  const { vault } = await import("@/lib/v2/data");
  const lista = await semProjetoDe(me, de);
  await tentar(async () => { if (lista.length) await sugerirProjetos(vault(), lista.slice(0, 240), getProjetos(), getEquipes()); });
  revalidatePath("/projetos/sem-projeto");
  redirect(`/projetos/sem-projeto${de ? `?de=${de}` : ""}`);
}

export async function salvarProjetosAction(form: FormData) {
  const me = await requireUser();
  const ids = new Set(getProjetos().map((p) => p.id));
  const de = deProjeto(form);
  const pode = new Map((await semProjetoDe(me, de)).map((t) => [t.id, t]));
  let n = 0;
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("p_")) continue;
    const t = pode.get(k.slice(2)), pid = String(v);
    if (!t || !pid || !ids.has(pid) || pid === t.projeto) continue;
    mudarTarefa(t.id, { projeto: pid }, actorName(me)); n++;
  }
  revalidatePath("/", "layout");
  redirect(`/projetos/sem-projeto?ok=${n}${de ? `&de=${de}` : ""}`);
}

// Facts by project (DS 10.21, gestão): same triage as the tasks, over the knowledge base.
const fatosDe = async (de: string) => {
  const { getFatos } = await import("@/lib/v2/conhecimento");
  return getFatos().filter((f) => (f.status === "confirmado" || f.status === "proposto") && (!f.projetos.length || (!!de && f.projetos.includes(de))));
};

export async function sugerirProjetosFatosAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  const de = deProjeto(form);
  const { sugerirProjetosItens } = await import("@/lib/v2/projetos");
  const { vault } = await import("@/lib/v2/data");
  const lista = await fatosDe(de);
  await tentar(async () => { if (lista.length) await sugerirProjetosItens(vault(), "fatos", lista.slice(0, 300).map((f) => ({ id: f.id, texto: f.texto, equipe: f.equipe })), getProjetos(), getEquipes()); });
  revalidatePath("/conhecimento/projetos");
  redirect(`/conhecimento/projetos${de ? `?de=${de}` : ""}`);
}

export async function salvarProjetosFatosAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  const de = deProjeto(form);
  const { definirProjetosFato } = await import("@/lib/v2/conhecimento");
  const ids = new Set(getProjetos().map((p) => p.id));
  const fatos = new Map((await fatosDe(de)).map((f) => [f.id, f]));
  let n = 0;
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("p_")) continue;
    const f = fatos.get(k.slice(2)), pid = String(v);
    if (!f || (pid && !ids.has(pid))) continue;
    const atual = de && f.projetos.includes(de) ? de : "";
    if (pid === atual) continue;
    definirProjetosFato(f.id, [...f.projetos.filter((x) => x !== de), ...(pid ? [pid] : [])], actorName(me)); n++;
  }
  revalidatePath("/", "layout");
  redirect(`/conhecimento/projetos?ok=${n}${de ? `&de=${de}` : ""}`);
}

// Public or internal (DS 10.28, gestão): what a fact may be used for in material for outsiders.
const FILTROS_PUBLICO = ["classificar", "publicos", "internos", "todos"];
const filtroPublico = (form: FormData) => { const f = String(form.get("f") ?? ""); return FILTROS_PUBLICO.includes(f) ? f : "classificar"; };

export async function sugerirPublicoAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  const { getFatos } = await import("@/lib/v2/conhecimento");
  const { sugerirPublico } = await import("@/lib/v2/publico");
  const { vault } = await import("@/lib/v2/data");
  const nomes = new Map(getProjetos().map((p) => [p.id, p.nome]));
  const lista = getFatos().filter((f) => f.status === "confirmado" && f.publico === null).slice(0, 300);
  await tentar(async () => { await sugerirPublico(vault(), lista, (id) => nomes.get(id) ?? id); });
  revalidatePath("/conhecimento/publico");
  redirect(`/conhecimento/publico?f=${filtroPublico(form)}`);
}

export async function salvarPublicoAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  const { getFatos, definirPublicoFato } = await import("@/lib/v2/conhecimento");
  const { USOS } = await import("@/lib/v2/publico");
  const fatos = new Map(getFatos().filter((f) => f.status === "confirmado").map((f) => [f.id, f]));
  let n = 0;
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("v_")) continue;
    const f = fatos.get(k.slice(2));
    if (!f || (v !== "p" && v !== "i")) continue;
    const publico = v === "p", u = String(form.get(`u_${f.id}`) ?? ""), uso = (USOS as readonly string[]).includes(u) ? u : "outro";
    if (f.publico !== null && f.publico === publico && f.uso === uso) continue; // classified and unchanged
    definirPublicoFato(f.id, publico, uso, actorName(me)); n++;
  }
  revalidatePath("/", "layout");
  redirect(`/conhecimento/publico?ok=${n}&f=${filtroPublico(form)}`);
}

// ---------------------------------------------------------------- Reunião fixa (DS 10.16)
export async function reuniaoFixaAction(form: FormData) {
  const me = await requireUser();
  const e = getEquipes().find((x) => x.id === String(form.get("equipe")));
  if (!e || e.contatos || !can.gerirEquipe(me, e.id)) return;
  const dia = Math.min(7, Math.max(0, Number(form.get("dia")) || 0)), hora = String(form.get("hora") ?? "");
  const { setReuniaoFixa } = await import("@/lib/v2/data");
  setReuniaoFixa(e.id, dia, /^\d{2}:\d{2}$/.test(hora) ? hora : "");
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Procedimentos (DS 10.17) + presença (DS 10.18)
export async function procedimentoAction(form: FormData) {
  const me = await requireUser();
  const e = getEquipes().find((x) => x.id === String(form.get("equipe")));
  if (!e || e.contatos || !can.gerirEquipe(me, e.id)) return;
  const { GATILHOS, getProcedimentos, salvarProcedimento } = await import("@/lib/v2/rotinas");
  const id = String(form.get("id") ?? "");
  const antigo = id ? getProcedimentos().find((p) => p.id === id && p.equipe === e.id) : undefined;
  if (id && !antigo) return;
  const titulo = String(form.get("titulo") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (titulo.length < 3) return;
  const gatilho = (pick(form.get("gatilho"), [...GATILHOS]) || "manual") as (typeof GATILHOS)[number];
  const responsavel = pick(form.get("responsavel"), getPessoas().filter((p) => !p.contato && !p.externo).map((p) => p.id));
  salvarProcedimento({
    id: antigo?.id, titulo, equipe: e.id, gatilho, dia: Math.min(7, Math.max(1, Number(form.get("dia")) || 1)),
    antesDias: Math.min(60, Math.max(-60, Math.round(Number(form.get("antes_dias")) || 0))), eventoContem: String(form.get("evento_contem") ?? "").trim().slice(0, 40),
    responsavel, passos: String(form.get("passos") ?? "").split(/\r?\n/).map((x) => x.replace(/^[-*\s[\]x]+/i, "").trim()).filter(Boolean).slice(0, 30).map((x) => x.slice(0, 200)),
    arquivado: form.get("arquivar") === "1",
  });
  revalidatePath("/", "layout");
  redirect(`/equipes/${e.id}?aba=procedimentos`);
}

export async function gerarProcedimentoAction(form: FormData) {
  const me = await requireUser();
  const { getProcedimentos, gerarTarefa } = await import("@/lib/v2/rotinas");
  const p = getProcedimentos().find((x) => x.id === String(form.get("id")));
  if (!p || p.arquivado || !can.gerirEquipe(me, p.equipe)) return;
  const id = gerarTarefa(createTarefa, p, today(), undefined, actorName(me));
  revalidatePath("/", "layout");
  redirect(`/tarefas/${id}`);
}

/** One tap on a day of "where I am this week": the person themselves, or the coordination for a member. */
export async function presencaAction(form: FormData) {
  const me = await requireUser();
  const pessoa = getPessoas().find((x) => x.id === String(form.get("pessoa")));
  if (!pessoa || pessoa.contato || !(me.pessoa?.id === pessoa.id || can.gerirPessoa(me, pessoa))) return;
  const { getPresenca, proximoEstado, segunda, setPresenca } = await import("@/lib/v2/rotinas");
  const semana = segunda(today());
  const dias = getPresenca(semana)[pessoa.id] ?? Array(7).fill("");
  if (form.get("copiar") === "1") {
    const passada = getPresenca(segunda(new Date(Date.parse(`${semana}T12:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10)))[pessoa.id];
    if (passada) setPresenca(semana, pessoa.id, passada);
  } else {
    const i = Math.min(6, Math.max(0, Number(form.get("dia")) || 0));
    dias[i] = proximoEstado(dias[i]);
    setPresenca(semana, pessoa.id, dias);
  }
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Sobre a equipe + pedidos (DS 10.13–10.14)
/** "Rascunho com o Pinu" (DS 10.13): a draft of the four sections; nothing is saved here. */
export async function rascunhoSobreAction(equipe: string, atual: Record<string, string>): Promise<{ rascunho?: Record<string, string>; error?: string }> {
  const me = await requireUser();
  const e = getEquipes().find((x) => x.id === String(equipe));
  if (!e || e.contatos || !can.gerirEquipe(me, e.id)) return { error: "Sem permissão" };
  try {
    const { rascunhoSobre } = await import("@/lib/v2/rascunhoSobre");
    const limpo = Object.fromEntries(Object.entries(atual ?? {}).map(([k, v]) => [k, String(v ?? "").slice(0, 1500)]));
    return { rascunho: await rascunhoSobre(me, e.id, limpo) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function sobreEquipeAction(form: FormData) {
  const me = await requireUser();
  const e = getEquipes().find((x) => x.id === String(form.get("equipe")));
  if (!e || !can.gerirEquipe(me, e.id)) return;
  const { SOBRE_SECOES, setSobreEquipe } = await import("@/lib/v2/data");
  const sobre = Object.fromEntries(SOBRE_SECOES.map(([k]) => [k, String(form.get(k) ?? "").replace(/\r\n/g, "\n").replace(/^## /gm, "").trim().slice(0, 1500)]));
  setSobreEquipe(e.id, sobre as never, actorName(me));
  revalidatePath("/", "layout");
  redirect(`/equipes/${e.id}?aba=sobre`);
}

export async function pedirAction(form: FormData) {
  const me = await requireUser();
  const e = getEquipes().find((x) => x.id === String(form.get("equipe")) && !x.contatos);
  const titulo = String(form.get("titulo") ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!me.pessoa || !e || titulo.length < 3) return;
  const prazo = isDate(form.get("prazo"));
  const id = createTarefa({ title: titulo, equipe: e.id, prazo, responsaveis: [], projeto: "", objetivo: "", recorrencia: "", pedidoPor: me.pessoa.id },
    actorName(me), { descricao: String(form.get("descricao") ?? "").trim().slice(0, 3000) || undefined, semAviso: true });
  const aplicada = aplicadaDe(form);
  if (aplicada) {
    const c = compararSugestao(aplicada, { equipe: e.id, prazo });
    if (c.total) registrarEvento(me.pessoa.id, TIPO_EVENTO, detalheCriou("pedido", c), "plataforma");
  }
  const { avisarPedido } = await import("@/lib/v2/pedidos");
  void avisarPedido(e, { id, titulo, prazo }, { id: me.pessoa.id, nome: me.pessoa.name }).catch(() => {});
  revalidatePath("/", "layout");
  redirect("/pedidos?enviado=1");
}

export async function recusarPedidoAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  if (!t || !t.pedidoPor || !can.gerirEquipe(me, t.equipe)) return;
  const { recusarPedido } = await import("@/lib/v2/data");
  await tentar(async () => recusarPedido(t.id, String(form.get("motivo") ?? ""), actorName(me)));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Pontes (contact card + conversations)
const contatoGerivel = async (form: FormData) => {
  const me = await requireUser();
  const p = getPessoas().find((x) => x.id === String(form.get("pessoa")));
  return p && p.contato && can.gerirPessoa(me, p) ? { me, p } : null;
};

export async function ponteAction(form: FormData) {
  const ok = await contatoGerivel(form);
  if (!ok) return;
  const txt = (k: string, max = 200) => String(form.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const { PONTE_TIPOS, setPonte } = await import("@/lib/v2/data");
  const vinculo = pick(form.get("vinculo"), getPessoas().filter((x) => !x.contato && !x.externo).map((x) => x.id));
  setPonte(ok.p.id, {
    tipo: pick(form.get("tipo"), [...PONTE_TIPOS]), empresa: txt("empresa", 120), comoConhecemos: txt("como_conhecemos", 300),
    oferece: [...new Set(txt("oferece", 400).split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 12),
    vinculo, proximoPasso: txt("proximo_passo", 300), reconectarDias: Math.min(730, Math.max(7, Number(form.get("reconectar_dias")) || 90)),
  }, actorName(ok.me));
  revalidatePath("/", "layout");
  redirect(`/pessoas/${ok.p.id}`);
}

export async function conversaAction(form: FormData) {
  const ok = await contatoGerivel(form);
  const texto = String(form.get("texto") ?? "").trim().slice(0, 1000);
  if (!ok || !texto) return;
  const { registrarConversa } = await import("@/lib/v2/data");
  const proximo = form.has("proximo_passo") ? String(form.get("proximo_passo") ?? "") : undefined;
  registrarConversa(ok.p.id, isDate(form.get("data")) || today(), texto, actorName(ok.me), proximo || undefined);
  revalidatePath("/", "layout");
}

export async function setEquipeAcessoAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  setEquipeAcesso(String(form.get("equipe")), form.get("acesso") === "true");
  revalidatePath("/", "layout");
}

const isDate = (v: FormDataEntryValue | null) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : "");

/** Full edit of a task — also used to triage "Sem equipe" tasks into a team and to people. */
export async function updateTarefaAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  if (!t || !(can.editTarefa(me, t) || can.assumir(me, t))) return;
  const equipes = getEquipes().map((e) => e.id), pessoas = getPessoas().map((p) => p.id);
  const equipe = pick(form.get("equipe"), equipes);
  // Moving a task to another team needs rights there; only gestão may leave it without a team.
  if (equipe !== t.equipe && !(equipe ? can.criarEm(me, equipe) : me.gestao)) return;
  const status = String(form.get("status")) as Status;
  const title = String(form.get("title") ?? "").trim().slice(0, 200) || t.title;
  const areas = getEquipes().find((e) => e.id === equipe)?.areas ?? [];
  updateTarefa(t.id, {
    title, equipe,
    // an area belongs to its team: the form's choice when it has one, else kept only on the same team
    area: form.has("area") ? pick(form.get("area"), areas) : equipe === t.equipe ? t.area : "",
    priority: pick(form.get("prioridade"), ["baixa", "média", "alta", "urgente"]) || undefined,
    projeto: pick(form.get("projeto"), getProjetos().map((p) => p.id)),
    objetivo: pick(form.get("objetivo"), getObjetivos().map((o) => o.id)),
    prazo: isDate(form.get("prazo")),
    responsaveis: form.getAll("responsaveis").map(String).filter((id) => pessoas.includes(id)),
    status: ["todo", "doing", "done"].includes(status) ? status : t.status,
    recorrencia: form.has("recorrencia") ? recorrencia(form) : t.recorrencia,
  }, actorName(me));
  revalidatePath("/", "layout");
  redirect(safeBack(form.get("back")));
}

const eventoInput = (form: FormData) => {
  const inicio = isDate(form.get("inicio")), fim = isDate(form.get("fim"));
  return {
    titulo: String(form.get("titulo") ?? "").trim().slice(0, 150),
    inicio, fim: fim && inicio && fim >= inicio ? fim : "",
    status: form.get("status") === "confirmado" ? "confirmado" : "a_confirmar",
    equipe: pick(form.get("equipe"), getEquipes().map((e) => e.id)),
    hora: /^\d{2}:\d{2}$/.test(String(form.get("hora") ?? "")) ? String(form.get("hora")) : "",
  };
};

export async function createEventoAction(form: FormData) {
  const me = await requireUser();
  const input = eventoInput(form);
  if (!input.titulo || !input.equipe || !can.gerirEquipe(me, input.equipe)) return;
  createEvento(input);
  revalidatePath("/", "layout");
  redirect("/agenda");
}

export async function updateEventoAction(form: FormData) {
  const me = await requireUser();
  const e = getEventos().find((x) => x.id === String(form.get("id")));
  const input = eventoInput(form);
  // Keeping the old date when the field is cleared avoids wiping "2027-01" (month only) by accident.
  if (!e || !input.titulo || !can.editEvento(me, e) || (input.equipe !== e.equipe && !can.gerirEquipe(me, input.equipe))) return;
  updateEvento(e.id, { ...input, inicio: input.inicio || e.inicio, equipe: input.equipe || e.equipe });
  revalidatePath("/", "layout");
  redirect(safeBack(form.get("back")));
}

export async function updateObjetivoAction(form: FormData) {
  const me = await requireUser();
  if (!can.editObjetivo(me)) return;
  const equipes = getEquipes().map((e) => e.id);
  const equipe = pick(form.get("equipe"), equipes);
  if (!equipe) return;
  updateObjetivo(String(form.get("id")), {
    equipe,
    apoio: form.getAll("apoio").map(String).filter((id) => equipes.includes(id) && id !== equipe),
  });
  revalidatePath("/", "layout");
  redirect(safeBack(form.get("back")));
}

// ---------------------------------------------------------------- task detail (T1)

/** The task and whether the caller may change it (comments are open to anyone who can see it). */
async function tarefaEditavel(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  return { me, t, pode: !!t && (can.editTarefa(me, t) || can.assumir(me, t)) };
}
const voltarTarefa = (id: string) => revalidatePath(`/tarefas/${id}`);

export async function descricaoAction(form: FormData) {
  const { me, t, pode } = await tarefaEditavel(form);
  if (!t || !pode) return;
  setDescricao(t.id, String(form.get("descricao") ?? "").slice(0, 20000), actorName(me));
  voltarTarefa(t.id);
}

export async function checklistAction(form: FormData) {
  const { me, t, pode } = await tarefaEditavel(form);
  if (!t || !pode) return;
  const op = String(form.get("op"));
  if (op === "add") editChecklist(t.id, actorName(me), { tipo: "add", texto: String(form.get("texto") ?? "").slice(0, 300) });
  else if (op === "toggle" || op === "remove") editChecklist(t.id, actorName(me), { tipo: op, idx: Number(form.get("idx")) });
  voltarTarefa(t.id);
}

export async function comentarAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  const texto = String(form.get("texto") ?? "").trim();
  if (!t || !texto) return;
  comentar(t.id, texto, actorName(me));
  voltarTarefa(t.id);
}

export async function linkAction(form: FormData) {
  const { me, t, pode } = await tarefaEditavel(form);
  const url = String(form.get("url") ?? "").trim();
  if (!t || !pode || !/^https?:\/\/\S+$/.test(url)) return;
  addLink(t.id, String(form.get("titulo") ?? "").trim().slice(0, 150), url, actorName(me), me.pessoa?.id ?? me.username);
  voltarTarefa(t.id);
}

/** Returns an error message for the upload widget instead of throwing (the user sees why it failed). */
export async function uploadAction(form: FormData): Promise<{ error?: string }> {
  const { me, t, pode } = await tarefaEditavel(form);
  if (!t || !pode) return { error: "Sem permissão" };
  const file = form.get("arquivo");
  if (!(file instanceof File) || !file.size) return { error: "Nenhum arquivo" };
  try {
    addArquivo(t.id, { nome: file.name, bytes: Buffer.from(await file.arrayBuffer()) }, actorName(me), me.pessoa?.id ?? me.username);
  } catch (e) {
    return { error: (e as Error).message };
  }
  voltarTarefa(t.id);
  return {};
}

export async function removeAnexoAction(form: FormData) {
  const { me, t, pode } = await tarefaEditavel(form);
  if (!t || !pode) return;
  removeAnexo(t.id, String(form.get("anexo")), actorName(me));
  voltarTarefa(t.id);
}

// ---------------------------------------------------------------- task AI (T2)

/** "Nova tarefa": the Pinu's suggestion for team, priority, due date, owners and project (DS 10.26). Nothing is written. */
export async function sugerirTarefaAction(titulo: string, descricao: string, anterior?: string): Promise<{ sugestao?: SugestaoTarefa; error?: string }> {
  const me = await requireUser();
  if (!me.gestao) return { error: "Sem permissão" }; // same people who use the AI on tasks
  const t = String(titulo ?? "").trim();
  if (t.length < 12) return {};
  try {
    const sugestao = await sugerirTarefa(me, { titulo: t, descricao: String(descricao ?? ""), anterior: anterior ? String(anterior) : undefined });
    if (sugestao.equipe || sugestao.prazo || sugestao.responsaveis.length || sugestao.projeto || sugestao.prioridade) registrarEvento(me.pessoa?.id, TIPO_EVENTO, `tarefa · ${anterior ? "outra" : "mostrou"}`, "plataforma");
    return { sugestao };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** ✓ on a Pinu suggestion (only counted: what the person does next is measured when creating). */
export async function usouSugestaoAction(tipo: "tarefa" | "pedido") {
  const me = await requireUser();
  if (tipo === "tarefa" || tipo === "pedido") registrarEvento(me.pessoa?.id, TIPO_EVENTO, `${tipo} · usou`, "plataforma");
}

/** The suggestion the form applied (hidden field), compared with what was finally created. */
const aplicadaDe = (form: FormData): Aplicada | null => {
  try { const o = JSON.parse(String(form.get("sugestao_pinu") ?? "")); return o && typeof o === "object" ? o as Aplicada : null; } catch { return null; }
};

/** Pedido (DS 10.14): the Pinu suggests the team and due date. Anyone with a profile (pedidos are open to all), 15/day. */
export async function sugerirPedidoAction(titulo: string, descricao: string, anterior?: string): Promise<{ sugestao?: SugestaoTarefa; error?: string }> {
  const me = await requireUser();
  if (!me.pessoa) return { error: "Sem permissão" };
  const t = String(titulo ?? "").trim();
  if (t.length < 12) return {};
  try {
    const sugestao = await sugerirPedido(me, { titulo: t, descricao: String(descricao ?? ""), anterior: anterior ? String(anterior) : undefined });
    if (sugestao.equipe || sugestao.prazo) registrarEvento(me.pessoa?.id, TIPO_EVENTO, `pedido · ${anterior ? "outra" : "mostrou"}`, "plataforma");
    return { sugestao };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function proporIAAction(id: string, modo: ModoIA): Promise<{ proposta?: PropostaIA; error?: string }> {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === id);
  if (!t || !can.usarIA(me, t)) return { error: "Sem permissão para usar a IA nesta tarefa" };
  if (!["detalhar", "proximo", "atualizar"].includes(modo)) return { error: "Modo inválido" };
  try {
    return { proposta: await proporIA(id, modo, me.username) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function fazerPorMimAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  if (!t || !can.usarIA(me, t)) return;
  try {
    pedirTrabalho(t.id, String(form.get("instrucao") ?? ""), me.pessoa?.id ?? me.username, actorName(me));
  } catch { /* already running: the page shows the banner */ }
  voltarTarefa(t.id);
}

/** Radar (DS 10.29): what the person does in it, for the panel's "Radar" module. A closed list of actions; the detail
 *  is a short code or numbers, never a title or text. */
const ACOES_RADAR = ["abriu", "concluiu", "adiou", "passo", "foco", "sugestão", "pergunta", "confirmou", "cancelou", "fazer por mim", "fechou"];
export async function radarEventoAction(acao: string, detalhe = "") {
  const me = await requireUser();
  if (!ACOES_RADAR.includes(acao) || me.vendoComo) return;
  const { registrarEvento } = await import("@/lib/v2/eventos");
  registrarEvento(me.pessoa?.id ?? me.username, "radar", [acao, detalhe.replace(/[^\w ·\-]/g, "").slice(0, 60)].filter(Boolean).join(" · "), "plataforma");
}

/** Radar (DS 10.29): the state of the latest "Fazer por mim" of a task, polled by the card every 5 s. */
export async function estadoTrabalhoAction(id: string) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === id);
  if (!t || !can.usarIA(me, t)) return { estado: "nada" as const };
  const { estadoTrabalho } = await import("@/lib/v2/trabalhos");
  return estadoTrabalho(t.id);
}

/** Radar: ask the Hermes from the card (or try again) and return the new state, without leaving the Radar. */
export async function fazerPorMimRadarAction(id: string) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === id);
  if (!t || !can.usarIA(me, t)) return { estado: "nada" as const };
  const { estadoTrabalho, emAndamento: rodando, pedirTrabalho: pedir } = await import("@/lib/v2/trabalhos");
  if (!rodando(t.id).length) pedir(t.id, "", me.pessoa?.id ?? me.username, actorName(me));
  revalidatePath(`/tarefas/${t.id}`);
  return estadoTrabalho(t.id);
}

const ORIGEM_IA: Record<string, string> = { detalhar: "Explicar e detalhar", proximo: "O que fazer agora", atualizar: "Atualizar com anexos" };

export async function aplicarIAAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  if (!t || !can.usarIA(me, t)) return;
  const status = String(form.get("status") ?? "");
  const prazo = String(form.get("prazo") ?? "");
  aplicarSugestao(t.id, `${actorName(me)} (IA)`, {
    descricao: form.get("usarDescricao") ? String(form.get("descricao") ?? "").slice(0, 20000) : null,
    adicionar: form.getAll("adicionar").map(String).map((x) => x.slice(0, 300)),
    concluir: form.getAll("concluir").map(String),
    status: form.get("usarStatus") && ["todo", "doing", "done"].includes(status) ? (status as Status) : null,
    prazo: form.get("usarPrazo") && /^\d{4}-\d{2}-\d{2}$/.test(prazo) ? prazo : null,
    proximo: form.get("usarProximo") ? String(form.get("proximo") ?? "").trim() || null : null,
    origem: `${ORIGEM_IA[String(form.get("modo"))] ?? "IA"} · ${String(form.get("modelo") ?? "").slice(0, 60)}`,
  });
  voltarTarefa(t.id);
}

export async function createLancamentoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const tipo = form.get("tipo") === "entrada" ? "entrada" : "despesa";
  const valor = Math.abs(numBR(String(form.get("valor") ?? "")));
  const data = String(form.get("data") ?? "");
  if (!(valor > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return;
  createLancamento({
    tipo, valor, data,
    categoria: pick(form.get("categoria"), [...CATEGORIAS[tipo]]) || CATEGORIAS[tipo][CATEGORIAS[tipo].length - 1],
    descricao: String(form.get("descricao") ?? "").trim().slice(0, 200),
    projeto: pick(form.get("projeto"), getProjetos().map((p) => p.id)),
    equipe: pick(form.get("equipe"), getEquipes().map((e) => e.id)),
    registradoPor: me.pessoa?.id ?? me.username,
    pendente: form.get("pendente") === "1",
    evento: String(form.get("evento") ?? "").trim().replace(/\s+/g, " ").slice(0, 80),
    participante: String(form.get("participante") ?? "").trim().replace(/\s+/g, " ").slice(0, 80),
    conta: contaDe(form), reembolsar: reembolsoDe(form, tipo), unidade: unidadeForm(form), recurso: recursoForm(form),
  });
  revalidatePath("/financas");
  redirect(`/financas?m=${data.slice(0, 7)}`);
}

export async function anularLancamentoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  anularLancamento(String(form.get("id")), me.pessoa?.id ?? me.username, actorName(me));
  revalidatePath("/financas", "layout");
}

/** Ficha do lançamento (DS 10.25): only what changed is written, each change goes to "## Alterações". */
export async function editarLancamentoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const id = String(form.get("id") ?? "");
  const tipo = form.get("tipo") === "entrada" ? "entrada" : "despesa";
  const valor = Math.abs(numBR(String(form.get("valor") ?? "")));
  const data = String(form.get("data") ?? "");
  if (!(valor > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(data)) redirect(`/financas/${encodeURIComponent(id)}?erro=${encodeURIComponent("Confira a data e o valor")}`);
  let n = 0;
  await tentar(async () => {
    n = editarLancamento(id, {
      tipo, valor, data,
      categoria: pick(form.get("categoria"), [...CATEGORIAS[tipo]]) || CATEGORIAS[tipo][CATEGORIAS[tipo].length - 1],
      descricao: String(form.get("descricao") ?? "").trim().slice(0, 200),
      projeto: pick(form.get("projeto"), getProjetos().map((p) => p.id)),
      equipe: pick(form.get("equipe"), getEquipes().map((e) => e.id)),
      pendente: form.get("pendente") === "1",
      evento: String(form.get("evento") ?? "").trim().replace(/\s+/g, " ").slice(0, 80),
      participante: String(form.get("participante") ?? "").trim().replace(/\s+/g, " ").slice(0, 80),
      conta: contaDe(form), reembolsar: reembolsoDe(form, tipo, getLancamentos().find((x) => x.id === id)?.reembolsar),
      unidade: unidadeForm(form), recurso: recursoForm(form), natureza: pick(form.get("natureza"), [...NATUREZAS]),
    }, actorName(me));
  });
  revalidatePath("/financas", "layout");
  revalidatePath("/diagnosticos", "layout");
  redirect(`/financas/${encodeURIComponent(id)}?ok=${encodeURIComponent(n ? "Alterações salvas" : "Nada mudou")}`);
}

// ---- Contas (DS 10.25)
export async function salvarContaAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const { salvarConta, TIPOS_CONTA } = await import("@/lib/v2/contas");
  const nome = String(form.get("nome") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const saldo = numBR(String(form.get("saldo") ?? "0") || "0");
  const desde = String(form.get("desde") ?? "");
  const id = String(form.get("id") ?? "") || undefined;
  if (!nome || !Number.isFinite(saldo) || !/^\d{4}-\d{2}-\d{2}$/.test(desde)) redirect(`/financas/contas?${id ? `editar=${encodeURIComponent(id)}&` : ""}erro=${encodeURIComponent("Confira o nome, o saldo inicial e a data")}`);
  await tentar(async () => {
    const atualTit = id ? getContas().find((c) => c.id === id)?.titularPessoa : ""; // keep the holder even if they left the teams
    const titularPessoa = pick(form.get("titular"), [...pessoasReembolso().map((p) => p.id), ...(atualTit ? [atualTit] : [])]); // "" = the Santuário (PJ)
    salvarConta({ nome, tipo: (pick(form.get("tipo"), [...TIPOS_CONTA]) || "outro") as (typeof TIPOS_CONTA)[number], saldoInicial: saldo, desde, titular: titularPessoa ? "cpf" : "pj", titularPessoa, unidade: unidadeForm(form) }, me.pessoa?.id ?? me.username, id);
  });
  revalidatePath("/financas", "layout");
  redirect(`/financas/contas?ok=${encodeURIComponent(id ? "Conta atualizada" : "Conta criada")}`);
}

export async function contaAtivaAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const { setContaAtiva } = await import("@/lib/v2/contas");
  await tentar(async () => setContaAtiva(String(form.get("id") ?? ""), form.get("ativa") === "1"));
  revalidatePath("/financas", "layout");
}

// ---- Gastos fixos (DS 10.25)
export async function salvarFixoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const tipo = form.get("tipo") === "entrada" ? "entrada" : "despesa";
  const valor = Math.abs(numBR(String(form.get("valor") ?? "")));
  const dia = Math.trunc(Number(form.get("dia")));
  const descricao = String(form.get("descricao") ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  const inicio = String(form.get("inicio") ?? "");
  const id = String(form.get("id") ?? "") || undefined;
  const volta = `/financas/fixos${id ? `?editar=${encodeURIComponent(id)}` : ""}`;
  if (!descricao || !(valor > 0) || !(dia >= 1 && dia <= 28) || !/^\d{4}-\d{2}$/.test(inicio)) redirect(`${volta}${id ? "&" : "?"}erro=${encodeURIComponent("Confira descrição, valor, dia (1 a 28) e mês de início")}`);
  await tentar(async () => {
    const { salvarFixo, gerarFixos } = await import("@/lib/v2/fixos");
    salvarFixo({
      tipo, valor, dia, descricao, inicio,
      categoria: pick(form.get("categoria"), [...CATEGORIAS[tipo]]) || CATEGORIAS[tipo][CATEGORIAS[tipo].length - 1],
      projeto: pick(form.get("projeto"), getProjetos().map((p) => p.id)), conta: contaDe(form),
    }, me.pessoa?.id ?? me.username, id);
    gerarFixos(true); // this month's entry right away
  });
  revalidatePath("/financas", "layout");
  redirect(`/financas/fixos?ok=${encodeURIComponent(id ? "Gasto fixo atualizado" : "Gasto fixo criado; o deste mês já está em Pendentes")}`);
}

export async function fixoAtivoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const { setFixoAtivo, gerarFixos } = await import("@/lib/v2/fixos");
  const ativo = form.get("ativo") === "1";
  await tentar(async () => { setFixoAtivo(String(form.get("id") ?? ""), ativo); if (ativo) gerarFixos(true); });
  revalidatePath("/financas", "layout");
}

export async function comprovanteAction(form: FormData): Promise<{ error?: string }> {
  const me = await requireUser();
  if (!podeFinancas(me)) return { error: "Sem acesso a Finanças" };
  const f = form.get("arquivo"), id = String(form.get("id") ?? "");
  if (!(f instanceof File) || !f.size) return { error: "Escolha um arquivo" };
  try {
    await salvarComprovante(id, Buffer.from(await f.arrayBuffer()), actorName(me));
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/financas", "layout");
  return {};
}

// ---- Importar planilha (DS 10.25): upload → preview in .jobs → confirm → entries with `importacao`
export async function lerPlanilhaAction(form: FormData): Promise<{ error?: string }> {
  const me = await requireUser();
  if (!podeFinancas(me)) return { error: "Sem acesso a Finanças" };
  const f = form.get("arquivo");
  if (!(f instanceof File) || !f.size) return { error: "Escolha um arquivo" };
  if (/\.(xlsx?|ods|numbers)$/i.test(f.name)) return { error: "Salve a planilha como CSV (Sheets: Arquivo → Fazer download → CSV; Excel: Salvar como → CSV) e envie de novo." };
  if (f.size > 2 * 1024 * 1024) return { error: "Máximo 2 MB" };
  const buf = Buffer.from(await f.arrayBuffer());
  // Excel pt-BR saves CSV in Windows-1252: fall back when the bytes are not valid UTF-8
  let texto = buf.toString("utf-8");
  if (texto.includes("\uFFFD")) texto = new TextDecoder("windows-1252").decode(buf);
  const r = salvarPrevia(me.pessoa?.id ?? me.username, f.name, texto);
  if (r.erro) return { error: r.erro };
  const conta = contaDe(form); // "Conciliar" from an account: the preview opens already reconciling with it
  redirect(`/financas/importar${conta ? `?conta=${conta}` : ""}`);
}

export async function importarPlanilhaAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const quem = me.pessoa?.id ?? me.username, p = getPrevia(quem);
  if (!p) redirect("/financas/importar");
  const projeto = pick(form.get("projeto"), getProjetos().map((x) => x.id));
  const evento = String(form.get("evento") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const conta = contaDe(form);
  // conciliação: rows that match an existing entry are not imported; the entry gets the account, "conciliado" and,
  // if it was pending, is paid (the statement says the money moved)
  const { conciliar } = await import("@/lib/v2/importarFinancas");
  const { par } = conta ? conciliar(p.linhas, getLancamentos(), conta) : { par: new Map<number, string>() };
  const linhas = importaveis(p).filter((l) => !par.has(l.linha));
  // category chosen in the preview: the Tabela renders each row twice (table + phone card), so the field comes twice;
  // the edited copy is the one that differs from what was read. Only categories of the row's own type are accepted.
  const categoria = (l: (typeof linhas)[number]) => {
    const validas = CATEGORIAS[l.tipo] as readonly string[];
    return form.getAll(`cat:${l.linha}`).map(String).find((c) => c !== l.categoria && validas.includes(c)) ?? l.categoria;
  };
  for (const l of linhas) createLancamento({
    data: l.data, tipo: l.tipo, valor: l.valor, categoria: categoria(l), descricao: l.descricao, projeto, equipe: "",
    registradoPor: quem, pendente: conta ? false : l.pendente, evento: l.evento || evento, participante: l.participante, importacao: p.id, conta,
    ...(conta ? { via: "extrato" } : {}),
  });
  const todos = getLancamentos(), hoje = today();
  for (const id of par.values()) {
    const e = todos.find((x) => x.id === id);
    if (!e) continue;
    alterarLancamento(e, { conta, conciliado: hoje, ...(e.pendente ? { pendente: false, quitado_por: quem, quitado_em: hoje } : {}) }, actorName(me),
      [`Conciliado com o extrato ${p.arquivo}${e.pendente ? " (estava pendente: marcado como pago)" : ""}`]);
  }
  apagarPrevia(quem);
  revalidatePath("/financas", "layout");
  const txt = `${linhas.length} ${linhas.length === 1 ? "lançamento importado" : "lançamentos importados"}${par.size ? ` · ${par.size} conciliado${par.size === 1 ? "" : "s"}` : ""}`;
  redirect(`/financas?ok=${encodeURIComponent(txt)}`);
}

export async function cancelarImportacaoAction() {
  const me = await requireUser();
  if (podeFinancas(me)) apagarPrevia(me.pessoa?.id ?? me.username);
  redirect("/financas/importar");
}

/** Undo = void every entry of that import (entries are never deleted from the app). */
export async function desfazerImportacaoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const id = String(form.get("importacao") ?? "");
  const ls = id ? getLancamentos().filter((l) => l.importacao === id && !l.anulado) : [];
  for (const l of ls) anularLancamento(l.id, me.pessoa?.id ?? me.username, actorName(me));
  revalidatePath("/financas");
  redirect(`/financas?ok=${encodeURIComponent(`Importação desfeita: ${ls.length} lançamentos anulados`)}`);
}

/** Simulator → event budget (DS 10.25): the numbers on screen, one budget per event (saving again replaces it). */
export async function salvarOrcamentoEventoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const num = (k: string) => { const v = numBR(String(form.get(k) ?? "") || "0"); return Number.isFinite(v) ? Math.max(0, v) : 0; };
  const d = { evento: String(form.get("evento") ?? "").trim().replace(/\s+/g, " ").slice(0, 80), participantes: Math.round(num("n")), preco: num("preco"), fixo: num("fixo"), porPessoa: num("pp"), rateio: num("rateio"), margem: Math.min(90, num("margem")) / 100 };
  const { t } = await getT();
  const q = new URLSearchParams({ n: String(d.participantes), preco: String(d.preco), fixo: String(d.fixo), pp: String(d.porPessoa), rateio: String(d.rateio), margem: String(Math.round(d.margem * 100)) });
  if (!d.evento) redirect(`/financas/simulador?${q}&erro=${encodeURIComponent(t.eventoObrigatorio)}`);
  const { salvarOrcamentoEvento } = await import("@/lib/v2/orcamentoEvento");
  await tentar(async () => salvarOrcamentoEvento(d, actorName(me)));
  revalidatePath("/financas", "layout");
  redirect(`/financas/evento?e=${encodeURIComponent(d.evento)}&ok=${encodeURIComponent(t.orcamentoSalvo)}`);
}

/** Orçamento anual (plano financas fase 4): value per category + the months it falls in; one budget per year and unit. */
export async function salvarOrcamentoAnualAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const ano = String(form.get("ano") ?? "").match(/^\d{4}$/)?.[0], u = unidadeForm(form);
  if (!ano) return;
  const { salvarOrcamentoAnual, TODOS_MESES } = await import("@/lib/v2/orcamentoAnual");
  const linhas = [...CATEGORIAS.entrada, ...CATEGORIAS.despesa].map((categoria) => {
    const v = numBR(String(form.get(`v:${categoria}`) ?? "") || "0");
    const meses = form.getAll(`m:${categoria}`).map(Number).filter((m) => TODOS_MESES.includes(m));
    return { categoria, anual: Number.isFinite(v) ? Math.max(0, v) : 0, meses: meses.length ? meses : TODOS_MESES };
  });
  await tentar(async () => salvarOrcamentoAnual(ano, u, linhas, actorName(me)));
  revalidatePath("/financas", "layout");
  const { t } = await getT();
  redirect(`/financas/orcamento?a=${ano}${u ? `&u=${u}` : ""}&ok=${encodeURIComponent(t.orcamentoAnualSalvo)}`);
}

/** New year from the previous one: its budget, or what really happened, +reajuste%. Replaces the year's lines. */
export async function copiarOrcamentoAnualAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const ano = String(form.get("ano") ?? "").match(/^\d{4}$/)?.[0], u = unidadeForm(form);
  if (!ano) return;
  const reajuste = Math.max(-90, Math.min(200, numBR(String(form.get("reajuste") ?? "0") || "0") || 0));
  const { baseDoAnoAnterior, getOrcamentoAnual, salvarOrcamentoAnual } = await import("@/lib/v2/orcamentoAnual");
  const { unidadeDe } = await import("@/lib/v2/data");
  const anterior = String(Number(ano) - 1), contas = getContas();
  const lanc = getLancamentos().filter((l) => l.data.startsWith(anterior) && (!u || (unidadeDe(l, contas) || "geral") === u));
  const linhas = baseDoAnoAnterior(getOrcamentoAnual(anterior, u)?.linhas, lanc, reajuste);
  const { t } = await getT();
  if (!linhas.length) redirect(`/financas/orcamento?a=${ano}${u ? `&u=${u}` : ""}&erro=${encodeURIComponent(t.nadaParaCopiar)}`);
  await tentar(async () => salvarOrcamentoAnual(ano, u, linhas, actorName(me)));
  revalidatePath("/financas", "layout");
  redirect(`/financas/orcamento?a=${ano}${u ? `&u=${u}` : ""}&ok=${encodeURIComponent(t.orcamentoCopiado)}`);
}

/** DRE (plano financas fase 2): the natureza of each category; changing it reclassifies every month. */
export async function salvarNaturezasAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  const { NATUREZAS, getNaturezas, salvarNaturezas } = await import("@/lib/v2/dre");
  const atual = getNaturezas();
  const novo = Object.fromEntries(Object.keys(atual).map((c) => [c, pick(form.get(`nat:${c}`), [...NATUREZAS]) || atual[c]])) as typeof atual;
  await tentar(async () => salvarNaturezas(novo, actorName(me)));
  revalidatePath("/financas", "layout");
  const { t } = await getT();
  redirect(`/financas/resultado?m=${String(form.get("m") ?? "").match(/^\d{4}-\d{2}$/)?.[0] ?? ""}&ok=${encodeURIComponent(t.naturezasSalvas)}`);
}

/** Reimbursement paid back (DS 10.25); from the ficha (with the account it left from) or the /financas list. */
export async function reembolsarAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  await tentar(async () => reembolsarLancamento(String(form.get("id") ?? ""), contaDe(form), me.pessoa?.id ?? me.username, actorName(me)));
  revalidatePath("/financas", "layout");
}

export async function quitarLancamentoAction(form: FormData) {
  const me = await requireUser();
  if (!podeFinancas(me)) return;
  quitarLancamento(String(form.get("id")), me.pessoa?.id ?? me.username, actorName(me));
  revalidatePath("/financas", "layout");
  revalidatePath("/diagnosticos", "layout");
}

/** Form → validated Acervo fields; the same link twice (even with another ?usp=… suffix) is refused. */
async function dadosAcervo(form: FormData, ignorar?: string) {
  const { chaveLink } = await import("@/lib/v2/acervoLinks");
  const url = String(form.get("url") ?? "").trim();
  const titulo = String(form.get("titulo") ?? "").trim().slice(0, 150);
  if (!titulo) throw new Error("Dê um título ao item");
  if (!/^https:\/\/\S+$/.test(url)) throw new Error("O link precisa começar com https://");
  const repetido = getAcervo().find((i) => i.id !== ignorar && chaveLink(i.url) === chaveLink(url));
  if (repetido) throw new Error(`Esse link já está no acervo: "${repetido.titulo}"`);
  const ano = String(form.get("ano") ?? "");
  return {
    titulo, url,
    tipo: pick(form.get("tipo"), [...ACERVO_TIPOS]) || "outros",
    projeto: pick(form.get("projeto"), getProjetos().map((p) => p.id)),
    ano: /^\d{4}$/.test(ano) ? ano : "",
    descricao: String(form.get("descricao") ?? "").trim().slice(0, 300),
  };
}

export async function createAcervoAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao && me.coordena.length === 0) return;
  let titulo = "";
  await tentar(async () => { const d = await dadosAcervo(form); titulo = d.titulo; createAcervo(d, me.pessoa?.id ?? me.username); });
  revalidatePath("/acervo");
  redirect(`/acervo?ok=${encodeURIComponent(`Adicionado: ${titulo}`)}`);
}

export async function updateAcervoAction(form: FormData) {
  const me = await requireUser();
  const i = getAcervo().find((x) => x.id === String(form.get("id")));
  if (!i || !podeEditarAcervo(me, i)) return;
  await tentar(async () => updateAcervo(i.id, await dadosAcervo(form, i.id), me.pessoa?.id ?? me.username));
  revalidatePath("/acervo");
  redirect(`/acervo?ok=${encodeURIComponent(`Salvo: ${String(form.get("titulo") ?? "").trim()}`)}`);
}

export async function arquivarAcervoAction(form: FormData) {
  const me = await requireUser();
  const i = getAcervo().find((x) => x.id === String(form.get("id")));
  if (!i || !podeEditarAcervo(me, i)) return;
  arquivarAcervo(i.id, me.pessoa?.id ?? me.username);
  revalidatePath("/acervo");
  redirect(`/acervo?ok=${encodeURIComponent(`Removido do acervo: ${i.titulo}`)}`);
}

export async function setEquipeAvisosAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  setEquipeAvisos(String(form.get("equipe")), form.get("avisos") === "true");
  revalidatePath("/", "layout");
}

/** A person switches their own WhatsApp notices; gestão can do it for anyone. */
export async function setAvisosPessoaAction(form: FormData) {
  const me = await requireUser();
  const id = String(form.get("pessoa"));
  if (!(me.gestao || me.pessoa?.id === id)) return;
  setAvisosPessoa(id, form.get("ligado") === "true");
  revalidatePath(`/pessoas/${id}`);
}

export async function toggleLangAction() {
  const jar = await cookies();
  jar.set(LANG_COOKIE, jar.get(LANG_COOKIE)?.value === "en" ? "pt" : "en", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/", "layout");
}

export async function logoutAction() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

// ---------------------------------------------------------------- Conhecimento (K1)

const fonteFeita = (id: string) => {
  // the AI reads the source in the background (≈ 30 s); the page refreshes itself while "processando"
  void processarFonte(id);
  revalidatePath("/conhecimento", "layout");
};

export async function enviarFonteArquivoAction(form: FormData): Promise<{ error?: string }> {
  const me = await requireUser();
  const file = form.get("arquivo");
  if (!(file instanceof File) || !file.size) return { error: "Nenhum arquivo" };
  try {
    contarUso(me.pessoa?.id ?? me.username);
    fonteFeita(criarFonte({ tipo: "arquivo", titulo: file.name.replace(/\.[^.]+$/, ""), nome: file.name, bytes: Buffer.from(await file.arrayBuffer()), por: me.pessoa?.id ?? me.username }));
  } catch (e) {
    return { error: (e as Error).message };
  }
  return {};
}

export async function enviarFonteAction(form: FormData) {
  const me = await requireUser();
  const url = String(form.get("url") ?? "").trim();
  const texto = String(form.get("texto") ?? "");
  const titulo = String(form.get("titulo") ?? "").trim();
  if (!url && !texto.trim()) return;
  contarUso(me.pessoa?.id ?? me.username);
  const por = me.pessoa?.id ?? me.username;
  const id = url ? criarFonte({ tipo: "link", url, titulo, por }) : criarFonte({ tipo: "texto", texto, titulo, por });
  fonteFeita(id);
  redirect(`/conhecimento/${id}`);
}

/**
 * C7 (task): the task's description or one of its comments → a Conhecimento source, linked to the task, its team and
 * project (the facts inherit them). The text is read here from the note, never from the browser; same text = no resend.
 */
export async function tarefaConhecimentoAction(form: FormData) {
  const me = await requireUser();
  const det = getTarefaDetalhe(String(form.get("id") ?? ""));
  if (!det) return;
  const { tarefa, doc } = det;
  const parte = String(form.get("parte") ?? "");
  const comentario = parte.startsWith("c:") ? doc.atividade.map(parseAtividade).filter((p) => p?.comentario != null)[Number(parte.slice(2))] : null;
  const texto = (parte === "descricao" ? doc.descricao : comentario?.comentario ?? "").trim();
  if (!texto) return;
  const chave = chaveTrecho(parte === "descricao" ? "d" : "c", texto);
  const ja = getFontes().find((f) => f.tarefa === tarefa.id && f.chave === chave && f.status !== "erro");
  if (ja) redirect(`/conhecimento/${ja.id}`);
  const de = comentario ? `comentário de ${comentario.quem} (${comentario.quando})` : "descrição";
  let id = "";
  try {
    id = criarFonte({
      tipo: "texto", titulo: `Tarefa: ${tarefa.title} — ${de}`, texto: `${texto}\n\n(Da tarefa "${tarefa.title}", ${de}.)`,
      por: me.pessoa?.id ?? me.username, canal: "tarefa", tarefa: tarefa.id, chave, equipe: tarefa.equipe, projeto: tarefa.projeto,
    });
  } catch (e) {
    redirect(`/tarefas/${tarefa.id}?erro=${encodeURIComponent((e as Error).message)}`);
  }
  fonteFeita(id);
  voltarTarefa(tarefa.id);
}

/** A task attachment → Conhecimento (e.g. the "Fazer por mim" delivery): one source per attachment; again = open it. */
export async function tarefaAnexoConhecimentoAction(form: FormData) {
  const me = await requireUser();
  const det = getTarefaDetalhe(String(form.get("id") ?? ""));
  if (!det) return;
  const { tarefa, anexos } = det;
  const a = anexos.find((x) => x.id === String(form.get("anexo") ?? "") && x.tipo === "arquivo");
  if (!a) return;
  const chave = chaveAnexo(tarefa.id, a.id);
  const ja = getFontes().find((f) => f.tarefa === tarefa.id && f.chave === chave && f.status !== "erro");
  if (ja) redirect(`/conhecimento/${ja.id}`);
  const nome = a.path.split("/").pop() ?? "";
  const arq = arquivoDaTarefa(tarefa.id, nome);
  let id = "";
  try {
    if (!arq) throw new Error("Arquivo do anexo não encontrado");
    id = criarFonte({
      tipo: "arquivo", nome, bytes: fs.readFileSync(arq.abs), titulo: `Tarefa: ${tarefa.title} — anexo ${a.titulo}`.slice(0, 150),
      por: me.pessoa?.id ?? me.username, canal: "tarefa", tarefa: tarefa.id, chave, equipe: tarefa.equipe, projeto: tarefa.projeto,
    });
  } catch (e) {
    redirect(`/tarefas/${tarefa.id}?erro=${encodeURIComponent((e as Error).message)}`);
  }
  fonteFeita(id);
  voltarTarefa(tarefa.id);
}

/** Acervo → Conhecimento: the AI reads the linked file and proposes facts (one source per item; again = open it). */
export async function ensinarAcervoAction(form: FormData) {
  const me = await requireUser();
  const i = getAcervo().find((x) => x.id === String(form.get("id")));
  if (!i) return;
  const ja = getFontes().find((f) => f.acervo === i.id && f.status !== "erro");
  if (ja) redirect(`/conhecimento/${ja.id}`);
  let id = "";
  await tentar(async () => {
    if (/drive\.google\.com\/drive\/(u\/\d+\/)?folders\//.test(i.url)) throw new Error("É uma pasta do Drive: a IA lê arquivos, não pastas. Adicione ao acervo o arquivo que importa (ou envie-o em Conhecimento).");
    contarUso(me.pessoa?.id ?? me.username);
    id = criarFonte({ tipo: "link", url: i.url, titulo: i.titulo, por: me.pessoa?.id ?? me.username, acervo: i.id });
  });
  fonteFeita(id);
  redirect(`/conhecimento/${id}`);
}

export async function reprocessarFonteAction(form: FormData) {
  const me = await requireUser();
  const f = getFontes().find((x) => x.id === String(form.get("id")));
  if (!f || !(me.gestao || f.enviadoPor === (me.pessoa?.id ?? me.username))) return;
  contarUso(me.pessoa?.id ?? me.username);
  fonteFeita(f.id);
}

export async function revisarFatoAction(form: FormData) {
  const me = await requireUser();
  const acao = pick(form.get("acao"), ["confirmar", "descartar"]) as "confirmar" | "descartar" | "";
  const ids = form.getAll("id").map(String);
  const alertas = getAlertas().filter((a) => a.status === "aberta");
  const comAlerta = new Set(alertas.map((a) => a.fato));
  // "confirm all" leaves out facts with an open alert: those are decided in the alert
  const fatos = getFatos().filter((f) => ids.includes(f.id) && f.status === "proposto" && podeRevisar(me, f) && (ids.length === 1 || !comAlerta.has(f.id)));
  if (!acao) return;
  // one fact may come with an edited text; "confirm all" sends several ids and no text
  const texto = ids.length === 1 ? String(form.get("texto") ?? "") : undefined;
  for (const f of fatos) {
    revisarFato(f.id, acao, actorName(me), texto);
    // discarding the fact settles its alerts
    if (acao === "descartar") for (const a of alertas.filter((x) => x.fato === f.id)) resolverAlerta(a.id, "eliminar", actorName(me));
  }
  // K4: newly confirmed facts may change tasks/projects → proposals, grouped (one AI call per 10 facts / end of review / 30 min)
  if (acao === "confirmar" && fatos.length) enfileirarPropostas(fatos.map((f) => f.id));
  revalidatePath("/conhecimento", "layout");
}

/** Gestão: which team a fact belongs to (manual). Its coordination can then review it. Never touches the fact's status. */
export async function equipeFatoAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  definirEquipeFato(String(form.get("id") ?? ""), String(form.get("equipe") ?? ""), actorName(me));
  revalidatePath("/conhecimento", "layout");
}

/** C8: leave a question the base couldn't answer for the community. */
export async function criarPerguntaAction(form: FormData) {
  const me = await requireUser();
  const { criarPergunta } = await import("@/lib/v2/perguntas");
  const daEquipe = pick(form.get("equipe"), getEquipes().map((e) => e.id)); // asked from a team's Conhecimento tab (DS 10.19)
  try { criarPergunta(String(form.get("texto") ?? ""), me.pessoa?.id ?? me.username, daEquipe || (me.pessoa?.equipes[0] ?? "")); }
  catch (e) { redirect(`/conhecimento?erro=${encodeURIComponent((e as Error).message)}`); }
  revalidatePath("/", "layout");
  redirect(daEquipe ? `/equipes/${daEquipe}?aba=sabemos` : "/conhecimento#perguntas");
}

/** C8: answer an open question — the answer becomes a source and goes through review. */
export async function responderPerguntaAction(form: FormData) {
  const me = await requireUser();
  const { responderPergunta } = await import("@/lib/v2/perguntas");
  try { responderPergunta(String(form.get("id") ?? ""), String(form.get("resposta") ?? ""), { id: me.pessoa?.id ?? me.username, nome: actorName(me) }); }
  catch (e) { redirect(`/conhecimento?erro=${encodeURIComponent((e as Error).message)}#perguntas`); }
  revalidatePath("/conhecimento", "layout");
}

/** C8: the asker or gestão closes a question nobody needs anymore. */
export async function arquivarPerguntaAction(form: FormData) {
  const me = await requireUser();
  const { arquivarPergunta, getPerguntas } = await import("@/lib/v2/perguntas");
  const p = getPerguntas().find((x) => x.id === String(form.get("id") ?? ""));
  if (!p || !(me.gestao || p.por === (me.pessoa?.id ?? me.username))) return;
  arquivarPergunta(p.id, actorName(me));
  revalidatePath("/conhecimento", "layout");
}

/** "Resumir com o Pinu" on Conhecimento: the AI answers ONLY from the confirmed facts listed for this question. */
export async function resumirConhecimentoAction(pergunta: string, ids: string[]): Promise<{ texto?: string; erro?: string }> {
  await requireUser();
  const fatos = ids.slice(0, 8).map((id) => getFatos().find((f) => f.id === id && f.status === "confirmado")).filter((f) => !!f);
  if (!pergunta.trim() || !fatos.length) return { erro: "Nada para resumir." };
  try { return { texto: await responderComFatos(pergunta, fatos) }; }
  catch (e) { return { erro: (e as Error).message }; }
}

/** D10: correct a confirmed fact (whoever may review it). The old one stays as "substituido"; opens the new one. */
export async function corrigirFatoAction(form: FormData) {
  const me = await requireUser();
  const f = getFatos().find((x) => x.id === String(form.get("id") ?? "") && x.status === "confirmado");
  if (!f || !podeRevisar(me, f)) return;
  const novo = corrigirFato(f.id, String(form.get("texto") ?? ""), actorName(me));
  enfileirarPropostas([novo]); // a correction may change tasks/projects too (grouped, like any confirmation)
  revalidatePath("/conhecimento", "layout");
  redirect(`/conhecimento/fato/${novo}`);
}

export async function resolverAlertaAction(form: FormData) {
  const me = await requireUser();
  const a = getAlertas().find((x) => x.id === String(form.get("id")) && x.status === "aberta");
  const fato = a && getFatos().find((f) => f.id === a.fato);
  const acao = pick(form.get("acao"), [...ACOES]) as Acao | "";
  if (!a || !acao || !(fato ? podeRevisar(me, fato) : me.gestao)) return;
  resolverAlerta(a.id, acao, actorName(me), String(form.get("texto") ?? ""));
  if (acao === "substituir" || acao === "editar") void proporMudancas([a.fato]).catch((e) => console.warn("[propostas]", (e as Error).message));
  revalidatePath("/conhecimento", "layout");
}

export async function auditarAgoraAction() {
  const me = await requireUser();
  if (!me.gestao) return;
  void auditoriaSemanal(true);
  revalidatePath("/conhecimento", "layout");
}

export async function decidirPropostaAction(form: FormData) {
  const me = await requireUser();
  const p = getPropostas().find((x) => x.id === String(form.get("id")) && x.status === "aberta");
  if (!p || !podeDecidir(me, p)) return;
  decidirProposta(p.id, form.get("acao") === "aplicar", actorName(me), {
    prazo: String(form.get("prazo") ?? ""), titulo: String(form.get("titulo") ?? ""), texto: String(form.get("texto") ?? ""),
  });
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Diagnóstico (D1): only the person writes their own answers

export async function salvarRespostasAction(form: FormData) {
  const me = await requireUser();
  const d = getDiagnostico(String(form.get("diagnostico")));
  if (!d || !me.pessoa || !participa(d, me.pessoa)) return;
  const responder = form.get("acao") === "responder";
  const novas: Record<string, Partial<Resposta>> = {};
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("r:")) continue;
    const texto = String(v).trim();
    novas[k.slice(2)] = { texto, ...(responder && texto ? { status: "respondida" as const } : {}) };
  }
  salvarRespostas(d, me.pessoa.id, novas);
  revalidatePath("/", "layout");
}

export async function rascunhoIAAction(form: FormData) {
  const me = await requireUser();
  const d = getDiagnostico(String(form.get("diagnostico")));
  if (!d || !me.pessoa || !participa(d, me.pessoa)) return;
  await tentar(async () => { contarUso(me.pessoa!.id); await rascunhoIA(d, me.pessoa!.id, String(form.get("secao"))); });
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Diagnóstico (D2): collective part

async function secaoEditavel(form: FormData) {
  const me = await requireUser();
  const d = getDiagnostico(String(form.get("diagnostico")));
  const secao = String(form.get("secao") ?? "");
  if (!d || !podeEditarSecao(me, getColetivo(d.id), secao)) return null;
  return { me, d, secao };
}

export async function definirResponsavelAction(form: FormData) {
  const me = await requireUser();
  const d = getDiagnostico(String(form.get("diagnostico")));
  const pessoa = String(form.get("pessoa") ?? "");
  if (!d || !me.gestao || (pessoa && !participantes(d).some((p) => p.id === pessoa))) return;
  definirResponsavel(d, String(form.get("secao")), pessoa);
  revalidatePath("/diagnosticos", "layout");
}

export async function salvarColetivoAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  const responder = form.get("acao") === "responder";
  const novas: Record<string, { texto: string; falta?: string; responder?: boolean }> = {};
  for (const [k, v] of form.entries()) {
    if (k.startsWith("r:")) novas[k.slice(2)] = { ...novas[k.slice(2)], texto: String(v), responder };
    if (k.startsWith("f:")) novas[k.slice(2)] = { ...(novas[k.slice(2)] ?? { texto: "" }), falta: String(v) };
  }
  salvarColetivo(ok.d, actorName(ok.me), novas);
  revalidatePath("/diagnosticos", "layout");
}

export async function rascunhoColetivoAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  await tentar(async () => { contarUso(ok.me.pessoa?.id ?? ok.me.username); await rascunhoColetivoIA(ok.d, ok.secao, actorName(ok.me)); });
  revalidatePath("/diagnosticos", "layout");
}

export async function tarefasLacunasAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  criarTarefasLacunas(ok.d, ok.secao, actorName(ok.me));
  revalidatePath("/", "layout");
}

export async function enviarConhecimentoAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  enviarAoConhecimento(ok.d, ok.secao, ok.me.pessoa?.id ?? ok.me.username);
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Diagnóstico (D3): lists that become work

/** Rows posted as "<prefixo>:<i>:<campo>" → objects (row order kept). */
function linhas(form: FormData, prefixo: string) {
  const out: Record<string, Record<string, string>> = {};
  for (const [k, v] of form.entries()) {
    const m = k.match(new RegExp(`^${prefixo}:(\\d+):(\\w+)$`));
    if (m) (out[m[1]] ??= {})[m[2]] = String(v);
  }
  return Object.keys(out).sort((a, b) => +a - +b).map((k) => out[k]);
}

export async function salvarItensAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  const pergunta = String(form.get("pergunta"));
  const pessoas = new Set(getPessoas().map((p) => p.id));
  if (form.get("acao") === "sugerir") {
    if (!getColetivo(ok.d.id).itens[pergunta]?.length) salvarItens(ok.d, pergunta, itensSugeridos(ok.d, pergunta));
  } else {
    salvarItens(ok.d, pergunta, linhas(form, "i").map((r) => ({
      id: r.id ?? "", titulo: r.titulo ?? "", prioridade: (["alta", "media", "baixa"].includes(r.prioridade) ? r.prioridade : "media") as Item["prioridade"],
      custo: Number(r.custo) || 0, requisitos: r.requisitos ?? "", responsavel: pessoas.has(r.responsavel) ? r.responsavel : "",
    })));
    if (form.get("acao") === "tarefas") criarTarefasItens(ok.d, pergunta, actorName(ok.me));
  }
  revalidatePath("/", "layout");
}

export async function calendarioAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  const acao = String(form.get("acao"));
  if (acao === "gerar") gerarCalendario(ok.d, String(form.get("dataRetiro")));
  else {
    const pessoas = new Set(getPessoas().map((p) => p.id));
    salvarCalendario(ok.d, linhas(form, "e").map((r) => ({ id: r.id ?? "", data: r.data ?? "", acao: r.acao ?? "", responsavel: pessoas.has(r.responsavel) ? r.responsavel : "" })));
    if (acao === "tarefas") criarTarefasCalendario(ok.d, actorName(ok.me));
  }
  revalidatePath("/", "layout");
}

export async function periodoAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  salvarPeriodo(ok.d, String(form.get("de") ?? ""), String(form.get("ate") ?? ""));
  revalidatePath("/diagnosticos", "layout");
}

export async function orcamentoAction(form: FormData) {
  const ok = await secaoEditavel(form);
  if (!ok) return;
  // fields "orc:<categoria>"; empty = no budget
  const num = (v: string) => numBR(v) || 0;
  // the Tabela renders each row twice (table + phone card), so every field comes twice: the edited copy is the one
  // that differs from what is saved (only one of the two views is visible)
  const salvo = getColetivo(ok.d.id).orcamento;
  const chaves = [...new Set([...form.keys()].filter((k) => k.startsWith("orc:")))];
  salvarOrcamento(ok.d, Object.fromEntries(chaves.map((k) => {
    const cat = k.slice(4), vs = form.getAll(k).map((v) => num(String(v)));
    return [cat, vs.find((v) => v !== (salvo[cat] ?? 0)) ?? salvo[cat] ?? 0];
  })));
  revalidatePath("/diagnosticos", "layout");
}

export async function reuniaoAction(form: FormData) {
  const me = await requireUser();
  const d = getDiagnostico(String(form.get("diagnostico")));
  const n = pick(form.get("n"), ["1", "2"]) as "1" | "2" | "";
  if (!d || !me.gestao || !n) return;
  if (form.get("acao") === "pauta") await tentar(() => gerarPauta(d, n));
  else agendarReuniao(d, n, String(form.get("data")));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Diagnóstico (D4): consolidation (gestão) and acceptance (each person)

/** Runs a slow/AI step; on failure returns to the page it came from with the message in ?erro= (shown by ErroAviso). */
async function tentar(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    const { headers } = await import("next/headers");
    const ref = (await headers()).get("referer") ?? "";
    let volta = "/hoje";
    try { const u = new URL(ref); u.searchParams.set("erro", (e as Error).message.slice(0, 200)); volta = u.pathname + u.search; } catch { /* no referer */ }
    redirect(volta);
  }
}

async function diagGestao(form: FormData) {
  const me = await requireUser();
  const d = getDiagnostico(String(form.get("diagnostico")));
  return d && me.gestao ? { me, d } : null;
}

export async function consolidadoAction(form: FormData) {
  const ok = await diagGestao(form);
  const tipo = pick(form.get("tipo"), ["retiro", "matriz"]) as "retiro" | "matriz" | "";
  if (!ok || !tipo) return;
  await tentar(async () => { contarUso(ok.me.pessoa?.id ?? ok.me.username); await gerarConsolidado(ok.d, tipo); });
  revalidatePath("/diagnosticos", "layout");
}

export async function codigoAction(form: FormData) {
  const ok = await diagGestao(form);
  if (!ok) return;
  const acao = String(form.get("acao"));
  if (acao === "ia") await tentar(async () => { contarUso(ok.me.pessoa?.id ?? ok.me.username); await rascunhoCodigo(ok.d); });
  if (acao === "salvar" || acao === "publicar") salvarCodigo(ok.d, String(form.get("texto") ?? ""));
  if (acao === "publicar") publicarCodigo(ok.d);
  revalidatePath("/", "layout");
}

export async function aceitarCodigoAction(form: FormData) {
  const me = await requireUser();
  const d = getDiagnostico(String(form.get("diagnostico")));
  if (!d || !me.pessoa || !participa(d, me.pessoa)) return;
  aceitarCodigo(d, me.pessoa.id);
  revalidatePath("/", "layout");
}

export async function documentoAction(form: FormData) {
  const ok = await diagGestao(form);
  if (!ok) return;
  montarDocumento(ok.d);
  if (form.get("acao") === "traduzir") await tentar(async () => { contarUso(ok.me.pessoa?.id ?? ok.me.username); await traduzirDocumento(ok.d); });
  revalidatePath("/diagnosticos", "layout");
}

// ---------------------------------------------------------------- D5: apply a template / holistic view (gestão)

export async function criarDiagnosticoAction(form: FormData) {
  const me = await requireUser();
  if (!me.gestao) return;
  let id = "";
  await tentar(async () => {
    id = criarDiagnostico({
      modelo: String(form.get("modelo") ?? ""), projeto: String(form.get("projeto") ?? ""), titulo: String(form.get("titulo") ?? ""),
      evento: String(form.get("evento") ?? ""), equipes: form.getAll("equipes").map(String),
    });
  });
  revalidatePath("/", "layout");
  if (id) redirect(`/diagnosticos/${id}`);
}

export async function estadoDiagnosticoAction(form: FormData) {
  const ok = await diagGestao(form);
  if (!ok) return;
  encerrarDiagnostico(ok.d, form.get("aberto") === "true");
  revalidatePath("/", "layout");
}

export async function visaoAction(form: FormData) {
  const me = await requireUser();
  const projeto = pick(form.get("projeto"), getProjetos().map((p) => p.id));
  if (!me.gestao || !projeto) return;
  const { gerarSintese } = await import("@/lib/v2/visao");
  await tentar(async () => { contarUso(me.pessoa?.id ?? me.username); await gerarSintese(projeto); });
  revalidatePath(`/projetos/${projeto}/visao`);
}

/** Hoje: one-tap new due date (overdue / undated groups). */
export async function prazoRapidoAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  const prazo = String(form.get("prazo") ?? "");
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(prazo) || !can.editTarefa(me, t)) return;
  updateTarefa(t.id, { title: t.title, equipe: t.equipe, area: t.area, projeto: t.projeto, objetivo: t.objetivo, prazo, responsaveis: t.responsaveis, status: t.status, recorrencia: t.recorrencia }, actorName(me));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Hoje: foco de hoje

/** `id` toggles one task in/out of today's focus; several `ids` replace it (the "use the suggestion" button). Only my own tasks. */
export async function focoAction(form: FormData) {
  const me = await requireUser();
  if (!me.pessoa) return;
  const pessoa = me.pessoa.id, hoje = today();
  const minhas = new Set(getTarefas().filter((x) => x.responsaveis.includes(pessoa)).map((x) => x.id));
  // day close (DS 10.5.1): tomorrow's focus, stored apart so today's stays as it is
  const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  if (form.get("amanha") === amanha) {
    salvarFocoAmanha(pessoa, amanha, form.getAll("ids").map(String).filter((x) => minhas.has(x)));
    revalidatePath("/", "layout");
    return;
  }
  const id = String(form.get("id") ?? "");
  const atual = getFoco(pessoa, hoje);
  const ids = id
    ? atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]
    : form.getAll("ids").map(String);
  salvarFoco(pessoa, hoje, ids.filter((x) => minhas.has(x)).slice(0, MAX_FOCO));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Hoje: pulso

/** Pulso: give an owner-less task an owner (gestão or the task's coordinator). */
export async function atribuirAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  const pessoa = pick(form.get("pessoa"), getPessoas().map((p) => p.id));
  if (!t || !pessoa || !(me.gestao || can.editTarefa(me, t))) return;
  updateTarefa(t.id, { title: t.title, equipe: t.equipe, area: t.area, projeto: t.projeto, objetivo: t.objetivo, prazo: t.prazo, responsaveis: [...new Set([...t.responsaveis, pessoa])], status: t.status, recorrencia: t.recorrencia }, actorName(me));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- Assistant (global, Equipe 1)
// The conversation is stored per person on the server; cards are decided by index and the STORED
// proposal is executed (the browser never sends the action itself).

async function assistenteDono() {
  const me = await requireUser();
  const { funcaoLigada } = await import("@/lib/v2/funcoes");
  if (!funcaoLigada("assistente", me)) throw new Error("O assistente não está ativado para você");
  return { me, id: me.pessoa?.id ?? me.username };
}

export async function assistenteConversaAction() {
  try {
    const { id } = await assistenteDono();
    const { getConversa } = await import("@/lib/v2/assistente");
    return { msgs: getConversa(id) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function assistenteAction(texto: string, pagina: string, form?: FormData) {
  try {
    const { me, id } = await assistenteDono();
    // a photo/file attached in the panel (DS 10.11): saved in the person's slot, then shown to the model in this answer
    const arquivo = form?.get("anexo");
    const anexoPinu = await import("@/lib/v2/pinuAnexo");
    const anexo = arquivo instanceof File && arquivo.size ? anexoPinu.salvarAnexo(id, arquivo.name, Buffer.from(await arquivo.arrayBuffer())) : null;
    const q = (String(texto ?? "").trim() || (anexo ? (await getT()).t.pinuVejaAnexo : "")).slice(0, 2000);
    if (!q) return { error: "Mensagem vazia" };
    const { conversar, getConversa, paraModelo, salvarConversa } = await import("@/lib/v2/assistente");
    const { getLang } = await import("@/lib/v2/i18n");
    contarUso(id);
    // a shortcut (skill) picked in the panel: only the ones this person may use (Finanças = gestão)
    const { SKILLS_IA } = await import("@/lib/v2/skillsIA");
    const skill = SKILLS_IA.find((x) => x.id === String(form?.get("atalho") ?? "") && (me.gestao || !x.soGestao));
    const msgs = [...getConversa(id), { role: "user" as const, content: q, em: new Date().toISOString(), ...(anexo ? { anexo: { nome: anexo.nome, mime: anexo.mime } } : {}), ...(skill ? { atalho: skill.curto } : {}) }];
    const passos = await import("@/lib/v2/pinuPassos");
    passos.iniciarPassos(id);
    const ax = anexo ? anexoPinu.getAnexo(id) : null;
    const r = await conversar(me, paraModelo(msgs), await getLang(), String(pagina || "/hoje").slice(0, 300), (f) => passos.anotarPasso(id, f), ax ? anexoPinu.parteDoAnexo(ax) : undefined, skill ? { nome: skill.curto, passos: skill.passos } : undefined)
      .finally(() => passos.encerrarPassos(id));
    // a receipt: the photo/PDF waits for the entry the person confirms (same path as WhatsApp, comprovantes.ts)
    if (ax && me.pessoa && (ax.mime === "application/pdf" || ax.mime.startsWith("image/")) && r.acoes.some((a) => a.tipo === "registrar_lancamento"))
      (await import("@/lib/v2/comprovantes")).guardarReciboPendente(me.pessoa.id, ax.bytes.toString("base64"), ax.mime);
    if (skill) (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa?.id, "usou atalho do Pinu", skill.curto, "assistente");
    if (anexo) (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa?.id, "anexou no Pinu", anexo.mime.startsWith("image/") ? "foto" : anexo.mime === "application/pdf" ? "PDF" : "texto", "assistente");
    msgs.push({ role: "assistant", content: r.resposta, em: new Date().toISOString(), ...(r.consultas.length ? { consultas: r.consultas } : {}), cartoes: r.acoes.map((a) => ({ ...a, estado: "pendente" as const })) });
    (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa?.id, "usou o assistente", r.acoes.length ? `${r.acoes.length} proposta(s)` : "consulta", "assistente");
    salvarConversa(id, msgs);
    return { msgs };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** "Resumo do dia" in Hoje (DS 10.5.1, phase 3): the Pinu writes the day's summary (skill Meu dia) and it is kept for today. */
export async function resumoDiaAction() {
  try {
    const { me, id } = await assistenteDono();
    contarUso(id);
    const { conversar } = await import("@/lib/v2/assistente");
    const { SKILLS_IA } = await import("@/lib/v2/skillsIA");
    const { getLang } = await import("@/lib/v2/i18n");
    const sk = SKILLS_IA.find((x) => x.id === "dia")!;
    const r = await conversar(me, [{ role: "user", content: "Faça o resumo do meu dia de hoje e dos próximos dias. Não proponha mudanças." }], await getLang(), "/hoje", undefined, undefined, { nome: sk.curto, passos: sk.passos });
    if (!r.resposta) return { error: "O Pinu não conseguiu resumir agora; tente de novo." };
    (await import("@/lib/v2/resumoDia")).salvarResumoDia(id, today(), r.resposta);
    (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa?.id, "resumo do dia", r.consultas.join(", ") || "sem consulta", "assistente");
    revalidatePath("/hoje");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** 👍/👎 on one Pinu answer (DS 10.11): saved on the message (tap again = undo) and counted as an event with the tools it read, never the text. */
export async function avaliarRespostaAction(msg: number, nota: "boa" | "ruim") {
  try {
    const { me, id } = await assistenteDono();
    const { getConversa, salvarConversa } = await import("@/lib/v2/assistente");
    const msgs = getConversa(id);
    const m = msgs[msg];
    if (!m || m.role !== "assistant" || (nota !== "boa" && nota !== "ruim")) return { msgs };
    const desfazer = m.nota === nota;
    m.nota = desfazer ? undefined : nota;
    salvarConversa(id, msgs);
    if (!desfazer) (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa?.id, "avaliou o Pinu", `${nota === "boa" ? "útil" : "não ajudou"} · ${m.consultas?.join(", ") || "sem consulta"}${m.cartoes?.length ? ` · ${m.cartoes.length} proposta(s)` : ""}`, "assistente");
    return { msgs };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Confirm (or cancel) every pending card of one answer in one call (DS 10.11, quick capture): one save and one refresh. */
export async function decidirTodasAction(msg: number, confirmar: boolean) {
  try {
    const { me, id } = await assistenteDono();
    const { executarAcao, getConversa, salvarConversa } = await import("@/lib/v2/assistente");
    const { registrarEvento } = await import("@/lib/v2/eventos");
    const msgs = getConversa(id);
    let feito = false;
    for (const c of msgs[msg]?.cartoes ?? []) {
      if (c.estado !== "pendente") continue;
      if (!confirmar) c.estado = "cancelado";
      else {
        try { c.link = await executarAcao(me, c, `${actorName(me)} (via assistente)`); c.estado = "feito"; feito = true; } catch (e) { c.estado = "erro"; c.erro = (e as Error).message; }
      }
      registrarEvento(me.pessoa?.id, confirmar ? (c.estado === "erro" ? "proposta falhou" : "confirmou proposta") : "cancelou proposta", c.resumo, "assistente");
    }
    salvarConversa(id, msgs);
    if (feito) revalidatePath("/", "layout");
    return { msgs };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function decidirCartaoAction(msg: number, cartao: number, confirmar: boolean) {
  try {
    const { me, id } = await assistenteDono();
    const { executarAcao, getConversa, salvarConversa } = await import("@/lib/v2/assistente");
    const msgs = getConversa(id);
    const c = msgs[msg]?.cartoes?.[cartao];
    if (!c || c.estado !== "pendente") return { msgs };
    if (!confirmar) c.estado = "cancelado";
    else {
      try { c.link = await executarAcao(me, c, `${actorName(me)} (via assistente)`); c.estado = "feito"; } catch (e) { c.estado = "erro"; c.erro = (e as Error).message; }
    }
    salvarConversa(id, msgs);
    (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa?.id, confirmar ? (c.estado === "erro" ? "proposta falhou" : "confirmou proposta") : "cancelou proposta", c.resumo, "assistente");
    if (c.estado === "feito") revalidatePath("/", "layout");
    return { msgs };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function memoriaAction() {
  try {
    const { id } = await assistenteDono();
    const { getMemoria } = await import("@/lib/v2/assistente");
    return { itens: getMemoria(id) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function esquecerMemoriaAction(item: string) {
  try {
    const { id } = await assistenteDono();
    const { esquecer, getMemoria } = await import("@/lib/v2/assistente");
    esquecer(id, String(item));
    return { itens: getMemoria(id) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function novaConversaAction() {
  try {
    const { id } = await assistenteDono();
    const { salvarConversa } = await import("@/lib/v2/assistente");
    salvarConversa(id, []);
    return { msgs: [] };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------------------------------------------------------------- Pessoas: AI study (gestão)

export async function estudoAction(form: FormData) {
  const me = await requireUser();
  const pessoa = pick(form.get("pessoa"), getPessoas().map((p) => p.id));
  if (!me.gestao || !pessoa) return;
  const { gerarEstudo } = await import("@/lib/v2/pessoasInfo");
  await tentar(async () => { contarUso(me.pessoa?.id ?? me.username); await gerarEstudo(pessoa); });
  revalidatePath(`/pessoas/${pessoa}`);
}

// ---------------------------------------------------------------- Pessoas: Notificar (WhatsApp from the Nipëi number)

async function podeNotificar(pessoaId: string) {
  const me = await requireUser();
  const p = getPessoas().find((x) => x.id === pessoaId);
  if (!p || !(me.gestao || can.gerirPessoa(me, p))) throw new Error("Sem permissão");
  const { headers } = await import("next/headers");
  const h = await headers();
  return { me, p, origin: process.env.NEXT_PUBLIC_APP_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}` };
}

/** Draft for the panel: ready-made for resumo/links, AI for livre/alerta (always edited before sending). */
export async function notificarRascunhoAction(pessoaId: string, tipo: string, pedido: string): Promise<{ texto?: string; error?: string }> {
  try {
    const { me, p, origin } = await podeNotificar(pessoaId);
    const n = await import("@/lib/v2/notificar");
    if (tipo === "resumo") return { texto: n.resumoTarefas(p, origin) };
    if (tipo === "cadastro" || tipo === "acesso") return { texto: n.textoLink(p, tipo, origin) };
    if (!pedido.trim()) return { error: "Escreva o que a IA deve dizer" };
    contarUso(me.pessoa?.id ?? me.username);
    return { texto: await n.rascunhoIA(p, pedido.slice(0, 600), (n.TIPOS as readonly string[]).includes(tipo) ? tipo as never : "livre", actorName(me)) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function notificarEnviarAction(pessoaId: string, tipo: string, texto: string): Promise<{ ok?: boolean; error?: string }> {
  try {
    const { me, p } = await podeNotificar(pessoaId);
    const n = await import("@/lib/v2/notificar");
    await n.enviar(p, texto, (n.TIPOS as readonly string[]).includes(tipo) ? tipo as never : "livre", actorName(me));
    revalidatePath(`/pessoas/${p.id}`);
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Gestão tab: send the cadastro / login link from the Nipëi number in one tap. */
export async function enviarLinkAction(form: FormData) {
  const tipo = form.get("tipo") === "acesso" ? "acesso" : "cadastro";
  await tentar(async () => {
    const { me, p, origin } = await podeNotificar(String(form.get("pessoa")));
    const n = await import("@/lib/v2/notificar");
    await n.enviar(p, n.textoLink(p, tipo, origin), tipo, actorName(me));
  });
  revalidatePath("/pessoas", "layout");
}

// ---------------------------------------------------------------- Equipes: bulk actions, load balancing, team meeting

const PRIORIDADES = ["baixa", "média", "alta", "urgente"];

/** One action on many tasks (checkboxes on the team page). Each task is checked on its own. */
export async function loteAction(form: FormData) {
  const me = await requireUser();
  const ids = new Set(form.getAll("ids").map(String));
  const acao = String(form.get("acao") ?? "");
  const ts = getTarefas().filter((t) => ids.has(t.id) && (me.gestao || can.editTarefa(me, t))).slice(0, 100);
  const pessoa = pick(form.get("pessoa"), getPessoas().map((p) => p.id));
  const prazo = /^\d{4}-\d{2}-\d{2}$/.test(String(form.get("prazo"))) ? String(form.get("prazo")) : "";
  const prioridade = pick(form.get("prioridade"), PRIORIDADES);
  const equipe = pick(form.get("equipe"), getEquipes().map((e) => e.id));
  await tentar(async () => {
    if (!ts.length) throw new Error("Selecione ao menos uma tarefa");
    if (acao === "atribuir" && !pessoa) throw new Error("Escolha a pessoa");
    if (acao === "prazo" && !prazo) throw new Error("Escolha a data");
    if (acao === "prioridade" && !prioridade) throw new Error("Escolha a prioridade");
    if (acao === "equipe" && !(equipe && can.gerirEquipe(me, equipe))) throw new Error("Escolha uma equipe que você coordena");
    for (const t of ts) {
      if (acao === "atribuir") mudarTarefa(t.id, { responsaveis: [...new Set([...t.responsaveis, pessoa])] }, actorName(me));
      else if (acao === "prazo") mudarTarefa(t.id, { prazo }, actorName(me));
      else if (acao === "concluir") mudarTarefa(t.id, { status: "done" }, actorName(me));
      else if (acao === "prioridade") mudarTarefa(t.id, { priority: prioridade }, actorName(me));
      else if (acao === "equipe") mudarTarefa(t.id, { equipe }, actorName(me));
    }
  });
  revalidatePath("/", "layout");
}

/** Load balancing: move one task from `de` (empty = owner-less) to `para`. */
export async function reatribuirAction(form: FormData) {
  const me = await requireUser();
  const t = getTarefas().find((x) => x.id === String(form.get("id")));
  const para = pick(form.get("para"), getPessoas().map((p) => p.id));
  const de = String(form.get("de") ?? "");
  if (!t || !para || !t.equipe || !can.gerirEquipe(me, t.equipe)) return;
  mudarTarefa(t.id, { responsaveis: [...new Set([...t.responsaveis.filter((r) => r !== de), para])] }, actorName(me));
  revalidatePath("/", "layout");
}

export async function agendarReuniaoEquipeAction(form: FormData) {
  const me = await requireUser();
  const e = getEquipes().find((x) => x.id === String(form.get("equipe")));
  const data = String(form.get("data") ?? "");
  const hora = /^\d{2}:\d{2}$/.test(String(form.get("hora"))) ? String(form.get("hora")) : "";
  if (!e || !can.gerirEquipe(me, e.id) || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return;
  await tentar(async () => createEvento({ titulo: `Reunião ${e.nome}`, inicio: data, fim: "", status: "confirmado", equipe: e.id, hora }));
  revalidatePath("/", "layout");
}

export async function salvarAtaAction(form: FormData) {
  const me = await requireUser();
  const e = getEquipes().find((x) => x.id === String(form.get("equipe")));
  if (!e || !can.gerirEquipe(me, e.id)) return;
  const data = /^\d{4}-\d{2}-\d{2}$/.test(String(form.get("data"))) ? String(form.get("data")) : today();
  const { salvarAta } = await import("@/lib/v2/reuniaoEquipe");
  await tentar(async () => salvarAta(e, {
    data, presentes: form.getAll("presentes").map(String).slice(0, 60),
    decisoes: String(form.get("decisoes") ?? "").slice(0, 5000), encaminhamentos: String(form.get("encaminhamentos") ?? "").slice(0, 5000),
  }, actorName(me)));
  revalidatePath("/", "layout");
  redirect(`/equipes/${e.id}/reuniao?salva=1`);
}

// ---------------------------------------------------------------- Projetos: updates

/** Short progress note on a project ("## Atualizações"): gestão or a coordinator of one of its teams. */
export async function anotarProjetoAction(form: FormData) {
  const me = await requireUser();
  const p = getProjetos().find((x) => x.id === String(form.get("projeto")));
  const { anotarProjeto, LIMITE_ATUALIZACAO } = await import("@/lib/v2/data");
  const texto = String(form.get("texto") ?? "").trim().slice(0, LIMITE_ATUALIZACAO);
  if (!p || !texto || !(me.gestao || p.equipes.some((e) => me.coordena.includes(e)))) return;
  anotarProjeto(p.id, texto, actorName(me));
  revalidatePath(`/projetos/${p.id}`);
}

/** Edit or delete a project update: its author (also when written "via" the Pinu or an AI app) or gestão. */
export async function mudarAtualizacaoAction(form: FormData) {
  const me = await requireUser();
  const p = getProjetos().find((x) => x.id === String(form.get("projeto")));
  const indice = Number(form.get("indice")), original = String(form.get("original") ?? "");
  if (!p || !Number.isInteger(indice) || indice < 0 || p.atualizacoes[indice] !== original) return;
  const autor = original.match(/^\d{4}-\d{2}-\d{2}\s*·\s*([^·]+?)\s*·/)?.[1] ?? "";
  if (!(me.gestao || (autor && autor.replace(/\s*\(.*\)$/, "") === actorName(me)))) return;
  const { mudarAtualizacaoProjeto, LIMITE_ATUALIZACAO } = await import("@/lib/v2/data");
  const excluir = form.get("excluir") === "1";
  const texto = String(form.get("texto") ?? "").trim().slice(0, LIMITE_ATUALIZACAO);
  if (!excluir && !texto) return;
  mudarAtualizacaoProjeto(p.id, indice, original, excluir ? null : texto);
  revalidatePath(`/projetos/${p.id}`);
}

// ---------------------------------------------------------------- each person's own Google account

async function minhaConexao() {
  const me = await requireUser();
  if (!me.pessoa) throw new Error("Só quem tem ficha conecta uma conta Google");
  return { me, pessoaId: me.pessoa.id };
}

export async function desconectarGoogleAction() {
  await tentar(async () => {
    const { pessoaId } = await minhaConexao();
    const { desconectarGoogle } = await import("@/lib/v2/google");
    await desconectarGoogle(pessoaId);
    (await import("@/lib/v2/eventos")).registrarEvento(pessoaId, "conexão", "desconectou o Google", "plataforma");
  });
  revalidatePath("/", "layout");
}

export async function backupAgoraAction() {
  await tentar(async () => {
    const { pessoaId } = await minhaConexao();
    const { backupPessoa } = await import("@/lib/v2/backup");
    await backupPessoa(pessoaId);
  });
  revalidatePath("/", "layout");
}

/** Exports a page to the person's Google Drive (Doc, Sheet or Slides) and opens it. */
export async function exportarGoogleAction(form: FormData) {
  let link = "";
  await tentar(async () => {
    const { me, pessoaId } = await minhaConexao();
    const g = await import("@/lib/v2/google");
    const tipo = String(form.get("tipo")), id = String(form.get("id") ?? "");
    if (tipo === "visao") {
      const { coletarVisao, getSintese } = await import("@/lib/v2/visao");
      const v = coletarVisao(id), s = getSintese(id);
      if (!v) throw new Error("Projeto não encontrado");
      if (!s?.texto) throw new Error("Gere a síntese da visão antes de exportar");
      const numeros = `Tarefas: ${v.tarefas.abertas} abertas, ${v.tarefas.atrasadas} atrasadas, ${v.tarefas.semDono} sem responsável, ${v.tarefas.concluidas} concluídas · ${v.membros} pessoas · ${v.fatos.length} fatos confirmados`;
      if (form.get("formato") === "slides") {
        const secoes = s.texto.split(/^## /m).filter((x) => x.trim()).map((b) => { const [t, ...r] = b.split("\n"); return { titulo: t.trim(), texto: r.join("\n").replace(/^[-*]\s+/gm, "").replace(/\*\*/g, "").trim() }; });
        link = await g.criarApresentacao(pessoaId, `Visão · ${v.projeto.nome}`, [{ titulo: "Números", texto: numeros.replace(/ · /g, "\n") }, ...secoes]);
      } else {
        link = (await g.salvarArquivo(pessoaId, { nome: `Visão · ${v.projeto.nome} · ${today()}`, conteudo: `# Visão holística · ${v.projeto.nome}\n\n${numeros}\n\n${s.texto}\n`, tipo: "text/markdown", converter: true })).link;
      }
    } else if (tipo === "ata") {
      const { atas } = await import("@/lib/v2/reuniaoEquipe");
      const e = getEquipes().find((x) => x.id === String(form.get("equipe")));
      const a = e && atas(e.id).find((x) => x.file === id);
      if (!e || !a) throw new Error("Ata não encontrada");
      const nome = (pid: string) => getPessoas().find((p) => p.id === pid)?.name ?? pid;
      const md = `# Reunião · ${e.nome} · ${a.data}\n\nAta por ${a.por}. Presentes: ${a.presentes.map(nome).join(", ") || "-"}\n\n## Decisões\n\n${a.decisoes || "-"}\n\n## Encaminhamentos\n\n${a.encaminhamentos.map((x) => `- ${x.texto}`).join("\n") || "-"}\n`;
      link = (await g.salvarArquivo(pessoaId, { nome: `Reunião ${e.nome} · ${a.data}`, conteudo: md, tipo: "text/markdown", converter: true })).link;
    } else if (tipo === "relatorio") {
      if (!podeFinancas(me)) throw new Error("Sem acesso a Finanças");
      if (!/^\d{4}-\d{2}$/.test(id)) throw new Error("Mês inválido");
      const { relatorioMensal, nomeMes } = await import("@/lib/v2/relatorioFinancas");
      link = (await g.salvarArquivo(pessoaId, { nome: `Relatório financeiro · ${nomeMes(id)}`, conteudo: relatorioMensal(id), tipo: "text/markdown", converter: true })).link;
    } else if (tipo === "financas") {
      if (!podeFinancas(me)) throw new Error("Sem acesso a Finanças");
      const { getLancamentos } = await import("@/lib/v2/data");
      const cel = (x: unknown) => `"${String(x ?? "").replace(/"/g, '""')}"`;
      const linhas = getLancamentos().filter((l) => !l.anulado).sort((a, b) => a.data.localeCompare(b.data))
        .map((l) => [l.data, l.tipo, l.valor, l.categoria, l.descricao, getProjetos().find((p) => p.id === l.projeto)?.nome ?? l.projeto, getEquipes().find((e) => e.id === l.equipe)?.nome ?? l.equipe, l.registradoPor].map(cel).join(","));
      link = (await g.salvarArquivo(pessoaId, { nome: `Finanças Nipëi · ${today()}`, conteudo: ["Data,Tipo,Valor,Categoria,Descrição,Projeto,Equipe,Registrado por", ...linhas].join("\n"), tipo: "text/csv", converter: true })).link;
    } else throw new Error("Exportação desconhecida");
  });
  if (link) {
    const me = await requireUser();
    (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa?.id, "exportou", `${String(form.get("tipo"))} → ${String(form.get("formato") || "doc")}`, "plataforma");
    redirect(link);
  }
}

/** Cuts an AI app's (MCP) access to the person's Nipëi at once. */
export async function revogarAppAction(form: FormData) {
  await tentar(async () => {
    const { pessoaId } = await minhaConexao();
    const { revogar } = await import("@/lib/v2/oauthMcp");
    revogar(pessoaId, String(form.get("id")));
    (await import("@/lib/v2/eventos")).registrarEvento(pessoaId, "conexão", "desconectou um app de IA (MCP)", "plataforma");
  });
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- the person's own AI key (assistant runs on it)

export async function salvarChaveIAAction(form: FormData) {
  await tentar(async () => {
    const { me, pessoaId } = await minhaConexao();
    if (!me.gestao) throw new Error("O assistente está disponível só para a Equipe 1 por enquanto");
    const { PROVEDORES, testarChave } = await import("@/lib/v2/motorIA");
    const provedor = pick(form.get("provedor"), Object.keys(PROVEDORES)) as keyof typeof PROVEDORES;
    const key = String(form.get("key") ?? "").trim(), modelo = String(form.get("modelo") ?? "").trim().slice(0, 80);
    if (!provedor || key.length < 10) throw new Error("Escolha o provedor e cole a chave");
    const erro = await testarChave(provedor, key, modelo);
    if (erro) throw new Error(`A chave não funcionou: ${erro}`);
    const { getConexoes, salvarConexoes } = await import("@/lib/v2/conexoes");
    const c = getConexoes(pessoaId);
    c.ia = { provedor, key, modelo: modelo || PROVEDORES[provedor].modelo, salvaEm: new Date().toISOString() };
    (await import("@/lib/v2/eventos")).registrarEvento(pessoaId, "conexão", `salvou chave de IA (${PROVEDORES[provedor].nome})`, "plataforma");
    salvarConexoes(pessoaId, c);
  });
  revalidatePath("/", "layout");
}

/** pausar = back to the platform's key without deleting yours; remover = delete it. */
export async function chaveIAAction(form: FormData) {
  await tentar(async () => {
    const { pessoaId } = await minhaConexao();
    const { getConexoes, salvarConexoes } = await import("@/lib/v2/conexoes");
    const c = getConexoes(pessoaId);
    if (!c.ia) return;
    const o = String(form.get("o"));
    if (o === "remover") delete c.ia;
    else c.ia = { ...c.ia, pausada: o === "pausar", erro: undefined };
    salvarConexoes(pessoaId, c);
  });
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- login security (own profile, Segurança tab)

/** Keeps THIS device logged in after cutting every other session (fresh token, issued after the cut). */
async function renovarMinhaSessao(me: { username: string }) {
  const { SESSION_TTL_SECONDS, cookieSessao, signToken, verifyToken } = await import("@/lib/auth");
  const jar = await cookies();
  const full = !!verifyToken(jar.get(SESSION_COOKIE)?.value, "session");
  jar.set(SESSION_COOKIE, signToken(full ? "session" : "member", me.username, SESSION_TTL_SECONDS), cookieSessao(SESSION_TTL_SECONDS));
}

export async function alterarSenhaAction(form: FormData) {
  const me = await requireUser();
  await tentar(async () => {
    if (!me.pessoa) throw new Error("Só quem tem ficha pode ter senha própria");
    const { conferirSenhaAtual, definirSenha, temSenha } = await import("@/lib/v2/seguranca");
    const nova = String(form.get("nova") ?? ""), confirmar = String(form.get("confirmar") ?? "");
    if (temSenha(me.pessoa) && !conferirSenhaAtual(me.pessoa, String(form.get("atual") ?? ""))) throw new Error("A senha atual não confere");
    if (nova !== confirmar) throw new Error("A confirmação não é igual à nova senha");
    definirSenha(me.pessoa.id, nova);
    (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa.id, "segurança", "trocou a senha", "plataforma");
  });
  await renovarMinhaSessao(me);
  redirect(`/pessoas/${me.pessoa!.id}?aba=seguranca&ok=senha`);
}

export async function sairTodosAction() {
  const me = await requireUser();
  if (!me.pessoa) return;
  const { cortarSessoes } = await import("@/lib/v2/seguranca");
  cortarSessoes(me.pessoa.id);
  (await import("@/lib/v2/eventos")).registrarEvento(me.pessoa.id, "segurança", "saiu de todos os outros aparelhos", "plataforma");
  await renovarMinhaSessao(me);
  redirect(`/pessoas/${me.pessoa.id}?aba=seguranca&ok=sair`);
}
