"""Browser smoke for the search page. Search responses are mocked."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.e2e

pytest.importorskip("pytest_playwright")
from playwright.sync_api import Page, Route, expect


def _mock_search(page: Page, body: str) -> dict[str, str]:
    seen: dict[str, str] = {}

    def fulfill(route: Route) -> None:
        seen["url"] = route.request.url
        route.fulfill(
            status=200,
            content_type="application/json",
            body=body,
        )

    page.route("**/api/search**", fulfill)
    return seen


def test_search_page_shows_offline_zeus(page: Page, live_server: str) -> None:
    page.goto(live_server + "/", wait_until="domcontentloaded")
    expect(page.get_by_role("heading", name="Where to next?")).to_be_visible()
    expect(page.locator("#searchInput")).to_be_visible()
    expect(page.locator("#search-btn")).to_be_visible()
    expect(page.locator("#zeus-health-label")).to_have_text("Zeus: Offline")


def test_empty_submit_does_not_call_search(page: Page, live_server: str) -> None:
    hits: list[str] = []
    page.on("request", lambda request: hits.append(request.url))
    page.goto(live_server + "/", wait_until="domcontentloaded")
    hits.clear()
    page.locator("#search-btn").click()
    assert not any("/api/search" in url for url in hits)


def test_search_renders_mocked_summary(page: Page, live_server: str) -> None:
    _mock_search(
        page,
        '{"chat_id":"ci","results":[],"answer":"Draft smoke answer"}',
    )
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("warm beaches")
    page.locator("#search-btn").click()
    expect(page.locator(".turn-assist")).to_contain_text("Draft smoke answer")
    expect(page.locator("#chat-panel")).to_be_visible()


def test_debug_page_posts_search_with_debug_query(page: Page, live_server: str) -> None:
    seen = _mock_search(
        page,
        '{"chat_id":"ci","results":[],"answer":"Debug smoke answer"}',
    )
    page.goto(live_server + "/?debug=true", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("warm beaches")
    page.locator("#search-btn").click()
    expect(page.locator(".turn-assist")).to_contain_text("Debug smoke answer")
    assert seen["url"].endswith("/api/search?debug=true")
