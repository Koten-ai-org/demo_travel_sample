import json

from travel_planner.results_parser import extract_destinations, zeus_data_to_results


def test_extract_destinations_from_search_tool():
    trace = {
        "tool_calls": [
            {
                "name": "search",
                "result_json": {
                    "rows": [
                        {
                            "name": "Santorini",
                            "description": "Greek island with sunsets",
                            "image_url": "https://example.com/santorini.jpg",
                        },
                        {"title": "Santorini", "summary": "duplicate"},
                        {"city": "Lisbon", "brief": "Coastal capital"},
                    ]
                },
            }
        ]
    }
    results = extract_destinations(trace)
    assert len(results) == 2
    assert results[0]["name"] == "Santorini"
    assert results[0]["image"] == "https://example.com/santorini.jpg"
    assert results[1]["name"] == "Lisbon"


def test_extract_destinations_empty_trace():
    assert extract_destinations(None) == []
    assert extract_destinations({}) == []


def test_extract_destinations_from_v2_hops():
    trace = {
        "hops": [
            {
                "verb": "find",
                "result_json": {
                    "rows": [
                        {
                            "name": "Kyoto",
                            "description": "Temples and gardens",
                            "image": "https://example.com/kyoto.jpg",
                        }
                    ]
                },
            }
        ]
    }
    results = extract_destinations(trace)
    assert len(results) == 1
    assert results[0]["name"] == "Kyoto"
    assert results[0]["image"] == "https://example.com/kyoto.jpg"


def test_zeus_data_to_results_prefers_schema_filtered_rows():
    zeus_data = [
        {
            "id": "n_1",
            "name": "Santorini",
            "description": "Greek island with sunsets",
            "image_url": "https://example.com/santorini.jpg",
        },
        {"id": "n_2", "title": "Lisbon", "summary": "Coastal capital"},
        {"id": "n_3", "name": "Santorini", "description": "duplicate"},
    ]
    results = zeus_data_to_results(zeus_data)
    assert len(results) == 2
    assert results[0]["name"] == "Santorini"
    assert results[0]["image"] == "https://example.com/santorini.jpg"
    assert results[0]["node_id"] == "n_1"
    assert "entity_type" not in results[0]
    assert results[1]["name"] == "Lisbon"
    assert results[1]["node_id"] == "n_2"


def test_a_name_alone_is_not_a_hotel_and_a_landmark_key_is():
    from travel_planner.results_parser import infer_entity_type

    assert infer_entity_type({"name": "Eiffel Tower"}) == ""
    assert infer_entity_type({"doc_key": "landmark_21857", "name": "Théâtre Édouard VII"}) == "Landmark"
    assert infer_entity_type({"id": "hotel_26501", "name": "Shutters"}) == "Hotel"
    assert infer_entity_type({"type": "landmark", "name": "la Bastille"}) == "Landmark"


def test_zeus_data_to_results_empty_input():
    assert zeus_data_to_results(None) == []
    assert zeus_data_to_results([]) == []


def test_airportname_rows_become_cards():
    results = zeus_data_to_results(
        [
            {
                "entity_type": "Airport",
                "airportname": "San Francisco Intl",
                "faa": "SFO",
                "icao": "KSFO",
                "city": "San Francisco",
                "country": "United States",
            }
        ]
    )
    assert len(results) == 1
    assert results[0]["name"] == "San Francisco Intl"
    assert results[0]["city"] == "San Francisco"
    assert "FAA SFO" in results[0]["description"]
    assert results[0]["faa"] == "SFO"


def test_extract_destinations_from_pipeline_hotel_rows_binding():
    """Zeus pipeline `data.hotel_rows.rows` next to job_fingerprint is the live shape."""
    trace = {
        "hops": [
            {
                "name": "pipeline",
                "result_json": {
                    "data": {
                        "hotel_rows": {
                            "rows": [
                                {
                                    "name": "Kube Hotel",
                                    "city": "Paris",
                                    "country": "France",
                                    "description": "Stylish and atmospheric",
                                    "price": "€190-2,500",
                                }
                            ]
                        },
                        "job_fingerprint": {
                            "algorithm": "md5",
                            "canonical_bytes": 777,
                            "server_md5": "md5:deadbeef",
                        },
                        "meta": {"steps_executed": 4, "status": "ok"},
                        "status": "ok",
                    },
                    "decomposition": {"predicates": {"city": "Paris"}},
                    "summary": "Hotels in Paris.",
                    "turn_complete": True,
                },
            }
        ]
    }
    results = extract_destinations(trace)
    assert [r["name"] for r in results] == ["Kube Hotel"]
    assert results[0]["city"] == "Paris"
    assert results[0]["price"] == "€190-2,500"


def test_city_only_predicates_are_not_cards():
    results = zeus_data_to_results([{"city": "Paris"}])
    assert results == []


def test_extract_destinations_from_hop_snippet():
    trace = {
        "hops": [
            {
                "name": "pipeline",
                "snippet": json.dumps(
                    {
                        "status": "ok",
                        "rows": [
                            {
                                "airportname": "Los Angeles Intl",
                                "faa": "LAX",
                                "city": "Los Angeles",
                                "country": "United States",
                            }
                        ],
                    }
                ),
            }
        ]
    }
    results = extract_destinations(trace)
    assert len(results) == 1
    assert results[0]["name"] == "Los Angeles Intl"


def test_unwrap_json_blob_description_into_hotel_fields():
    """Travel-sample rows sometimes put the whole hotel doc in description as JSON."""
    hotel = {
        "address": "1-5 Passage Ruelle",
        "checkin": None,
        "checkout": None,
        "city": "Paris",
        "country": "France",
        "description": (
            "Stylish and atmospheric, the Kube Hotel exudes a high tech and luxurious decor."
        ),
        "directions": None,
        "name": "Kube Hotel",
        "price": "€190-2,500",
        "state": "Île-de-France",
        "title": "Paris/18th arrondissement",
        "type": "hotel",
        "url": "http://www.kubehotel-paris.com/en/page/kube-hotel-paris-18.1.html",
        "geo": {"lat": 48.886, "lon": 2.343},
    }
    zeus_data = [
        {
            "id": "hotel_kube",
            "name": "Kube Hotel",
            "description": json.dumps(hotel, ensure_ascii=False),
        }
    ]
    results = zeus_data_to_results(zeus_data)
    assert len(results) == 1
    card = results[0]
    assert card["name"] == "Kube Hotel"
    assert card["description"].startswith("Stylish and atmospheric")
    assert "{" not in card["description"]
    assert card["address"] == "1-5 Passage Ruelle"
    assert card["location"] == "1-5 Passage Ruelle"
    assert card["city"] == "Paris"
    assert card["state"] == "Île-de-France"
    assert card["country"] == "France"
    assert card["price"] == "€190-2,500"
    assert "kubehotel-paris.com" in card["url"]
    assert card["area"] == "Paris/18th arrondissement"
    assert card["lat"] == "48.886"
    assert card["lon"] == "2.343"


def test_unwrap_nested_dict_description():
    zeus_data = [
        {
            "description": {
                "name": "Hôtel de Crillon",
                "description": "Legendary hotel overlooking Place de la Concorde.",
                "address": "10, place de la Concorde",
                "city": "Paris",
                "country": "France",
                "price": "€€€€",
                "url": "http://www.hoteldecrillonparis.info",
            }
        }
    ]
    results = zeus_data_to_results(zeus_data)
    assert len(results) == 1
    assert results[0]["name"] == "Hôtel de Crillon"
    assert "Place de la Concorde" in results[0]["description"]
    assert results[0]["price"] == "€€€€"