"""Helpers for the TravelPlan Playwright suite.

Search responses are scripted. Place lookups return a small document unless a
test registers its own ``**/api/place`` route afterwards.
"""

from __future__ import annotations

import json
from typing import Any

from playwright.sync_api import Page, Route

PARIS_RESULTS: list[dict[str, Any]] = [
    {
        "title": "Shutters",
        "city": "Santa Monica",
        "entity_type": "Hotel",
        "doc_key": "hotel_26501",
        "lat": 34.00673,
        "lon": -118.49165,
        "description": "A hotel on the beach.",
    },
    {
        "title": "Eiffel Tower",
        "city": "Paris",
        "entity_type": "Landmark",
        "doc_key": "landmark_21602",
        "lat": 48.85804,
        "lon": 2.29448,
        "description": "An iron tower in Paris.",
    },
]

LA_THREAD = {
    "key": "th-e2e",
    "chatId": "chat-la",
    "title": "Plan me a 3 day trip to LA",
    "updated": 1,
    "turns": [
        {
            "id": "t1",
            "query": "Plan me a 3 day trip to LA",
            "answer": "Stay near the beach.",
            "results": [
                {
                    "title": "Shutters",
                    "city": "Santa Monica",
                    "kind": "Hotel",
                    "kindFromDoc": 1,
                    "factsChecked": True,
                    "docKey": "hotel_26501",
                    "lat": 34.00673,
                    "lon": -118.49165,
                },
                {
                    "title": "Eiffel Tower",
                    "city": "Paris",
                    "kind": "Landmark",
                    "kindFromDoc": 1,
                    "factsChecked": True,
                    "docKey": "landmark_21602",
                    "lat": 48.85804,
                    "lon": 2.29448,
                },
            ],
        }
    ],
}


def search_payload(
    answer: str = "A weekend in Paris.",
    chat_id: str = "chat-paris",
    results: list[dict[str, Any]] | None = None,
) -> str:
    return json.dumps(
        {
            "chat_id": chat_id,
            "answer": answer,
            "results": PARIS_RESULTS if results is None else results,
        }
    )


def mock_search(page: Page, bodies: list[str], seen: list[dict[str, Any]] | None = None) -> None:
    """Fulfill ``/api/search`` with each body in order, then keep using the last one."""
    pending = list(bodies)

    def fulfill(route: Route) -> None:
        if seen is not None:
            try:
                posted = route.request.post_data_json
            except Exception:
                posted = None
            seen.append({"url": route.request.url, "body": posted})
        body = pending.pop(0) if pending else bodies[-1]
        route.fulfill(status=200, content_type="application/json", body=body)

    page.route("**/api/search**", fulfill)


def fulfill_place_ok(route: Route) -> None:
    try:
        req = route.request.post_data_json or {}
    except Exception:
        req = {}
    if not isinstance(req, dict):
        req = {}
    key = str(req.get("doc_key") or "")
    name = str(req.get("name") or "Place")
    if "hotel_" in key:
        kind = "Hotel"
    elif "landmark_" in key:
        kind = "Landmark"
    else:
        kind = str(req.get("entity_type") or "Landmark")
    route.fulfill(
        status=200,
        content_type="application/json",
        body=json.dumps(
            {
                "name": name,
                "entity_type": kind,
                "doc_key": key,
                "description": "Opened " + name + ".",
                "city": req.get("city") or "",
                "lat": 48.85804,
                "lon": 2.29448,
                "fields": [{"label": "City", "value": req.get("city") or "Paris"}],
            }
        ),
    )


def seed_history(page: Page, live_server: str) -> None:
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.evaluate(
        """(row) => sessionStorage.setItem("travelplan.threads.v1", JSON.stringify([row]))""",
        LA_THREAD,
    )
    page.reload(wait_until="domcontentloaded")


def open_saved_chat(page: Page, live_server: str) -> None:
    seed_history(page, live_server)
    page.locator('#chat-history-list [data-thread="th-e2e"]').click()
    page.locator("body.is-chat").wait_for()
