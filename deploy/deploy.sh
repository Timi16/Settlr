#!/usr/bin/env bash
# Run on your own machine: builds here (the server has one CPU), uploads, installs, migrates, restarts.
#   SERVER=root@1.2.3.4 SSH_KEY=~/.ssh/key deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${SERVER:?}" "${SSH_KEY:?}"
SSH="ssh -i $SSH_KEY -o IdentitiesOnly=yes -o BatchMode=yes"

pnpm --filter @settlr/backend build
(cd apps/web && API_URL=http://127.0.0.1:4310 npx next build)

$SSH "$SERVER" 'bash -s' < deploy/setup.sh
rsync -az --delete -e "$SSH" --exclude node_modules --exclude .git --exclude '.env*' --exclude .pgdata --exclude '*.secret.json' \
  --exclude 'apps/web/.next/cache' --exclude 'apps/web/.next/dev' --exclude evidence --exclude demo ./ "$SERVER:/srv/settlr/"
$SSH "$SERVER" 'bash -s' <<'REMOTE'
set -euo pipefail
cd /srv/settlr
set -a; . /etc/settlr/env; set +a
docker compose -f deploy/compose.yaml up -d --wait
CI=true nice -n 15 pnpm install --prod --frozen-lockfile --config.confirmModulesPurge=false
chown -R settlr:settlr /srv/settlr
install -m 644 deploy/settlr-*.service /etc/systemd/system/
for n in api worker; do
  mkdir -p /etc/systemd/system/settlr-$n.service.d
  printf '[Service]\nEnvironmentFile=/etc/settlr/env\n' > /etc/systemd/system/settlr-$n.service.d/env.conf
done
(cd apps/backend && node dist/migrate.js)
systemctl daemon-reload
systemctl enable --quiet settlr-api settlr-worker settlr-web
systemctl restart settlr-api settlr-worker settlr-web
install -m 755 deploy/backup.sh /etc/cron.daily/settlr-backup
for i in $(seq 1 30); do curl -sf http://127.0.0.1:4310/api/health && break; sleep 3; done; echo
curl -s -o /dev/null -w 'site %{http_code}\n' http://127.0.0.1:3310/
REMOTE
