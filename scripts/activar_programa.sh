#!/usr/bin/env bash
# Activa en circuito.m2solvex.com lo que hoy está apagado:
#   - leads («Gestionádmelo vosotros»), la recompensa 50 € + 50 € y «una firma» (encargo + cartas en un PDF);
#   - Datadis, solo si en ~/.config/circuito/env hay DATADIS_USUARIO y DATADIS_CLAVE (tus credenciales).
# No arranca si los términos o las bases tienen huecos del titular ([NIF], [razón social]…).
#
# Antes de lanzarlo, crea ~/.config/circuito/env (permisos 600) con, al menos:
#   TITULAR=Nombre Apellido (o razón social), tal como irá en los documentos
# y, cuando tengas el alta en Datadis (y, si hace falta, el acuerdo de partner):
#   DATADIS_USUARIO=tu NIF
#   DATADIS_CLAVE=tu contraseña de Datadis
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
PUB="$RAIZ/frontend/public"
CONF="$HOME/.config/circuito"
ENV="$CONF/env"

if grep -nE '\[(razón social|Nombre y apellidos o razón social|NIF|domicilio|email|titular|registro|ciudad|fecha de inicio|fecha de fin|importe|número)\]' "$PUB/terminos.html" "$PUB/recompensa.html"; then
  echo "✋ Faltan datos del titular en las páginas de arriba. Rellénalos y vuelve a lanzar el script." >&2
  exit 1
fi
mkdir -p "$CONF"; chmod 700 "$CONF"
[ -f "$ENV" ] || { umask 077; : > "$ENV"; }
chmod 600 "$ENV"
grep -q '^TITULAR=' "$ENV" || { echo "✋ Falta TITULAR=… en $ENV" >&2; exit 1; }
grep -q '^ADMIN_TOKEN=' "$ENV" || printf 'ADMIN_TOKEN=%s\n' "$(openssl rand -hex 24)" >> "$ENV"
grep -q '^LEADS_ACTIVOS=' "$ENV" || echo 'LEADS_ACTIVOS=1' >> "$ENV"
TITULAR="$(grep '^TITULAR=' "$ENV" | cut -d= -f2-)"

if grep -q '^DATADIS_USUARIO=' "$ENV" && grep -q '^DATADIS_CLAVE=' "$ENV"; then
  grep -q '^DATADIS_MODE=' "$ENV" || echo 'DATADIS_MODE=real' >> "$ENV"
  grep -q '^DATADIS_ACTIVO=' "$ENV" || echo 'DATADIS_ACTIVO=1' >> "$ENV"
  echo "· Datadis: activado con tus credenciales (modo real)."
else
  echo "· Datadis: sin credenciales todavía; «una firma» funciona sin la consulta oficial."
fi

mkdir -p "$HOME/.config/systemd/user/circuito-api.service.d"
printf '[Service]\nEnvironmentFile=%s\n' "$ENV" > "$HOME/.config/systemd/user/circuito-api.service.d/programa.conf"

cd "$RAIZ/frontend"
VITE_LEADS=1 VITE_UNA_FIRMA=1 VITE_TITULAR="$TITULAR" \
VITE_RECOMPENSA="50 € para ti y 50 € para la pyme que invitas" npx vite build --outDir dist-prod
systemctl --user daemon-reload
systemctl --user restart circuito-api circuito-web
echo "✅ Activado para «$TITULAR». Ver los leads (solo desde esta máquina):"
echo "   curl -s -H \"X-Admin-Token: \$(grep ADMIN_TOKEN $ENV | cut -d= -f2)\" http://127.0.0.1:8910/admin/leads | python3 -m json.tool"
echo "   Los PDF firmados están en ~/.local/share/circuito/encargos/ (o en /admin/encargos/<id>)."
