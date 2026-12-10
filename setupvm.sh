#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# RGNODES™ Automated 24/7 KVM VPS & Panel Installer (setupvm.sh)
# Supports Debian 11/12/13 & Ubuntu 20.04/22.04/24.04 (x86_64 & arm64)
# Configures: Node.js 22, PM2, Systemd (rgnodes.service), PRoot, KVM, Cron & UFW
# ==============================================================================

INSTALL_DIR="${RGNODES_INSTALL_DIR:-/opt/rgnodes}"
APP_PORT="${PORT:-3000}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log() {
  printf '\033[1;33m[RGNODES]\033[0m %s\n' "$1"
}

err() {
  printf '\033[1;31m[ERROR]\033[0m %s\n' "$1" >&2
  exit 1
}

if [[ "$(id -u)" -ne 0 ]]; then
  err "Please run setupvm.sh as root (use: sudo bash setupvm.sh)"
fi

export DEBIAN_FRONTEND=noninteractive

log "1/7 Configuring APT/dpkg guards & installing core VPS packages..."
mkdir -p /etc/apt/apt.conf.d /etc/dpkg/dpkg.cfg.d
cat > /etc/apt/apt.conf.d/99rgnodes-fix <<'APTEOF'
Dir::Log::Planner "";
Dir::Log::Terminal "";
Dir::Log::History "";
APT::Sandbox::User "root";
Acquire::Retries "3";
DPkg::Options { "--force-confdef"; "--force-confold"; };
APTEOF
cat > /etc/dpkg/dpkg.cfg.d/99rgnodes-overlay <<'DPKGEOF'
path-exclude=/var/log/runit
path-exclude=/var/log/runit/*
DPKGEOF
rm -f /var/log/apt/eipp.log.xz 2>/dev/null || true

apt-get update -y
apt-get install -y \
  curl wget git ca-certificates gnupg build-essential \
  python3 procps iproute2 lsof unzip tar cron ufw proot debootstrap openssh-server

ARCH="$(uname -m)"
if [[ "${ARCH}" == "aarch64" || "${ARCH}" == "arm64" ]]; then
  apt-get install -y qemu-system-arm libvirt-daemon-system >/dev/null 2>&1 \
    || log "KVM/libvirt optional packages skipped on this architecture/container."
else
  apt-get install -y qemu-kvm libvirt-daemon-system >/dev/null 2>&1 \
    || apt-get install -y qemu-system-x86 libvirt-daemon-system >/dev/null 2>&1 \
    || log "KVM/libvirt optional packages skipped on this architecture/container."
fi

apt-get install -y docker.io >/dev/null 2>&1 || log "docker.io skipped on restricted container."

mkdir -p /run/sshd /etc/ssh/sshd_config.d
cat > /etc/ssh/sshd_config.d/99-rgnodes.conf <<'SSHEOF'
Port 22
AddressFamily any
ListenAddress 0.0.0.0
PermitRootLogin yes
PasswordAuthentication yes
PubkeyAuthentication yes
ClientAliveInterval 60
ClientAliveCountMax 3
SSHEOF
ssh-keygen -A >/dev/null 2>&1 || true

if command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
  systemctl enable --now cron >/dev/null 2>&1 || true
  systemctl enable --now ssh >/dev/null 2>&1 || true
  systemctl enable --now libvirtd >/dev/null 2>&1 || true
  systemctl enable --now docker >/dev/null 2>&1 || true
else
  /usr/sbin/sshd >/dev/null 2>&1 || true
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  CF_ARCH="amd64"
  if [[ "${ARCH}" == "aarch64" || "${ARCH}" == "arm64" ]]; then
    CF_ARCH="arm64"
  fi
  log "Installing Cloudflare Tunnel (cloudflared-${CF_ARCH})..."
  curl -fsSL -L "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}" -o /usr/local/bin/cloudflared || true
  chmod +x /usr/local/bin/cloudflared 2>/dev/null || true
fi

log "2/7 Checking Node.js 22 runtime..."
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
  if [[ "${NODE_MAJOR:-0}" -ge 22 ]]; then
    NEED_NODE=0
    log "Node.js $(node -v) already installed."
  fi
fi

if [[ "$NEED_NODE" -eq 1 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

log "3/7 Installing PM2 process manager globally..."
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi
PM2_BIN="$(command -v pm2)"

log "4/7 Preparing RGNODES™ directory at ${INSTALL_DIR}..."
mkdir -p "${INSTALL_DIR}"
if [[ -f "${SCRIPT_DIR}/package.json" && -f "${SCRIPT_DIR}/server.ts" ]]; then
  if [[ "${SCRIPT_DIR}" != "${INSTALL_DIR}" ]]; then
    cp -a "${SCRIPT_DIR}/." "${INSTALL_DIR}/"
  fi
elif [[ -n "${RGNODES_REPO_URL:-}" ]]; then
  if [[ -d "${INSTALL_DIR}/.git" ]]; then
    git -C "${INSTALL_DIR}" pull --ff-only
  else
    git clone "${RGNODES_REPO_URL}" "${INSTALL_DIR}"
  fi
else
  if [[ ! -f "${INSTALL_DIR}/package.json" ]]; then
    err "Run setupvm.sh from the RGNODES™ project folder or set RGNODES_REPO_URL=<git-url>."
  fi
fi

cd "${INSTALL_DIR}"

if [[ ! -f "${INSTALL_DIR}/.env" ]]; then
  SESSION_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  cat > "${INSTALL_DIR}/.env" <<EOF
PORT=${APP_PORT}
NODE_ENV=production
RGNODES_ROOT_DIR=/root
RGNODES_SESSION_SECRET=${SESSION_SECRET}
EOF
  chmod 600 "${INSTALL_DIR}/.env"
  log "Created ${INSTALL_DIR}/.env with generated session secret."
fi

log "5/7 Installing npm dependencies and building production bundle..."
npm install --no-audit --no-fund
npm run build

log "6/7 Configuring PM2 24/7 daemon and systemd service..."
export PORT="${APP_PORT}"
"${PM2_BIN}" delete rgnodes >/dev/null 2>&1 || true
"${PM2_BIN}" start "${INSTALL_DIR}/ecosystem.config.cjs" --update-env
"${PM2_BIN}" save

if command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
  "${PM2_BIN}" startup systemd -u root --hp /root >/dev/null 2>&1 || true

  cat > /etc/systemd/system/rgnodes.service <<EOF
[Unit]
Description=RGNODES KVM VPS Control Panel (PM2 Managed)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
User=root
WorkingDirectory=${INSTALL_DIR}
Environment=HOME=/root
Environment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=${PM2_BIN} startOrRestart ${INSTALL_DIR}/ecosystem.config.cjs --update-env
ExecReload=${PM2_BIN} reload rgnodes --update-env
ExecStop=${PM2_BIN} stop rgnodes

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable --now rgnodes.service
fi

log "7/7 Configuring firewall & Public IPv4 summary..."
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow "${APP_PORT}/tcp" >/dev/null 2>&1 || true
fi

HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || echo '127.0.0.1')"
PUBLIC_IPV4="$(curl -fsSL -4 --max-time 3 https://api4.ipify.org 2>/dev/null || curl -fsSL -4 --max-time 3 https://ipv4.icanhazip.com 2>/dev/null || echo "${HOST_IP}")"

echo ""
log "================================================================"
log "RGNODES™ Installation Complete — Running 24/7!"
log "Public IPv4: ${PUBLIC_IPV4}"
log "Panel URL:   http://${PUBLIC_IPV4}:${APP_PORT}"
log "SSH Access:  ssh root@${PUBLIC_IPV4}"
log "PM2 Check:   pm2 status"
log "Systemd:     systemctl status rgnodes"
log "Logs:        pm2 logs rgnodes"
log "================================================================"
