"""
AETHER — XGBoost & Weather-Adjusted Persistence AQI Forecasting Engine
Predicts AQI 24h, 48h, 72h ahead for any ward using lagged AQI + weather features.
Falls back to weather-adjusted persistence when trained XGBoost models or complete
lag features are unavailable.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from app.models import Forecast, ModelRegistry, Reading, Station, Ward, Weather

logger = logging.getLogger(__name__)


MODEL_PATH = Path(__file__).parent.parent.parent / "models"
MODEL_PATH.mkdir(exist_ok=True)


AQI_CATEGORIES = [
    (0, 50, "Good"),
    (51, 100, "Satisfactory"),
    (101, 200, "Moderate"),
    (201, 300, "Poor"),
    (301, 400, "Very Poor"),
    (401, 500, "Severe"),
]


def aqi_to_category(aqi: float) -> str:
    for lo, hi, cat in AQI_CATEGORIES:
        if lo <= aqi <= hi:
            return cat
    return "Severe"


def _get_station_history(
    city: str,
    hours: int,
    db: Session,
    station_id: int | None = None,
) -> pd.DataFrame:
    """Pull historical readings for all stations in a city (or a single station)."""
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    if station_id is not None:
        station_ids = [station_id]
    else:
        stations = db.query(Station).filter(Station.city == city, Station.active).all()
        station_ids = [s.id for s in stations]

    if not station_ids:
        return pd.DataFrame()

    rows = (
        db.query(Reading)
        .filter(
            Reading.station_id.in_(station_ids),
            Reading.measured_at >= since,
        )
        .order_by(Reading.measured_at.asc())
        .all()
    )

    if not rows:
        return pd.DataFrame()

    data = [
        {
            "measured_at": r.measured_at,
            "aqi": r.aqi or 0,
            "pm25": r.pm25 or 0,
            "pm10": r.pm10 or 0,
        }
        for r in rows
        if r.aqi
    ]

    if not data:
        return pd.DataFrame()

    df = pd.DataFrame(data)
    df["measured_at"] = pd.to_datetime(df["measured_at"])
    df = df.set_index("measured_at").resample("1h").mean().reset_index()
    missing_mask = df["aqi"].isna().astype(float)
    real_hours = int(df["aqi"].notna().sum())
    total_hours = max(1, len(df))
    completeness = round(real_hours / total_hours, 3)
    df["rolling_missing_frac_24h"] = missing_mask.rolling(24, min_periods=1).mean()
    df = df.ffill().bfill()
    df.attrs["data_completeness"] = completeness
    return df


def _get_weather_history(city: str, hours: int, db: Session) -> pd.DataFrame:
    """Pull observed weather history (<= now UTC) for a city."""
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    since = now_utc - timedelta(hours=hours)
    rows = (
        db.query(Weather)
        .filter(
            Weather.city == city,
            Weather.is_forecast.is_(False),
            Weather.recorded_at >= since,
            Weather.recorded_at <= now_utc,
        )
        .order_by(Weather.recorded_at.asc())
        .all()
    )

    if not rows:
        return pd.DataFrame()

    data = [
        {
            "recorded_at": r.recorded_at,
            "temp_c": float(r.temp_c) if r.temp_c is not None else float("nan"),
            "humidity_pct": float(r.humidity_pct) if r.humidity_pct is not None else float("nan"),
            "wind_speed": float(r.wind_speed) if r.wind_speed is not None else float("nan"),
            "wind_dir": float(r.wind_dir) if r.wind_dir is not None else float("nan"),
            "pressure": float(r.pressure) if r.pressure is not None else float("nan"),
        }
        for r in rows
    ]

    df = pd.DataFrame(data)
    df["recorded_at"] = pd.to_datetime(df["recorded_at"])
    df = df.set_index("recorded_at").resample("1h").mean().reset_index()
    df.attrs["weather_imputed"] = bool(df[["temp_c", "humidity_pct", "wind_speed"]].isna().any().any())
    return df


WEATHER_FEATURE_COLS = ["temp_c", "humidity_pct", "wind_speed", "wind_dir", "pressure"]


def _merge_aqi_and_weather(df_aqi: pd.DataFrame, df_weather: pd.DataFrame) -> pd.DataFrame:
    """
    Merge hourly AQI readings with past-only weather observations (backward asof
    with 2h tolerance) so future weather never leaks into training or inference features.
    """
    if df_aqi.empty:
        return df_aqi.copy()

    if not df_weather.empty:
        w = df_weather.rename(columns={"recorded_at": "measured_at"}).sort_values("measured_at")
        merged = pd.merge_asof(
            df_aqi.sort_values("measured_at"),
            w,
            on="measured_at",
            direction="backward",
            tolerance=pd.Timedelta("2h"),
        )
        for col in WEATHER_FEATURE_COLS:
            if col not in merged.columns:
                merged[col] = np.nan
            merged[col] = merged[col].ffill().bfill().fillna(0.0)
    else:
        merged = df_aqi.copy()
        for col in WEATHER_FEATURE_COLS:
            merged[col] = 0.0

    # Preserve DataFrame attrs (e.g. data_completeness) lost across merge_asof
    merged.attrs.update(df_aqi.attrs)
    return merged


def _engineer_features(df: pd.DataFrame) -> pd.DataFrame:
    """Create feature matrix from hourly AQI + weather data without zero-filling missing lags."""
    df = df.copy()
    df["hour"] = df["measured_at"].dt.hour if "measured_at" in df.columns else 0
    df["month"] = df["measured_at"].dt.month if "measured_at" in df.columns else 1
    df["day_of_week"] = (
        df["measured_at"].dt.dayofweek if "measured_at" in df.columns else 0
    )
    df["is_weekend"] = (df["day_of_week"] >= 5).astype(int)
    df["is_rush_hour"] = (
        ((df["hour"] >= 7) & (df["hour"] <= 10))
        | ((df["hour"] >= 17) & (df["hour"] <= 20))
    ).astype(int)
    df["is_winter"] = df["month"].isin([11, 12, 1, 2]).astype(int)
    df["is_festival_window"] = df["month"].isin([10, 11]).astype(int)
    df["hour_sin"] = np.sin(2 * np.pi * df["hour"] / 24.0)
    df["hour_cos"] = np.cos(2 * np.pi * df["hour"] / 24.0)
    doy = df["measured_at"].dt.dayofyear if "measured_at" in df.columns else 1
    df["day_of_year_sin"] = np.sin(2 * np.pi * doy / 365.25)
    df["day_of_year_cos"] = np.cos(2 * np.pi * doy / 365.25)
    if "rolling_missing_frac_24h" not in df.columns:
        df["rolling_missing_frac_24h"] = 0.0

    # Lagged AQI features (keep NaN when history is insufficient)
    for lag in [1, 6, 12, 24, 48]:
        col = f"aqi_lag_{lag}h"
        df[col] = df["aqi"].shift(lag)

    # Rolling statistics, momentum & dispersion proxies
    df["aqi_mean_6h"] = df["aqi"].rolling(6, min_periods=1).mean()
    df["aqi_std_6h"] = df["aqi"].rolling(6, min_periods=1).std().fillna(0)
    df["aqi_mean_24h"] = df["aqi"].rolling(24, min_periods=1).mean()
    df["aqi_std_24h"] = df["aqi"].rolling(24, min_periods=1).std().fillna(0)
    df["aqi_ema_12h"] = df["aqi"].ewm(span=12, adjust=False).mean()
    df["aqi_delta_1h"] = df["aqi"] - df["aqi_lag_1h"]
    df["aqi_delta_6h"] = df["aqi"] - df["aqi_lag_6h"]
    df["aqi_delta_24h"] = df["aqi"] - df["aqi_lag_24h"]
    df["aqi_volatility_6h"] = df["aqi_std_6h"] / (df["aqi_mean_6h"] + 1.0)

    if "pm25" in df.columns and "pm10" in df.columns:
        df["pm_ratio"] = (df["pm25"].fillna(0) / (df["pm10"].fillna(0) + 1.0)).clip(0.0, 2.0)
    else:
        df["pm_ratio"] = 0.5

    if "wind_speed" in df.columns and "humidity_pct" in df.columns:
        ws = df["wind_speed"].fillna(0.0)
        hum = df["humidity_pct"].fillna(50.0).clip(lower=0.0)
        df["ventilation_proxy"] = ws / (hum + 10.0)
        df["is_stagnant"] = (ws < 2.0).astype(int)
    else:
        df["ventilation_proxy"] = 0.0
        df["is_stagnant"] = 0

    # Wind direction as sin/cos (cyclical encoding)
    if "wind_dir" in df.columns:
        wind_dir_vals = df["wind_dir"].fillna(0)
        df["wind_dir_sin"] = np.sin(np.radians(wind_dir_vals))
        df["wind_dir_cos"] = np.cos(np.radians(wind_dir_vals))

    return df


def _write_model_metrics(city: str, horizon: int, payload: dict) -> None:
    """Persist model metrics as JSON so the admin UI can display training status and outcomes."""
    try:
        import json

        metrics_file = MODEL_PATH / f"{city.lower()}_{horizon}h.metrics.json"
        metrics_payload = {
            "city": city,
            "horizon": f"{horizon}h",
            "status": payload.get("status", "unknown"),
            "message": payload.get("message", ""),
            "model_file": payload.get("model_file"),
            "saved_at": datetime.now(timezone.utc).isoformat(),
        }
        metrics_payload.update(payload)
        with open(metrics_file, "w", encoding="utf-8") as mf:
            json.dump(metrics_payload, mf, indent=2)
    except Exception as exc:
        logger.warning(
            "Could not write model metrics file for %s %sh: %s", city, horizon, exc
        )


def train_model(
    city: str,
    db: Session,
    scope: str = "city",
    scope_id: int | None = None,
) -> dict:
    """Train XGBoost model for a city/station scope, register in ModelRegistry, and gate promotion."""
    try:
        import xgboost as xgb
        from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
    except ImportError:
        results: dict[str, Any] = {}
        for horizon in [24, 48, 72]:
            results[f"{horizon}h"] = {
                "error": "xgboost not installed",
            }
            _write_model_metrics(
                city,
                horizon,
                {
                    "status": "dependency_missing",
                    "message": "xgboost not installed",
                    "model_file": None,
                },
            )
        return {"error": "xgboost not installed", **results}

    logger.info(f"Training XGBoost model for {city}...")

    # Pull 90 days of history
    station_filter_id = scope_id if scope == "station" else None
    df_aqi = _get_station_history(city, hours=90 * 24, db=db, station_id=station_filter_id)
    df_weather = _get_weather_history(city, hours=90 * 24, db=db)

    if df_aqi.empty or len(df_aqi) < 48:
        results = {}
        for horizon in [24, 48, 72]:
            results[f"{horizon}h"] = {
                "error": f"Insufficient data for {city} (need 48+ hours)",
            }
            _write_model_metrics(
                city,
                horizon,
                {
                    "status": "insufficient_data",
                    "message": f"Insufficient data for {city} (need 48+ hours)",
                    "model_file": None,
                },
            )
        return {"error": f"Insufficient data for {city} (need 48+ hours)", **results}

    # Merge AQI + weather (backward-only, 2h tolerance — no lookahead)
    df = _merge_aqi_and_weather(df_aqi, df_weather)

    df = _engineer_features(df)

    feature_cols = [
        c for c in df.columns if c not in ["measured_at", "aqi", "pm25", "pm10"]
    ]

    results = {}
    for horizon in [24, 48, 72]:
        target_col = f"aqi_target_{horizon}h"
        df[target_col] = df["aqi"].shift(-horizon)
        df_clean = df.dropna(subset=[target_col] + feature_cols)

        if len(df_clean) < 20:
            results[f"{horizon}h"] = {"error": "insufficient data"}
            _write_model_metrics(
                city,
                horizon,
                {
                    "status": "insufficient_data",
                    "message": "not enough training rows for a reliable split",
                    "model_file": None,
                },
            )
            continue

        try:
            # Time-based 3-way split: 60% train / 20% val (early stopping) / 20% held-out test
            n_rows = len(df_clean)
            train_end = max(1, int(n_rows * 0.6))
            val_end = max(train_end + 1, int(n_rows * 0.8))
            if val_end >= n_rows:
                val_end = n_rows - 1
                train_end = max(1, val_end - max(1, int(n_rows * 0.2)))

            X_train = df_clean[feature_cols].iloc[:train_end]
            y_train = df_clean[target_col].iloc[:train_end]
            X_val = df_clean[feature_cols].iloc[train_end:val_end]
            y_val = df_clean[target_col].iloc[train_end:val_end]
            X_test = df_clean[feature_cols].iloc[val_end:]
            y_test = df_clean[target_col].iloc[val_end:]

            model = xgb.XGBRegressor(
                n_estimators=350,
                learning_rate=0.04,
                max_depth=5,
                min_child_weight=3,
                subsample=0.8,
                colsample_bytree=0.8,
                reg_alpha=0.5,
                reg_lambda=2.0,
                random_state=42,
                early_stopping_rounds=25,
                eval_metric="rmse",
            )
            model.fit(
                X_train,
                y_train,
                eval_set=[(X_val, y_val)],
                verbose=False,
            )

            preds = model.predict(X_test)
            preds = np.clip(preds, 0, 500)

            # Persistence baseline & empirical residual quantiles
            persistence_preds = df_clean["aqi"].iloc[val_end:].values
            rmse_model = math.sqrt(mean_squared_error(y_test, preds))
            rmse_baseline = math.sqrt(mean_squared_error(y_test, persistence_preds))
            mae = mean_absolute_error(y_test, preds)
            r2 = r2_score(y_test, preds)
            abs_residuals = np.abs(np.asarray(y_test) - np.asarray(preds))
            res_q10 = round(float(np.quantile(abs_residuals, 0.10)), 2)
            res_q50 = round(float(np.quantile(abs_residuals, 0.50)), 2)
            res_q90 = round(float(np.quantile(abs_residuals, 0.90)), 2)

            improvement_pct = None
            if rmse_baseline not in (None, 0):
                improvement_pct = round((1 - rmse_model / rmse_baseline) * 100, 1)
            promoted = bool(
                improvement_pct is not None and improvement_pct > 0 and r2 is not None and r2 > 0
            )
            rejection_reason = None
            if not promoted:
                rejection_reason = (
                    f"Rejected vs persistence baseline (improvement={improvement_pct}%, r2={round(r2, 3)})"
                )

            # Save model
            model_file = MODEL_PATH / f"{city.lower()}_{horizon}h.json"
            model.save_model(str(model_file))

            # Top normalized feature importances for explainability
            top_features: dict[str, float] = {}
            try:
                imps = model.feature_importances_
                total_imp = float(np.sum(imps)) or 1.0
                pairs = sorted(
                    zip(feature_cols, imps), key=lambda p: float(p[1]), reverse=True
                )[:6]
                top_features = {
                    k: round((float(v) / total_imp) * 100.0, 1) for k, v in pairs
                }
            except Exception:
                top_features = {}

            version_str = f"xgb-{city.lower()}-{scope}-{horizon}h-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"
            completeness_val = float(df_aqi.attrs.get("data_completeness", 0.0))
            win_start = pd.to_datetime(df_clean["measured_at"].iloc[0]).to_pydatetime().replace(tzinfo=None)
            win_end = pd.to_datetime(df_clean["measured_at"].iloc[-1]).to_pydatetime().replace(tzinfo=None)

            import json as _json_reg

            try:
                reg_row = ModelRegistry(
                    city=city,
                    scope=scope,
                    scope_id=scope_id,
                    horizon_hours=horizon,
                    version=version_str,
                    model_name="XGBoost+Weather",
                    train_window_start=win_start,
                    train_window_end=win_end,
                    n_train=len(X_train),
                    n_val=len(X_val),
                    n_test=len(y_test),
                    rmse_model=round(rmse_model, 2),
                    rmse_baseline=round(rmse_baseline, 2),
                    mae=round(mae, 2),
                    r2=round(r2, 3),
                    improvement_pct=improvement_pct,
                    residual_q10=res_q10,
                    residual_q50=res_q50,
                    residual_q90=res_q90,
                    weather_inputs_json=_json_reg.dumps(WEATHER_FEATURE_COLS),
                    data_completeness=completeness_val,
                    promoted=promoted,
                    rejection_reason=rejection_reason,
                    artifact_filename=model_file.name,
                )
                db.add(reg_row)
                db.commit()
            except Exception as reg_exc:
                db.rollback()
                logger.warning("Could not persist ModelRegistry row: %s", reg_exc)

            results[f"{horizon}h"] = {
                "version": version_str,
                "scope": scope,
                "rmse_model": round(rmse_model, 2),
                "rmse_baseline": round(rmse_baseline, 2),
                "improvement_pct": improvement_pct,
                "mae": round(mae, 2),
                "r2": round(r2, 3),
                "residual_q10": res_q10,
                "residual_q50": res_q50,
                "residual_q90": res_q90,
                "data_completeness": completeness_val,
                "n_test": len(y_test),
                "promoted": promoted,
                "rejection_reason": rejection_reason,
                "model_saved": str(model_file),
            }
            logger.info(
                f"  {city} {horizon}h: RMSE={rmse_model:.1f} (baseline={rmse_baseline:.1f}, promoted={promoted})"
            )
            _write_model_metrics(
                city,
                horizon,
                {
                    "status": "trained",
                    "version": version_str,
                    "scope": scope,
                    "message": "model trained and saved",
                    "rmse_model": round(rmse_model, 2),
                    "rmse_baseline": round(rmse_baseline, 2),
                    "improvement_pct": improvement_pct,
                    "mae": round(mae, 2),
                    "r2": round(r2, 3),
                    "residual_q10": res_q10,
                    "residual_q50": res_q50,
                    "residual_q90": res_q90,
                    "data_completeness": completeness_val,
                    "n_test": len(y_test),
                    "promoted": promoted,
                    "rejection_reason": rejection_reason,
                    "top_features": top_features,
                    "model_file": str(model_file),
                },
            )
        except Exception as exc:
            logger.exception("Training failed for %s %sh", city, horizon)
            results[f"{horizon}h"] = {"error": str(exc)}
            _write_model_metrics(
                city,
                horizon,
                {
                    "status": "training_failed",
                    "message": str(exc),
                    "model_file": None,
                },
            )

    return results


def predict_aqi(ward: Ward, db: Session) -> list[dict]:
    """
    Generate hourly AQI forecast for the next 72 hours for a ward.

    Method (in priority order):
    1. XGBoost trained model — if model file exists for this city
    2. Feature-informed persistence — uses real Open-Meteo weather forecast
       + lagged AQI history to produce a credible hourly trajectory.

    Returns 72 dicts, one per forecast hour, with:
      - forecast_for (ISO timestamp)
      - horizon_hours (1..72)
      - predicted_aqi
      - predicted_category
      - confidence_lower / confidence_upper (±10% for trained, ±18% for persistence)
      - method ("XGBoost+Weather" or "Persistence+Weather")
    """

    from app.services.attributor import get_current_aqi_for_ward
    from app.services.fetch_weather import get_weather_forecast

    now = datetime.now(timezone.utc)
    city = ward.city

    # ── 1. Gather current AQI baseline ─────────────────────────────────────
    current_aqi = get_current_aqi_for_ward(ward, db)
    if current_aqi is None or current_aqi <= 0:
        current_aqi = 150.0  # neutral default if DB has no readings yet

    # ── 2. Pull 72h Open-Meteo weather forecast (free, no key, always real) ─
    weather_fc: list[dict] = []
    try:
        weather_fc = get_weather_forecast(city, hours_ahead=72)
    except Exception as e:
        logger.warning(f"Weather forecast fetch failed: {e}. Using constant weather.")

    # Build a lookup: hour_offset -> weather dict
    weather_by_hour: dict[int, dict] = {}
    if weather_fc:
        for i, w in enumerate(weather_fc[:72]):
            weather_by_hour[i] = w

    # ── 3. Check for trained & promoted XGBoost models ─────────────────────
    import json as _json_gate

    xgb_models: dict[int, Any] = {}
    for horizon in [24, 48, 72]:
        model_file = MODEL_PATH / f"{city.lower()}_{horizon}h.json"
        metrics_file = MODEL_PATH / f"{city.lower()}_{horizon}h.metrics.json"
        if model_file.exists() and model_file.stat().st_size > 0:
            # Promotion gate: if metrics exist, refuse models worse than persistence (improvement <= 0 or r2 <= 0)
            if metrics_file.exists():
                try:
                    mp = _json_gate.loads(metrics_file.read_text(encoding="utf-8"))
                    imp = mp.get("improvement_pct")
                    r2_val = mp.get("r2")
                    if mp.get("promoted") is False or (imp is not None and imp <= 0) or (r2_val is not None and r2_val <= 0):
                        logger.info(
                            "Skipping %s %sh XGBoost model (failed promotion gate: improvement=%s, r2=%s).",
                            city,
                            horizon,
                            imp,
                            r2_val,
                        )
                        continue
                except Exception:
                    pass
            try:
                import xgboost as xgb

                m = xgb.XGBRegressor()
                m.load_model(str(model_file))
                xgb_models[horizon] = m
            except Exception as e:
                logger.warning(f"XGBoost load failed for {city} {horizon}h: {e}")

    # ── 4. Pull recent AQI + weather history for lag & weather features ──────
    df_hist = _get_station_history(city, hours=120, db=db)
    df_weather_hist = _get_weather_history(city, hours=120, db=db)
    last_row: pd.DataFrame | None = None
    missing_lag_features = False
    if not df_hist.empty:
        df_hist = _merge_aqi_and_weather(df_hist, df_weather_hist)
        df_hist = _engineer_features(df_hist)
        feature_cols = [
            c
            for c in df_hist.columns
            if c not in ["measured_at", "aqi", "pm25", "pm10"]
            and not c.startswith("aqi_target")
        ]
        candidate_row = df_hist[feature_cols].iloc[-1:]
        if candidate_row.isna().any().any():
            missing_lag_features = True
            logger.warning(
                "Missing lag/feature values for %s on latest row; skipping XGBoost inference.",
                city,
            )
        else:
            last_row = candidate_row

    # ── 5. Generate hourly predictions ─────────────────────────────────────
    data_completeness = float(df_hist.attrs.get("data_completeness", 0.0)) if not df_hist.empty else 0.0
    low_completeness = data_completeness < 0.7

    # Load empirical validation RMSE, q90 residual, and version from trained metrics if available
    import json as _json

    empirical_rmse: dict[int, float] = {}
    empirical_q90: dict[int, float] = {}
    model_versions: dict[int, str] = {}
    for h in (24, 48, 72):
        mf = MODEL_PATH / f"{city.lower()}_{h}h.metrics.json"
        if mf.exists():
            try:
                mp = _json.loads(mf.read_text(encoding="utf-8"))
                if mp.get("status") == "trained":
                    if isinstance(mp.get("rmse_model"), (int, float)):
                        empirical_rmse[h] = float(mp["rmse_model"])
                    if isinstance(mp.get("residual_q90"), (int, float)):
                        empirical_q90[h] = float(mp["residual_q90"])
                    if mp.get("version"):
                        model_versions[h] = str(mp["version"])
            except Exception:
                pass

    forecasts: list[dict[str, Any]] = []
    hourly_inputs: list[tuple[int, datetime, float, float, float, float, float, bool]] = []
    pers_curve: dict[int, float] = {}

    for hour in range(1, 73):
        forecast_time = now + timedelta(hours=hour)
        w = weather_by_hour.get(hour - 1, {})

        raw_temp = w.get("temp_c")
        raw_hum = w.get("humidity_pct")
        raw_wind = w.get("wind_speed")
        imputed_weather = raw_temp is None or raw_hum is None or raw_wind is None
        temp_c = float(raw_temp) if raw_temp is not None else float("nan")
        humidity = float(raw_hum) if raw_hum is not None else float("nan")
        wind_speed = float(raw_wind) if raw_wind is not None else float("nan")
        # Safe numeric values for persistence math while preserving explicit imputed flag
        safe_temp = 28.0 if pd.isna(temp_c) else temp_c
        safe_hum = 60.0 if pd.isna(humidity) else humidity
        safe_wind = 5.0 if pd.isna(wind_speed) else wind_speed

        pers_val = _weather_adjusted_persistence(
            current_aqi, hour, safe_temp, safe_hum, safe_wind, forecast_time
        )
        pers_curve[hour] = pers_val
        hourly_inputs.append(
            (hour, forecast_time, pers_val, temp_c, wind_speed, safe_temp, safe_hum, imputed_weather)
        )

    # Evaluate XGBoost anchors (24, 48, 72) only when history completeness >= 0.5
    # so backfilled lag features do not inject artificial cliff drops, then smoothly
    # interpolate the anchor residuals across 1..72h to avoid V-shaped spikes.
    xgb_anchors: dict[int, float] = {}
    if data_completeness >= 0.5 and last_row is not None and not missing_lag_features:
        for h_anchor in (24, 48, 72):
            if h_anchor not in xgb_models:
                continue
            try:
                model_obj = xgb_models[h_anchor]
                booster_features = None
                try:
                    booster_features = model_obj.get_booster().feature_names
                except Exception:
                    booster_features = None
                infer_row = last_row[booster_features] if booster_features else last_row
                pred = float(model_obj.predict(infer_row)[0])
                xgb_anchors[h_anchor] = max(0.0, min(500.0, pred))
            except Exception as exc:
                logger.warning(
                    "XGBoost prediction failed for %s %sh (%s); falling back to persistence.",
                    city,
                    h_anchor,
                    exc,
                )

    anchor_deltas: list[tuple[int, float]] = [(0, 0.0)]
    for h_anchor in sorted(xgb_anchors.keys()):
        anchor_deltas.append((h_anchor, xgb_anchors[h_anchor] - pers_curve[h_anchor]))

    use_xgb_blend = len(xgb_anchors) > 0
    avg_emp_q90 = (
        sum(empirical_q90[h] for h in xgb_anchors if h in empirical_q90)
        / max(1, sum(1 for h in xgb_anchors if h in empirical_q90))
        if any(h in empirical_q90 for h in xgb_anchors)
        else None
    )
    avg_emp_rmse = (
        sum(empirical_rmse[h] for h in xgb_anchors if h in empirical_rmse)
        / max(1, sum(1 for h in xgb_anchors if h in empirical_rmse))
        if any(h in empirical_rmse for h in xgb_anchors)
        else None
    )
    active_version = (
        next((model_versions[h] for h in sorted(xgb_anchors.keys()) if h in model_versions), "xgboost-weather-v1")
        if use_xgb_blend
        else "persistence-weather-v1"
    )
    updated_at_iso = now.isoformat()

    def _interp_delta(hr: int) -> float:
        if not use_xgb_blend:
            return 0.0
        for idx in range(len(anchor_deltas) - 1):
            h0, d0 = anchor_deltas[idx]
            h1, d1 = anchor_deltas[idx + 1]
            if h0 <= hr <= h1:
                t = (hr - h0) / max(1, h1 - h0)
                return d0 + t * (d1 - d0)
        return anchor_deltas[-1][1]

    for hour, forecast_time, pers_val, temp_c, wind_speed, _st, _sh, imputed_weather in hourly_inputs:
        predicted_aqi = max(0.0, min(500.0, pers_val + _interp_delta(hour)))
        if use_xgb_blend:
            row_method = "XGBoost+Weather"
            if avg_emp_q90 is not None:
                half_band = max(10.0, avg_emp_q90 * (1.15 if low_completeness else 1.0))
                lower = max(0.0, round(predicted_aqi - half_band, 1))
                upper = min(500.0, round(predicted_aqi + half_band, 1))
            else:
                if avg_emp_rmse is not None and current_aqi > 0:
                    base_ci = max(0.10, min(0.35, (1.64 * avg_emp_rmse) / max(50.0, current_aqi)))
                else:
                    base_ci = 0.14
                row_ci_width = min(0.45, base_ci + (0.08 if low_completeness else 0.0))
                lower = max(0.0, round(predicted_aqi * (1 - row_ci_width), 1))
                upper = min(500.0, round(predicted_aqi * (1 + row_ci_width), 1))
        else:
            row_method = "Persistence+Weather"
            base_ci = 0.18 + min(0.12, hour * 0.0015)
            row_ci_width = min(0.45, base_ci + (0.08 if low_completeness else 0.0))
            lower = max(0.0, round(predicted_aqi * (1 - row_ci_width), 1))
            upper = min(500.0, round(predicted_aqi * (1 + row_ci_width), 1))

        forecasts.append(
            {
                "forecast_for": forecast_time.isoformat(),
                "horizon_hours": hour,
                "predicted_aqi": round(predicted_aqi, 1),
                "predicted_category": aqi_to_category(predicted_aqi),
                "confidence_lower": lower,
                "confidence_upper": upper,
                "temp_c": None if pd.isna(temp_c) else round(temp_c, 1),
                "wind_speed": None if pd.isna(wind_speed) else round(wind_speed, 1),
                "method": row_method,
                "model_version": active_version,
                "updated_at": updated_at_iso,
                "indicative": True,
                "data_completeness": data_completeness,
                "imputed": imputed_weather,
                "confidence_note": (
                    "Indicative forecast - reduced confidence due to sparse historical readings"
                    if low_completeness
                    else "Indicative forecast"
                ),
            }
        )

    # ── 6. Persist summary anchor points (24h, 48h, 72h) to DB ─────────────
    anchors = [f for f in forecasts if f["horizon_hours"] in (24, 48, 72)]
    for f in anchors:
        db_forecast = Forecast(
            ward_id=ward.id,
            forecast_for=datetime.fromisoformat(f["forecast_for"]),
            horizon_hours=f["horizon_hours"],
            predicted_aqi=f["predicted_aqi"],
            predicted_category=f["predicted_category"],
            confidence_lower=f["confidence_lower"],
            confidence_upper=f["confidence_upper"],
        )
        db.add(db_forecast)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        logger.warning(f"Could not store forecast in DB: {e}")

    return forecasts


def _weather_adjusted_persistence(
    base_aqi: float,
    hour: int,
    temp_c: float,
    humidity: float,
    wind_speed: float,
    forecast_time: datetime,
) -> float:
    """
    Physics-informed persistence forecast using real weather parameters.

    Key relationships (literature-backed):
    - High humidity (>80%) traps particulate matter → AQI increases
    - High wind speed (>15 km/h) disperses pollution → AQI decreases
    - Morning/evening rush hours (7-10, 17-20) → AQI peaks
    - Night/early morning → AQI drops (less traffic, cooler temps aid mixing)
    - Winter months (Nov-Feb) → thermal inversion traps pollution
    """
    import math as _math

    fh = forecast_time.hour
    month = forecast_time.month

    # ── Diurnal traffic cycle ───────────────────────────────────────────────
    # Two peaks: 8am rush (coefficient +0.18) and 7pm rush (coefficient +0.12)
    morning_rush = _math.exp(-0.5 * ((fh - 8) / 1.5) ** 2) * 0.18
    evening_rush = _math.exp(-0.5 * ((fh - 19) / 1.5) ** 2) * 0.12
    night_dip = -0.08 if 1 <= fh <= 5 else 0.0
    diurnal = 1.0 + morning_rush + evening_rush + night_dip

    # ── Humidity effect ─────────────────────────────────────────────────────
    # Each 10% humidity above 60% → ~2% more AQI (hygroscopic PM growth)
    humidity_factor = 1.0 + max(0, (humidity - 60) / 10) * 0.02

    # ── Wind dispersion ─────────────────────────────────────────────────────
    # Higher wind → more dispersion. At 20 km/h, ~15% reduction
    wind_factor = 1.0 / (1.0 + wind_speed / 120.0)

    # ── Thermal inversion (winter) ─────────────────────────────────────────
    winter_factor = 1.08 if month in (11, 12, 1, 2) else 1.0

    # ── Slow temporal decay over forecast horizon ──────────────────────────
    # Uncertainty increases, revert slightly toward city mean over 72h
    city_mean = 150.0
    decay = 0.97 ** min(hour, 48)  # flatten after 48h
    mean_reversion = 1.0 - decay  # weight toward city mean

    base_projection = base_aqi * decay + city_mean * mean_reversion
    adjusted = base_projection * diurnal * humidity_factor * wind_factor * winter_factor

    return max(0.0, min(500.0, adjusted))
