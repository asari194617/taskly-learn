"""Prepare two Workers asset sets with the same retained Next.js exports."""
import shutil
import sys
from pathlib import Path

current, candidate = map(Path, sys.argv[1:3])
revision = sys.argv[3]
assets = Path("output/v1/workers/default/assets")
target = candidate / assets
baseline = current / assets
namespace = "__learn"

# Archive the static files and flight data needed by open tabs. HTML stays at
# the canonical URLs and belongs to the Worker version handling that request.
release = target / namespace / revision
shutil.copytree(target / "_next/static", release / "_next/static")
for source in target.rglob("*.txt"):
    relative = source.relative_to(target)
    if relative.parts[0] in {namespace, "_next"} or relative == Path("robots.txt"):
        continue
    destination = release / relative
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)

history = current / "web-history"
previous = history.read_text().splitlines() if history.exists() else []
retained = [revision] + [old for old in previous if old != revision][:3]
for old in retained[1:]:
    shutil.copytree(baseline / namespace / old, target / namespace / old)

# Keep the original unversioned assets on the first rollout while clients migrate.
if not previous:
    shutil.copytree(baseline / "_next/static", target / "_next/static", dirs_exist_ok=True)

(candidate / "web-history").write_text("\n".join(retained) + "\n")
# Both versions must serve the same assets before a candidate receives traffic.
shutil.copytree(target / namespace, baseline / namespace, dirs_exist_ok=True)
