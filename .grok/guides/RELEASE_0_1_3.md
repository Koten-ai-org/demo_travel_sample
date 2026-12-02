# Guide: TravelPlan 0.1.3

**Date**: 2026-12-02
**Feature**: App version 0.1.3, published by the Release workflow
**Status**: Active
**Related Plan**: `.grok/plans/BUMP_VERSION_0_1_3.md`

## 1. Overview
- **Purpose**: Identify this checkout as TravelPlan `0.1.3` and publish that tag.
- **Scope**: Version strings, `/api/health` `app_version`, and GitHub release `0.1.3`. The changes since `0.1.2` are the Development and Release workflows from [pull request #13](https://github.com/Koten-ai-org/demo_travel_sample/pull/13) and the README Release badge.
- **Entry points**:
  - `GET /api/health` field `app_version`
  - `travel_planner.__version__`
  - GitHub release `0.1.3`
  - Tag push matching `0.1.3`, which starts `.github/workflows/release.yml`

## 2. Architecture & Flow
- **High-level flow**:
  1. `src/travel_planner/__init__.py` sets `__version__` to `0.1.3`.
  2. `pyproject.toml` `[project].version` is the same string.
  3. `GET /api/health` reads `travel_planner.__version__`. The fallback in `app.py` is `0.1.3` when the attribute is missing.
  4. Tag `0.1.3` points at the `main` commit that contains those strings. The Release workflow runs unit tests, the Playwright smoke, and the image build `travel-planner:0.1.3`, then `scripts/publish_github_release.sh` creates the GitHub release.
- **Key components**:
  - `src/travel_planner/__init__.py` — runtime version
  - `src/travel_planner/app.py` — `api_health` `app_version`
  - `pyproject.toml` — package version
  - `tests/test_app.py` — asserts `app_version` is `0.1.3`
  - `.github/workflows/release.yml` — tag trigger and publish job
  - `scripts/publish_github_release.sh` — refuses a tag that differs from the version strings
  - `README.md` — Release workflow badge
- **Data flow**: Health has no external call for `app_version`. It is the import-time string. The publish script reads the same strings and the commits since tag `0.1.2`.
- **Dependencies**: GitHub repo `Koten-ai-org/demo_travel_sample`. Sibling `kotenai-zeus-client` `2.5.x` (CI pin `v2.5.6`).

## 3. Setup
- **Prerequisites**: A checkout at tag `0.1.3` or later on `main`.
- **Environment variables**: None added for the version string.
- **Install / bootstrap steps**:
  1. `pip install -e ".[dev]"` from this repo, with `../zeus_client_python` present.
  2. `python -m travel_planner`
- **Configuration**: `config.json` `build_version` stays separate and was not bumped.
- **Verification**: `GET /api/health` returns `"app_version": "0.1.3"`. `gh release view 0.1.3` shows the release created by the workflow.

## 4. How to Use
- **Primary workflow**:
  1. Open the app or call `GET /api/health`.
  2. Read `app_version`. It is `0.1.3` on this checkout.
  3. Open the GitHub release `0.1.3` for the notes generated from commits since `0.1.2`.
- **Examples**:
  - `python -c "import travel_planner; print(travel_planner.__version__)"`
  - `RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3`
- **Edge cases**: A process started before this bump keeps `0.1.2` until restart.
- **Limitations**: `build_version` in `config.json` is unchanged. The image `travel-planner:0.1.3` is built on the runner and is not pushed to a registry.

## 5. Debugging & Known Issues
- **Common symptoms → causes → fixes**:
  | Symptom | Likely Cause | Fix |
  |---------|--------------|-----|
  | Health still says `0.1.2` | Process or image built before the bump | Restart from tag `0.1.3` |
  | Release workflow rejects the tag | The tagged commit is not version `0.1.3` | Tag the bump commit |
  | Release exists but the notes look thin | The workflow generated notes from commit subjects | Edit the GitHub release if a longer body is needed. A second run leaves existing notes in place |
- **Debug checklist**:
  - [ ] `travel_planner.__version__` is `0.1.3`
  - [ ] `pyproject.toml` `version` is `0.1.3`
  - [ ] `gh release view 0.1.3`
- **Known issues**:
  - **No registry push** — the image tag exists only on the Actions runner
- **Logging & observability**: `/api/health` JSON. Release workflow logs are on the tag run.

## 6. Related Artifacts
- **Files changed / owned by this feature**:
  - `pyproject.toml` — package version `0.1.3`
  - `src/travel_planner/__init__.py` — `__version__`
  - `src/travel_planner/app.py` — health fallback
  - `tests/test_app.py` — health assertion
- **Tickets**:
  - None
- **Commits**:
  - `4b7c3c5` — Merge pull request #13 (Development and Release workflows)
  - `902bba9` — README Release badge
- **Pull requests** (if applicable):
  - [#13](https://github.com/Koten-ai-org/demo_travel_sample/pull/13) — Development and Release workflows

## 7. Changelog
| Date | Author | Change |
|------|--------|--------|
| 2026-12-02 | agent | Initial guide for the 0.1.3 version bump and tag publish |
