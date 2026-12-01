import { currentUser } from "@/lib/v2/data";
import { podeFinancas } from "@/lib/v2/funcoes";
import { VERSAO_SKILLS, skillsParaApps } from "@/lib/v2/skillsIA";
import { pastaSkill, skillMd, zip } from "@/lib/v2/skillsArquivo";

// Conexões → Skills: the official skills as a .zip to upload in Gemini or Claude (DS 10.27).
// ?id=<skill> = one skill (Claude uploads one .zip per skill); no id = all of them, one folder each (Gemini: upload each folder).
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return new Response("Entre no Nipëi para baixar as skills.", { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  const todas = skillsParaApps(me.gestao && podeFinancas(me));
  const escolhidas = id ? todas.filter((s) => s.id === id) : todas;
  if (!escolhidas.length) return new Response("Skill não encontrada.", { status: 404 });
  const versao = VERSAO_SKILLS.split(" ")[0];
  const nome = id ? `${pastaSkill(escolhidas[0])}.zip` : `nipei-skills-${versao}.zip`;
  const corpo = zip(escolhidas.map((s) => ({ caminho: `${pastaSkill(s)}/SKILL.md`, conteudo: skillMd(s) })));
  return new Response(new Uint8Array(corpo), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${nome}"`, "Cache-Control": "no-store" },
  });
}
