#!/usr/bin/env bash
# Prepara a VPS (Debian/Ubuntu) para o CRM. Rode como root: sudo bash preparar-vps.sh
#
# Pensado para uma máquina que JÁ tem outro sistema rodando: primeiro só
# mostra o que existe, e cada mudança pede confirmação. Não mexe em firewall,
# em Docker já instalado nem no que está nas portas 80/443.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode como root: sudo bash $0" >&2
  exit 1
fi

confirmar() {
  local resposta
  read -r -p "$1 [s/N] " resposta
  [ "${resposta,,}" = "s" ]
}

echo "== Sistema"
. /etc/os-release
echo "$PRETTY_NAME | $(nproc) vCPU | $(free -h | awk '/Mem:/ {print $2 " de RAM, " $7 " disponível"}')"
echo "Disco: $(df -h / | awk 'NR==2 {print $4 " livres de " $2}')"

echo
echo "== Portas em uso (programa que atende cada uma)"
ss -tlnp | awk 'NR==1 || /:(80|443|3000|5432|8080) /' || true
for p in 80 443; do
  if ss -tln | awk '{print $4}' | grep -qE "[:.]$p$"; then
    echo "AVISO: a porta $p já está em uso. NÃO use o perfil 'caddy'; aponte o proxy que já existe para 127.0.0.1:<CRM_PORTA> (README)."
  fi
done
if ss -tln | awk '{print $4}' | grep -qE "[:.]3000$"; then
  echo "AVISO: a porta 3000 já está em uso. Defina CRM_PORTA no .env (ex.: 3100)."
fi

echo
echo "== Docker"
if command -v docker >/dev/null 2>&1; then
  echo "Docker já instalado: $(docker --version)"
else
  echo "Docker não está instalado."
  if confirmar "Instalar o Docker pelo script oficial (get.docker.com)?"; then
    curl -fsSL https://get.docker.com | sh
  else
    echo "Sem Docker não há como continuar."; exit 1
  fi
fi
docker compose version >/dev/null 2>&1 || { echo "Falta o plugin 'docker compose'. Instale docker-compose-plugin." >&2; exit 1; }

echo
echo "== Memória virtual (swap)"
if [ -n "$(swapon --show --noheadings)" ]; then
  echo "Já existe swap: $(swapon --show --noheadings | awk '{print $1 " " $3}' | paste -sd, -)"
else
  echo "Sem swap. Com 4 GB de RAM, a compilação do CRM e os picos da Evolution se beneficiam de 2 GB de swap."
  if confirmar "Criar /swapfile de 2 GB?"; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    echo "Swap criado."
  fi
fi

echo
echo "== Próximos passos"
echo "1) cd infra/hostinger && cp .env.example .env && nano .env"
echo "2) bash deploy.sh"
echo "3) bash verificar.sh"
echo "Firewall: se for usar, libere só 22, 80 e 443 (ufw allow 22,80,443/tcp). Este script não altera o firewall."
