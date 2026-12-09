"""Phase 3 tests: honest fallbacks, dedicated demo environment, and source classification."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.config import Settings


def test_demo_mode_blocked_in_production():
    with pytest.raises(ValueError, match="DEMO_MODE cannot be enabled"):
        Settings(
            app_env="production",
            demo_mode=True,
            allowed_origins="https://aether.example.com",
            jwt_secret="x" * 32,
        )


def test_satellite_classifies_open_meteo_proxy_without_real_data_flag():
    from app.services import satellite

    fake_s5p = {
        "product_id": "s5p-id-1",
        "product_name": "S5P_L2__NO2____20261208T073000.nc",
        "fetched_at": "2026-12-08T07:30:00Z",
        "orbit": "45239",
        "source": "Copernicus Sentinel-5P TROPOMI",
    }

    class FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return [
                {
                    "latitude": 22.57,
                    "longitude": 88.36,
                    "current": {"pm2_5": 65.0, "nitrogen_dioxide": 32.0},
                }
            ]

    with patch.object(satellite, "search_copernicus_s5p_product", return_value=fake_s5p), \
         patch.object(satellite.requests, "get", return_value=FakeResp()), \
         patch.object(
             satellite,
             "get_settings",
             return_value=SimpleNamespace(
                 demo_mode=False,
                 open_meteo_airquality_base="https://air-quality-api.open-meteo.com/v1/air-quality",
             ),
         ):
        res = satellite.fetch_calibrated_satellite_grid("Kolkata")

    assert "real_data" not in res
    assert res["source_classification"] == "open_meteo_proxy"
    assert res["real_measurement"] is False
    assert res["orbit_metadata_live"] is True
    assert res["surface_proxy_live"] is True
    assert len(res["grid"]) == 1


def test_satellite_returns_unavailable_when_open_meteo_fails_in_non_demo():
    from app.services import satellite

    with patch.object(satellite, "search_copernicus_s5p_product", return_value=None), \
         patch.object(satellite.requests, "get", side_effect=RuntimeError("network down")), \
         patch.object(
             satellite,
             "get_settings",
             return_value=SimpleNamespace(
                 demo_mode=False,
                 open_meteo_airquality_base="https://air-quality-api.open-meteo.com/v1/air-quality",
             ),
         ):
        res = satellite.fetch_calibrated_satellite_grid("Kolkata")

    assert res["source_classification"] == "unavailable"
    assert res["grid"] == []
    assert res["surface_proxy_live"] is False


def test_satellite_returns_simulated_grid_only_in_demo_mode():
    from app.services import satellite

    with patch.object(satellite, "search_copernicus_s5p_product", return_value=None), \
         patch.object(satellite.requests, "get", side_effect=RuntimeError("network down")), \
         patch.object(
             satellite,
             "get_settings",
             return_value=SimpleNamespace(
                 demo_mode=True,
                 open_meteo_airquality_base="https://air-quality-api.open-meteo.com/v1/air-quality",
             ),
         ):
        res = satellite.fetch_calibrated_satellite_grid("Kolkata")

    assert res["source_classification"] == "simulated_satellite_grid"
    assert len(res["grid"]) == 64


def test_causal_mock_endpoint_disabled_outside_demo_mode(client):
    res = client.get("/api/causal-impact/mock/1")
    assert res.status_code == 404


def test_causal_city_history_returns_empty_without_resolved_actions(client):
    res = client.get("/api/causal-impact/city-history?city=Kolkata")
    assert res.status_code == 200
    assert res.json() == []


def test_causal_impact_returns_unavailable_when_insufficient_readings(client):
    res = client.get("/api/agents/causal-impact?ward_id=1")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "unavailable"
    assert body["source_classification"] == "unavailable"
    assert body["causal_estimate"] is None


def test_weather_current_returns_unavailable_when_empty(client):
    res = client.get("/api/weather/current?city=EmptyCity")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "unavailable"
    assert body["source_classification"] == "unavailable"
    assert body["temp_c"] is None
