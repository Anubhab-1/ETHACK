"""AETHER — Advisory chatbot endpoint (LangChain + GPT-4o-mini)."""

from __future__ import annotations

import json
import logging
import math
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.utils.aqi_utils import AQI_CATEGORIES, idw_interpolate
from app.config import get_settings
from app.database import get_db
from app.models import AdvisoryLog, EnforcementAction, Reading, Station, Ward, Weather
from app.schemas import AdvisoryRequest, AdvisoryResponse
from app.services.attributor import get_current_aqi_for_ward

logger = logging.getLogger(__name__)
router = APIRouter()

# Pre-written advisory templates for offline/no-key mode
_I18N_DIR = Path(__file__).resolve().parent.parent / "i18n"
ADVISORY_TEMPLATES: dict = {}
OFFLINE_TOPIC_ADVISORIES: dict = {}
for _lang in ("en", "bn", "hi"):
    with open(_I18N_DIR / f"advisory.{_lang}.json", encoding="utf-8") as _f:
        _data = json.load(_f)
        ADVISORY_TEMPLATES[_lang] = _data["templates"]
        OFFLINE_TOPIC_ADVISORIES[_lang] = _data["offline_topics"]




def get_aqi_for_location(lat: float | None, lon: float | None, db: Session) -> tuple:
    """Get AQI for a lat/lon by finding nearest ward, or city/overall average if omitted."""
    wards = db.query(Ward).all()
    if not wards:
        return None, "Unknown"

    if lat is None or lon is None:
        aqis = [get_current_aqi_for_ward(w, db) for w in wards]
        valid = [a for a in aqis if a is not None]
        if not valid:
            return None, "Unknown"
        aqi = round(sum(valid) / len(valid), 1)
    else:
        nearest = min(
            wards, key=lambda w: math.sqrt((w.lat - lat) ** 2 + (w.lon - lon) ** 2)
        )
        maybe_aqi = get_current_aqi_for_ward(nearest, db)
        if maybe_aqi is None:
            return None, "Unknown"
        aqi = maybe_aqi

    if aqi is None:
        return None, "Unknown"
    for lo, hi, cat in AQI_CATEGORIES:
        if lo <= aqi <= hi:
            return aqi, cat
    return aqi, "Severe"


def generate_advisory_with_llm(
    request: AdvisoryRequest, aqi: float | None, category: str, db: Session
) -> str | None:
    """Use LLM to generate contextual advisory if API key is available."""
    settings = get_settings()
    if not settings.openai_api_key:
        return None

    try:
        from openai import OpenAI

        client = OpenAI(
            api_key=settings.openai_api_key,
            base_url=settings.openai_api_base or None,
            timeout=12.0,
            max_retries=0,
        )

        lang_map = {"en": "English", "bn": "Bengali", "hi": "Hindi"}
        lang = lang_map.get(request.language, "English")

        # RAG search for relevant regulations if applicable
        rag_context = ""
        try:
            from app.services.rag_legal import query_legal

            rag_docs = query_legal(request.question, db, limit=2)
            if rag_docs:
                rag_context = "\n\nRelevant Environmental Regulations & Directives (RAG Context):\n"
                for doc in rag_docs:
                    rag_context += (
                        f"- Title: {doc['title']}\n  Content: {doc['content']}\n"
                    )
        except Exception as e:
            logger.warning(f"RAG lookup in advisory failed: {e}")

        system_prompt = f"""You are AETHER, an air quality health advisor for Kolkata, Delhi, and Mumbai residents.
Answer in {lang} only. Be concise (2-3 sentences max).
Include specific AQI numbers and actionable advice.
Current AQI: {aqi if aqi is not None else "Unknown"} ({category})
Base your advice on the air quality data and environmental regulations provided below if applicable.{rag_context}"""

        response = client.chat.completions.create(
            model=settings.llm_model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": request.question},
            ],
            max_tokens=350,
            temperature=0.3,
            timeout=12.0,
        )
        content = response.choices[0].message.content
        if not content:
            return None
        return content.strip()
    except Exception as e:
        logger.warning(f"LLM advisory failed: {e}")
        return None




def get_offline_advisory(
    question: str, aqi: float | None, category: str, lang: str
) -> str | None:
    """Keyword-based Local NLP fallback engine for offline/free advisory chats."""
    q_lower = question.lower()

    # Multilingual topic detection
    topic = None
    if any(
        k in q_lower
        for k in [
            "jog",
            "run",
            "exercise",
            "walk",
            "sport",
            "play",
            "outdoor",
            "outside",
            "swim",
            "cycle",
            "gym",
            "cardio",
            "breathe",
            "running",
            "jogging",
            "sports",
            "workout",
            "workouts",
            "ব্যায়াম",
            "দৌড়",
            "হাঁটা",
            "খেলা",
            "ব্যায়াম",
            "দৌড়",
            "व्यायाम",
            "दौड़",
            "दौड़ने",
            "खेल",
            "कसरत",
            "सैर",
        ]
    ):
        topic = "exercise"
    elif any(
        k in q_lower
        for k in [
            "old",
            "elderly",
            "grand",
            "parent",
            "kid",
            "child",
            "baby",
            "son",
            "daughter",
            "school",
            "asthma",
            "heart",
            "pregnant",
            "mother",
            "family",
            "senior",
            "seniors",
            "kids",
            "children",
            "asthmatic",
            "শিশু",
            "বয়স্ক",
            "বয়স্ক",
            "বাচ্চা",
            "হাঁপানি",
            "গর্ভবতী",
            "बच्चे",
            "बुजुर्ग",
            "बच्चा",
            "बूढ़े",
            "अस्थमा",
            "गर्भवती",
        ]
    ):
        topic = "sensitive"
    elif any(
        k in q_lower
        for k in [
            "mask",
            "n95",
            "filter",
            "ppe",
            "wear",
            "respirator",
            "masks",
            "মাস্ক",
            "मास्क",
        ]
    ):
        topic = "mask"
    elif any(
        k in q_lower
        for k in [
            "window",
            "door",
            "ventilation",
            "indoor",
            "purifier",
            "clean air",
            "open",
            "close",
            "purifiers",
            "hepa",
            "জানালা",
            "দরজা",
            "ভেতরে",
            "পিউরিফায়ার",
            "खिड़की",
            "दरवाजा",
            "कमरे",
            "प्यूरिफायर",
        ]
    ):
        topic = "indoor"
    elif any(
        k in q_lower
        for k in [
            "cough",
            "eye",
            "headache",
            "chest",
            "throat",
            "breath",
            "burn",
            "sick",
            "ache",
            "pain",
            "allergy",
            "coughing",
            "throat",
            "eyes",
            "কাশি",
            "চোখ",
            "মাথাব্যথা",
            "গলা",
            "শ্বাস",
            "खांसी",
            "आँख",
            "आंक",
            "सिरदर्द",
            "गले",
            "सांस",
        ]
    ):
        topic = "symptoms"
    elif any(
        k in q_lower
        for k in [
            "travel",
            "commute",
            "work",
            "office",
            "go to",
            "car",
            "metro",
            "drive",
            "bus",
            "road",
            "vehicle",
            "ভ্রমণ",
            "যাতায়াত",
            "অফিস",
            "গাড়ি",
            "মেট্রো",
            "यात्रा",
            "ऑफिस",
            "गाड़ी",
            "मेट्रो",
            "सफर",
        ]
    ):
        topic = "travel"

    if not topic:
        return None

    lang_data = OFFLINE_TOPIC_ADVISORIES.get(lang, OFFLINE_TOPIC_ADVISORIES["en"])
    topic_data = lang_data.get(topic)

    # Resolve category key
    cat_key = category
    if cat_key not in [
        "Good",
        "Satisfactory",
        "Moderate",
        "Poor",
        "Very Poor",
        "Severe",
    ]:
        cat_key = "Moderate"

    advice = topic_data.get(cat_key, topic_data["Moderate"])

    # Format standard header prefix
    header = ""
    aqi_str = f" (AQI {round(aqi)})" if aqi else ""
    if lang == "en":
        header = f"Air quality is {category}{aqi_str}. "
    elif lang == "bn":
        header = f"বাতাসের মান {category}{aqi_str}। "
    elif lang == "hi":
        header = f"वायु गुणवत्ता {category}{aqi_str} है। "

    return header + advice


@router.post("/advisory/ask", response_model=AdvisoryResponse)
def ask_advisory(request: AdvisoryRequest, db: Session = Depends(get_db)):
    """Get a health advisory for the user's question and location."""
    session_id = request.session_id or str(uuid.uuid4())
    lang = request.language if request.language in ["en", "bn", "hi"] else "en"

    aqi, category = get_aqi_for_location(request.lat, request.lon, db)

    # Try LLM first
    answer = generate_advisory_with_llm(request, aqi, category, db)

    # Try Topic-specific offline fallback
    if not answer:
        answer = get_offline_advisory(request.question, aqi, category, lang)

    # Fall back to general template
    resolved_answer: str = answer or ""
    if not resolved_answer:
        templates = ADVISORY_TEMPLATES.get(lang, ADVISORY_TEMPLATES["en"])
        template = templates.get(category, templates["Moderate"])
        resolved_answer = template.format(aqi=round(aqi, 0) if aqi is not None else "N/A")

        # Add question context
        q_lower = request.question.lower()
        if "jog" in q_lower or "run" in q_lower or "exercise" in q_lower:
            if lang == "en":
                resolved_answer += (
                    " Consider exercising indoors or early morning when AQI is lower."
                )
            elif lang == "bn":
                resolved_answer += " ভোরবেলা বা ঘরের ভেতরে ব্যায়াম করার কথা বিবেচনা করুন।"
            elif lang == "hi":
                resolved_answer += " जब AQI कम हो तब सुबह जल्दी या घर के अंदर व्यायाम करने पर विचार करें।"
        elif "school" in q_lower or "children" in q_lower or "kids" in q_lower:
            if lang == "en" and category in ["Poor", "Very Poor", "Severe"]:
                resolved_answer += " Keep children indoors and contact school authorities regarding outdoor activities."
            elif lang == "bn" and category in ["Poor", "Very Poor", "Severe"]:
                resolved_answer += (
                    " শিশুদের ঘরের ভেতরে রাখুন এবং স্কুলে বাইরের কার্যক্রম সম্পর্কে জিজ্ঞেস করুন।"
                )
            elif lang == "hi" and category in ["Poor", "Very Poor", "Severe"]:
                resolved_answer += " बच्चों को घर के अंदर रखें और बाहरी गतिविधियों के बारे में स्कूल प्रशासन से संपर्क करें।"

    # Log to DB
    log = AdvisoryLog(
        session_id=session_id,
        question=request.question,
        answer=resolved_answer,
        language=lang,
        lat=request.lat,
        lon=request.lon,
    )
    db.add(log)
    db.commit()

    return AdvisoryResponse(
        answer=resolved_answer,
        aqi=aqi,
        category=category,
        language=lang,
        session_id=session_id,
    )


@router.get("/advisory/templates")
def get_templates(language: str = Query("en")):
    """Get pre-written advisory templates by AQI range."""
    lang = language if language in ADVISORY_TEMPLATES else "en"
    return ADVISORY_TEMPLATES[lang]


@router.get("/advisory/briefing")
def get_briefing(city: str = Query("Kolkata"), db: Session = Depends(get_db)):
    """Generate strategic executive briefing for the commissioner."""
    from sqlalchemy import desc

    settings = get_settings()

    stations = db.query(Station).filter(Station.city == city, Station.active).all()
    station_ids = [s.id for s in stations]
    station_map = {s.id: s for s in stations}

    # Batch-fetch latest readings in ONE query (was N+1)
    latest_subq = (
        db.query(
            Reading.station_id,
            func.max(Reading.measured_at).label("max_ts"),
        )
        .filter(Reading.station_id.in_(station_ids))
        .group_by(Reading.station_id)
        .subquery()
    )
    readings = (
        db.query(Reading)
        .join(
            latest_subq,
            (Reading.station_id == latest_subq.c.station_id)
            & (Reading.measured_at == latest_subq.c.max_ts),
        )
        .all()
    )

    latest_aqi_values = [r.aqi for r in readings if r.aqi]
    avg_aqi = (
        round(sum(latest_aqi_values) / len(latest_aqi_values), 0)
        if latest_aqi_values
        else 120.0
    )

    station_points = [
        (station_map[r.station_id].lat, station_map[r.station_id].lon, r.aqi)
        for r in readings
        if r.aqi and r.station_id in station_map
    ]

    wards = db.query(Ward).filter(Ward.city == city).all()

    ward_aqis: list[tuple[Ward, float]] = [
        (w, val)
        for w in wards
        if (val := idw_interpolate(w.lat, w.lon, station_points)) is not None
    ]
    ward_aqis.sort(key=lambda x: x[1], reverse=True)
    top_hotspots = ward_aqis[:3]
    if len(top_hotspots) < 2:
        return {
            "city": city,
            "briefing": "Insufficient ward data to generate briefing.",
        }

    weather_row = (
        db.query(Weather)
        .filter(Weather.city == city)
        .order_by(desc(Weather.recorded_at))
        .first()
    )
    wind_speed = weather_row.wind_speed if weather_row else 6.5
    wind_dir = weather_row.wind_dir if weather_row else 180.0
    temp_c = weather_row.temp_c if weather_row else 28.0

    open_count = (
        db.query(EnforcementAction)
        .filter(EnforcementAction.city == city, EnforcementAction.status == "open")
        .count()
    )
    deployed_count = (
        db.query(EnforcementAction)
        .filter(EnforcementAction.city == city, EnforcementAction.status == "deployed")
        .count()
    )

    compass = [
        "N",
        "NNE",
        "NE",
        "ENE",
        "E",
        "ESE",
        "SE",
        "SSE",
        "S",
        "SSW",
        "SW",
        "WSW",
        "W",
        "WNW",
        "NW",
        "NNW",
    ]
    wind_dir_val = float(wind_dir if wind_dir is not None else 180.0)
    wind_compass = compass[int((wind_dir_val / 22.5) + 0.5) % 16]
    hotspot_str = ", ".join([f"{w.name} (AQI {round(aqi)})" for w, aqi in top_hotspots])

    briefing_markdown = None
    if settings.openai_api_key:
        try:
            from openai import OpenAI

            client = OpenAI(
                api_key=settings.openai_api_key,
                base_url=settings.openai_api_base or None,
                timeout=12.0,
                max_retries=0,
            )

            system_prompt = f"""You are AETHER, the Chief Environmental Intelligence Agent.
Write a strategic "AI Executive Briefing" for the City Commissioner of {city}.
The briefing must be highly professional, structured in clean markdown, and use bullet points where necessary.
Keep the briefing under 150 words. Be tactical, direct, and actionable.

Current Parameters:
- City: {city}
- City-wide Average AQI: {avg_aqi}
- Top 3 Hotspot Wards: {hotspot_str}
- Wind Vector: {wind_speed} km/h from {wind_compass} ({wind_dir}°)
- Active Enforcement Actions: {open_count} open cases, {deployed_count} teams deployed.
- Temperature: {temp_c}°C
"""
            prompt = "Generate the Commissioner's strategic air quality morning brief."
            response = client.chat.completions.create(
                model=settings.llm_model,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": prompt},
                ],
                max_tokens=250,
                temperature=0.3,
                timeout=12.0,
            )
            raw_content = response.choices[0].message.content
            briefing_markdown = raw_content.strip() if raw_content else None
        except Exception as e:
            logger.warning(f"Failed to generate LLM briefing: {e}")

    if not briefing_markdown:
        category = (
            "Satisfactory"
            if avg_aqi <= 100
            else ("Moderate" if avg_aqi <= 200 else "Poor")
        )
        briefing_markdown = f"""### 🌫️ AETHER Strategic Morning Briefing — {city}
**Executive Summary:** {city} is currently recording an average AQI of **{round(avg_aqi)} ({category})**. Atmospheric conditions indicate localized trapping of pollutants.

**Key Hotspots & Risks:**
* The highest pollution loads are concentrated near **{top_hotspots[0][0].name}** (AQI {round(top_hotspots[0][1])}) and **{top_hotspots[1][0].name}** (AQI {round(top_hotspots[1][1])}).
* Wind currents are blowing at **{wind_speed} km/h** from **{wind_compass}**, causing downwind drift of PM2.5 particulates towards neighboring sectors.

**Tactical Enforcement Status:**
* There are currently **{open_count} open** enforcement warnings in the queue.
* **{deployed_count} municipal teams** are deployed in the field enforcing anti-dust measures.
* *Immediate Recommendation:* Deploy anti-smog water sprinklers to **{top_hotspots[0][0].name}** to control construction dust before rush hour.
"""
    return {"city": city, "briefing": briefing_markdown}


@router.get("/advisory/history")
def get_advisory_history(session_id: str, db: Session = Depends(get_db)):
    """Fetch conversation history for a given advisory session_id."""
    logs = (
        db.query(AdvisoryLog)
        .filter(AdvisoryLog.session_id == session_id)
        .order_by(AdvisoryLog.id.asc())
        .all()
    )
    return [
        {
            "id": log.id,
            "session_id": log.session_id,
            "question": log.question,
            "answer": log.answer,
            "language": log.language,
        }
        for log in logs
    ]
