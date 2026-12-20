#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${PROJECT_ID:?Set PROJECT_ID}"
region=${REGION:-us-central1}
repo="$region-docker.pkg.dev/$PROJECT_ID/rattle-kit"
image="$repo/playground:public-$(date -u +%Y%m%d%H%M%S)"
box="${RATTLE_BOX:-$repo/rattle-box@sha256:67ce40a16c8f4e2015020223368754c75166a855b6419ae0bf937064b7460c66}"
[[ "$box" =~ @sha256:[0-9a-f]{64}$ ]] || exit 64
src=$(mktemp -d)
trap 'rm -rf -- "$src"' EXIT
git archive HEAD apps/playground packages scripts package.json package-lock.json tsconfig.json .dockerignore | tar xf - -C "$src"
cloud=(--project="$PROJECT_ID" --region="$region")
gcloud builds submit "$src" "${cloud[@]}" --config="$src/apps/playground/cloudbuild.yaml" \
  --substitutions="_BOX=$box,_DEST=$image"
# Warm the image's read-only libraries before the first ten-second proof.
gcloud run deploy rattle-playground "${cloud[@]}" --image="$image" \
  --service-account="rattle-web@$PROJECT_ID.iam.gserviceaccount.com" \
  --min=0 --max=3 --min-instances=0 --max-instances=3 --concurrency=1 \
  --timeout=30 --cpu=2 --memory=4Gi --no-cpu-boost --execution-environment=gen2 \
  --command=/bin/bash '--args=-ec,cat /usr/local/bin/rattle > /dev/null && find /opt/rattle -type f -print0 | xargs -0 -P 8 -n 64 cat > /dev/null && exec node dist/server.js' \
  --allow-unauthenticated
origin=$(gcloud run services describe rattle-playground "${cloud[@]}" --format='value(status.url)')
echo "RUN_ORIGIN=$origin"
