#!/usr/bin/env bash
set -euo pipefail
exec > >(tee -a /var/log/rattle-build.log /dev/ttyS0) 2>&1
trap 'echo "RK_FAILED line=$LINENO status=$?"' ERR
export DEBIAN_FRONTEND=noninteractive
meta() { curl -fsS --retry 3 -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
[[ $(uname -m) == x86_64 ]]
grep -qw avx2 /proc/cpuinfo
echo "RK_HOST $(cat /etc/ssh/ssh_host_ed25519_key.pub)"
echo "RK_CPU $(nproc) $(grep MemTotal /proc/meminfo)"
apt-get -o Acquire::Retries=4 update -qq
apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=4 install -y --no-install-recommends \
  ca-certificates git curl build-essential pkg-config libssl-dev musl-tools python3 unzip zip docker.io docker-buildx
systemctl enable --now docker
docker run --rm --network=none --read-only --memory=4g --memory-swap=4g --cpus=2 --pids-limit=64 \
  --cap-drop=ALL --security-opt=no-new-privileges --user 10001:10001 ubuntu:24.04 \
  sh -ec 'grep -qw avx2 /proc/cpuinfo; test "$(id -u)" = 10001; test ! -w /; echo RK_DOCKER_OK'
curl --retry 4 -fsSL https://github.com/bazelbuild/bazelisk/releases/download/v1.31.0/bazelisk-linux-amd64 -o /usr/local/bin/bazel
echo '37c6c243a5a0d2cb6a16a74012c108c47ae9eb5c0455251881e66e7f393a4ce1  /usr/local/bin/bazel' | sha256sum -c -
chmod 755 /usr/local/bin/bazel
useradd -m -s /bin/bash builder
# Keep the compiler build unprivileged. Only the packaging step needs Docker.
runuser -u builder -- bash -euo pipefail <<'BUILD'
cd "$HOME"
curl --retry 4 -fsSL https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init -o rustup-init
echo 'dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13  rustup-init' | sha256sum -c -
chmod 700 rustup-init
./rustup-init -y --profile minimal --default-toolchain none
export PATH="$HOME/.cargo/bin:$PATH"
git clone --no-checkout --depth=1 https://github.com/anthropics/rattle.git upstream
cd upstream
ref=3237c1496bb7566637d2bacf51c67d8c984d4e56
git cat-file -e "$ref^{commit}" || git fetch --depth=1 origin "$ref"
git checkout --detach "$ref"
(cd antt && rustup target add x86_64-unknown-linux-musl)
cd rattle
echo RK_BOOTSTRAP
./bootstrap.sh
build/rattle --help
build/cargo/release/antt --help
BUILD
echo RK_BOOTSTRAPPED
mkdir -p /opt/kit
cd /opt/kit
for ((i=0;i<120;i++)); do
  if meta kit-files >bundle.b64 2>/dev/null; then break; fi
  sleep 30
done
base64 -d bundle.b64 | tar -xzf -
bash scripts/package-box.sh
image=$(meta kit-image)
docker tag rattle-box:local "$image"
if [[ $image == ghcr.io/* ]]; then
  echo RK_LOGIN_REQUIRED
else
  export DOCKER_CONFIG
  DOCKER_CONFIG=$(mktemp -d)
  trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT
  meta_url=http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token
  curl -fsS -H 'Metadata-Flavor: Google' "$meta_url" | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])' |
    docker login -u oauth2accesstoken --password-stdin "${image%%/*}"
  docker push "$image"
  echo RK_PUBLISHED
fi
