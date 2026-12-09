#!/usr/bin/env bash
# Restaura um backup (data/backups/crm-*.dump ou data/dumps/supabase-*.dump)
# NO LUGAR do banco atual. DESTRUTIVO: o que está no banco hoje é apagado.
#
#   bash restaurar.sh data/backups/crm-20261210-0300.dump
set -euo pipefail
cd "$(dirname "$0")"

ARQUIVO="${1:-}"
[ -n "$ARQUIVO" ] && [ -f "$ARQUIVO" ] || { echo "Uso: bash restaurar.sh <arquivo.dump>" >&2; exit 1; }

echo "Isto APAGA o banco atual (CRM e Evolution) e põe no lugar o conteúdo de:"
echo "  $ARQUIVO ($(du -h "$ARQUIVO" | cut -f1))"
read -r -p "Digite SIM para continuar: " resposta
[ "$resposta" = "SIM" ] || { echo "Cancelado."; exit 1; }

PG="docker compose exec -T postgres"

echo "== Parando CRM, Evolution e backup"
docker compose stop crm evolution backup

echo "== Recriando o banco"
$PG psql -U crm -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS crm WITH (FORCE)" \
  -c "CREATE DATABASE crm OWNER crm"

echo "== Restaurando"
set +e
$PG pg_restore -U crm -d crm --no-owner --no-privileges < "$ARQUIVO" 2> /tmp/restauracao.log
set -e
head -10 /tmp/restauracao.log | sed 's/^/   /' || true
$PG psql -U crm -d crm -q -c "ANALYZE"

echo "== Subindo de novo"
docker compose up -d
echo "Conferido? Rode: bash verificar.sh"
