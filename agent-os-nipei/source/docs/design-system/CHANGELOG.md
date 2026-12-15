# Design system — CHANGELOG

Mudanças na implementação do design system (`DESIGN-SYSTEM.md`) na v2 do Nipëi OS. Decisões de desenho ficam em `DECISOES.md`.

## 2026-12-15 — Hoje: serviço com problema (só admin, 10.5.1)

Logo abaixo da saudação, para quem está em `NIPEI_ADMINS`, um `Aviso estado="erro"` com cada verificação da Saúde em erro (nome, resumo e "desde"), a explicação de que só o admin vê e some sozinho, e "Abrir Saúde" (`/controle?m=saude`). Antes o único alerta ia pelo WhatsApp do Nipëi — que não chega quando o WhatsApp é o que caiu (27/11). Dados: `problemas.json` gravado por `vigiarSaude` a cada 10 min (`problemasAtuais()` em `lib/v2/alertas.ts`), mantendo o "desde" enquanto o erro continua.

## 2026-12-15 — Pinu: ajuda da plataforma, reunião fixa e Missão sem erro

Sem mudança visual. O Pinu e os apps de IA ganharam a ferramenta `como_usar` (`lib/v2/ajudaNipei.ts`: um texto curto por tela — entrar, perfil, conexões, Hoje/Radar, registro do que foi feito, tarefas, agenda, equipes, projetos, Conhecimento, Acervo, Pinu/WhatsApp, Finanças — escolhido pelas palavras da pergunta), porque perguntas como "onde fica registrado o que fiz hoje?" ficavam sem resposta. A ferramenta `equipe` passou a dizer a reunião fixa (ou que não há). `missao_semana` sem missão ativa responde normalmente em vez de erro. Set de teste: 39/39.

## 2026-12-15 — Atualizações do projeto: texto longo, editar e excluir (10.21)

Pedido da equipe (Projeto "Modificações no OS"). O campo de nova atualização virou `Campo tipo="area"` com até 4.000 caracteres (antes 500, numa linha só) e as quebras de linha são mantidas. Cada atualização na `LinhaDoTempo` ganha `acoes`: **Editar** (`<details>` com o texto num `Campo` área + Salvar) e **Excluir** (`ConfirmarBotao`), para o autor (também quando escreveu pelo Pinu ou por um app de IA) e para a gestão. Nada muda se a linha foi alterada por outra pessoa enquanto se editava. O Pinu (`nota_projeto`) também aceita 4.000 caracteres.

## 2026-12-01 — Skills para baixar (10.27)

Conexões → Skills: "Baixar todas (.zip)" no topo e "Baixar esta skill (.zip)" dentro de cada uma (`Botao download`), além do Copiar. Cada skill vira uma pasta `nipei-<nome>/SKILL.md` no formato de Agent Skills (front matter `name` em kebab-case + `description`), que o Gemini (Upload skill → pasta) e o Claude (Upload skill → .zip) aceitam. Rota `/conectar/skills` (`?id=` = uma), só com sessão; o zip é gerado na hora (`lib/v2/skillsArquivo.ts`, sem dependência nova).

## 2026-11-25 — Preparação para apresentar à Equipe 1

- **Primeiros passos** (Hoje): +3 passos marcados sozinhos — Conectar sua conta Google, Conectar seu Gemini, Claude ou ChatGPT (app MCP conectado ou chave própria; leva a `/conectar`) e Fazer uma pergunta ao Pinu (quem tem o assistente; `/hoje?pinu=1` abre o painel).
- **Conexões**: aviso antes de "Conectar conta Google" sobre a tela "O Google não verificou este app" (Avançado → Ir para os.nipeihu.app); "Nunca: … nem seus e-mails" virou "E-mails só se você ativar o Gmail".
- **Finanças pelo Pinu/MCP** (`financas_resumo`, `registrar_lancamento`, atalho Finanças) também obedecem a função "financas" por pessoa do Painel, não só a gestão.
- Editar tarefa: "v1: <nome>" virou "Responsável no registro antigo (escolha abaixo):".
- **Teste real das exportações e skills (Ashuan, 25/11)**: Docs da visão, Sheets de Finanças, Docs do relatório e as skills no Gemini funcionaram. Corrigido: **Slides** dava 400 (ids de objeto com menos de 5 caracteres; a capa em branco agora sai no fim do lote). Equipe: a reunião era só um ícone de calendário; virou o botão "Reunião e ata", e o bloco do formulário se chama "Registrar a ata". **Material do Santuário** (skill v7): o dossiê começa pelos fatos confirmados, as notas "Sobre" das equipes vão ao fim como rascunho, o guia de marca só leva cores, fontes e logo (o guia do site trazia componentes e regras de CSS), e a skill pede texto reescrito, paleta e fontes do guia em cada slide, uma ideia por slide e Canvas no Gemini.

## 2026-11-24 — Radar: responder o e-mail conclui a tarefa (10.29)

Enviar (não rascunho) a resposta no fio do e-mail de uma tarefa conclui as tarefas abertas daquele e-mail que a pessoa pode editar; o cartão de proposta diz "conclui …" antes do Confirmar. Antes o e-mail saía e a tarefa ficava aberta. No Radar, confirmar uma proposta que conclui a tarefa do cartão (resposta do e-mail ou `mudar_status`) marca o cartão como feito e segue (evento "concluiu · pinu").

## 2026-11-24 — Pinu como base de Equipes, fase 2 (10.13.1)

- `/equipes/[id]`: "Responder com o Pinu" (Pedidos), "Reprogramar com o Pinu" e "Repartir as sem dono" (Tarefas), "Mensagem com o Pinu" (Membros); `/equipes/[id]/reuniao`: "Escrever a ata com o Pinu". Textos `t.eqp`. Hoje/Tarefas: `key` nos filhos do `acaoDireita` do campo rápido (aviso do React).

## 2026-11-24 — Radar: origem no cartão e resposta no fio do e-mail (10.29)

- `criar_tarefa` aceita `email` (id lido com `gmail_ler`) → tarefa com `canal: gmail` e `email_id` (`Tarefa.emailId`); `contextoPagina` da tarefa diz ao Pinu de que e-mail ela veio. Radar: linha de origem (ícone + texto) e "Redigir resposta" primeiro quando há e-mail (`sugestoesPinu` com `email`).

## 2026-11-24 — Radar: medição e canal das tarefas (10.29)

- Eventos `radar` (`radarEventoAction`, lista fechada de ações) e módulo do Painel "Radar" (`controle/modulos/Radar.tsx`). Tarefas novas gravam `canal` (`canalDoAutor` em `lib/tarefaNote.ts` + valor explícito em reunião, procedimento, diagnóstico, Conhecimento, repetição e gmail); `Tarefa.canal`.

## 2026-11-24 — Radar: Pinu no cartão e estado do Hermes (10.29)

- `components/v2/PinuNoCartao.tsx`: pergunta (chips, campo, ditado do aparelho) → `assistenteAction` com a página da tarefa → resposta + propostas no cartão (`decidirTodasAction`), "Continuar no Pinu". Bloco Hermes: `estadoTrabalho` (`lib/v2/trabalhos.ts`) + `estadoTrabalhoAction`/`fazerPorMimRadarAction`, sondagem de 5 s; prompt do Hermes com "# Preciso de informação".

## 2026-11-24 — Radar: ajustes do teste (10.29)

- Entrada = pílula de 56 px com círculo de varredura (`.radar-varredura` em `globals.css`); selo 56/64 px; Chip de foco no cartão; barra de baixo = sugestões + campo + Adiar + Concluir (título vira link; "Abrir tarefa" no ⋯); cartões vizinhos menores/apagados e ✓ animado; cartão final com contagem, pontos em sequência, resumo da passada, "Faltam N" e "Planejar amanhã com o Pinu". Painel do Pinu: Chip "Sobre: <tarefa>" no campo (`assunto` no evento). `ordem.ts`: empate pelo id.

## 2026-11-24 — Radar, fase 2 (10.29)

- Cartão: 2 Chips do Pinu por regras (`lib/v2/sugestoesPinu.ts`, autoteste) + campo "Diga o que fazer" com microfone; ⋯ com Fazer por mim; Badge "A IA está fazendo". Evento `nipei:assistente` aceita `pagina` (o painel usa essa página até fechar) e o painel avisa `nipei:assistente-fechou` ao fechar (o Radar volta ao mesmo cartão).

## 2026-11-24 — Radar em Hoje, fase 1 (9.20, 10.29)

- `components/ds/Historias.tsx` (tela cheia em cartões: segmentos, scroll-snap, teclado, foco preso) e `components/v2/Radar.tsx` (cartões das minhas tarefas: concluir com fila offline, adiar, passos, ⋯; cartão final com as feitas hoje e a semana). Hoje: Chip "Radar · N" abaixo do Pinu; `semanaFeitas` (concluídas por dia da semana).

## 2026-11-23 — Anexos da tarefa → Conhecimento

- Ficha da tarefa: "Enviar ao Conhecimento" (ícone) em cada anexo de arquivo legível (`tarefaAnexoConhecimentoAction`: fonte de arquivo do canal tarefa, uma por anexo; já enviado = link para a fonte).

## 2026-11-23 — Pinu como base de Equipes, fase 1 (10.13.1)

- `/equipes/[id]`: `CampoPinu` com Como vai a equipe? / Preparar a reunião / Repartir a carga (gestão ou coordenação) / Pedir algo à equipe (quem é de fora). Ferramentas `carga_equipe` e `pauta_reuniao`; skills `equipe`, `reuniao`, `carga` (`VERSAO_SKILLS` v6). O evento `nipei:assistente` aceita `atalho` + `texto` (a mensagem com o nome da equipe, seguindo os passos do atalho).

## 2026-11-23 — Pinu como base de Tarefas (10.6.1)

- Tarefas: `CampoPinu` com Ordenar prioridades (skill `prioridades`), Repartir as sem dono (gestão/coordenação), Anotar tarefas; Chips do Pinu nas Atrasadas e Sem data; `acoesPinuTarefa` (ui.tsx) no ⋯ das linhas editáveis (Hoje passa a usar o mesmo helper); `DitarPinu` no campo rápido. `VERSAO_SKILLS` v5.

## 2026-11-23 — Pinu como base da Agenda (10.6)

- `CampoPinuHoje` virou `CampoPinu` (os atalhos vêm de cada página). Agenda: bloco do Pinu com Organizar minha semana / Achar um horário / Anotar compromissos; "Reprogramar com o Pinu" nas atrasadas; "Organizar este dia" na vista Dia. Skill `semana` (`VERSAO_SKILLS` v4).

## 2026-11-22 — Pinu como base de Hoje, fase 3 (10.5.1)

- Resumo do dia em Hoje (`resumoDiaAction` → `lib/v2/resumoDia.ts`, um por pessoa e dia; Chip "Resumo do dia" com "Resumindo…"; bloco com "Atualizar"). "Planejar amanhã" a partir das 17 h ou com o dia fechado (skill `amanha`, `definir_foco` com `dia`). `VERSAO_SKILLS` v3.

## 2026-11-22 — Pinu como base de Hoje, fase 2 (10.5.1, 9.19)

- `MenuAcoes`: item com `pinu` abre o Pinu. `TaskRow acoesExtra`; em Hoje, nas minhas tarefas: Dividir em passos / Escrever mensagem / Pedir ao Pinu…. Ferramenta `adicionar_passos` (checklist; `adicionarPassos` em `data.ts`). Microfone no campo rápido de Agora (`DitarPinu`) → Pinu ouvindo com prefixo "Anote: ".

## 2026-11-22 — Pinu como base de Hoje, fase 1 (10.5.1)

- Refeito: o campo e os atalhos viram um só Cartão `pinu` no celular (orbe + campo + divisor + atalhos neutros com ícone numa linha que rola); no computador, só a linha de atalhos. `PedirPinu` aceita `icone` (Chip neutro).

- Hoje: `CampoPinuHoje` (campo + microfone + atalhos Anotar / Planejar meu dia / Meu dia) abaixo da saudação; Chip "Resolver com o Pinu" no fim de cada grupo de pendências (`PedirPinu`). O evento `nipei:assistente` aceita `atalho` e `preencher`. Skill nova "Planejar meu dia" (`VERSAO_SKILLS` v2) e ferramenta `definir_foco` (proposta; no MCP executa sem rascunho, é só da pessoa).

## 2026-11-22 — Atalhos (skills) no Pinu (10.11)

- `skillsIA.ts` separa `passos` (o que o Pinu segue) do texto para apps externos e ganha `curto`, `icone`, `dica`; o layout passa os atalhos permitidos (Finanças só gestão) ao `AssistenteGlobal`: seção "Atalhos" no início, menu "Atalhos" no campo, Chip do atalho ativo; `assistenteAction` recebe `skill` e `conversar` acrescenta os passos ao sistema; o balão mostra o atalho.

## 2026-11-22 — Captura rápida no Pinu (10.11)

- Regra de captura no prompt do assistente (tarefa / Google Agenda / Agenda), limite de 15 propostas por resposta, `decidirTodasAction` (confirmar ou cancelar todas numa chamada), ícone do tipo em cada item do cartão e a linha "Anotar várias coisas de uma vez" no início do Pinu.

## 2026-11-22 — Conversa do Pinu mais limpa (10.11, 9.7)

- Respostas do Pinu sem balão, na largura toda (recuadas sob o mini-anel); ações completas só na última resposta (gerar outra, útil, não ajudou, ⋯ com ouvir/copiar/editar a pergunta), nas anteriores só ⋯; proposta cancelada riscada com o novo `BadgeEstado estado="cancelada"`.

## 2026-11-22 — Anexar foto ou arquivo no Pinu (10.11)

- `AssistenteGlobal`: botão anexar no campo, prévia com miniatura/nome e ×, anexo no balão. `assistenteAction(texto, pagina, form)` → `lib/v2/pinuAnexo.ts` (bytes conferidos, 10 MB, 24 h, autoteste) → `conversar(…, anexo)` manda imagem/PDF/texto ao modelo; `guardar_conhecimento` aceita `anexo: true` (fonte de arquivo); recibo com `registrar_lancamento` fica como comprovante.

## 2026-11-22 — Pinu: passos ao vivo e útil / não ajudou (10.11)

- `AssistenteGlobal`: "Pensando" mostra o passo atual e os feitos (consulta `/api/assistente/passos` a cada 0,7 s; `lib/v2/pinuPassos.ts` guarda em memória os passos de `conversar(…, onPasso)`); botões útil / não ajudou em cada resposta (`avaliarRespostaAction`, evento "avaliou o Pinu"). Painel → Sugestões do Pinu ganhou "Conversas com o Pinu" (respostas, avaliadas, úteis, as que não ajudaram com o que consultou).
- Ícones `gostei` e `nao-gostei` (50 funcionais).

## 2026-11-22 — "+" em acento, menu de criar e semana sem rolagem (9.19, 10.5)

- `MenuAcoes gatilho="criar"`: botão em acento com anel do fundo e sombra; menu com fundo escurecido/desfocado, título "Criar", itens de 52 px com ícone em quadrado e entrada suave (`starting:`). Vale em todas as telas com o "+" (Hoje, Agenda, Tarefas…).
- Hoje: faixa da semana em grade de 7 colunas também no celular (dia em cima, número, pontos); ícones `informacao` (Conhecimento) e `pasta` (Acervo) no menu.

## 2026-11-22 — Hoje mais limpo (10.5.1)

- Pendências numa linha de resumo (4+) que abre os grupos; até 3 direto. Foco sugerido dentro da aba Agora quando ela está vazia. Sem "Nada pendente para hoje." no topo, sem emoji no estado vazio, aba Novidades só via sino/Chip, "+" sem "Nova tarefa". Só `app/(v2)/hoje/page.tsx` e `i18n.ts`.
- Faixa da semana sempre fina (pontos acento/azul/cinza no lugar dos anéis). Ações rápidas da linha de tarefa (foco, prazo) no computador só com hover/foco (`acoes-hover` em `globals.css`, usado por `LinhaTarefa` com `extraSoComputador`).
- Detalhes: a seta do resumo de pendências gira ao abrir; "1 alerta" no singular.

## 2026-11-17 — Skills para o app de IA em Conexões (10.27, v2.119)

- Cartão novo em Conexões com as skills oficiais (Material do Santuário, Ata de reunião, Guardar no Conhecimento, Meu dia, Mensagens, Perguntar à base; Finanças só gestão), cada uma com Nome, Quando usar e Instruções para copiar. Texto em `lib/v2/skillsIA.ts` (versionado).

## 2026-11-16 — Público ou interno nos fatos (10.28, v2.116)

- `/conhecimento/publico`: triagem em lote de visibilidade (público/interno) e uso de cada fato confirmado, pré-selecionada pelo Pinu; atalho no Mapa do Conhecimento.

## 2026-11-16 — Apps de IA: guia de conexão, /conectar e painel (10.27, v2.114)

- Conexões: o cartão dos apps de IA ganhou um passo a passo recolhível por app (Claude, Gemini, ChatGPT) com o plano necessário e exemplos de pedidos; `/conectar` leva qualquer membro direto a ele.
- Painel de controle: módulo "Apps de IA" (conexões, uso, mudanças, rascunhos, ferramentas, quem falta e convite para copiar).

## 2026-11-16 — Sem a v1: código e CSS (v2.112)

- A v1 "Mission Control" saiu do código (páginas, ~300 rotas de API, ~90 libs, Shell/Sidebar, contextos, 10 dependências). O layout raiz renderiza só a v2.
- `globals.css`: de 799 para ~200 linhas. Saíram o tema v1 (variáveis `--bg-deep/--cream`, Manrope/JetBrains, fundo de pontos `body::before`, `main, header, nav { z-index: 2 }`, títulos e `code` globais, barras de rolagem verdes, ~70 classes como `eyebrow`, `panel`, `pill`, `cmdk-*`, `chat-md`) e os resets `.v2` que só existiam para desfazê-lo. Ficam a base `.v2`, `code` sem monospace (regra 11), a citação do `Md`, a rolagem lateral sem barra e `.lote-caixa`. O menu lateral (`Nav.tsx`) ganhou `z-30` na própria classe (antes vinha do override). Conferido a 390 e 1280 px, escuro e claro, com menus ⋯, "+", Pinu e barra de baixo por cima do conteúdo.

## 2026-11-16 — 14 ícones novos (7)

- `design-assets/icones/funcionais/`: quadro, grade, semana, mes, copiar, ver, ocultar, sem-conexao, documento, planilha, apresentacao, video, audio, pasta → `npm run icones` (48 funcionais).
- Provisórios trocados: Tarefas (abas Quadro e vista Grade), Agenda (abas Semana e Mês), Acervo (tipos vídeo, áudio, documentos, outros = pasta), Exportar para o Google (Doc, Slides, Sheets), Login (ver/ocultar senha), aviso sem conexão, CopiarBotao, Relatório do mês em Finanças. Restam os TODO de `marca` (Acervo) e `carteira` (Contas).

## 2026-11-16 — Rascunho do Sobre da equipe com o Pinu (10.13)

- `/equipes/[id]/sobre` usa `components/v2/SobreEquipeForm.tsx` (cliente, campos controlados): Botão tonal "Rascunho com o Pinu" (`gerar-outra`) + linha `meta` de aviso; `rascunhoSobreAction` (coordenação ou gestão) → `lib/v2/rascunhoSobre.ts` (`rascunhoSobre`: temas, áreas, outras equipes, tarefas abertas e feitas em 120 dias, pedidos recebidos, fatos confirmados da equipe e o já escrito; `limparRascunho` puro, autoteste `npx tsx src/lib/v2/rascunhoSobre.ts`). Preenche os campos; só "Salvar" grava. Limite diário da IA das tarefas.

## 2026-11-16 — Medir as sugestões do Pinu (10.14, 10.26)

- Eventos `sugestão do Pinu` ("tarefa|pedido · mostrou | outra | usou | criou · manteve N/M · mudou …"): `sugerirTarefaAction`/`sugerirPedidoAction` registram mostrou/outra; ✓ chama `usouSugestaoAction`; o formulário manda o que foi preenchido (`sugestao_pinu`, oculto) e `createTarefaAction`/`pedirAction` comparam com o criado (`compararSugestao`, puro).
- Painel → "Sugestões do Pinu" (`controle/modulos/SugestoesPinu.tsx`, `resumoSugestoes` puro, `eventosDesde` em `eventos.ts`): por tipo (mostradas, usadas %, criadas com a sugestão, campos mantidos %, o que mais mudam) e por pessoa. Autoteste: `npx tsx src/lib/v2/sugestaoTarefa.ts` (10 ok).

## 2026-11-16 — Sugestão do Pinu no pedido e verificação de imports de cliente (10.14, 13.4)

- `verificar-ds.mjs`: falha quando um arquivo sem "use client" importa um valor (não componente nem tipo) de um arquivo "use client". Testado com o import antigo de `CAMPO_COMPACTO` (acusa `pulso/page.tsx:4`).
- `/pedidos/novo`: `components/v2/PedidoForm.tsx` (cliente); "O que você precisa?" vem primeiro; sem equipe escolhida, `sugerirPedidoAction` → `sugerirPedido` (em `lib/v2/sugestaoTarefa.ts`) sugere equipe e "até quando" pelo Sobre e pelos temas das equipes; ✓ preenche, ⟳ pede outra. Qualquer pessoa com ficha, 15 por dia; o prompt não leva pessoas.

## 2026-11-16 — Pulso no celular e Campo compacto (9.5, 10.3)

- Erro corrigido: `CAMPO_COMPACTO` saiu de `Campo.tsx` ("use client") para `components/ds/campoCompacto.ts`; os 11 imports mudaram. Os seletores compactos voltam a ter fundo e forma em Pulso, Completar fichas, Sem projeto, Fatos por projeto, Importar planilha, Reunião da equipe, ficha da pessoa, Diagnósticos (2) e Ver como.
- Pulso: título da tarefa na linha inteira no celular, seletor + "Atribuir" + prazo embaixo; 13 tarefas de 4.499 para 2.239 px. "Total" traduzido.

## 2026-11-16 — Sugestão do Pinu na Nova tarefa (9.5, 10.26)

- `NovaTarefaForm` com `pinu` (gestão): 1,5 s depois de parar de digitar um título de 12+ caracteres, `sugerirTarefaAction` → `lib/v2/sugestaoTarefa.ts` (`sugerirTarefa`, autoteste `npx tsx src/lib/v2/sugestaoTarefa.ts`) devolve equipe, prioridade, prazo, até 3 responsáveis e projeto, validados no servidor (`validarSugestao`). A linha `SugestaoPinu` do título mostra a sugestão; ✓ preenche os campos, ⟳ pede outra. Prioridade virou estado controlado. Mesmo limite diário da IA das tarefas (60/pessoa).

## 2026-11-16 — Formulários de tarefa e evento no celular (10.26)

- Nova tarefa: a barra de ações virou uma linha (Criar · Outra · ✕), de 208 para 80 px, com o fundo da página; no computador "Criar e adicionar outra" continua por extenso.
- Editar tarefa: usa o `NovaTarefaForm` (modo `editar`): estado em Chips, prioridade (agora editável), atalhos de prazo, área, responsáveis por grupo com busca; sem o id interno; descrição e checklist ficam na ficha. `updateTarefaAction` grava a prioridade e a área escolhidas.
- Novo/editar evento: Equipe e Status em coluna única no celular; Botões do sistema (Salvar em folha, Cancelar fantasma).

## 2026-11-14 — Tarefa, Conhecimento, Acervo e Pinu no celular (abas pasta, 10.1, 10.2, 10.11)

- Pinu: o balão da pessoa não mostra mais as dicas internas do comprovante do WhatsApp; aparece "(comprovante anexado)". As dicas continuam indo ao modelo.
- Ficha da tarefa: Descrição e Checklist antes da IA e do "Fazer por mim"; link de anexo atrás de "+ Link"; abas pasta sem ícone e mais estreitas no celular (Atividade não é mais cortada).
- `CabecalhoPagina`: título com mais de 40 caracteres em 28 px no celular / 40 px no computador (`.titulo-pagina.longo`); `saibaMais` deixa o subtítulo em uma linha no celular com "ver mais" (Conhecimento, Acervo).
- Conhecimento: "Enviar" mostra só Arquivo/Foto; link e texto atrás de "Colar link ou texto". O Botão do Mapa ("Organizar fatos por projeto") não sai mais da tela.
- Acervo: uma só entrada para adicionar (a linha "Adicionar ao acervo" só aparece aberta, pelo Botão do cabeçalho); no celular projeto/ano/ordem atrás do Chip "Filtros".

## 2026-11-14 — Projeto, Pessoas e Equipe no celular (10.13, 10.21, 10.23)

- Projeto: a descrição igual ao Objetivo não se repete; no celular o Sobre é um Cartão recolhível "Sobre o projeto" (fechado, Objetivo em 2 linhas). As abas do Santuário passaram do px 1005 ao 731 a 390 px.
- Pessoas: no celular, linhas de lista de ~64 px num só Cartão (abertas, atrasadas e ponto âmbar de "falta algo" à direita) e Chip "Filtros" com ordenar/situação (abre sozinho com filtro ativo). 36 pessoas: de 5.118 para 3.313 px. Computador sem mudança.
- Equipe: sem Sobre escrito, a aba Sobre vai para o fim e a equipe abre em Tarefas.
- `AbasComPainel`: grade `grid-cols-1` — um painel com uma linha larga (chips de filtro) esticava além da tela e cortava os chips.

## 2026-11-14 — Finanças: primeiros passos (10.25)

- `/financas`: Cartão "Primeiros passos de Finanças" (`SecaoRecolhivel` em cartão + `BarraProgresso`) com 4 passos que se marcam sozinhos (contas, gastos fixos, orçamento do ano, primeiro extrato conciliado), aviso dos lançamentos de teste e "O que reunir antes"; some quando os 4 estão feitos.

## 2026-11-14 — Agenda e Tarefas no celular (10.1, 10.6, 10.6.1)

- Agenda, vista Dia: só as horas úteis e trechos vazios compactados ("10:00 – 22:00 · livre"), com "Ver o dia inteiro"; no celular o Botão "Novo evento" saiu (fica no "+").
- Tarefas: busca como campo no celular (não uma segunda lupa), abas Lista / Quadro (a aba Agenda saiu) com o seletor lista/grade na mesma linha, tarefa rápida no topo da Lista, linhas com foco e prazo no ⋯ no celular.
- `CabecalhoPagina`: grade `minmax(0,1fr)` (uma linha larga não estica mais o cabeçalho além da tela) e ações `w-full` no celular.

## 2026-11-14 — Cabeçalho do celular compacto e saudação mais baixa (10.10, 10.5.1)

- `app/(v2)/layout.tsx`: abaixo de `md`, cabeçalho de uma linha — ícone do app (leva a Hoje) + lupa (`BotaoBuscaPinu`, abre o Pinu), sino e avatar; o campo "Pergunte ao Pinu ou busque…" só no computador. Decisão em DECISOES.md.
- Hoje: no celular a data saiu da saudação para uma linha `meta` abaixo do nome.
- `next.config.ts`: indicador de desenvolvimento do Next desligado (cobria a barra e depois o avatar).

## 2026-11-14 — Hoje: agenda de hoje em linha do tempo e foco de amanhã (10.5.1)

- Agenda de hoje: lista hora · título (comunidade, reuniões fixas e Google), "Dia todo" primeiro, o próximo em acento, os que passaram em `t3`; os eventos de hoje saíram dos Chips.
- Foco de amanhã: no dia fechado, até 3 tarefas sugeridas (as de amanhã primeiro) e "Usar como foco de amanhã"; guardado à parte em `.jobs/foco/<pessoa>.json` (`amanha`), vira o Foco de hoje no dia seguinte.

## 2026-11-14 — Hoje: Organizar equipes em Pessoas e resumo por equipe (10.5.1)

- Hoje: o Cartão "Organizar equipes" saiu; fica um Chip "Organizar equipes N%" em "Equipe e gestão". `/pessoas` (gestão, sem filtro): Cartão com a barra de progresso, as contagens e o Botão "Organizar equipes" (o botão do cabeçalho só aparece quando não há pendências).
- Hoje: o Chip "N atrasadas · N sem responsável" virou um Chip por equipe com selo e cor (`tipo="equipe"`), um número só (atrasadas, senão sem responsável), que abre o Pulso filtrado.

## 2026-11-14 — Hoje: pendências sem cortar, "+" que não cobre, chip de novidades (9.1, 10.5.1)

- `components/v2/FilaPendencias.tsx`: os grupos de pendências quebram linha; no celular até 3 Chips + "+N" que abre o resto (antes rolavam de lado e o que passava da borda não se via).
- `MenuAcoes gatilho="criar"`: 48 px no celular (56 no computador) e, no celular, some enquanto a página desce e volta ao subir.
- Hoje: Chip "N novidades" (últimas 24 h, o mesmo número do sino) em "Para você", abre a aba Novidades.

## 2026-11-14 — Hoje: semana compacta, ações no ⋯ no celular, dar prazo às sem data (9.19, 10.3, 10.5, 10.5.1)

- `MenuAcoes`: itens com ação do servidor (`acao` + `campos`) e `soCelular`; o menu ⋯ agora é `fixed` junto ao botão (antes era cortado pelo `overflow-hidden` das listas arredondadas nas últimas linhas), abre para cima se não cabe embaixo e fecha ao rolar.
- `LinhaTarefa`: `extraSoComputador`; `TaskRow`: `acoesCelular` — em Hoje, no celular, foco e prazo vão para o ⋯ (Pôr/Tirar do foco, Prazo: Para hoje / Amanhã / +1 semana); no computador continuam os botões.
- Faixa da semana: semana vazia vira linha fina (pílulas de 44 px, dia + número), sem os 7 anéis vazios.
- Hoje: com 5+ tarefas sem prazo, Chip "N sem data · dar prazo" → `/hoje?triagem=1`, 3 por vez com as opções de prazo abertas (`PrazoRapido abertoInicial`) e "Pronto".

## 2026-11-14 — Barra do celular: rótulos e indicador suave (10.10)

- `components/v2/Nav.tsx` (barra do celular): cada item = ícone 22 px num indicador em pílula 56×32 + rótulo de 12 px; ativo = `ac-soft` + `ac-text` (antes: círculo de 56 px cheio de acento); orbe 64 → 56 px, círculo 84 → 76 px, pílula 72 → 68 px, sombra mais suave. Decisão em DECISOES.md; pendente "ampliar/melhorar" (§14) resolvido. Verificado a 390 px, escuro e claro.
- `next.config.ts`: o indicador de desenvolvimento do Next foi para o canto superior direito (em baixo ficava sobre a barra; produção não muda).

## 2026-11-14 — Hoje: resumo do dia, pendências em dois grupos e sinais de Finanças (10.5.1, 10.3)

- Abaixo da saudação, uma linha "N atrasadas · N para hoje · N eventos hoje" (ou "Nada pendente para hoje.").
- A fila única de Chips virou dois grupos com rótulo: **Para você** (eventos, depois por urgência) e **Equipe e gestão** (pedidos, alertas, Pulso e sinais de Finanças: caixa negativo, a pagar em 7 dias, reembolsos, categorias acima de 90%).
- `LinhaTarefa`: `pessoasSoComputador` — nas minhas tarefas, os Avatares dos outros responsáveis só aparecem a partir de `sm`.

## 2026-11-14 — Hoje mais direto (10.5.1)

- Ordem: as tarefas (semana, foco, abas) vêm logo depois das pendências e da missão; Primeiros passos, Onde estou e Organizar equipes foram para o fim. No celular a lista de tarefas começava a ~2.100 px e agora a ~360 px; a página caiu de ~2.800 para ~1.100 px.
- Organizar equipes começa fechado. Primeiros passos com ≤ 2 por fazer vira Chip nas pendências. A sugestão do Foco só aparece se trouxer algo fora da aba Agora. Saiu o campo do Pinu do fim (o do cabeçalho é o mesmo).

## 2026-11-14 — Revisão de Finanças no celular (10.1, 9.x, 10.25)

- `CabecalhoPagina`: as ações quebram linha (`flex-wrap`) em vez de sair da tela (o `html` corta o excesso; no celular "Importar" e "Contador" sumiam).
- `Campo`: `min-w-0` na raiz e na casca — num grid de 2 colunas, campos de data/mês alargavam a coluna além da tela.
- `Md`: tabelas dentro de `overflow-x-auto` (relatório mensal no celular).
- `/financas`: botões do cabeçalho e das vistas do mês em tamanho P; as vistas (Resultado, Orçamento anual, Relatório) numa linha própria abaixo do mês.
- Orçamento anual: chips dos meses com ícone de check, anel e foco visível (mesmo padrão de Escolher equipes). Resultado: "Mês anterior" só no computador. Simulador: botão "Salvar como orçamento" (cabe em 320 px).

## 2026-11-14 — Finanças: orçamento anual (10.25)

- `/financas/orcamento?a=&u=`: chips por unidade, Aviso de 90%, 3 Cartões `kpi` (receitas, despesas, previsão do fim do ano), Tabelas "Por categoria" (BadgeEstado `aviso` 90%) e "Mês a mês", `<details>` "Editar orçamento" (valor no ano + chips de marcar dos meses) e "Começar a partir de <ano−1>" (reajuste + `EnviarComConfirmacao`). Em `/financas`: Botão "Orçamento anual" e `meta text-warn` das categorias acima de 90%.

## 2026-11-14 — Finanças: separações (titular PJ/CPF, unidade, recurso com destino, natureza do lançamento) (10.25)

- Contas: Campos "Titular" e "Unidade padrão"; BadgeEstado `aviso` "CPF de X" na tabela.
- Lançamento (novo e ficha): Campos "Unidade" e "Recurso com destino"; na ficha, "Natureza no resultado". Lista: BadgeEstado `aviso` "conta pessoal".
- `/financas`: `meta text-warn` do que passou por contas de CPF no mês; Seção "Recursos com destino" (Tabela recebido · usado · saldo).
- Resultado: Chips de filtro por unidade (`?u=`) e a linha de CPF.

## 2026-11-14 — Finanças: resultado gerencial / DRE (10.25)

- `/financas/resultado?m=`: 3 Cartões `kpi` + Cartão `destaque` (resultado do período), Tabela "Demonstrativo" (este mês · mês anterior · acumulado do ano; totais em `font-semibold`, categorias recuadas em `meta`), `meta` com o ponto de equilíbrio e os pendentes, `<details>` "Natureza das categorias" com um Campo seleção por categoria. Entrada: Botão fantasma "Resultado" (ícone `tarefa`) ao lado de "Relatório do mês".

## 2026-11-13 — Finanças: acesso por pessoa e "Contador · em breve" (10.25)

- Interruptor "Finanças" em `/controle → Funções`; o item Finanças do menu segue a mesma regra.
- Cabeçalho de `/financas`: Botão fantasma M `desativado` "Contador · em breve" (sem ação).

## 2026-11-13 — Finanças: orçamento por evento e reembolsos (10.25)

- `/financas/evento?e=`: CabecalhoPagina com o nome do evento; sem orçamento, Aviso `info` com "Criar no simulador"; com orçamento, Tabela "Orçado × realizado" (diferença verde/vermelha, Aviso `atencao` quando o resultado previsto fica abaixo) + "Editar no simulador"; Tabelas de despesas por categoria e de participantes. O nome do evento em "Por evento" de `/financas` abre esta página; coluna "Orçado" com BadgeEstado.
- Simulador: Cartão "Orçamento do evento" (Campo evento com sugestões + Botão primário "Salvar como orçamento do evento").
- Reembolsos: Campo "Pago com dinheiro de" no lançamento novo e na ficha; Cartão "Reembolso" na ficha (Botão tonal "Reembolsado" com a conta, ou BadgeEstado "Reembolsado em"); BadgeEstado "a reembolsar" na lista; Seção "Reembolsos a fazer" em `/financas` agrupada por pessoa.

## 2026-11-11 — Finanças: simulador de preço por retiro (10.25)

- `/financas/simulador`: base em um evento (`FiltroAuto` num formulário próprio, para trocar a base reencher os números), formulário GET (Botao `type="submit"`), 4 Cartões kpi + o Cartão destaque do preço sugerido, Aviso de prejuízo e Tabela "Cenários" (linha simulada em negrito, marca de equilíbrio); "Custos do evento-base" num `<details>`. Entrada: Botão "Simular preço" na Seção "Por evento" de `/financas` e o nome de cada evento vira link para simular a partir dele.

## 2026-11-11 — Finanças: contas, conciliação e relatório mensal (10.25)

- `/financas/contas` (Tabela com saldo hoje e "conciliado até", Conciliar, Arquivar/Reativar, formulário em Cartão); Campo "Conta" em todo formulário de lançamento, nos fixos e na importação; Seção "Contas" em `/financas`. Importação com "Conta do extrato" (`FiltroAuto`, `?conta=`): BadgeEstado `feita` "já registrado" com link, `pendente` "pendente → pago", lista "No sistema, mas não no extrato" e a linha de saldo antes/depois. `/financas/relatorio?m=`: markdown (`Md`) imprimível + Google Docs; botão "Relatório do mês" ao lado do mês. Ícones provisórios: Contas = `abrir`, Relatório = `baixar` (ICONES.md).

## 2026-11-11 — Finanças: gastos fixos e previsão de caixa (10.25)

- `/financas/fixos`: Tabela dos gastos fixos (pausado = BadgeEstado `interna`, linha apagada), editar por `?editar=`, Pausar/Reativar e formulário em Cartão; custo fixo mensal no subtítulo. Em `/financas`: Botão "Gastos fixos" (ícone calendario), Seção "Previsão de caixa" com 3 Cartões kpi (Hoje, Em 30 dias, Em 60 dias; negativo em `text-err`) e Aviso `atencao` com o primeiro dia negativo; BadgeEstado `interna` "fixo" nos lançamentos gerados.

## 2026-11-11 — Finanças: a IA lê o recibo e lembrete semanal de pendentes (10.25)

- Foto/PDF de recibo mandado pela gestão ao WhatsApp é lido pela IA (valor, data, estabelecimento, itens) e vira proposta do Pinu com o comprovante anexado, sem precisar escrever o valor. Segunda-feira, WhatsApp à gestão com o que está a pagar e a receber. Só mensagens de texto, sem componente novo.

## 2026-11-11 — Finanças: comprovante pelo WhatsApp (10.25)

- Gestão manda a foto/PDF do recibo ao número do Nipëi: com legenda de gasto vai ao Pinu e vira o comprovante do lançamento confirmado; sem legenda, a pergunta do Conhecimento ganha "se for um comprovante, responda com o gasto"; "recibo"/"comprovante" sozinho anexa ao último lançamento sem comprovante das últimas 2 h. Respostas de texto no WhatsApp ("📎 Comprovante anexado…"), sem componente novo.

## 2026-11-11 — Finanças: registrar com o Pinu (10.25)

- Ferramenta `registrar_lancamento` do Pinu (só gestão; painel, WhatsApp e MCP): o mesmo cartão de proposta, "Despesa R$ X: descrição" + data · categoria · evento · participante · a pagar/a receber · projeto; o link do cartão feito abre a ficha do lançamento, cujo histórico diz "(via Pinu/WhatsApp/<app>)".

## 2026-11-11 — Finanças: ficha do lançamento, editar e comprovante (10.25)

- `/financas/[id]` (gestão): comprovante (foto em miniatura ou "Abrir PDF"; `Upload` com arquivo + foto), formulário de edição já preenchido, histórico em `LinhaDoTempo` (cada campo antes ▶ depois) e "Anular lançamento" com Diálogo; anulado = Aviso e nada editável. Na lista do mês e nos Pendentes a descrição é link para a ficha; ícone `imagem` quando tem comprovante. `Botao` com `target="_blank"` vira `<a>` comum (o `next/link` pré-carregava a rota do arquivo).

## 2026-11-11 — Finanças: importar planilha (10.25)

- `/financas/importar`: `Upload` ganhou `soArquivo` (sem botão de câmera); prévia em Tabela 10.8 com BadgeEstado por linha (erro, repetido, aviso, a pagar/a receber), projeto e evento padrão, "Importar N" e "Cancelar"; categoria editável por linha (Campo compacto de seleção, também no cartão do celular). Em `/financas`, linha "Importação de <data>" com "Desfazer" (`EnviarComConfirmacao` ganhou `perigoso` e `variante`).

## 2026-11-11 — Finanças: evento e participante (10.25)

- Lançamento com Evento (texto com sugestões por `<datalist>` nativo) e Participante. `/financas` ganha a Seção "Por evento" (todos os meses); o diagnóstico ganha "Por evento" e "Pagamentos dos participantes" (Tabela 10.8, a receber em `text-warn`). CSV, documento final, rascunho da IA e Pinu (`financas_resumo.por_evento`) levam os dois.

## 2026-11-11 — Finanças: pendentes, orçamento e CSV do período (10.25)

- KPIs de `/financas` sem centavos e em `md:text-3xl` (antes cortavam em 2 colunas). Lançamento pode ser "a pagar / a receber" (Interruptor no formulário, BadgeEstado na lista, bloco Pendentes com "Pago"/"Recebido"); fora dos totais até quitar. Diagnóstico → Revisão financeira: Tabela 10.8 Orçado · Real · Diferença por categoria (campos de orçamento para quem edita), linha de pendentes e "Baixar CSV do período". Categorias novas: "Hospedagem e limpeza" e "Marketing e divulgação".

## 2026-11-11 — Revisão do plano de trabalho (10.24)

- `Botao` aceita `download` (link comum para rotas que devolvem arquivo; antes o Next pré-carregava a exportação). Resumo sem avatares de iniciais (cortavam em 24 px; ficam os nomes), anel com rótulo acessível, resumo e Pedir respostas lado a lado a partir de 1024 px, linhas de Entregas com 44 px e respiro no hover, data do pedido sem dias passados.

## 2026-11-11 — Pedir respostas no plano de trabalho (10.24)

- Cartão "Pedir respostas" com quem recebe, quem não recebe e por quê, data limite e envio com Diálogo. Componente novo de apoio `components/v2/EnviarComConfirmacao.tsx` = Botão do sistema + `useConfirmar` (não um botão feito à mão).

## 2026-11-11 — Plano de trabalho no Acervo (10.24)

- Acervo ganha abas (Arquivos / Agenda work plan); a segunda, só gestão, mostra o diagnóstico da Lynn como checklist: anel do % geral, seções recolhíveis com barra e uma linha por pergunta (BadgeEstado + quem falta), entregas, exportar CSV e Markdown (EN). Só componentes existentes.

## 2026-11-05 — Pessoas: papel, referente, responsabilidades e "Completar fichas" (10.23)

- Ficha → Resumo começa pelo cartão Responsabilidades (papel, referente em Chips, coordena, lidera, objetivos com ritmo, procedimentos, presença da semana) com edição de papel e referente.
- `/pessoas/completar` (gestão): filtros do que falta, uma linha por pessoa com campos compactos, sugestão do Pinu (cartão `pinu`, Chip "sugerido"), "Salvar fichas" fixo no pé. Botão "Completar fichas" em /pessoas. Só componentes existentes.

## 2026-11-05 — Objetivos como resultados (10.22)

- `/objetivos` (Ativos / Fechados) com ritmo em BadgeEstado, responsável, prazo e avanço ("3 de 8 retiros", "2 de 5 marcos"); ficha com check-in (valor ou marcos), histórico e tarefas ligadas; formulário com "Como medimos" (Número / Marcos) sem JavaScript.
- Aba Objetivos do projeto em cartões com ritmo; pílula "Check-in" em Hoje. Só componentes existentes.

## 2026-11-05 — Projetos: portfólio, Sobre e "sem projeto" (10.21)

- `/projetos` agrupado por estado (BadgeEstado), com líder, equipes em Chip, Sparkline no prazo e "Parado há N dias"; "Novo projeto" e atalho "N tarefas sem projeto".
- Ficha do projeto: Sobre (Objetivo / Para quem / Como medimos) antes dos números; editar com `ProjetoForm`. Página `/projetos/sem-projeto` com sugestão do Pinu (cartão `pinu`, Chip "sugerido"). Só componentes existentes.

## 2026-11-05 — Conhecimento da equipe e Boas-vindas (10.19–10.20)

- Equipe: aba **Conhecimento** (para revisar com número display, o que a IA não soube nos temas da equipe, o que sabemos).
- Hoje: cartão `pinu` com barra da equipe "Bem-vindo à <equipe>" (Sobre, coordenação, procedimentos, fatos mais usados, "Abrir a equipe" / "Entendi"). Só componentes existentes.

## 2026-11-05 — Reunião fixa, Procedimentos e Presença (10.16–10.18)

- Configuração da equipe: cartão "Reunião fixa" (dia + hora); a reunião aparece na Agenda e em Hoje com a tinta da equipe e abre a pauta ao vivo.
- Equipe: aba **Procedimentos** (cartões com quando roda, passos, "Gerar agora", "Editar"; estado vazio), página de edição; faixa "Esta semana" na aba Membros e página "Marcar a semana".
- Novo componente de tela `SemanaPresenca` (7 pílulas que ciclam ao toque; no celular só o ícone). Hoje: cartão recolhível "Onde estou esta semana".

## 2026-11-05 — Sobre a equipe, Pedidos e Saúde (10.13–10.15)

- Equipe: aba **Sobre** (4 cartões; estado vazio com "Escrever"), aba **Pedidos** (linha com BadgeEstado, atribuir, recusar com motivo na linha), ícone "Pedir algo" no cabeçalho. Páginas `/equipes/[id]/sobre`, `/pedidos`, `/pedidos/novo` (toast "Pedido enviado").
- `/equipes`: Sparkline "No prazo · 8 semanas" + tendência em texto em cada cartão. Hoje: pílula de pedidos e item "Pedir algo a uma equipe" no "+". Só componentes existentes.

## 2026-11-05 — Contato (Pontes), seção 10.12

- `BadgeEstado` ganha o estado **aviso** (âmbar suave + ampulheta), usado em "Reconectar".
- Telas: equipe Pontes (`ContatosEquipe`: cartões de contato em grade, busca, chips de tipo, "Novo contato"), ficha do contato (abas Ponte · Perfil · Gestão, `PonteContato`), editar contato (`/pessoas/[id]/ponte`), pílula "Reconectar com X" em Hoje e cartão da equipe Pontes em `/equipes` (contatos e quantos para reconectar no lugar dos números de tarefas). Só componentes existentes.

## 2026-11-05 — Equipe Pontes

- Quinta equipe no design system: token `--eq-pontes` (antigo `--eq-reserva`, terracota) nos três blocos de `globals.css` e no `@theme`, selo `pontes` = `simbolo-39`, `EQUIPES_DS.pontes` e `equipe_5` em `components/ds/equipes.ts`. A página `/design` mostra a equipe.
- `ds-contraste.mjs` passa a conferir também `eq-pontes` como texto nos dois temas.

## 2026-10-29 — Menu lateral cabe em qualquer altura

- Itens do menu lateral do computador com altura `--altura-item-menu` (`clamp(28px, 4.6dvh, 44px)`, seção 10.10): antes eram 44 px fixos e, abaixo de ~800 px de altura (ex.: zoom 100% num notebook), Configurações e o orbe do Pinu saíam da barra. Conferido de 600 a 1000 px, recolhido e aberto, com o item do Painel.

## 2026-10-28 — Login sem rolagem, rótulo do campo e auditoria

- **Login**: logo = ícone do app (o mesmo do favicon); a página nunca rola (`h-dvh` + `overflow-hidden`) e se compacta pela altura com as variantes novas `baixa:`, `mini:` e `deitada:` (`globals.css`, seção 5.2); campos com ícone (pessoa, cadeado, mensagem). Conferido de 320×568 a 1440×900 e deitado (667×375, 844×390).
- **Campo**: rótulo passa de `t3` para `t2` (seção 9.5) — vale para todos os campos.
- Auditoria: BotaoEnviar exige ícone (29 botões viram Botao), /oauth/authorize no DS, 13 campos viram Campo/CAMPO_COMPACTO, raios iguais a token, cartões do Pinu com `Cartao variante="pinu"`, selo nas equipes de Pulso e Organizar.

## 2026-10-26 — v1: migração concluída (branch `design-system-v1`)

### Telas
- Navegação (menu lateral recolhido por padrão, barra do celular com o orbe no centro), cabeçalho com a busca do Pinu, `CabecalhoPagina` em todas as telas.
- Hoje, Tarefas (+ vista Quadro), Agenda (Dia / Semana / Mês), Pinu (nova interface do assistente).
- Acervo, Conhecimento, Pessoas, Equipes, Projetos, Objetivos, Finanças, Painel de controle, Diagnósticos, Login e as menores (editar tarefa, evento, Pulso, versão anterior, offline).
- Tema padrão volta a **escuro**; seletor de tema em Configurações.

### Componentes
- `components/ds/`: Botão (+ ícone, dividido), Campo (texto, título, área, busca, seleção, data, senha; `CAMPO_COMPACTO`), Chip, Badge, Avatar, Cartão, Aviso, Toast, Diálogo, Abas, Seção recolhível, Interruptor e linhas de configuração, Progresso, Estados (vazio, skeleton), Menu ⋯, Pinu (orbe, mini-anel, chip), Tema, Selo, Ícone.
- `components/ds/padroes/`: LinhaTarefa + GrupoTarefas, Tabela + Sparkline, LinhaDoTempo.
- Classe `alvo-toque`: área de toque de 44 px sem mudar o desenho.

### Limpeza final
- Apagados os embrulhos de compatibilidade da v2 (`Title`, `Card`, `Chip`, `Progress`, `Empty`, `Avatar`, `initials` em `components/v2/ui.tsx`; `components/v2/Abas.tsx`; `components/v2/Recolhivel.tsx`): 29 telas passam a importar direto de `components/ds`.
- Constantes locais de estilo (`CARTAO`, `BOTAO`, `ROTULO`, `field`, `campo`, `btn`, `sel`, `cel`…) trocadas por `Cartao`, `Botao`, `Campo` e `CAMPO_COMPACTO`.
- Faixa manual de "enviada" do Notificar virou `Toast`; a confirmação de envio usa o `Dialogo`.
- 7 variáveis CSS antigas sem uso removidas de `globals.css` (`--bg-hero`, `--bg-2`, `--glow`, `--personal-*`, `--empresa-*`).
- Revisão com checklist (Hoje, Tarefas, Agenda, Pinu, Painel; escuro e claro; 390 e 1440 px): alvos de toque abaixo de 44 px corrigidos (linhas de tarefa, chips do Pinu, resumos recolhíveis, linhas da Missão, links do cabeçalho da Agenda, campo do Pinu, avatar do celular).
- Corrigidas classes quebradas deixadas pela troca automática de constantes (`` `$"…"` `` em Diagnósticos, Equipes e Organizar equipes).

### Verificação
- `npm run verificar:ds` (lucide, `dark:`, cores literais, `text-[10/11px]`, `confirm/alert`, emoji, monospace + contraste dos tokens) roda antes de todo build, inclusive no deploy.

### Números (v2: `src/app/(v2)`, `src/app/login`, `src/components/v2`, `src/components/ds`; antes = v2.59.0)
| | Antes | Depois |
|---|---|---|
| Arquivos com lucide-react | 61 | 0 |
| Usos de `dark:` | 892 | 0 |
| Classes de cor literais do Tailwind | 2036 | 0 |
| Hex literais nas telas e componentes v2 | 5 | 4 (só o logo do Google, marcado `ds-permitido`) |
| Componentes duplicados (embrulhos v2 → ds) | 9 | 0 |
