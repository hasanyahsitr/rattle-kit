"""Runs inside the network-disabled Rust container on pinned sources."""
import json
from pathlib import Path
import subprocess

root = Path("/data")
out = Path("/out")
tool = "/tmp/target/release/rattle-syn"


def syn(*args):
    return json.loads(subprocess.check_output([tool, *args]))


def require(check, message):
    if not check:
        raise RuntimeError(message)


def main():
    summaries = {}
    for project, count in [("itoa", 4), ("bevy", 1392)]:
        report = syn("scan", root / project)
        summary = report["summary"]
        summaries[project] = summary
        print(project, summary, flush=True)
        require(summary["files"] == count and not report["issues"], project)
        parsed = set(report["parsed"])
        rust_files = {str(f.relative_to(root / project)) for f in (root / project).rglob("*.rs")}
        require(parsed == rust_files, "missed Rust source")
        if project == "bevy":
            previous = set(json.loads(Path("/proof/previous-issues.json").read_text()))
            require(len(previous) == 18 and previous <= parsed, "regression on original 18")
            require(summary["lines"] == 443663 and summary["declarations"] == 18456,
                    "Bevy baseline changed")
        (out / f"{project}.json").write_text(json.dumps(report, ensure_ascii=False))

    manifest = json.loads(Path("/proof/contracts.json").read_text())
    rust, rattle, cases = [], [], []
    for case in manifest:
        key = case["key"]
        f = syn("emit", root / case["file"], key)
        # A new assertion must not silently narrow the approved domain.
        require(f["requires"] == case["requires"], f"{key}: domain changed")
        conditions = f["requires"] + case.get("domain", [])
        clauses = [f"    requires {{ {c} }}" for c in conditions]
        clauses += [f"    ensures {{ {c} }}" for c in case["ensures"]]
        require(case["ensures"], "missing specification")
        rattle.append("\n".join(["#[total]", f["head"], *clauses, f["body"]]))
        rust.append(f["rust"])
        cases.append({**case, "line": f["line"]})
    require([c["key"] for c in cases] == ["divmod100", "CubicNurbs::knots_len",
            "IdentifierMask::get_low", "IdentifierMask::get_high", "half"], "case list changed")
    driver = Path("/proof/main.txt").read_text()
    library = "\n\n".join(rattle) + "\n"
    (out / "lib.rt").write_text(library)
    (out / "main.rt").write_text(library + "\n" + driver)
    (out / "main.rs").write_text("\n\n".join([*rust, driver]))
    (out / "scan.json").write_text(json.dumps({"scans": summaries, "cases": cases}, indent=2))
    subprocess.run(["rustc", "--edition=2021", "-C", "overflow-checks=yes", "-C",
                    "debug-assertions=yes", "/out/main.rs", "-o", "/tmp/reference"], check=True)
    with (out / "rust.txt").open("wb") as result:
        subprocess.run(["/tmp/reference"], stdout=result, timeout=10, check=True)


if __name__ == "__main__":
    main()
