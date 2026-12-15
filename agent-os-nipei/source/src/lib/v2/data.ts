import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { cookies } from "next/headers";
import { defaultVault } from "@/lib/config";
import { SESSION_COOKIE, lerToken, verifyToken } from "@/lib/auth";
import { corteSessao } from "./seguranca";
import { normalizeDueDate } from "@/lib/kanbanGrounding";
import { agora, createTarefaNote, parseTarefa, requestSync, writeTarefa, type ChecklistItem, type TarefaDoc } from "@/lib/tarefaNote";

// v2 data layer: everything is read straight from the vault notes on each request.
// Source of truth per concept: Equipes/, Projetos/, Objetivos/, Eventos/, Miembros/, Productivity/Tarefas/.

export type Status = "todo" | "doing" | "done";

export type Equipe = {
  id: string; nome: string; cor: string; areas: string[]; coordenadores: string[]; membros: string[];
  temas: string[]; // what this team knows about (Conhecimento: the AI files facts by these; `temas:` in the team note)
  acesso: boolean; // members of this team can log in
  gestao: boolean; // members of this team manage everything (full session, v1 included)
  avisos: boolean; // members get WhatsApp notices (scripts/avisos on the VPS)
  contatos: boolean; // Pontes: outside contacts (suppliers, possible allies). Never log in, never own tasks.
  reuniao: { dia: number; hora: string }; // DS 10.16: fixed weekly meeting (dia 1 = Monday … 7 = Sunday, 0 = none)
  sobre: SobreEquipe; // "Sobre a equipe": sections of the team note body (DS 10.13); the assistant routes questions with it
};
export const SOBRE_SECOES = [["proposito", "Propósito"], ["decide", "O que decide"], ["naoFaz", "O que não faz"], ["comoPedir", "Como pedir"]] as const;
export type SobreEquipe = Record<(typeof SOBRE_SECOES)[number][0], string>;
const secaoNota = (body: string, titulo: string) => (body.match(new RegExp(`(?:^|\\n)## ${titulo}\\r?\\n([\\s\\S]*?)(?=\\r?\\n## |$)`))?.[1] ?? "").trim();
export const PROJETO_ESTADOS = ["ativo", "ideia", "pausado", "concluido"] as const;
export const PROJETO_SOBRE = [["objetivo", "Objetivo"], ["paraQuem", "Para quem"], ["comoMedimos", "Como medimos"]] as const;
export type Projeto = {
  id: string; nome: string; equipes: string[]; descricao: string; atualizacoes: string[];
  // DS 10.21: portfolio fields (the old notes only have "status: ativo")
  file: string; status: (typeof PROJETO_ESTADOS)[number]; lider: string; inicio: string; fim: string;
  privado: boolean; // only the project's teams, gestão and the lead see it (e.g. "Casa (obra)")
  sobre: Record<(typeof PROJETO_SOBRE)[number][0], string>;
};
export type Objetivo = {
  id: string; file: string; titulo: string; ano: number; equipe: string; apoio: string[]; projeto: string; descricao: string; donoConfirmado: boolean;
  // DS 10.22: a result with a deadline. Old notes (status em_andamento/planejado, no target) read as "ativo" with no target.
  status: "ativo" | "concluido" | "fechado"; responsavel: string; inicio: string; prazo: string;
  meta: { inicial: number; alvo: number; atual: number; unidade: string } | null;
  marcos: { texto: string; feito: boolean }[]; // "## Marcos" checklist in the body
  checkins: { data: string; quem: string; texto: string }[]; // "## Check-ins", newest first
  motivoFechado: string;
};
export type Evento = { id: string; file: string; titulo: string; inicio: string; fim: string; status: string; equipe: string; hora: string; href?: string };
/** Where an event opens: its page, or (fixed team meeting) the live agenda. */
export const linkEvento = (e: Evento) => e.href ?? `/eventos/${encodeURIComponent(e.id)}`;
export type Pessoa = {
  id: string; nipeiId: string; name: string; nativeName: string; equipes: string[]; coordena: string[]; usuario: string;
  whatsapp: string; email: string; area: string; funcao: string; disponibilidade: string; incompleta: boolean; cadastroEm: string;
  avisosWhatsapp: boolean; // false = the person switched WhatsApp notices off
  // "Meu perfil" (lib/v2/perfil.ts): private fields are shown only to the person and gestão.
  apelido: string; dataNascimento: string; nacionalidade: string; cidade: string; pais: string; idioma: string;
  emergenciaNome: string; emergenciaWhatsapp: string; foto: string; fotoEm: string;
  suspenso: boolean; // acesso_suspenso: stays in its teams (can be assigned) but can't log in nor get notices
  externo: boolean;  // tipo_contato: externo — a group or outside contact, not a team member
  contato: boolean;  // only in "contatos" teams (Pontes): out of assignee lists, Participação and organising
  ponte: Ponte;      // contact card (Pontes); empty for everyone else
  referenteDe: string[]; // DS 10.23: topics this person is the go-to for (the assistant routes questions with it)
  boasVindas: { equipe: string; desde: string }[]; // DS 10.20: teams joined recently whose welcome card wasn't dismissed
  whatsappVerificado: boolean; whatsappVerificadoEm: string; dadosConfirmadosEm: string;
};
export const PONTE_TIPOS = ["fornecedor", "aliado", "colaborador"] as const;
export type Ponte = {
  tipo: string; oferece: string[]; empresa: string; comoConhecemos: string; vinculo: string; proximoPasso: string;
  reconectarDias: number; desde: string;
  conversas: { data: string; quem: string; texto: string }[]; // "## Conversas", newest first
};
export type Tarefa = {
  id: string; file: string; title: string; status: Status; statusRaw: string; prazo: string; priority: string;
  equipe: string; area: string; projeto: string; objetivo: string; responsaveis: string[]; responsible: string;
  checklist: { feitos: number; total: number }; anexos: number; recorrencia: string;
  atualizadoEm: string; // last write to the note (smart order: stale vs fresh)
  concluidoEm: string; // when it was marked done (only since 2026-10-20; older tasks don't have it)
  pedidoPor: string; pedidoRecusado: string; criadoEm: string; // DS 10.14: requests to a team ("" = not a request)
  /** where it came from (app, pinu, whatsapp, mcp, hermes, gmail, reuniao, procedimento, diagnostico, conhecimento, repeticao); "" = before 2026-11-24 */
  canal: string;
  /** Gmail message the task came from (canal "gmail"; the Pinu answers in that thread) */
  emailId: string;
};

export const vault = () => {
  const v = defaultVault();
  if (!v) throw new Error("Vault não configurado (VAULT_PATH)");
  return v;
};

export type Note = { file: string; fm: Record<string, unknown>; body: string };

// Parsed notes, kept per file and reused while the file's mtime and size don't change: reading and parsing every note
// on every call cost ~100 ms per getTarefas/getFatos (several calls per page). Each call still lists the folder and
// stats each file, so a note written by anyone (app, sync, Obsidian) is re-read on the next call. Callers get a copy.
// ponytail: one process (the VPS container); the cache lives in memory and grows with the vault (a few MB).
const notas = new Map<string, { mtime: number; size: number; nota: Note | null }>();

export function readDir(dir: string): Note[] {
  const full = path.join(vault(), dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter((f) => f.endsWith(".md")).flatMap((file) => {
    const abs = path.join(full, file);
    let st: fs.Stats;
    try { st = fs.statSync(abs); } catch { return []; } // deleted between listing and reading
    const c = notas.get(abs);
    if (c && c.mtime === st.mtimeMs && c.size === st.size) return c.nota ? [{ file: c.nota.file, fm: structuredClone(c.nota.fm), body: c.nota.body }] : [];
    const text = fs.readFileSync(abs, "utf-8");
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    let nota: Note | null = null;
    try {
      const fm = (m && yaml.load(m[1])) || {};
      if (typeof fm === "object") nota = { file: path.join(dir, file), fm: fm as Record<string, unknown>, body: m?.[2] ?? text };
    } catch {
      console.warn(`[v2] frontmatter inválido: ${dir}/${file}`);
    }
    notas.set(abs, { mtime: st.mtimeMs, size: st.size, nota });
    return nota ? [{ file: nota.file, fm: structuredClone(nota.fm), body: nota.body }] : [];
  });
}

const s = (v: unknown) => (v == null ? "" : String(v).trim());
const arr = (v: unknown) => (Array.isArray(v) ? v.map(s).filter(Boolean) : []);
/** Body text without the H1 and agent comments: the description shown in the UI. */
const desc = (body: string) =>
  body.replace(/<!--[\s\S]*?-->/g, "").replace(/^#\s.*$/m, "").trim();

export function statusOf(raw: string): Status {
  const v = raw.toLowerCase();
  if (v.includes("conclu") || v.includes("done") || v.includes("feito") || v.includes("arquiv")) return "done";
  if (v.includes("andamento") || v.includes("fazendo") || v.includes("progress")) return "doing";
  return "todo";
}
// Strings the v1 kanban already understands, so both UIs read the same note.
export const STATUS_RAW: Record<Status, string> = { todo: "A fazer", doing: "Em andamento", done: "Concluído" };

export function getEquipes(): Equipe[] {
  return readDir("Equipes")
    .map(({ fm, body }) => ({
      id: s(fm.id), nome: s(fm.nome), cor: s(fm.cor) || "#737373", areas: arr(fm.areas), temas: arr(fm.temas), coordenadores: arr(fm.coordenadores),
      membros: arr(fm.membros), acesso: fm.acesso === true, gestao: fm.gestao === true, avisos: fm.avisos === true, contatos: fm.contatos === true,
      reuniao: { dia: Math.min(7, Math.max(0, Number(fm.reuniao_dia) || 0)), hora: /^\d{2}:\d{2}$/.test(s(fm.reuniao_hora)) ? s(fm.reuniao_hora) : "" },
      sobre: Object.fromEntries(SOBRE_SECOES.map(([k, titulo]) => [k, secaoNota(body, titulo)])) as SobreEquipe,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function getProjetos(): Projeto[] {
  return readDir("Projetos").map(({ fm, body, file }) => ({
    id: s(fm.id), nome: s(fm.nome), equipes: arr(fm.equipes), descricao: desc(body.split(/\r?\n## /)[0]), file,
    status: ((PROJETO_ESTADOS as readonly string[]).includes(s(fm.status)) ? s(fm.status) : "ativo") as Projeto["status"],
    lider: s(fm.lider), inicio: s(fm.inicio), fim: s(fm.fim), privado: fm.privado === true,
    sobre: Object.fromEntries(PROJETO_SOBRE.map(([k, titulo]) => [k, secaoNota(body, titulo)])) as Projeto["sobre"],
    atualizacoes: (body.match(/## Atualizações\r?\n([\s\S]*?)(?=\r?\n## |$)/)?.[1] ?? "").split(/\r?\n/).filter((l) => l.startsWith("- ")).map((l) => decodificarAtualizacao(l.slice(2))),
  }));
}

export function getObjetivos(): Objetivo[] {
  return readDir("Objetivos")
    .map(({ fm, body, file }) => ({
      id: s(fm.id), file, titulo: s(fm.titulo), ano: Number(fm.ano) || 0, equipe: s(fm.equipe), apoio: arr(fm.apoio), projeto: s(fm.projeto),
      descricao: desc(body.split(/\r?\n## /)[0]), donoConfirmado: fm.dono_confirmado === true,
      status: (["concluido", "fechado"].includes(s(fm.status)) ? s(fm.status) : "ativo") as Objetivo["status"],
      responsavel: s(fm.responsavel), inicio: s(fm.inicio), prazo: s(fm.prazo),
      meta: fm.meta_alvo != null && s(fm.meta_alvo) !== "" ? { inicial: Number(fm.meta_inicial) || 0, alvo: Number(fm.meta_alvo) || 0, atual: Number(fm.meta_atual) || 0, unidade: s(fm.meta_unidade) } : null,
      marcos: secaoNota(body, "Marcos").split(/\r?\n/).map((l) => l.match(/^- \[( |x|X)\] (.+)$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => ({ feito: m[1] !== " ", texto: m[2].trim() })),
      checkins: secaoNota(body, "Check-ins").split(/\r?\n/).filter((l) => /^- \d{4}-\d{2}-\d{2} · /.test(l)).map((l) => { const [data, quem, ...r] = l.slice(2).split(" · "); return { data, quem: quem ?? "", texto: r.join(" · ") }; }),
      motivoFechado: s(fm.motivo_fechado),
    }))
    .sort((a, b) => a.ano - b.ano || a.id.localeCompare(b.id));
}

export function getEventos(): Evento[] {
  return readDir("Eventos")
    .map(({ fm, file }) => ({ id: s(fm.id), file, titulo: s(fm.titulo), inicio: s(fm.inicio), fim: s(fm.fim), status: s(fm.status), equipe: s(fm.equipe), hora: s(fm.hora) }))
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
}

const conversasDe = (body: string) => (body.match(/## Conversas\r?\n([\s\S]*?)(?=\r?\n## |$)/)?.[1] ?? "").split(/\r?\n/)
  .filter((l) => /^- \d{4}-\d{2}-\d{2} · /.test(l)).map((l) => { const [data, quem, ...r] = l.slice(2).split(" · "); return { data, quem: quem ?? "", texto: r.join(" · ") }; });

export function getPessoas(): Pessoa[] {
  const deContatos = new Set(getEquipes().filter((e) => e.contatos).map((e) => e.id));
  return readDir("Miembros")
    .filter(({ fm }) => !s(fm.type).startsWith("ai") && !s(fm.id).startsWith("agente_"))
    .map(({ fm, file, body }) => ({
      id: s(fm.id) || path.basename(file, ".md"),
      nipeiId: s(fm.nipei_id),
      name: s(fm.name),
      nativeName: s(fm.native_name),
      equipes: arr(fm.equipes),
      coordena: arr(fm.coordena), fotoEm: s(fm.foto_em),
      usuario: s(fm.usuario),
      whatsapp: s(fm.whatsapp),
      email: s(fm.email),
      area: s(fm.area),
      funcao: s(fm.funcao),
      disponibilidade: s(fm.disponibilidade),
      incompleta: fm.has_missing_info === true,
      cadastroEm: s(fm.cadastro_em),
      avisosWhatsapp: fm.avisos_whatsapp !== false,
      apelido: s(fm.apelido), dataNascimento: s(fm.data_nascimento), nacionalidade: s(fm.nacionalidade),
      cidade: s(fm.cidade), pais: s(fm.pais), idioma: s(fm.idioma),
      emergenciaNome: s(fm.emergencia_nome), emergenciaWhatsapp: s(fm.emergencia_whatsapp), foto: s(fm.foto),
      whatsappVerificado: fm.whatsapp_verificado === true, whatsappVerificadoEm: s(fm.whatsapp_verificado_em),
      dadosConfirmadosEm: s(fm.dados_confirmados_em),
      suspenso: fm.acesso_suspenso === true, externo: s(fm.tipo_contato) === "externo",
      contato: arr(fm.equipes).length > 0 && arr(fm.equipes).every((e) => deContatos.has(e)),
      ponte: {
        tipo: s(fm.ponte_tipo), oferece: arr(fm.oferece), empresa: s(fm.empresa), comoConhecemos: s(fm.como_conhecemos),
        vinculo: s(fm.vinculo), proximoPasso: s(fm.proximo_passo), reconectarDias: Number(fm.reconectar_dias) || 90,
        desde: s(fm.ponte_desde), conversas: conversasDe(body),
      },
      referenteDe: arr(fm.referente_de),
      boasVindas: arr(fm.boas_vindas).map((x) => { const [equipe, desde] = x.split("|"); return { equipe, desde: desde ?? "" }; }),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt"));
}

export function getTarefas(): Tarefa[] {
  return readDir(path.join("Productivity", "Tarefas")).map(({ fm, file, body }) => {
    const statusRaw = s(fm.status);
    const itens = body.match(/^- \[( |x|X)\] /gm) ?? [];
    return {
      id: s(fm.id) || path.basename(file, ".md"),
      file,
      title: s(fm.title) || path.basename(file, ".md"),
      status: statusOf(statusRaw),
      statusRaw,
      prazo: normalizeDueDate(s(fm.prazo)).match(/^\d{4}-\d{2}-\d{2}$/) ? normalizeDueDate(s(fm.prazo)) : "",
      priority: s(fm.priority).toLowerCase(),
      equipe: s(fm.equipe),
      area: s(fm.area),
      projeto: s(fm.projeto),
      objetivo: s(fm.objetivo),
      responsaveis: arr(fm.responsaveis),
      responsible: s(fm.responsible),
      checklist: { feitos: itens.filter((i) => i[3] !== " ").length, total: itens.length },
      anexos: Array.isArray(fm.anexos) ? fm.anexos.length : 0,
      recorrencia: s(fm.recorrencia),
      atualizadoEm: s(fm.updated_at),
      concluidoEm: s(fm.concluido_em),
      pedidoPor: fm.pedido === true ? s(fm.pedido_por) || "?" : "", // DS 10.14: a request to the team (no owner yet)
      pedidoRecusado: s(fm.pedido_recusado),
      criadoEm: s(fm.created_at),
      canal: s(fm.canal),
      emailId: s(fm.email_id),
    };
  });
}

// Two kinds of session cookie (same name, different token purpose — see src/proxy.ts):
//   "session": gestão — everything, v1 pages and /api included
//   "member":  everyone else — v2 pages only
export const MEMBER_PURPOSE = "member";

export type Me = {
  username: string; pessoa: Pessoa | null; gestao: boolean; coordena: string[]; equipes: string[];
  /** set while the admin is "seeing as" this person (read-only; see verComoAtivo) */
  vendoComo?: { admin: string };
};

export const VER_COMO_COOKIE = "nipei_vercomo";
const admins = () => (process.env.NIPEI_ADMINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
/**
 * "Ver como" (admin panel): a signed cookie "<admin id>|<person id>" that only counts when the real session
 * belongs to that same admin, still listed in NIPEI_ADMINS. Returns the pair or null.
 */
export function verComoAtivo(sessaoSub: string | null, cookieVal: string | undefined): { admin: string; alvo: string } | null {
  const v = verifyToken(cookieVal, "ver-como");
  if (!v || !sessaoSub) return null;
  const [admin, alvo] = v.split("|");
  const dono = getPessoas().find((p) => p.usuario === sessaoSub || p.id === sessaoSub);
  return dono && dono.id === admin && admins().includes(admin) && alvo ? { admin, alvo } : null;
}

/**
 * The logged-in person, or null when not logged in or when none of their teams has access
 * (so turning a team's access off takes effect on the next request, not when the cookie expires).
 */
/** `leitura`: a read-only server action (allowed in "ver como"); every other server action is stopped there. */
export async function currentUser(opts: { leitura?: boolean } = {}): Promise<Me | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const full = verifyToken(token, "session");
  const sub = full ?? verifyToken(token, MEMBER_PURPOSE);
  if (!sub || sessaoCortada(token)) return null;
  const vc = verComoAtivo(full, (await cookies()).get(VER_COMO_COOKIE)?.value);
  if (vc) {
    // read-only: any server action (form or button) stops here with a notice instead of writing
    const { headers } = await import("next/headers");
    const h = await headers();
    if (h.get("next-action") && !opts.leitura) {
      const { redirect } = await import("next/navigation");
      let volta = "/hoje";
      try { const u = new URL(h.get("referer") ?? ""); u.searchParams.set("erro", "Modo “ver como”: somente leitura — nada foi salvo."); volta = u.pathname + u.search; } catch { /* no referer */ }
      redirect(volta);
    }
    const alvo = montarMe(vc.alvo, false);
    return alvo ? { ...alvo, vendoComo: { admin: vc.admin } } : null;
  }
  return montarMe(sub, !!full);
}

/** True when the session token was issued before its person's cut-off (see lib/v2/seguranca.ts). */
export function sessaoCortada(token: string | undefined): boolean {
  const t = lerToken(token, "session") ?? lerToken(token, MEMBER_PURPOSE);
  if (!t) return false;
  const p = getPessoas().find((x) => x.usuario === t.sub || x.id === t.sub);
  return !!p && t.iat * 1000 < corteSessao(p.id);
}

/** The same user as a login would give, for a person id (MCP apps act as the person). null = no access now. */
export function meDaPessoa(pessoaId: string): Me | null {
  return montarMe(pessoaId, false);
}

function montarMe(sub: string, full: boolean): Me | null {
  const pessoa = getPessoas().find((p) => p.usuario === sub || p.id === sub) ?? null;
  if (pessoa?.suspenso) return null;
  const equipes = getEquipes();
  // Gestão comes from the person's teams *now*, on every request: leaving Equipe 1 drops the admin
  // views at once, whatever session they hold. Only a login with no person note (env-only) keeps
  // gestão from the full session itself.
  const gestao = pessoa ? !!pessoa.equipes.some((id) => equipes.find((e) => e.id === id)?.gestao) : !!full;
  const acesso = gestao || !!pessoa?.equipes.some((id) => equipes.find((e) => e.id === id)?.acesso);
  if (!acesso) return null;
  return { username: sub, pessoa, gestao, coordena: pessoa?.coordena ?? [], equipes: pessoa?.equipes ?? [] };
}

/** Is this session subject gestão right now? null when there is no person note for it (env-only login). */
export function gestaoAgora(sub: string): boolean | null {
  const pessoa = getPessoas().find((p) => p.usuario === sub || p.id === sub);
  if (!pessoa) return null;
  if (pessoa.suspenso) return false;
  const equipes = getEquipes();
  return pessoa.equipes.some((id) => equipes.find((e) => e.id === id)?.gestao);
}

/** Which session a person gets from a login link: full for gestão, v2-only for everyone else. */
export function sessionPurposeFor(pessoa: Pessoa) {
  return pessoa.equipes.some((id) => getEquipes().find((e) => e.id === id)?.gestao) ? "session" : MEMBER_PURPOSE;
}

// Permissions (plan §4.4): gestão edits everything; a coordinator everything of their team;
// a member their own tasks, and creates tasks in their own teams.
export const can = {
  editTarefa: (me: Me, t: Tarefa) => me.gestao || (!!t.equipe && me.coordena.includes(t.equipe)) || (!!me.pessoa && t.responsaveis.includes(me.pessoa.id)),
  criarEm: (me: Me, equipe: string) => me.gestao || (!!equipe && (me.equipes.includes(equipe) || me.coordena.includes(equipe))),
  gerirEquipe: (me: Me, equipe: string) => me.gestao || me.coordena.includes(equipe),
  gerirPessoa: (me: Me, p: Pessoa) => me.gestao || p.equipes.some((e) => me.coordena.includes(e)),
  // A task with no team can be claimed by a coordinator into their own team ("Sem equipe" triage).
  assumir: (me: Me, t: Tarefa) => !t.equipe && me.coordena.length > 0,
  editEvento: (me: Me, e: Evento) => me.gestao || (!!e.equipe && me.coordena.includes(e.equipe)),
  editObjetivo: (me: Me) => me.gestao,
  // T2: AI on tasks is Equipe 1 (gestão) only for now.
  usarIA: (me: Me, t: Tarefa) => me.gestao && (can.editTarefa(me, t) || can.assumir(me, t)),
};

// The community lives in Bahia: "today" must not flip to tomorrow at 21:00 (UTC).
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bahia" });

/** Done / total of the tasks linked to an objective (null when none are linked yet). */
export function progresso(objetivoId: string, tarefas: Tarefa[]) {
  const ts = tarefas.filter((t) => t.objetivo === objetivoId);
  return ts.length ? { done: ts.filter((t) => t.status === "done").length, total: ts.length } : null;
}

// ---------------------------------------------------------------- writes

export type FmValue = string | string[] | boolean | number;

function yamlValue(v: FmValue) {
  return Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(", ")}]` : typeof v === "string" ? JSON.stringify(v) : String(v);
}

/** "Ligar p/ Melo — urgente" → "ligar_p_melo_urgente" (file names) */
export const slugify = (v: string) =>
  v.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "_").slice(0, 40).replace(/^_|_$/g, "");

export const noteText = (fm: Record<string, FmValue>, body: string) =>
  ["---", ...Object.entries(fm).map(([k, v]) => `${k}: ${yamlValue(v)}`), "---", "", "<!-- agente: nipei-os v2 -->", body, ""].join("\n");

/** Sets single-line top-level frontmatter keys, leaving every other line untouched. */
export function setFrontmatter(text: string, items: Record<string, FmValue>): string {
  return text.replace(/^---\r?\n([\s\S]*?)(\r?\n---)/, (_, fm: string, close: string) => {
    for (const [k, v] of Object.entries(items)) {
      const line = `${k}: ${yamlValue(v)}`;
      const re = new RegExp(`^${k}:.*$`, "m");
      fm = re.test(fm) ? fm.replace(re, () => line) : `${fm}\n${line}`;
    }
    return `---\n${fm}${close}`;
  });
}

/** Vault-relative note file of a person (for lib/v2/perfil.ts). */
export const arquivoPessoa = (pessoaId: string) =>
  readDir("Miembros").find(({ fm, file }) => (s(fm.id) || path.basename(file, ".md")) === pessoaId)?.file ?? null;

export function updateNote(relFile: string, items: Record<string, FmValue>) {
  const full = path.join(vault(), relFile);
  fs.writeFileSync(full, setFrontmatter(fs.readFileSync(full, "utf-8"), { ...items, updated_at: new Date().toISOString() }), "utf-8");
  requestSync(vault());
}

export function setTarefaStatus(id: string, status: Status, actor: string) {
  const t = getTarefas().find((x) => x.id === id);
  if (!t) throw new Error("Tarefa não encontrada");
  writeTarefa(vault(), t.file, actor, (d) => { d.fm.status = STATUS_RAW[status]; });
}

export function createTarefa(input: { title: string; equipe: string; prazo: string; responsaveis: string[]; projeto: string; objetivo: string; recorrencia: string; priority?: string; area?: string; pedidoPor?: string; canal?: string; emailId?: string }, actor: string, opts: { descricao?: string; checklist?: { feito: boolean; texto: string }[]; semAviso?: boolean } = {}) {
  const projeto = getProjetos().find((p) => p.id === input.projeto);
  return createTarefaNote(vault(), {
    title: input.title, prazo: input.prazo, project: projeto?.nome ?? "Geral",
    responsible: input.responsaveis.map((r) => getPessoas().find((p) => p.id === r)?.name ?? r).join(", "),
    equipe: input.equipe, projeto: input.projeto, objetivo: input.objetivo, responsaveis: input.responsaveis,
    ...(input.recorrencia ? { recorrencia: input.recorrencia } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.area ? { area: input.area } : {}),
    ...(input.pedidoPor ? { pedido: true, pedido_por: input.pedidoPor } : {}),
    ...(input.canal ? { canal: input.canal } : {}), // else read from the actor (canalDoAutor)
    ...(input.emailId ? { email_id: input.emailId } : {}), // the Gmail message it came from (DS 10.29)
  }, actor, opts).id;
}

/** Adds a person to a team: both the person's `equipes` and the team's `membros`. */
export function addToEquipe(pessoaId: string, equipeId: string, quem = "") {
  const pessoa = readDir("Miembros").find(({ fm, file }) => (s(fm.id) || path.basename(file, ".md")) === pessoaId);
  const equipe = readDir("Equipes").find(({ fm }) => s(fm.id) === equipeId);
  if (!pessoa || !equipe) throw new Error("Pessoa ou equipe não encontrada");
  const ja = arr(pessoa.fm.equipes).includes(equipeId);
  updateNote(pessoa.file, { equipes: [...new Set([...arr(pessoa.fm.equipes), equipeId])],
    ...(equipe.fm.contatos === true && !s(pessoa.fm.ponte_desde) ? { ponte_desde: today() } : {}), // Pontes: reconnect reminders count from here
    // DS 10.20: welcome card in Hoje for a new member (not for contacts)
    ...(!ja && equipe.fm.contatos !== true ? { boas_vindas: [...arr(pessoa.fm.boas_vindas).filter((x) => !x.startsWith(`${equipeId}|`)), `${equipeId}|${today()}`] } : {}) });
  updateNote(equipe.file, { membros: [...new Set([...arr(equipe.fm.membros), pessoaId])] });
  if (quem) registrarPessoa(pessoa.file, quem, `entrou na equipe ${s(equipe.fm.nome) || equipeId}`);
}

// ---------------------------------------------------------------- people history
// "## Atividade" in the person's note, newest first, same format as tasks: "- AAAA-MM-DD HH:MM · quem · o que".
// Team, coordination, access and role changes are written here so the history lives with the person.

const agoraBahia = () => new Date().toLocaleString("sv-SE", { timeZone: "America/Bahia" }).slice(0, 16);
export function registrarPessoa(relFile: string, quem: string, texto: string) {
  const full = path.join(vault(), relFile);
  const linha = `- ${agoraBahia()} · ${quem} · ${texto.replace(/\s+/g, " ").trim()}`;
  let t = fs.readFileSync(full, "utf-8");
  t = /\n## Atividade\r?\n/.test(t) ? t.replace(/(\n## Atividade\r?\n)/, `$1${linha}\n`) : `${t.trimEnd()}\n\n## Atividade\n${linha}\n`;
  fs.writeFileSync(full, t, "utf-8");
  requestSync(vault());
}

/** The person's change history (newest first). */
export function historicoPessoa(pessoaId: string, max = 15): { quando: string; quem: string; oque: string }[] {
  const n = readDir("Miembros").find(({ fm, file }) => (s(fm.id) || path.basename(file, ".md")) === pessoaId);
  const sec = n?.body.match(/## Atividade\r?\n([\s\S]*?)(?=\r?\n## |$)/)?.[1] ?? "";
  return sec.split(/\r?\n/).filter((l) => l.startsWith("- ")).slice(0, max).map((l) => {
    const [quando, quem, ...resto] = l.slice(2).split(" · ");
    return { quando: quando ?? "", quem: quem ?? "", oque: resto.join(" · ") };
  });
}

/** Gestão edits (DS 10.23 "Completar fichas" and the Responsabilidades card): only the fields given; a new WhatsApp must be verified again. */
export function setCamposPessoa(pessoaId: string, c: { funcao?: string; whatsapp?: string; email?: string; referenteDe?: string[] }, quem: string) {
  const n = notaPessoa(pessoaId);
  const items: Record<string, FmValue> = {};
  const mudou: string[] = [];
  if (c.funcao != null && c.funcao !== s(n.fm.funcao)) { items.funcao = c.funcao; mudou.push(`papel: ${c.funcao || "(vazio)"}`); }
  if (c.whatsapp != null && c.whatsapp !== s(n.fm.whatsapp)) { items.whatsapp = c.whatsapp; items.whatsapp_verificado = false; mudou.push("WhatsApp atualizado"); }
  if (c.email != null && c.email !== s(n.fm.email)) { items.email = c.email; mudou.push("e-mail atualizado"); }
  if (c.referenteDe && c.referenteDe.join("|") !== arr(n.fm.referente_de).join("|")) { items.referente_de = c.referenteDe; mudou.push(`referente de: ${c.referenteDe.join(", ") || "(nada)"}`); }
  if (!mudou.length) return false;
  updateNote(n.file, items);
  registrarPessoa(n.file, quem, mudou.join(" · "));
  return true;
}

/** "Entendi" on the welcome card (DS 10.20). */
export function dispensarBoasVindas(pessoaId: string, equipeId: string) {
  const n = notaPessoa(pessoaId);
  updateNote(n.file, { boas_vindas: arr(n.fm.boas_vindas).filter((x) => !x.startsWith(`${equipeId}|`)) });
}

/** Takes a person out of a team (and out of its coordination). Both notes are updated. */
export function removeFromEquipe(pessoaId: string, equipeId: string, quem = "") {
  const pessoa = readDir("Miembros").find(({ fm, file }) => (s(fm.id) || path.basename(file, ".md")) === pessoaId);
  const equipe = readDir("Equipes").find(({ fm }) => s(fm.id) === equipeId);
  if (!pessoa || !equipe) throw new Error("Pessoa ou equipe não encontrada");
  updateNote(pessoa.file, { equipes: arr(pessoa.fm.equipes).filter((x) => x !== equipeId), coordena: arr(pessoa.fm.coordena).filter((x) => x !== equipeId) });
  updateNote(equipe.file, { membros: arr(equipe.fm.membros).filter((x) => x !== pessoaId), coordenadores: arr(equipe.fm.coordenadores).filter((x) => x !== pessoaId) });
  if (quem) registrarPessoa(pessoa.file, quem, `saiu da equipe ${s(equipe.fm.nome) || equipeId}`);
}

/** Makes someone a coordinator of a team (or not). Membership is not required: general coordination
 *  (e.g. the founder coordinating every team) is a valid state. */
export function setCoordenacao(pessoaId: string, equipeId: string, coordena: boolean, quem = "") {
  const pessoa = readDir("Miembros").find(({ fm, file }) => (s(fm.id) || path.basename(file, ".md")) === pessoaId);
  const equipe = readDir("Equipes").find(({ fm }) => s(fm.id) === equipeId);
  if (!pessoa || !equipe) throw new Error("Pessoa ou equipe não encontrada");
  const mudar = (lista: string[], id: string) => (coordena ? [...new Set([...lista, id])] : lista.filter((x) => x !== id));
  updateNote(pessoa.file, { coordena: mudar(arr(pessoa.fm.coordena), equipeId) });
  updateNote(equipe.file, { coordenadores: mudar(arr(equipe.fm.coordenadores), pessoaId) });
  if (quem) registrarPessoa(pessoa.file, quem, `${coordena ? "passou a coordenar" : "deixou de coordenar"} ${s(equipe.fm.nome) || equipeId}`);
}

export type GrupoResponsaveis = { grupo: "equipe" | "outras" | "sem"; pessoas: Pessoa[] };
/** Who can own a task: this team's members, then other teams, then people not in a team yet.
 *  Platform access doesn't matter (a suspended person or a team without access can still be assigned). */
export function responsaveisPara(equipeId = ""): GrupoResponsaveis[] {
  const ps = getPessoas().filter((p) => !p.externo && !p.contato).sort((a, b) => a.name.localeCompare(b.name, "pt"));
  const da = equipeId ? ps.filter((p) => p.equipes.includes(equipeId) || p.coordena.includes(equipeId)) : [];
  return ([
    { grupo: "equipe", pessoas: da },
    { grupo: "outras", pessoas: ps.filter((p) => p.equipes.length && !da.includes(p)) },
    { grupo: "sem", pessoas: ps.filter((p) => !p.equipes.length) },
  ] as GrupoResponsaveis[]).filter((g) => g.pessoas.length);
}

function notaPessoa(pessoaId: string) {
  const n = readDir("Miembros").find(({ fm, file }) => (s(fm.id) || path.basename(file, ".md")) === pessoaId);
  if (!n) throw new Error("Pessoa não encontrada");
  return n;
}

/** Suspends (or restores) a person's access: no login, no WhatsApp notices. Teams and tasks stay. */
export function setSuspenso(pessoaId: string, suspenso: boolean, quem = "") {
  const n = notaPessoa(pessoaId);
  updateNote(n.file, { acesso_suspenso: suspenso, avisos_whatsapp: !suspenso });
  if (quem) registrarPessoa(n.file, quem, suspenso ? "acesso suspenso" : "acesso reativado");
}

/** Marks a note as an outside contact / group (out of team organisation and assignee lists), or back. */
export function setExterno(pessoaId: string, externo: boolean, quem = "") {
  const n = notaPessoa(pessoaId);
  updateNote(n.file, { tipo_contato: externo ? "externo" : "" });
  if (quem) registrarPessoa(n.file, quem, externo ? "marcado como contato externo" : "voltou a ser da comunidade");
}

export function setFuncao(pessoaId: string, funcao: string, quem = "") {
  const n = notaPessoa(pessoaId);
  const nova = funcao.trim().slice(0, 80);
  updateNote(n.file, { funcao: nova });
  if (quem) registrarPessoa(n.file, quem, `função: ${nova || "(vazia)"}`);
}

// ---------------------------------------------------------------- Reunião fixa (DS 10.16)

export function setReuniaoFixa(equipeId: string, dia: number, hora: string) {
  const note = readDir("Equipes").find(({ fm }) => s(fm.id) === equipeId);
  if (!note) throw new Error("Equipe não encontrada");
  updateNote(note.file, { reuniao_dia: dia, reuniao_hora: dia ? hora : "" });
}

/** The fixed weekly meetings between two days (inclusive) as agenda events (not stored: computed from the team note). */
export function reunioesFixas(de: string, ate: string, equipes = getEquipes()): Evento[] {
  const out: Evento[] = [];
  for (let t = Date.parse(`${de}T12:00:00Z`); t <= Date.parse(`${ate}T12:00:00Z`); t += 86_400_000) {
    const d = new Date(t), dia = ((d.getUTCDay() + 6) % 7) + 1, iso = d.toISOString().slice(0, 10);
    for (const e of equipes) if (e.reuniao.dia === dia && !e.contatos)
      out.push({ id: `reuniao-${e.id}-${iso}`, file: "", titulo: `Reunião ${e.nome}`, inicio: iso, fim: "", status: "confirmado", equipe: e.id, hora: e.reuniao.hora, href: `/equipes/${e.id}/reuniao` });
  }
  return out;
}

// ---------------------------------------------------------------- Sobre a equipe / pedidos (DS 10.13–10.14)

/** Rewrites the four "Sobre" sections of the team note (kept right after the description, before "## Coordenação"). */
export function setSobreEquipe(equipeId: string, sobre: SobreEquipe, quem: string) {
  const note = readDir("Equipes").find(({ fm }) => s(fm.id) === equipeId);
  if (!note) throw new Error("Equipe não encontrada");
  const full = path.join(vault(), note.file);
  let t = fs.readFileSync(full, "utf-8");
  for (const [, titulo] of SOBRE_SECOES) t = t.replace(new RegExp(`\\r?\\n## ${titulo}\\r?\\n[\\s\\S]*?(?=\\r?\\n## |$)`), "");
  const bloco = SOBRE_SECOES.filter(([k]) => sobre[k].trim()).map(([k, titulo]) => `## ${titulo}\n${sobre[k].trim()}\n`).join("\n");
  if (bloco) {
    const i = t.search(/\r?\n## /);
    t = i < 0 ? `${t.trimEnd()}\n\n${bloco}` : `${t.slice(0, i).trimEnd()}\n\n${bloco}${t.slice(i)}`;
  }
  fs.writeFileSync(full, setFrontmatter(t, { updated_at: new Date().toISOString() }), "utf-8");
  requestSync(vault());
  void quem;
}

/** Request state for the requester and the team (DS 10.14). */
export function estadoPedido(t: Tarefa, hoje: string): "pendente" | "andamento" | "feita" | "atrasada" | "recusado" {
  if (t.pedidoRecusado) return "recusado";
  if (t.status === "done") return "feita";
  if (t.prazo && t.prazo < hoje) return "atrasada";
  return t.responsaveis.length ? "andamento" : "pendente";
}

/** Refuses a request: closes it with the reason (kept in the note and in "## Atividade"). */
export function recusarPedido(id: string, motivo: string, actor: string) {
  const t = getTarefas().find((x) => x.id === id);
  if (!t || !t.pedidoPor) throw new Error("Pedido não encontrado");
  const m = motivo.replace(/\s+/g, " ").trim().slice(0, 300) || "sem motivo";
  writeTarefa(vault(), t.file, actor, (d) => { d.fm.status = STATUS_RAW.done; d.fm.pedido_recusado = m; }, [`recusou o pedido: ${m}`]);
}

// ---------------------------------------------------------------- Pontes (contacts)

/** When a contact is due to be reconnected (last conversation, or since they joined Pontes, + N days); "" = never. */
export function reconectarEm(p: Pessoa) {
  const base = p.ponte.conversas[0]?.data || p.ponte.desde;
  return base ? new Date(Date.parse(`${base}T12:00:00Z`) + p.ponte.reconectarDias * 86_400_000).toISOString().slice(0, 10) : "";
}
/** Who should reconnect: the contact's link person, or Pontes' coordination when there is none. */
export function reconectarPor(p: Pessoa, equipes = getEquipes()) {
  return p.ponte.vinculo ? [p.ponte.vinculo] : [...new Set(equipes.filter((e) => e.contatos && p.equipes.includes(e.id)).flatMap((e) => e.coordenadores))];
}

export function setPonte(pessoaId: string, d: Omit<Ponte, "conversas" | "desde">, quem: string) {
  const n = notaPessoa(pessoaId);
  updateNote(n.file, {
    ponte_tipo: d.tipo, oferece: d.oferece, empresa: d.empresa, como_conhecemos: d.comoConhecemos, vinculo: d.vinculo,
    proximo_passo: d.proximoPasso, reconectar_dias: d.reconectarDias, ...(s(n.fm.ponte_desde) ? {} : { ponte_desde: today() }),
  });
  registrarPessoa(n.file, quem, "dados de contato atualizados");
}

/** "## Conversas" line (newest first); the next step can be updated at the same time. */
export function registrarConversa(pessoaId: string, data: string, texto: string, quem: string, proximoPasso?: string) {
  const n = notaPessoa(pessoaId);
  const full = path.join(vault(), n.file);
  const linha = `- ${data} · ${quem} · ${texto.replace(/\s+/g, " ").trim()}`;
  let t = fs.readFileSync(full, "utf-8");
  if (/\n## Conversas\r?\n/.test(t)) t = t.replace(/(\n## Conversas\r?\n)/, `$1${linha}\n`);
  else if (/\n## Atividade\r?\n/.test(t)) t = t.replace(/(\n## Atividade\r?\n)/, `\n## Conversas\n${linha}\n$1`);
  else t = `${t.trimEnd()}\n\n## Conversas\n${linha}\n`;
  fs.writeFileSync(full, t, "utf-8");
  if (proximoPasso != null) updateNote(n.file, { proximo_passo: proximoPasso.trim().slice(0, 300) });
  requestSync(vault());
}

/** Creates or updates a project (DS 10.21). The body keeps "## Atualizações" and any section people added in Obsidian. */
/** A private project is seen only by gestão, its teams (members or coordination) and its lead. */
export const podeVerProjeto = (me: Me, p: Projeto) =>
  !p.privado || me.gestao || p.equipes.some((e) => me.equipes.includes(e) || me.coordena.includes(e)) || (!!me.pessoa && p.lider === me.pessoa.id);
export const projetosVisiveis = (me: Me) => getProjetos().filter((p) => podeVerProjeto(me, p));

/** Who sees a task ("todo menos gestão", 15/12/2026): gestão sees everything; everyone else sees every team's tasks
 *  except those of a gestão team (Equipe 1) and of a private project they can't see — unless the task is theirs
 *  (responsible or who asked). Build once per request with `visibilidadeTarefas(me)` when filtering a list. */
export function visibilidadeTarefas(me: Me) {
  if (me.gestao) return (_t: Tarefa) => true;
  const gestaoIds = new Set(getEquipes().filter((e) => e.gestao).map((e) => e.id));
  const projetos = new Map(getProjetos().map((p) => [p.id, p]));
  const eu = me.pessoa?.id ?? "";
  return (t: Tarefa) => {
    if (eu && (t.responsaveis.includes(eu) || t.pedidoPor === eu)) return true;
    if (gestaoIds.has(t.equipe)) return false;
    const pr = t.projeto ? projetos.get(t.projeto) : undefined;
    return !pr || podeVerProjeto(me, pr);
  };
}
export const podeVerTarefa = (me: Me, t: Tarefa) => visibilidadeTarefas(me)(t);
export const tarefasVisiveis = (me: Me) => { const ver = visibilidadeTarefas(me); return getTarefas().filter(ver); };

export function salvarProjeto(input: { id?: string; nome: string; descricao: string; equipes: string[]; status: Projeto["status"]; lider: string; inicio: string; fim: string; privado: boolean; sobre: Projeto["sobre"] }, quem: string) {
  const sobre = PROJETO_SOBRE.filter(([k]) => input.sobre[k].trim()).map(([k, titulo]) => `## ${titulo}\n${input.sobre[k].trim()}\n`).join("\n");
  const fm: Record<string, FmValue> = { nome: input.nome, equipes: input.equipes, status: input.status, lider: input.lider, inicio: input.inicio, fim: input.fim, privado: input.privado, updated_at: new Date().toISOString() };
  const atual = input.id ? getProjetos().find((p) => p.id === input.id) : undefined;
  if (input.id && !atual) throw new Error("Projeto não encontrado");
  if (!atual) {
    const ids = new Set(getProjetos().map((p) => p.id));
    let id = slugify(input.nome) || "projeto";
    for (let i = 2; ids.has(id); i++) id = `${slugify(input.nome)}_${i}`;
    const corpo = `<!-- agente: nipei-os v2 (projeto) -->\n# ${input.nome}\n\n${input.descricao.trim()}\n${sobre ? `\n${sobre}` : ""}\n## Atualizações\n- ${today()} · ${quem} · criou o projeto\n`;
    fs.writeFileSync(path.join(vault(), "Projetos", `${id}.md`), noteText({ id, type: "projeto", ...fm }, corpo), { encoding: "utf-8", flag: "wx" });
    requestSync(vault());
    return id;
  }
  const full = path.join(vault(), atual.file);
  const texto = fs.readFileSync(full, "utf-8");
  const m = texto.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
  const body = texto.slice(m?.[0].length ?? 0);
  const titulos = new Set<string>(PROJETO_SOBRE.map(([, t]) => t));
  const outras = body.split(/\r?\n(?=## )/).slice(1).filter((sec) => !titulos.has(sec.match(/^## (.*)/)?.[1].trim() ?? ""));
  const comentario = body.match(/<!--[\s\S]*?-->/)?.[0] ?? "<!-- agente: nipei-os v2 (projeto) -->";
  const novoBody = `${comentario}\n# ${input.nome}\n\n${input.descricao.trim()}\n${sobre ? `\n${sobre}` : ""}${outras.length ? `\n${outras.map((x) => x.trimEnd()).join("\n\n")}\n` : ""}`;
  fs.writeFileSync(full, setFrontmatter((m?.[0] ?? "") + novoBody, fm), "utf-8");
  requestSync(vault());
  if (atual.status !== input.status) anotarProjeto(atual.id, `estado: ${atual.status} → ${input.status}`, quem);
  return atual.id;
}

// An update is one markdown list line; line breaks inside it are kept as a literal "\\n" (Obsidian shows it on one line).
const codificarAtualizacao = (texto: string) => texto.trim().split(/\r?\n/).map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\\n").replace(/(\\n){3,}/g, "\\n\\n");
export const decodificarAtualizacao = (x: string) => x.replace(/\\n/g, "\n");
export const LIMITE_ATUALIZACAO = 4000;

/** K4: news line at the top of the project's "## Atualizações" section (created if missing). */
export function anotarProjeto(projetoId: string, texto: string, quem: string) {
  const note = readDir("Projetos").find(({ fm }) => s(fm.id) === projetoId);
  if (!note) throw new Error("Projeto não encontrado");
  const full = path.join(vault(), note.file);
  const linha = `- ${today()} · ${quem} · ${codificarAtualizacao(texto)}`;
  let t = fs.readFileSync(full, "utf-8");
  t = /\n## Atualizações\r?\n/.test(t) ? t.replace(/(\n## Atualizações\r?\n)/, `$1${linha}\n`) : `${t.trimEnd()}\n\n## Atualizações\n${linha}\n`;
  fs.writeFileSync(full, setFrontmatter(t, { updated_at: new Date().toISOString() }), "utf-8");
  requestSync(vault());
}

/** Edits (texto) or deletes (null) the update at `indice` of "## Atualizações", only if it still is `original`
 *  (what the person saw): a line someone changed or added in the meantime is never touched. Keeps date and author. */
export function mudarAtualizacaoProjeto(projetoId: string, indice: number, original: string, texto: string | null) {
  const note = readDir("Projetos").find(({ fm }) => s(fm.id) === projetoId);
  if (!note) throw new Error("Projeto não encontrado");
  const full = path.join(vault(), note.file);
  const linhas = fs.readFileSync(full, "utf-8").split("\n");
  const ini = linhas.findIndex((l) => /^## Atualizações\r?$/.test(l));
  if (ini < 0) throw new Error("Atualização não encontrada");
  let n = -1, alvo = -1;
  for (let k = ini + 1; k < linhas.length && !linhas[k].startsWith("## "); k++) {
    if (linhas[k].startsWith("- ") && ++n === indice) { alvo = k; break; }
  }
  const atual = alvo >= 0 ? decodificarAtualizacao(linhas[alvo].replace(/\r$/, "").slice(2)) : "";
  if (alvo < 0 || atual !== original) throw new Error("Esta atualização mudou enquanto você editava; abra o projeto de novo.");
  if (texto === null) linhas.splice(alvo, 1);
  else {
    const m = atual.match(/^(\d{4}-\d{2}-\d{2}\s*·\s*[^·]+?\s*·\s*)/);
    linhas[alvo] = `- ${m ? m[1] : ""}${codificarAtualizacao(texto)}`;
  }
  fs.writeFileSync(full, setFrontmatter(linhas.join("\n"), { updated_at: new Date().toISOString() }), "utf-8");
  requestSync(vault());
}

/** New person note with the next NIP id; optionally already in a team. Returns the new id. */
export function createPessoa(name: string, equipeId: string) {
  const slug = slugify(name) || "pessoa";
  const ids = new Set(getPessoas().map((p) => p.id));
  let id = slug;
  for (let i = 2; ids.has(id); i++) id = `${slug}_${i}`;
  const n = Math.max(0, ...getPessoas().map((p) => Number(p.nipeiId.slice(4)) || 0)) + 1;
  const fm: Record<string, FmValue> = {
    id, nipei_id: `NIP-${String(n).padStart(4, "0")}`, name, native_name: "", type: "human_staff", status: "APPROVED",
    global_role: "OPERATOR", whatsapp: "", email: "", equipes: [], has_missing_info: true,
    missing_info_details: "Falta: email, WhatsApp.", updated_at: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(vault(), "Miembros", `${id}.md`), noteText(fm, `# ${name}`), { encoding: "utf-8", flag: "wx" });
  requestSync(vault());
  if (equipeId) addToEquipe(id, equipeId);
  return id;
}

export function setEquipeAcesso(equipeId: string, acesso: boolean) {
  const note = readDir("Equipes").find(({ fm }) => s(fm.id) === equipeId);
  if (!note) throw new Error("Equipe não encontrada");
  updateNote(note.file, { acesso });
}

// ---------------------------------------------------------------- finanças (gestão only)
// One note per entry in Financeiro/Lancamentos/ — readable in Obsidian, versioned by the vault sync.
// An entry is never deleted from the app: "anular" keeps it (and who did it) out of the totals.

const LANC_DIR = path.join("Financeiro", "Lancamentos");
export const CATEGORIAS = {
  entrada: ["Retiros e eventos", "Vendas Inirau / loja", "Doações e grants", "Cursos", "Outras entradas"],
  despesa: ["Alimentação", "Transporte e combustível", "Manutenção e obras", "Hospedagem e limpeza", "Marketing e divulgação", "Materiais e insumos", "Serviços e honorários",
    "Ajudas de custo / equipe", "Impostos e taxas", "Comunicação e internet", "Outras despesas"],
} as const;

// Business units (plano financas fase 3): the DRE can be read per unit. "" = Geral.
export const UNIDADES = { santuario: "Santuário · retiros e dietas", inirau: "Inî Rau / loja", casa_cura: "Casa de cura", aluguel: "Aluguel do espaço" } as const;
export type Unidade = keyof typeof UNIDADES;

export type Lancamento = {
  id: string; file: string; data: string; tipo: "entrada" | "despesa"; valor: number; categoria: string; descricao: string;
  projeto: string; equipe: string; registradoPor: string; anulado: boolean;
  pendente: boolean; // "a pagar" / "a receber": not yet in the totals until quitado
  evento: string; // free label shared by the entries of one retreat/dieta ("Retiro outubro 2026")
  participante: string; // who paid (registration income); guests are not Pessoas, so it is a name
  importacao: string; // id of the spreadsheet import that created it ("" = typed in the app)
  conta: string; // id of the account (Financeiro/Contas), "" = none
  conciliado: string; // day it was matched with a bank statement, "" = not yet
  fixo: string; // "<fixo id>|AAAA-MM" when generated from a gasto fixo (lib/v2/fixos.ts), "" otherwise
  unidade: string; // business unit (UNIDADES), "" = the account's default unit, else Geral (see unidadeDe)
  recurso: string; // "recurso com destino" (restricted donation/grant): income received for it, expenses that use it
  natureza: string; // DRE natureza of this entry ("" = the category's; lib/v2/dre.ts)
  reembolsar: string; // pessoa id of who paid this expense with their own money ("" = paid by the Santuário)
  reembolsado: string; // day the person was paid back ("" = still owed, when reembolsar is set)
  comprovante: string; // vault-relative receipt file (Financeiro/Comprovantes/<id>.<ext>), "" = none
  registradoEm: string; registradoVia: string; anuladoEm: string;
  historico: { quando: string; quem: string; texto: string }[]; // "## Alterações" of the note, newest first
};

export function getLancamentos(): Lancamento[] {
  return readDir(LANC_DIR)
    .map(({ fm, file, body }) => ({
      id: s(fm.id), file, data: s(fm.data), tipo: (s(fm.tipo) === "entrada" ? "entrada" : "despesa") as Lancamento["tipo"],
      valor: Number(fm.valor) || 0, categoria: s(fm.categoria), descricao: s(fm.descricao), projeto: s(fm.projeto),
      equipe: s(fm.equipe), registradoPor: s(fm.registrado_por), anulado: fm.anulado === true, pendente: fm.pendente === true, evento: s(fm.evento), participante: s(fm.participante), importacao: s(fm.importacao), fixo: s(fm.fixo), conta: s(fm.conta), conciliado: s(fm.conciliado),
      reembolsar: s(fm.reembolsar), reembolsado: s(fm.reembolsado), unidade: s(fm.unidade), recurso: s(fm.recurso), natureza: s(fm.natureza),
      comprovante: s(fm.comprovante), registradoEm: s(fm.registrado_em), registradoVia: s(fm.registrado_via), anuladoEm: s(fm.anulado_em),
      historico: (body.split(/^## Alterações\s*$/m)[1] ?? "").split(/^## /m)[0].split(/\r?\n/)
        .map((x) => x.match(/^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) · (.+?) · (.+)$/)).filter((m) => !!m).map((m) => ({ quando: m[1], quem: m[2], texto: m[3] })),
    }))
    .sort((a, b) => b.data.localeCompare(a.data) || b.id.localeCompare(a.id));
}

export function createLancamento(input: Omit<Lancamento, "id" | "file" | "anulado" | "pendente" | "evento" | "participante" | "importacao" | "fixo" | "conta" | "conciliado" | "reembolsar" | "reembolsado" | "unidade" | "recurso" | "natureza" | "comprovante" | "registradoEm" | "registradoVia" | "anuladoEm" | "historico"> & { pendente?: boolean; evento?: string; participante?: string; importacao?: string; via?: string; fixo?: string; conta?: string; reembolsar?: string; unidade?: string; recurso?: string; natureza?: string }): string {
  const dir = path.join(vault(), LANC_DIR);
  fs.mkdirSync(dir, { recursive: true });
  // time + random: an import creates many entries in the same millisecond (ids must stay unique; "anular" looks them up)
  const id = `lanc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const fm: Record<string, FmValue> = {
    id, type: "lancamento", data: input.data, tipo: input.tipo, valor: Math.round(input.valor * 100) / 100, categoria: input.categoria,
    descricao: input.descricao, projeto: input.projeto, equipe: input.equipe, registrado_por: input.registradoPor,
    anulado: false, pendente: !!input.pendente, evento: input.evento ?? "", participante: input.participante ?? "", ...(input.importacao ? { importacao: input.importacao } : {}), ...(input.fixo ? { fixo: input.fixo } : {}), ...(input.conta ? { conta: input.conta } : {}), ...(input.reembolsar && input.tipo === "despesa" ? { reembolsar: input.reembolsar } : {}), ...(input.unidade ? { unidade: input.unidade } : {}), ...(input.recurso ? { recurso: input.recurso } : {}), ...(input.natureza ? { natureza: input.natureza } : {}), registrado_em: agora(), ...(input.via ? { registrado_via: input.via } : {}), updated_at: new Date().toISOString(),
  };
  const titulo = `${input.tipo === "entrada" ? "Entrada" : "Despesa"}: ${input.descricao || input.categoria}`;
  fs.writeFileSync(path.join(dir, `${input.data}_${slugify(input.descricao || input.categoria) || "lancamento"}_${id.slice(5)}.md`), noteText(fm, `# ${titulo}`), { encoding: "utf-8", flag: "wx" });
  requestSync(vault());
  return id;
}

export function anularLancamento(id: string, por: string, quem = por) {
  const l = getLancamentos().find((x) => x.id === id);
  if (!l) throw new Error("Lançamento não encontrado");
  alterarLancamento(l, { anulado: true, anulado_por: por, anulado_em: today() }, quem, ["Anulou o lançamento"]);
}

/** Paid / received today: the entry joins the totals on its own date. */
export function quitarLancamento(id: string, por: string, quem = por) {
  const l = getLancamentos().find((x) => x.id === id);
  if (!l) throw new Error("Lançamento não encontrado");
  alterarLancamento(l, { pendente: false, quitado_por: por, quitado_em: today() }, quem, [l.tipo === "entrada" ? "Marcou como recebido" : "Marcou como pago"]);
}

/** Paid with someone's own money and not paid back yet: a real cost (in the totals on its date) that has not left the cash. */
export const aReembolsar = (l: Pick<Lancamento, "anulado" | "tipo"> & Partial<Pick<Lancamento, "reembolsar" | "reembolsado">>) => l.tipo === "despesa" && !!l.reembolsar && !l.reembolsado && !l.anulado;

/** The entry's business unit: its own, else its account's default, else "" (Geral). */
export const unidadeDe = (l: Pick<Lancamento, "unidade" | "conta">, contas: Pick<Conta, "id" | "unidade">[]) => l.unidade || contas.find((c) => c.id === l.conta)?.unidade || "";
/** Money that went through someone's own CPF account (fiscal exposure). */
export const emContaPessoal = (l: Pick<Lancamento, "conta">, contas: Pick<Conta, "id" | "titular">[]) => !!l.conta && contas.find((c) => c.id === l.conta)?.titular === "cpf";

/** Who can pay an expense with their own money: people in a team (no outside contacts). */
export const pessoasReembolso = () => getPessoas().filter((p) => !p.externo && !p.contato && p.equipes.length > 0).sort((a, b) => a.name.localeCompare(b.name, "pt"));

/** The person was paid back today; `conta` = the account the money left from ("" = keep the entry's own). */
export function reembolsarLancamento(id: string, conta: string, por: string, quem = por) {
  const l = getLancamentos().find((x) => x.id === id);
  if (!l || !aReembolsar(l)) throw new Error("Nada a reembolsar neste lançamento");
  const nomeP = getPessoas().find((p) => p.id === l.reembolsar)?.name.split(" (")[0] ?? l.reembolsar;
  const nomeC = conta ? getContas().find((c) => c.id === conta)?.nome ?? conta : "";
  alterarLancamento(l, { reembolsado: today(), reembolsado_por: por, ...(conta ? { conta } : {}) }, quem, [`Reembolsou ${nomeP}${nomeC ? ` (conta ${nomeC})` : ""}`]);
}

/** Frontmatter + lines on top of "## Alterações" ("- AAAA-MM-DD HH:MM · quem · texto"), in one write. */
export function alterarLancamento(l: Lancamento, items: Record<string, FmValue>, quem: string, linhas: string[]) {
  const full = path.join(vault(), l.file);
  let text = setFrontmatter(fs.readFileSync(full, "utf-8"), { ...items, updated_at: new Date().toISOString() });
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const novas = linhas.map((x) => `- ${agora()} · ${quem.replace(/ · /g, " ")} · ${x.replace(/\r?\n/g, " ")}`).join(nl);
  text = /^## Alterações[ \t]*\r?$/m.test(text) ? text.replace(/^## Alterações[ \t]*\r?$/m, (h) => `${h.replace(/\r$/, "")}${nl}${novas}`) : `${text.replace(/\s*$/, "")}${nl}${nl}## Alterações${nl}${novas}${nl}`;
  if (items.descricao !== undefined || items.tipo !== undefined) {
    const tipo = String(items.tipo ?? l.tipo), desc = String(items.descricao ?? l.descricao) || String(items.categoria ?? l.categoria);
    text = text.replace(/^# .*$/m, () => `# ${tipo === "entrada" ? "Entrada" : "Despesa"}: ${desc}`);
  }
  fs.writeFileSync(full, text, "utf-8");
  requestSync(vault());
}

// Accounts (bank, cash, Pix): one note each in Financeiro/Contas/ (lib/v2/contas.ts writes them; read here so the entry history shows names)
// titular: whose account it is — the Santuário (pj) or someone's own CPF (fiscal exposure, plano financas fase 3)
export type Conta = { id: string; file: string; nome: string; tipo: "banco" | "dinheiro" | "pix" | "outro"; saldoInicial: number; desde: string; ativa: boolean; titular: "pj" | "cpf"; titularPessoa: string; unidade: string };
export function getContas(): Conta[] {
  return readDir(path.join("Financeiro", "Contas")).map(({ fm, file }) => ({
    id: s(fm.id), file, nome: s(fm.nome), tipo: (["banco", "dinheiro", "pix"].includes(s(fm.tipo)) ? s(fm.tipo) : "outro") as Conta["tipo"],
    saldoInicial: Number(fm.saldo_inicial) || 0, desde: /^\d{4}-\d{2}-\d{2}$/.test(s(fm.desde)) ? s(fm.desde) : "2000-01-01", ativa: fm.ativa !== false,
    titular: (s(fm.titular) === "cpf" ? "cpf" : "pj") as Conta["titular"], titularPessoa: s(fm.titular_pessoa), unidade: s(fm.unidade),
  })).filter((c) => c.id).sort((a, b) => Number(b.ativa) - Number(a.ativa) || a.nome.localeCompare(b.nome));
}

const brlLog = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Edit: only the fields that changed are written; each one becomes "Campo: antes → depois" in the history. */
export function editarLancamento(id: string, novo: Pick<Lancamento, "data" | "tipo" | "valor" | "categoria" | "descricao" | "projeto" | "equipe" | "pendente" | "evento" | "participante" | "conta" | "reembolsar" | "unidade" | "recurso" | "natureza">, quem: string) {
  const l = getLancamentos().find((x) => x.id === id);
  if (!l || l.anulado) throw new Error("Lançamento não encontrado");
  const nomeProj = (p: string) => getProjetos().find((x) => x.id === p)?.nome ?? (p || "Geral");
  const nomeEq = (e: string) => getEquipes().find((x) => x.id === e)?.nome ?? (e || "Nenhuma");
  const campos: [keyof typeof novo, string, (v: never) => string][] = [
    ["tipo", "Tipo", (v: string) => (v === "entrada" ? "Entrada" : "Despesa")], ["data", "Data", (v: string) => v.split("-").reverse().join("/")],
    ["valor", "Valor", brlLog], ["categoria", "Categoria", String], ["descricao", "Descrição", (v: string) => v || "—"],
    ["evento", "Evento", (v: string) => v || "—"], ["participante", "Participante", (v: string) => v || "—"],
    ["pendente", "Situação", (v: boolean) => (v ? "pendente" : "pago")], ["projeto", "Projeto", nomeProj], ["equipe", "Equipe", nomeEq],
    ["conta", "Conta", (v: string) => getContas().find((c) => c.id === v)?.nome ?? (v || "—")],
    ["unidade", "Unidade", (v: string) => UNIDADES[v as Unidade] ?? (v || "Geral")], ["recurso", "Recurso com destino", (v: string) => v || "—"],
    ["natureza", "Natureza no resultado", (v: string) => ({ receita: "receita operacional", variavel: "custo variável", fixa: "despesa fixa", investimento: "investimento", nao_operacional: "não operacional" } as Record<string, string>)[v] ?? "da categoria"],
    ["reembolsar", "Pago com dinheiro de", (v: string) => getPessoas().find((p) => p.id === v)?.name.split(" (")[0] ?? (v || "Santuário")],
  ];
  const items: Record<string, FmValue> = {}, linhas: string[] = [];
  for (const [k, rot, fmt] of campos) {
    const antes = l[k], depois = k === "valor" ? Math.round((novo.valor) * 100) / 100 : novo[k];
    if (antes === depois) continue;
    items[k] = depois;
    linhas.push(`${rot}: ${fmt(antes as never)} → ${fmt(depois as never)}`);
  }
  if (linhas.length) alterarLancamento(l, items, quem, linhas);
  return linhas.length;
}

// ---------------------------------------------------------------- acervo (links to Drive folders/files)

export const ACERVO_TIPOS = ["fotos", "videos", "audios", "cursos", "documentos", "marca", "outros"] as const;
export type AcervoDados = { titulo: string; url: string; tipo: string; projeto: string; ano: string; descricao: string };
export type AcervoItem = AcervoDados & { id: string; file: string; adicionadoPor: string; adicionadoEm: string };

/** Items not removed ("arquivado" items stay in the vault, hidden here). Newest year first, then A–Z. */
export function getAcervo(): AcervoItem[] {
  return readDir("Acervo").filter(({ fm }) => fm.arquivado !== true)
    .map(({ fm, file }) => ({
      id: s(fm.id), file, titulo: s(fm.titulo), url: s(fm.url), tipo: s(fm.tipo) || "outros", projeto: s(fm.projeto), ano: s(fm.ano), descricao: s(fm.descricao),
      adicionadoPor: s(fm.adicionado_por), adicionadoEm: s(fm.adicionado_em) || s(fm.updated_at),
    }))
    .sort((a, b) => b.ano.localeCompare(a.ano) || a.titulo.localeCompare(b.titulo, "pt"));
}
/** Who may edit or remove an item: gestão, or whoever added it. */
export const podeEditarAcervo = (me: Me, i: AcervoItem) => me.gestao || (!!me.pessoa && i.adicionadoPor === me.pessoa.id);

export function createAcervo(input: AcervoDados, por: string) {
  const dir = path.join(vault(), "Acervo");
  fs.mkdirSync(dir, { recursive: true });
  const id = `acv_${Date.now().toString(36)}`, agora = new Date().toISOString();
  const fm: Record<string, FmValue> = { ...input, id, type: "acervo", adicionado_por: por, adicionado_em: agora, updated_at: agora };
  fs.writeFileSync(path.join(dir, `${slugify(input.titulo) || "item"}_${id.slice(4)}.md`), noteText(fm, `# ${input.titulo}\n\n${input.url}`), { encoding: "utf-8", flag: "wx" });
  requestSync(vault());
  return id;
}
export function updateAcervo(id: string, input: AcervoDados, por: string) {
  const i = getAcervo().find((x) => x.id === id);
  if (!i) throw new Error("Item não encontrado");
  updateNote(i.file, { ...input, editado_por: por });
}
/** "Remove" = hide from the index; the note stays in the vault (and in git history). */
export function arquivarAcervo(id: string, por: string) {
  const i = getAcervo().find((x) => x.id === id);
  if (!i) throw new Error("Item não encontrado");
  updateNote(i.file, { arquivado: true, arquivado_por: por, arquivado_em: new Date().toISOString() });
}

// ---------------------------------------------------------------- edits (tarefa, evento, objetivo)

export function updateTarefa(id: string, input: { title: string; equipe: string; area: string; projeto: string; objetivo: string; prazo: string; responsaveis: string[]; status: Status; recorrencia: string; priority?: string }, actor: string) {
  const t = getTarefas().find((x) => x.id === id);
  if (!t) throw new Error("Tarefa não encontrada");
  const pessoas = getPessoas();
  writeTarefa(vault(), t.file, actor, (d) => {
    // Status and date are rewritten only when they really change, so saving an untouched form
    // doesn't log "A Fazer → A fazer" or turn "5 de junio de 2026" into its ISO form for nothing.
    if (statusOf(String(d.fm.status ?? "")) !== input.status) d.fm.status = STATUS_RAW[input.status];
    if (normalizeDueDate(String(d.fm.prazo ?? "")) !== input.prazo) d.fm.prazo = input.prazo;
    if (input.priority && String(d.fm.priority ?? "").toLowerCase().replace("media", "média") !== input.priority) d.fm.priority = input.priority;
    Object.assign(d.fm, {
      title: input.title, equipe: input.equipe, area: input.area, projeto: input.projeto, objetivo: input.objetivo,
      responsaveis: input.responsaveis, recorrencia: input.recorrencia,
      // keep the v1 free-text owner in sync so the old kanban shows the same people
      responsible: input.responsaveis.map((r) => pessoas.find((p) => p.id === r)?.name ?? r).join(", "),
    });
  });
}

export function createEvento(input: { titulo: string; inicio: string; fim: string; status: string; equipe: string; hora?: string }) {
  const dir = path.join(vault(), "Eventos");
  const base = `${input.inicio || "sem_data"}_${slugify(input.titulo) || "evento"}`;
  const fm: Record<string, FmValue> = { id: `evt_${base}`, type: "evento", ...input, projeto: "santuario", updated_at: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, `${base}.md`), noteText(fm, `# ${input.titulo}`), { encoding: "utf-8", flag: "wx" });
  requestSync(vault());
}

export function updateEvento(id: string, input: { titulo: string; inicio: string; fim: string; status: string; equipe: string; hora?: string }) {
  const e = getEventos().find((x) => x.id === id);
  if (!e) throw new Error("Evento não encontrado");
  updateNote(e.file, input);
}

export function updateObjetivo(id: string, input: { equipe: string; apoio: string[] }) {
  const o = getObjetivos().find((x) => x.id === id);
  if (!o) throw new Error("Objetivo não encontrado");
  updateNote(o.file, { ...input, dono_confirmado: true });
}

// ---------------------------------------------------------------- task detail (T1)
// Attachments live in the vault: links in frontmatter `anexos`, files in Task_Workspace/<task id>/.
// ponytail: files ≤ 10 MB in git; move big ones to Drive when the vault repo grows (see Analisis_Tareas_v2 §4).

export const ANEXO_MAX_BYTES = 10 * 1024 * 1024;
export const ANEXO_TIPOS: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  heic: "image/heic", txt: "text/plain", md: "text/markdown", csv: "text/csv",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", opus: "audio/ogg",
};

export type Anexo = { id: string; tipo: "link" | "arquivo"; titulo: string; url: string; path: string; tamanho: number; por: string; em: string };

/** Accepts both the v2 shape and the v1 workspace shape ({id, nome, tipo, path}). */
function toAnexo(x: unknown, i: number): Anexo {
  const o = (x ?? {}) as Record<string, unknown>;
  const url = s(o.url) || (/^https?:\/\//.test(s(o.path)) ? s(o.path) : "");
  return {
    id: s(o.id) || `anexo_${i}`, tipo: url ? "link" : "arquivo", titulo: s(o.titulo) || s(o.nome) || url || path.basename(s(o.path)),
    url, path: url ? "" : s(o.path), tamanho: Number(o.tamanho) || 0, por: s(o.por), em: s(o.em),
  };
}

export const tarefaDir = (taskId: string) => path.join("Task_Workspace", taskId.replace(/[^a-zA-Z0-9_-]/g, "_"));

export function getTarefaDetalhe(id: string): { tarefa: Tarefa; doc: TarefaDoc; anexos: Anexo[] } | null {
  const tarefa = getTarefas().find((t) => t.id === id);
  if (!tarefa) return null;
  const doc = parseTarefa(fs.readFileSync(path.join(vault(), tarefa.file), "utf-8"));
  return { tarefa, doc, anexos: (Array.isArray(doc.fm.anexos) ? doc.fm.anexos : []).map(toAnexo) };
}

/** Adds steps to a task's checklist (the Pinu's "Dividir em passos", DS 10.5.1); steps already there are skipped. */
export function adicionarPassos(id: string, passos: string[], actor: string) {
  editarTarefa(id, actor, (d) => {
    for (const x of passos) if (x.trim() && !d.checklist.some((c) => c.texto === x.trim())) d.checklist.push({ feito: false, texto: x.trim() });
  }, [`adicionou ${passos.length} passo(s) ao checklist`]);
}

function editarTarefa(id: string, actor: string, mutate: (d: TarefaDoc) => void, extra: string[] = []) {
  const t = getTarefas().find((x) => x.id === id);
  if (!t) throw new Error("Tarefa não encontrada");
  return writeTarefa(vault(), t.file, actor, mutate, extra);
}

export const setDescricao = (id: string, texto: string, actor: string) =>
  editarTarefa(id, actor, (d) => { d.descricao = texto.trim(); });

export function editChecklist(id: string, actor: string, op: { tipo: "add"; texto: string } | { tipo: "toggle" | "remove"; idx: number }) {
  editarTarefa(id, actor, (d) => {
    const c: ChecklistItem[] = d.checklist;
    if (op.tipo === "add" && op.texto.trim() && !c.some((x) => x.texto === op.texto.trim())) c.push({ feito: false, texto: op.texto.trim() });
    if (op.tipo === "toggle" && c[op.idx]) c[op.idx].feito = !c[op.idx].feito;
    if (op.tipo === "remove" && c[op.idx]) c.splice(op.idx, 1);
  });
}

export const comentar = (id: string, texto: string, actor: string) =>
  editarTarefa(id, actor, () => {}, [`comentou “${texto.replace(/\s+/g, " ").trim().slice(0, 1000)}”`]);

const novoAnexoId = () => `anx_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const hoje = () => new Date().toISOString().slice(0, 10);

export function addLink(id: string, titulo: string, url: string, actor: string, por: string) {
  editarTarefa(id, actor, (d) => {
    d.fm.anexos = [...(Array.isArray(d.fm.anexos) ? d.fm.anexos : []), { id: novoAnexoId(), tipo: "link", titulo: titulo || url, url, por, em: hoje() }];
  });
}

/** Saves the file under Task_Workspace/<task id>/ (never overwrites) and lists it in the note. */
export function addArquivo(id: string, file: { nome: string; bytes: Buffer }, actor: string, por: string) {
  const ext = file.nome.split(".").pop()?.toLowerCase() ?? "";
  if (!ANEXO_TIPOS[ext]) throw new Error(`Tipo de arquivo não permitido: .${ext}`);
  if (file.bytes.length > ANEXO_MAX_BYTES) throw new Error("Arquivo maior que 10 MB");
  const dirRel = tarefaDir(id);
  fs.mkdirSync(path.join(vault(), dirRel), { recursive: true });
  const base = slugify(file.nome.replace(/\.[^.]+$/, "")) || "arquivo";
  let nome = `${base}.${ext}`;
  for (let i = 2; fs.existsSync(path.join(vault(), dirRel, nome)); i++) nome = `${base}_${i}.${ext}`;
  fs.writeFileSync(path.join(vault(), dirRel, nome), file.bytes);
  const rel = path.join(dirRel, nome).split(path.sep).join("/");
  editarTarefa(id, actor, (d) => {
    d.fm.anexos = [...(Array.isArray(d.fm.anexos) ? d.fm.anexos : []), {
      id: novoAnexoId(), tipo: "arquivo", titulo: file.nome, path: rel, tamanho: file.bytes.length, por, em: hoje(),
    }];
  });
  return rel;
}

/** Removes an attachment from the note; a file of this task is deleted too (the vault git history keeps it). */
export function removeAnexo(id: string, anexoId: string, actor: string) {
  const det = getTarefaDetalhe(id);
  const a = det?.anexos.find((x) => x.id === anexoId);
  if (!det || !a) return;
  editarTarefa(id, actor, (d) => {
    d.fm.anexos = (Array.isArray(d.fm.anexos) ? d.fm.anexos : []).filter((x, i) => toAnexo(x, i).id !== anexoId);
  });
  const own = path.resolve(vault(), tarefaDir(id));
  const abs = a.path ? path.resolve(vault(), a.path) : "";
  if (abs && abs.startsWith(own + path.sep) && fs.existsSync(abs)) fs.unlinkSync(abs);
}

/** Absolute path of a file attached to this task, or null (only files inside the task's own folder are served). */
export function arquivoDaTarefa(id: string, nome: string): { abs: string; tipo: string } | null {
  const own = path.resolve(vault(), tarefaDir(id));
  const abs = path.resolve(own, nome);
  if (!abs.startsWith(own + path.sep) || !fs.existsSync(abs)) return null;
  return { abs, tipo: ANEXO_TIPOS[nome.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream" };
}

/** Applies the parts of an AI suggestion a person ticked, in one write; the log says it came from the AI. */
export function aplicarSugestao(id: string, actor: string, sug: {
  descricao: string | null; adicionar: string[]; concluir: string[]; status: Status | null; prazo: string | null; proximo: string | null; origem: string;
}) {
  const extra = [`aplicou sugestão da IA (${sug.origem})`];
  if (sug.proximo) extra.push(`comentou “Próximo passo (IA): ${sug.proximo.replace(/\s+/g, " ").slice(0, 800)}”`);
  editarTarefa(id, actor, (d) => {
    if (sug.descricao != null) d.descricao = sug.descricao.trim();
    for (const texto of sug.adicionar) if (texto.trim() && !d.checklist.some((c) => c.texto === texto.trim())) d.checklist.push({ feito: false, texto: texto.trim() });
    for (const c of d.checklist) if (sug.concluir.includes(c.texto)) c.feito = true;
    if (sug.status) d.fm.status = STATUS_RAW[sug.status];
    if (sug.prazo) d.fm.prazo = sug.prazo;
  }, extra);
}

export function setEquipeAvisos(equipeId: string, avisos: boolean) {
  const note = readDir("Equipes").find(({ fm }) => s(fm.id) === equipeId);
  if (!note) throw new Error("Equipe não encontrada");
  updateNote(note.file, { avisos });
}

export function setAvisosPessoa(pessoaId: string, ligado: boolean) {
  const note = readDir("Miembros").find(({ fm, file }) => (s(fm.id) || path.basename(file, ".md")) === pessoaId);
  if (!note) throw new Error("Pessoa não encontrada");
  updateNote(note.file, { avisos_whatsapp: ligado });
}

// ---------------------------------------------------------------- Hoje: news

export type Novidade = { tarefaId: string; titulo: string; quando: string; quem: string; oque: string };

/**
 * What other people (and Hermes) did lately on the tasks I'm responsible for, plus comments that
 * @mention me anywhere. Read from each task's "## Atividade" log; newest first.
 */
export function novidadesPara(me: Me, dias = 7, max = 12): Novidade[] {
  const p = me.pessoa;
  if (!p) return [];
  const primeiro = (n: string) => n.split(/[\s(]/)[0].toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const eu = primeiro(p.name);
  const mencao = new RegExp(`@(${eu}|${p.id})\\b`, "i");
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);
  const out: Novidade[] = [];
  for (const { fm, body } of readDir(path.join("Productivity", "Tarefas"))) {
    const minha = arr(fm.responsaveis).includes(p.id);
    const log = body.match(/## Atividade\r?\n([\s\S]*?)(?=\r?\n## |$)/)?.[1] ?? "";
    for (const l of log.split(/\r?\n/)) {
      const m = l.match(/^- (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · ([^·]+) · (.+)$/);
      if (!m || m[1] < desde) continue;
      const quem = m[3].trim();
      // my own changes, the format migration and old v1 automations aren't news
      if (primeiro(quem) === eu || /^migra/i.test(quem) || /\bv1\b/i.test(quem)) continue;
      if (!minha && !mencao.test(m[4].normalize("NFD").replace(/\p{M}/gu, ""))) continue; // "@Jordão" matches "jordao"
      out.push({ tarefaId: s(fm.id), titulo: s(fm.title), quando: `${m[1]} ${m[2]}`, quem, oque: m[4].replace(/\s+/g, " ").slice(0, 240) });
    }
  }
  return out.sort((a, b) => b.quando.localeCompare(a.quando)).slice(0, max);
}

/**
 * "Esperando você": open tasks where someone else commented — mentioning me (@nome) or on a task of mine — and I
 * haven't written anything in that task since. One entry per task (the newest such comment), last `dias` days.
 * Knowledge notes ("🧠 …") aren't questions and don't count.
 */
export function esperandoPor(me: Me, dias = 14): Novidade[] {
  const p = me.pessoa;
  if (!p) return [];
  const primeiro = (n: string) => n.split(/[\s(]/)[0].toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const eu = primeiro(p.name);
  const mencao = new RegExp(`@(${eu}|${p.id})\\b`, "i");
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);
  const abertas = new Set(getTarefas().filter((t) => t.status !== "done").map((t) => t.id));
  const out: Novidade[] = [];
  for (const { fm, body } of readDir(path.join("Productivity", "Tarefas"))) {
    if (!abertas.has(s(fm.id))) continue;
    const minha = arr(fm.responsaveis).includes(p.id);
    const log = body.match(/## Atividade\r?\n([\s\S]*?)(?=\r?\n## |$)/)?.[1] ?? "";
    for (const l of log.split(/\r?\n/)) { // newest first
      const m = l.match(/^- (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · ([^·]+) · (.+)$/);
      if (!m) continue;
      if (m[1] < desde || primeiro(m[3].trim()) === eu) break; // too old, or I already acted after it
      const texto = m[4].normalize("NFD").replace(/\p{M}/gu, "");
      if (!/^comentou/.test(m[4]) || /^comentou “🧠/.test(m[4])) continue;
      if (!minha && !mencao.test(texto)) continue;
      out.push({ tarefaId: s(fm.id), titulo: s(fm.title), quando: `${m[1]} ${m[2]}`, quem: m[3].trim(), oque: m[4].replace(/\s+/g, " ").slice(0, 240) });
      break;
    }
  }
  return out.sort((a, b) => b.quando.localeCompare(a.quando));
}

// ---------------------------------------------------------------- last use (Participação)
// .jobs/acessos.json: person → last day they opened the app. Written at most once a day per person.

const ACESSOS = () => path.join(vault(), ".jobs", "acessos.json");
const vistosHoje = new Map<string, string>();

export function getAcessos(): Record<string, string> {
  try { return JSON.parse(fs.readFileSync(ACESSOS(), "utf-8")); } catch { return {}; }
}

export function registrarAcesso(pessoaId: string) {
  const dia = today();
  if (vistosHoje.get(pessoaId) === dia) return;
  vistosHoje.set(pessoaId, dia);
  try {
    const a = getAcessos();
    if (a[pessoaId] === dia) return;
    a[pessoaId] = dia;
    fs.mkdirSync(path.dirname(ACESSOS()), { recursive: true });
    fs.writeFileSync(ACESSOS(), JSON.stringify(a), "utf-8");
  } catch { /* never block a page for this */ }
}

/** Partial change through the single writer (bulk actions, load balancing): only the fields given are touched. */
export function mudarTarefa(id: string, campos: { responsaveis?: string[]; prazo?: string; status?: Status; priority?: string; equipe?: string; projeto?: string; objetivo?: string }, actor: string) {
  const t = getTarefas().find((x) => x.id === id);
  if (!t) throw new Error("Tarefa não encontrada");
  const pessoas = getPessoas();
  writeTarefa(vault(), t.file, actor, (d) => {
    if (campos.status && statusOf(String(d.fm.status ?? "")) !== campos.status) d.fm.status = STATUS_RAW[campos.status];
    if (campos.prazo !== undefined) d.fm.prazo = campos.prazo;
    if (campos.priority && String(d.fm.priority ?? "").toLowerCase() !== campos.priority) d.fm.priority = campos.priority;
    if (campos.equipe) { d.fm.equipe = campos.equipe; if (campos.equipe !== t.equipe) d.fm.area = ""; }
    if (campos.objetivo !== undefined && campos.objetivo !== t.objetivo) d.fm.objetivo = campos.objetivo;
    if (campos.projeto !== undefined && campos.projeto !== t.projeto) {
      d.fm.projeto = campos.projeto;
      d.fm.project = getProjetos().find((p) => p.id === campos.projeto)?.nome ?? "Geral"; // v1 kanban shows this name
    }
    if (campos.responsaveis) {
      d.fm.responsaveis = campos.responsaveis;
      d.fm.responsible = campos.responsaveis.map((r) => pessoas.find((p) => p.id === r)?.name ?? r).join(", ");
    }
  });
}
