# Everything local development needs: LocalStack (queue, buckets, tables,
# bucket policy) plus Redis for the rate limiter.
#
# Usage: bash scripts/dev-infra.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"

bash "$HERE/localstack-init.sh"
bash "$HERE/redis-start.sh"

echo "Dev infrastructure is ready."
