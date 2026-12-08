"""Homepage copy, examples, and the GitHub badge."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.e2e

pytest.importorskip("pytest_playwright")
from playwright.sync_api import Page, expect


def test_homepage_says_this_is_dummy_data(page: Page, live_server: str) -> None:
    page.goto(live_server + "/", wait_until="domcontentloaded")
    expect(page.locator(".demo-note")).to_have_text(
        "For demonstration purposes only. Dummy data only."
    )
    expect(page.locator(".promo-note")).to_contain_text("These are not results")


def test_search_examples_use_cities_in_the_inventory(page: Page, live_server: str) -> None:
    page.goto(live_server + "/", wait_until="domcontentloaded")
    placeholder = page.locator("#searchInput").get_attribute("placeholder") or ""
    assert "4 days in Paris" in placeholder
    assert "hotels in London" in placeholder
    assert "Plan me a 3 day trip to LA" in placeholder
    assert "What flights are there to Paris?" in placeholder
    assert placeholder.index("Plan me a 3 day trip to LA") < placeholder.index(
        "What flights are there to Paris?"
    )
    assert "Tokyo" not in placeholder
    assert "Shibuya" not in placeholder


def test_github_badge_links_to_the_repo_and_the_license(page: Page, live_server: str) -> None:
    page.goto(live_server + "/", wait_until="domcontentloaded")
    badge = page.locator("a.github-badge")
    expect(badge).to_be_visible()
    expect(badge).to_have_attribute(
        "href", "https://github.com/Koten-ai-org/demo_travel_sample"
    )
    license_link = page.locator(".source-line a", has_text="BSD-3-Clause")
    expect(license_link).to_have_attribute(
        "href",
        "https://github.com/Koten-ai-org/demo_travel_sample/blob/main/LICENSE",
    )
    hint = page.locator(".search-hint")
    text = hint.inner_text()
    assert text.index("Shift+Enter for a new line") < text.index("GitHub") < text.index(
        "Powered by Zeus"
    )
    expect(hint.locator("a.github-hint")).to_have_attribute(
        "href", "https://github.com/Koten-ai-org/demo_travel_sample"
    )


def test_homepage_still_fits_a_narrow_window(page: Page, live_server: str) -> None:
    page.set_viewport_size({"width": 390, "height": 800})
    page.goto(live_server + "/", wait_until="domcontentloaded")
    expect(page.get_by_role("heading", name="Where to next?")).to_be_visible()
    expect(page.locator("#searchInput")).to_be_visible()
    expect(page.locator(".demo-note")).to_be_visible()
    expect(page.locator("a.github-badge")).to_be_visible()
