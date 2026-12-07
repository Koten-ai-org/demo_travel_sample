"""Place tiles, kinds, the lightbox, and the list/map toggle."""

from __future__ import annotations

import json

import pytest

pytestmark = pytest.mark.e2e

pytest.importorskip("pytest_playwright")
from playwright.sync_api import Page, expect

from tests.e2e.support import mock_search, open_saved_chat, search_payload


def test_tiles_use_the_document_kind_and_stay_one_column(page: Page, live_server: str) -> None:
    mock_search(page, [search_payload()])
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("4 days in Paris")
    page.locator("#search-btn").click()
    hotel = page.locator(".mini-tile", has_text="Shutters")
    tower = page.locator(".mini-tile", has_text="Eiffel Tower")
    expect(hotel.locator(".mini-kind")).to_have_text("Hotel")
    expect(tower.locator(".mini-kind")).to_have_text("Landmark")
    columns = page.locator("#tile-grid").evaluate(
        "el => getComputedStyle(el).gridTemplateColumns"
    )
    assert " " not in columns.strip()


def test_tile_opens_a_lightbox_and_ask_about_this_fills_the_composer(
    page: Page, live_server: str
) -> None:
    hits: list[str] = []
    page.on("request", lambda request: hits.append(request.url) if "/api/search" in request.url else None)
    open_saved_chat(page, live_server)
    hits.clear()
    page.locator('.mini-tile[data-doc-key="landmark_21602"]').click()
    expect(page.locator("#place-lightbox")).to_be_visible()
    expect(page.locator("#place-lightbox.hidden")).to_have_count(0)
    expect(page.locator("#place-title")).to_have_text("Eiffel Tower")
    expect(page.locator("#place-kind")).to_have_text("Landmark")
    expect(page.locator("#place-body")).to_contain_text("Opened Eiffel Tower.")
    page.locator("#place-ask").click()
    expect(page.locator("#place-lightbox")).to_be_hidden()
    expect(page.locator("#searchInput")).to_have_value(
        "How do I get from Eiffel Tower to Shutters?"
    )
    assert not hits


def test_ask_about_a_hotel_fills_the_way_to_the_other_place(
    page: Page, live_server: str
) -> None:
    open_saved_chat(page, live_server)
    page.locator('.mini-tile[data-doc-key="hotel_26501"]').click()
    expect(page.locator("#place-title")).to_have_text("Shutters")
    page.locator("#place-ask").click()
    expect(page.locator("#searchInput")).to_have_value(
        "How do I get from Shutters to Eiffel Tower?"
    )


def test_escape_closes_the_lightbox(page: Page, live_server: str) -> None:
    open_saved_chat(page, live_server)
    page.locator('.mini-tile[data-doc-key="hotel_26501"]').click()
    expect(page.locator("#place-title")).to_have_text("Shutters")
    page.keyboard.press("Escape")
    expect(page.locator("#place-lightbox")).to_be_hidden()


def test_a_miss_tells_the_reader_the_place_did_not_open(page: Page, live_server: str) -> None:
    def miss(route) -> None:
        route.fulfill(
            status=404,
            content_type="application/json",
            body=json.dumps({"error": "Zeus could not open this place."}),
        )

    page.route("**/api/place", miss)
    open_saved_chat(page, live_server)
    page.locator('.mini-tile[data-doc-key="hotel_26501"]').click()
    expect(page.locator("#place-body")).to_contain_text("Zeus could not open this place.")


def test_map_toggle_explains_when_leaflet_is_unavailable(page: Page, live_server: str) -> None:
    open_saved_chat(page, live_server)
    page.locator("#tile-view-map").click()
    expect(page.locator("#tile-view-map")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#tile-grid")).to_be_hidden()
    expect(page.locator("#tile-map-note")).to_contain_text(
        "Map did not load. Use List to see the places."
    )
    page.locator("#tile-view-list").click()
    expect(page.locator("#tile-view-list")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#tile-grid")).to_be_visible()
    expect(page.locator("#tile-map-note")).to_be_hidden()
    expect(page.locator(".mini-tile")).to_have_count(2)
