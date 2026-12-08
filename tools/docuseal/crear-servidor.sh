#!/bin/bash
# Q Agency Toolbox: crea el servidor de firmas (DocuSeal) en Google Cloud y
# le pone la pasarela que guarda la clave de la API.
# Se corre en Cloud Shell (la terminal dentro de la consola de Google
# Cloud), con el proyecto ya elegido y la facturacion activa:
#   bash crear-servidor.sh
# La primera vez crea: IP fija, cortafuegos (solo 80/443; SSH solo por IAP),
# la maquina e2-micro con Ubuntu 24.04, copias diarias del disco (14 dias) y
# una alerta de presupuesto de 20 USD. No toca datos de clientes.
# Despues, con DocuSeal ya en marcha, se corre otra vez para darle la clave
# de la API: queda solo en el servidor, y el script muestra el codigo de
# firma de cada oficina, que va en el archivo del equipo de la herramienta.
#   bash crear-servidor.sh --codigos-nuevos   cambia los dos codigos
# El servidor se llama por su IP (1-2-3-4.sslip.io) o por un nombre del
# dominio de la agencia, que se elige una vez y queda guardado en la maquina:
#   bash crear-servidor.sh --dominio firmas.ejemplo.com
# Antes, en el DNS del dominio, un registro A con ese nombre apunta a la IP
# que muestra este script; si no apunta, el script para sin tocar la maquina.
# El nombre de la IP sigue funcionando igual (los enlaces ya enviados no se
# rompen). Si el servidor se rehace en otro proyecto, la IP cambia: solo hay
# que cambiar el registro A. Para volver al nombre de la IP:
#   bash crear-servidor.sh --sin-dominio
# Para que el proyecto lo pague otra cuenta de facturacion (la de la agencia),
# sin apagar nada: la cuenta nueva pasa a pagarlo y recibe la alerta de gasto.
# Lo corre la cuenta de Google de la agencia, ya Propietario del proyecto:
#   bash crear-servidor.sh --pasar-facturacion
#   bash crear-servidor.sh --pasar-facturacion --cuenta 0X0X0X-0X0X0X-0X0X0X
set -euo pipefail

NUEVOS=0
DOMINIO=""
SIN_DOMINIO=0
PASAR=0
CUENTA=""
while [ $# -gt 0 ]; do
  case "$1" in
    --codigos-nuevos) NUEVOS=1 ;;
    --sin-dominio) SIN_DOMINIO=1 ;;
    --pasar-facturacion) PASAR=1 ;;
    --cuenta)
      CUENTA="$(printf '%s' "${2:-}" | tr '[:lower:]' '[:upper:]')"
      shift
      if ! [[ "$CUENTA" =~ ^[0-9A-Z]{6}-[0-9A-Z]{6}-[0-9A-Z]{6}$ ]]; then
        echo "Eso no parece el numero de una cuenta de facturacion (por ejemplo: 0X0X0X-0X0X0X-0X0X0X)."
        exit 1
      fi
      ;;
    --dominio)
      DOMINIO="$(printf '%s' "${2:-}" | tr '[:upper:]' '[:lower:]')"
      shift
      if ! [[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$ ]] || [[ "$DOMINIO" == *.sslip.io ]]; then
        echo "Ese no parece un nombre de dominio (por ejemplo: firmas.ejemplo.com)."
        exit 1
      fi
      ;;
    *) echo "Opcion desconocida: $1 (son --codigos-nuevos, --dominio <nombre>, --sin-dominio y --pasar-facturacion [--cuenta <numero>])"; exit 1 ;;
  esac
  shift
done
if [ -n "$DOMINIO" ] && [ "$SIN_DOMINIO" = 1 ]; then
  echo "Use --dominio o --sin-dominio, no los dos."
  exit 1
fi
if [ "$PASAR" = 1 ] && { [ "$NUEVOS" = 1 ] || [ -n "$DOMINIO" ] || [ "$SIN_DOMINIO" = 1 ]; }; then
  echo "--pasar-facturacion va solo (o con --cuenta <numero>)."
  exit 1
fi
if [ -n "$CUENTA" ] && [ "$PASAR" = 0 ]; then
  echo "--cuenta va con --pasar-facturacion."
  exit 1
fi

DOCUSEAL_VERSION="3.4.2"
CADDY_VERSION="2.11.9"
REGION="us-central1"
ZONE="us-central1-a"
NAME="docuseal"

PROJECT="$(gcloud config get-value project 2>/dev/null)"
if [ -z "$PROJECT" ]; then
  echo "No hay proyecto elegido. Elija uno arriba en la consola y vuelva a correr el script."
  exit 1
fi

# --- alerta ---
# Alerta de presupuesto (avisa por correo al 50%, 90% y 100% de 20 USD), en la
# cuenta de facturacion que paga el proyecto. No la repite si ya esta: si no
# puede ver las alertas que hay (falta permiso sobre esa cuenta de facturacion,
# o Google no responde despues de tres intentos), no crea otra. Si no la puede
# revisar o crear, lo dice y devuelve 1.
alerta_de_gasto() {
  local billing lista intento
  billing="$(gcloud billing projects describe "$PROJECT" --format='value(billingAccountName)')"
  billing="${billing#billingAccounts/}"
  for intento in 1 2 3; do
    if lista="$(gcloud billing budgets list --billing-account="$billing" --format='value(displayName)' 2>/dev/null)"; then
      break
    fi
    lista=""
    if [ "$intento" = 3 ]; then
      echo "No se pudo revisar la alerta de gasto de la cuenta de facturacion $billing (falta permiso sobre esa"
      echo "cuenta, o Google no respondio). No se crea otra para no repetirla: la revisa quien administra esa"
      echo "cuenta (Facturacion > Presupuestos y alertas: Firmas QAgency, 20 USD, este proyecto)."
      return 1
    fi
    sleep 10
  done
  if grep -qx "Firmas QAgency" <<<"$lista"; then
    return 0
  fi
  if ! gcloud billing budgets create --billing-account="$billing" --display-name="Firmas QAgency" \
    --budget-amount=20USD --filter-projects="projects/$PROJECT" \
    --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0; then
    echo "No se pudo crear la alerta de gasto en la cuenta de facturacion $billing: la crea quien"
    echo "administra esa cuenta (Facturacion > Presupuestos y alertas: Firmas QAgency, 20 USD, este proyecto)."
    return 1
  fi
}
# --- fin alerta ---

# --- facturacion ---
# Pasa el proyecto a otra cuenta de facturacion sin apagar nada: solo cambia
# quien paga. Nunca desactiva la facturacion ni la pasa a una cuenta cerrada
# (las dos cosas apagan el servidor).
if [ "$PASAR" = 1 ]; then
  ACTUAL="$(gcloud billing projects describe "$PROJECT" --format='value(billingAccountName)')"
  ACTUAL="${ACTUAL#billingAccounts/}"
  if [ -z "$CUENTA" ]; then
    # Sin --cuenta, solo sigue si este usuario ve una sola cuenta abierta: la
    # de la agencia. Con mas de una no elige; asi correrlo otra vez no mueve nada.
    CUENTAS="$(gcloud billing accounts list --filter=open=true --format='value(name)' | tr -d '\r' | sed 's#^billingAccounts/##' | awk 'NF' | sort -u)"
    if [ -z "$CUENTAS" ]; then
      echo "Este usuario no tiene ninguna cuenta de facturacion abierta; no se cambio nada."
      echo "Abra Cloud Shell con la cuenta de Google de la agencia, la que creo su cuenta de facturacion."
      exit 1
    fi
    if [ "$(printf '%s\n' "$CUENTAS" | wc -l)" -gt 1 ]; then
      echo "Este usuario ve mas de una cuenta de facturacion; no se cambio nada. Corra la linea de la cuenta de la agencia:"
      printf '%s\n' "$CUENTAS" | while read -r c; do
        if [ "$c" = "$ACTUAL" ]; then echo "  bash crear-servidor.sh --pasar-facturacion --cuenta $c   (la que paga hoy)"
        else echo "  bash crear-servidor.sh --pasar-facturacion --cuenta $c"; fi
      done
      exit 1
    fi
    CUENTA="$CUENTAS"
    if ! [[ "$CUENTA" =~ ^[0-9A-Z]{6}-[0-9A-Z]{6}-[0-9A-Z]{6}$ ]]; then
      echo "Google devolvio una cuenta que no se entiende ($CUENTA); no se cambio nada."
      exit 1
    fi
  fi
  if [ "$(gcloud billing accounts describe "$CUENTA" --format='value(open)' 2>/dev/null || true)" != "True" ]; then
    echo "La cuenta $CUENTA no esta abierta, o este usuario no la puede usar; no se cambio nada."
    echo "(Pasar el proyecto a una cuenta cerrada apagaria el servidor.)"
    exit 1
  fi
  if [ "$CUENTA" = "$ACTUAL" ]; then
    echo "El proyecto ya lo paga la cuenta $CUENTA; no se cambio quien paga."
    echo "(Si la cuenta de la agencia es otra, corra esto con la cuenta de Google de la agencia.)"
  else
    echo "Proyecto $PROJECT: lo pasa a pagar la cuenta $CUENTA (antes: ${ACTUAL:-ninguna}). El servidor sigue encendido."
    if ! gcloud billing projects link "$PROJECT" --billing-account="$CUENTA"; then
      echo
      echo "Google no dejo cambiar la cuenta de facturacion; el proyecto y el servidor siguen igual."
      echo "Esta cuenta de Google tiene que ser Propietario del proyecto (con la invitacion aceptada)"
      echo "y administrar la cuenta $CUENTA. Si el error pide permiso sobre la cuenta anterior: la agencia"
      echo "le da al administrador actual el rol \"Administrador de la cuenta de facturacion\" en la $CUENTA,"
      echo "y el administrador actual corre:"
      echo "  bash crear-servidor.sh --pasar-facturacion --cuenta $CUENTA"
      exit 1
    fi
  fi
  AHORA="$(gcloud billing projects describe "$PROJECT" --format='value(billingAccountName)')"
  if [ "${AHORA#billingAccounts/}" != "$CUENTA" ] || [ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)')" != "True" ]; then
    echo "Google no muestra el proyecto pagado por la cuenta $CUENTA. Revise en Facturacion > Mis proyectos."
    exit 1
  fi
  if ! { gcloud services enable billingbudgets.googleapis.com && alerta_de_gasto; }; then
    echo
    echo "La cuenta $CUENTA ya paga el proyecto $PROJECT y el servidor sigue encendido, pero falta"
    echo "la alerta de gasto. Corra la misma linea otra vez en unos minutos, con la cuenta de Google"
    echo "de la agencia; no cambia nada mas."
    exit 1
  fi
  echo
  echo "Listo: la cuenta $CUENTA paga el proyecto $PROJECT, con la alerta de gasto de 20 USD"
  echo "(avisa por correo al 50%, 90% y 100%). El servidor no se toco."
  exit 0
fi
# --- fin facturacion ---

if [ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)')" != "True" ]; then
  echo "El proyecto $PROJECT no tiene la facturacion activa. Activela y vuelva a correr el script."
  exit 1
fi
echo "Proyecto: $PROJECT"

gcloud services enable compute.googleapis.com billingbudgets.googleapis.com

# IP fija
if ! gcloud compute addresses describe "$NAME-ip" --region="$REGION" >/dev/null 2>&1; then
  gcloud compute addresses create "$NAME-ip" --region="$REGION"
fi
IP="$(gcloud compute addresses describe "$NAME-ip" --region="$REGION" --format='value(address)')"
# --- nombre ---
ALIAS="${IP//./-}.sslip.io"
# Sin --dominio se queda el nombre que ya tiene la maquina (si tiene uno);
# --sin-dominio vuelve al nombre de la IP.
if [ -z "$DOMINIO" ] && [ "$SIN_DOMINIO" = 0 ] && gcloud compute instances describe "$NAME" --zone="$ZONE" >/dev/null 2>&1; then
  ANTES="$(gcloud compute instances describe "$NAME" --zone="$ZONE" --flatten="metadata.items[]" \
    --format="csv[no-heading](metadata.items.key,metadata.items.value)" | sed -n 's/^docuseal-host,//p' | head -n 1)"
  if [[ "$ANTES" =~ ^[a-z0-9.-]+$ ]] && [[ "$ANTES" != *.sslip.io ]]; then DOMINIO="$ANTES"; fi
fi
if [ -n "$DOMINIO" ]; then
  # Los enlaces de firma llevan este nombre: si no apunta solo a esta IP, no
  # sigue (la maquina no se toca).
  DNS="$( (getent ahostsv4 "$DOMINIO" 2>/dev/null || true) | awk '{print $1}' | sort -u | paste -sd ' ' -)"
  if [ "$DNS" != "$IP" ]; then
    echo
    echo "ALTO: $DOMINIO no apunta solo a este servidor (${DNS:-sin registro})."
    echo "En el DNS del dominio, deje un solo registro A: $DOMINIO -> $IP"
    echo "Si el registro ya esta bien, espere unos minutos y vuelva a correr el script."
    echo "(La consulta al DNS puede fallar un momento.)"
    echo "Solo si el dominio ya no se usa: bash crear-servidor.sh --sin-dominio"
    echo "vuelve al nombre de la IP, y los enlaces ya enviados con $DOMINIO dejan de funcionar."
    exit 1
  fi
fi
HOST="${DOMINIO:-$ALIAS}"
echo "Direccion del servidor: https://$HOST"
if [ -n "$DOMINIO" ]; then echo "Tambien responde en: https://$ALIAS"; fi
# --- fin nombre ---

# Cortafuegos: web abierta; SSH solo desde el servicio IAP de Google.
if ! gcloud compute firewall-rules describe "$NAME-web" >/dev/null 2>&1; then
  gcloud compute firewall-rules create "$NAME-web" --network=default \
    --allow=tcp:80,tcp:443,udp:443 --source-ranges=0.0.0.0/0 --target-tags="$NAME"
fi
if ! gcloud compute firewall-rules describe "$NAME-ssh-iap" >/dev/null 2>&1; then
  gcloud compute firewall-rules create "$NAME-ssh-iap" --network=default \
    --allow=tcp:22 --source-ranges=35.235.240.0/20 --target-tags="$NAME"
fi
for rule in default-allow-ssh default-allow-rdp; do
  if gcloud compute firewall-rules describe "$rule" >/dev/null 2>&1; then
    gcloud compute firewall-rules update "$rule" --disabled
  fi
done

# Script que corre la maquina en cada arranque.
STARTUP="$(mktemp)"
trap 'rm -f "$STARTUP"' EXIT
cat > "$STARTUP" <<'INICIO'
#!/bin/bash
set -euo pipefail
md() { curl -fs -H "Metadata-Flavor: Google" "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
if [ ! -f /srv/docuseal/.instalado ]; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile
    echo "/swapfile none swap sw 0 0" >> /etc/fstab
  fi
  swapon -a || true
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y ca-certificates curl unattended-upgrades
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  mkdir -p /srv/docuseal
  touch /srv/docuseal/.instalado
fi
cd /srv/docuseal
HOST="$(md docuseal-host)"
# el nombre de la IP, cuando el servidor tiene un nombre del dominio
ALIAS="$(md docuseal-alias 2>/dev/null || true)"
cat > .env <<EOF
HOST=$HOST
DOCUSEAL_VERSION=$(md docuseal-version)
CADDY_VERSION=$(md caddy-version)
EOF
# --- pasarela ---
# La pasarela: un pedido que trae el codigo de una oficina (X-Office-Code)
# llega a DocuSeal con la clave de la API, que solo esta en este servidor
# (pasarela.env, que este script no reescribe). Solo pasan los pedidos que
# usa el ayudante de firma. Un pedido sin codigo pasa igual que antes.
# Responde igual en sus dos nombres (el del dominio y el de la IP).
SITES="$HOST"
if [[ "${ALIAS:-}" =~ ^[a-z0-9.-]+$ ]] && [ "$ALIAS" != "$HOST" ]; then SITES="$HOST, $ALIAS"; fi
leer() { if [ -f pasarela.env ]; then sed -n "s/^$1=//p" pasarela.env | head -n 1; fi; }
CLAVE="$(leer DOCUSEAL_KEY)"
CQ="$(leer CODIGO_QAGENCY)"
CA="$(leer CODIGO_ATH)"
if [[ "$CLAVE" =~ ^[A-Za-z0-9_-]{16,200}$ && "$CQ" =~ ^[A-Za-z0-9_-]{32,128}$ && "$CA" =~ ^[A-Za-z0-9_-]{32,128}$ && "$CQ" != "$CA" ]]; then
  OFICINA="@oficina header_regexp X-Office-Code ^(?:$CQ|$CA)\$
		route @oficina {
			# Caddy compara la ruta ya decodificada y DocuSeal recibe la
			# original: con %, /. o // podrian no ser la misma ruta.
			@raro vars_regexp {http.request.uri} (%|/[.]|//)
			header @raro Content-Type application/json
			respond @raro \`{\"error\":\"ruta\"}\` 400
			request_header -X-Office-Code
			request_header X-Auth-Token \"$CLAVE\"
			@enviar {
				method POST
				path /api/submissions
			}
			@leer {
				method GET
				path_regexp ^/api/submissions(/[0-9]+(/documents)?)?\$
			}
			@cambiar {
				method PUT
				path_regexp ^/api/submitters/[0-9]+\$
			}
			@borrar {
				method DELETE
				path_regexp ^/api/submissions/[0-9]+\$
			}
			reverse_proxy @enviar app:3000
			reverse_proxy @leer app:3000
			reverse_proxy @cambiar app:3000
			reverse_proxy @borrar app:3000
			header Content-Type application/json
			respond \`{\"error\":\"ruta\"}\` 403
		}
		header Content-Type application/json
		respond \`{\"error\":\"codigo\"}\` 403"
else
  OFICINA="header Content-Type application/json
		respond \`{\"error\":\"pasarela\"}\` 503"
fi
umask 077
cat > Caddyfile <<EOF
$SITES {
	@codigo header X-Office-Code *
	route @codigo {
		$OFICINA
	}
	reverse_proxy app:3000
}
EOF
umask 022
# --- fin pasarela ---
# Si Caddy no acepta el Caddyfile, queda solo el proxy de siempre: DocuSeal
# sigue en linea y la pasarela no reenvia nada con codigo.
if ! docker run --rm -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" "caddy:$(md caddy-version)" \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  echo "pasarela: Caddy no acepto el Caddyfile; queda solo el proxy" >&2
  printf '%s {\n\treverse_proxy app:3000\n}\n' "$SITES" > Caddyfile
fi
cat > docker-compose.yml <<'EOF'
services:
  app:
    image: docuseal/docuseal:${DOCUSEAL_VERSION}
    restart: unless-stopped
    volumes:
      - ./data:/data/docuseal
    environment:
      - FORCE_SSL=${HOST}
      # los enlaces de DocuSeal salen con el nombre del servidor
      - APP_URL=https://${HOST}
  caddy:
    image: caddy:${CADDY_VERSION}
    restart: unless-stopped
    command: caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
    ports:
      - 80:80
      - 443:443
      - 443:443/udp
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./caddy:/data/caddy
EOF
docker compose up -d
# El Caddyfile pudo cambiar (la clave o los codigos): se vuelve a leer.
docker compose restart caddy
INICIO

METADATA="docuseal-host=$HOST,docuseal-alias=$ALIAS,docuseal-version=$DOCUSEAL_VERSION,caddy-version=$CADDY_VERSION"
NUEVA=0
if ! gcloud compute instances describe "$NAME" --zone="$ZONE" >/dev/null 2>&1; then
  gcloud compute instances create "$NAME" --zone="$ZONE" \
    --machine-type=e2-micro \
    --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
    --boot-disk-size=30GB --boot-disk-type=pd-standard \
    --address="$IP" --tags="$NAME" --shielded-secure-boot \
    --metadata="$METADATA" \
    --metadata-from-file=startup-script="$STARTUP"
  NUEVA=1
else
  # La maquina ya existe: solo se le pone el script de arranque de esta version.
  gcloud compute instances add-metadata "$NAME" --zone="$ZONE" \
    --metadata="$METADATA" --metadata-from-file=startup-script="$STARTUP"
fi

# Copias diarias del disco, guardadas 14 dias.
if ! gcloud compute resource-policies describe "$NAME-diario" --region="$REGION" >/dev/null 2>&1; then
  gcloud compute resource-policies create snapshot-schedule "$NAME-diario" --region="$REGION" \
    --daily-schedule --start-time=08:00 --max-retention-days=14
fi
gcloud compute disks add-resource-policies "$NAME" --zone="$ZONE" \
  --resource-policies="$NAME-diario" 2>/dev/null || true

# Quien no administra la cuenta de facturacion (TI, despues del traspaso) sigue
# igual hasta la clave y los codigos; el aviso ya lo dio alerta_de_gasto.
alerta_de_gasto || true

if [ "$NUEVA" = 1 ]; then
  echo
  echo "Listo. En unos 5 a 10 minutos abra: https://$HOST"
  echo "Ahi se crea el usuario administrador de DocuSeal. Despues copie la clave"
  echo "de la API (en DocuSeal: Settings > API) y corra este script otra vez."
  exit 0
fi

# La pasarela: la clave de la API se escribe aqui, sin que se vea, y va
# directo al servidor por SSH (IAP). No queda en Cloud Shell ni en ninguna
# computadora de la oficina.
echo
echo "Clave de la API de DocuSeal (en DocuSeal: Settings > API)."
echo "No se ve mientras se escribe. Enter deja la que ya tiene el servidor."
read -r -s -p "Clave: " CLAVE
echo
if [ -n "$CLAVE" ] && ! [[ "$CLAVE" =~ ^[A-Za-z0-9_-]{16,200}$ ]]; then
  echo "Esa no parece una clave de DocuSeal (solo letras, numeros, - y _). No se cambio nada."
  exit 1
fi

{
  printf 'CLAVE=%s\nNUEVOS=%s\n' "$CLAVE" "$NUEVOS"
  cat <<'SERVIDOR'
set -euo pipefail
cd /srv/docuseal
umask 077
leer() { if [ -f pasarela.env ]; then sed -n "s/^$1=//p" pasarela.env | head -n 1; fi; }
nuevo() { od -An -tx1 -N20 /dev/urandom | tr -d ' \n'; }
[ -n "$CLAVE" ] || CLAVE="$(leer DOCUSEAL_KEY)"
if [ -z "$CLAVE" ]; then
  echo "El servidor todavia no tiene la clave de DocuSeal: corra el script otra vez y escribala."
  exit 3
fi
CQ="$(leer CODIGO_QAGENCY)"
CA="$(leer CODIGO_ATH)"
if [ "$NUEVOS" = 1 ] || [ -z "$CQ" ]; then CQ="$(nuevo)"; fi
if [ "$NUEVOS" = 1 ] || [ -z "$CA" ]; then CA="$(nuevo)"; fi
printf 'DOCUSEAL_KEY=%s\nCODIGO_QAGENCY=%s\nCODIGO_ATH=%s\n' "$CLAVE" "$CQ" "$CA" > pasarela.env.nuevo
mv pasarela.env.nuevo pasarela.env
if ! google_metadata_script_runner startup </dev/null >/dev/null 2>&1; then
  echo "La clave quedo guardada, pero el servidor no pudo reiniciar la pasarela. Corra el script otra vez."
  exit 4
fi
if ! grep -q "header_regexp X-Office-Code" Caddyfile; then
  echo "La clave quedo guardada, pero la pasarela no quedo activa (Caddy no acepto la configuracion)."
  echo "DocuSeal sigue en linea. Avise para revisarlo: journalctl -u google-startup-scripts"
  exit 5
fi
echo
echo "Pasarela lista. Codigos de firma de las oficinas:"
echo "  QAgency: $CQ"
echo "  ATH:     $CA"
SERVIDOR
} | gcloud compute ssh "$NAME" --zone="$ZONE" --tunnel-through-iap --quiet \
  --command="sudo bash -s"
CLAVE=""

echo
echo "En la herramienta: Ajustes > Envio a firmar, escriba el codigo de cada"
echo "oficina y luego Ajustes > Equipo > Exportar equipo. Ese archivo se pasa"
echo "a las demas computadoras (Importar equipo): es secreto, solo dentro de"
echo "la oficina. Si se pierde o sale de la oficina:"
echo "  bash crear-servidor.sh --codigos-nuevos"
