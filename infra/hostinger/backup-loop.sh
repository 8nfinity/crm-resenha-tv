#!/bin/sh
# Roda dentro do container "backup": uma cópia do banco inteiro (CRM + Evolution)
# por dia, mantendo os últimos BACKUP_DIAS. Formato custom do pg_dump (compacto
# e restaurável com pg_restore).
set -u

DIAS="${BACKUP_DIAS:-14}"
mkdir -p /backups

while true; do
  # Um reinício do container não deve gerar cópia extra: pula se já existe uma
  # de menos de 20 horas.
  if find /backups -name 'crm-*.dump' -mmin -1200 | grep -q .; then
    echo "backup: já existe cópia recente, aguardando."
  else
    arquivo="/backups/crm-$(date +%Y%m%d-%H%M).dump"
    echo "backup: gerando $arquivo"
    # Escreve num arquivo temporário e só renomeia no fim: nunca sobra um
    # arquivo pela metade com cara de backup bom.
    if pg_dump -h postgres -U crm -d crm --format=custom --file="$arquivo.parcial"; then
      mv "$arquivo.parcial" "$arquivo"
      echo "backup: pronto ($(du -h "$arquivo" | cut -f1))"
      find /backups -name 'crm-*.dump' -mtime +"$DIAS" -delete
    else
      echo "backup: FALHOU" >&2
      rm -f "$arquivo.parcial"
    fi
  fi
  sleep 86400
done
