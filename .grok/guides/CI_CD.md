# Guide: Development and release workflows

**Date**: 2026-12-01
**Feature**: Development checks pull requests and `main`. Release checks a version tag, then publishes the GitHub release.
**Status**: Active
**Related Plan**: `.grok/plans/CI_CD.md`

## 1. Overview
- **Purpose**: Run the unit suite, the Playwright search-page smoke, and a Docker image build on every pull request and on `main`. On a version tag, run those same checks, name the image `travel-planner:<tag>`, and publish the GitHub release.
- **Scope**: Included: `.github/workflows/development.yml`, `.github/workflows/release.yml`, `.github/workflows/check.yml`, `scripts/publish_github_release.sh`, and `tests/e2e`. Excluded: registry push, deploy, live Zeus, and live LLM calls.
- **Entry points**: Workflow `Development` on `pull_request` and on `push` to `main`. Workflow `Release` on tags that match `0.1.2` (`[0-9]+.[0-9]+.[0-9]+`). The step-by-step description is [docs/WORKFLOWS.md](../../docs/WORKFLOWS.md). Local equivalents are in section 4.

## 2. Architecture & Flow
- **High-level flow**:
  1. `Development` calls `check.yml` with image tag `travel-planner:ci`.
  2. `Release` calls `check.yml` with image tag `travel-planner:<tag>`, then `scripts/publish_github_release.sh`.
  3. Each check job checks out this repo at `demo_travel_sample/`, then [`.github/actions/setup-workspace`](../../.github/actions/setup-workspace/action.yml) checks out `Koten-ai-org/zeus_client_python` at `zeus_client_ref` (`v2.5.6`). Unit tests and the Playwright smoke also select Python 3.12. The image job sets `setup_python` to false so the pip cache post-step does not run.
  4. `unit` installs `.[dev]` and runs `pytest -q`. Default `addopts` ignores `tests/e2e`.
  5. `playwright` installs `pytest-playwright` and Chromium, then runs `tests/e2e`. The fixture starts `python -m travel_planner` with `ZEUS_URL` on a closed local port. Tests stub CDN hosts and mock `POST /api/search`.
  6. `image` builds from the parent of those two checkouts and applies the caller's image tag. The tag stays on the runner.
  7. On a tag, publish runs only after all three checks pass. The tag must equal `pyproject.toml` `version` and `travel_planner.__version__`. If the GitHub release already exists, the script leaves its notes alone. Otherwise it creates the release.
- **Key components**:
  - `.github/workflows/development.yml` — pull requests and `main`
  - `.github/workflows/release.yml` — version tags, then the GitHub release
  - `.github/workflows/check.yml` — unit tests, Playwright smoke, image build
  - `.github/actions/setup-workspace/action.yml` — client checkout and Python 3.12
  - `scripts/publish_github_release.sh` — version match and `gh release create`
  - `tests/e2e/conftest.py` — session server and CDN stubs
  - `tests/e2e/test_search_page.py` — page shell, empty submit, mocked summary, debug query
  - `pyproject.toml` — `e2e` marker and default `--ignore=tests/e2e`
  - `Dockerfile` — image the `image` job builds; context is the parent directory
  - `docs/WORKFLOWS.md` — how Development, Release, the shared checks, and the publish script run
  - `README.md` — short CI section that links to that doc
- **Data flow**: The setup action's `zeus_client_ref` input selects the client tag. The smoke server reads `config.json` and overrides Zeus with a closed port. Search tests fulfill `/api/search` in the browser and never call `run_search`.
- **Dependencies**: GitHub-hosted `ubuntu-latest`, public repo `Koten-ai-org/zeus_client_python` tag `v2.5.6`, Python 3.12, Docker on the runner, `pytest-playwright` and Chromium (browser job only). `Release` uses the built-in `GITHUB_TOKEN` to create the release. No repository secrets.

## 3. Setup
- **Prerequisites**: Python 3.12, sibling checkout of `zeus_client_python` at `../zeus_client_python` for local installs, Docker if you want the image job. Chromium only for the browser smoke.
- **Environment variables**:
  - `zeus_client_ref` — input on `.github/actions/setup-workspace/action.yml`, client git tag. Default `v2.5.6`.
  - `ZEUS_URL` — the smoke fixture sets a closed local port so catalog sync on startup cannot reach a real engine.
  - `HOST` / `PORT` — the fixture binds `127.0.0.1` on a free port.
- **Install / bootstrap steps**:
  1. Place `zeus_client_python` next to this repo (the `file:../zeus_client_python` pin).
  2. `pip install -e ".[dev]"`
  3. For the browser job only: `pip install pytest-playwright && python -m playwright install --with-deps chromium`
- **Configuration**: `pyproject.toml` `addopts` is `-ra --ignore=tests/e2e`. `pytest tests/e2e` still collects that directory.
- **Verification**: `pytest -q` passes without a browser. The browser command in section 4 passes after Chromium is installed. `RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3` prints a version match. On GitHub, `Development` is green on a pull request. `Release` is green on a new version tag.

## 4. How to Use
- **Primary workflow**:
  1. Open a pull request, or push to `main`. Workflow `Development` runs unit tests, the Playwright smoke, and the image build. The image tag is `travel-planner:ci`.
  2. Bump `pyproject.toml` `version` and `travel_planner.__version__` to the same value, for example `0.1.3`, and merge that commit to `main`.
  3. Tag that commit and push the tag. Workflow `Release` runs the same three checks. The image tag is `travel-planner:0.1.3`. When they pass, the workflow creates the GitHub release if that tag has no release yet.
- **Examples**:
  ```bash
  # Unit tests (default; e2e excluded)
  pytest -q

  # Same browser smoke as CI
  pip install pytest-playwright
  python -m playwright install --with-deps chromium
  pytest tests/e2e -q

  # Image name used on pull requests and on main
  docker build -f demo_travel_sample/Dockerfile -t travel-planner:ci .

  # Image name used when Release runs on tag 0.1.3
  docker build -f demo_travel_sample/Dockerfile -t travel-planner:0.1.3 .

  # Confirm the working tree version matches a tag. Does not call GitHub.
  RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3

  # Push a release tag once main is green and the version strings match
  git tag 0.1.3
  git push origin 0.1.3
  ```
- **Edge cases**:
  - Empty search click does not call `/api/search` (`app.js` returns before `fetch`).
  - `/?debug=true` makes the page post to `/api/search?debug=true`. The smoke checks that URL and does not enable Zeus rewind on a live engine.
  - Startup still runs catalog sync. The closed `ZEUS_URL` makes that sync fail soft, then the server listens.
- **Limitations**:
  - The image is not pushed and nothing is deployed. A tag run leaves `travel-planner:<tag>` on the runner.
  - Tags outside `0.1.2` shape (a leading `v`, or a pre-release suffix) do not start `Release`.
  - A tag whose number differs from `pyproject.toml` or `travel_planner.__version__` fails before `gh release create`.
  - If a GitHub release for that tag already exists, `Release` leaves the existing notes in place.
  - The smoke does not render Tailwind or DaisyUI (those CDNs are stubbed) and does not open the trace widget.
  - A real destination search needs Zeus and `LLM_API_KEY`, which this workflow does not provide.
  - `zeus_client_ref` is a fixed tag. A newer 2.5.x client is invisible until the setup action default changes.

## 5. Debugging & Known Issues
- **Common symptoms → causes → fixes**:
  | Symptom | Likely Cause | Fix |
  |---------|--------------|-----|
  | `unit` or `playwright` cannot install the client | `zeus_client_ref` is missing, or the client repo is no longer public | Point the setup action input at a public 2.5.x tag |
  | Browser smoke times out on `/api/health` | `travel_planner` crashed during startup, or catalog sync hung | Read the fixture error (it includes the process log). Confirm the fixture sets `ZEUS_URL` to a closed port |
  | `pytest` suddenly launches a browser | Command cleared `--ignore=tests/e2e` while `pytest-playwright` is installed | Use `pytest -q` for unit tests |
  | Docker build cannot copy `zeus_client_python` | Build context is the app directory | Run the build from the parent of `demo_travel_sample` and `zeus_client_python` |
  | `Release` fails the version check | Tag name and package version differ | Bump `pyproject.toml` and `travel_planner.__version__` to the tag, then tag that commit |
- **Debug checklist**:
  - [ ] `zeus_client_ref` in `.github/actions/setup-workspace/action.yml` is a 2.5.x tag
  - [ ] Local sibling path is `../zeus_client_python`
  - [ ] `pytest tests/e2e -q` after `python -m playwright install --with-deps chromium`
- **Known issues**:
  - **No registry push** — `Development` tags `travel-planner:ci` on the runner. `Release` tags `travel-planner:<tag>` on the runner. The GitHub release records that name and does not upload the image.
  - **CDN look is untested** — stylesheets and the trace script are stubbed
- **Logging & observability**: GitHub Actions logs for each job. The smoke fixture includes the TravelPlan process log in the assertion error when the server does not become ready.

## 6. Related Artifacts
- **Files changed / owned by this feature**:
  - `.github/workflows/development.yml` — pull requests and `main`
  - `.github/workflows/release.yml` — version tags and the publish job
  - `.github/workflows/check.yml` — shared unit, Playwright, and image jobs
  - `.github/actions/setup-workspace/action.yml` — client checkout and Python 3.12
  - `scripts/publish_github_release.sh` — version gate and GitHub release creation
  - `tests/e2e/conftest.py` — server fixture and CDN stubs
  - `tests/e2e/test_search_page.py` — Playwright smoke
  - `pyproject.toml` — `e2e` marker and `--ignore=tests/e2e`
  - `docs/WORKFLOWS.md` — workflow walkthrough
  - `README.md` — link under Development → CI
- **Tickets**:
  - None
- **Commits**:
  - Working tree only — not committed yet
- **Pull requests** (if applicable):
  - None

## 7. Changelog
| Date | Author | Change |
|------|--------|--------|
| 2026-12-01 | agent | Draft CI: unit tests, Playwright smoke, Docker build with no push |
| 2026-12-01 | agent | Version tags re-run CI and name the image `travel-planner:<tag>` |
| 2026-12-01 | agent | Split Development and Release. Release publishes the GitHub release after the checks pass |
| 2026-12-01 | agent | Added `docs/WORKFLOWS.md` and a README link that explain how the two workflows run |
| 2026-12-01 | agent | Shared client checkout and Python setup. Playwright job runs `pytest tests/e2e -q` |
| 2026-12-02 | agent | Image job skips Python setup so an empty pip cache does not fail the check |
