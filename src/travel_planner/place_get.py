"""Open one place tile with Zeus get.

The browser sends a node id when the card has one. A name-only tile is
resolved with find, then opened with get so the lightbox is the get
document.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from typing import Any

from zeus_client import ZeusClientError
from zeus_client.config.models import DataTarget

from travel_planner.async_runner import get_runtime, run_coro

logger = logging.getLogger("travel_planner")

_FIND_TYPE = {
    "hotel": "Hotel",
    "landmark": "Landmark",
    "destination": "Landmark",
    "airport": "Airport",
    "airline": "Airline",
    "route": "route",
}
_COLLECTION = {
    "hotel": "hotel",
    "landmark": "landmark",
    "destination": "landmark",
    "airport": "airport",
    "airline": "airline",
    "route": "route",
}
_SKIP = {
    "alias",
    "body",
    "description",
    "doc_key",
    "embedding",
    "embeddings",
    "entity_type",
    "metadata",
    "name",
    "node_id",
    "overview",
    "scope",
    "snippet",
    "source",
    "summary",
    "type",
    "vector",
    "vectors",
}
_FIELD_ORDER = (
    "title",
    "address",
    "city",
    "state",
    "country",
    "price",
    "url",
    "website",
    "checkin",
    "checkout",
    "vacancy",
    "free_breakfast",
    "free_internet",
    "free_parking",
    "pets_ok",
    "directions",
    "phone",
    "email",
    "geo",
    "reviews",
    "public_likes",
)
_LABELS = {
    "address": "Address",
    "checkin": "Check-in",
    "checkout": "Check-out",
    "city": "City",
    "country": "Country",
    "directions": "Directions",
    "email": "Email",
    "free_breakfast": "Breakfast",
    "free_internet": "Internet",
    "free_parking": "Parking",
    "geo": "Map",
    "pets_ok": "Pets",
    "phone": "Phone",
    "price": "Price",
    "public_likes": "Likes",
    "reviews": "Reviews",
    "state": "State",
    "title": "Area",
    "url": "Website",
    "vacancy": "Vacancy",
    "website": "Website",
}


class PlaceError(Exception):
    """A place open that should become an HTTP error, not a traceback."""

    def __init__(self, message: str, status: int = 404) -> None:
        super().__init__(message)
        self.message = message
        self.status = status


def is_node_token(value: object) -> bool:
    """True for a public n_* id or an internal id that contains ::."""
    if not isinstance(value, str):
        return False
    text = value.strip()
    if text.startswith("n_") and len(text) > 2:
        return True
    return "::" in text


def _clip(value: object, limit: int = 200) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()[:limit]


def clean_request(body: Mapping[str, Any] | None) -> dict[str, str]:
    raw = body or {}
    node_id = _clip(raw.get("node_id"))
    if node_id and not is_node_token(node_id):
        node_id = ""
    req = {
        "node_id": node_id,
        "doc_key": _clip(raw.get("doc_key")),
        "name": _clip(raw.get("name")),
        "entity_type": _clip(raw.get("entity_type"), 40),
        "city": _clip(raw.get("city"), 80),
    }
    if not any(req.get(key) for key in ("node_id", "doc_key", "name")):
        raise PlaceError("Choose a place", 400)
    return req


def _entity_key(entity_type: str) -> str:
    return (entity_type or "").strip().lower()


def _find_type(entity_type: str) -> str:
    key = _entity_key(entity_type)
    if key in _FIND_TYPE:
        return _FIND_TYPE[key]
    text = (entity_type or "").strip()
    return text[:1].upper() + text[1:] if text else "Hotel"


def _target_for(base: DataTarget, entity_type: str) -> DataTarget:
    collection = _COLLECTION.get(_entity_key(entity_type), base.collection)
    if collection == base.collection:
        return base
    return DataTarget(bucket=base.bucket, scope=base.scope, collection=collection)


def _result_items(result: Any) -> list[dict[str, Any]]:
    body = getattr(result, "body", None)
    if not isinstance(body, Mapping):
        return []
    inner = body.get("result") if isinstance(body.get("result"), Mapping) else body
    if not isinstance(inner, Mapping):
        return []
    items = inner.get("items") or inner.get("rows") or []
    if not isinstance(items, list):
        return []
    return [row for row in items if isinstance(row, dict)]


def _parse_obj(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    if not isinstance(value, str):
        return {}
    text = value.strip()
    if not text or text[0] != "{":
        return {}
    try:
        parsed = json.loads(text)
    except (TypeError, ValueError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _http_url(value: str) -> str:
    text = value.strip()
    if text.startswith("https://") or text.startswith("http://"):
        return text
    return ""


def _coord_number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        number = float(value)
    elif isinstance(value, str):
        text = value.strip().rstrip(",")
        if not text:
            return None
        try:
            number = float(text)
        except ValueError:
            return None
    else:
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


def lat_lon(row: Mapping[str, Any]) -> tuple[float, float] | None:
    """Latitude and longitude from geo, or from top-level lat/lon fields."""
    pairs: list[tuple[Any, Any]] = []
    geo = row.get("geo")
    if isinstance(geo, str):
        geo = _parse_obj(geo)
    if isinstance(geo, Mapping):
        pairs.append(
            (
                geo.get("lat", geo.get("latitude")),
                geo.get("lon", geo.get("lng", geo.get("longitude"))),
            )
        )
    pairs.append(
        (
            row.get("lat", row.get("latitude")),
            row.get("lon", row.get("lng", row.get("longitude"))),
        )
    )
    for lat_raw, lon_raw in pairs:
        lat = _coord_number(lat_raw)
        lon = _coord_number(lon_raw)
        if lat is None or lon is None:
            continue
        if -90 <= lat <= 90 and -180 <= lon <= 180:
            return lat, lon
    return None


_COORD_KEYS = frozenset({"geo", "lat", "lon", "lng", "latitude", "longitude"})


def _format_value(value: Any) -> str:
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    if isinstance(value, str):
        text = value.strip()
        if not text or text.lower() in {"null", "none"}:
            return ""
        return text[:2000]
    if isinstance(value, dict):
        lat = value.get("lat")
        lon = value.get("lon")
        if lat is not None and lon is not None:
            return f"{lat}, {lon}"
        return ""
    if isinstance(value, list):
        if not value:
            return ""
        if all(isinstance(item, dict) for item in value):
            noun = "review" if len(value) == 1 else "reviews"
            return f"{len(value)} {noun}"
        parts = [str(item).strip() for item in value if str(item).strip()]
        if not parts:
            return ""
        shown = ", ".join(parts[:6])
        if len(parts) > 6:
            shown += f" +{len(parts) - 6}"
        return shown[:2000]
    return ""


def document_view(item: Mapping[str, Any], entity_type: str) -> dict[str, Any]:
    """Readable fields from one get item. Snippet wins over metadata."""
    merged: dict[str, Any] = {}
    meta = item.get("metadata")
    if isinstance(meta, Mapping):
        merged.update(meta)
    merged.update(_parse_obj(item.get("snippet")))
    merged.update(_parse_obj(item.get("body")))

    name = ""
    for source in (merged.get("name"), item.get("name"), merged.get("title")):
        if isinstance(source, str) and source.strip():
            name = source.strip()
            break
    description = ""
    for key in ("description", "summary", "overview"):
        text = merged.get(key)
        if isinstance(text, str) and text.strip() and not text.strip().startswith("{"):
            description = text.strip()[:4000]
            break

    image = ""
    for key in ("image", "image_url", "photo", "thumbnail"):
        raw = merged.get(key)
        if isinstance(raw, str):
            image = _http_url(raw)
            if image:
                break

    coords = lat_lon(merged)
    ordered = [key for key in _FIELD_ORDER if key in merged and key not in _SKIP]
    extras = sorted(
        key
        for key in merged
        if key not in _SKIP and key not in _FIELD_ORDER and _format_value(merged.get(key))
    )
    fields: list[dict[str, str]] = []
    for key in ordered + extras:
        if len(fields) >= 24:
            break
        if coords and key in _COORD_KEYS:
            continue
        text = _format_value(merged.get(key))
        if not text:
            continue
        field: dict[str, str] = {
            "label": _LABELS.get(key, key.replace("_", " ").capitalize()),
            "value": text,
        }
        if key in {"url", "website"}:
            href = _http_url(text)
            if href:
                field["href"] = href
        fields.append(field)

    doc_key = item.get("doc_key") if isinstance(item.get("doc_key"), str) else ""
    kind = item.get("type") if isinstance(item.get("type"), str) and item.get("type") else entity_type
    view: dict[str, Any] = {
        "name": name or "Place",
        "entity_type": kind or "Place",
        "description": description,
        "fields": fields,
    }
    if doc_key.strip():
        view["doc_key"] = doc_key.strip()
    if image:
        view["image"] = image
    if coords:
        view["lat"] = coords[0]
        view["lon"] = coords[1]
    return view


def _same(left: object, right: str) -> bool:
    return isinstance(left, str) and bool(right) and left.strip().casefold() == right.casefold()


def pick_item(items: list[dict[str, Any]], req: Mapping[str, str]) -> dict[str, Any] | None:
    """Prefer the row whose doc key, then city, then name matches the tile."""
    if not items:
        return None
    doc_key = req.get("doc_key") or ""
    city = req.get("city") or ""
    name = req.get("name") or ""
    for item in items:
        if _same(item.get("doc_key"), doc_key) or _same(item.get("source"), doc_key):
            return item
    for item in items:
        meta = item.get("metadata") if isinstance(item.get("metadata"), Mapping) else {}
        blob = _parse_obj(item.get("snippet"))
        if city and (_same(meta.get("city"), city) or _same(blob.get("city"), city) or _same(item.get("city"), city)):
            if not name or _same(item.get("name"), name) or _same(meta.get("name"), name) or _same(blob.get("name"), name):
                return item
    for item in items:
        meta = item.get("metadata") if isinstance(item.get("metadata"), Mapping) else {}
        blob = _parse_obj(item.get("snippet"))
        if _same(item.get("name"), name) or _same(meta.get("name"), name) or _same(blob.get("name"), name):
            return item
    return None


def _item_node_id(item: Mapping[str, Any]) -> str:
    for key in ("id", "node_id"):
        value = item.get(key)
        if is_node_token(value):
            return str(value).strip()
    return ""


async def _find_node_id(rt: Any, req: Mapping[str, str], target: DataTarget) -> str:
    name = req.get("name") or ""
    if not name:
        return ""
    entity = _find_type(req.get("entity_type") or "")
    wheres: list[dict[str, str]] = []
    if req.get("city"):
        wheres.append({"name": name, "city": req["city"]})
    wheres.append({"name": name})
    for where in wheres:
        try:
            found = await rt.data.find(
                {
                    "entity_type": entity,
                    "return": "rows",
                    "limit": 5,
                    "where": where,
                },
                target=target,
                rewind=False,
            )
        except ZeusClientError as exc:
            logger.warning("place.find failed entity=%s err=%s", entity, type(exc).__name__)
            return ""
        if not getattr(found, "ok", False):
            continue
        chosen = pick_item(_result_items(found), req)
        node_id = _item_node_id(chosen or {})
        if node_id:
            return node_id
    return ""


async def _get_item(rt: Any, node_id: str, target: DataTarget) -> dict[str, Any] | None:
    try:
        got = await rt.data.get(
            {"ids": [node_id], "include": ["body"]},
            target=target,
            rewind=False,
        )
    except ZeusClientError as exc:
        logger.warning("place.get failed err=%s", type(exc).__name__)
        return None
    if not getattr(got, "ok", False):
        return None
    items = _result_items(got)
    return items[0] if items else None


async def open_place(req: Mapping[str, str], rt: Any | None = None) -> dict[str, Any]:
    runtime = rt or get_runtime()
    entity = req.get("entity_type") or "Hotel"
    target = _target_for(runtime.config.target, entity)
    node_id = req.get("node_id") or ""
    via = "get"
    item = await _get_item(runtime, node_id, target) if node_id else None
    if item is None:
        via = "find"
        node_id = await _find_node_id(runtime, req, target)
        item = await _get_item(runtime, node_id, target) if node_id else None
    if item is None and _entity_key(entity) in {"", "hotel"}:
        alt_target = _target_for(runtime.config.target, "Landmark")
        if alt_target.collection != target.collection:
            alt_req = dict(req)
            alt_req["entity_type"] = "Landmark"
            node_id = await _find_node_id(runtime, alt_req, alt_target)
            item = await _get_item(runtime, node_id, alt_target) if node_id else None
            if item is not None:
                entity = "Landmark"
                target = alt_target
                via = "find"
    if item is None:
        logger.info(
            "place.open miss entity=%s collection=%s via=%s",
            _find_type(entity),
            target.collection,
            via,
        )
        raise PlaceError("Zeus could not open this place.", 404)
    logger.info(
        "place.open entity=%s collection=%s via=%s",
        _find_type(entity),
        target.collection,
        via,
    )
    return document_view(item, _find_type(entity))


def fetch_place(body: Mapping[str, Any] | None) -> dict[str, Any]:
    """Sync entry for the Flask route. Runs get on the app runtime loop."""
    req = clean_request(body)
    return run_coro(open_place(req), timeout=25)
