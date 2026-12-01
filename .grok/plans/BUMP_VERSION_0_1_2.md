# Plan: Publish TravelPlan 0.1.2

**Date**: 2026-12-01
**Task**: Bump the app version to 0.1.2 and publish a GitHub release whose notes cover configurable reasoning effort since 0.1.1.
**Priority**: Medium
**Estimated Effort**: 1 hour / 3 steps

## 1. Context & Requirements
- **Goal**: `travel_planner.__version__` and `pyproject.toml` are `0.1.2`. `GET /api/health` returns `app_version` `0.1.2`. GitHub release `0.1.2` is published on `main` with notes for ZD-36 / pull request #11.
- **Constraints**: Tag `0.1.2`, matching `0.1.0` and `0.1.1` (no `v` prefix). Do not retag `0.1.1`. Leave untracked local catalogs, `.cursor/`, and `.worktrees/` out of the commit.
- **Assumptions**: `origin/main` is `d02b9ab` (merge of pull request #11). The product change since tag `0.1.1` (`16e4cae`) is the reasoning-effort wiring.
- **Out of Scope**: Changing the Zeus client pin. A new catalog sync. Publishing a Python package to PyPI.

## 2. Analysis & Research
- Key files explored: `pyproject.toml`, `src/travel_planner/__init__.py`, `src/travel_planner/app.py`, `tests/test_app.py`, `.grok/guides/RELEASE_0_1_1.md`, GitHub release `0.1.1`
- Potential risks/edge cases:
  - Branch protection rejects a direct push to `main` → Mitigation: open a pull request and publish the release only after that commit is on `main`
  - Tag `v0.1.2` would split the existing `0.1.x` tag series → Mitigation: tag `0.1.2`
  - Health fallback stays `0.1.1` if `__version__` is missing → Mitigation: update the fallback and assert `app_version == "0.1.2"`
- Alternatives considered: Tag `d02b9ab` without a version commit (the running app would still report `0.1.1`).

## 3. Step-by-Step Implementation Plan
1. **Bump the version strings**
   - Files to change: `pyproject.toml`, `src/travel_planner/__init__.py`, `src/travel_planner/app.py`, `tests/test_app.py`
   - Changes: version and health fallback `0.1.2`; health test expects that string
   - Commands to run: `.venv/bin/pytest tests/test_app.py::test_health_zeus_client_version -q`
   - Tests needed: [ ] health `app_version` is `0.1.2`

2. **Record the release**
   - Files to change: `.grok/plans/BUMP_VERSION_0_1_2.md`, `.grok/guides/RELEASE_0_1_2.md`, `.grok/guides/RELEASE_0_1_1.md`
   - Changes: plan and guide for the 0.1.2 publish; mark the 0.1.1 guide superseded
   - Tests needed: [ ]

3. **Publish**
   - Files to change: none (git tag + GitHub release)
   - Changes: commit the bump, merge to `main`, `gh release create 0.1.2` with the ZD-36 notes
   - Commands to run: `gh release create 0.1.2`
   - Tests needed: [ ] `gh release view 0.1.2` shows the notes and the new tag

## 4. Verification & Rollback
- **Tests**: `tests/test_app.py::test_health_zeus_client_version`
- **Review Checklist**:
  - [ ] Code style/linting passes
  - [ ] No breaking changes
  - [ ] Feature guide created or updated in `.grok/guides/RELEASE_0_1_2.md`
- **Rollback Plan**: Delete the GitHub release and tag `0.1.2`, then revert the version commit. `0.1.1` stays on `16e4cae`.

## 5. Open Questions / Decisions Needed
- None. Publish goes to the existing GitHub repo release, matching `0.1.1`. The tag is `0.1.2`.
