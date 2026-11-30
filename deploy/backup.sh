#!/usr/bin/env bash
# Nightly database dump, kept for seven days. Copy it off the server as well if the data matters.
set -euo pipefail
mkdir -p /var/backups/settlr && chmod 700 /var/backups/settlr
docker exec settlr-postgres pg_dump -U settlr -Fc settlr > "/var/backups/settlr/settlr-$(date +%F).dump.part"
mv "/var/backups/settlr/settlr-$(date +%F).dump.part" "/var/backups/settlr/settlr-$(date +%F).dump"
find /var/backups/settlr -name 'settlr-*.dump' -mtime +7 -delete
