#!/usr/bin/env sh
# Cuts the site's NATS link in the middle of a drain, restores it, and checks that every
# summary arrives exactly once (R7: no data loss during link failures).
# Requires the local Compose environment to be running Docker, with no other site-fault run in progress.
set -eu

COMPOSE="docker compose -f deploy/compose/docker-compose.yml --profile fault"
TOXI="http://localhost:8474"
TENANT="tenant-fault-$(date +%s)-$$"
export SIM_TENANT_ID="$TENANT"

echo "tenant under test: $TENANT"
$COMPOSE up -d central-timescaledb central-nats toxiproxy collector

# Throttle the upstream so the batch takes long enough to be cut in the middle.
curl -sf -X POST "$TOXI/proxies/nats/toxics" \
  -H 'Content-Type: application/json' \
  -d '{"name":"slow","type":"bandwidth","stream":"upstream","attributes":{"rate":5}}' >/dev/null

$COMPOSE up -d site-fault
sleep 5

echo "cutting link"
curl -sf -X POST "$TOXI/proxies/nats" -H 'Content-Type: application/json' -d '{"enabled":false}' >/dev/null
sleep 10

echo "restoring link"
curl -sf -X POST "$TOXI/proxies/nats" -H 'Content-Type: application/json' -d '{"enabled":true}' >/dev/null
curl -sf -X DELETE "$TOXI/proxies/nats/toxics/slow" >/dev/null

$COMPOSE wait site-fault >/dev/null
CID=$($COMPOSE ps -a -q site-fault)
SITE_EXIT=$(docker inspect -f '{{.State.ExitCode}}' "$CID")

# Wait for the collector to store everything the site confirmed.
sleep 5
RESULT=$($COMPOSE exec -T central-timescaledb psql -U monitor -d monitor -tA \
  -c "SELECT count(*), count(DISTINCT (machine_id, metric, window_start)) FROM summaries WHERE tenant_id = '$TENANT';")
ROWS=$(echo "$RESULT" | cut -d'|' -f1)
DISTINCT=$(echo "$RESULT" | cut -d'|' -f2)

echo "site exit=$SITE_EXIT rows=$ROWS distinct=$DISTINCT"
if [ "$SITE_EXIT" = "0" ] && [ "$ROWS" = "500" ] && [ "$DISTINCT" = "500" ]; then
  echo "PASS: 500 summaries stored exactly once"
else
  echo "FAIL: expected exit 0 and 500 distinct rows"
  exit 1
fi
