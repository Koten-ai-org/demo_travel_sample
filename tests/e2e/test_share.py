"""Share tooltip on an assistant reply."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.e2e

pytest.importorskip("pytest_playwright")
from playwright.sync_api import Page, expect

from tests.e2e.support import open_saved_chat

SHARE_NETS = (
    "facebook",
    "x",
    "linkedin",
    "pinterest",
    "telegram",
    "whatsapp",
    "email",
    "copy",
)

# Email uses a mailto location change, so it is not opened in a popup.
POPUP_PREFIXES = {
    "facebook": "https://www.facebook.com/sharer/sharer.php?u=",
    "x": "https://twitter.com/intent/tweet?text=",
    "linkedin": "https://www.linkedin.com/sharing/share-offsite/?url=",
    "pinterest": "https://pinterest.com/pin/create/button/?url=",
    "telegram": "https://t.me/share/url?url=",
    "whatsapp": "https://wa.me/?text=",
}


def test_share_hover_shows_the_social_icons(page: Page, live_server: str) -> None:
    open_saved_chat(page, live_server)
    tip = page.locator(".share-tip")
    expect(tip).to_have_css("opacity", "0")
    page.locator(".share-btn").hover()
    expect(tip).to_have_css("opacity", "1")
    expect(page.locator(".share-icon")).to_have_count(len(SHARE_NETS))
    for net in SHARE_NETS:
        expect(page.locator(f".share-icon.share-{net}")).to_be_visible()
    facebook = page.locator(".share-facebook").evaluate(
        "el => getComputedStyle(el).backgroundColor"
    )
    assert facebook == "rgb(24, 119, 242)"


def test_share_click_opens_the_tooltip_and_a_click_outside_closes_it(
    page: Page, live_server: str
) -> None:
    open_saved_chat(page, live_server)
    page.locator(".share-btn").click()
    expect(page.locator(".share-wrap.is-open")).to_have_count(1)
    expect(page.locator(".share-btn")).to_have_attribute("aria-expanded", "true")
    expect(page.locator(".share-tip")).to_have_css("opacity", "1")
    page.locator(".tile-rail-title").click()
    expect(page.locator(".share-wrap.is-open")).to_have_count(0)
    expect(page.locator(".share-btn")).to_have_attribute("aria-expanded", "false")


def test_share_popups_use_the_network_urls(page: Page, live_server: str) -> None:
    page.add_init_script(
        """
        window.__opened = [];
        window.open = (url) => { window.__opened.push(String(url)); return null; };
        """
    )
    open_saved_chat(page, live_server)
    page.locator(".share-btn").click()
    for net in POPUP_PREFIXES:
        page.locator(f".share-{net}").click()
    opened = page.evaluate("() => window.__opened")
    assert [url.split("?", 1)[0] for url in opened] == [
        prefix.split("?", 1)[0] for prefix in POPUP_PREFIXES.values()
    ]
    for url, prefix in zip(opened, POPUP_PREFIXES.values(), strict=True):
        assert url.startswith(prefix)
    assert "Stay+near+the+beach" in opened[1] or "Stay%20near%20the%20beach" in opened[1]


def test_copy_share_puts_the_reply_on_the_clipboard(page: Page, live_server: str) -> None:
    page.context.grant_permissions(
        ["clipboard-read", "clipboard-write"],
        origin=live_server,
    )
    open_saved_chat(page, live_server)
    page.locator(".share-btn").click()
    page.locator(".share-copy").click()
    expect(page.locator("#toast-msg")).to_have_text("Copied this reply")
    copied = page.evaluate("() => navigator.clipboard.readText()")
    assert "Plan me a 3 day trip to LA" in copied
    assert "Stay near the beach." in copied
    assert "Places: Shutters, Eiffel Tower" in copied
    assert live_server in copied
