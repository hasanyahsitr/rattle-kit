#!/usr/bin/env bash
set -euo pipefail

# Cloud Run's writable layer is memory-backed. Keep only immutable compiler
# inputs here. Each request still gets its own sources, outputs and AnTT cache.
runtime=/opt/kit-runtime
umask 077
chmod -R u+w "$runtime"
(
  cd /opt/rattle
  find . -type d -printf "$runtime/%P\0" | xargs -0 -r mkdir -p --
  find . -type f -print0 |
    xargs -0 -r -P 8 -n 32 cp --reflink=never --parents -t "$runtime" --
)
cp --reflink=never /usr/local/bin/rattle "$runtime/rattle"
chmod -R a-w "$runtime"
"$runtime/rattle" --help >/dev/null
echo "Read-only runtime ready in ${SECONDS}s"
exec node dist/server.js
