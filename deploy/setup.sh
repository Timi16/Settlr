#!/usr/bin/env bash
# First time only, on the server as root. Safe to run again. Touches nothing outside Settlr.
set -euo pipefail
id settlr &>/dev/null || useradd --system --home /srv/settlr --shell /usr/sbin/nologin settlr
mkdir -p /srv/settlr /etc/settlr
if [ ! -f /etc/settlr/env ]; then
  DB=$(openssl rand -hex 24)
  umask 077
  cat > /etc/settlr/env <<ENV
POSTGRES_PASSWORD=$DB
DATABASE_URL=postgres://settlr:$DB@127.0.0.1:5436/settlr
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
APP_URL=https://usesettlr.xyz
PORT=4310
TRUST_PROXY_HOPS=1
ENV
fi
chown root:settlr /etc/settlr/env && chmod 640 /etc/settlr/env
