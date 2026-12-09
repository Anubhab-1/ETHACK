"""
AETHER — Background Scheduler
Uses APScheduler to periodically refresh live air quality (WAQI) and weather (Open-Meteo) data.
"""

from __future__ import annotations

import logging

from apscheduler.schedulers.background import BackgroundScheduler

from app.cli.train_forecasts import run_training
from app.database import SessionLocal
from app.scripts.refresh_data import refresh_all

logger = logging.getLogger(__name__)
scheduler = BackgroundScheduler()


def scheduled_refresh_job():
    """Trigger periodic database data refresh (guarded by distributed lock across replicas)."""
    from app.services.cache_store import acquire_distributed_lock, release_distributed_lock

    lock_token = acquire_distributed_lock("scheduler:data_refresh", ttl_seconds=600)
    if not lock_token:
        logger.info("⏰ Skipping data refresh — another worker holds the distributed lock.")
        return

    logger.info(
        "⏰ Background job: Starting periodic data refresh (WAQI + Open-Meteo)..."
    )
    db = SessionLocal()
    try:
        refresh_all(db)
        logger.info("⏰ Background job: Periodic data refresh completed successfully.")
    except Exception as e:
        logger.error(f"⏰ Background job failed: {e}")
    finally:
        db.close()
        release_distributed_lock("scheduler:data_refresh", lock_token)


def scheduled_train_job():
    """Trigger periodic retraining of XGBoost forecast models (guarded by distributed lock)."""
    from app.services.cache_store import acquire_distributed_lock, release_distributed_lock

    lock_token = acquire_distributed_lock("scheduler:daily_train", ttl_seconds=1800)
    if not lock_token:
        logger.info("⏰ Skipping forecast training — another worker holds the distributed lock.")
        return

    logger.info("⏰ Background job: Starting daily forecast model training...")
    try:
        cities = ["Kolkata", "Delhi", "Mumbai"]
        run_training(cities)
        logger.info("⏰ Background job: Forecast model training completed.")
    except Exception as e:
        logger.error(f"⏰ Forecast training job failed: {e}")
    finally:
        release_distributed_lock("scheduler:daily_train", lock_token)


def scheduled_synthetic_transaction_job():
    """Run synthetic health/data probes every 5 minutes (guarded by distributed lock)."""
    from app.services.cache_store import acquire_distributed_lock, release_distributed_lock
    from app.services.observability import run_synthetic_transactions

    lock_token = acquire_distributed_lock("scheduler:synthetic_tx", ttl_seconds=120)
    if not lock_token:
        return
    db = SessionLocal()
    try:
        res = run_synthetic_transactions(db)
        if not res.get("overall_ok"):
            logger.warning("Synthetic transaction check reported degraded component: %s", res)
    except Exception as e:
        logger.error("Synthetic transaction job failed: %s", e)
    finally:
        db.close()
        release_distributed_lock("scheduler:synthetic_tx", lock_token)


def start_scheduler():
    """Start the background scheduler."""
    if not scheduler.running:
        # Run every 30 minutes to capture hourly updates with low latency
        scheduler.add_job(
            scheduled_refresh_job, "interval", minutes=30, id="data_refresh_job"
        )
        # Daily model training at 02:00 local time (non-critical)
        scheduler.add_job(
            scheduled_train_job, "cron", hour=2, minute=0, id="daily_train_models"
        )
        # Synthetic transaction monitoring every 5 minutes
        scheduler.add_job(
            scheduled_synthetic_transaction_job, "interval", minutes=5, id="synthetic_tx_job"
        )
        scheduler.start()
        logger.info(
            "⏰ Background scheduler initialized and started (interval: 30 minutes)."
        )


def shutdown_scheduler():
    """Gracefully shutdown the background scheduler."""
    if scheduler.running:
        scheduler.shutdown()
        logger.info("⏰ Background scheduler shut down.")
