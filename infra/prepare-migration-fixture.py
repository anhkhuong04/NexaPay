"""Build the fixed, previously accepted V6 application for the upgrade test only.

Uses an ignored scratch checkout via git archive; never changes HEAD or user data.
The legacy fixture's tests are not re-run here. Current tests still run normally.
"""
from pathlib import Path, PurePosixPath
import io
import os
import subprocess
import tarfile

BASELINE = "1051349"
ROOT = Path(__file__).resolve().parent.parent
SCRATCH = (ROOT / ".tools" / "migration-fixture-1051349").resolve()
if not SCRATCH.is_relative_to((ROOT / ".tools").resolve()):
    raise RuntimeError("Fixture path escaped scratch workspace")
archive = subprocess.run(
    ["git", "archive", BASELINE, "backend/"], cwd=ROOT,
    check=True, capture_output=True,
).stdout
with tarfile.open(fileobj=io.BytesIO(archive)) as source:
    for member in source.getmembers():
        name = PurePosixPath(member.name)
        target = (SCRATCH / Path(*name.parts)).resolve()
        if name.is_absolute() or ".." in name.parts or not target.is_relative_to(SCRATCH):
            raise RuntimeError("Unsafe archive member")
        if member.isdir():
            target.mkdir(parents=True, exist_ok=True)
        elif member.isfile():
            target.parent.mkdir(parents=True, exist_ok=True)
            with source.extractfile(member) as data:
                target.write_bytes(data.read())
        else:
            raise RuntimeError("Unsupported archive member")
backend = SCRATCH / "backend"
wrapper = backend / ("mvnw.cmd" if os.name == "nt" else "mvnw")
if os.name != "nt":
    wrapper.chmod(wrapper.stat().st_mode | 0o111)
subprocess.run(
    [str(wrapper), "-B", "-ntp", "-DskipTests", "package"],
    cwd=backend, check=True,
)
jar = backend / "target" / "nexapay-0.1.0-SNAPSHOT.jar"
if not jar.is_file():
    raise RuntimeError("Legacy fixture JAR missing")
print(f"Prepared V6 fixture from {BASELINE}: {jar.relative_to(ROOT)}")
