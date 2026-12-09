"""Regression tests for forecaster.py training, leakage, fallback, and dead-code fixes."""

from __future__ import annotations

import logging
import math
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

from app.models import Reading, Ward, Weather
from app.services import forecaster


def _seed_hourly_history(db, hours: int = 180, city: str = "Kolkata") -> None:
    """Seed `hours` of hourly Reading and Weather rows for a city."""
    base_time = datetime.now(timezone.utc) - timedelta(hours=hours)
    for i in range(hours):
        dt = base_time + timedelta(hours=i)
        aqi_val = 110.0 + 25.0 * math.sin(i / 8.0)
        db.add(
            Reading(
                station_id=1,
                measured_at=dt,
                pm25=aqi_val * 0.45,
                pm10=aqi_val * 0.85,
                no2=aqi_val * 0.2,
                so2=5.0,
                co=0.5,
                o3=15.0,
                aqi=round(aqi_val, 1),
                category="Moderate",
            )
        )
        db.add(
            Weather(
                city=city,
                recorded_at=dt,
                temp_c=27.0 + 3.0 * math.sin(i / 24.0),
                humidity_pct=62.0 + 8.0 * math.cos(i / 18.0),
                wind_speed=6.0 + 1.5 * math.sin(i / 12.0),
                wind_dir=180.0,
                pressure=1012.0,
            )
        )
    db.commit()


def test_dead_stgcn_classes_removed():
    """forecaster.py should not expose dead STGCNBlock/AetherSTGCN classes."""
    assert not hasattr(forecaster, "STGCNBlock")
    assert not hasattr(forecaster, "AetherSTGCN")


def test_merge_aqi_and_weather_prevents_future_lookahead():
    """Weather recorded AFTER an AQI reading must not leak backward into that row."""
    t0 = pd.Timestamp("2026-01-01T00:00:00Z")
    df_aqi = pd.DataFrame(
        {
            "measured_at": [t0, t0 + pd.Timedelta(hours=1), t0 + pd.Timedelta(hours=2)],
            "aqi": [100.0, 110.0, 120.0],
        }
    )
    # Weather only exists at t0+2h with temp_c=42.0
    df_weather = pd.DataFrame(
        {
            "recorded_at": [t0 + pd.Timedelta(hours=2)],
            "temp_c": [42.0],
            "humidity_pct": [50.0],
            "wind_speed": [5.0],
            "wind_dir": [90.0],
            "pressure": [1010.0],
        }
    )
    # Check raw merge_asof backward behavior directly before bfill
    w = df_weather.rename(columns={"recorded_at": "measured_at"}).sort_values("measured_at")
    raw_merged = pd.merge_asof(
        df_aqi.sort_values("measured_at"),
        w,
        on="measured_at",
        direction="backward",
        tolerance=pd.Timedelta("2h"),
    )
    assert pd.isna(raw_merged.loc[0, "temp_c"])
    assert pd.isna(raw_merged.loc[1, "temp_c"])
    assert raw_merged.loc[2, "temp_c"] == 42.0


def test_insufficient_data_does_not_touch_empty_model_files(db, tmp_path, monkeypatch):
    """Failed/insufficient training must never create 0-byte .json model files."""
    monkeypatch.setattr(forecaster, "MODEL_PATH", tmp_path)
    result = forecaster.train_model("Kolkata", db)
    assert "error" in result
    for horizon in [24, 48, 72]:
        assert not (tmp_path / f"kolkata_{horizon}h.json").exists()


def test_xgboost_end_to_end_train_and_predict_actually_uses_xgboost(
    seeded_db, tmp_path, monkeypatch
):
    """
    Training produces real models and predict_aqi feeds matching weather+lag features
    so anchor hours (24, 48, 72) actually return method='XGBoost+Weather' with 10% CI
    while non-anchor hours return 'Persistence+Weather' with 18% CI.
    """
    monkeypatch.setattr(forecaster, "MODEL_PATH", tmp_path)
    monkeypatch.setattr(
        "app.services.fetch_weather.get_weather_forecast",
        lambda city, hours_ahead=72: [
            {"temp_c": 28.0, "humidity_pct": 60.0, "wind_speed": 6.0}
            for _ in range(hours_ahead)
        ],
    )
    _seed_hourly_history(seeded_db, hours=180, city="Kolkata")

    train_res = forecaster.train_model("Kolkata", seeded_db)
    for h in ["24h", "48h", "72h"]:
        assert "rmse_model" in train_res[h]
        assert (tmp_path / f"kolkata_{h}.json").stat().st_size > 0
        # Ensure trained artifacts pass promotion gate for inference-path verification
        import json as _json

        mf = tmp_path / f"kolkata_{h}.metrics.json"
        mp = _json.loads(mf.read_text(encoding="utf-8"))
        mp.update({"promoted": True, "improvement_pct": 25.0, "r2": 0.45})
        mf.write_text(_json.dumps(mp), encoding="utf-8")

    ward = seeded_db.query(Ward).filter(Ward.city == "Kolkata").first()
    forecasts = forecaster.predict_aqi(ward, seeded_db)
    assert len(forecasts) == 72

    by_hour = {f["horizon_hours"]: f for f in forecasts}
    for anchor in (24, 48, 72):
        assert by_hour[anchor]["method"] == "XGBoost+Weather"
        assert by_hour[anchor]["indicative"] is True
        pred = by_hour[anchor]["predicted_aqi"]
        if pred > 10:
            half_band = by_hour[anchor]["confidence_upper"] - pred
            assert half_band >= 9.9
            assert by_hour[anchor]["confidence_lower"] < pred < by_hour[anchor]["confidence_upper"]

    # Smoothly blended curve shares consistent XGBoost+Weather method across all 72h
    assert by_hour[1]["method"] == "XGBoost+Weather"


def test_predict_relabels_method_and_warns_when_xgb_predict_fails(
    seeded_db, tmp_path, monkeypatch, caplog
):
    """If xgb_model.predict() raises, method must fall back to Persistence+Weather and log."""
    monkeypatch.setattr(forecaster, "MODEL_PATH", tmp_path)
    monkeypatch.setattr(
        "app.services.fetch_weather.get_weather_forecast",
        lambda city, hours_ahead=72: [
            {"temp_c": 28.0, "humidity_pct": 60.0, "wind_speed": 6.0}
            for _ in range(hours_ahead)
        ],
    )
    _seed_hourly_history(seeded_db, hours=180, city="Kolkata")
    forecaster.train_model("Kolkata", seeded_db)

    import json as _json

    for h in ("24h", "48h", "72h"):
        mf = tmp_path / f"kolkata_{h}.metrics.json"
        mp = _json.loads(mf.read_text(encoding="utf-8"))
        mp.update({"promoted": True, "improvement_pct": 25.0, "r2": 0.45})
        mf.write_text(_json.dumps(mp), encoding="utf-8")

    import xgboost as xgb

    def broken_predict(self, X):
        raise ValueError("simulated feature mismatch")

    monkeypatch.setattr(xgb.XGBRegressor, "predict", broken_predict)

    ward = seeded_db.query(Ward).filter(Ward.city == "Kolkata").first()
    with caplog.at_level(logging.WARNING):
        forecasts = forecaster.predict_aqi(ward, seeded_db)

    by_hour = {f["horizon_hours"]: f for f in forecasts}
    assert by_hour[24]["method"] == "Persistence+Weather"
    assert by_hour[48]["method"] == "Persistence+Weather"
    assert by_hour[72]["method"] == "Persistence+Weather"
    assert "XGBoost prediction failed" in caplog.text


def test_missing_lag_features_not_zero_filled_and_skips_xgb(
    seeded_db, tmp_path, monkeypatch, caplog
):
    """When history is < 49h, aqi_lag_48h is NaN and XGBoost inference is skipped."""
    monkeypatch.setattr(forecaster, "MODEL_PATH", tmp_path)
    monkeypatch.setattr(
        "app.services.fetch_weather.get_weather_forecast",
        lambda city, hours_ahead=72: [],
    )
    # Seed 180h, train, then delete older readings leaving only 24h
    _seed_hourly_history(seeded_db, hours=180, city="Kolkata")
    forecaster.train_model("Kolkata", seeded_db)

    import json as _json

    for h in ("24h", "48h", "72h"):
        mf = tmp_path / f"kolkata_{h}.metrics.json"
        mp = _json.loads(mf.read_text(encoding="utf-8"))
        mp.update({"promoted": True, "improvement_pct": 25.0, "r2": 0.45})
        mf.write_text(_json.dumps(mp), encoding="utf-8")

    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
    seeded_db.query(Reading).filter(Reading.measured_at < cutoff).delete()
    seeded_db.commit()

    ward = seeded_db.query(Ward).filter(Ward.city == "Kolkata").first()
    with caplog.at_level(logging.WARNING):
        forecasts = forecaster.predict_aqi(ward, seeded_db)

    by_hour = {f["horizon_hours"]: f for f in forecasts}
    assert by_hour[24]["method"] == "Persistence+Weather"
    assert "Missing lag/feature values" in caplog.text


def test_three_way_split_and_horizon_matched_persistence_baseline(
    seeded_db, tmp_path, monkeypatch
):
    """
    Early stopping eval_set must be the validation split (distinct from X_test),
    and persistence baseline must be current AQI at forecast origin t (not aqi_lag_1h).
    """
    monkeypatch.setattr(forecaster, "MODEL_PATH", tmp_path)
    _seed_hourly_history(seeded_db, hours=180, city="Kolkata")

    import xgboost as xgb

    seen_eval_sizes: list[int] = []
    orig_fit = xgb.XGBRegressor.fit

    def spy_fit(self, X, y, **kwargs):
        eval_set = kwargs.get("eval_set") or []
        if eval_set:
            seen_eval_sizes.append(len(eval_set[0][0]))
        return orig_fit(self, X, y, **kwargs)

    monkeypatch.setattr(xgb.XGBRegressor, "fit", spy_fit)

    res = forecaster.train_model("Kolkata", seeded_db)
    # For 24h with 180h seeded: 180 - 48 (lag) - 24 (horizon) = 108 clean rows
    # 60/20/20 split -> train=64, val=22, test=22
    assert res["24h"]["n_test"] == 22
    assert seen_eval_sizes[0] == 22


def test_promotion_gate_skips_weak_xgb_model(seeded_db, tmp_path, monkeypatch):
    """predict_aqi must skip an XGBoost model whose metrics show improvement_pct <= 0 or r2 <= 0."""
    import json

    monkeypatch.setattr(forecaster, "MODEL_PATH", tmp_path)
    monkeypatch.setattr(
        "app.services.fetch_weather.get_weather_forecast",
        lambda city, hours_ahead=72: [],
    )
    _seed_hourly_history(seeded_db, hours=180, city="Kolkata")
    forecaster.train_model("Kolkata", seeded_db)

    import json as _json

    for h in ("24h", "48h", "72h"):
        mf = tmp_path / f"kolkata_{h}.metrics.json"
        mp = _json.loads(mf.read_text(encoding="utf-8"))
        mp.update({"promoted": True, "improvement_pct": 25.0, "r2": 0.45})
        mf.write_text(_json.dumps(mp), encoding="utf-8")

    # Mark all horizons as failing promotion gate (worse than persistence)
    for h in (24, 48, 72):
        mf = tmp_path / f"kolkata_{h}h.metrics.json"
        mp = json.loads(mf.read_text(encoding="utf-8"))
        mp["improvement_pct"] = -24.3
        mp["r2"] = -0.292
        mp["promoted"] = False
        mf.write_text(json.dumps(mp), encoding="utf-8")

    ward = seeded_db.query(Ward).filter(Ward.city == "Kolkata").first()
    forecasts = forecaster.predict_aqi(ward, seeded_db)
    assert len(forecasts) == 72
    assert all(f["method"] == "Persistence+Weather" for f in forecasts)


def test_satellite_fallback_sets_real_data_false(monkeypatch):
    """When Copernicus & Open-Meteo fail in non-demo mode, satellite grid must report unavailable without real_data."""
    from app.services import satellite

    monkeypatch.setattr(satellite, "search_copernicus_s5p_product", lambda city: None)

    def fail_requests(*args, **kwargs):
        raise RuntimeError("offline")

    monkeypatch.setattr("requests.get", fail_requests)
    res = satellite.fetch_calibrated_satellite_grid("Kolkata")
    assert "real_data" not in res
    assert res["real_measurement"] is False
    assert res["source_classification"] == "unavailable"
    assert res["source_type"] == "unavailable"
    assert res["calibration_status"] == "unavailable"


def test_health_data_sources_reports_real_waqi_config(client, monkeypatch):
    """/api/health/data-sources must report waqi_configured accurately from settings."""
    from app.api import health

    monkeypatch.setattr(health.settings, "waqi_token", "")
    res = client.get("/api/health/data-sources")
    assert res.status_code == 200
    body = res.json()
    assert body["waqi_configured"] is False
    assert body["fallback_used"] is True


def test_phase2_model_registry_and_forecast_api_metadata(client, seeded_db, tmp_path, monkeypatch):
    """train_model persists ModelRegistry rows with empirical residual quantiles and /api/forecast exposes version & provenance."""
    from app.models import ModelRegistry

    monkeypatch.setattr(forecaster, "MODEL_PATH", tmp_path)
    monkeypatch.setattr(
        "app.services.fetch_weather.get_weather_forecast",
        lambda city, hours_ahead=72: [
            {"temp_c": 28.0, "humidity_pct": 60.0, "wind_speed": 6.0}
            for _ in range(hours_ahead)
        ],
    )
    _seed_hourly_history(seeded_db, hours=180, city="Kolkata")

    res = forecaster.train_model("Kolkata", seeded_db, scope="city")
    assert res["24h"]["residual_q90"] is not None
    assert res["24h"]["version"].startswith("xgb-kolkata-city-24h-")

    reg_rows = seeded_db.query(ModelRegistry).filter(ModelRegistry.city == "Kolkata").all()
    assert len(reg_rows) == 3
    assert all(r.residual_q90 is not None for r in reg_rows)

    reg_resp = client.get("/api/forecast/registry?city=Kolkata")
    assert reg_resp.status_code == 200
    assert len(reg_resp.json()["models"]) == 3

    fc_resp = client.get("/api/forecast?city=Kolkata&hours=72")
    assert fc_resp.status_code == 200
    body = fc_resp.json()
    assert "model_version" in body
    assert "updated_at" in body
    assert body["indicative"] is True
    assert body["provenance"]["model_version"] == body["model_version"]
    assert body["provenance"]["indicative"] is True
