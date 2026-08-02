# 말문 (Malmoon) — 프로젝트 가이드

## 프로젝트 개요

한국어 어휘 학습을 위한 턴제 캐주얼 RPG. "말문이 트이다"에서 착안한 이름으로, 학습을 통해 말문이 트이는 여정을 그린다. Phaser 3 게임 엔진 기반으로 필드 탐험 + 몬스터(문제) 조우 + 턴제 전투 구조를 갖는다. K-Arena(미니게임 모음)와는 별도 브랜드/별도 프로젝트로, 스토리·성장 중심의 독립 앱이다.

**핵심 루프**: 필드 이동 → 몬스터 접촉 → 전투(문제풀이) → 경험치/골드/장비 획득 → 레벨업 → 상위 사냥터 해금

## 기술 스택

- Next.js 14 (App Router)
- Phaser 3 (게임 씬: TownScene, FieldScene, BattleScene)
- Firebase Firestore (유저 데이터, 장비, 랭킹, SRS 진행도)
- Firebase Realtime Database (마을 씬의 실시간 유저 위치/presence만 사용, 사냥터는 미사용)
- Gemini API (문제 생성/검증)
- Gumroad (유료 재화 결제, Merchant of Record)
- Vercel 배포

## 폴더 구조 원칙

```
src/
  app/                 # Next.js 라우트
  game/
    scenes/            # TownScene.ts, FieldScene.ts, BattleScene.ts
    entities/          # Player, Monster 클래스
    managers/          # MonsterSpawner, BattleManager
  lib/
    firebase.ts
    srs.ts              # SM-2 기반 SRS 로직 (공용)
    combat.ts           # 전투 판정 로직 (공용, 클라이언트/서버 양쪽에서 import 가능하게 순수함수로 작성)
    combatPower.ts       # 전투력 계산 공식
  types/
```

## 코딩 컨벤션

- 모든 재화/전투 판정은 반드시 서버(API route 또는 Cloud Function)에서 최종 검증. 클라이언트는 UI 반응만 담당하고 신뢰하지 않는다.
- Firestore 쓰기는 배치 최소화: 관련 필드는 한 문서에 묶어서 업데이트 (예: 전투 종료 시 exp/gold/SRS 갱신을 하나의 트랜잭션으로)
- 가챠 확률 계산 로직은 절대 클라이언트에 노출하지 않는다.
- UTF-8 인코딩, PowerShell 환경에서의 빌드 이슈에 주의 (기존 프로젝트 패턴 참고)

## 절대 하지 말아야 할 것

- API 키/Gumroad 시크릿 하드코딩 금지 (.env 사용)
- 클라이언트에서 직접 gold/gems 필드 증감 금지 (반드시 API route 경유)
- 몬스터 필드 동기화는 1단계에서 서버 권위 방식으로 구현하지 않는다 (유저별 로컬 인스턴스로 충분)

## 데이터 스키마 (핵심)

```
users/{uid}
  - level, exp, gold, gems
  - baseStats: { attack, defense, maxHp, maxMp }   # 레벨업 시 자동 증가
  - traits: { luck, speed, focus, vitality }         # 유저가 포인트 분배
  - traitPoints: number                               # 미분배 특성 포인트
  - skillPoints: number                               # 미분배 스킬 포인트
  - learnedSkills: { skillId: rank }                  # 전부 패시브
  - combatPower (캐싱, 장비/레벨/특성 변경 시에만 재계산)
  - equippedItems: { weapon, armor, accessory, title }

users/{uid}/vocabProgress/{itemId}
  - correctCount, wrongCount, easeFactor, lastReviewedAt, nextReviewDate

users/{uid}/inventory/{itemId}
  - acquiredAt, equipped, slot

equipment/{itemId}
  - slot, rarity, statType, statValue, upgradeLevel

maps/{mapId}
  - name, requiredLevel, tilemapUrl
  - spawnPoints: [{x, y, monsterType, questionPool, baseMonsterPower}]
  # 몬스터는 클라이언트 로컬에서 개별 패트롤 AI로 움직임 (서버 동기화 없음)
  # 유저 간 몬스터 공유 없음 — 각자 로컬 인스턴스

skills/{skillId}   # 전부 패시브
  - name, description
  - effectType: "critRateBonus" | "guardMercyChance" | "goldBonus" | "comboKeepCount"
  - valuePerRank, maxRank

rankings/{period}/{uid}
  - combatPower, level, updatedAt

transactions/{txId}
  - uid, gemsAdded, gumroadOrderId, createdAt

gachaPulls/{pullId}
  - uid, itemId, rarity, cost, createdAt (서버 계산 결과만 기록)
```

## 전투 판정 기준

```
공격 성공 = 정답
공격 실패 = 오답 또는 시간초과
크리티컬 = 제한시간 50% 이내 정답 (데미지 1.5배)

방어 성공 = 정답 (데미지 (80% + focus특성보정) 감소)
방어 실패 = 오답 또는 시간초과 (데미지 100%, guardMercy 스킬 발동 시 50% 무효 확률)
```

## 사냥터 조우 판정

```
전투력비 = 유저combatPower / 몬스터baseMonsterPower

전투력비 >= 1.5   → 조우 없음 (통과, 데미지 없음)
0.7 ~ 1.5         → 확률 조우 (40~60%, 거리/난이도로 조정 가능)
전투력비 < 0.7    → 강제 조우, 패배 시 exp 감소 + 마을로 강제 귀환
```
- 판정은 접촉 시 클라이언트에서 계산 (서버 검증 불필요, 전투 결과만 서버에서 검증)

## 특성(traits) → 스탯 반영 공식

```
speed    → 제한시간 = baseTime + (speed × 0.5초)
luck     → 크리티컬 확률 = baseCritRate + (luck × 0.5%p) + 스킬보너스
focus    → 방어 성공 시 데미지 경감률 = 80% + (focus × 1%p)
vitality → maxHp = baseMaxHp × (1 + vitality × 0.02)
```

## 패시브 스킬 (1차 4종)

| skillId | 효과 | 랭크당 | 최대랭크 |
|---|---|---|---|
| critBoost | 크리티컬 확률 증가 | +3%p | 5 |
| guardMercy | 방어 실패 시 확률로 데미지 50% 무효 | 확률 +4%p | 5 |
| goldFinder | 전투 승리 골드 획득량 증가 | +5% | 5 |
| comboKeeper | 오답 발생해도 콤보 유지 | 유지가능 오답 +1회 | 2 |

## 프로젝트 현황

- C드라이브 `mal-moon` 폴더 생성 완료
- Firebase 프로젝트 생성 완료 (프로젝트명: mal-moon)
- Next.js 14 초기 셋업 완료 (Claude Code 세션에서 `package.json` 존재 여부 재확인 필요)
- `.env.local`에 Firebase 키 입력 완료
- Git 저장소 생성 완료: https://github.com/kfltchJUNO/mal-moon.git
- 1단계 문제 데이터: 신규 제작 예정 (아래 "문제 데이터 제작 가이드" 참고)
- 도트 스프라이트: 신규 제작 예정 (아래 "에셋 제작 가이드" 참고)

## 문제 데이터 제작 가이드

- Gemini Gem "말문 어휘 문제 메이커" 활용: 난이도/주제만 짧게 요청하면 규칙(TOPIK 난이도별 어휘/뜻풀이 제한, JSON 형식) 자동 적용
- 생성된 JSON은 `data/seeds/{난이도}{순번}.json`으로 저장 (예: 초급001.json, 초급002.json, 중급001.json)
- 저장 전 JSON 문법 유효성 확인 필수
- 필드 구조: word, meaning, exampleSentence, difficulty, questionType, choices
- 시딩 스크립트는 `scripts/seedQuestions.ts` 정도로 별도 위치에 두고, 프로덕션 코드와 분리

## 에셋 제작 가이드 (도트 캐릭터/몬스터)

**아트 컨셉**: 한국 전래동화 속 세상. 정겹고 신비로운 분위기 + 귀엽고 캐주얼한 톤. 2~3등신 SD 캐릭터, 한복 모티프 의상에 오방색 포인트, 옷자락/몬스터 문양에 은은한 야광·보라빛 디테일. 몬스터는 도깨비/구미호 등 설화 모티프 + 몸에 한글 자모 문양(학습 어휘와 연결되는 핵심 아이덴티티 장치).

**Gemini Gem 활용**
- "말문 캐릭터 스프라이트 메이커": 캐릭터 종류/포즈만 요청하면 스타일 가이드 자동 적용
- "말문 몬스터 스프라이트 메이커": 몬스터 모티프 + 새길 한글 자모만 요청하면 자동 적용, 난이도 구간별 디테일/채도 자동 조정
- 두 Gem 모두 지식(Knowledge) 파일로 기존 생성 이미지 1~2장을 넣어두면 스타일 일관성 유지에 도움

**도구 (무료 크레딧 활용, 완전 무료 장기 사용은 불가 — 소량 프로토타입용으로 우선 활용)**
- PixelLab.ai: 방향별 회전, 애니메이션(걷기/공격) 생성에 특화. 무료 체험 후 소액 구독 전환 가능성 있음
- Retro Diffusion: 신규 가입 시 무료 크레딧 제공, 이후 종량제 과금이라 소량 제작에 유리
- Gemini Gem으로 컨셉/스타일 러프를 먼저 뽑고, 실제 게임용 스프라이트시트/그리드 정렬은 위 전용 도구로 마무리하는 워크플로우 추천

**프롬프트 작성 시 필수 키워드**
`pixel art`, `32x32`, `sprite sheet`, `walk cycle 4 directions`, `transparent background`, `flat colors, no gradient`, `no anti-aliasing`

**진행 순서**
1. 캐릭터 1종으로 스타일 확정 (idle + 4방향 걷기)
2. 몬스터는 동일 스타일 유지하며 실루엣/색상/문양(한글 자모)만 변형해 종류 늘리기 (제작 비용 절감)
3. 1단계는 도형 placeholder로 개발 진행, 스타일 확정과 병행

## 현재 개발 단계

**1단계**: 코어 전투 루프 + 도감(SRS) + 초급 사냥터 1개
**2단계 (예정)**: 몬스터 패트롤 AI, 전투력 기반 조우 판정, 레벨업 스탯 성장, 특성/패시브 스킬 시스템
**3단계 이후 (미착수)**: 마을 씬 RTDB 동기화, 장비 상점/가챠, Gumroad 연동, 전투력 랭킹
