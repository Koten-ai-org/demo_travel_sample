# Guide: TravelPlan 0.1.2

**Date**: 2026-12-01
**Feature**: App version 0.1.2 and the GitHub release that records configurable reasoning effort
**Status**: Superseded by `.grok/guides/RELEASE_0_1_3.md`
**Related Plan**: `.grok/plans/BUMP_VERSION_0_1_2.md`

## 1. Overview
- **Purpose**: Identify this checkout as TravelPlan `0.1.2` and publish the changes since release `0.1.1`.
- **Scope**: Version strings, the `/api/health` app version, and the GitHub release notes. The product change in this release is reasoning-effort wiring from [pull request #11](https://github.com/Koten-ai-org/demo_travel_sample/pull/11) (ZD-36).
- **Entry points**:
  - `GET /api/health` field `app_version`
  - `travel_planner.__version__`
  - GitHub release `0.1.2`

## 2. Architecture & Flow
- **High-level flow**:
  1. `src/travel_planner/__init__.py` sets `__version__`.
  2. `pyproject.toml` `[project].version` is the same string for the package metadata.
  3. `GET /api/health` reads `travel_planner.__version__`. The fallback in `app.py` is `0.1.2` when the attribute is missing.
  4. The GitHub tag `0.1.2` points at the commit on `main` that contains those strings. The release body describes ZD-36.
- **Key components**:
  - `src/travel_planner/__init__.py` — runtime version
  - `src/travel_planner/app.py` — `api_health` `app_version`
  - `pyproject.toml` — package version
  - `src/travel_planner/runtime_factory.py` — copies `llm.reasoning_effort` when the file or `LLM_REASONING_EFFORT` sets it
  - `tests/test_app.py` — asserts `app_version` is `0.1.2`
  - `tests/test_runtime_factory.py` — file value, env override, and omitted effort
- **Data flow**: Health has no external call for `app_version`. It is the import-time string. Reasoning effort is a config string passed into `LlmProviderConfig`. When both the file and the env var are blank, the argument is omitted and the client default `low` stays.
- **Dependencies**: GitHub repo `Koten-ai-org/demo_travel_sample`. Sibling `kotenai-zeus-client` with `reasoning_effort` defaulting to `low`.

## 3. Setup
- **Prerequisites**: A checkout at tag `0.1.2` or later on `main`.
- **Environment variables**:
  - `LLM_REASONING_EFFORT` — optional. Overrides `llm.reasoning_effort`. Empty leaves the client default `low`.
- **Install / bootstrap steps**:
  1. `pip install -e ".[dev]"` from this repo, with `../zeus_client_python` present.
  2. `python -m travel_planner`
- **Configuration**: `config.json` does not set `llm.reasoning_effort`. `client_floor` stays `client-floor-6.1`. The sample model documented in the README is `grok-4.5-latest`.
- **Verification**: `GET /api/health` returns `"app_version": "0.1.2"`.

## 4. How to Use
- **Primary workflow**:
  1. Open the app or call `GET /api/health`.
  2. Read `app_version`. It is `0.1.2` on this release.
- **Examples**:
  - `python -c "import travel_planner; print(travel_planner.__version__)"`
  - `gh release view 0.1.2`
  - `LLM_REASONING_EFFORT=high python -m travel_planner`
- **Edge cases**: A process started before the version commit keeps the old string until restart. `gpt-5.5`, `gpt-5.6`, `gpt-6-sol`, and `gpt-6-luna` still send `reasoning_effort` `none` inside the Zeus client.
- **Limitations**: `build_version` in `config.json` is separate from `app_version` and was not bumped.

## 5. Debugging & Known Issues
- **Common symptoms → causes → fixes**:
  | Symptom | Likely Cause | Fix |
  |---------|--------------|-----|
  | Health still says `0.1.1` | Process or image built before the bump | Restart from a tree that contains `__version__ = "0.1.2"` |
  | Effort stays `low` | File and `LLM_REASONING_EFFORT` are both blank | Set `llm.reasoning_effort` or the env var |
- **Debug checklist**:
  - [ ] `travel_planner.__version__` is `0.1.2`
  - [ ] `gh release view 0.1.2` resolves
- **Known issues**:
  - None added in this release. The `LLM_MODEL` assertion that failed on `0.1.1` now expects `grok-4.5-latest`.
- **Logging & observability**: `/api/health` JSON. No new log line.

## 6. Related Artifacts
- **Files changed / owned by this feature**:
  - `pyproject.toml` — package version `0.1.2`
  - `src/travel_planner/__init__.py` — `__version__`
  - `src/travel_planner/app.py` — health fallback
  - `tests/test_app.py` — health assertion
  - `src/travel_planner/runtime_factory.py` — reasoning effort wiring from ZD-36 (already on `main` before the version commit)
- **Tickets**:
  - [ZD-36](https://kotenai.atlassian.net/browse/ZD-36) — wire reasoning effort
- **Commits**:
  - `1f63f69` — ZD-36 pass reasoning_effort only when the file or env sets it
  - `fea95a0` — ZD-36 document grok-4.5-latest as the sample model
  - `d02b9ab` — Merge pull request #11
  - `e080539` — Bump TravelPlan to 0.1.2
- **Pull requests**:
  - [#11](https://github.com/Koten-ai-org/demo_travel_sample/pull/11) — ZD-36 wire reasoning_effort from config and env

## 7. Changelog
| Date | Author | Change |
|------|--------|--------|
| 2026-12-01 | Grok | Initial guide for the 0.1.2 version bump (`e080539`) and release |
| 2026-12-02 | agent | Marked superseded by `.grok/guides/RELEASE_0_1_3.md` |
