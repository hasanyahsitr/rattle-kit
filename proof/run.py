#!/usr/bin/env python3
"""Rebuild the entire case study on Linux x86-64. Only Docker and Python 3.10+ required."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
PROOF = ROOT / "proof"
RUST = "rust:1.91.1-bookworm@sha256:c1e5f19e773b7878c3f7a805dd00a495e747acbdc76fb2337a4ebf0418896b33"
BOX = "ghcr.io/hasanyahsitr/rattle-box@sha256:67ce40a16c8f4e2015020223368754c75166a855b6419ae0bf937064b7460c66"
ARCHIVES = {
    "bevy": (
        "https://codeload.github.com/bevyengine/bevy/tar.gz/383b3510455c431f34cf3f2c6e3c2d40eddce744",
        "dc265fe288b55ead76d8c80151af321609497eb4b6483bc1a22f67ade14d5ee5"),
    "itoa": (
        "https://static.crates.io/crates/itoa/itoa-1.0.19.crate",
        "3bd1574e617a9a6c1f8f8181bd7e841e1f20e4277607ef28945765188d6284d4"),
    "rattle": (
        "https://codeload.github.com/anthropics/rattle/tar.gz/3237c1496bb7566637d2bacf51c67d8c984d4e56",
        "4e5d430bc3da0ac290af65d97899923e08cb2941e95258d198666c8b752446f0")
}


def require(ok, msg):
    if not ok:
        raise RuntimeError(msg)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fetch(name, dest, work):
    url, expected = ARCHIVES[name]
    archive = work / (name + ".tgz")
    print("Fetching", name, flush=True)
    with urllib.request.urlopen(url, timeout=120) as response, archive.open("wb") as target:
        shutil.copyfileobj(response, target)
    require(digest(archive.read_bytes()) == expected, f"{name} archive checksum")
    links = []
    with tarfile.open(archive, "r|gz") as tar:
        for member in tar:
            parts = PurePosixPath(member.name).parts[1:]
            if not parts or not (member.isfile() or (name == "rattle" and member.issym())):
                continue
            if name == "rattle":
                if parts[:2] != ("rattle", "library"):
                    continue
                parts = parts[1:]
            elif not parts[-1].endswith(".rs"):
                continue
            require(".." not in parts and not member.name.startswith("/"), member.name)
            path = dest.joinpath(*parts)
            path.parent.mkdir(parents=True, exist_ok=True)
            if member.issym():
                links.append((path, member.linkname))
                continue
            with path.open("xb") as f:
                shutil.copyfileobj(tar.extractfile(member), f)
    # Upstream keeps some standard library modules under library/third_party.
    # Materialize only regular in-tree files after all ordinary files exist.
    for path, target in links:
        source = (path.parent / target).resolve()
        require(source.is_relative_to((dest / "library").resolve()) and source.is_file(),
                f"unexpected library link {path}")
        with path.open("xb") as output:
            output.write(source.read_bytes())


def docker(image, args, mounts, *, online=False, writable=(), stdin=None, timeout=180):
    cmd = ["docker", "run", "--rm", "-i", "--platform=linux/amd64",
           "--network=" + ("bridge" if online else "none"), "--read-only",
           "--memory=4g", "--memory-swap=4g", "--cpus=2", "--pids-limit=64",
           "--security-opt=no-new-privileges", "--cap-drop=ALL",
           "--tmpfs=/tmp:rw,nosuid,nodev,exec,size=1536m,mode=1777",
           "--user", f"{os.getuid()}:{os.getgid()}" if image == RUST else "10001:10001"]
    for dst, src in mounts.items():
        cmd.extend(["-v", f"{src}:{dst}:" + ("rw" if dst in writable else "ro")])
    if image == RUST:
        cmd.extend(["-e", "CARGO_HOME=/cache", "-e", "CARGO_TARGET_DIR=/tmp/target", "-w", "/data/engine"])
    else:
        cmd.extend(["-w", "/code"])
    return subprocess.run([*cmd, image, *args], input=stdin, stdout=subprocess.PIPE,
                          timeout=timeout, check=True).stdout


def verify(source, *, negative=False):
    proc = subprocess.run(["bash", ROOT / "scripts/run-sandbox.sh", "verify"], input=source,
                          env={**os.environ, "RATTLE_IMAGE": BOX}, cwd=ROOT,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=25)
    log = proc.stdout.decode()
    if negative:
        require(proc.returncode != 0 and "[kit] theorem" in log and
                "`divmod100` has goals" in log and "goal returns" in log, log)
    else:
        require(proc.returncode == 0 and all(f"[kit] {s}" in log
                for s in ("contracts", "theorem", "typing")), log)
    return log


def expected():
    for n in range(10000):
        yield f"D {n} {n // 100} {n % 100}"
    for n in [*range(4097), 2**64-5]:
        yield f"K {n} {n+4}"
    words = [j * 2**32 + 1024 - j for j in range(1025)] + [2**64-1]
    for word in words:
        yield f"B {word} {word % 2**32} {word // 2**32}"
    for n in range(256):
        yield f"F {n} {n // 2}"


def compare(rust, rattle):
    oracle = ("\n".join(expected()) + "\n").encode()
    for name, data in (("Rust", rust), ("Rattle", rattle)):
        if data != oracle:
            for i, (got, want) in enumerate(zip(data.splitlines(), oracle.splitlines())):
                require(got == want, f"{name} row {i}: {got!r}, expected {want!r}")
            raise RuntimeError(f"{name} extra, missing or malformed rows")
    return {"bytes": len(oracle), "rows": oracle.count(b"\n"),
            "rustSha256": digest(rust), "rattleSha256": digest(rattle),
            "oracleSha256": digest(oracle), "mismatches": 0}


def run(work, out):
    data = work / "sources"
    code = work / "rattle"
    cache = work / "cache"
    cache.mkdir()
    for image in [RUST, BOX]:
        subprocess.run(["docker", "pull", "--platform=linux/amd64", image],
                       check=True, stdout=subprocess.DEVNULL, timeout=300)
    fetch("itoa", data / "itoa", work)
    fetch("bevy", data / "bevy", work)
    fetch("rattle", code, work)
    engine = data / "engine"
    shutil.copytree(ROOT / "tools/rattle-syn", engine, ignore=shutil.ignore_patterns("target"))
    mounts = {"/data": data, "/cache": cache}
    docker(RUST, ["cargo", "fetch", "--locked"], mounts, online=True, writable=["/cache"])
    # No build.rs from a scanned repository is invoked. Only the pinned analyzer is built.
    result = docker(RUST, ["bash", "-ec", """
        cargo test --release --locked --offline
        cargo build --release --locked --offline
        python3 /proof/prepare.py
    """], {**mounts, "/out": out, "/proof": PROOF}, writable=["/out"])
    print(result.decode(), flush=True)
    src = (out / "lib.rt").read_bytes()
    log = verify(src)
    print(log, flush=True)
    (out / "proof.log").write_text(log)
    # Reject a deliberate implementation bug without touching the contract.
    require(src.count(b"value * 5243") == 1, "mutation anchor")
    bad = verify(src.replace(b"value * 5243", b"value * 5242"), negative=True)
    (out / "negative.log").write_text(bad)
    require((out / "main.rt").read_bytes() == src + b"\n" + (PROOF / "main.txt").read_text().encode(),
            "driver must run the exact checked functions")
    shutil.copyfile(out / "main.rt", code / "main.rt")
    rattle = docker(BOX, ["bash", "/proof/compile.sh"], {"/code": code, "/proof": PROOF})
    (out / "rattle.txt").write_bytes(rattle)
    comparison = compare((out / "rust.txt").read_bytes(), rattle)
    report = json.loads((out / "scan.json").read_text())
    report.update({"proof": {"contracts": True, "theorem": True, "typing": True,
                   "mutantRejected": True, "librarySha256": digest(src)},
                   "comparison": comparison, "inputs": ARCHIVES,
                   "images": {"rust": RUST, "rattle": BOX}})
    (out / "result.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(comparison)


if __name__ == "__main__":
    build = ROOT / "build"
    build.mkdir(exist_ok=True)
    destination = Path(tempfile.mkdtemp(prefix="proof-", dir=build))
    print("Artifacts:", destination, flush=True)
    with tempfile.TemporaryDirectory(prefix="rattle-bench-") as tmp:
        run(Path(tmp), destination)
    print("PASS", destination / "result.json")
