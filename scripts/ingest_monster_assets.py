#!/usr/bin/env python3
"""몬스터 원본 이미지 인제스트 스크립트 (rembg AI 배경 제거)

사용법: npm run ingest-monster-assets

data/raw-assets/monsters/{사냥터순번}_{난이도}_{몬스터이름}.png 를 읽어서
  1) rembg(u2net)로 배경 제거 — 단색/그라데이션 오라/체크무늬 등 배경이 균일하지 않아
     캐릭터 인제스트 스크립트처럼 색상 키(크로마키) 방식은 못 씀
  2) 투명 여백을 trim하고 웹 배포에 적합한 크기로 리사이즈 + PNG 압축
  3) 표준 영문 파일명으로 public/assets/monsters/에 저장
  4) data/asset-manifest.json의 "monsters" 섹션에 기록 (ingestCharacterAssets.ts가 쓰는
     "characters" 섹션은 건드리지 않도록 읽어서 병합)
  5) 파일명 파싱에 실패한 파일은 콘솔에 목록으로 보고

배경 제거 모델 선정 과정(떼쟁이달토끼 이미지로 비교 테스트):
- isnet-anime(애니메이션 특화): 몬스터 대부분을 배경으로 오판(투명 픽셀 99%+) — 탈락
- u2net(범용, 최초 시도): 배경/몬스터 비율은 합리적이었지만, 오라가 특히 진한 쪽
  귀 윗부분이 배경으로 오인식되어 통째로 잘려나감 — 탈락
- u2net + alpha_matting: 처리 시간만 6배(3.4s -> 22s) 늘고 개선 없음, threshold를
  낮추면 이번엔 배경이 거의 안 지워짐 — 탈락
- u2net + post_process_mask: 배경이 거의 안 지워짐 — 탈락
- silueta: 배경 제거는 깨끗하지만 귀 잘림 문제는 그대로 — 탈락
- **isnet-general-use(일반 목적)**: 배경 깔끔하게 제거되고 귀도 온전히 보존됨 — 채택
"""
import datetime
import io
import json
import re
import sys
from pathlib import Path

if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")

from PIL import Image  # noqa: E402  (인코딩 설정 이후 임포트)
from rembg import new_session, remove  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw-assets" / "monsters"
OUT_DIR = ROOT / "public" / "assets" / "monsters"
MANIFEST_PATH = ROOT / "data" / "asset-manifest.json"

# 웹 배포에 적합하도록: 투명 여백을 trim(살짝 여유 패딩)하고, 최대 변 길이를 제한하고,
# PNG를 최대 압축으로 저장한다. 캐릭터 인제스트 스크립트(ingestCharacterAssets.ts)와 동일 기준.
# 실제 게임 내 최대 표시 크기는 BattleScene 몬스터 아바타(100px) 정도라 256이면 여유 충분.
MAX_DIMENSION = 256
TRIM_PADDING = 12


def finalize_image(png_bytes: bytes) -> bytes:
    img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    alpha = img.split()[-1]
    bbox = alpha.getbbox()
    if bbox:
        w, h = img.size
        bbox = (
            max(0, bbox[0] - TRIM_PADDING),
            max(0, bbox[1] - TRIM_PADDING),
            min(w, bbox[2] + TRIM_PADDING),
            min(h, bbox[3] + TRIM_PADDING),
        )
        img = img.crop(bbox)

    w, h = img.size
    scale = min(1.0, MAX_DIMENSION / max(w, h))
    if scale < 1.0:
        new_size = (max(1, round(w * scale)), max(1, round(h * scale)))
        img = img.resize(new_size, Image.LANCZOS)

    out = io.BytesIO()
    img.save(out, format="PNG", optimize=True, compress_level=9)
    return out.getvalue()

TIER_MAP = {
    "초급": {"level": 1, "name": "beginner"},
    "중급": {"level": 2, "name": "intermediate"},
    "고급": {"level": 3, "name": "advanced"},
    "최상급": {"level": 4, "name": "boss"},
}

# 8종 몬스터 이름 -> 로마자 슬러그 명시적 매핑.
# 한글 로마자 변환은 음운 규칙(연음, 격음화 등)이 많아 자동화하면 오히려 부정확해지기 쉬워서
# CLAUDE.md 세계관에 등장하는 이름들을 직접 표기했다(국어의 로마자 표기법 준용, 발음 기준).
# "불가사리"가 두 몬스터(먹물/지식의)에 겹치므로 접두 수식어까지 포함해 구분했다.
MONSTER_NAME_SLUGS = {
    "떼쟁이달토끼": "ttejaengi_daltokki",
    "새내기도깨비": "saenaegi_dokkaebi",
    "길잃은구미호": "gilireun_gumiho",
    "장난꾸러기장승": "jangnankkureogi_jangseung",
    "게으른저승사자": "gaeeureun_jeoseungsaja",
    "바위산신령": "bawi_sansillyeong",
    "먹물불가사리": "meokmul_bulgasari",
    "지식의불가사리": "jisigui_bulgasari",
}

FILENAME_RE = re.compile(r"^(\d+)_([가-힣]+)_(.+)\.png$", re.IGNORECASE)


def parse_filename(filename: str):
    m = FILENAME_RE.match(filename)
    if not m:
        return None, "파일명 패턴({사냥터순번}_{난이도}_{몬스터이름}.png)과 맞지 않음"

    sort_index_str, tier_kr, monster_name = m.groups()

    tier = TIER_MAP.get(tier_kr)
    if not tier:
        return None, f'알 수 없는 난이도 표기: "{tier_kr}" (초급/중급/고급/최상급 중 하나여야 함)'

    slug = MONSTER_NAME_SLUGS.get(monster_name)
    if not slug:
        return None, f'몬스터 이름 "{monster_name}"에 대한 로마자 슬러그 매핑이 없음 — MONSTER_NAME_SLUGS에 추가 필요'

    return {
        "sourceFile": filename,
        "sortIndex": int(sort_index_str),
        "tierLevel": tier["level"],
        "tierName": tier["name"],
        "tierLabel": tier_kr,
        "monsterName": monster_name,
        "slug": slug,
    }, None


def standard_filename(parsed: dict) -> str:
    return f'monster_tier{parsed["tierLevel"]}_{parsed["slug"]}.png'


def main():
    if not RAW_DIR.exists():
        print(f"[ingest] {RAW_DIR} 폴더가 없습니다.")
        sys.exit(1)

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    files = sorted(p.name for p in RAW_DIR.glob("*.png"))
    if not files:
        print(f"[ingest] {RAW_DIR}에 png 파일이 없습니다.")
        sys.exit(1)

    parsed_list = []
    failures = []
    for f in files:
        parsed, reason = parse_filename(f)
        if parsed is None:
            failures.append({"sourceFile": f, "reason": reason})
        else:
            parsed_list.append(parsed)

    print("[ingest] rembg 모델 로드 중 (isnet-general-use)...")
    session = new_session("isnet-general-use")

    manifest_entries = []
    for parsed in parsed_list:
        src_path = RAW_DIR / parsed["sourceFile"]
        out_file = standard_filename(parsed)
        out_path = OUT_DIR / out_file

        print(f"[ingest] 처리 중: {parsed['sourceFile']} -> {out_file}")
        with open(src_path, "rb") as fp:
            input_bytes = fp.read()
        output_bytes = remove(input_bytes, session=session)
        output_bytes = finalize_image(output_bytes)
        with open(out_path, "wb") as fp:
            fp.write(output_bytes)

        manifest_entries.append(
            {
                "file": out_file,
                "sortIndex": parsed["sortIndex"],
                "tierLevel": parsed["tierLevel"],
                "tierName": parsed["tierName"],
                "tier": parsed["tierLabel"],
                "monsterName": parsed["monsterName"],
                "sourceFile": parsed["sourceFile"],
                "background": "ai-removed",
            }
        )

    # characters 섹션은 ingestCharacterAssets.ts가 관리하므로 건드리지 않도록 병합
    existing = {}
    if MANIFEST_PATH.exists():
        try:
            with open(MANIFEST_PATH, "r", encoding="utf-8") as fp:
                existing = json.load(fp)
        except json.JSONDecodeError:
            existing = {}

    existing["generatedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    existing["monsters"] = manifest_entries

    with open(MANIFEST_PATH, "w", encoding="utf-8") as fp:
        json.dump(existing, fp, ensure_ascii=False, indent=2)

    print(f"\n[ingest] 완료: {len(manifest_entries)}개 이미지 처리 -> {OUT_DIR}")
    print(f"[ingest] 매니페스트 갱신: {MANIFEST_PATH}")

    if failures:
        print(f"\n[ingest] 처리 실패한 파일 {len(failures)}건 — 파일명 또는 매핑 보완 필요:")
        for f in failures:
            print(f'  - {f["sourceFile"]}: {f["reason"]}')
    else:
        print("[ingest] 파싱 실패 없음")


if __name__ == "__main__":
    main()
