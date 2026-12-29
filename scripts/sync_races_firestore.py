#!/usr/bin/env python3
"""
PaceMaster 대회 일정 Firestore 동기화 스크립트.

대회 일정(scrapedMarathons.json + racesMeta.json)을 Firestore 의 단일 문서
`marathon_catalog/latest` 에 저장한다. GitHub 커밋/푸시가 필요 없어서
Netlify 자동 빌드·배포를 유발하지 않는다.

- 이 스크립트가 읽고 쓰는 문서는 `marathon_catalog/latest` 하나뿐이다.
  사용자의 참가 대회(`races`), `runner_data`, `shoes`, `training_sessions`
  컬렉션은 절대 읽거나 쓰지 않는다.
- 저장 필드:
    racesJson    (string)  : 대회 배열 JSON 문자열 (앱이 그대로 JSON.parse)
    updatedAt    (string)  : YYYY-MM-DD (KST)
    updatedAtIso (string)  : ISO-8601 (KST)
    source       (string)  : 수집 출처
    domesticCount / overseasCount / totalCount (integer)
    schemaVersion (integer): 1

사용법:
  # Firestore에 저장된 직전 대회 일정을 파일로 내려받기 (해외 대회 유지용)
  python3 scripts/sync_races_firestore.py --fetch-previous tmp/previous_races.json

  # 수집된 로컬 JSON을 Firestore에 올리고 다시 읽어 검증
  python3 scripts/sync_races_firestore.py --upload
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "firebase-applet-config.json"
RACES_PATH = ROOT / "src" / "data" / "scrapedMarathons.json"
META_PATH = ROOT / "src" / "data" / "racesMeta.json"

COLLECTION_ID = "marathon_catalog"
DOCUMENT_ID = "latest"
SCHEMA_VERSION = 1

# Firestore 문서 최대 크기 1MiB(1,048,576 bytes). 여유를 두고 1,000,000 bytes 이하만 허용한다.
FIRESTORE_MAX_DOC_BYTES = 1_048_576
SAFE_DOC_BYTES = 1_000_000

UA = "Mozilla/5.0 (compatible; PaceMasterRaceSync/1.0)"


def load_config() -> dict[str, str]:
    with CONFIG_PATH.open(encoding="utf-8") as f:
        cfg = json.load(f)
    project_id = os.environ.get("FIRESTORE_PROJECT_ID") or cfg.get("projectId") or ""
    database_id = os.environ.get("FIRESTORE_DATABASE_ID") or cfg.get("firestoreDatabaseId") or "(default)"
    api_key = os.environ.get("FIRESTORE_API_KEY") or cfg.get("apiKey") or ""
    if not project_id or not api_key:
        raise RuntimeError("firebase-applet-config.json 에 projectId/apiKey 가 없습니다.")
    return {"project_id": project_id, "database_id": database_id, "api_key": api_key}


def document_url(cfg: dict[str, str], with_key: bool = True) -> str:
    url = (
        "https://firestore.googleapis.com/v1/projects/"
        f"{cfg['project_id']}/databases/{cfg['database_id']}/documents/"
        f"{COLLECTION_ID}/{DOCUMENT_ID}"
    )
    if with_key:
        url += f"?key={cfg['api_key']}"
    return url


def http_json(url: str, method: str = "GET", body: dict | None = None, timeout: int = 60):
    """요청을 보내고 (status, parsed_json_or_None) 를 돌려준다."""
    data = None
    headers = {"User-Agent": UA, "Accept": "application/json"}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, (json.loads(raw) if raw.strip() else None)
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw) if raw.strip() else None
        except json.JSONDecodeError:
            parsed = {"raw": raw[:500]}
        return err.code, parsed


def with_retries(label: str, func, attempts: int = 3):
    last_exc: Exception | None = None
    for i in range(1, attempts + 1):
        try:
            return func()
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if i < attempts:
                wait = 3 * i
                print(f"[재시도] {label} 실패({exc}) → {wait}초 후 {i + 1}/{attempts}회차")
                time.sleep(wait)
    raise RuntimeError(f"{label} 를 {attempts}회 시도했지만 실패했습니다: {last_exc}")


def fetch_document(cfg: dict[str, str]) -> dict | None:
    """현재 Firestore 문서를 돌려준다. 문서가 없으면 None."""
    status, payload = http_json(document_url(cfg, with_key=True), method="GET")
    if status == 404:
        return None
    if status != 200 or not isinstance(payload, dict):
        raise RuntimeError(f"Firestore 읽기 실패 (HTTP {status}): {str(payload)[:300]}")
    return payload


def parse_fields(doc: dict) -> dict[str, str]:
    """Firestore REST 문서 fields 에서 문자열/정수 값을 꺼낸다."""
    fields = doc.get("fields") or {}
    out: dict[str, str] = {}
    for key, value in fields.items():
        if not isinstance(value, dict):
            continue
        if "stringValue" in value:
            out[key] = str(value["stringValue"])
        elif "integerValue" in value:
            out[key] = str(value["integerValue"])
    return out


def cmd_fetch_previous(cfg: dict[str, str], out_path: Path) -> int:
    doc = fetch_document(cfg)
    if doc is None:
        if out_path.exists():
            out_path.unlink()
        print(f"[Firestore] {COLLECTION_ID}/{DOCUMENT_ID} 문서가 아직 없습니다. 직전 데이터 없이 진행합니다.")
        return 0
    fields = parse_fields(doc)
    races_json = fields.get("racesJson", "")
    if not races_json:
        if out_path.exists():
            out_path.unlink()
        print("[Firestore] 문서에 racesJson 필드가 없습니다. 직전 데이터 없이 진행합니다.")
        return 0
    try:
        races = json.loads(races_json)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Firestore racesJson 파싱 실패: {exc}")
    if not isinstance(races, list):
        raise RuntimeError("Firestore racesJson 이 배열이 아닙니다.")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(races_json, encoding="utf-8")
    print(
        f"[Firestore] 직전 대회 일정 {len(races)}건 내려받음 "
        f"(updatedAt={fields.get('updatedAt', '-')}, → {out_path})"
    )
    return 0


def cmd_upload(cfg: dict[str, str], races_path: Path, meta_path: Path) -> int:
    if not races_path.exists():
        raise RuntimeError(f"대회 일정 파일이 없습니다: {races_path}")
    if not meta_path.exists():
        raise RuntimeError(f"메타 파일이 없습니다: {meta_path}")

    races_text = races_path.read_text(encoding="utf-8")
    races = json.loads(races_text)
    if not isinstance(races, list) or len(races) < 30:
        raise RuntimeError(f"대회 일정이 {len(races) if isinstance(races, list) else '배열 아님'} 건이라 업로드를 중단합니다.")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))

    domestic_count = int(meta.get("domesticCount", sum(1 for r in races if not r.get("isOverseas") and r.get("region") != "해외")))
    overseas_count = int(meta.get("overseasCount", sum(1 for r in races if r.get("isOverseas") or r.get("region") == "해외")))
    total_count = int(meta.get("totalCount", len(races)))
    if total_count != len(races):
        raise RuntimeError(f"메타 totalCount({total_count})와 실제 대회 수({len(races)})가 다릅니다.")

    # 문자열은 최소화(compact)해서 문서 크기를 아낀다.
    compact_races_json = json.dumps(races, ensure_ascii=False, separators=(",", ":"))

    fields = {
        "racesJson": {"stringValue": compact_races_json},
        "updatedAt": {"stringValue": str(meta.get("updatedAt", ""))},
        "updatedAtIso": {"stringValue": str(meta.get("updatedAtIso", ""))},
        "source": {"stringValue": str(meta.get("source", ""))},
        "domesticCount": {"integerValue": str(domestic_count)},
        "overseasCount": {"integerValue": str(overseas_count)},
        "totalCount": {"integerValue": str(total_count)},
        "schemaVersion": {"integerValue": str(SCHEMA_VERSION)},
    }
    body = {"fields": fields}

    payload_bytes = len(json.dumps(body, ensure_ascii=False).encode("utf-8"))
    races_bytes = len(compact_races_json.encode("utf-8"))
    print(f"[크기] racesJson {races_bytes:,} bytes / 요청 본문 {payload_bytes:,} bytes (한도 {FIRESTORE_MAX_DOC_BYTES:,})")
    if payload_bytes >= SAFE_DOC_BYTES or payload_bytes >= FIRESTORE_MAX_DOC_BYTES:
        raise RuntimeError(
            f"문서가 너무 커서 업로드를 중단합니다 (요청 본문 {payload_bytes:,} bytes ≥ 안전 한도 {SAFE_DOC_BYTES:,})."
        )

    def do_patch():
        status, resp = http_json(document_url(cfg, with_key=True), method="PATCH", body=body, timeout=90)
        if status not in (200, 201):
            raise RuntimeError(f"HTTP {status}: {str(resp)[:300]}")
        return resp

    with_retries("Firestore 업로드", do_patch)
    print(
        f"[업로드] {COLLECTION_ID}/{DOCUMENT_ID} 저장 완료 "
        f"(국내 {domestic_count} + 해외 {overseas_count} = {total_count}건, "
        f"updatedAtIso={fields['updatedAtIso']['stringValue']})"
    )

    # 업로드 결과를 다시 GET해서 검증한다.
    doc = with_retries("Firestore 검증 읽기", lambda: fetch_document(cfg))
    if doc is None:
        raise RuntimeError("업로드 후 문서를 다시 읽지 못했습니다 (404).")
    saved = parse_fields(doc)
    errors: list[str] = []
    if saved.get("racesJson") != compact_races_json:
        errors.append("racesJson 내용 불일치")
    if saved.get("updatedAtIso") != fields["updatedAtIso"]["stringValue"]:
        errors.append("updatedAtIso 불일치")
    if saved.get("totalCount") != str(total_count):
        errors.append(f"totalCount 불일치({saved.get('totalCount')} != {total_count})")
    if saved.get("domesticCount") != str(domestic_count):
        errors.append(f"domesticCount 불일치({saved.get('domesticCount')} != {domestic_count})")
    if saved.get("overseasCount") != str(overseas_count):
        errors.append(f"overseasCount 불일치({saved.get('overseasCount')} != {overseas_count})")
    if errors:
        raise RuntimeError("검증 실패: " + ", ".join(errors))

    digest = hashlib.sha256(compact_races_json.encode("utf-8")).hexdigest()[:12]
    saved_races = json.loads(saved["racesJson"])
    print(
        f"[검증] GET 재확인 OK — {len(saved_races)}건, sha256:{digest}, "
        f"updatedAt={saved.get('updatedAt')}, updatedAtIso={saved.get('updatedAtIso')}, "
        f"source={saved.get('source')}"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="PaceMaster 대회 일정 ↔ Firestore(marathon_catalog/latest) 동기화")
    parser.add_argument("--fetch-previous", metavar="PATH", help="Firestore에 저장된 직전 대회 일정 JSON을 PATH로 내려받기")
    parser.add_argument("--upload", action="store_true", help="로컬 대회 일정 JSON을 Firestore에 업로드하고 재확인")
    parser.add_argument("--data", default=str(RACES_PATH), help="업로드할 scrapedMarathons.json 경로")
    parser.add_argument("--meta", default=str(META_PATH), help="업로드할 racesMeta.json 경로")
    args = parser.parse_args()

    if not args.fetch_previous and not args.upload:
        parser.print_help()
        return 2

    cfg = load_config()
    if args.fetch_previous:
        cmd_fetch_previous(cfg, Path(args.fetch_previous))
    if args.upload:
        cmd_upload(cfg, Path(args.data), Path(args.meta))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[실패] {exc}", file=sys.stderr)
        sys.exit(1)
