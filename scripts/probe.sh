#!/usr/bin/env bash
set -euo pipefail
cd /home/builder/upstream/rattle
mkdir -p kit/{src,specs,proofs}
cat >kit/BUILD.bazel <<'EOF'
load("//bazel:rules.bzl", "rattle_library")
rattle_library(name = "kit", deps = ["//library/std"])
EOF
cat >kit/src/lib.rt <<'EOF'
#[total]
pub fn add(a: u32, b: u32) -> u32
    requires { a + b < 2 ^ 32 }
    ensures { result ≡ a + b }
{
    a + b
}
EOF
echo 'pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic' >kit/proofs/Lib.antt
echo '-- Definitions' >kit/specs/Lib.antt
bazel aquery --output=jsonproto //kit:kit >"$HOME/actions.json"
