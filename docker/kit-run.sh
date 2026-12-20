#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /tmp
mkdir -p kit/{src,specs,proofs}
files=(kit/src/lib.rt kit/specs/Lib.antt kit/proofs/Lib.antt)
for f in "${files[@]}"; do
  IFS= read -r line
  printf '%s' "$line" | base64 -d >"$f"
done
(( $(cat "${files[@]}" | wc -c) <= 32768 )) || exit 64
test -s kit/src/lib.rt
case "$1" in
  compile) bash /opt/rattle/object.sh; wc -c /tmp/kit.rto ;;
  verify)
    if [[ ! -s kit/proofs/Lib.antt ]]; then
      echo 'pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic' >kit/proofs/Lib.antt
    fi
    for step in contracts theorem typing; do
      echo "[kit] $step"
      bash "/opt/rattle/$step.sh"
    done ;;
  antt)
    mkdir scratch
    mv kit/src/lib.rt scratch/Lib.antt
    cd scratch
    printf '%s\n' '{"name":"scratch","src":"."}' >antt-project.json
    antt check Lib.antt ;;
  *) exit 64 ;;
esac
