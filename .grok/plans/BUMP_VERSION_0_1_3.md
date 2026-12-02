# Plan: Bump TravelPlan to 0.1.3 and publish

**Date**: 2026-12-02
**Task**: Set the app version to 0.1.3 and publish tag `0.1.3`.  
**Priority**: Medium  
**Estimated Effort**: 1 hour / 2 steps

## 1. Context & Requirements
- **Goal**: `travel_planner.__version__`, `pyproject.toml`, the `/api/health` fallback, and the health test are `0.1.3`. Tag `0.1.3` on that commit starts the Release workflow, which publishes the GitHub release after the checks pass.
- **Constraints**: Tag shape is `0.1.3` with no `v` prefix. Do not move tag `0.1.2`. Leave `config.json` `build_version` unchanged.
- **Assumptions**: `main` already contains pull request #13 and the README Release badge. The Release workflow on `main` creates the GitHub release.
- **Out of Scope**: Changing the Zeus client pin. Rewriting the 0.1.2 release notes.

## 2. Analysis & Research
- Key files explored: `pyproject.toml`, `src/travel_planner/__init__.py`, `src/travel_planner/app.py`, `tests/test_app.py`, `.github/workflows/release.yml`, `scripts/publish_github_release.sh`, `.grok/guides/RELEASE_0_1_2.md`
- Potential risks/edge cases:
  - Tagging a commit that is still `0.1.2` makes the publish script exit 1 → Mitigation: tag only the bump commit
  - An existing GitHub release `0.1.3` would be left unchanged → Mitigation: confirm `gh release view 0.1.3` is missing before pushing the tag
- Alternatives considered: Hand-writing `gh release create` skips the Playwright and image checks. The tag push is the publish path this repo now uses.

## 3. Step-by-Step Implementation Plan
1. **Bump the version strings**
   - Files to change: `pyproject.toml`, `src/travel_planner/__init__.py`, `src/travel_planner/app.py`, `tests/test_app.py`, `.grok/guides/RELEASE_0_1_3.md`, `.grok/guides/RELEASE_0_1_2.md`, `.grok/plans/BUMP_VERSION_0_1_3.md`
   - Changes: version and health fallback `0.1.3`; mark the 0.1.2 guide superseded
   - Commands to run: `.venv/bin/pytest tests/test_app.py::test_health_zeus_client_version -q` and `RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3`
   - Tests needed: [ ] health `app_version` is `0.1.3`

2. **Publish the tag**
   - Files to change: none
   - Changes: push `main`, then push tag `0.1.3`
   - Commands to run: `git push origin main` and `git push origin 0.1.3`
   - Tests needed: [ ] Release workflow is green and `gh release view 0.1.3` succeeds

## 4. Verification & Rollback
- **Tests**: health version test, local version gate, then the Release workflow on the tag
- **Review Checklist**:
  - [ ] Code style/linting passes
  - [ ] No breaking changes
  - [ ] Feature guide created or updated in `.grok/guides/RELEASE_0_1_3.md`
- **Rollback Plan**: Delete the GitHub release and tag `0.1.3`, then revert the version commit. Tag `0.1.2` stays on `a02c7a2`.

## 5. Open Questions / Decisions Needed
- None. Publish uses the Release workflow.
