#!/usr/bin/env bash
set -euo pipefail
# Raw stdin by default. Bundles contain three base64 lines (source, specs, proofs).
mode=${1:-verify}
case "$mode" in verify|compile|antt) ;; *) exit 64 ;; esac
image=${RATTLE_IMAGE:-ghcr.io/hasanyahsitr/rattle-box:latest}
export MSYS_NO_PATHCONV=1
command -v docker >/dev/null || { echo 'Docker bulunamadı. rattle_doctor çalıştırın.' >&2; exit 125; }
name="rattle-kit-$$-$RANDOM-$RANDOM"
cleanup() { timeout 5s docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
send() {
  if [[ ${2:-} == --bundle ]]; then
    head -c 44000
  else
    head -c 32769 | base64 -w0
    printf '\n\n\n'
  fi
}
send "$@" | timeout -k 1s 10s docker run --rm -i --name "$name" --pull=never \
  --platform linux/amd64 --network=none --read-only --memory=4g --memory-swap=4g \
  --cpus=2 --pids-limit=64 --cap-drop=ALL --security-opt=no-new-privileges \
  --user=10001:10001 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=512m,mode=1777 \
  --ulimit nofile=256:256 --ulimit core=0 --log-driver=none \
  --entrypoint /usr/local/bin/kit-run "$image" "$mode"
