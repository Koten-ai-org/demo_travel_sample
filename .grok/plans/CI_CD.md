# Plan: Draft CI with Playwright smoke

**Date**: 2026-12-01
**Task**: Add a draft GitHub Actions pipeline that runs unit tests, a Playwright page smoke, and a Docker image build.  
**Priority**: Medium  
**Estimated Effort**: 2 steps

## 1. Context & Requirements
- **Goal**: `Development` on pull requests and `main`, and `Release` on version tags (`0.1.2`). Both fail when unit tests, the browser smoke, or the image build fail. The smoke covers the search page without a Zeus Engine or an LLM key. Development tags `travel-planner:ci`. Release tags `travel-planner:<tag>` and creates the GitHub release when the tag matches the package version and no release exists yet. The image is not pushed.
- **Constraints**: Python 3.12 (same as `Dockerfile`). `kotenai-zeus-client` is `file:../zeus_client_python` and must be checked out beside the app. Public tag `v2.5.6` matches the 2.5.x boot gate. Playwright runs only in the browser job. Default `pytest` ignores `tests/e2e`.
- **Assumptions**: `Koten-ai-org/zeus_client_python` stays public at tag `v2.5.6`. GitHub-hosted `ubuntu-latest` can install Chromium and build the image. No deploy target or container registry is in scope.
- **Out of Scope**: Registry push, live Zeus, live LLM search, a matrix of Python versions, caching Playwright browsers.

## 2. Analysis & Research
- Key files explored: `pyproject.toml`, `Dockerfile`, `docker-compose.yml`, `src/travel_planner/app.py`, `src/travel_planner/async_runner.py`, `src/travel_planner/runtime_factory.py`, `src/travel_planner/static/app.js`, `src/travel_planner/templates/index.html`, `tests/conftest.py`, `tests/test_app.py`, `config.json`
- Potential risks/edge cases:
  - Startup calls `rt.catalog.sync()` because `chat_requests_sync.on_startup` is true → the smoke sets `ZEUS_URL` to a closed local port so that sync fails fast and does not hit a real engine
  - CDN scripts (Tailwind, DaisyUI, jsview, trace widget) can fail the page load → the smoke stubs those hosts
  - `pip install -e ".[dev]"` resolves `../zeus_client_python` → both checkouts live under `GITHUB_WORKSPACE` as siblings
  - Default `pytest` would start a browser once `pytest-playwright` is installed → `addopts` ignores `tests/e2e` unless the browser job clears `addopts`
- Alternatives considered: A Node Playwright project was skipped so the smoke stays next to pytest. Putting Playwright in the default dev extra was skipped so a normal unit run does not download browsers. A live-search job was skipped because runners cannot reach a laptop Zeus and the workflow would need `LLM_API_KEY`.

## 3. Step-by-Step Implementation Plan
1. **Add the workflow and the smoke tests**  
   - Files to change: `.github/workflows/ci.yml`, `tests/e2e/conftest.py`, `tests/e2e/test_search_page.py`, `pyproject.toml`
   - Changes: Three jobs (`unit`, `playwright`, `image`). Four browser tests: page shell with Zeus offline, empty submit, mocked summary, `?debug=true` posts to `/api/search?debug=true`. Marker `e2e`. Default pytest ignores `tests/e2e`.
   - Commands to run: `pytest -q` and `pytest -o addopts='-ra' tests/e2e -m e2e -q` after `python -m playwright install --with-deps chromium`
   - Tests needed: the new `tests/e2e` module; existing unit tests stay selected by default

2. **Document the draft**  
   - Files to change: `.grok/guides/CI_CD.md`
   - Changes: How to run the same jobs locally, what the workflow refuses to do, and how to bump `ZEUS_CLIENT_REF`
   - Commands to run: none
   - Tests needed: none

3. **Run the same jobs on a version tag**  
   - Files to change: `.github/workflows/ci.yml`, `.grok/guides/CI_CD.md`
   - Changes: `push.tags` filter `[0-9]+.[0-9]+.[0-9]+`. The image job uses `travel-planner:${GITHUB_REF_NAME}` when `GITHUB_REF_TYPE` is `tag`, and `travel-planner:ci` otherwise.
   - Commands to run: shell check of the tag branch with `GITHUB_REF_TYPE` set to `tag` and `branch`
   - Tests needed: none (image name only; pytest suite unchanged)

4. **Split development and release**  
   - Files to change: `.github/workflows/development.yml`, `.github/workflows/release.yml`, `.github/workflows/check.yml`, `scripts/publish_github_release.sh`, delete `.github/workflows/ci.yml`, `.grok/guides/CI_CD.md`
   - Changes: `Development` calls `check.yml` with `travel-planner:ci`. `Release` calls it with `travel-planner:<tag>`, then `publish_github_release.sh`. The script requires the tag to match `pyproject.toml` and `__version__`. An existing GitHub release is left unchanged.
   - Commands to run: `RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.2` and the same command with `9.9.9` (must exit 1)
   - Tests needed: version gate only

5. **Document how the workflows run**  
   - Files to change: `docs/WORKFLOWS.md`, `README.md`, `.grok/guides/CI_CD.md`
   - Changes: A walkthrough of Development, Release, the shared check jobs, the Playwright server, and `publish_github_release.sh`. README links to it from the Development section.
   - Commands to run: none
   - Tests needed: none

## 4. Verification & Rollback
- **Tests**: Local `pytest -q` still runs the unit suite only. Browser job is run locally when Chromium is installed.
- **Review Checklist**:
  - [ ] Code style/linting passes
  - [ ] No breaking changes
  - [ ] Feature guide created or updated in `.grok/guides/CI_CD.md`
- **Rollback Plan**: Delete `.github/workflows/development.yml`, `.github/workflows/release.yml`, `.github/workflows/check.yml`, `scripts/publish_github_release.sh`, and `tests/e2e/`. Restore `pyproject.toml` `addopts` and `markers`.

## 5. Open Questions / Decisions Needed
- Where should a later deploy push the image, if anywhere?
- Should `ZEUS_CLIENT_REF` track `v2.5.6` or move to a floating `v2.5` branch?

---
