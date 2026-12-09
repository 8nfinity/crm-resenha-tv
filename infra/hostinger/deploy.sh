#!/usr/bin/env bash
# Publica a versão atual do CRM na VPS. Rode dentro de infra/hostinger:  bash deploy.sh
#
# Dois jeitos, conforme a CRM_IMAGE no .env:
#   - sem CRM_IMAGE: puxa o código do GitHub e COMPILA aqui (leva uns minutos e
#     pesa na CPU única; o CRM fica lento durante a compilação);
#   - com CRM_IMAGE=ghcr.io/...: baixa a imagem que o GitHub já compilou
#     (workflow "Publicar imagem do CRM"). Não pesa na VPS.
set -euo pipefail
cd "$(dirname "$0")"

[ -f .env ] || { echo "Falta o arquivo .env (copie de .env.example)." >&2; exit 1; }
# Só lê a CRM_IMAGE. Não faz "source" do .env inteiro: valores com espaço ou
# símbolos (ex.: EMAIL_REMETENTE="CRM <x@y>") quebrariam o shell.
CRM_IMAGE="$(grep -E '^CRM_IMAGE=' .env | tail -n1 | cut -d= -f2- || true)"

if [ -n "${CRM_IMAGE:-}" ] && [[ "$CRM_IMAGE" == */* ]]; then
  echo "== Baixando a imagem $CRM_IMAGE"
  docker compose pull crm
else
  echo "== Atualizando o código"
  git -C ../.. pull --ff-only
  echo "== Compilando a imagem (pode levar vários minutos)"
  docker compose build crm evolution
fi

echo "== Subindo (migrations, depois CRM)"
docker compose up -d

echo "== Esperando o CRM ficar saudável"
for i in $(seq 1 40); do
  estado="$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q crm)" 2>/dev/null || echo "?")"
  [ "$estado" = "healthy" ] && { echo "CRM saudável."; break; }
  [ "$i" = 40 ] && { echo "CRM não ficou saudável a tempo. Veja: docker compose logs --tail=80 crm" >&2; exit 1; }
  sleep 5
done

docker image prune -f >/dev/null
docker compose ps
