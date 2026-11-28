"""오늘의 6편: 날마다 바뀌는 추천.

- 하루(한국 시간 기준) 동안은 같은 6편을 유지한다(새로고침해도 그대로).
- 한 번 추천한 후보는 cooldown 일(기본 14일) 동안 다시 추천하지 않는다 → 점수가 그대로여도 매일 다음 후보로 넘어간다.
- 새 후보가 모자라면 가장 오래전에 추천했던 후보부터 다시 낸다(그 사실을 표시).
- 제작함으로 체크했거나 제외한 후보는 빠지고, 그 자리는 다음 후보로 채운다. '다른 후보로'를 누르면 그 후보만 바꾼다.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session, joinedload

from .. import serializers
from ..config import get_settings
from ..models import DailyPick, SourcingCandidate, UserSetting, utcnow
from .scoring import get_active_version

SLOTS = ("morning", "afternoon", "night")
PER_SLOT = 2
DEFAULT_COOLDOWN = 14


def local_today() -> date:
    tz = get_settings().shoppulse_timezone or "Asia/Seoul"
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo(tz)).date()
    except Exception:  # Windows 에 시간대 자료(tzdata)가 없을 때: 한국 시간(UTC+9)으로
        return (datetime.now(timezone.utc) + timedelta(hours=9)).date()


def cooldown_days(db: Session) -> int:
    st = db.get(UserSetting, "pick_cooldown_days")
    try:
        return max(0, min(90, int(st.value["value"]))) if st else DEFAULT_COOLDOWN
    except Exception:
        return DEFAULT_COOLDOWN


def _eligible(db: Session, category: str, cfg: dict) -> list[tuple[float, SourcingCandidate, dict]]:
    """추천할 수 있는 후보(데모·제외·제작함 빼고)를 점수 높은 순으로."""
    rows = (db.query(SourcingCandidate).options(joinedload(SourcingCandidate.video), joinedload(SourcingCandidate.product))
            .filter(SourcingCandidate.is_demo.is_(False), SourcingCandidate.channel_category == category,
                    SourcingCandidate.status != "rejected", SourcingCandidate.produced_at.is_(None)).all())
    out = []
    for c in rows:
        d = serializers.candidate_summary(c, cfg)
        d["video"] = serializers.video_summary(c.video)
        out.append((d["score"] if d["score"] is not None else -1.0, c, d))
    out.sort(key=lambda x: (x[0], x[1].id), reverse=True)
    return out


def today_picks(db: Session, category: str, day: date | None = None) -> dict:
    day = day or local_today()
    cd = cooldown_days(db)
    cfg = get_active_version(db).config
    pool = _eligible(db, category, cfg)
    by_id = {c.id: (score, c, d) for score, c, d in pool}
    todays = db.query(DailyPick).filter(DailyPick.pick_date == day, DailyPick.category == category).all()
    active = {(p.slot, p.rank): p for p in todays if p.skipped_at is None}
    # 오늘 추천했는데 그 사이 제작함·제외가 된 후보는 자리에서 뺀다(기록은 남긴다)
    for key, p in list(active.items()):
        if p.candidate_id not in by_id:
            del active[key]
    used_today = {p.candidate_id for p in todays}  # 오늘 이미 냈거나 넘긴 후보는 오늘 다시 내지 않는다
    since = day - timedelta(days=cd)
    past = db.query(DailyPick).filter(DailyPick.category == category, DailyPick.pick_date < day).all()
    last_seen: dict[int, date] = {}
    for p in past:
        if p.candidate_id not in last_seen or p.pick_date > last_seen[p.candidate_id]:
            last_seen[p.candidate_id] = p.pick_date
    cooling = {cid for cid, d0 in last_seen.items() if d0 >= since} if cd > 0 else set()

    def fresh():
        return [(s, c, d) for s, c, d in pool if c.id not in used_today and c.id not in cooling]

    def add(slot: str, rank: int, cid: int, how: str, recycled: bool = False):
        p = DailyPick(pick_date=day, category=category, slot=slot, rank=rank, candidate_id=cid, how=how, recycled=recycled)
        db.add(p)
        active[(slot, rank)] = p
        used_today.add(cid)

    empty = [(sl, r) for sl in SLOTS for r in range(1, PER_SLOT + 1) if (sl, r) not in active]
    changed = bool(empty)
    # 1) 추천 시간대가 맞는 새 후보부터 2) 남은 자리는 점수순 새 후보 3) 그래도 비면 가장 오래전에 추천했던 후보
    for sl, r in list(empty):
        hit = next(((s, c, d) for s, c, d in fresh() if c.recommended_slot == sl), None)
        if hit:
            add(sl, r, hit[1].id, "slot")
            empty.remove((sl, r))
    for sl, r in list(empty):
        hit = next(iter(fresh()), None)
        if hit:
            add(sl, r, hit[1].id, "fallback")
            empty.remove((sl, r))
    for sl, r in list(empty):
        old = sorted(((last_seen.get(c.id, date.min), -s, c.id) for s, c, d in pool if c.id not in used_today))
        if old:
            cid = old[0][2]
            add(sl, r, cid, "slot" if by_id[cid][1].recommended_slot == sl else "fallback", recycled=True)
            empty.remove((sl, r))
    if changed:
        db.commit()
    slots = []
    for sl in SLOTS:
        picks = []
        for r in range(1, PER_SLOT + 1):
            p = active.get((sl, r))
            if p:
                picks.append({"rank": r, "how": p.how, "recycled": bool(p.recycled), "candidate": by_id[p.candidate_id][2]})
        slots.append({"slot": sl, "picks": picks})
    shown = {p.candidate_id for p in active.values()}
    left = sum(1 for s, c, d in pool if c.id not in used_today and c.id not in cooling)
    return {"date": day.isoformat(), "category": category, "cooldown_days": cd, "slots": slots,
            "pool": {"eligible": len(pool), "shown": len(shown), "fresh_left": left, "recycled": sum(1 for p in active.values() if p.recycled)}}


def swap_pick(db: Session, category: str, candidate_id: int, day: date | None = None) -> dict:
    """'다른 후보로': 오늘 추천에서 그 후보를 빼고 다음 후보로 채운다. 뺀 후보는 한동안 다시 나오지 않는다."""
    day = day or local_today()
    rows = db.query(DailyPick).filter(DailyPick.pick_date == day, DailyPick.category == category,
                                      DailyPick.candidate_id == candidate_id, DailyPick.skipped_at.is_(None)).all()
    for p in rows:
        p.skipped_at = utcnow()
    db.commit()
    return today_picks(db, category, day)


def reroll(db: Session, category: str, day: date | None = None) -> dict:
    """'오늘 6편 전부 바꾸기'."""
    day = day or local_today()
    for p in db.query(DailyPick).filter(DailyPick.pick_date == day, DailyPick.category == category, DailyPick.skipped_at.is_(None)).all():
        p.skipped_at = utcnow()
    db.commit()
    return today_picks(db, category, day)
