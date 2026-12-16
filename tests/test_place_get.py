"""Zeus get for a place tile. No live Zeus."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace

import pytest
from zeus_client.config.models import DataTarget

from travel_planner.place_get import (
    PlaceError,
    clean_request,
    document_view,
    is_node_token,
    open_place,
)


class _Result:
    def __init__(self, ok: bool, items: list[dict]) -> None:
        self.ok = ok
        self.status_code = 200 if ok else 400
        self.error = None
        self.body = {"result": {"items": items}}


class _Data:
    def __init__(self, get_item: dict | None, find_item: dict | None = None) -> None:
        self.gets: list[dict] = []
        self.finds: list[dict] = []
        self._get_item = get_item
        self._find_item = find_item or {
            "id": "n_hotel",
            "name": "Kube Hotel",
            "doc_key": "hotel_21679",
        }

    async def get(self, body, **kwargs):
        self.gets.append(dict(body))
        if body["ids"] == ["n_hotel"] and self._get_item is not None:
            return _Result(True, [self._get_item])
        return _Result(True, [])

    async def find(self, body, **kwargs):
        self.finds.append(dict(body))
        return _Result(True, [self._find_item])


def _runtime(data: _Data):
    return SimpleNamespace(
        data=data,
        config=SimpleNamespace(
            target=DataTarget(bucket="travel-sample", scope="inventory", collection="hotel")
        ),
    )


_GET_ITEM = {
    "id": "n_hotel",
    "type": "Hotel",
    "name": "Kube Hotel",
    "doc_key": "hotel_21679",
    "metadata": {"city": "Paris", "country": "France", "embeddings": [0.1, 0.2]},
    "snippet": json.dumps(
        {
            "name": "Kube Hotel",
            "description": "Stylish and atmospheric",
            "address": "1 Passage",
            "city": "Paris",
            "price": "€190",
            "url": "https://example.com/kube",
            "vacancy": True,
        }
    ),
}


def test_node_token_rejects_a_doc_key():
    assert is_node_token("n_abc")
    assert is_node_token("file::hotel_21679")
    assert not is_node_token("hotel_21679")
    assert not is_node_token("21679")


def test_clean_request_requires_an_identity():
    with pytest.raises(PlaceError) as raised:
        clean_request({})
    assert raised.value.status == 400
    cleaned = clean_request({"node_id": "hotel_1", "name": "Kube Hotel"})
    assert cleaned["node_id"] == ""
    assert cleaned["name"] == "Kube Hotel"


def test_document_view_uses_the_get_body_and_skips_embeddings():
    view = document_view(_GET_ITEM, "Hotel")
    assert view["name"] == "Kube Hotel"
    assert view["description"] == "Stylish and atmospheric"
    assert view["doc_key"] == "hotel_21679"
    labels = {field["label"]: field for field in view["fields"]}
    assert labels["City"]["value"] == "Paris"
    assert labels["Vacancy"]["value"] == "Yes"
    assert labels["Website"]["href"] == "https://example.com/kube"
    assert "Embeddings" not in labels
    blob = json.dumps(view)
    assert "0.1" not in blob


def test_document_view_returns_coordinates_without_a_text_row():
    snippet = json.loads(_GET_ITEM["snippet"])
    snippet["geo"] = {"lat": 48.886, "lon": 2.343, "accuracy": "ROOFTOP"}
    item = dict(_GET_ITEM)
    item["snippet"] = json.dumps(snippet)
    view = document_view(item, "Hotel")
    assert view["lat"] == 48.886
    assert view["lon"] == 2.343
    assert "Map" not in {field["label"] for field in view["fields"]}


def test_open_place_gets_a_node_id_without_find():
    data = _Data(_GET_ITEM)
    view = asyncio.run(
        open_place({"node_id": "n_hotel", "name": "Kube Hotel", "entity_type": "Hotel"}, _runtime(data))
    )
    assert view["name"] == "Kube Hotel"
    assert data.gets == [{"ids": ["n_hotel"], "include": ["body"]}]
    assert data.finds == []


def test_open_place_finds_then_gets_when_the_tile_has_only_a_name():
    data = _Data(_GET_ITEM)
    view = asyncio.run(
        open_place(
            {"name": "Kube Hotel", "entity_type": "Hotel", "city": "Paris", "doc_key": "hotel_21679"},
            _runtime(data),
        )
    )
    assert view["doc_key"] == "hotel_21679"
    assert data.finds[0]["where"] == {"name": "Kube Hotel", "city": "Paris"}
    assert data.gets[-1] == {"ids": ["n_hotel"], "include": ["body"]}


def test_open_place_tries_landmark_when_a_hotel_lookup_misses():
    class _Split(_Data):
        async def find(self, body, **kwargs):
            self.finds.append(dict(body))
            if body.get("entity_type") == "Landmark":
                return _Result(True, [{"id": "n_land", "name": "Eiffel Tower", "doc_key": "landmark_1"}])
            return _Result(True, [])

        async def get(self, body, **kwargs):
            self.gets.append(dict(body))
            if body.get("ids") == ["n_land"]:
                return _Result(True, [{
                    "id": "n_land",
                    "type": "Landmark",
                    "name": "Eiffel Tower",
                    "doc_key": "landmark_1",
                    "snippet": json.dumps({"name": "Eiffel Tower", "city": "Paris"}),
                }])
            return _Result(True, [])

    data = _Split(None)
    view = asyncio.run(open_place({"name": "Eiffel Tower", "entity_type": "Hotel"}, _runtime(data)))
    assert view["entity_type"] == "Landmark"
    assert [call["entity_type"] for call in data.finds] == ["Hotel", "Landmark"]


def test_open_place_does_not_use_a_different_name():
    data = _Data(_GET_ITEM, find_item={"id": "n_hotel", "name": "Other Hotel", "doc_key": "hotel_9"})
    with pytest.raises(PlaceError) as raised:
        asyncio.run(open_place({"name": "Not A Real Hotel Zzz", "entity_type": "Hotel"}, _runtime(data)))
    assert raised.value.status == 404
    assert data.gets == []


def test_open_place_miss_is_a_404():
    data = _Data(None, find_item={"id": "not-a-node", "name": "Nope"})
    with pytest.raises(PlaceError) as raised:
        asyncio.run(open_place({"name": "Nope", "entity_type": "Hotel"}, _runtime(data)))
    assert raised.value.status == 404
