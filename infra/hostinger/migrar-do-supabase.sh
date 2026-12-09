#!/usr/bin/env bash
# Copia o banco do Supabase (schemas `public` = CRM e `evolution_api` = Evolution)
# para o Postgres local desta VPS e CONFERE linha por linha.
#
#   ORIGEM_URL='postgresql://postgres.xxxx:SENHA@aws-...pooler.supabase.com:5432/postgres' \
#     bash migrar-do-supabase.sh
#
# A ORIGEM_URL é a mesma DIRECT_URL do CRM (conexão "session", porta 5432). A
# conexão "direct" db.<projeto>.supabase.co só funciona com IPv6; a VPS usa IPv4,
# então use a do pooler.
#
# Só LÊ do Supabase. Escreve apenas no banco local, e recusa se ele já tiver
# dados do CRM (use --forcar para apagar e refazer o ensaio).
#
# Ensaio: pode rodar com a Railway no ar; as tabelas que recebem mensagem
# (Message, Contact, ConnectionEvent...) terão diferenças pequenas na
# conferência. Na virada de verdade, rode com a Evolution da Railway PARADA, e
# a conferência deve dar zero diferenças.
set -euo pipefail
# Os dumps têm todos os dados: só o dono lê.
umask 077
cd "$(dirname "$0")"

FORCAR=0
[ "${1:-}" = "--forcar" ] && FORCAR=1

if [ -z "${ORIGEM_URL:-}" ]; then
  read -r -s -p "ORIGEM_URL (Supabase, porta 5432; não aparece enquanto digita): " ORIGEM_URL
  echo
fi
export ORIGEM_URL

PG="docker compose exec -T postgres"
IMAGEM_PG="postgres:17-bookworm"
mkdir -p data/dumps
ARQUIVO="data/dumps/supabase-$(date +%Y%m%d-%H%M%S).dump"

echo "== 1/6 Postgres local"
docker compose up -d postgres
for i in $(seq 1 30); do
  $PG pg_isready -U crm -d crm >/dev/null 2>&1 && break
  [ "$i" = 30 ] && { echo "O Postgres local não ficou pronto." >&2; exit 1; }
  sleep 2
done

echo "== 2/6 O banco local está vazio?"
JA_TEM="$($PG psql -U crm -d crm -At -c "select to_regclass('public.\"Deal\"') is not null")"
if [ "$JA_TEM" = "t" ]; then
  LINHAS="$($PG psql -U crm -d crm -At -c 'select count(*) from public."Deal"')"
  if [ "$FORCAR" = 1 ]; then
    echo "Apagando o banco local para refazer (--forcar)."
    docker compose stop crm evolution backup >/dev/null 2>&1 || true
    $PG psql -U crm -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE crm WITH (FORCE)" -c "CREATE DATABASE crm OWNER crm"
  else
    echo "O banco local já tem tabelas do CRM ($LINHAS leads). Recusando. Use --forcar para refazer." >&2
    exit 1
  fi
fi
docker compose stop crm evolution >/dev/null 2>&1 || true

echo "== 3/6 Baixando do Supabase (pg_dump) para $ARQUIVO"
docker run --rm -e ORIGEM_URL "$IMAGEM_PG" sh -c \
  'pg_dump "$ORIGEM_URL" --format=custom --no-owner --no-privileges --schema=public --schema=evolution_api' \
  > "$ARQUIVO"
echo "Tamanho: $(du -h "$ARQUIVO" | cut -f1)"

echo "== 4/6 Restaurando no Postgres local"
# Um aviso do tipo "schema public already exists" é esperado e inofensivo; o que
# decide se deu certo é a conferência do passo 5, não o código de saída.
set +e
$PG pg_restore -U crm -d crm --no-owner --no-privileges < "$ARQUIVO" 2> data/dumps/restauracao.log
CODIGO=$?
set -e
echo "pg_restore terminou com código $CODIGO. Mensagens (se houver):"
sed 's/^/   /' data/dumps/restauracao.log | head -20
$PG psql -U crm -d crm -q -c "ANALYZE"

echo "== 5/6 Conferindo as linhas de TODAS as tabelas (origem x local)"
CONTAGEM="select format('%s.%s', n.nspname, c.relname) || '|' ||
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('public', 'evolution_api') order by 1"
export CONTAGEM
docker run --rm -e ORIGEM_URL -e CONTAGEM "$IMAGEM_PG" sh -c 'psql "$ORIGEM_URL" -At -c "$CONTAGEM"' | sort > data/dumps/contagem-origem.txt
$PG psql -U crm -d crm -At -c "$CONTAGEM" | sort > data/dumps/contagem-local.txt
TABELAS="$(wc -l < data/dumps/contagem-origem.txt)"
if diff -q data/dumps/contagem-origem.txt data/dumps/contagem-local.txt >/dev/null; then
  echo "OK: as $TABELAS tabelas têm exatamente as mesmas contagens."
  RESULTADO=0
else
  echo "DIFERENÇAS (origem < > local):"
  diff data/dumps/contagem-origem.txt data/dumps/contagem-local.txt | head -30 || true
  echo "Em ensaio com a Railway no ar, diferença pequena em Message/Contact/ConnectionEvent é normal."
  echo "Na virada (Railway parada) tem que ser zero."
  RESULTADO=2
fi

echo "== 6/6 Migrations do CRM em dia?"
docker compose run --rm migrar 2>&1 | tail -3 || echo "(a imagem do CRM ainda não foi compilada: rode bash deploy.sh e confira de novo)"

echo
echo "Dump guardado em $ARQUIVO (contém TODOS os dados: não comite nem envie a ninguém)."
exit "$RESULTADO"
