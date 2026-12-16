# Development and release workflows

TravelPlan uses two GitHub Actions workflows. **Development** checks pull requests and `main`. **Release** checks a version tag, then publishes the GitHub release. Both call the same three jobs in [`.github/workflows/check.yml`](../.github/workflows/check.yml).

The Docker image is built on the runner and is not pushed to a registry. The Playwright smoke does not call Zeus or an LLM.

```mermaid
flowchart TD
  subgraph development [Development]
    pr[Pull request or push to main] --> dcheck["Unit tests, Playwright, image travel-planner:ci"]
  end
  subgraph release [Release]
    tag[Push tag 0.1.2] --> rcheck["Same three checks, image travel-planner:tag"]
    rcheck --> publish[Publish GitHub release]
  end
```

## Development

File: [`.github/workflows/development.yml`](../.github/workflows/development.yml).

| | |
|--|--|
| Starts when | A pull request is opened or updated, or a commit is pushed to `main` |
| Calls | `check.yml` with `image_tag: travel-planner:ci` |
| Token | `contents: read` |
| Concurrency | One run per ref. A newer push to that ref cancels the run still in progress |

A tag push does not start Development. Tag pushes start Release.

## Release

File: [`.github/workflows/release.yml`](../.github/workflows/release.yml).

| | |
|--|--|
| Starts when | A tag matching `0.1.2` is pushed. The filter is `[0-9]+.[0-9]+.[0-9]+` |
| Calls | `check.yml` with `image_tag: travel-planner:<tag>` |
| Then | Job `publish` runs `scripts/publish_github_release.sh` |
| Token | `contents: write`, so `gh release create` can open the release. The shared check workflow still uses `contents: read` |
| Concurrency | One run per tag. A second run for that tag cancels the first |

These tags do not start the workflow:

- `v0.1.2` (leading `v`)
- `0.1.2-rc1` (suffix)
- `0.1` (too few numbers)

The tag must point at a commit that already contains `release.yml` and `check.yml`.

### Order of a release

1. Set `pyproject.toml` `[project].version` and `travel_planner.__version__` in `src/travel_planner/__init__.py` to the same number, for example `0.1.3`.
2. Merge that commit to `main` and wait until Development is green.
3. Tag that commit and push the tag:

```bash
git tag 0.1.3
git push origin 0.1.3
```

4. Release starts. `check / Unit tests`, `check / Playwright smoke`, and `check / Docker image` run in parallel. The image name on that runner is `travel-planner:0.1.3`.
5. `publish` starts only after all three succeed. It checks out the tag with full history (`fetch-depth: 0`) and runs:

```bash
bash scripts/publish_github_release.sh "$GITHUB_REF_NAME"
```

`GITHUB_TOKEN` is the token Actions provides. There is no repository secret.

### What the publish script does

[`scripts/publish_github_release.sh`](../scripts/publish_github_release.sh) reads the tag from its first argument.

1. It loads `pyproject.toml` with `tomllib` and reads `__version__` from `src/travel_planner/__init__.py`. Both strings must equal the tag. A mismatch exits before any GitHub write.
2. `RELEASE_CHECK_ONLY=1` stops after that comparison. Use it locally. It does not call `gh`.
3. `gh release view <tag>` runs. When the release already exists, the script exits 0 and leaves the notes alone. That keeps a hand-written release such as `0.1.2`.
4. Otherwise it finds the previous tag with `git describe --tags --abbrev=0 HEAD^`. The notes list commit subjects from that tag to `HEAD`. With no earlier tag, the notes list the latest 20 subjects.
5. `gh release create` uses the tag as the title. The body says the three checks passed and records the image name `travel-planner:<tag>`.

The image file is not uploaded. The runner deletes it when the job ends.

Check a version match without publishing:

```bash
RELEASE_CHECK_ONLY=1 bash scripts/publish_github_release.sh 0.1.3
```

On this tree that prints a match for `0.1.3`. A different number exits 1.

## Shared checks

File: [`.github/workflows/check.yml`](../.github/workflows/check.yml). It runs only when Development or Release calls it (`workflow_call`). It does not start on its own.

Each job checks out this repo at `demo_travel_sample/`, then runs [`.github/actions/setup-workspace`](../.github/actions/setup-workspace/action.yml). That action checks out the client. Unit tests and the Playwright smoke also select Python 3.12. The image job sets `setup_python` to false: it never runs pip, and a pip cache with no install fails the job after the image is built. The workspace looks like this:

```text
$GITHUB_WORKSPACE/
├── demo_travel_sample/     # this repo
└── zeus_client_python/     # Koten-ai-org/zeus_client_python @ the action input zeus_client_ref
```

`pyproject.toml` depends on `kotenai-zeus-client @ file:../zeus_client_python`. From `demo_travel_sample/`, that path is the sibling checkout. The action's `zeus_client_ref` input defaults to `v2.5.6`. The app accepts any `2.5.x` client. Bump that default when this sample moves off `v2.5.6`.

Python is 3.12 for the test jobs, the same major as `Dockerfile`. The image job checks out the client and does not set up Python.

### Unit tests

Installs `pip install -e ".[dev]"` and runs `pytest -q`.

`pyproject.toml` sets `addopts = "-ra --ignore=tests/e2e"`, so this job does not collect the browser tests and does not install Chromium. Timeout is 15 minutes.

### Playwright smoke

Installs the app, then `pytest-playwright`, then Chromium:

```bash
python -m playwright install --with-deps chromium
pytest tests/e2e -q
```

Passing `tests/e2e` collects that directory even though a plain `pytest` ignores it. Timeout is 20 minutes.

`tests/e2e/conftest.py` starts `python -m travel_planner` on `127.0.0.1` and a free port. It sets `ZEUS_URL` to another free port where nothing is listening. Startup still runs catalog sync because `config.json` has `chat_requests_sync.on_startup` true. That sync fails immediately on the closed port, the server logs the failure, and then it listens. The fixture waits until `GET /api/health` returns 200, up to 45 seconds. The process log is included in the error when the server does not become ready.

The page loads Tailwind, DaisyUI, jsnview, and the trace widget from CDNs. The smoke stubs those hosts with an empty 200 response so a CDN outage does not fail the job. The stub also adds the Tailwind rule `.hidden { display: none }`, because the history menu and the toast use that class. The trace panel is not what this job checks.

`tests/e2e/` drives Chromium. Search replies and place lookups are fulfilled in the browser, so the job needs no `LLM_API_KEY` and no Zeus engine. `conftest.py` answers `POST /api/place` with a small place document. A test that needs a miss registers its own `**/api/place` route afterwards. Leaflet is not loaded, so the map check expects the "Map did not load" note.

| File | What it checks |
|------|----------------|
| `test_search_page.py` | Offline Zeus, an empty submit, a mocked answer in `.turn-assist`, and `/?debug=true` posting `?debug=true` |
| `test_homepage.py` | Dummy-data note, Paris / London / LA / flights-to-Paris examples, the GitHub badge, the BSD-3-Clause link, hint order, and a 390px window |
| `test_chat.py` | The chat search body, Shift+Enter, a failed search that stays home, next-step follow-ups, saved history, the title / History / + bar, new chat, and the logo returning home |
| `test_places.py` | Hotel and Landmark tiles in one column, the lightbox, Ask about this, Escape, a place that does not open, and the map note |
| `test_share.py` | The share tooltip, each popup URL, and copy |

### Docker image

The build context is the workspace root, because the Dockerfile copies `demo_travel_sample/` and `zeus_client_python/`:

```bash
docker build -f demo_travel_sample/Dockerfile -t "$IMAGE_TAG" .
```

`IMAGE_TAG` must be `travel-planner:ci` or `travel-planner:` plus three numeric parts (`0.1.2`). Any other value fails the job before `docker build`. Timeout is 20 minutes.

Same build from a laptop, with both repos side by side and the shell in their parent directory:

```bash
docker build -f demo_travel_sample/Dockerfile -t travel-planner:ci .
```

## Run the same checks locally

Unit tests, from this repo, with `../zeus_client_python` present:

```bash
pip install -e ".[dev]"
pytest -q
```

Browser smoke:

```bash
pip install pytest-playwright
python -m playwright install --with-deps chromium
pytest tests/e2e -q
```

`pytest` with no path keeps ignoring `tests/e2e`.

## When a job fails

| What you see | What it means |
|--------------|----------------|
| Install of `kotenai-zeus-client` fails | `zeus_client_ref` on the setup action is not a public tag, or the sibling path is missing locally |
| Playwright times out on `/api/health` | The app process exited or catalog sync hung. The assertion prints the process log |
| Image build cannot copy `zeus_client_python` | The Docker context was this repo instead of the parent of both checkouts |
| Release fails before creating a release | The tag string is not the `pyproject.toml` version, or not `__version__` |
| Release is green and the GitHub release text did not change | A release for that tag already existed |

Actions logs are the job log for that run. The smoke does not write a log file in the repo.
