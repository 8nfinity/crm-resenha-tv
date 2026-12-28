# CRM multi-cliente — instruções para construir

> **Para quem é este documento:** quem vai montar o projeto numa pasta nova (você, o dono, com o Claude Code, ou outro desenvolvedor). Ele foi escrito para dar para planejar e construir **sem voltar a perguntar** o que se quer. O que é decisão sua está marcado como **[DECISÃO DO DONO]**; o que foi decidido por quem escreveu, com o motivo, está marcado como **[MINHA ESCOLHA]** — pode ser trocado.
>
> **Base de código:** o CRM Resenha TV atual (Next.js 16, React 19, Prisma 7, Postgres/Supabase, Evolution API 2.3.7, Tailwind 4). As referências a arquivos (`lib/...`, `app/...`) são desse código, lidas em 17/11/2026.

---

## 1. Intenção

Hoje cada cliente é uma **cópia do mesmo CRM**, com projeto na Railway, banco e Evolution próprios. Isso custa caro e dá trabalho:

- Cada cliente paga (você paga) um CRM (~290 MB de RAM, ~US$ 3 a 4/mês) **e** uma Evolution (~290 MB, ~US$ 3/mês).
- Cada correção precisa ser repetida em cada cópia (BIOMECH, TRETORN, AUMA BAR, …).
- Crescer = montar mais um par de servidores.

**Objetivo:** um único CRM no ar, onde **cada cliente (empresa) tem os próprios usuários, leads, funis, número(s) de WhatsApp e IA de atendimento**, isolados dos demais. Você cria os clientes num painel só seu.

**Por quê:** (1) baixar o custo por cliente; (2) poder crescer o número de clientes sem montar servidor novo para cada um; (3) uma correção valer para todos.

**Vocabulário:** *tenant* = empresa cliente. *Usuário* = pessoa que entra no CRM (pertence a um tenant). *Operador da plataforma* = você.

## 2. Objetivos, não-objetivos e anti-objetivos

**Objetivos da primeira versão**
1. Vários tenants no mesmo app e no mesmo banco, **isolados**.
2. Painel de operador (`/admin`): criar, editar, suspender, reativar e apagar tenants; criar o primeiro administrador do tenant; atribuir número de WhatsApp e servidor Evolution; configurar e limitar a IA.
3. WhatsApp por tenant, com a camada da Evolution preparada para **crescer em mais de um servidor**.
4. IA de atendimento por tenant, com **uso medido e teto mensal**.
5. O CRM em si (funil, leads, atividades, calendário, playbook, métricas, etiquetas, avisos) funcionando como hoje, dentro do tenant.

**Não-objetivos da v1** (ficam para depois)
- Cadastro sozinho pelo cliente, cobrança/pagamento, planos.
- Subdomínio ou marca própria por tenant (white-label).
- Migrar os clientes atuais (BIOMECH, TRETORN, AUMA BAR). É um projeto à parte (seção 12).
- Várias instâncias do CRM ao mesmo tempo (ver restrição R3).
- App de celular nativo.

**Anti-objetivos** (se acontecer, a versão falhou, mesmo que "funcione")
- **Qualquer usuário ver ou alterar dado de outro tenant.** É o pior erro possível.
- Um tenant com problema (Evolution lenta, importação enorme, IA travada) atrasar ou derrubar os outros.
- Segredo vazar para o tenant: chave global da Evolution, chave da Anthropic, segredo do webhook.
- Conta surpresa da Anthropic por causa da IA de um tenant sem teto.

## 3. Restrições conhecidas (do código atual)

- **R1 — Tudo é "singleton".** Há tabelas de uma linha só com `id = "singleton"`: `SystemState` (resumo diário, chaves VAPID, token do Pipedrive) e `AgenteIA` (config da IA). `lib/avisos.ts:313`, `lib/push.ts`, `lib/pipedrive.ts`, `app/api/ia/route.ts`, `lib/ia/agente.ts:65`.
- **R2 — Configuração por variável de ambiente, global:** `EVOLUTION_API_URL`/`EVOLUTION_API_KEY`/`EVOLUTION_INSTANCE`, `WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`/`ANTHROPIC_WORKSPACE_ID`, `MCP_SECRET_PATH`, `CRON_SECRET`, `ADMIN_*`.
- **R3 — Estado na memória do processo:** o canal de avisos ao vivo (`lib/eventos.ts`, `globalThis.crmEventos`), o cache de sessões (`lib/auth/usuario.ts`, `crmUsuarios`) e os timers da IA (`lib/ia/agente.ts`, `crmIaTimers`). Também as rotinas (`lib/rotinas.ts`) rodam **dentro** do processo. Funciona com **uma** instância do CRM. Rodar duas exigiria Redis (avisos), trava de líder (rotinas) e cache compartilhado. **Na v1 continua uma instância só** — isso é uma decisão, não um esquecimento.
- **R4 — Muitas consultas ao banco:** 356 chamadas `prisma.` em 68 arquivos. Toda uma precisa passar a respeitar o tenant.
- **R5 — Latência do banco:** o banco (Supabase) está a ~200 ms. Cada ida e volta extra pesa (ver `lib/db.ts`). Por isso a seção 5 evita soluções que adicionam uma consulta por requisição.
- **R6 — O webhook da Evolution é público** e identifica o número só pelo nome da instância (`app/api/webhooks/evolution/route.ts`). `instanceName` é único no banco.
- **R7 — O nome de instância padrão é `crm`** (`instanciaPadrao()` em `lib/evolution/client.ts:59`, usado em `lib/accounts.ts:32`). Numa Evolution compartilhada isso colide entre tenants.
- **R8 — Next.js 16 não é o Next que o Claude conhece de cabeça.** O `AGENTS.md` do projeto manda ler `node_modules/next/dist/docs/` antes de escrever código de rota, `proxy.ts` (ex-middleware) e cache. **Prisma 7** usa *driver adapter* e `prisma.config.ts`; migrations com `npx prisma migrate deploy` + `npx prisma generate`.
- **R9 — Arquivos do projeto usam CRLF** (Windows). Evite scripts de substituição de texto sem tratar `\r`.
- **R10 — Na Railway as variáveis valem também no build.** `NODE_OPTIONS` como variável derrubou o `next build` por falta de memória. O limite de heap fica no `start` do `package.json` (`node --max-old-space-size=256 node_modules/next/dist/bin/next start`).

## 4. Abordagens consideradas

### 4.1 Como isolar os dados dos tenants

| | A) Mesmo banco, coluna `tenantId` | B) Um schema do Postgres por tenant | C) Um banco por tenant |
|---|---|---|---|
| Isolamento | por código (e opcionalmente RLS) | forte | máximo |
| Custo | o menor | médio | alto (derrota o objetivo) |
| Migrations | 1 vez | 1 vez **por tenant** | 1 vez **por tenant** |
| Com Prisma + pooler do Supabase | simples | `search_path` por requisição, frágil no pooler | uma conexão (pool) por tenant, não escala |
| Risco principal | esquecer o filtro numa consulta | trabalho de migração | custo e conexões |

**[MINHA ESCOLHA] A.** É a única que cumpre o objetivo de custo e a que o Prisma suporta bem. O risco (esquecer o filtro) é tratado na seção 5 com um cliente de banco que **adiciona o tenant sozinho** e com testes de isolamento obrigatórios (seção 10). **RLS do Postgres** como segunda camada fica para o endurecimento (fase 6), porque exige configurar o tenant em cada transação e adiciona uma ida ao banco (R5).

### 4.2 Como escalar o WhatsApp

| | A) Uma Evolution para todos, para sempre | B) Uma Evolution por tenant (como hoje) | C) **Pool** de servidores Evolution, vários tenants em cada |
|---|---|---|---|
| Custo | o menor, mas cresce sem limite num processo só | o maior | médio, cresce em degraus |
| Falha | derruba todos os números | derruba um cliente | derruba só os números daquele servidor |
| Escala | limitada por um processo | linear em custo | linear em degraus de N números |

**[MINHA ESCOLHA] C.** Na v1 existe **um** servidor, mas o código já fala com "o servidor deste número" (tabela `EvolutionServidor`), então adicionar o segundo é inserir uma linha, não reescrever. A capacidade por servidor (quantos números) **deve ser medida** na fase de testes (seção 11); a memória por número conectado é uma estimativa (60 a 120 MB) que ninguém mediu ainda.

### 4.3 Quem paga e guarda a chave da Anthropic

**[MINHA ESCOLHA] v1: chave única da plataforma** (a que já existe, `ANTHROPIC_API_KEY`), com consumo registrado por tenant e **teto mensal em dólares por tenant** (a IA para quando atinge). Chave própria do cliente (guardada criptografada) fica como opção posterior. **[DECISÃO DO DONO]**: se você repassa o custo da IA ao cliente ou o embute na mensalidade (isso define o teto padrão).

## 5. Desenho

### 5.1 Modelo de dados

Novas tabelas:

```
Tenant            id, nome, slug (único), status (ATIVO | SUSPENSO), criadoEm,
                  limiteNumeros, limiteUsuarios, iaLimiteMensalUsd,
                  mcpSecret (único, aleatório), observacoes
EvolutionServidor id, nome, url, apiKey (criptografada), capacidade, ativo
OperadorPlataforma id, nome, email (único), passwordHash, sessionVersion, ativo
Auditoria         id, tenantId?, atorTipo, atorId, acao, detalhe (Json), criadoEm
```

Mudanças nas tabelas existentes:

- **`tenantId String` (obrigatório, indexado) em todas as tabelas de negócio:** `WhatsAppAccount`, `ConnectionEvent`, `WhatsAppLabel`, `Contact`, `CustomField`, `Pipeline`, `Stage`, `Deal`, `StageTransition`, `Message`, `Activity`, `ActivityKind`, `Note`, `PlaybookSection`, `PlaybookFile`, `User`, `PushSubscription`, `LabelEvent`, `IaUso`. As relações entre tabelas continuam; o `tenantId` é redundante de propósito (permite filtrar e indexar direto, sem join).
- **Unicidades viram compostas com o tenant** quando eram globais: `Pipeline.order @unique` → `@@unique([tenantId, order])`; `Stage @@unique([pipelineId, order])` continua; `Contact @@unique([accountId, waJid])` continua (a conta já é do tenant). **Exceções que ficam globais de propósito:** `User.email @unique` (o login é por e-mail, sem escolher empresa), `WhatsAppAccount.instanceName @unique` (a Evolution é compartilhada), `PushSubscription.endpoint @unique`.
- **Singletons por tenant:** `SystemState` e `AgenteIA` passam a ter `tenantId @unique` (uma linha por tenant) em vez de `id = "singleton"`. As chaves **VAPID** (notificações push) ficam **globais**, numa tabela `Plataforma` de uma linha, porque identificam o servidor, não a empresa.
- **`SystemState.pipedriveToken`** hoje fica em texto puro. Passa a ser **criptografado** (AES-256-GCM, chave `SEGREDOS_KEY` no ambiente).
- **`WhatsAppAccount.servidorId`** → `EvolutionServidor`.
- **`User.role`:** continua `MASTER | ADMIN | VENDEDOR` **dentro do tenant**. O operador da plataforma **não é um `User`**: é uma tabela e um login separados, para nunca haver confusão de privilégio.

O banco da versão nova começa **vazio** (sem dados de cliente): não há migração de dados na v1, então a migration pode adicionar `tenantId NOT NULL` direto.

### 5.2 Acesso ao banco com tenant automático (peça central)

Crie **um único ponto de entrada** para consultas de negócio: `dbDoTenant(tenantId)`, que devolve um cliente Prisma estendido (`$extends` com `query`) que:

- em `findMany`, `findFirst`, `findUnique`, `count`, `aggregate`, `groupBy`, `update`, `updateMany`, `delete`, `deleteMany`: **acrescenta `where.tenantId`** (para `findUnique`/`update`/`delete` por id, converta em `findFirst`/`updateMany` com `tenantId`, ou confira o dono depois de ler);
- em `create`, `createMany`, `upsert`: **grava `tenantId`** nos dados e **recusa** se vier um `tenantId` diferente do contexto;
- em `$queryRaw`/`$executeRaw`: **proibido** nas rotas de negócio (SQL cru escapa do filtro). Se for inevitável (métricas pesadas), a função recebe `tenantId` explícito e é coberta por teste.

Regras de uso, **verificadas por teste e por regra de lint**:

1. O `prisma` global (`lib/db.ts`) só pode ser importado por: `lib/db-tenant.ts`, o código do painel `/admin`, o login e as rotinas que varrem todos os tenants.
2. Toda rota e toda função de negócio recebe um **contexto** `{ usuario, tenantId, db }` — obtido por `contextoAtual()` (substitui `usuarioAtual()`/`exigirAdmin()`) — e usa `ctx.db`.
3. Rotas com id na URL (`/api/deals/[id]/...`, `/api/activities/[id]`, `/api/pipelines/[id]`, …) **devolvem 404** (não 403) quando o id existe em outro tenant.

O tenant vem **do usuário no banco** (o `Usuario` de `lib/auth/usuario.ts` passa a incluir `tenantId` e `tenantStatus`), nunca de um cookie, parâmetro ou cabeçalho que o cliente possa alterar. O cache de 30 s já existente (R3) continua e passa a guardar também o status do tenant: suspender derruba a sessão em até 30 s.

### 5.3 Autenticação e porteiro (`proxy.ts`)

- **Login de tenant:** como hoje (e-mail + senha, hash scrypt, `sessionVersion`). Usuário suspenso, desativado, ou de tenant `SUSPENSO`: login recusado e sessão derrubada.
- **Login do operador:** rota própria `/admin/login` e **cookie diferente** (`COOKIE_OPERADOR`), com segredo de assinatura diferente (`AUTH_SECRET_OPERADOR`). O `proxy.ts` trata `/admin/*` e `/api/admin/*` num ramo próprio: só operador entra; usuário de tenant nunca entra, e operador não entra nas telas de tenant (a não ser pela função "ver como cliente", fora da v1).
- **Rotas abertas** (sem login), cada uma com trava própria: `/login`, `/api/auth/login`, `/api/webhooks/evolution`, `/api/saude`, `/api/cron/recalc` (a rota de cron passa a varrer todos os tenants) e o MCP.
- `exigeAdministrador` (já em `proxy.ts`) continua valendo **dentro** do tenant.
- Proteção contra CSRF (`origemEstranha`) continua igual.

### 5.4 Webhook da Evolution

Um endpoint só, como hoje. O tenant é descoberto **pelo número**: `payload.instance` → `WhatsAppAccount` (único) → `tenantId`. Fluxo:

1. Confere o segredo do header `apikey` (`WEBHOOK_SECRET`, global — a Evolution é sua).
2. Acha a conta pelo `instanceName`; se não existir, ignora em silêncio (já é o comportamento atual).
3. Se o tenant estiver `SUSPENSO`, **responde 200 e descarta** (a Evolution não deve reenviar).
4. Daí em diante tudo roda com o contexto daquele tenant.

**Nome da instância:** nunca mais `crm`. Gere `t<slug>-<n>` (ex.: `tbiomech-1`), único no servidor Evolution. **Remova `instanciaPadrao()` e a criação automática da primeira conta** em `lib/accounts.ts`: contas são criadas só pelo painel.

### 5.5 Camada da Evolution (pool)

- `lib/evolution/client.ts` deixa de ler `EVOLUTION_API_URL`/`KEY` do ambiente e passa a ser uma **fábrica**: `evolutionDe(servidor)`. Dentro, o código atual (timeouts de 20 s e 8 s, detecção de página HTML, erros claros) é reaproveitado sem mudar.
- Cada `WhatsAppAccount` aponta para seu `servidorId`. Ao criar um número, o painel escolhe o servidor com vaga (`contagem de contas < capacidade`).
- A **chave global da Evolution nunca chega ao navegador** nem aparece em nenhuma resposta da API de tenant. **Nunca usar `listInstances()`** (existe em `client.ts:227`, hoje sem uso) em telas de tenant: lista números de todos.
- **Saúde:** o painel `/admin` mostra por servidor: números conectados / capacidade, instâncias fora do ar, memória (se a Railway expuser) e a lista de `ConnectionEvent` recentes.
- **Persistência obrigatória:** a Evolution precisa de volume em `/evolution/instances` (sessões) para não pedir QR de novo a cada reinício. A configuração atual está em `infra/evolution-railway/` e `infra/docker-compose.yml`.
- `apontarWebhooks()` (`lib/rotinas.ts:157`) passa a percorrer **todos os tenants/contas**, agrupando por servidor.

### 5.6 Rotinas do servidor (`lib/rotinas.ts`)

Hoje: varredura de mensagens a cada 60 s, etiquetas e perfis a cada 5 min, avisos a cada 60 s, recálculo de scores às 6 h, apontar webhooks a cada 10 min. Tudo olha "o CRM" como um só.

Na versão nova cada rotina **itera os tenants ativos** e:
- isola o erro por tenant (um `try/catch` por tenant; falha de um não interrompe os outros);
- limita a concorrência (ex.: no máximo 3 tenants ao mesmo tempo) e **espalha o início** para não disparar 50 varreduras no mesmo segundo;
- pula tenants `SUSPENSO` e tenants sem número conectado;
- registra duração e erros por tenant (base do painel de saúde).

Recálculo diário (`recalculateAllScores`) e `app/api/cron/recalc` também por tenant.

### 5.7 Avisos ao vivo (SSE) — ponto de vazamento

`avisarMudanca` e `ouvirMudancas` (`lib/eventos.ts`) são um canal único em memória. **Cada `Mudanca` ganha `tenantId`**, e `app/api/eventos/route.ts` só repassa ao navegador as mudanças do tenant do usuário logado. A janela de 1 s por tipo (`crmEventosJanela`) passa a ser **por tenant + tipo** (senão um tenant barulhento atrasa o aviso dos outros). `app/api/eventos/versao` devolve o carimbo **do tenant**.

### 5.8 IA de atendimento por tenant

- `AgenteIA` por tenant (`tenantId @unique`). Tudo que a tela de IA configura continua igual: empresa, qualificação, agenda, regras, modelo, colunas de destino.
- `iaConfigurada()` deixa de olhar só a variável: é verdadeira se existe chave da plataforma **e** o tenant tem IA habilitada pelo operador **e** não estourou o teto.
- **Registro de uso:** `IaUso` ganha `tenantId`; o custo (`lib/ia/custo.ts`) já é calculado por chamada.
- **Teto mensal** (`Tenant.iaLimiteMensalUsd`): antes de cada chamada, somar o mês corrente do tenant; ao atingir **100%**, a IA para de responder e o lead é passado para um humano com aviso no CRM; aviso ao operador aos **80%**.
- Timers e ids da IA (`crmIaTimers`, `crmIaIds`) usam chaves que já incluem o id do lead (único global, pois `cuid`); manter.
- O operador liga/desliga a IA do tenant; o administrador do tenant continua editando o texto (empresa, regras) — mas **não o modelo nem o teto** (isso é do operador).

### 5.9 Painel do operador (`/admin`)

Telas da v1:
1. **Clientes (tenants):** lista com status, nº de usuários, nº de números conectados, leads, mensagens do mês e gasto de IA do mês.
2. **Novo cliente:** nome, slug, limites (números, usuários), teto de IA; cria o tenant **e** o primeiro administrador (`MASTER` do tenant) com senha temporária mostrada uma vez, e obrigação de trocar no primeiro acesso.
3. **Detalhe do cliente:** editar limites; suspender/reativar; **adicionar número** (cria a instância na Evolution escolhida e mostra o QR code); trocar o servidor de um número; redefinir a senha do administrador; regenerar o segredo do MCP; ligar/desligar a IA e ajustar o teto; ver auditoria.
4. **Servidores Evolution:** cadastrar (url + chave), capacidade, ativo, saúde.
5. **Apagar cliente:** exige digitar o slug; apaga as instâncias na Evolution, depois os dados do tenant (em lotes, por tabela, dentro de transação por etapa). Gravar na `Auditoria`.

Toda ação do painel grava em `Auditoria` (quem, o quê, quando, em qual tenant).

### 5.10 MCP (conector do Claude)

Hoje: um segmento secreto global na URL + faixa de IP da Anthropic (`proxy.ts: protegerMcp`). Passa a ser **um segredo por tenant** (`Tenant.mcpSecret`): o endpoint `/api/mcp/[secret]` acha o tenant pelo segredo e **todas as ferramentas** (`lib/tools/*`) recebem o `tenantId`. Mantém a regra de responder **404** a qualquer recusa, e a trava de IP. A tela de Configurações do tenant mostra a URL do conector do próprio tenant.

### 5.11 Cotas e limites por tenant

- Nº de números de WhatsApp, nº de usuários ativos (conferidos na criação).
- **PDF do playbook** (`PlaybookFile.data` fica no banco): limite de tamanho por arquivo e total por tenant (ex.: 10 MB / 50 MB — **[MINHA ESCOLHA]**, ajustável).
- Teto de IA (5.8).
- Importação do histórico do WhatsApp: **uma por vez por tenant**, e fora do horário de pico quando possível (a Evolution já respondeu 429 sob carga e o cliente em `lib/evolution/client.ts` tem tratamento para isso; importar o histórico de vários tenants ao mesmo tempo é o cenário a evitar).

### 5.12 Segredos

- Criptografar em repouso o token do Pipedrive e a chave de cada `EvolutionServidor` (AES-256-GCM, `SEGREDOS_KEY`).
- Nunca devolver segredo à API de tenant (já é regra para o token do Pipedrive: "nunca volta para o navegador"; manter).
- Variáveis de ambiente da v1: `DATABASE_URL`, `DIRECT_URL`, `DATABASE_CA_CERT`, `AUTH_SECRET`, `AUTH_SECRET_OPERADOR`, `SEGREDOS_KEY`, `WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`, `ANTHROPIC_WORKSPACE_ID` (se a chave for de organização), `BREVO_API_KEY` ou `RESEND_API_KEY`, `EMAIL_REMETENTE`, `CRON_SECRET`, `APP_URL`, `WEBHOOK_BASE_URL` (rede interna, opcional), `ADMIN_OPERADOR_EMAIL`/`ADMIN_OPERADOR_SENHA` (cria o primeiro operador **só se não existir nenhum**, como `criarAdministradorInicial` faz hoje). **Sem** `EVOLUTION_API_URL/KEY/INSTANCE` e sem `MCP_SECRET_PATH` globais.

## 6. O que não muda (aproveitar como está)

Funil, estágios, leads, atividades, calendário, métricas, etiquetas do WhatsApp, playbook, campos próprios, avisos por e-mail e push, ignorar contatos, juntar leads, score, tela "Hoje", mobile responsivo, responsável do lead e da atividade. A regra central do schema continua: **o funil é histórico, não só estado** (`StageTransition`). Só passam a rodar dentro do tenant.

## 7. Como montar a pasta nova

1. Copie o projeto **sem** `.git`, `.env`, `.env.*`, `node_modules`, `.next`, `lib/generated`. **Não copie nenhum segredo nem o banco do cliente.**
2. `git init` e um **repositório novo** no GitHub.
3. Crie um **projeto novo no Supabase** (banco vazio) e um **projeto novo na Railway** (CRM + Evolution). Preencha as variáveis da seção 5.12. **Não reutilize** o banco nem a Evolution de nenhum cliente.
4. Procure e remova o que é de um cliente específico: nome e logo da Resenha TV (`public/brand`), textos da IA ("Lia", "Resenha TV"), cores, `Playbook` pré-preenchido (`lib/playbook-modelo.ts`), qualquer dado de exemplo. Deixe o nome do produto numa constante única.
5. `npm install`, `npx prisma generate`, aplique as 21 migrations existentes e **depois** a migration de multi-tenant (mantenha o histórico; não reescreva as antigas).
6. Rode os testes existentes (`tests/`, `node --test`) e anote o resultado: é a **linha de base** antes de mexer.
7. Mantenha o limite de memória do `start` (R10) e o health check `/api/saude`.

## 8. Plano em fases (cada fase tem critério para passar à seguinte)

**Fase 0 — Base.** Pasta nova funcionando como o CRM atual, banco vazio, deploy na Railway, testes verdes. *Passa quando:* login, funil e um número conectado funcionam na pasta nova.

**Fase 1 — Dados e acesso.** Tabelas novas, `tenantId` em tudo, unicidades compostas, `dbDoTenant`, `contextoAtual()`, regra de lint contra o `prisma` global. Singletons por tenant. *Passa quando:* o projeto compila e os testes de isolamento da Fase 1 (seção 10) passam.

**Fase 2 — Todas as rotas e funções dentro do tenant.** Converter os 68 arquivos / 356 chamadas. Ordem sugerida: `lib/queries.ts`, `lib/deals.ts`, `lib/ingest.ts`, `lib/labels.ts`, `lib/metrics.ts`, `lib/avisos.ts`, `lib/calendario.ts`, `lib/ia/agente.ts`; depois `app/api/**`; por fim páginas (`app/**/page.tsx`). Webhook por instância (5.4), SSE por tenant (5.7), MCP por tenant (5.10). *Passa quando:* a **matriz de isolamento** (seção 10) passa para todas as rotas.

**Fase 3 — Rotinas multi-tenant.** Seção 5.6. *Passa quando:* com 3 tenants de teste, um com a Evolution derrubada de propósito, os outros dois continuam recebendo e a varredura não passa de 1 s de atraso por tenant.

**Fase 4 — Painel do operador.** Seção 5.9, com `Auditoria`. *Passa quando:* você cria um cliente do zero, conecta um número por QR e o cliente entra e usa, sem tocar em banco ou variável.

**Fase 5 — Evolution em pool e IA com teto.** Seções 5.5 e 5.8. *Passa quando:* dois servidores Evolution cadastrados distribuem os números; a IA de um tenant para ao atingir o teto e o aviso de 80% chega.

**Fase 6 — Endurecimento.** RLS do Postgres como segunda barreira (testar o custo de latência antes de adotar), limite de requisições por IP no login, backup e teste de restauração, painel de saúde, teste de carga (seção 11), revisão de segurança por alguém que não escreveu o código. *Passa quando:* checklist da seção 10 completo.

**Fase 7 — Migração dos clientes atuais (projeto à parte).** Seção 12.

## 9. O que fica por conta de quem constrói

Estrutura interna de pastas, nomes de funções, desenho exato das telas do `/admin` (seguir o estilo do CRM atual), estratégia de lotes na exclusão de tenant, escolha do mecanismo de lint (regra ESLint `no-restricted-imports` serve), formato do painel de saúde. Quando o texto diz "ex.:" o número é uma sugestão, não exigência.

## 10. Testes de isolamento (obrigatórios; são o critério de aceite principal)

Crie um banco de teste e dois tenants, **A** e **B**, cada um com usuário, funil, leads, atividades, número, IA configurada.

1. **Matriz de rotas (automática):** liste todas as rotas em `app/api/**/route.ts`. Para cada rota com id na URL, com o login de **B** tente ler, alterar e apagar um recurso de **A**: a resposta deve ser **404** e o recurso, intacto. Para rotas de listagem, a resposta de **B** não pode conter nenhum id de **A**.
2. **Escrita cruzada:** criar um lead/atividade/nota em B apontando para ids de A (`stageId`, `dealId`, `ownerId`, `assignedToId`, `pipelineId`) deve falhar. Este é o IDOR clássico: **`ownerId`/`assignedToId` de outro tenant devem ser recusados** (hoje `responsavelValido` em `lib/equipe.ts` só confere "usuário ativo").
3. **Avisos ao vivo:** abrir `/api/eventos` como B e provocar mudanças em A: B não recebe nada.
4. **Webhook:** evento da instância de A não cria dado em B; instância desconhecida é ignorada; tenant suspenso: descartado com 200.
5. **MCP:** o segredo de A só devolve dados de A; segredo errado: 404.
6. **Operador × tenant:** login de tenant não acessa `/admin`; login de operador não acessa telas de tenant.
7. **Suspensão:** suspender A derruba a sessão de A em até 30 s, a IA para, as rotinas pulam A.
8. **Exclusão:** apagar A não deixa nenhuma linha de A em nenhuma tabela e **não toca em nada de B**.
9. **SQL cru:** teste que falha se aparecer `$queryRaw`/`$executeRaw` fora da lista permitida.
10. **Chaves:** nenhuma resposta da API de tenant contém `apiKey`, `WEBHOOK_SECRET`, `ANTHROPIC_API_KEY` ou o token do Pipedrive.

## 11. Medidas que precisam ser feitas (hoje são suposições)

- **Memória por número conectado na Evolution** (estimei 60 a 120 MB; **não medi**). Conecte 1, 3, 5, 10 números de teste e anote a memória do serviço a cada passo. Isso define `capacidade` do servidor.
- **Carga:** 20 tenants de teste, 1 número cada (pode ser simulado com webhooks falsos), 50 mensagens/min no total. Medir tempo de resposta do funil, atraso da varredura, memória do CRM.
- **Custo por tenant:** CRM compartilhado (~290 MB ≈ US$ 3/mês no total) + Evolution (memória por número) + IA. Preço de referência medido na Railway: ~US$ 10 por GB de RAM por mês.
- **Latência do RLS** antes de adotar (fase 6).

## 12. Migração dos clientes atuais (depois da v1; só como roteiro)

- Os ids são `cuid` (globalmente únicos), então dá para **copiar as linhas mantendo os ids**, só acrescentando o `tenantId`. Ordem: tenant → usuários → funis/estágios → campos próprios → contatos → leads → mensagens → atividades/notas → etiquetas → IA/playbook.
- O problema real é o **WhatsApp**: a sessão da Evolution do cliente antigo não migra com segurança para outra Evolution. Planeje **parear o número de novo** (QR) numa janela combinada com o cliente, e só então apontar o webhook.
- Migre **um cliente por vez**, mantendo o projeto antigo no ar alguns dias como volta. Só então apague o projeto antigo (e pare de pagar por ele).
- Os repositórios antigos têm trabalho não salvo em algumas pastas (BIOMECH, AUMA BAR): **não migre a partir da pasta local**, e sim do banco de produção.

## 13. Decisões pendentes do dono

1. **IA:** quem paga a Anthropic? Teto mensal padrão por tenant? (proposta inicial: US$ 20, ajustável por cliente). **[DECISÃO DO DONO]**
2. **Limites padrão:** números por tenant (proposta: 2), usuários (proposta: 5).
3. **Domínio:** um só para todos (`app.seudominio.com.br`) — proposta da v1. Subdomínio por cliente fica para depois.
4. **Marca:** a v1 mostra o nome do seu produto, não o do cliente. Quer nome/logo do cliente já na v1?
5. **LGPD:** contrato/termo com cada cliente dizendo que você hospeda os dados dele e a IA processa as conversas. Isso é jurídico, fora do código.
6. **Quem opera o painel:** só você, ou mais gente? (a tabela `OperadorPlataforma` já suporta vários).
7. **Backup:** frequência e retenção do banco (o Supabase tem os próprios; confirmar o plano).

## 14. Riscos e como o plano os trata

| Risco | Tratamento |
|---|---|
| Esquecer o filtro de tenant numa consulta | cliente `dbDoTenant` automático + lint + matriz de isolamento + (fase 6) RLS |
| Um servidor Evolution cair e derrubar vários clientes | pool, capacidade moderada, `ConnectionEvent`, alerta; volume de sessões persistente |
| Importação grande de um cliente derrubar a Evolution | uma importação por vez por tenant, fila (`lib/fila.ts`), teste de carga |
| IA gastar além do previsto | teto mensal por tenant, aviso em 80%, parada em 100% |
| Vazamento por aviso ao vivo ou MCP | testes 3 e 5 da seção 10 |
| Instância única do CRM como ponto de falha | aceito na v1 (R3); health check + restart; plano de Redis + trava de líder quando precisar de 2 instâncias |
| Operador com acesso demais | login separado, auditoria de toda ação |
