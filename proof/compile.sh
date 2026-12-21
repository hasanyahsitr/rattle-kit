#!/usr/bin/env bash
# Build the same function text that was checked by kit-run. This test driver
# and executable are not covered by an end-to-end compiler verdict.
set -euo pipefail
rattle build --unproved --crate-name kit --output /tmp/check --threads 2 --library-crates core,os,access,heap,global,alloc,std \
 core=library/core/src/lib.rt os=library/os/src/lib.rt,core \
 access=library/access/src/lib.rt,core,os heap=library/heap/src/lib.rt,core,access,os \
 global=library/global/src/lib.rt,core alloc=library/alloc/src/lib.rt,core,global \
 std=library/std/src/lib.rt,core,access,alloc,global,heap,os kit=main.rt,core,std
/tmp/check
