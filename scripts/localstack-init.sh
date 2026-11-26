# Create the LocalStack resources this project needs (SQS queue, S3 bucket,
# DynamoDB table) and start the container if it is not running.
#
# Safe to re-run: every step is skipped when the resource already exists, and
# LocalStack here has no volume, so a recycled container loses them all.
#
# Usage: bash scripts/localstack-init.sh
# Override names with REPORT_QUEUE_NAME / REPORT_BUCKET / REPORT_TABLE_NAME.
set -euo pipefail

CONTAINER="${LOCALSTACK_CONTAINER:-reports-localstack}"
IMAGE="${LOCALSTACK_IMAGE:-localstack/localstack:3.8.1}"
QUEUE="${REPORT_QUEUE_NAME:-reports}"
BUCKET="${REPORT_BUCKET:-reports-local}"
TABLE="${REPORT_TABLE_NAME:-reports-jobs}"

if ! docker inspect "$CONTAINER" >/dev/null 2>&1; then
  echo "creating container $CONTAINER from $IMAGE"
  docker run -d --name "$CONTAINER" -p 4566:4566 "$IMAGE" >/dev/null
else
  docker start "$CONTAINER" >/dev/null 2>&1 || true
fi

printf 'waiting for LocalStack on :4566 '
for _ in $(seq 1 60); do
  if curl -s http://localhost:4566/_localstack/health >/dev/null 2>&1; then
    echo "ready"
    break
  fi
  printf '.'
  sleep 1
done

lsl() { docker exec "$CONTAINER" awslocal "$@"; }

lsl sqs create-queue --queue-name "$QUEUE" >/dev/null
echo "queue   $QUEUE"

if ! lsl s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  lsl s3 mb "s3://$BUCKET" >/dev/null
fi
echo "bucket  $BUCKET"

if ! lsl dynamodb describe-table --table-name "$TABLE" >/dev/null 2>&1; then
  lsl dynamodb create-table \
    --table-name "$TABLE" \
    --attribute-definitions AttributeName=jobId,AttributeType=S \
    --key-schema AttributeName=jobId,KeyType=HASH \
    --billing-mode PAY_PER_REQUEST >/dev/null
fi
echo "table   $TABLE"

echo "LocalStack is ready."
