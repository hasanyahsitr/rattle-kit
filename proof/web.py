"""Export only fixed, checked code and the two raw traces. No submitted code."""
from pathlib import Path
import hashlib
import json
import sys

run = Path(sys.argv[1])
web = Path(__file__).resolve().parents[1] / "apps/playground"
report = json.loads((run / "result.json").read_text())
rust = (run / "main.rs").read_text().split("\n\n")
library = (run / "lib.rt").read_bytes()
if hashlib.sha256(library).hexdigest() != report["proof"]["librarySha256"]:
    raise ValueError("wrong library")
if report["comparison"]["mismatches"] != 0 or not all(
    report["proof"][k] for k in ("contracts", "theorem", "typing", "mutantRejected")
):
    raise ValueError("incomplete verification")
rattle = library.decode().strip().split("\n\n")
cases = {}
for i, c in enumerate(report["cases"]):
    if c["file"].startswith("engine/"):
        continue
    key = c["key"].split("::")[-1]
    if "fn " + key + "(" not in rust[i] or "fn " + key + "(" not in rattle[i]:
        raise ValueError("unexpected function")
    cases[key] = {"rust": rust[i], "rattle": rattle[i]}
assets = web / "public/results"
assets.mkdir(exist_ok=True)
for lang in ["rust", "rattle"]:
    data = (run / (lang + ".txt")).read_bytes()
    sha = report["comparison"][lang + "Sha256"]
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError("wrong raw data")
    (assets / (lang + ".txt")).write_bytes(data)
(web / "src/evidence.json").write_text(json.dumps({
    "cases": cases, "comparison": report["comparison"]
}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
