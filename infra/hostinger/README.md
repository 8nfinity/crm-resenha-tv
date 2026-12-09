# CRM na Hostinger (VPS KVM 1) — CRM + Evolution + Postgres local

Tira o CRM da Railway e o banco do Supabase e roda tudo numa VPS da Hostinger,
com Docker. O banco passa a ser um Postgres na própria máquina (mesma rede
interna do CRM: cada consulta cai de ~200 ms para quase zero).

> **Estado deste material:** escrito e revisado, mas **a imagem e os scripts não
> foram executados** (a máquina onde foram feitos não tem Docker). Os scripts passaram
> na checagem de sintaxe; o primeiro teste de verdade é o **ensaio** da seção 4.
> Faça-o antes da virada.

## O que sobe

| Serviço | O que é | Memória máx. |
|---|---|---|
| `postgres` | Postgres 17 (um banco só: schema `public` = CRM, `evolution_api` = Evolution) | 512 MB |
| `migrar` | aplica as migrations e termina | — |
| `crm` | o CRM (Next.js), só em `127.0.0.1:3000` | 640 MB |
| `evolution` | Evolution API 2.3.7 com a correção das etiquetas, sem porta pública | 640 MB |
| `backup` | `pg_dump` diário, guarda 14 dias em `data/backups/` | 128 MB |
| `caddy` | HTTPS automático. **Opcional** (perfil `caddy`) | 128 MB |

Total máximo ~1,9 GB de 4 GB. Sem Redis (a Railway também não usava).

## 1. Antes de começar

Na VPS você já tem outro sistema. Este material convive com ele, **desde que**:

1. **Portas 80/443:** só um programa atende. Se já existe Nginx/Caddy/Traefik, **não** use o perfil `caddy`: aponte o proxy existente para `127.0.0.1:3000` (seção 5-B).
2. **Porta 3000:** se estiver ocupada, defina `CRM_PORTA=3100` no `.env`.
3. **Memória:** rode `free -h` e `docker stats --no-stream`. Some o que o sistema atual usa com ~1,9 GB deste. Passando de ~3,2 GB, não cabe com folga.
4. **Não use o Postgres que já existe lá.** Este compose cria o próprio, em volume separado (`crm-resenha_pgdata`).
5. Nada aqui apaga ou altera contêineres que não sejam deste projeto (`name: crm-resenha`).

Peça/anote: **o domínio** (ex.: `crm.seudominio.com.br`) com registro **A** apontando para o IP da VPS.

## 2. Instalar na VPS

```bash
# como root, na VPS
git clone https://github.com/8nfinity/crm-resenha-tv.git /opt/crm-resenha
cd /opt/crm-resenha/infra/hostinger
sudo bash preparar-vps.sh      # mostra o que existe e pergunta antes de cada mudança
```

> Use `git clone`. Não copie arquivos de um Windows: os `.sh` precisam de quebra de linha LF
> (o `.gitattributes` garante isso no clone).

### O arquivo `.env`

Já existe um **`infra/hostinger/.env` gerado** na sua máquina (pasta do projeto), com
os valores da Railway (AUTH_SECRET, WEBHOOK_SECRET, chave da Evolution, MCP, Anthropic…) e uma
`POSTGRES_PASSWORD` nova. **Falta só `DOMINIO=`.** Ele não vai para o GitHub (`.gitignore`).
Envie para a VPS pelo seu computador (cole o conteúdo com `nano .env`, ou `scp`):

```bash
scp infra/hostinger/.env root@IP-DA-VPS:/opt/crm-resenha/infra/hostinger/.env
```

Reaproveitar os valores da Railway mantém válidos o login dos usuários, o conector MCP
e o webhook. **Faltam na Railway** (então os avisos por e-mail seguem desligados, como hoje):
`BREVO_API_KEY`/`RESEND_API_KEY`/`EMAIL_REMETENTE`.

## 3. Compilar e subir

Dois jeitos (veja `deploy.sh`):

- **Compilar na VPS** (padrão, sem configurar nada): `bash deploy.sh`. Leva vários minutos e pesa
  na CPU única; o `next build` usa até ~1,5 GB. Com o swap de 2 GB que o `preparar-vps.sh` oferece, passa.
- **Compilar no GitHub** (recomendado se o sistema atual na VPS for sensível a travar): em
  GitHub → *Actions* → **Publicar imagem do CRM** → *Run workflow*. Depois, na VPS, coloque no `.env`
  `CRM_IMAGE=ghcr.io/8nfinity/crm-resenha-tv:latest` e rode `bash deploy.sh`. Repositório privado:
  `docker login ghcr.io -u 8nfinity` com um token (*read:packages*).

Depois: `bash verificar.sh`.

## 4. ENSAIO (obrigatório antes da virada)

Objetivo: provar que o banco copia certo e que o CRM sobe lendo o banco local, **sem mexer no que está em produção**.

1. Suba só o banco: `docker compose up -d postgres`
2. Copie o Supabase (só **lê** de lá):
   ```bash
   ORIGEM_URL='postgresql://postgres.xxxx:SENHA@aws-1-us-west-2.pooler.supabase.com:5432/postgres' \
     bash migrar-do-supabase.sh
   ```
   `ORIGEM_URL` é a `DIRECT_URL` do CRM na Railway (porta **5432**; a conexão `db.<projeto>.supabase.co` só funciona com IPv6).
   O script baixa (`pg_dump`), restaura e **compara a contagem de linhas de todas as tabelas**
   (hoje: ~21 mil mensagens, ~1.900 contatos, banco de ~166 MB). No ensaio, com a Railway no ar, pequena
   diferença em `Message`/`Contact`/`ConnectionEvent` é normal.
3. `bash deploy.sh` e `bash verificar.sh`.
4. **Não conecte o WhatsApp no ensaio.** Dois servidores com o mesmo número disputam a sessão e o
   WhatsApp derruba um deles. Acesse o CRM pelo domínio (ou túnel) só para conferir login, funil, leads e mensagens.
5. Repita o passo 2 com `--forcar` quando quiser refazer do zero.

## 5. Domínio e HTTPS

**A) VPS sem outro proxy:** `docker compose --profile caddy up -d` (o Caddy emite o certificado sozinho; o domínio já precisa apontar para o IP).

**B) VPS com Nginx já instalado** — site novo apontando para o CRM:

```nginx
server {
    server_name crm.seudominio.com.br;
    client_max_body_size 26m;                 # PDF do playbook até 25 MB

    location / {
        proxy_pass http://127.0.0.1:3000;     # CRM_PORTA
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;                      # o conector MCP confere o IP
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;                  # avisos ao vivo (SSE)
        proxy_read_timeout 3600s;
    }
    # certificado: certbot --nginx -d crm.seudominio.com.br
}
```

**C) VPS com Caddy/Traefik:** reverse proxy para `127.0.0.1:3000`, com `flush_interval -1` na rota `/api/eventos`.

## 6. Virada (migração de verdade)

Combine uma janela calma (ex.: madrugada). O WhatsApp fica **fora do ar por ~10 a 20 minutos**.

**Importante — mensagens no intervalo:** o que chegar nos números entre parar a Evolution
da Railway e parear na VPS **pode não aparecer** no CRM (o WhatsApp só reentrega o histórico
recente de forma limitada num aparelho recém-pareado). Por isso a janela calma.

1. **Parar a escrita na Railway:** serviço `evolution` → *Settings* → *Remove Deployment* (ou `railway down`). Parar o CRM da Railway também.
2. **Cópia final do banco** (agora com a origem parada; deve dar **zero diferenças**):
   ```bash
   ORIGEM_URL='...' bash migrar-do-supabase.sh --forcar
   ```
3. `bash deploy.sh` (se já estiver no ar, só `docker compose up -d`).
4. **Apontar o domínio** para a VPS (se for o mesmo que já usava, troque o registro A).
5. **Parear o WhatsApp de novo.** CRM → *Conexão* → para cada número, **Conectar** → escanear o QR.
   O CRM recria a instância, configura o webhook (rede interna: `http://crm:3000`) e a rotina de 10 min confere depois.
   - *Alternativa sem QR (não garantida):* copiar a pasta de sessões `/evolution/instances` da Railway para o volume `crm-resenha_evolution_instances` antes do passo 3. Exige acesso ao volume da Railway; se não funcionar, o QR resolve.
6. **Conferir** (seção 8) e mandar uma mensagem de teste para cada número.
7. **Manter a Railway e o Supabase por ~7 dias** (parados, sem tráfego). Só depois cancele.

**Voltar atrás (rollback):** reponha o deployment da Railway e o `DATABASE_URL` aponta para o Supabase, que
**continua intacto** (o script só lê dele). O que foi escrito na VPS depois da virada não volta para o Supabase.

## 7. Dia a dia

| Tarefa | Comando (em `infra/hostinger`) |
|---|---|
| Atualizar o CRM | `bash deploy.sh` |
| Ver o estado | `bash verificar.sh` |
| Logs | `docker compose logs -f --tail=100 crm` (ou `evolution`) |
| Reiniciar | `docker compose restart crm` |
| Criar usuário | `docker compose exec crm npm run usuario:criar` |
| Restaurar backup | `bash restaurar.sh data/backups/crm-AAAAMMDD-HHMM.dump` |

### Backup

O sidecar `backup` salva todo dia em `data/backups/` (14 dias). **Isso fica na mesma máquina:
se o disco morrer, o backup vai junto.** Copie para fora, por exemplo uma vez por dia no seu computador:

```bash
scp -r root@IP-DA-VPS:/opt/crm-resenha/infra/hostinger/data/backups ./backups-crm
```

e ative os **backups/snapshots da própria Hostinger** no painel da VPS. **Teste a restauração**
(`restaurar.sh`) uma vez, no ensaio: backup que nunca foi restaurado não é garantia.

## 8. Como saber que deu certo

`bash verificar.sh` confere: containers de pé; Postgres em **UTC** e locale **en_US.utf8** (como o Supabase: as métricas
e a ordem alfabética dependem disso); tabelas com dados; `/api/saude`; CRM alcançando a Evolution pela rede interna;
erros nos logs. Depois, à mão:

- entrar no CRM, abrir o funil, um lead com conversa, *Hoje* e *Métricas*;
- *Configurações → Conexão*: os números como **conectados**;
- mandar mensagem para um número e ver chegar (aviso ao vivo) e mover um lead por etiqueta.

## 9. O que mudou no desenho em relação à Railway (e por quê)

- **Postgres 17 Debian** (não Alpine) com `en_US.utf8` e `timezone=UTC`, para o banco se comportar como o do Supabase.
- **`DATABASE_SSL=false`:** CRM e banco na mesma rede interna.
- **CRM→Evolution e Evolution→CRM pela rede interna** (`http://evolution:8080`, `http://crm:3000`): sem tráfego pela internet.
- **Memória do Node limitada a 256 MB de heap** (script `start`, como na Railway) e `mem_limit` por container para um serviço
  não derrubar o outro nem o sistema que já está na VPS.
- **Sem Redis**, igual à Railway (cache local da Evolution).
- Variáveis opcionais ficam **comentadas** no `.env` (variável vazia é "definida" no código; `MCP_ALLOWED_CIDRS` vazia bloquearia o conector do Claude).

## 10. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `crm` reinicia em loop | `docker compose logs crm`: costuma ser `.env` incompleto ou o banco sem restaurar |
| "Evolution não respondeu" no `verificar.sh` | a Evolution ainda está subindo (leva ~1 min) ou `EVOLUTION_API_KEY` ≠ `AUTHENTICATION_API_KEY` |
| QR code não aparece | `docker compose logs evolution`; confira o volume de sessões |
| `pg_dump` não conecta no Supabase | URL com porta 6543 (use **5432**) ou a conexão `db.*.supabase.co` (IPv6) |
| Conector do Claude (MCP) não conecta | `MCP_ALLOWED_CIDRS` vazia/ausente com a trava ligada, ou o proxy não repassa `X-Real-IP` |
| Avisos ao vivo não atualizam | proxy com buffer ligado (veja `proxy_buffering off`) |
| Compilação trava a VPS | use o workflow do GitHub (seção 3) |
