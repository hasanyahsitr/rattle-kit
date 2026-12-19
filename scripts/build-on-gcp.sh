#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
project=${PROJECT_ID:-$(gcloud config get-value project)}
zone=${ZONE:-us-central1-a}
region=${zone%-*}
image=ghcr.io/hasanyahsitr/rattle-box:latest
account=(--no-service-account --no-scopes)
case ${REGISTRY:-ghcr} in
  gar)
    image="$region-docker.pkg.dev/$project/rattle-kit/rattle-box:latest"
    account=("--service-account=rattle-box-builder@$project.iam.gserviceaccount.com" --scopes=cloud-platform)
    gcloud artifacts repositories describe rattle-kit --location="$region" --project="$project" >/dev/null ;;
  ghcr)
    : "${GHCR_TOKEN:?Set GHCR_TOKEN with write:packages. See KURULUM_TR.md}"
    ;;
  *) exit 64 ;;
esac
[[ $project =~ ^[a-z][a-z0-9-]+$ && $zone =~ ^[a-z]+-[a-z0-9]+-[a-z]$ ]] || exit 64
tmp=$(mktemp -d)
vm="rattle-kit-spot-$(od -An -N6 -tx1 /dev/urandom | tr -d ' ')"
owned=0
opts=(--project="$project" --zone="$zone" --quiet)
cleanup() {
  rm -rf -- "$tmp"
  if (( owned )); then
    for delay in 1 5 15; do
      if gcloud compute instances delete "$vm" "${opts[@]}" --delete-disks=boot; then return; fi
      sleep "$delay"
    done
    echo "Silme teyit edilemedi. VM: $vm. Sunucu üst sınırı 10 saat." >&2
  fi
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM

if [[ ${1:-} == --watch ]]; then
  vm=${2:?VM name required}
  [[ $vm =~ ^rattle-kit-spot-[0-9a-f]+$ ]]
  [[ $(gcloud compute instances describe "$vm" "${opts[@]}" --format='value(labels.task)') == rattle-kit ]]
  owned=1
else
  tar czf - docker/Dockerfile docker/kit-run.sh scripts/{package-box.sh,probe.sh,export-runtime.py,run-sandbox.sh} |
    base64 -w0 >"$tmp/files"
  # Use relative paths with gcloud on Git Bash where possible.
  bundle="$tmp/files"
  if command -v cygpath >/dev/null; then bundle=$(cygpath -m "$bundle"); fi
  echo "$vm -> $image"
  gcloud compute instances create "$vm" "${opts[@]}" --machine-type=n2-standard-8 \
    --provisioning-model=SPOT --max-run-duration=10h --instance-termination-action=DELETE \
    --no-restart-on-failure --maintenance-policy=TERMINATE --boot-disk-auto-delete \
    --boot-disk-size=120GB --boot-disk-type=pd-balanced --image-family=ubuntu-2404-lts-amd64 \
    --image-project=ubuntu-os-cloud --labels=task=rattle-kit "${account[@]}" \
    --metadata="block-project-ssh-keys=TRUE,kit-image=$image" \
    --metadata-from-file="startup-script=scripts/spot-startup.sh,kit-files=$bundle"
  owned=1
fi

# The fallback TTL is enforced by Compute Engine even if this controller disappears.
while (( SECONDS < 36000 )); do
  if gcloud compute instances get-serial-port-output "$vm" "${opts[@]}" >"$tmp/log" 2>"$tmp/errors"; then
    tail -3 "$tmp/log"
    if grep -q 'RK_FAILED' "$tmp/log"; then tail -40 "$tmp/log" >&2; exit 1; fi
    if grep -q 'RK_PUBLISHED' "$tmp/log"; then echo "$image"; exit 0; fi
    if grep -q 'RK_LOGIN_REQUIRED' "$tmp/log" && [[ $image == ghcr.io/* ]]; then
      # Never put credentials in instance metadata, shell arguments, files in the repo or build logs.
      printf '%s\n' "$GHCR_TOKEN" | gcloud compute ssh "rkpush@$vm" "${opts[@]}" \
        --ssh-key-expire-after=10m --command="sudo bash -ec 'export DOCKER_CONFIG=\$(mktemp -d); trap \"rm -rf -- \\\$DOCKER_CONFIG\" EXIT; docker login ghcr.io -u hasanyahsitr --password-stdin; docker push $image'"
      exit 0
    fi
  else
    cat "$tmp/errors" >&2
    if grep -qi 'was not found' "$tmp/errors"; then owned=0; exit 1; fi
  fi
  sleep 60
done
exit 124
