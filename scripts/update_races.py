#!/usr/bin/env python3
"""
PaceMaster 대회 일정 자동 갱신 스크립트.

마라톤GO(marathongo.co.kr) Next.js 번들에 들어 있는 대회 데이터를 읽어
src/data/scrapedMarathons.json 을 갱신한다.

- 국내 대회: 마라톤GO 최신 데이터로 매번 새로 만든다(오늘 이후 일정만).
- 해외 대회: 직전 대회 데이터의 해외 항목을 그대로 유지한다(대체 소스 없음).
  직전 데이터는 기본적으로 저장소의 src/data/scrapedMarathons.json 이고,
  환경변수 PREVIOUS_RACES_FILE 이 있으면 그 파일을 먼저 사용한다
  (Firestore marathon_catalog/latest 에서 내려받은 직전 데이터).
- 갱신 시각은 src/data/racesMeta.json 에 기록한다.

GitHub Actions(.github/workflows/update-races.yml)에서 매일 실행된다.
실행 후 scripts/sync_races_firestore.py 가 결과를 Firestore 에 저장한다(커밋/푸시 없음).
실패하면 아무 파일도 바꾸지 않고 0이 아닌 코드로 끝난다.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RACES_PATH = ROOT / "src" / "data" / "scrapedMarathons.json"
META_PATH = ROOT / "src" / "data" / "racesMeta.json"

BASE_URL = "https://marathongo.co.kr/"
UA = "Mozilla/5.0 (compatible; PaceMasterRaceUpdater/1.0)"
KST = timezone(timedelta(hours=9))

REGION_MAP = {
    "서울": "서울",
    "경기": "경기/인천",
    "인천": "경기/인천",
    "강원": "강원",
    "충청": "충청/대전",
    "대전": "충청/대전",
    "세종": "충청/대전",
    "전라": "전라/광주",
    "광주": "전라/광주",
    "전북": "전라/광주",
    "전남": "전라/광주",
    "경상": "경상/대구/부산",
    "경북": "경상/대구/부산",
    "경남": "경상/대구/부산",
    "대구": "경상/대구/부산",
    "부산": "경상/대구/부산",
    "울산": "경상/대구/부산",
    "제주": "제주",
}

WEEKDAYS = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"]

WS = " \t\r\n"


# ---------------------------------------------------------------------------
# JS 리터럴 파서 (마라톤GO 번들의 객체 배열을 그대로 읽기 위해)
# ---------------------------------------------------------------------------
class JsLiteralError(Exception):
    pass


class JsParser:
    def __init__(self, text: str):
        self.s = text

    def parse(self, i: int = 0):
        value, i = self.value(i)
        return value

    def skip(self, i: int) -> int:
        while i < len(self.s) and self.s[i] in WS:
            i += 1
        return i

    def value(self, i: int):
        i = self.skip(i)
        if i >= len(self.s):
            raise JsLiteralError("예상치 못한 끝")
        ch = self.s[i]
        if ch == "{":
            return self.obj(i)
        if ch == "[":
            return self.arr(i)
        if ch in "\"'`":
            return self.string(i)
        if ch.isdigit() or ch in "-+.":
            return self.number(i)
        m = re.match(r"[A-Za-z_$][\w$]*", self.s[i:])
        if m:
            word = m.group(0)
            i += len(word)
            if word == "true":
                return True, i
            if word == "false":
                return False, i
            if word == "null":
                return None, i
            if word == "undefined":
                return None, i
            raise JsLiteralError(f"알 수 없는 식별자: {word}")
        raise JsLiteralError(f"알 수 없는 문자: {ch!r} at {i}")

    def obj(self, i: int):
        i += 1  # {
        result = {}
        while True:
            i = self.skip(i)
            if i >= len(self.s):
                raise JsLiteralError("객체가 닫히지 않음")
            if self.s[i] == "}":
                return result, i + 1
            if self.s[i] in "\"'":
                key, i = self.string(i)
            else:
                m = re.match(r"[A-Za-z_$][\w$]*", self.s[i:])
                if not m:
                    raise JsLiteralError(f"키를 읽지 못함 at {i}")
                key = m.group(0)
                i += len(key)
            i = self.skip(i)
            if i >= len(self.s) or self.s[i] != ":":
                raise JsLiteralError(f"':' 없음 at {i}")
            value, i = self.value(i + 1)
            result[key] = value
            i = self.skip(i)
            if i < len(self.s) and self.s[i] == ",":
                i += 1
                continue
            if i < len(self.s) and self.s[i] == "}":
                return result, i + 1
            raise JsLiteralError(f"객체 구분자 오류 at {i}")

    def arr(self, i: int):
        i += 1  # [
        result = []
        while True:
            i = self.skip(i)
            if i >= len(self.s):
                raise JsLiteralError("배열이 닫히지 않음")
            if self.s[i] == "]":
                return result, i + 1
            value, i = self.value(i)
            result.append(value)
            i = self.skip(i)
            if i < len(self.s) and self.s[i] == ",":
                i += 1
                continue
            if i < len(self.s) and self.s[i] == "]":
                return result, i + 1
            raise JsLiteralError(f"배열 구분자 오류 at {i}")

    def string(self, i: int):
        quote = self.s[i]
        i += 1
        out = []
        while i < len(self.s):
            ch = self.s[i]
            if ch == "\\":
                i += 1
                if i >= len(self.s):
                    break
                esc = self.s[i]
                mapping = {
                    "n": "\n",
                    "t": "\t",
                    "r": "\r",
                    "b": "\b",
                    "f": "\f",
                    "v": "\v",
                    "0": "\0",
                    "\\": "\\",
                    "'": "'",
                    '"': '"',
                    "`": "`",
                    "/": "/",
                }
                if esc in mapping:
                    out.append(mapping[esc])
                    i += 1
                elif esc == "x":
                    out.append(chr(int(self.s[i + 1 : i + 3], 16)))
                    i += 3
                elif esc == "u":
                    if self.s[i + 1] == "{":
                        end = self.s.index("}", i)
                        out.append(chr(int(self.s[i + 2 : end], 16)))
                        i = end + 1
                    else:
                        out.append(chr(int(self.s[i + 1 : i + 5], 16)))
                        i += 5
                elif esc == "\n":
                    i += 1
                else:
                    out.append(esc)
                    i += 1
                continue
            if ch == quote:
                return "".join(out), i + 1
            out.append(ch)
            i += 1
        raise JsLiteralError("문자열이 닫히지 않음")

    def number(self, i: int):
        m = re.match(r"-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?", self.s[i:])
        if not m:
            raise JsLiteralError(f"숫자 오류 at {i}")
        raw = m.group(0)
        i += len(raw)
        return (float(raw) if any(c in raw for c in ".eE") else int(raw)), i


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def find_app_chunk(html: str) -> str:
    matches = re.findall(r"/_next/static/chunks/pages/_app-[0-9a-f]+\.js", html)
    if not matches:
        raise RuntimeError("마라톤GO 페이지에서 _app 번들을 찾지 못했습니다.")
    return BASE_URL.rstrip("/") + matches[0]


def find_race_array(text: str) -> list:
    """번들 안에서 raceName 을 담은 객체 배열을 찾아 파싱한다."""
    parser = JsParser(text)
    best: list = []
    for m in re.finditer(r"\[\{", text):
        start = m.start()
        head = text[start : start + 400]
        if "raceName" not in head:
            continue
        try:
            value = parser.parse(start)
        except (JsLiteralError, IndexError, ValueError):
            continue
        if isinstance(value, list) and value and isinstance(value[0], dict) and "raceName" in value[0]:
            if len(value) > len(best):
                best = value
    if not best:
        raise RuntimeError("마라톤GO 번들에서 대회 배열을 찾지 못했습니다.")
    return best


def parse_date(value) -> date | None:
    if not value or not isinstance(value, str):
        return None
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", value.strip())
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def map_courses(race_type_list: str) -> list[str]:
    raw = (race_type_list or "").lower()
    courses: list[str] = []
    if "풀" in raw or "full" in raw:
        courses.append("풀")
    if "하프" in raw or "half" in raw:
        courses.append("하프")
    if "10km" in raw or "10k" in raw:
        courses.append("10K")
    if "5km" in raw or "5k" in raw:
        courses.append("5K")
    return courses


def build_status(today: date, start: date | None, end: date | None, sold_out) -> str:
    if sold_out:
        return "접수마감"
    if start and today < start:
        return "접수예정"
    if end:
        if today > end:
            return "접수마감"
        if (end - today).days <= 3:
            return "마감임박"
    return "접수중"


def normalize_url(url: str) -> str:
    url = (url or "").strip()
    if not url or url == "-":
        return ""
    if not re.match(r"^https?://", url, re.I):
        url = "http://" + url
    return url


def scrape_domestic(today: date) -> list[dict]:
    html = fetch(BASE_URL)
    chunk_url = find_app_chunk(html)
    print(f"[마라톤GO] 번들: {chunk_url}")
    bundle = fetch(chunk_url)
    raw_races = find_race_array(bundle)
    print(f"[마라톤GO] 원본 대회 수: {len(raw_races)}")

    races: list[dict] = []
    seen: set[tuple[str, str]] = set()
    skipped_course = 0
    skipped_past = 0
    for item in raw_races:
        race_date = parse_date(item.get("raceDate"))
        if race_date is None:
            continue
        if race_date < today:
            skipped_past += 1
            continue
        title = (item.get("raceName") or "").strip()
        if not title or title in ("대회취소", "취소"):
            continue
        courses = map_courses(str(item.get("raceTypeList") or ""))
        if not courses:
            skipped_course += 1
            continue
        key = (title, race_date.isoformat())
        if key in seen:
            continue
        seen.add(key)

        region_raw = str(item.get("regionCategory") or item.get("region") or "").strip()
        region = REGION_MAP.get(region_raw)
        if region is None:
            for k, v in REGION_MAP.items():
                if k and k in region_raw:
                    region = v
                    break
        if region is None:
            region = "서울"

        races.append(
            {
                "id": f"race-mgo-{item.get('id')}",
                "title": title,
                "date": race_date.isoformat(),
                "dayOfWeek": WEEKDAYS[race_date.weekday()],
                "region": region,
                "courses": courses,
                "location": str(item.get("place") or "").strip(),
                "websiteUrl": normalize_url(str(item.get("homepageUrl") or "")),
                "status": build_status(
                    today,
                    parse_date(item.get("applicationStartDate")),
                    parse_date(item.get("applicationEndDate")),
                    item.get("isSoldOut"),
                ),
                "isOverseas": False,
                "host": str(item.get("host") or "").strip(),
            }
        )

    print(
        f"[마라톤GO] 사용 {len(races)}건 (지난 대회 제외 {skipped_past}건, "
        f"종목 불명 제외 {skipped_course}건)"
    )
    return races


def load_previous() -> list[dict]:
    previous_path = RACES_PATH
    env_path = os.environ.get("PREVIOUS_RACES_FILE", "").strip()
    if env_path:
        candidate = Path(env_path)
        if candidate.exists():
            previous_path = candidate
            print(f"[직전 데이터] PREVIOUS_RACES_FILE 사용: {candidate}")
        else:
            print(f"[직전 데이터] PREVIOUS_RACES_FILE({candidate}) 없음 → 저장소 JSON 사용")
    if not previous_path.exists():
        return []
    try:
        data = json.loads(previous_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return []
    return data if isinstance(data, list) else []


def main() -> int:
    now = datetime.now(KST)
    today = now.date()
    previous = load_previous()

    # 해외 대회는 기존 데이터를 유지한다(국내만 마라톤GO에서 새로 받아온다).
    overseas = [r for r in previous if r.get("isOverseas") or r.get("region") == "해외"]
    overseas = [r for r in overseas if (parse_date(r.get("date")) or today) >= today]

    domestic = scrape_domestic(today)
    if len(domestic) < 30:
        raise RuntimeError(
            f"국내 대회가 {len(domestic)}건만 수집되어 갱신을 중단합니다(형식 변경 의심)."
        )

    merged = domestic + overseas
    merged.sort(key=lambda r: (r["date"], r["title"]))

    RACES_PATH.parent.mkdir(parents=True, exist_ok=True)
    RACES_PATH.write_text(
        json.dumps(merged, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    META_PATH.write_text(
        json.dumps(
            {
                "updatedAt": now.strftime("%Y-%m-%d"),
                "updatedAtIso": now.isoformat(timespec="seconds"),
                "source": "marathongo.co.kr",
                "domesticCount": len(domestic),
                "overseasCount": len(overseas),
                "totalCount": len(merged),
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    sample = next(
        (r for r in domestic if "양천" in r["title"] and r["date"].startswith("2027")), None
    )
    print(f"[완료] 국내 {len(domestic)}건 + 해외 {len(overseas)}건 = 총 {len(merged)}건")
    print(f"[참고] 2027 양천마라톤: {sample['title'] if sample else '없음'}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[실패] {exc}", file=sys.stderr)
        sys.exit(1)
