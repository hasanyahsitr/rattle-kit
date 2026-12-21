#!/usr/bin/env bash
# Invoked only with the server's selected example or generated arithmetic.
set -euo pipefail
umask 077
case "${1:-}" in
  core) suffix=-core ;;
  std) suffix= ;;
  *) exit 64 ;;
esac
mkdir -p kit/{src,specs,proofs}
head -c 32769 >kit/src/lib.rt
size=$(wc -c <kit/src/lib.rt)
(( size > 0 && size <= 32768 )) || exit 64
: >kit/specs/Lib.antt
echo 'pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic' >kit/proofs/Lib.antt
echo '[kit] contracts + [kit] theorem'
bash "/opt/kit-runtime/theorem$suffix.sh"
test -s kit.theorem
echo '[kit] typing'
bash "/opt/kit-runtime/typing$suffix.sh"
test -s kit.typing
