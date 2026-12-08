# Guide: Travel Planner App

**Date**: 2026-07-01
**Feature**: Flask + DaisyUI travel search powered by Zeus Engine and LLM agent loop
**Status**: Active
**Related Plan**: `.grok/plans/ACCEPT_ZEUS_CLIENT_2_5_4.md` (client 2.5.4); `.grok/plans/COMBINE_LOADER_AND_STOP.md`; `.grok/plans/SEND_BUTTON_AS_CANCEL.md` (in-flight cancel); `.grok/plans/SHRINK_SEARCH_BOX.md`; `.grok/plans/WIDEN_SEARCH_BOX.md`; `.grok/plans/MULTI_LINE_SEARCH_BOX.md` (composer UI); `.grok/plans/FIX_ZEUS_CLIENT_2_4_GAPS.md` (client 2.4.0); historical `.grok/plans/IMPLEMENT_ZEUS_CLIENT_PYTHON_V2_3_0.md`; original app plan `.grok/plans/TRAVEL_PLANNER_APP.md`

## 1. Overview

- **Purpose**: Let users describe travel preferences in natural language and receive destination recommendations from Zeus `travel-sample` data, with a floating Zeus trace debug panel.
- **Scope**: Homepage search, the big chat (thread, history, new chat), place tiles and map, `/api/search`, `/api/place`, and the trace panel. No settings wizard.
- **Entry points**: `GET /`, `POST /api/search`, `POST /api/place`, `GET /api/tool-order`, `GET /api/health`, `GET /api/zeus/health`

## 2. Architecture & Flow

- **High-level flow**:
  1. User submits preferences via the multi-line DaisyUI search box (`#searchInput` textarea; Enter submits, Shift+Enter newline). The hint under the box shows the installed `kotenai-zeus-client` version (`v2.5.4`). While `/api/search` is in flight, `#search-btn` keeps the same circular control but shows a spinning loader ring around a stop square; clicking it aborts the browser fetch (`AbortController`) and restores the send control. Cancelling does not stop the Zeus turn on the server.
  2. Flask calls `search.run_search()` → `ZeusRuntime.agent.run_turn()` (`config.json` `default_mode`, often `analytics`). If the model dumps a fenced `<pipeline>` instead of a tool call, the sibling client recovers it as a Zeus `pipeline` hop (see `.grok/guides/PIPELINE_XML_AS_ANSWER.md`).
  3. LLM invokes Zeus V2 verbs (`search`, `find`, `project`, etc.).
  4. `turn_mapper` + `results_parser` extract destination rows from `trace.hops` / `tool_calls`.
  5. When tool rows are empty, `answer_parser` parses markdown `answer` into `structured_answer` JSON and flat `results` cards.
  6. Frontend renders cards + appends trace card to floating debug panel.

- **Key components**:
  - `src/travel_planner/app.py` — Flask application factory and routes
  - `src/travel_planner/search.py` — Domain `run_turn` wrapper
  - `src/travel_planner/runtime_factory.py` — Nested config → `ZeusRuntime`
  - `src/travel_planner/turn_mapper.py` — `TurnResult` → `/api/search` JSON
  - `src/travel_planner/results_parser.py` — Destination card extraction from Zeus trace
  - `src/travel_planner/answer_parser.py` — Markdown answer → JSON fallback (see `.grok/guides/MARKDOWN_ANSWER_PARSER.md`)
  - `src/travel_planner/async_runner.py` — Background loop + process-scoped runtime
  - `src/travel_planner/chat_store.py` — Multi-turn chat JSONL persistence
  - `src/travel_planner/tool_order.py` — `/api/tool-order` for trace chart
  - `src/travel_planner/zeus_config.py` — Path env before runtime bind
  - `src/travel_planner/static/` — CSS, JS; tracer is CDN `latest` (see `.grok/guides/CDN_TRACE_WIDGET.md`)
  - `data/chat_requests/` — `travel_booking` catalog snapshot
  - `kotenai-zeus-client` — ZeusRuntime pip package (see `.grok/guides/ZEUS_CLIENT_V2_BFF.md`)

- **Dependencies**: `kotenai-zeus-client` **2.5.4** (sibling `../zeus_client_python`; boot gate 2.5.x), Zeus server, `LLM_API_KEY` in `.env` (not in `config.json`). See `.env.example`.

## 3. Setup

- **Prerequisites**: Docker (recommended) or Python 3.12+, running Zeus with `travel-sample` / `_default` / `_default`, `LLM_API_KEY` in `.env`

- **Environment variables** (copy `.env.example`; Compose `ZEUS_URL` wins over the file):
  - `ZEUS_URL` — Zeus public API (`http://localhost:8080` in `.env.example`; Compose uses `http://host.docker.internal:8080`)
  - `ZEUS_BUCKET` — `travel-sample`
  - `ZEUS_SCOPE` — `_default`
  - `ZEUS_COLLECTION` — `_default`
  - `ZEUS_MODE` — `analytics` (overrides `settings.mode` when set)
  - `ZEUS_AUTH_MODE` — `basic`
  - `ZEUS_USERNAME` — `demo_1` (overrides the active `scope_credentials` username when set)
  - `ZEUS_PASSWORD` — basic-auth password (empty in `.env.example`; set in `.env` only)
  - `LLM_API_KEY` — required LLM key (empty in `.env.example`; never write it into `config.json`)
  - `LLM_BASE_URL` — `https://api.x.ai/v1`
  - `LLM_MODEL` — `grok-4-1-fast-non-reasoning`
  - `HOST` — listen host for `python -m travel_planner` (`0.0.0.0`)
  - `PORT` — Flask port (default `5000`; Compose publishes host `5050`)
  - `ZEUS_CLIENT_CONFIG_DIR` — Directory for `config.json` (default: project root)
  - `ZEUS_CHAT_REQUESTS_DIR` — Local catalog dir (default: `data/chat_requests`)
  - `CHAT_LOG_PATH` — Chat persistence file (default `/app/data/chats.jsonl`)

- **Install / bootstrap**:
  1. `cp .env.example .env`, then set `LLM_API_KEY` and `ZEUS_PASSWORD`. Leave `config.json` `api_key_env` as the name `LLM_API_KEY`.
  2. `docker compose up --build` (bind-mounts `./.env:/app/.env:ro`; does not mount `config.json`)
  3. Open http://localhost:5050 (container port 5000)

- **Local dev (no Docker)**:
  ```powershell
  cd demo_travel_sample
  cp .env.example .env
  # set LLM_API_KEY and ZEUS_PASSWORD
  pip install -e .
  python -m travel_planner
  ```

## 4. How to Use

- **Primary workflow**:
  1. Type travel preferences in the multi-line search box (e.g. "warm beaches in Europe under $2000"). The empty box shows “4 days in Paris, mid-range hotels in London”, “Plan me a 3 day trip to LA”, and “What flights are there to Paris?”. Shift+Enter adds a new line; Enter or the search button submits. A search moves that same box into the big chat.
  2. While the search runs, the same circular button turns red (`btn-error`) and shows a spinning ring around a stop square (`aria-label="Cancel search"`). Click it to abort the in-flight request; the composer unlocks and no error toast is shown.
  3. View destination cards and AI summary.
  4. Open `/?debug=true` and use the lightning toggle (bottom-left) for the **zeus_client_chat_trace** inspector (CDN `latest`). The UI forwards that flag as `POST /api/search?debug=true`, which sets `rt.agent.run_turn(rewind=True)` so Zeus persists a verbose tape for Hub Rewind (see `.grok/guides/DEBUG_QUERY_REWIND.md`).

- **Edge cases**:
  - Multi-line queries are sent as-is to `/api/search` (`query` string may contain `\n`).
  - The results heading collapses whitespace so a long prompt does not wrap as multiple title lines.
  - Clicking the button while a search is running cancels that search; it does not start a second request.
  - Aborting the browser fetch leaves any in-progress Zeus `run_turn` on the server; the UI simply ignores the response.

- **API example**:
  ```bash
  curl -X POST 'http://localhost:5000/api/search?debug=true' \
    -H "Content-Type: application/json" \
    -d '{"query": "tropical destinations with great food"}'
  ```

## 5. Debugging & Known Issues

| Symptom | Likely Cause | Fix |
|---------|--------------|-----|
| `no Zeus URL configured` | `ZEUS_URL` unset | Set `ZEUS_URL` in `.env` from `.env.example` |
| LLM key missing | `LLM_API_KEY` unset | Set `LLM_API_KEY` in `.env`. Do not put the API key in `config.json` |
| `no chat_request file for mode 'travel_booking'` | Missing catalog | Restore `data/chat_requests/by_use_case/chat_request_travel_booking_v2.json` |
| Empty result cards | LLM returned prose only | Check `structured_answer` in API response; see `MARKDOWN_ANSWER_PARSER.md` |
| Docker can't reach Zeus | Wrong `ZEUS_URL` | Set to host-accessible Zeus URL |

## 6. Related Artifacts

- `pyproject.toml`, `src/travel_planner/`, `data/chat_requests/`, `tests/`, `Dockerfile`, `docker-compose.yml`
- `.env.example` — copy to `.env`; set `LLM_API_KEY` and `ZEUS_PASSWORD`
- `config.json` — committed secret-free document (`password_env`, `api_key_env`; env overrides non-secret fields)
- **Tickets**: [ZD-27](https://kotenai.atlassian.net/browse/ZD-27) — beer `.env` / `config.json` contract
- `src/travel_planner/templates/index.html` — multi-line `#searchInput` textarea; `#search-btn-cancel` loader ring + stop square
- `src/travel_planner/static/app.js` — autosize + Enter/Shift+Enter; in-flight cancel via `AbortController`
- `src/travel_planner/static/app.css` — composer min/max height; `.search-box` max-width `calc(42rem * 1.6 * 0.8)`; in-flight `.search-btn-busy` ring + stop
- `.grok/guides/ZEUS_CLIENT_INTEGRATION.md` — Zeus client pip integration details
- `.grok/guides/ZEUS_CLIENT_V2_BFF.md` — ZeusRuntime BFF (current)
- `.grok/plans/MULTI_LINE_SEARCH_BOX.md` — composer textarea
- `.grok/plans/SEND_BUTTON_AS_CANCEL.md` — in-flight cancel button
- `.grok/guides/DEBUG_QUERY_REWIND.md` — `?debug=true` → Zeus rewind on `/api/search`
- `.grok/guides/CDN_TRACE_WIDGET.md` — CDN `latest` inspector embed

## 7. Changelog

| Date | Author | Change |
|------|--------|--------|
| 2026-07-01 | agent | Initial travel planner implementation |
| 2026-07-01 | agent | Vendored zeus_client code; removed PYTHONPATH / sibling-repo dependency |
| 2026-07-01 | agent | Restructured to src/travel_planner + vendor/ layout with pyproject.toml |
| 2026-07-07 | agent | Replaced vendored `vendor/python3` with `kotenai-zeus-client` pip package; see `ZEUS_CLIENT_INTEGRATION.md` |
| 2026-08-21 | agent | BFF cleanup: `ZeusRuntime` / `run_turn` (UI unchanged); see `ZEUS_CLIENT_V2_BFF.md` |
| 2026-09-08 | Grok | Load `zeus_client_chat_trace` from CDN `latest` (see `CDN_TRACE_WIDGET.md`) |
| 2026-08-25 | Grok | Pin vendored `zeus_client_chat_trace@1.0.0` (not CDN latest) |
| 2026-08-21 | agent | Require `kotenai-zeus-client` 2.3.x; family design law (G1 UI, cheap `ai_process_result`) |
| 2026-08-25 | Grok | Multi-line search box: textarea, autosize, Enter to search / Shift+Enter newline |
| 2026-08-25 | Grok | Chat box 60% wider (`max-width: calc(42rem * 1.6)`) |
| 2026-08-25 | Grok | Chat box 20% smaller (`max-width: calc(42rem * 1.6 * 0.8)`, height scaled 0.8) |
| 2026-08-25 | Grok | In-flight search button becomes cancel/stop; `AbortController` aborts `/api/search` |
| 2026-08-25 | Grok | In-flight button combines spinner ring and stop square in one control |
| 2026-08-25 | Grok | In-flight cancel button uses DaisyUI `btn-error` (red) |
| 2026-08-25 | Grok | Search UI version stamp is installed `kotenai-zeus-client` **2.3.0** (`zeus_client.__version__`) |
| 2026-09-02 | Grok | `?debug=true` opts `/api/search` into Zeus rewind; see `DEBUG_QUERY_REWIND.md` |
| 2026-09-15 | Grok | Client pin / UI stamp **2.4.0** (boot gate 2.4.x); see `FIX_ZEUS_CLIENT_2_4_GAPS.md` |
| 2026-11-02 | Grok | Client pin / UI stamp **2.5.4** (boot gate 2.5.x); see `ACCEPT_ZEUS_CLIENT_2_5_4.md` |
| 2026-11-06 | Grok | ZD-27: secrets live in `.env` (`LLM_API_KEY`, `ZEUS_PASSWORD`); `config.json` is secret-free |
| 2026-11-06 | Grok | `ZEUS_USERNAME`, bucket/scope/collection, and `HOST` override the file or bind address |
| 2026-11-06 | Grok | Removed `config.example.json` and `config.dev.json`. `config.json` is the only config file |
| 2026-11-06 | Grok | Basic auth identity is only `scope_credentials`. Top-level `zeus.username` and `zeus.password_env` are gone |
| 2026-12-08 | Grok | Search placeholder keeps the Paris, London, and LA examples and adds “What flights are there to Paris?”. The guide now describes the big chat, place tiles, and `/api/place`. |
