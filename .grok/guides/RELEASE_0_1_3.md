# Guide: TravelPlan 0.1.3

**Date**: 2026-12-02
**Feature**: App version 0.1.3, covering the Development and Release workflows
**Status**: Active
**Related Plan**: `.grok/plans/BUMP_VERSION_0_1_3.md`

## 1. Overview
- **Purpose**: Identify this checkout as TravelPlan `0.1.3`.
- **Scope**: Version strings and the `/api/health` app version. The product change since published `0.1.2` is the GitHub Actions work on pull request #13. Creating tag `0.1.3` and the GitHub release is not part of the version-string bump.
- **Entry points**:
  - `GET /api/health` field `app_version`
  - `travel_planner.__version__`
  - `pyproject.toml` `[project].version`

## 2. Architecture & Flow
- **High-level flow**:
  1. `src/travel_planner/__init__.py` sets `__version__` to `0.1.3`.
  2. `pyproject.toml` `[project].version` is the same string.
  3. `GET /api/health` reads `travel_planner.__version__`. The fallback in `app.py` is `0.1.3` when the attribute is missing.
  4. After this commit is on `main`, pushing tag `0.1.3` starts `.github/workflows/release.yml`. The publish script accepts the tag only when it matches both version strings.
- **Key components**:
  - `src/travel_planner/__init__.py` — runtime version
  - `src/travel_planner/app.py` — `api_health` `app_version`
  - `pyproject.toml` — package version
  - `tests/test_app.py` — asserts `app_version` is `0.1.3`
  - `scripts/publish_github_release.sh` — refuses a tag that differs from these strings
  - `.github/workflows/development.yml` and `.github/workflows/release.yml` — checks added since `0.1.2`
- **Data flow**: Health has no external call for `app_version`. It is the import-time string.
- **Dependencies**: GitHub repo `Koten-ai-org/demo_travel_sample`. Sibling `kotenai-zeus-client` `2.5.x` (CI pin `v2.5.6`).

## 3. Setup
- **Prerequisites**: A checkout that contains `__version__ = "0.1.3"`.
- **Environment variables**: None added for the version string.
- **Install / bootstrap steps**:
  1. `pip install -e ".[dev]"` from this repo, with `../zeus_client_python` present.
  2. `python -m travel_planner`
- **Configuration**: `config.json` `build_version` stays separate and was not bumped.
- **Verification**: `GET /api/health` returns `"app_version": "0.1.3"`. `RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3` prints a match.

## 4. How to Use
- **Primary workflow**:
  1. Open the app or call `GET /api/health`.
  2. Read `app_version`. It is `0.1.3` on this checkout.
- **Examples**:
  - `python -c "import travel_planner; print(travel_planner.__version__)"`
  - `RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3`
- **Edge cases**: A process started before the version commit keeps `0.1.2` until restart.
- **Limitations**: Tag `0.1.3` is not published by the version bump. `build_version` in `config.json` is unchanged.

## 5. Debugging & Known Issues
- **Common symptoms → causes → fixes**:
  | Symptom | Likely Cause | Fix |
  |---------|--------------|-----|
  | Health still says `0.1.2` | Process or image built before the bump | Restart from a tree that contains `__version__ = "0.1.3"` |
  | Release workflow rejects tag `0.1.3` | The tagged commit still has version `0.1.2` | Tag the commit that contains this bump |
- **Debug checklist**:
  - [ ] `travel_planner.__version__` is `0.1.3`
  - [ ] `pyproject.toml` `version` is `0.1.3`
- **Known issues**:
  - **Tag not cut** — GitHub release `0.1.3` does not exist until the tag is pushed from `main`
- **Logging & observability**: `/api/health` JSON. No new log line.

## 6. Related Artifacts
- **Files changed / owned by this feature**:
  - `pyproject.toml` — package version `0.1.3`
  - `src/travel_planner/__init__.py` — `__version__`
  - `src/travel_planner/app.py` — health fallback
  - `tests/test_app.py` — health assertion
- **Tickets**:
  - None
- **Commits**:
  - Version bump that sets `__version__` and `pyproject.toml` to `0.1.3` on `ci/playwright-workflows`
- **Pull requests** (if applicable):
  - [#13](https://github.com/Koten-ai-org/demo_travel_sample/pull/13) — Development and Release workflows (open)

## 7. Changelog
| Date | Author | Change |
|------|--------|--------|
| 2026-12-02 | agent | Initial guide for the 0.1.3 version bump |
