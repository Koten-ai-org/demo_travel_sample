"""The chat column shows a photo board only while a search is in flight."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.e2e

pytest.importorskip("pytest_playwright")
from playwright.sync_api import Page, Route, expect

from tests.e2e.support import search_payload

PHOTO = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8">'
    '<rect width="8" height="8" fill="#0e7490"/></svg>'
)


def _hold_search(page: Page) -> list[Route]:
    held: list[Route] = []

    def fulfill(route: Route) -> None:
        held.append(route)

    page.route("**/api/search**", fulfill)
    page.route(
        "https://picsum.photos/**",
        lambda route: route.fulfill(status=200, content_type="image/svg+xml", body=PHOTO),
    )
    return held


def _names(page: Page) -> list[str]:
    return page.locator("#wait-mosaic .wait-name").all_text_contents()


def test_wait_mosaic_plays_in_the_chat_column_then_leaves(page: Page, live_server: str) -> None:
    held = _hold_search(page)
    page.goto(live_server + "/?debug=true", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("4 days in Paris")
    page.locator("#search-btn").click()

    expect(page.locator(".chat-col.is-waiting")).to_have_count(1)
    expect(page.locator("#wait-mosaic .wait-card")).to_have_count(15)
    expect(page.locator(".pending-note")).to_have_text("Looking through Zeus…")
    expect(page.locator(".mosaic-caption")).to_have_text("A few places while we look.")
    expect(page.locator("#tile-grid .wait-card")).to_have_count(0)
    expect(page.locator("#tile-grid")).to_have_text("No places for this reply.")
    expect(page.locator("#search-btn")).to_have_attribute("aria-label", "Cancel search")

    before = _names(page)
    page.wait_for_function(
        """(before) => {
          const names = Array.from(document.querySelectorAll('#wait-mosaic .wait-name')).map((el) => el.textContent);
          return names.length === 15 && names.join('|') !== before.join('|');
        }""",
        arg=before,
        timeout=4000,
    )
    page.wait_for_function(
        """() => getComputedStyle(document.querySelector('.chat-col'), '::before').opacity === '0'"""
    )

    held[0].fulfill(status=200, content_type="application/json", body=search_payload())
    expect(page.locator(".chat-col.is-waiting")).to_have_count(0)
    expect(page.locator(".turn-assist")).to_contain_text("A weekend in Paris.")
    expect(page.locator(".mini-tile")).to_have_count(2)
    expect(page.locator("#tile-grid .wait-card")).to_have_count(0)
    page.wait_for_function(
        """() => {
          const mosaic = document.querySelector('#wait-mosaic');
          return getComputedStyle(mosaic).opacity === '0'
            && mosaic.getBoundingClientRect().height < 2;
        }"""
    )


def test_wait_mosaic_stays_still_when_motion_is_reduced(page: Page, live_server: str) -> None:
    held = _hold_search(page)
    page.emulate_media(reduced_motion="reduce")
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("a quiet inn")
    page.locator("#search-btn").click()
    expect(page.locator("#wait-mosaic .wait-card")).to_have_count(15)
    before = _names(page)
    page.wait_for_timeout(1600)
    assert _names(page) == before
    held[0].fulfill(status=200, content_type="application/json", body=search_payload())
    expect(page.locator(".chat-col.is-waiting")).to_have_count(0)
