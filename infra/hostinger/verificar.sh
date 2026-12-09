#!/usr/bin/env bash
# Confere se a instalação está de pé: containers, banco, CRM, Evolution e a
# ligação entre eles. Só lê; não muda nada.  bash verificar.sh
cd "$(dirname "$0")"

PG="docker compose exec -T postgres psql -U crm -d crm -At"
falhas=0
ok()   { echo "  OK     $1"; }
erro() { echo "  FALHOU $1"; falhas=$((falhas + 1)); }

echo "== Containers"
docker compose ps --format 'table {{.Service}}\t{{.State}}\t{{.Health}}'
for s in postgres crm evolution backup; do
  estado="$(docker compose ps --format '{{.State}}' "$s" 2>/dev/null | head -n1)"
  [ "$estado" = "running" ] && ok "$s rodando" || erro "$s não está rodando ($estado)"
done

echo "== Banco"
versao="$($PG -c 'show server_version' 2>/dev/null)"
[ -n "$versao" ] && ok "Postgres $versao" || erro "não consegui consultar o Postgres"
[ "$($PG -c 'show timezone' 2>/dev/null)" = "UTC" ] && ok "fuso do banco: UTC (igual ao Supabase)" || erro "fuso do banco não é UTC (as métricas dependem disso)"
[ "$($PG -c "select datcollate from pg_database where datname='crm'" 2>/dev/null)" = "en_US.utf8" ] && ok "ordem alfabética: en_US.utf8 (igual ao Supabase)" || erro "locale do banco não é en_US.utf8"
for t in 'public."Deal"' 'public."Message"' 'public."User"'; do
  n="$($PG -c "select count(*) from $t" 2>/dev/null)"
  [ -n "$n" ] && ok "$t: $n linhas" || erro "tabela $t não existe (migrations/restauração?)"
done
[ "$($PG -c "select count(*) from information_schema.schemata where schema_name='evolution_api'" 2>/dev/null)" = "1" ] && ok "schema evolution_api existe" || erro "schema evolution_api não existe (a Evolution ainda não subiu?)"

echo "== CRM"
porta="$(grep -E '^CRM_PORTA=' .env 2>/dev/null | cut -d= -f2)"; porta="${porta:-3000}"
saude="$(curl -s -m 10 "http://127.0.0.1:$porta/api/saude" || true)"
echo "$saude" | grep -q '"ok":true' && ok "/api/saude: $saude" || erro "/api/saude não respondeu ok ($saude)"

echo "== CRM → Evolution (rede interna)"
res="$(docker compose exec -T crm node -e "fetch('http://evolution:8080/').then(async r=>console.log(r.status)).catch(e=>console.log('ERRO '+(e.cause&&e.cause.code||e.message)))" 2>&1 | tail -1)"
[ "$res" = "200" ] && ok "a Evolution respondeu 200" || erro "a Evolution não respondeu ($res)"

echo "== Erros recentes nos logs"
for s in crm evolution; do
  n="$(docker compose logs --since 10m "$s" 2>&1 | grep -ciE 'error|fatal|heap out of memory' || true)"
  echo "  $s: $n linha(s) com 'error/fatal' nos últimos 10 min"
done

echo
if [ "$falhas" -eq 0 ]; then echo "Tudo certo."; else echo "$falhas verificação(ões) falharam."; exit 1; fi
