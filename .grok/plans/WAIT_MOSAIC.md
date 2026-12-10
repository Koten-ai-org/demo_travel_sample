# Plan: Waiting photo mosaic

**Date**: 2026-12-10
**Task**: Fill the empty chat column with a slow 3×5 vacation board while a search is in flight.
**Priority**: Medium
**Estimated Effort**: 1 step

## 1. Context & Requirements
- **Goal**: While Zeus is working, the open area under the question shows 15 photo tiles that crossfade, with an occasional card flip. The board leaves when the reply arrives.
- **Constraints**: The left rail stays for real places. The board is atmosphere, with no prices or match badges. `prefers-reduced-motion` keeps the board still. Photos are a fixed Picsum set already used by the page background.
- **Assumptions**: A search can take long enough that a blank column feels empty. The send button already shows the spinner and stop control.
- **Out of Scope**: Changing search behavior, the place rail, or the debug trace panel.

## 2. Analysis & Research
- Key files explored: `src/travel_planner/templates/index.html`, `src/travel_planner/static/app.js`, `src/travel_planner/static/app.css`
- Potential risks/edge cases:
  - Tiles read as answers → caption "A few places while we look." and the rail stays empty of these cards.
  - A flip leaves its cell → the rotating face is inside an overflow-hidden card.
  - Reduced motion → no timer; the first 15 cards stay put.
- Alternatives considered: Spinning the whole 3×5 grid. Rejected because it reads like a slot machine.

## 3. Step-by-Step Implementation Plan
1. **Show the board only while `setSearchBusy(true)`**
   - Files to change: `index.html`, `app.js`, `app.css`, `tests/test_app.py`, `tests/e2e/test_wait_mosaic.py`
   - Changes: 15 cards under the pending reply. One card changes about every 1.1s. Every fourth change is a flip. The pale background photo fades out for that time.
   - Commands to run: `pytest tests/test_app.py::test_wait_mosaic_is_atmosphere_during_search` and `pytest tests/e2e/test_wait_mosaic.py`
   - Tests needed: markup id, script wiring, in-flight board, still board under reduced motion, board gone after the reply.

## 4. Verification & Rollback
- **Tests**: Unit string checks plus Playwright on a held `/api/search`.
- **Review Checklist**:
  - [x] Unit and browser tests passed
  - [x] No breaking changes
  - [x] Feature guide created or updated in `.grok/guides/WAIT_MOSAIC.md`
- **Rollback Plan**: Remove `#wait-mosaic`, `setWaitMosaic`, and the waiting CSS. The pending line "Looking through Zeus…" can stay.

## 5. Open Questions / Decisions Needed
- None. The live lab at `192.168.0.219:5050` is a separate checkout and does not pick up this tree until that container is updated.
