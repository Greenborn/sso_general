#!/usr/bin/env bash
#
# Despliegue del SSO por SSH.
#
# Uso:
#   scripts/deploy_update.sh [--config ARCHIVO] [--host HOST --user USUARIO] [opciones]
#
#   Los parámetros de conexión pueden venir de scripts/deploy.config.json (gitignorado,
#   permisos 600 o 400; plantilla en scripts/deploy.config.example.json). Las opciones
#   de línea de comandos tienen prioridad sobre el archivo.
#
#   -c, --config ARCHIVO     Archivo JSON de configuración (default: scripts/deploy.config.json)
#   -h, --host HOST          Servidor (IP o dominio)
#   -u, --user USUARIO       Usuario SSH (obligatorio)
#   -p, --port PUERTO        Puerto SSH (default: 22)
#   -k, --key ARCHIVO        Clave privada con permisos 600 o 400. Sin ella se usa el agente SSH
#   -b, --branch RAMA        Rama a desplegar (se pregunta si falta)
#   -d, --deploy-path RUTA   Ruta absoluta en el servidor (default: /var/www/sso_general)
#   -n, --pm2-name NOMBRE    Proceso PM2 (default: sso-google-auth)
#       --dry-run            Muestra las acciones sin conectar, commitear ni hacer push
#
# Preparación del servidor:
#   - Huella del host registrada en ~/.ssh/known_hosts del equipo que despliega.
#   - Clave pública instalada para un usuario con permisos sobre la ruta y el proceso PM2.
#   - git, node, npm, pm2, curl, gzip y mariadb-dump (o mysqldump) en el PATH no interactivo.
#
# En el servidor, los cambios locales SE DESCARTAN: git checkout -f, git reset --hard
# origin/RAMA (también los commits que no estén en origin) y git clean -fd (borra los
# archivos sin versionar no ignorados). Antes se guarda un parche de los cambios en
# archivos versionados en $HOME/sso_backups (600); lo demás no se guarda.
set -euo pipefail

# Colores
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

die() {
  echo -e "${RED}Error:${NC} $*" >&2
  exit 1
}

warn() {
  echo -e "${YELLOW}Advertencia:${NC} $*" >&2
}

echo -e "${CYAN}=============================================${NC}"
echo -e "${CYAN}  SSO Deployment Update Script${NC}"
echo -e "${CYAN}=============================================${NC}"

# ============================================
# PARÁMETROS POR DEFECTO
# ============================================
SSH_PORT=""
PM2_NAME=""
BRANCH=""
DEPLOY_PATH=""
SSH_HOST=""
SSH_USER=""
SSH_KEY=""
AUTH_MODE=""
SSH_PASSWORD=""
CONFIG_FILE=""
DRY_RUN=0

# ============================================
# PARSEO DE ARGUMENTOS
# ============================================
while [[ $# -gt 0 ]]; do
  opt="$1"
  case "$opt" in
    # Se rechaza sin mostrar el valor recibido
    -P|-P=*|--password|--password=*)
      die "La autenticación por contraseña se eliminó. Usa --key ARCHIVO o un agente SSH." ;;
    --dry-run) DRY_RUN=1; shift; continue ;;
  esac

  if [[ "$opt" == *=* ]]; then
    value="${opt#*=}"
    opt="${opt%%=*}"
    consumed=1
  else
    value="${2-}"
    consumed=2
  fi

  case "$opt" in
    -h|--host) SSH_HOST="$value" ;;
    -u|--user) SSH_USER="$value" ;;
    -p|--port) SSH_PORT="$value" ;;
    -k|--key) SSH_KEY="$value" ;;
    -b|--branch) BRANCH="$value" ;;
    -d|--deploy-path) DEPLOY_PATH="$value" ;;
    -n|--pm2-name) PM2_NAME="$value" ;;
    -c|--config) CONFIG_FILE="$value" ;;
    *) die "Parámetro desconocido: $opt" ;;
  esac

  [[ -n "$value" && $# -ge $consumed ]] || die "Falta el valor de $opt"
  shift "$consumed"
done

# ============================================
# CONFIGURACIÓN DESDE JSON (gitignorado)
# ============================================
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

[[ -n "$CONFIG_FILE" ]] || CONFIG_FILE="$SCRIPT_DIR/deploy.config.json"

if [[ -f "$CONFIG_FILE" ]]; then
  cfg_perms="$(stat -L -c '%a' -- "$CONFIG_FILE")"
  [[ "$cfg_perms" == "600" || "$cfg_perms" == "400" ]] \
    || warn "Permisos de $CONFIG_FILE son $cfg_perms; se recomienda 600 (pendiente de endurecer)."

  # Lee una clave del JSON sin pasar el archivo por la línea de comandos
  cfg_get() {
    node -e 'const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const v = c[process.argv[2]];
      if (v !== undefined && v !== null) process.stdout.write(String(v));' \
      "$CONFIG_FILE" "$1" || die "No se pudo leer '$1' de $CONFIG_FILE (JSON no válido)."
  }

  # Las opciones de línea de comandos ya cargadas tienen prioridad
  [[ -n "$SSH_HOST" ]] || SSH_HOST="$(cfg_get host)"
  [[ -n "$SSH_USER" ]] || SSH_USER="$(cfg_get user)"
  [[ -n "$SSH_PORT" ]] || SSH_PORT="$(cfg_get port)"
  [[ -n "$SSH_KEY" ]] || SSH_KEY="$(cfg_get key)"
  [[ -n "$AUTH_MODE" ]] || AUTH_MODE="$(cfg_get auth)"
  [[ -n "$SSH_PASSWORD" ]] || SSH_PASSWORD="$(cfg_get password)"
  [[ -n "$BRANCH" ]] || BRANCH="$(cfg_get branch)"
  [[ -n "$DEPLOY_PATH" ]] || DEPLOY_PATH="$(cfg_get deployPath)"
  [[ -n "$PM2_NAME" ]] || PM2_NAME="$(cfg_get pm2Name)"
  echo -e "  Configuración cargada de $(basename "$CONFIG_FILE")"
fi

SSH_PORT="${SSH_PORT:-22}"
PM2_NAME="${PM2_NAME:-sso-google-auth}"
DEPLOY_PATH="${DEPLOY_PATH:-/var/www/sso_general}"

# ============================================
# VALIDACIÓN DE REQUISITOS LOCALES
# ============================================
echo -e "\n${YELLOW}[1/5] Validando requisitos locales...${NC}"

for cmd in ssh git node stat; do
  command -v "$cmd" &>/dev/null || die "$cmd no está instalado."
done

[[ -n "$SSH_USER" ]] || die "Falta --user (usuario SSH de despliegue) o 'user' en $(basename "$CONFIG_FILE")."

if [[ "$AUTH_MODE" == "password" ]]; then
  [[ -n "$SSH_PASSWORD" ]] || die "auth=password requiere 'password' en $(basename "$CONFIG_FILE")."
  warn "autenticación por contraseña activa; pasar a clave SSH cuando sea posible."
elif [[ -n "$SSH_KEY" ]]; then
  [[ -f "$SSH_KEY" ]] || die "El archivo de clave no existe: $SSH_KEY"
  key_perms="$(stat -L -c '%a' -- "$SSH_KEY")"
  [[ "$key_perms" == "600" || "$key_perms" == "400" ]] \
    || die "Permisos de $SSH_KEY son $key_perms; deben ser 600 o 400."
else
  [[ -n "${SSH_AUTH_SOCK:-}" ]] || die "Indica --key ARCHIVO o carga la clave en un agente SSH."
fi

echo -e "${GREEN}  ✓ Requisitos OK${NC}"

# ============================================
# PARÁMETROS DE CONEXIÓN
# ============================================
echo -e "\n${YELLOW}[2/5] Configurando parámetros de conexión...${NC}"

if [[ -z "$SSH_HOST" ]]; then
  read -r -p "  Host del servidor (IP o dominio): " SSH_HOST
fi

if [[ -z "$BRANCH" ]]; then
  read -r -p "  Rama de git a desplegar (default: main): " input_branch
  BRANCH="${input_branch:-main}"
fi

# Validación estricta: estos valores llegan a ssh y al script remoto
validate() {
  local LC_ALL=C
  [[ "$2" =~ $3 ]] || die "Valor no válido para $1: $(printf '%q' "$2")"
}

validate "Host" "$SSH_HOST" '^([A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?|[0-9A-Fa-f]*:[0-9A-Fa-f:]+)$'
validate "Usuario" "$SSH_USER" '^[a-z_][a-z0-9_.-]{0,31}$'
validate "Puerto" "$SSH_PORT" '^[1-9][0-9]{0,4}$'
((SSH_PORT <= 65535)) || die "Puerto no válido: $SSH_PORT"
validate "Rama" "$BRANCH" '^[A-Za-z0-9][A-Za-z0-9._/-]*$'
git check-ref-format --branch "$BRANCH" &>/dev/null || die "Rama no válida: $BRANCH"
validate "Ruta de despliegue" "$DEPLOY_PATH" '^(/[A-Za-z0-9._-]+)+/?$'
[[ "/$DEPLOY_PATH/" != */../* ]] || die "La ruta de despliegue no puede contener '..'"
validate "Nombre PM2" "$PM2_NAME" '^[A-Za-z0-9][A-Za-z0-9._-]*$'
[[ "$PM2_NAME" != "all" ]] || die "El nombre PM2 'all' reiniciaría todos los procesos."

[[ "$SSH_USER" != "root" ]] || warn "se recomienda un usuario de despliegue sin privilegios, no root."

echo -e "  Servidor:     ${CYAN}$SSH_HOST:$SSH_PORT${NC}"
echo -e "  Usuario SSH:  ${CYAN}$SSH_USER${NC}"
echo -e "  Rama:         ${CYAN}$BRANCH${NC}"
echo -e "  Ruta:         ${CYAN}$DEPLOY_PATH${NC}"
echo -e "  PM2 proceso:  ${CYAN}$PM2_NAME${NC}"
echo -e "${GREEN}  ✓ Parámetros configurados${NC}"

# ============================================
# COMANDO SSH
# ============================================
ssh_cmd=(ssh -p "$SSH_PORT"
  -o StrictHostKeyChecking=yes
  -o ConnectTimeout=15)
if [[ "$AUTH_MODE" == "password" ]]; then
  # La contraseña se entrega a ssh mediante SSH_ASKPASS: nunca va en la línea de
  # comandos ni en disco. El script de askpass solo imprime la variable de entorno.
  ASKPASS_FILE="$(mktemp)"
  chmod 700 "$ASKPASS_FILE"
  printf '%s\n' '#!/bin/sh' 'printf "%s\n" "$DEPLOY_SSH_PASS"' > "$ASKPASS_FILE"
  export DEPLOY_SSH_PASS="$SSH_PASSWORD" SSH_ASKPASS="$ASKPASS_FILE" SSH_ASKPASS_REQUIRE=force
  ssh_cmd+=(-o PasswordAuthentication=yes -o KbdInteractiveAuthentication=no -o PubkeyAuthentication=no)
else
  ssh_cmd+=(-o PasswordAuthentication=no -o KbdInteractiveAuthentication=no)
fi
if [[ -n "$SSH_KEY" ]]; then
  ssh_cmd+=(-i "$SSH_KEY" -o IdentitiesOnly=yes)
fi
ssh_cmd+=(-- "$SSH_USER@$SSH_HOST")

host_key_help() {
  local known="$SSH_HOST"
  [[ "$SSH_PORT" == "22" ]] || known="[$SSH_HOST]:$SSH_PORT"
  cat >&2 << EOF
  La identidad del servidor no está registrada en ~/.ssh/known_hosts o ha cambiado.
  1. Obtén la huella por otra vía (consola del proveedor), ejecutando en el servidor:
       ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
  2. Desde este equipo, descarga la clave a un archivo y compara la huella:
       tmp=\$(mktemp); ssh-keyscan -p $SSH_PORT -t ed25519 $SSH_HOST > "\$tmp"; ssh-keygen -lf "\$tmp"
  3. Solo si coincide: cat "\$tmp" >> ~/.ssh/known_hosts
  Si el host ya estaba registrado y la huella cambió sin motivo conocido, no continúes.
  (Entrada anterior: ssh-keygen -F '$known')
EOF
}

# ============================================
# SCRIPT REMOTO
# ============================================
# Recibe: modo (preflight|deploy), ruta, rama y nombre PM2 como argumentos.
# Todo va dentro de main() para que ningún comando consuma el resto por stdin.
REMOTE_SCRIPT=$(cat << 'REMOTEEOF'
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

step() { echo -e "${YELLOW}  → $*${NC}"; }
fail() { echo -e "${RED}  Error remoto: $*${NC}" >&2; exit 1; }
warn() { echo -e "${YELLOW}  Advertencia remota: $*${NC}" >&2; }

PREV_COMMIT=""
BACKUP_FILE=""
TMP_CNF=""
TMP_DUMP=""

on_exit() {
  local status=$?
  rm -f -- "$TMP_CNF" "$TMP_DUMP"
  if [[ $status -ne 0 && -n "$PREV_COMMIT" ]]; then
    echo -e "${RED}  El despliegue falló. Para volver al commit anterior:${NC}" >&2
    echo "    cd $DIR && git checkout --detach $PREV_COMMIT && npm ci --omit=dev --ignore-scripts && pm2 restart $APP" >&2
    if [[ -n "$BACKUP_FILE" ]]; then
      echo "  Copia de la BD previa a las migraciones: $BACKUP_FILE" >&2
      echo "  Las migraciones ya aplicadas no se revierten solas." >&2
    fi
  fi
}

# Lee la configuración del proyecto sin mostrar secretos
read_config() {
  node -e '
require("dotenv").config();
const fs = require("fs");
const [what, file] = process.argv.slice(1);
const env = process.env;
if (what === "port") {
  process.stdout.write(String(env.PORT || 3000));
} else if (what === "dbname") {
  process.stdout.write(env.DB_NAME || "sso_general");
} else {
  const q = (v) => {
    if (/[\r\n]/.test(v)) process.exit(1);
    return "\"" + v.replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"";
  };
  fs.writeFileSync(file, [
    "[client]",
    "host=" + q(env.DB_HOST || "localhost"),
    "port=" + q(String(env.DB_PORT || 3306)),
    "user=" + q(env.DB_USER || "root"),
    "password=" + q(env.DB_PASSWORD || ""),
    ""
  ].join("\n"), { mode: 0o600 });
}
' "$@"
}

backup_db() {
  local dump_bin db_name backup_dir
  dump_bin="$(command -v mariadb-dump || command -v mysqldump)"
  backup_dir="$HOME/sso_backups"
  mkdir -p -m 700 -- "$backup_dir"
  chmod 700 -- "$backup_dir"
  TMP_CNF="$(mktemp)"
  read_config cnf "$TMP_CNF" || fail "no se pudo preparar el acceso a la BD."
  db_name="$(read_config dbname)"
  TMP_DUMP="$(mktemp "$backup_dir/.parcial.XXXXXX")"
  # La contraseña va en el archivo temporal (600), nunca en la línea de comandos
  "$dump_bin" --defaults-extra-file="$TMP_CNF" --single-transaction --no-tablespaces -- "$db_name" \
    | gzip > "$TMP_DUMP" || fail "falló la copia de la BD; no se migra."
  BACKUP_FILE="$backup_dir/sso-$(date +%Y%m%d-%H%M%S).sql.gz"
  mv -- "$TMP_DUMP" "$BACKUP_FILE"
  chmod 600 -- "$BACKUP_FILE"
  rm -f -- "$TMP_CNF"
}

# Guarda los cambios en archivos versionados antes de que el despliegue los descarte
save_patch() {
  local backup_dir patch_file
  backup_dir="$HOME/sso_backups"
  mkdir -p -m 700 -- "$backup_dir"
  chmod 700 -- "$backup_dir"
  patch_file="$(mktemp "$backup_dir/cambios-$(date +%Y%m%d-%H%M%S).XXXXXX.patch")"
  chmod 600 -- "$patch_file"
  # Opciones explícitas para que la configuración de git no impida aplicar el parche
  if ! git diff --binary --no-color --no-ext-diff --no-textconv \
      --src-prefix=a/ --dst-prefix=b/ HEAD -- > "$patch_file"; then
    rm -f -- "$patch_file"
    fail "no se pudo guardar el parche de los cambios del servidor; no se descarta nada."
  fi
  if [[ -s "$patch_file" ]]; then
    echo "  Parche de los cambios descartados: $patch_file"
  else
    rm -f -- "$patch_file"
  fi
}

preflight() {
  local cmd changes
  for cmd in git node npm pm2 curl gzip; do
    command -v "$cmd" > /dev/null || fail "$cmd no está en el PATH de la sesión SSH no interactiva."
  done
  command -v mariadb-dump > /dev/null || command -v mysqldump > /dev/null \
    || fail "falta mariadb-dump o mysqldump."
  cd -- "$DIR" || fail "no se puede acceder a $DIR"
  git rev-parse --is-inside-work-tree > /dev/null || fail "$DIR no es un repositorio git."
  changes="$(git status --porcelain)" || fail "git status falló."
  if [[ -n "$changes" ]]; then
    warn "estos cambios del servidor SE DESCARTARÁN con el despliegue:"
    printf '%s\n' "$changes" >&2
  fi
  [[ -w . ]] || fail "sin permiso de escritura en $DIR"
  [[ -w "$(dirname -- "$DIR")" ]] || fail "sin permiso de escritura en $(dirname -- "$DIR") (ahí va la copia de .env)"
  [[ -r .env ]] || fail "no se puede leer $DIR/.env"
  pm2 describe "$APP" > /dev/null 2>&1 || fail "no existe el proceso PM2 '$APP' para este usuario."
}

health_check() {
  local port attempt
  port="$(read_config port)"
  [[ "$port" =~ ^[0-9]+$ ]] || fail "PORT no es numérico."
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    sleep 2
    if curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$port/health"; then
      return 0
    fi
    echo "  /health sin respuesta (intento $attempt de 10)"
  done
  fail "el servicio no responde en http://127.0.0.1:$port/health"
}

main() {
  local mode="$1"
  DIR="$2"
  local branch="$3"
  APP="$4"
  trap on_exit EXIT

  step "Comprobando el estado del servidor..."
  preflight
  if [[ "$mode" == "preflight" ]]; then
    return 0
  fi

  PREV_COMMIT="$(git rev-parse HEAD)"

  step "Copiando .env al directorio superior..."
  ENV_BAK="$(dirname -- "$DIR")/.env.bak.$(date +%Y%m%d-%H%M%S)"
  cp -p -- .env "$ENV_BAK"
  chmod 600 -- "$ENV_BAK"
  echo "  Copia: $ENV_BAK"

  step "Sobrescribiendo el código con origin/$branch (rama $branch)..."
  git fetch origin "$branch"
  save_patch
  git checkout -f "$branch"
  git reset --hard "origin/$branch"
  # Sin -x: no borra archivos ignorados (.env, node_modules, oauth_credentials.json)
  git clean -fd

  step "Instalando dependencias..."
  [[ -f package-lock.json ]] || fail "falta package-lock.json."
  npm ci --omit=dev --ignore-scripts

  if [[ -f scripts/check-secrets.js ]]; then
    step "Comprobando secretos..."
    node scripts/check-secrets.js || fail "check-secrets detectó problemas; no se migra ni se reinicia."
  fi

  step "Copiando la base de datos..."
  backup_db
  echo "  Copia: $BACKUP_FILE"

  step "Ejecutando migraciones de base de datos..."
  npm run migrate:latest

  step "Reiniciando proceso PM2..."
  pm2 restart "$APP"

  step "Comprobando /health..."
  health_check

  pm2 list
  echo -e "${GREEN}  ✓ Actualización completada (anterior: $PREV_COMMIT)${NC}"
}

main "$@" < /dev/null
REMOTEEOF
)

# Ejecuta el script remoto en el modo indicado
run_remote() {
  local remote_cmd
  remote_cmd="bash -s -- $(printf '%q ' "$1" "$DEPLOY_PATH" "$BRANCH" "$PM2_NAME")"
  "${ssh_cmd[@]}" "$remote_cmd" <<< "$REMOTE_SCRIPT"
}

# ============================================
# COMPROBACIONES DEL REPOSITORIO LOCAL
# ============================================
# En --dry-run los problemas se informan sin detener la simulación
local_problem() {
  if ((DRY_RUN)); then
    warn "un despliegue real se detendría: $*"
  else
    die "$*"
  fi
}

CURRENT_BRANCH="$(git -C "$PROJECT_DIR" branch --show-current)"
[[ "$CURRENT_BRANCH" == "$BRANCH" ]] \
  || local_problem "el repo local está en la rama '$CURRENT_BRANCH' y se desplegará '$BRANCH'."
git -C "$PROJECT_DIR" diff --cached --quiet \
  || local_problem "el índice de git no está vacío; commitea o retira lo preparado."
for file in package.json package-lock.json; do
  if ! git -C "$PROJECT_DIR" ls-files --error-unmatch -- "$file" &>/dev/null; then
    local_problem "$file no está versionado (ver SEC-03)."
  elif ! git -C "$PROJECT_DIR" diff --quiet HEAD -- "$file"; then
    local_problem "$file tiene cambios sin commitear."
  fi
done

# Calcula la versión nueva; solo escribe los archivos si el segundo argumento es "write"
bump_version() {
  node -e '
const fs = require("fs");
const path = require("path");
const [dir, mode] = process.argv.slice(1);
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const save = (f, data) => fs.writeFileSync(path.join(dir, f), JSON.stringify(data, null, 2) + "\n");
const pkg = read("package.json");
const actual = pkg.version || "";
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(actual);
if (!m) {
  console.error("Error: la versión en package.json no tiene formato x.y.z");
  process.exit(1);
}
const nueva = `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
if (mode === "write") {
  const lock = read("package-lock.json");
  pkg.version = nueva;
  lock.version = nueva;
  if (lock.packages && lock.packages[""]) lock.packages[""].version = nueva;
  save("package.json", pkg);
  save("package-lock.json", lock);
}
console.log(`${actual} ${nueva}`);
' "$PROJECT_DIR" "$1"
}

# ============================================
# SIMULACIÓN
# ============================================
if ((DRY_RUN)); then
  BUMP_RESULT="$(bump_version read)" || die "No se pudo leer la versión."
  echo -e "\n${CYAN}--dry-run: no se conecta, no se modifica nada, no hay commit ni push.${NC}"
  echo "  Acciones de un despliegue real:"
  echo "    1. Conectar y comprobar el servidor (herramientas, permisos, proceso PM2):"
  printf '         %s\n' "$(printf '%q ' "${ssh_cmd[@]}")"
  echo "    2. Versión ${BUMP_RESULT% *} -> ${BUMP_RESULT#* } en package.json y package-lock.json"
  echo "    3. git commit solo de esos dos archivos y git push origin $BRANCH"
  echo "    4. En $DEPLOY_PATH:"
  echo "         copia de .env en $(dirname -- "$DEPLOY_PATH")/.env.bak.<fecha>"
  echo "         los cambios locales del servidor SE DESCARTAN; antes, parche de los versionados en ~/sso_backups (600)"
  echo "         git fetch, git checkout -f $BRANCH, git reset --hard origin/$BRANCH, git clean -fd"
  echo "         npm ci --omit=dev --ignore-scripts"
  echo "         node scripts/check-secrets.js (si existe)"
  echo "         copia de la BD en ~/sso_backups (600)"
  echo "         npm run migrate:latest"
  echo "         pm2 restart $PM2_NAME"
  echo "         GET http://127.0.0.1:<PORT>/health con reintentos"
  echo "  Si el host no está en known_hosts, el despliegue se detiene."
  exit 0
fi

# ============================================
# CONECTAR Y COMPROBAR EL SERVIDOR
# ============================================
# Antes del cambio de versión, para no publicar un bump que no se pueda desplegar
echo -e "\n${YELLOW}[3/5] Conectando y comprobando el servidor...${NC}"

SSH_LOG="$(mktemp)"
trap 'rm -f -- "$SSH_LOG" "${ASKPASS_FILE:-}"' EXIT
if ! run_remote preflight 2> "$SSH_LOG"; then
  cat -- "$SSH_LOG" >&2
  if grep -qE 'Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED' "$SSH_LOG"; then
    host_key_help
  fi
  die "No se pudo conectar o el servidor no está listo. No se modificó nada."
fi
cat -- "$SSH_LOG" >&2
echo -e "${GREEN}  ✓ Servidor listo${NC}"

# ============================================
# INCREMENTAR VERSIÓN (PATCH)
# ============================================
echo -e "\n${YELLOW}[4/5] Incrementando la versión patch...${NC}"

BUMP_RESULT="$(bump_version write)" || die "No se pudo incrementar la versión."
VERSION_NUEVA="${BUMP_RESULT#* }"
echo -e "  Versión anterior: ${CYAN}${BUMP_RESULT% *}${NC}"
echo -e "  Versión nueva:    ${CYAN}$VERSION_NUEVA${NC}"

git -C "$PROJECT_DIR" commit -m 'chore: bump versión (+0.0.1)' -- package.json package-lock.json \
  || die "No se pudo commitear el cambio de versión; revisa package.json y package-lock.json."
git -C "$PROJECT_DIR" push origin "$BRANCH" \
  || die "No se pudo pushear a origin/$BRANCH. El commit de versión quedó solo en local."
echo -e "${GREEN}  ✓ Versión $VERSION_NUEVA publicada en origin/$BRANCH${NC}"

# ============================================
# DESPLEGAR
# ============================================
echo -e "\n${YELLOW}[5/5] Ejecutando actualización en el servidor...${NC}"

run_remote deploy || die "El despliegue falló; revisa la salida anterior."

echo -e "\n${GREEN}=============================================${NC}"
echo -e "${GREEN}  DESPLIEGUE ACTUALIZADO EXITOSAMENTE${NC}"
echo -e "${GREEN}=============================================${NC}"
echo ""
echo -e "  Servidor:    ${CYAN}$SSH_HOST${NC}"
echo -e "  Ruta:        ${CYAN}$DEPLOY_PATH${NC}"
echo -e "  Rama:        ${CYAN}$BRANCH${NC}"
echo -e "  Versión:     ${CYAN}$VERSION_NUEVA${NC}"
echo -e "  PM2 proceso: ${CYAN}$PM2_NAME${NC}"
echo ""
echo -e "  Ver logs en el servidor: ${CYAN}pm2 logs $PM2_NAME --lines 50${NC}"
echo ""
