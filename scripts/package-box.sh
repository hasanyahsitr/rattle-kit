#!/usr/bin/env bash
set -euo pipefail
cd /opt/kit
install -m755 scripts/probe.sh /home/builder/probe.sh
install -m644 scripts/export-runtime.py /home/builder/export-runtime.py
runuser -u builder -- bash -euo pipefail <<'BUILD'
cd ~/upstream/rattle
~/probe.sh
bazel build --jobs=6 //kit:kit
cd "$(bazel info execution_root)"
python3 ~/export-runtime.py ~/actions.json ~/runtime
BUILD
src=/home/builder/upstream
mkdir -p build/notices
cp -R /home/builder/runtime build/
chmod -R a+rX build/runtime
install "$src/rattle/build/rattle" build/rattle
install "$src/rattle/build/cargo/release/antt" build/antt
(cd "$src" && runuser -u builder -- git ls-files -z | grep -ziE '(^|/)(LICENSE|COPYING|COPYRIGHT|NOTICE)([^/]*)$' |
  xargs -0 cp -L --parents -t /opt/kit/build/notices)
docker build --platform linux/amd64 -f docker/Dockerfile -t rattle-box:local .
export RATTLE_IMAGE=rattle-box:local
docker run --rm --network=none rattle-box:local rattle --help
docker run --rm --network=none rattle-box:local antt --help
printf 'self : {A : Type 0} → (x : A) → Id A x x\nself x = refl\n' |
  bash scripts/run-sandbox.sh antt
bash scripts/run-sandbox.sh compile <"$src/rattle/kit/src/lib.rt"
bash scripts/run-sandbox.sh verify <"$src/rattle/kit/src/lib.rt"
if echo 'pub fn bad( {' | bash scripts/run-sandbox.sh verify; then
  echo "Invalid proof accepted" >&2
  exit 1
fi
echo RK_BOX_OK
