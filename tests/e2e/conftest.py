"""Session server for browser smoke. Zeus is pointed at a closed port."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture(scope="session")
def live_server() -> Iterator[str]:
    """Boot TravelPlan. Catalog sync fails fast because ZEUS_URL is closed."""
    port = _free_port()
    closed = _free_port()
    env = os.environ.copy()
    env["HOST"] = "127.0.0.1"
    env["PORT"] = str(port)
    env["ENVIRONMENT"] = ""
    # Nothing listens here, so startup catalog sync fails fast.
    env["ZEUS_URL"] = f"http://127.0.0.1:{closed}"
    log = tempfile.TemporaryFile(mode="w+")
    proc = subprocess.Popen(
        [sys.executable, "-m", "travel_planner"],
        cwd=ROOT,
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
        text=True,
    )
    base = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 45
    last_error = "timed out"
    ready = False
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            log.seek(0)
            raise RuntimeError(
                f"travel_planner exited {proc.returncode}\n{log.read()}"
            )
        try:
            with urllib.request.urlopen(base + "/api/health", timeout=1) as response:
                if response.status == 200:
                    ready = True
                    break
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as exc:
            last_error = str(exc)
            time.sleep(0.25)
    if not ready:
        proc.kill()
        proc.wait(timeout=5)
        log.seek(0)
        raise RuntimeError(f"server did not open {base}/api/health ({last_error})\n{log.read()}")

    yield base

    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)
    log.close()


@pytest.fixture(autouse=True)
def _stub_external_assets(page) -> None:
    """Answer CDN scripts locally so the smoke does not depend on third parties.

    Tailwind is one of those scripts. The page uses its ``hidden`` utility, so
    the stub keeps that one rule. The rest of the layout comes from ``app.css``.
    """
    page.add_init_script(
        """
        document.addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.textContent = '.hidden{display:none !important}';
          document.head.appendChild(style);
        });
        """
    )

    def fulfill(route) -> None:
        route.fulfill(status=200, body="", content_type="text/plain")

    for pattern in (
        "https://cdn.tailwindcss.com/**",
        "https://cdn.jsdelivr.net/**",
        "https://unpkg.com/**",
        "https://*.tile.openstreetmap.org/**",
        "https://koten-static-cdn.nyc3.cdn.digitaloceanspaces.com/**",
    ):
        page.route(pattern, fulfill)


@pytest.fixture(autouse=True)
def _stub_place(page) -> None:
    """Keep tile lookups off the closed Zeus port. A later route can replace this."""
    from tests.e2e.support import fulfill_place_ok

    page.route("**/api/place", fulfill_place_ok)
