#!/usr/bin/env bash
# Smoke test post-deploy: ¿la API desplegada responde de verdad?
# Uso: bash scripts/smoke_test.sh [URL_API] [URL_WEB]
#   bash scripts/smoke_test.sh                                   -> API local (5500)
#   bash scripts/smoke_test.sh https://energia-api.onrender.com https://energia-web.onrender.com
# Termina con exit 0 y "OK" si todo va bien; con exit distinto de 0 en cuanto algo falla.
set -euo pipefail
API=${1:-http://127.0.0.1:5500}
API=${API%/}
WEB=${2:-}

# 90 s en la primera llamada: margen para el arranque en frío del plan gratuito
echo "-> $API/health"
curl -sf --max-time 90 "$API/health" | grep -q '"status":"ok"'

echo "-> $API/forecast"
curl -sf --max-time 60 "$API/forecast" | grep -q '"mejores_horas"'

echo "-> $API/quality"
curl -sf --max-time 60 "$API/quality" | grep -q '"mae'

if [ -n "$WEB" ]; then
  echo "-> ${WEB%/}/_stcore/health"
  curl -sf --max-time 90 "${WEB%/}/_stcore/health" | grep -q ok
fi

echo OK
