"""Chat mode: search, follow-ups, history, and the right-hand bar."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.e2e

pytest.importorskip("pytest_playwright")
from playwright.sync_api import Page, expect

from tests.e2e.support import mock_search, open_saved_chat, search_payload


def test_search_posts_the_chat_view_and_paints_the_reply(page: Page, live_server: str) -> None:
    seen: list[dict] = []
    mock_search(page, [search_payload()], seen)
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("4 days in Paris")
    page.locator("#searchInput").press("Enter")
    expect(page.locator("body.is-chat")).to_have_count(1)
    expect(page.locator(".turn-assist")).to_contain_text("A weekend in Paris.")
    expect(page.locator(".you-bubble")).to_have_text("4 days in Paris")
    expect(page.locator(".mini-tile")).to_have_count(2)
    assert seen[0]["url"].endswith("/api/search?view=chat")
    assert seen[0]["body"]["query"] == "4 days in Paris"
    assert seen[0]["body"]["chat_id"] is None


def test_shift_enter_adds_a_line_and_does_not_search(page: Page, live_server: str) -> None:
    hits: list[str] = []
    page.on("request", lambda request: hits.append(request.url))
    page.goto(live_server + "/", wait_until="domcontentloaded")
    hits.clear()
    box = page.locator("#searchInput")
    box.fill("4 days in Paris")
    box.press("Shift+Enter")
    box.type("with hotels")
    expect(box).to_have_value("4 days in Paris\nwith hotels")
    assert not any("/api/search" in url for url in hits)


def test_failed_search_shows_the_error_and_stays_home(page: Page, live_server: str) -> None:
    def fulfill(route) -> None:
        route.fulfill(
            status=502,
            content_type="application/json",
            body='{"error":"Search failed"}',
        )

    page.route("**/api/search**", fulfill)
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("4 days in Paris")
    page.locator("#search-btn").click()
    expect(page.locator("#error-alert")).to_have_text("Search failed")
    expect(page.locator("body.is-chat")).to_have_count(0)
    expect(page.get_by_role("heading", name="Where to next?")).to_be_visible()


def test_next_step_sends_that_question_on_the_same_chat(page: Page, live_server: str) -> None:
    seen: list[dict] = []
    mock_search(
        page,
        [
            search_payload(),
            search_payload(answer="Walk to the tower first.", chat_id="chat-paris"),
        ],
        seen,
    )
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("4 days in Paris")
    page.locator("#search-btn").click()
    expect(page.get_by_role("button", name="Get there", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Plan the day", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="More about Eiffel Tower", exact=True)).to_be_visible()
    page.get_by_role("button", name="Get there", exact=True).click()
    expect(page.locator(".you-bubble").nth(1)).to_contain_text(
        "How do I get from Eiffel Tower to Shutters?"
    )
    expect(page.locator(".turn-assist").nth(1)).to_contain_text("Walk to the tower first.")
    assert seen[1]["body"]["chat_id"] == "chat-paris"
    assert seen[1]["body"]["query"] == "How do I get from Eiffel Tower to Shutters?"


def test_plan_the_day_sends_a_walking_order(page: Page, live_server: str) -> None:
    seen: list[dict] = []
    mock_search(
        page,
        [
            search_payload(),
            search_payload(answer="Start at the tower.", chat_id="chat-paris"),
        ],
        seen,
    )
    page.goto(live_server + "/", wait_until="domcontentloaded")
    page.locator("#searchInput").fill("4 days in Paris")
    page.locator("#search-btn").click()
    page.get_by_role("button", name="Plan the day", exact=True).click()
    expect(page.locator(".turn-assist").nth(1)).to_contain_text("Start at the tower.")
    query = seen[1]["body"]["query"]
    assert query.startswith("Plan a walking order for ")
    assert "Shutters" in query and "Eiffel Tower" in query
    assert seen[1]["body"]["chat_id"] == "chat-paris"


def test_saved_chat_reopens_from_the_home_history(page: Page, live_server: str) -> None:
    open_saved_chat(page, live_server)
    expect(page.locator(".turn-assist")).to_contain_text("Stay near the beach.")
    expect(page.locator("#chat-thread-title")).to_have_text("Plan me a 3 day trip to LA")


def test_chat_bar_is_title_then_history_then_plus(page: Page, live_server: str) -> None:
    open_saved_chat(page, live_server)
    boxes = page.evaluate(
        """() => {
          const box = (id) => {
            const rect = document.getElementById(id).getBoundingClientRect();
            return { left: rect.left, right: rect.right };
          };
          const col = document.querySelector(".chat-col").getBoundingClientRect();
          return { title: box("chat-thread-title"), history: box("history-toggle"), plus: box("new-chat-btn"), colRight: col.right };
        }"""
    )
    assert boxes["title"]["right"] <= boxes["history"]["left"]
    assert boxes["history"]["right"] <= boxes["plus"]["left"]
    assert boxes["colRight"] - boxes["plus"]["right"] < 40


def test_history_menu_opens_on_the_right_and_new_chat_clears_the_reply(
    page: Page, live_server: str
) -> None:
    open_saved_chat(page, live_server)
    expect(page.locator("#chat-thread-menu.hidden")).to_have_count(1)
    page.locator("#history-toggle").click()
    menu = page.locator("#chat-thread-menu")
    expect(page.locator("#chat-thread-menu.hidden")).to_have_count(0)
    expect(page.locator("#history-toggle")).to_have_attribute("aria-expanded", "true")
    expect(menu).to_contain_text("Plan me a 3 day trip to LA")
    edges = page.evaluate(
        """() => {
          const menu = document.getElementById("chat-thread-menu").getBoundingClientRect();
          const col = document.querySelector(".chat-col").getBoundingClientRect();
          return { menuRight: menu.right, colRight: col.right };
        }"""
    )
    assert 0 <= edges["colRight"] - edges["menuRight"] < 40
    page.locator("#new-chat-btn").click()
    expect(page.locator(".chat-empty")).to_have_text(
        "Ask about a place. Hotels and landmarks for that reply show on the left."
    )
    expect(page.locator("#chat-thread-title")).to_have_text("New chat")
    expect(page.locator("#chat-thread-menu.hidden")).to_have_count(1)
    expect(page.locator("#history-toggle")).to_have_attribute("aria-expanded", "false")


def test_logo_returns_home_and_hides_the_github_badge_only_in_chat(
    page: Page, live_server: str
) -> None:
    open_saved_chat(page, live_server)
    expect(page.locator(".source-line")).to_be_hidden()
    expect(page.locator(".composer-dock a.github-hint")).to_be_visible()
    page.locator("#brand-home").click()
    expect(page.locator("body.is-chat")).to_have_count(0)
    expect(page.locator("a.github-badge")).to_be_visible()
    expect(page.get_by_role("heading", name="Where to next?")).to_be_visible()
