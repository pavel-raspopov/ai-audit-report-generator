# Starts Redis for the throttler. Idempotent: creates the container once, then
# starts it when it exists but is stopped.
#
# Usage: bash scripts/redis-start.sh
# Override the container/port with REDIS_CONTAINER / REDIS_PORT.
set -euo pipefail

CONTAINER="${REDIS_CONTAINER:-reports-redis}"
PORT="${REDIS_PORT:-6379}"

if ! docker inspect "$CONTAINER" >/dev/null 2>&1; then
  echo "creating container $CONTAINER"
  docker run -d --name "$CONTAINER" -p "$PORT:6379" redis:7 >/dev/null
else
  docker start "$CONTAINER" >/dev/null 2>&1 || true
fi

printf 'waiting for Redis on :%s ' "$PORT"
for _ in $(seq 1 30); do
  if docker exec "$CONTAINER" redis-cli ping 2>/dev/null | grep -q PONG; then
    echo "ready"
    exit 0
  fi
  printf '.'
  sleep 1
done

echo
echo "Redis did not answer on :$PORT" >&2
exit 1
