#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "Este instalador requiere Linux/Debian."
  exit 1
fi

if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  source /etc/os-release
else
  echo "No se pudo detectar la distribución Linux."
  exit 1
fi

if [[ "${ID:-}" != "debian" && "${ID_LIKE:-}" != *debian* ]]; then
  echo "Este instalador está diseñado para Debian o derivadas Debian."
  exit 1
fi

if [[ "${EUID}" -ne 0 ]]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    echo "Ejecuta este script como root o instala sudo."
    exit 1
  fi
else
  SUDO=""
fi

SKIP_INSTALL=false
NO_START=false
for arg in "$@"; do
  case "$arg" in
    --skip-install) SKIP_INSTALL=true ;;
    --no-start) NO_START=true ;;
    --help|-h)
      cat <<'EOF'
Uso: ./install-and-run.sh [opciones]

Opciones:
  --skip-install  No instala paquetes ni Docker; solo ejecuta el proyecto.
  --no-start      Instala las dependencias pero no levanta los contenedores.
EOF
      exit 0
      ;;
    *)
      echo "Opción desconocida: $arg"
      exit 1
      ;;
  esac
done

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

if [[ "$SKIP_INSTALL" == false ]]; then
  echo "==> Instalando dependencias del sistema..."
  $SUDO apt-get update
  $SUDO apt-get install -y ca-certificates curl gnupg make git xz-utils

  echo "==> Configurando el repositorio oficial de Docker..."
  $SUDO install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/debian/gpg | $SUDO tee /etc/apt/keyrings/docker.asc >/dev/null
  $SUDO chmod a+r /etc/apt/keyrings/docker.asc

  . /etc/os-release
  if [[ -z "${VERSION_CODENAME:-}" ]]; then
    echo "No se pudo determinar el codename de Debian."
    exit 1
  fi

  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian ${VERSION_CODENAME} stable" |
    $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null

  $SUDO apt-get update
  $SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

  echo "==> Instalando Node.js 22..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO bash -
  $SUDO apt-get install -y nodejs

  if command -v systemctl >/dev/null 2>&1; then
    $SUDO systemctl enable --now docker
  fi

  if [[ -n "${SUDO_USER:-}" ]]; then
    $SUDO usermod -aG docker "$SUDO_USER" || true
  elif [[ "${EUID}" -ne 0 && -n "${USER:-}" ]]; then
    $SUDO usermod -aG docker "$USER" || true
  fi
else
  echo "==> Omisión de instalación solicitada."
fi

if [[ "$NO_START" == true ]]; then
  echo "Instalación preparada. Arranque omitido por --no-start."
  exit 0
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker no está disponible."
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose no está disponible."
  exit 1
fi

if [[ ! -f docker-compose.yml ]]; then
  echo "No se encontró docker-compose.yml en $PROJECT_DIR."
  exit 1
fi

if command -v make >/dev/null 2>&1; then
  echo "==> Construyendo y levantando los contenedores con Makefile..."
  make build
  make up
else
  echo "==> Construyendo y levantando los contenedores con Docker Compose..."
  docker compose up -d --build
fi

echo "==> Esperando a que la interfaz responda..."
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:8080/ >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

if curl -fsS http://127.0.0.1:8080/ >/dev/null 2>&1; then
  echo "Turbine Billing disponible en http://localhost:8080/"
else
  echo "La interfaz no respondió a tiempo. Revisa: docker compose ps -a"
  exit 1
fi

echo
make status 2>/dev/null || docker compose ps -a
