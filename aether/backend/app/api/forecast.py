"""AETHER — Forecast endpoint (XGBoost baseline; canonical ST-GCN endpoint is in forecast_advanced.py)."""

from __future__ import annotations

import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Thread
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.auth import require_role
from app.database import SessionLocal, get_db
from app.models import Reading, Station, Ward
from app.services.attributor import get_current_aqi_for_ward
from app.services.forecaster import predict_aqi

router = APIRouter()

_training_jobs: dict[str, dict] = {}


def find_nearest_ward(
    lat: float, lon: float, db: Session, city: str = "Kolkata"
) -> Ward | None:
    wards = db.query(Ward).filter(Ward.city == city).all()
    if not wards:
        return None
    nearest = min(
        wards, key=lambda w: math.sqrt((w.lat - lat) ** 2 + (w.lon - lon) ** 2)
    )
    return nearest


@router.get("/forecast")
def get_forecast(
    lat: float = Query(22.5726, description="Latitude"),
    lon: float = Query(88.3639, description="Longitude"),
    hours: int = Query(72, ge=24, le=72),
    city: str = Query("Kolkata"),
    db: Session = Depends(get_db),
):
    """Get AQI forecast for a location (24h/48h/72h)."""
    ward = find_nearest_ward(lat, lon, db, city)
    if not ward:
        raise HTTPException(status_code=404, detail="No wards found for this city")

    current_aqi = get_current_aqi_for_ward(ward, db)
    forecasts = predict_aqi(ward, db)

    # Filter to requested horizon
    filtered = [f for f in forecasts if f["horizon_hours"] <= hours]
    completeness = filtered[0].get("data_completeness", 1.0) if filtered else 0.0
    has_xgb = any(f.get("method") == "XGBoost+Weather" for f in filtered)
    method = "XGBoost+Weather" if has_xgb else (filtered[0].get("method", "Persistence+Weather") if filtered else "Unavailable")
    model_version = filtered[0].get("model_version", "persistence-weather-v1") if filtered else "unavailable"
    updated_at = filtered[0].get("updated_at") if filtered else datetime.now(timezone.utc).isoformat()
    val_metrics = get_model_metrics(city=city).get("horizons", [])

    return {
        "ward_id": ward.id,
        "ward_name": ward.name,
        "ward_no": ward.ward_no,
        "lat": lat,
        "lon": lon,
        "current_aqi": current_aqi,
        "data_completeness": completeness,
        "model_version": model_version,
        "updated_at": updated_at,
        "indicative": True,
        "validation_metrics": val_metrics,
        "provenance": {
            "source_type": "modelled",
            "source_label": method,
            "model_version": model_version,
            "updated_at": updated_at,
            "indicative": True,
            "data_completeness": completeness,
            "low_confidence": completeness < 0.7,
        },
        "forecasts": filtered,
    }


@router.post("/forecast/train")
def trigger_training(
    city: str = Query("Kolkata"),
    db: Session = Depends(get_db),
    _user: dict = Depends(require_role("commissioner", "field_officer")),
):
    """Queue XGBoost model training for a city and return a job id for polling."""
    job_id = str(uuid4())
    created_at = datetime.now(timezone.utc).isoformat()
    _training_jobs[job_id] = {
        "job_id": job_id,
        "city": city,
        "status": "queued",
        "message": "Training queued",
        "created_at": created_at,
        "updated_at": created_at,
        "results": None,
    }

    def run_training() -> None:
        from app.main import app

        is_test_session = get_db in app.dependency_overrides
        if is_test_session:
            session = next(app.dependency_overrides[get_db]())
        else:
            session = SessionLocal()
        try:
            job = _training_jobs[job_id]
            job["status"] = "running"
            job["message"] = "Training in progress"
            job["updated_at"] = datetime.now(timezone.utc).isoformat()

            from app.services.forecaster import train_model

            results = train_model(city, session)
            job["status"] = "completed"
            job["message"] = "Training completed"
            job["results"] = results
            job["updated_at"] = datetime.now(timezone.utc).isoformat()
        except Exception as exc:  # pragma: no cover - defensive path
            job = _training_jobs[job_id]
            job["status"] = "failed"
            job["message"] = str(exc)
            job["updated_at"] = datetime.now(timezone.utc).isoformat()
        finally:
            if not is_test_session:
                session.close()

    Thread(target=run_training, daemon=True).start()
    return {
        "city": city,
        "job_id": job_id,
        "status": "queued",
        "message": "Training queued",
        "created_at": created_at,
    }


@router.get("/forecast/train/{job_id}")
def get_training_job(job_id: str):
    """Return the current state of a training job."""
    job = _training_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Training job not found")
    return job


@router.get("/forecast/registry")
def get_model_registry(
    city: str = Query("Kolkata"),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
):
    """Return registered forecast model versions, promotion status, and held-out metrics."""
    from app.models import ModelRegistry

    rows = (
        db.query(ModelRegistry)
        .filter(ModelRegistry.city == city)
        .order_by(ModelRegistry.id.desc())
        .limit(limit)
        .all()
    )
    return {
        "city": city,
        "models": [
            {
                "id": r.id,
                "city": r.city,
                "scope": r.scope,
                "horizon_hours": r.horizon_hours,
                "version": r.version,
                "model_name": r.model_name,
                "n_train": r.n_train,
                "n_val": r.n_val,
                "n_test": r.n_test,
                "rmse_model": r.rmse_model,
                "rmse_baseline": r.rmse_baseline,
                "mae": r.mae,
                "r2": r.r2,
                "improvement_pct": r.improvement_pct,
                "residual_q10": r.residual_q10,
                "residual_q50": r.residual_q50,
                "residual_q90": r.residual_q90,
                "data_completeness": r.data_completeness,
                "promoted": r.promoted,
                "rejection_reason": r.rejection_reason,
                "artifact_filename": r.artifact_filename,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.get("/forecast/metrics")
def get_model_metrics(city: str = Query("Kolkata")):
    """Return real held-out validation metrics persisted by train_model (no fabricated formulas)."""
    models_dir = Path(__file__).resolve().parents[2] / "models"
    city_slug = city.lower().strip()
    horizons = []

    for h in ("24h", "48h", "72h"):
        metrics_path = models_dir / f"{city_slug}_{h}.metrics.json"
        if not metrics_path.exists():
            continue
        try:
            mp = json.loads(metrics_path.read_text(encoding="utf-8"))
            if mp.get("status") != "trained" or mp.get("rmse_model") is None:
                continue
            horizons.append({
                "horizon": h,
                "xgboost_rmse": mp.get("rmse_model"),
                "xgboost_mae": mp.get("mae"),
                "persistence_rmse": mp.get("rmse_baseline"),
                "improvement_pct": mp.get("improvement_pct"),
                "r2": mp.get("r2"),
                "n_test": mp.get("n_test"),
                "status": "Trained Artifact",
            })
        except Exception:
            continue

    return {
        "city": city,
        "horizons": horizons,
    }


@router.get("/forecast/backtest")
def get_forecast_backtest(
    city: str = Query("Kolkata"),
    hours: int = Query(24, ge=6, le=72),
    db: Session = Depends(get_db),
):
    """Return rolling-origin persistence vs weather-adjusted backtest on real DB readings."""
    from app.services.forecaster import _weather_adjusted_persistence

    stations = db.query(Station).filter(Station.city == city).all()
    station_ids = [s.id for s in stations]
    readings = []
    if station_ids:
        readings = (
            db.query(Reading)
            .filter(Reading.station_id.in_(station_ids), Reading.aqi.isnot(None))
            .order_by(Reading.measured_at.desc())
            .limit((hours + 6) * max(1, len(station_ids)))
            .all()
        )

    hourly_buckets: dict[datetime, list[float]] = {}
    for r in reversed(readings):
        if r.measured_at and r.aqi is not None:
            bucket = r.measured_at.replace(minute=0, second=0, microsecond=0)
            hourly_buckets.setdefault(bucket, []).append(float(r.aqi))

    ordered = sorted(hourly_buckets.items(), key=lambda kv: kv[0])
    if len(ordered) < 6:
        return {
            "city": city,
            "hours": 0,
            "status": "insufficient_data",
            "rmse": None,
            "mae": None,
            "points": [],
        }

    points: list[dict[str, str | float]] = []
    # Rolling 1-hour-ahead origin evaluation on observed hourly means
    for idx in range(1, len(ordered)):
        prev_t, prev_vals = ordered[idx - 1]
        cur_t, cur_vals = ordered[idx]
        origin_aqi = sum(prev_vals) / len(prev_vals)
        actual = round(sum(cur_vals) / len(cur_vals), 1)
        predicted = round(
            _weather_adjusted_persistence(origin_aqi, 1, 28.0, 60.0, 6.0, cur_t),
            1,
        )
        points.append({
            "label": cur_t.strftime("%H:00"),
            "actual_aqi": actual,
            "predicted_aqi": predicted,
            "abs_error": round(abs(predicted - actual), 1),
        })

    points = points[-hours:]
    rmse = round(math.sqrt(sum((float(p["predicted_aqi"]) - float(p["actual_aqi"])) ** 2 for p in points) / max(1, len(points))), 2)
    mae = round(sum(float(p["abs_error"]) for p in points) / max(1, len(points)), 2)

    return {
        "city": city,
        "hours": len(points),
        "status": "ok",
        "rmse": rmse,
        "mae": mae,
        "points": points,
    }
