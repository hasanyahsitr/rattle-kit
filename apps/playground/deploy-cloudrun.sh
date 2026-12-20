#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
project=${PROJECT_ID:-$(gcloud config get-value project)}
region=${REGION:-us-central1}
repo="$region-docker.pkg.dev/$project/rattle-kit"
image="$repo/playground:$(date -u +%Y%m%d%H%M%S)"
: "${RATTLE_WORKER_URL:?Set an HTTPS origin for the private Linux worker}"
: "${RUN_SERVICE_ACCOUNT:?Set a dedicated Cloud Run service account with access to the worker secret}"
[[ $RATTLE_WORKER_URL =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?/?$ ]] || exit 64
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
tar cf - package*.json tsconfig.json packages/core/*.ts packages/{rust2rattle,rattle-mcp}/{*.ts,*.js,package.json} scripts/*.{mjs,sh} apps/playground/{*.ts,*.js,*.html,package.json,src,public} | tar xf - -C "$tmp"
cp apps/playground/Dockerfile .dockerignore "$tmp/"
printf '%s\n' '**/node_modules' '**/dist' '**/.env*' >"$tmp/.gcloudignore"
gcloud builds submit "$tmp" --tag="$image" --project="$project" --region="$region"
gcloud run deploy rattle-playground-private --image="$image" --region="$region" --project="$project" \
  --min=0 --max=3 --concurrency=4 --timeout=60s --memory=512Mi --cpu=1 \
  --service-account="$RUN_SERVICE_ACCOUNT" --no-allow-unauthenticated \
  --set-env-vars="RATTLE_WORKER_URL=$RATTLE_WORKER_URL" \
  --set-secrets=RATTLE_WORKER_TOKEN=rattle-worker-token:latest
