# Guide: Waiting photo mosaic

**Date**: 2026-12-10
**Feature**: A 3×5 vacation-photo board fills the chat column while a search is running.
**Status**: Active
**Related Plan**: `.grok/plans/WAIT_MOSAIC.md`

## 1. Overview
- **Purpose**: The send button already spins, and the open column under the question used to stay blank. The board gives that wait something calm to look at.
- **Scope**: Chat column only, and only while the search is in flight. The place rail is unchanged.
- **Entry points**: Any search from the composer, including `/?debug=true`.

## 2. Architecture & Flow
- **High-level flow**:
  1. `setSearchBusy(true)` adds `is-waiting` on `.chat-col`, fills `#wait-mosaic` with 15 cards, and fades out the pale background photo.
  2. The pending reply says "Looking through Zeus…" and "A few places while we look."
  3. About once a second, one card crossfades to a place that is not on the board. Every fourth change flips instead.
  4. `setSearchBusy(false)` removes `is-waiting`. The board fades and its height collapses. The reply uses the column.
- **Key components**:
  - `src/travel_planner/templates/index.html` — `#wait-mosaic` under `#chat-log`
  - `src/travel_planner/static/app.js` — `WAIT_PLACES`, `setWaitMosaic`, `advanceWaitCard`
  - `src/travel_planner/static/app.css` — grid, crossfade, flip, reduced-motion
- **Data flow**: Card names and Picsum ids are constants in `app.js`. They are not search results and are not sent to Zeus.
- **Dependencies**: `https://picsum.photos/id/<id>/800/600`. A failed image leaves the card's wash color and the place name.

## 3. Setup
- **Prerequisites**: Travel planner page.
- **Environment variables**: None.
- **Install / bootstrap steps**: None. Static files are cache-busted as `?v=20261210-waitmosaic`.
- **Configuration**: None.
- **Verification**: Send a search. Fifteen named photos appear under the question. The left rail does not list those names as places.

## 4. How to Use
- **Primary workflow**:
  1. Ask a question.
  2. Watch the board under "A few places while we look."
  3. Cancel or wait. The board leaves and the reply (or the home screen, if this was the first ask and it failed) takes the space.
- **Edge cases**: `prefers-reduced-motion: reduce` shows the first 15 cards and does not change them.
- **Limitations**: The photos are a fixed mood set. They are not the hotels or landmarks for the question. On a short window the five rows are thin strips.

## 5. Debugging & Known Issues
- **Common symptoms → causes → fixes**:
  | Symptom | Likely Cause | Fix |
  |---------|--------------|-----|
  | Board never appears | `setSearchBusy` returned early because `#search-btn` or `#searchInput` is missing | Confirm those ids are in the composer |
  | Cards stay the wash color | Picsum did not load | Names still show. Check the image URL in the network panel |
  | Board remains after the reply | `.chat-col` still has `is-waiting` | `setSearchBusy(false)` should remove it in `performSearch`'s success path and `finally` |
- **Debug checklist**:
  - [ ] `.chat-col.is-waiting` is present only during the fetch
  - [ ] `#wait-mosaic .wait-card` count is 15
  - [ ] `#tile-grid .wait-card` count is 0
- **Known issues**:
  - **Open tab** — an already open lab tab keeps the old script until reload. The asset query is `?v=20261210-waitmosaic`.
- **Logging & observability**: None. The board does not write a trace.

## 6. Related Artifacts
- **Files changed / owned by this feature**:
  - `src/travel_planner/templates/index.html` — mosaic host and asset query
  - `src/travel_planner/static/app.js` — board data and motion
  - `src/travel_planner/static/app.css` — layout and motion
  - `tests/test_app.py` — markup and script checks
  - `tests/e2e/test_wait_mosaic.py` — browser wait and reduced-motion checks
- **Tickets**: None.
- **Commits**: None yet.
- **Pull requests** (if applicable): None.

## 7. Changelog
| Date | Author | Change |
|------|--------|--------|
| 2026-12-10 | agent | Initial waiting mosaic under the in-flight reply. |
