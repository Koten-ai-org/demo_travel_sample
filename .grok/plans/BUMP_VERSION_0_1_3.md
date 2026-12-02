# Plan: Bump TravelPlan to 0.1.3

**Date**: 2026-12-02
**Task**: Set the app version to 0.1.3 so health, package metadata, and a later `0.1.3` tag agree.  
**Priority**: Medium  
**Estimated Effort**: 1 hour / 2 steps

## 1. Context & Requirements
- **Goal**: `travel_planner.__version__`, `pyproject.toml`, the `/api/health` fallback, and the health test are `0.1.3`.
- **Constraints**: Tag shape stays `0.1.3` with no `v` prefix, matching `0.1.0` through `0.1.2`. Do not retag `0.1.2`. Leave `config.json` `build_version` unchanged. Leave untracked catalogs, `.cursor/`, and `.worktrees/` out of any commit.
- **Assumptions**: The product change since published `0.1.2` is the Development and Release workflows on branch `ci/playwright-workflows` (pull request #13).
- **Out of Scope**: Pushing tag `0.1.3`, creating the GitHub release, and changing the Zeus client pin.

## 2. Analysis & Research
- Key files explored: `pyproject.toml`, `src/travel_planner/__init__.py`, `src/travel_planner/app.py`, `tests/test_app.py`, `.grok/guides/RELEASE_0_1_2.md`, commit `e080539`
- Potential risks/edge cases:
  - Health fallback stays `0.1.2` if `__version__` is missing → Mitigation: update the fallback and the health assertion together
  - Tag `0.1.3` pushed before this commit is on `main` fails the release version gate or publishes from the wrong commit → Mitigation: do not tag in this step
- Alternatives considered: Leave the strings at `0.1.2` until the CI pull request merges (the running app would still report `0.1.2` after the workflow lands).

## 3. Step-by-Step Implementation Plan
1. **Bump the version strings**
   - Files to change: `pyproject.toml`, `src/travel_planner/__init__.py`, `src/travel_planner/app.py`, `tests/test_app.py`
   - Changes: version and health fallback `0.1.3`; health test expects that string
   - Commands to run: `.venv/bin/pytest tests/test_app.py::test_health_zeus_client_version -q` and `RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3`
   - Tests needed: [ ] health `app_version` is `0.1.3`

2. **Record the release identity**
   - Files to change: `.grok/plans/BUMP_VERSION_0_1_3.md`, `.grok/guides/RELEASE_0_1_3.md`, `.grok/guides/RELEASE_0_1_2.md`
   - Changes: plan and guide for 0.1.3; mark the 0.1.2 guide superseded
   - Commands to run: none
   - Tests needed: [ ]

## 4. Verification & Rollback
- **Tests**: `tests/test_app.py::test_health_zeus_client_version` and the release version check for `0.1.3`
- **Review Checklist**:
  - [ ] Code style/linting passes
  - [ ] No breaking changes
  - [ ] Feature guide created or updated in `.grok/guides/RELEASE_0_1_3.md`
- **Rollback Plan**: Revert the version commit. Tag `0.1.2` stays on `a02c7a2`.

## 5. Open Questions / Decisions Needed
- None for the string bump. Pushing tag `0.1.3` waits until this commit is on `main`, so Release publishes from that commit.
