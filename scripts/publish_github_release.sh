#!/usr/bin/env bash
# Publish a GitHub release for a TravelPlan version tag after CI has passed.
# Usage: publish_github_release.sh <tag>
# RELEASE_CHECK_ONLY=1 checks the tag against the package version and exits.
set -euo pipefail

tag="${1:?usage: publish_github_release.sh <tag>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

python3 - "$tag" <<'PY'
import pathlib
import re
import sys
import tomllib

tag = sys.argv[1]
root = pathlib.Path(".")
version = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
init = (root / "src/travel_planner/__init__.py").read_text(encoding="utf-8")
match = re.search(r'^__version__\s*=\s*"([^"]+)"', init, re.M)
init_version = match.group(1) if match else ""
errors = []
if version != tag:
    errors.append(f"pyproject.toml version {version!r} != tag {tag!r}")
if init_version != tag:
    errors.append(f"travel_planner.__version__ {init_version!r} != tag {tag!r}")
if errors:
    print("\n".join(errors), file=sys.stderr)
    sys.exit(1)
print(f"version {tag} matches pyproject.toml and travel_planner.__version__")
PY

if [[ "${RELEASE_CHECK_ONLY:-}" == "1" ]]; then
  exit 0
fi

if gh release view "$tag" >/dev/null 2>&1; then
  echo "Release ${tag} already exists. Leaving the existing notes in place."
  exit 0
fi

if prev="$(git describe --tags --abbrev=0 HEAD^ 2>/dev/null)"; then
  log_args=("${prev}..HEAD")
else
  prev=""
  log_args=(-n 20 HEAD)
fi

notes="$(mktemp)"
{
  echo "TravelPlan ${tag}"
  echo
  echo "Unit tests, the Playwright smoke, and the Docker image build passed on this tag."
  echo "The image name on the runner is \`travel-planner:${tag}\`. The workflow does not push the image."
  echo
  echo "## Changes"
  echo
  git log --pretty=format:'- %s' "${log_args[@]}"
  echo
} >"$notes"

gh release create "$tag" --title "$tag" --notes-file "$notes"
rm -f "$notes"
