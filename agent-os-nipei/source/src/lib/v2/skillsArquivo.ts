// The skills as files to upload instead of copy/paste (Agent Skills format, read by Gemini and Claude):
// a folder named in kebab-case with a SKILL.md (YAML front matter: name + description, then the instructions).
// Gemini: Skills → Create → Upload skill → pick the unzipped folder. Claude: Skills → Upload → the .zip of one skill.
import { crc32 } from "node:zlib";
import { writeFileSync } from "node:fs";
import { SKILLS_IA, VERSAO_SKILLS, type SkillIA } from "./skillsIA";

const semAcento = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "");
/** "Nipëi · Meu dia" → "nipei-meu-dia" (the name Gemini and Claude ask for: kebab-case, ≤ 64). */
export const pastaSkill = (s: Pick<SkillIA, "nome">) =>
  `nipei-${semAcento(s.nome.replace(/^Nip[ëe]i\s*·\s*/i, "")).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`.slice(0, 64);

const yaml = (x: string) => JSON.stringify(x.replace(/\s+/g, " ").trim()); // a JSON string is a valid YAML double-quoted scalar

export function skillMd(s: SkillIA): string {
  return `---
name: ${pastaSkill(s)}
description: ${yaml(s.quando.slice(0, 1000))}
---

# ${s.nome}

Skill oficial do Nipëi OS (${VERSAO_SKILLS}). Precisa da app Nipëi OS conectada (https://os.nipeihu.app/mcp).

${s.texto}
`;
}

/** A plain ZIP (stored, no compression: the files are a few KB) — enough for Gemini, Claude and any unzip tool. */
export function zip(arquivos: { caminho: string; conteudo: string }[]): Buffer {
  const partes: Buffer[] = [], centrais: Buffer[] = [];
  let pos = 0;
  for (const a of arquivos) {
    const nome = Buffer.from(a.caminho, "utf8"), dados = Buffer.from(a.conteudo, "utf8"), crc = crc32(dados);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dados.length, 18); local.writeUInt32LE(dados.length, 22); local.writeUInt16LE(nome.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10); central.writeUInt32LE(0, 12); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dados.length, 20); central.writeUInt32LE(dados.length, 24); central.writeUInt16LE(nome.length, 28);
    central.writeUInt32LE(pos, 42);
    centrais.push(central, nome);
    partes.push(local, nome, dados);
    pos += 30 + nome.length + dados.length;
  }
  const dir = Buffer.concat(centrais), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, fim]);
}

// self-check: npx tsx src/lib/v2/skillsArquivo.ts [saida.zip]
if (typeof process !== "undefined" && process.argv[1]?.replace(/\\/g, "/").endsWith("lib/v2/skillsArquivo.ts")) {
  const nomes = SKILLS_IA.map(pastaSkill);
  if (new Set(nomes).size !== nomes.length) throw new Error(`pastas repetidas: ${nomes}`);
  if (!nomes.every((n) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(n))) throw new Error(`nome fora de kebab-case: ${nomes}`);
  if (pastaSkill({ nome: "Nipëi · Organizar minha semana" }) !== "nipei-organizar-minha-semana") throw new Error("pastaSkill");
  const md = skillMd(SKILLS_IA[0]);
  if (!md.startsWith("---\nname: nipei-") || !/\ndescription: ".+"\n---\n/.test(md)) throw new Error(md.slice(0, 200));
  const z = zip(SKILLS_IA.map((s) => ({ caminho: `${pastaSkill(s)}/SKILL.md`, conteudo: skillMd(s) })));
  if (z.readUInt32LE(z.length - 22) !== 0x06054b50) throw new Error("zip sem fim");
  if (process.argv[2]) writeFileSync(process.argv[2], z);
  console.log(`skillsArquivo: ok (${nomes.length} pastas: ${nomes.join(", ")})`);
}
