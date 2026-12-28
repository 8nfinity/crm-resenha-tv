#!/usr/bin/env bash
# Copia o banco do Supabase (schemas `public` = CRM e `evolution_api` = Evolution)
# para o Postgres INTERNO da Railway e CONFERE linha por linha.
#
# Feito para rodar DENTRO de um container `postgres:17-bookworm` (que já traz
# pg_dump, pg_restore e psql), num serviço descartável da Railway.
#
# Variáveis (configure no serviço descartável; nunca grave em arquivo):
#   ORIGEM_URL   Supabase, conexão "session" do pooler, porta 5432
#                (postgresql://postgres.<ref>:SENHA@aws-...pooler.supabase.com:5432/postgres)
#   DESTINO_URL  URL PRIVADA do Postgres da Railway
#                (postgresql://postgres:SENHA@postgres.railway.internal:5432/railway)
#   FORCAR=1     (opcional) apaga os schemas public e evolution_api do destino e refaz
#   DORMIR=1     (opcional) no fim, fica dormindo em vez de sair
#
# Início do serviço (Start Command), a partir da raiz do repositório:
#   bash infra/railway-interno/migrar.sh
# ou, se o serviço for criado só com a imagem postgres:17-bookworm e sem o repo,
# cole o conteúdo deste arquivo no comando de início: bash -c '<conteúdo>'.
#
# POLÍTICA DE REINÍCIO (escolha feita): o script IMPRIME O RESULTADO E SAI.
#   Código 0 = conferência OK; 1 = erro/recusa; 2 = contagens diferentes.
#   Quem chama deve configurar a política de reinício do serviço como "Never"
#   (railway.json: "restartPolicyType": "NEVER"; ou ON_FAILURE com poucas
#   tentativas, para repetir só se falhar). Com "Always" o serviço rodaria de
#   novo em loop (a 2ª volta recusaria, pois o destino já tem dados, mas é ruído).
#   Se preferir que o container fique de pé para ler os logs com calma, defina
#   DORMIR=1: ele imprime o resultado e fica em `sleep infinity`.
#
# Só LÊ do Supabase. Nunca imprime as URLs.
set -uo pipefail
umask 077

: "${ORIGEM_URL:?Defina ORIGEM_URL (Supabase, porta 5432)}"
: "${DESTINO_URL:?Defina DESTINO_URL (URL privada do Postgres da Railway)}"
FORCAR="${FORCAR:-0}"
DORMIR="${DORMIR:-0}"
export PGCONNECT_TIMEOUT=30

DIR="$(mktemp -d /tmp/migracao.XXXXXX)"
DUMP="$DIR/supabase.dump"

# Tira as URLs (e as senhas delas) de qualquer mensagem de erro antes de mostrar.
limpa() {
  local linha
  while IFS= read -r linha; do
    linha="${linha//"$ORIGEM_URL"/<ORIGEM_URL>}"
    linha="${linha//"$DESTINO_URL"/<DESTINO_URL>}"
    printf '%s\n' "$linha"
  done
}

encerrar() {
  local codigo="$1"
  rm -f "$DUMP"
  if [ "$DORMIR" = 1 ]; then
    echo "DORMIR=1: o container fica de pé para você ler os logs (código de saída seria $codigo)."
    exec sleep infinity
  fi
  exit "$codigo"
}

falhar() {
  echo "ERRO: $*" >&2
  encerrar 1
}

# psql sem rodapé de erro vazando URL: tudo passa por limpa quando é erro.
ori() { psql "$ORIGEM_URL" -X -At -v ON_ERROR_STOP=1 "$@"; }
des() { psql "$DESTINO_URL" -X -At -v ON_ERROR_STOP=1 "$@"; }

CONTAGEM="select format('%s.%s', n.nspname, c.relname) || '|' ||
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('public', 'evolution_api') order by 1"

# Índices e sequências por schema: pega um restore que perdeu estrutura.
ESTRUTURA="select 'indices|' || schemaname || '|' || count(*) from pg_indexes
  where schemaname in ('public','evolution_api') group by schemaname
  union all
  select 'sequencias|' || schemaname || '|' || count(*) from pg_sequences
  where schemaname in ('public','evolution_api') group by schemaname order by 1"

echo "== 0/6 Ferramentas e conexões"
for f in pg_dump pg_restore psql; do
  command -v "$f" >/dev/null || falhar "$f não encontrado (use a imagem postgres:17-bookworm)."
done
VERSAO_ORIGEM="$(ori -c 'show server_version' 2> "$DIR/erro.txt")" \
  || { limpa < "$DIR/erro.txt" >&2; falhar "não conectei na ORIGEM (Supabase). Projeto pausado/apagado, senha trocada ou URL errada (use a conexão session, porta 5432)."; }
VERSAO_DESTINO="$(des -c 'show server_version' 2> "$DIR/erro.txt")" \
  || { limpa < "$DIR/erro.txt" >&2; falhar "não conectei no DESTINO (Postgres da Railway). Confira se é a URL privada e se o serviço está no mesmo projeto."; }
echo "Origem: Postgres $VERSAO_ORIGEM | Destino: Postgres $VERSAO_DESTINO"

echo "== 1/6 O destino está vazio?"
TEM_DEAL="$(des -c "select to_regclass('public.\"Deal\"') is not null" 2>/dev/null)"
LINHAS_DEAL=0
[ "$TEM_DEAL" = "t" ] && LINHAS_DEAL="$(des -c 'select count(*) from public."Deal"')"
TOTAL_DESTINO="$(des -c "select coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint),0)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('public','evolution_api')")"
if [ "$LINHAS_DEAL" -gt 0 ] || [ "${TOTAL_DESTINO:-0}" -gt 0 ]; then
  if [ "$FORCAR" = 1 ]; then
    echo "FORCAR=1: apagando os schemas public e evolution_api do destino ($LINHAS_DEAL leads, $TOTAL_DESTINO linhas no total)."
    des -c "DROP SCHEMA IF EXISTS evolution_api CASCADE" -c "DROP SCHEMA IF EXISTS public CASCADE" -c "CREATE SCHEMA public" 2> "$DIR/erro.txt" \
      || { limpa < "$DIR/erro.txt" >&2; falhar "não consegui limpar o destino."; }
  else
    echo "O destino já tem dados do CRM ($LINHAS_DEAL leads, $TOTAL_DESTINO linhas nas tabelas). Recusando. Use FORCAR=1 para apagar e refazer." >&2
    encerrar 1
  fi
elif [ "$TEM_DEAL" = "t" ]; then
  echo "O destino tem as tabelas, mas sem nenhuma linha (ex.: criadas por migrate). Apagando os schemas para o restore entrar limpo."
  des -c "DROP SCHEMA IF EXISTS evolution_api CASCADE" -c "DROP SCHEMA IF EXISTS public CASCADE" -c "CREATE SCHEMA public" 2> "$DIR/erro.txt" \
    || { limpa < "$DIR/erro.txt" >&2; falhar "não consegui limpar o destino."; }
else
  echo "Destino vazio."
fi

echo "== 2/6 Baixando do Supabase (pg_dump)"
if ! pg_dump "$ORIGEM_URL" --format=custom --no-owner --no-privileges --schema=public --schema=evolution_api --file="$DUMP" 2> "$DIR/erro.txt"; then
  limpa < "$DIR/erro.txt" >&2
  falhar "pg_dump falhou."
fi
echo "Dump: $(du -h "$DUMP" | cut -f1)"

echo "== 3/6 Restaurando no Postgres da Railway (pg_restore)"
# Um aviso do tipo "schema public already exists" é esperado e inofensivo; o que
# decide se deu certo é a conferência do passo 4, não o código de saída.
pg_restore --dbname="$DESTINO_URL" --no-owner --no-privileges "$DUMP" 2> "$DIR/restauracao.log"
CODIGO_RESTORE=$?
echo "pg_restore terminou com código $CODIGO_RESTORE. Mensagens (primeiras 20, se houver):"
limpa < "$DIR/restauracao.log" | head -20 | sed 's/^/   /'
rm -f "$DUMP"   # os dados já estão no destino; não deixa cópia em disco

echo "== 4/6 Conferindo as linhas de TODAS as tabelas (origem x destino)"
ori -c "$CONTAGEM" 2> "$DIR/erro.txt" | sort > "$DIR/origem.txt" || true
des -c "$CONTAGEM" 2>> "$DIR/erro.txt" | sort > "$DIR/destino.txt" || true
ori -c "$ESTRUTURA" 2>> "$DIR/erro.txt" | sort > "$DIR/est-origem.txt" || true
des -c "$ESTRUTURA" 2>> "$DIR/erro.txt" | sort > "$DIR/est-destino.txt" || true
[ -s "$DIR/erro.txt" ] && limpa < "$DIR/erro.txt" >&2
TABELAS="$(wc -l < "$DIR/origem.txt")"
RESULTADO=0
if [ "$TABELAS" -eq 0 ]; then
  echo "A contagem da origem veio vazia: não dá para conferir." >&2
  RESULTADO=1
else
  if ! diff -q "$DIR/origem.txt" "$DIR/destino.txt" >/dev/null; then
    echo "DIFERENÇAS nas linhas (< origem, > destino):"
    diff "$DIR/origem.txt" "$DIR/destino.txt" | head -40
    RESULTADO=2
  fi
  if ! diff -q "$DIR/est-origem.txt" "$DIR/est-destino.txt" >/dev/null; then
    echo "DIFERENÇAS na estrutura (índices/sequências; < origem, > destino):"
    diff "$DIR/est-origem.txt" "$DIR/est-destino.txt" | head -20
    RESULTADO=2
  fi
fi

echo "== 5/6 ANALYZE no destino"
des -c "ANALYZE" > /dev/null 2> "$DIR/erro.txt" || { limpa < "$DIR/erro.txt" >&2; echo "ANALYZE falhou (não impede o uso)."; }

echo "== 6/6 Resumo"
if [ "$RESULTADO" = 0 ]; then
  echo "$TABELAS tabelas conferidas, linha por linha igual na origem e no destino."
  grep -E '^public\.(Deal|Contact|Message|User)\|' "$DIR/destino.txt" | sed 's/^/   /' || true
  echo "CONFERENCIA OK"
else
  echo "CONFERENCIA COM DIFERENCAS (código $RESULTADO). Se o Supabase recebia mensagens durante a cópia, pequenas diferenças em Message/Contact/ConnectionEvent são normais: pare a Evolution e rode de novo com FORCAR=1."
fi
encerrar "$RESULTADO"
