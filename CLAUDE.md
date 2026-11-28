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
- Firebase App Hosting 배포 (Vercel 아님 — 이유는 "배포 전략" 섹션 참고)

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

## 폰트 (Pretendard, 결정사항)

- **문제**: BattleScene 등 모든 Phaser 씬의 `this.add.text()`가 `fontFamily`를 지정하지 않아 Phaser 기본값(`'Courier'`)으로 렌더링되고 있었음 — Courier는 한글 글리프가 없어 브라우저가 폴백 폰트를 골라 쓰는데, 완성형 음절은 그럭저럭 렌더링되지만 **자모 단독 문자**(ㄱㄴㄹ 등 Hangul Compatibility Jamo, U+3131 계열)는 다른 폴백 경로를 타면서 작고 각진 폰트로 눈에 띄게 깨짐(BattleScene 승리 시 "자모 획득: ㄱ ㄴ ..." 메시지에서 발견)
- **폰트 자체**: Pretendard를 `public/fonts/Pretendard-Regular.woff2`/`Pretendard-Bold.woff2`로 셀프호스팅(CDN 아님 — 배포 서버 외부 의존성을 늘리지 않으려는 기존 방침과 동일선상, `data/raw-assets`처럼 원본을 따로 보관할 필요 없이 이미 웹 배포용으로 나온 완성 파일이라 `public/`에 바로 둠). `npm install pretendard`로 실제 woff2 파일만 추출해서 복사한 뒤 패키지 자체는 다시 제거(런타임에 import하는 게 아니라 파일만 필요했음, `node_modules` 불필요한 용량 증가 방지). Variable font(2MB, 전체 굵기 커버) 대신 Regular+Bold 정적 2종(합 1.5MB)만 선택 — 지금 게임 텍스트에 두 굵기 이상 쓰는 곳이 없어서 충분
- **CSS**: `globals.css`에 `@font-face` 2개(400/700) 선언, `body` 기본 `font-family`도 Pretendard로 교체(React/DOM UI 전체에 적용, Phaser 캔버스와 별개)
- **Phaser 적용**: `src/game/textStyle.ts`의 `createTextStyle()` 헬퍼(`fontFamily: "Pretendard, sans-serif"` 기본 병합)를 BattleScene/TownScene/FieldScene/TutorialScene의 모든 `this.add.text()` 호출에 일괄 적용 — 새 씬을 만들 때도 반드시 이 헬퍼를 거쳐야 함(직접 `{fontSize, color}` 객체를 넘기면 다시 Courier로 깨짐)
- **로드 타이밍**: `webfontloader` 패키지로 `PhaserGame.tsx`가 `WebFont.load({ custom: { families: ["Pretendard"] } })`의 `active`/`inactive` 콜백을 기다린 뒤에야 `new Phaser.Game(config)`을 생성하도록 변경(기존엔 컴포넌트 마운트 즉시 게임 생성) — 폰트 로드 실패 시에도 `inactive` 콜백에서 게임은 정상 부팅됨(무한 대기 방지). `urls` 옵션은 생략(globals.css에 이미 `@font-face` 선언돼 있어서 family 이름만으로 로드 완료 감지 가능, webfontloader 공식 문서상 지원되는 사용법)
- **검증**: 이 환경은 Browser pane 프레임 컴포지팅이 비활성 상태라 일반 스크린샷이 막혀 있어서, Phaser 게임 루프를 수동으로 스텝시키고(`game.loop.step()`) 캔버스를 `toDataURL()`로 직접 캡처해 확인. 자모 단독 문자 포함 승리 메시지가 수정 전/후 각각 다른 폰트로 깨짐→정상 렌더링되는 것을 스크린샷으로 대조 확인 완료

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

## 캐릭터 커스터마이징 & 장비 레이어링 (결정사항)

**12.3단계 갱신(대규모 확장 1단계)**: 아래 "초기 캐릭터 생성 옵션"의 자유 조합 방식은 폐기됐다.
어학원 실사용을 앞두고, 11.1~12.2단계에서 픽셀 단위로 재검증을 마친 조합 6개(성별당 3개)만
프리셋으로 고정 — 조합이 늘어날수록 커지는 QA 부담보다 검증된 조합만 노출하는 안정성을 우선한
결정. `src/types/character.ts`의 `CHARACTER_PRESETS`(6종 고정) + `getPresetAppearance(presetId)`가
전부이고, `users/{uid}/characters/{characterId}.presetId` 하나만 저장한다(아래 "학습 트랙 &
관리자 학번 배정" 섹션 참고). Player.ts/CharacterLayeredPreview.tsx 등 실제 렌더링 파이프라인은
`CharacterAppearance`(gender/hairStyle/eyeShape/skinTone/hairColor) 형태를 그대로 계속 소비하므로
`getPresetAppearance()`로 복원만 해주면 되고 코드 변경이 필요 없었다 — Firestore가 아니라
registry/props로 이미 해석된 값을 받는 구조였던 덕분. 마이그레이션은
`scripts/migrateToPresetsAndTracks.ts`(`npm run migrate:presets-tracks`)가 처리: 기존 캐릭터의
외형이 프리셋 중 하나와 정확히 일치하면 그 `presetId`, 아니면 `{gender}_1`로 폴백, 이전 개별
필드는 삭제. 아래 "초기 캐릭터 생성 옵션"/스키마는 프리셋이 나오기 전의 설계 히스토리로 남겨둔다.

**초기 캐릭터 생성 옵션 (폐기된 자유 조합 설계 — 히스토리 참고용)**
- 성별/헤어스타일: 남 2종 + 여 2종 (개별 스프라이트)
- 눈 모양: 성별별 2종씩, 총 4종 (개별 스프라이트, 헤어와 별도 레이어로 분리해 조합)
- 피부색: 3~4단계 (팔레트 스왑, 별도 스프라이트 불필요)
- 머리색: 기본 4~5색 무료 + 특수색(그라데이션/야광 등) 추후 유료 (팔레트 스왑)
- 체형은 고정 (제작 비용 대비 개성 표현 효율 낮다고 판단)

```
users/{uid}
  - activeCharacterId: string | null   // 현재 선택된 캐릭터

users/{uid}/characters/{characterId}   // 계정당 최대 3슬롯 — 12.3단계부터 실제로는 presetId만 저장
  - presetId: "male_1" | "male_2" | "male_3" | "female_1" | "female_2" | "female_3"
  - createdAt: number
  - nickname: string
  - outfitTier: number
  - pendingOutfitTier: number | null
```
7단계에서 원안(단일 `appearance` 필드)을 서브컬렉션으로 구현 완료(`src/types/character.ts`, `/api/character/create`, `/api/character/select`). 레벨/골드/장비 등 진행도는 캐릭터별이 아니라 `users/{uid}` 루트(계정 단위)에 남는다. 닉네임은 캐릭터 문서가 아니라 `users/{uid}.nickname`(계정 단위)에 있다 — 아래 "닉네임/캐릭터 이름 분리" 섹션 참고(7단계에서 캐릭터별 닉네임은 만들지 않기로 확정).

**장비 레이어링 (방어구=의상 슬롯)**
- 캐릭터는 베이스(얼굴/헤어/체형) + 장비 레이어(무기/방어구/장신구/칭호) 합성 방식
- 시작 복장: 소박한 커먼 등급 의상 (신규 제작 필요)
- 기제작된 화려한 한복 스프라이트("남성기본.png" 등): 레어~에픽 등급 방어구 아이템으로 재활용 등록
- 배경 투명화 이슈: Gemini 생성 이미지는 체크무늬가 그림으로 찍혀 나와 실제 알파 채널이 아닌 경우 있음 → remove.bg 또는 Retro Diffusion Pixel Art Fixer로 후처리 필요. 재생성 시 Gem 프롬프트에 "solid magenta/green background (chroma key), NOT checkered pattern" 명시 권장

## 자모 드랍 & 단어 조합 시스템 (신규 설계)

**목적**: 몬스터 처치 보상에 학습 콘텐츠와 직결된 수집 요소를 추가. 향후 반복 퀘스트(일일/주간)와 메인 퀘스트 진행 게이트로 활용 예정.

**자모 티어 (필드 난이도와 연동, 색상으로 구분)**
| 티어 | 색상 | 포함 자모 | 등장 필드 |
|---|---|---|---|
| grayscale | 회색 | ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅍ, ㅏㅣㅗㅓㅜㅡㅠ (beginner보다 축소된 구성 — 대규모 확장 2단계 신규, 12.6단계에서 자모 챌린지 완주 가능성 확보 위해 자음 3종+모음 5종 targeted 추가) | 왕초보 들판(absoluteBeginner 트랙 기본 진입) |
| beginner | 초록 | ㄱㄴㄷㄹㅁㅂㅅㅇㅎ, ㅏㅓㅗㅜㅡㅣ (기초 자음+단모음) | 마을 근교 들판 |
| intermediate | 파랑 | ㅈㅊㅋㅌㅍ, ㅐㅔㅑㅕㅛㅠ (거센소리+이중모음 일부) | 오래된 숲 |
| advanced | 보라 | ㄲㄸㅃㅆㅉ, ㅘㅙㅚㅝㅞㅟㅢ (된소리+복잡 이중모음) | 폐허 유적 |
| topTier | 금색 | 겹받침(ㄳㄵㄶㄺ 등) | 시련의 탑 |

- 몬스터는 자신이 속한 사냥터 티어의 자모만 드랍 (티어 간 섞이지 않음)
- 티어 내에서도 실제 사용 빈도 기준으로 차등 확률 (예: beginner 내에서도 ㅇ,ㅏ가 ㅁ보다 흔함)
- 크리티컬(빠른 정답) 시 자모 드랍 확률도 함께 상승 (전투 템포 개선과 연동)

**단어 조합 챌린지**
- 목표 단어는 필요한 자모의 최고 티어를 기준으로 난이도 분류 (예: 고급 자모가 1개라도 필요하면 advanced 챌린지)
- 일일/주간/메인 퀘스트에서 "이 단어를 완성하라" 형태로 제시

**먹물방울 (여분 자모 → 재료 전환, 세계관 연결: 먹물 불가사리가 삼킨 단어의 잔재)**
- 같은 자모를 일정 개수 초과 보유 시(예: 5개 초과분부터) 여분만 "먹물방울"로 전환 가능 (목표 단어용 자모까지 실수로 소모되는 것 방지)
- 먹물방울은 자모의 티어를 물려받음 (beginner 자모 → beginner 먹물방울)
- 정제(가챠): 먹물방울 N개 소모 → 같은 티어 랜덤 자모 95%, 한 단계 위 티어 랜덤 자모 5%
- topTier 먹물방울은 승급 대상 없음(최고 티어), 100% 같은 티어 내 랜덤
- 승급은 딱 한 단계 위까지만 허용 (beginner→intermediate는 가능, beginner→advanced 불가) — 사행성 파밍 방지

**스키마**
```
users/{uid}/jamoInventory/{tier}_{jamo}
  - count: number

users/{uid}/inkDroplets/{tier}
  - count: number

wordChallenges/{challengeId}
  - targetWord, tier, requiredJamo: [{jamo, tier, count}], reward

maps/{mapId}.spawnPoints[]
  - jamoDropTier: "beginner" | "intermediate" | "advanced" | "topTier"

POST /api/jamo/convert-to-droplet  { tier, jamo, amount }
POST /api/jamo/refine-droplet      { tier, dropletCost }
```

**향후 확장 여지**: 먹물방울을 활용한 특수 장비 제작 등 (미확정)

## 전투 템포 조정 방향

현재 전투가 길게 느껴진다는 피드백 반영. 자모 시스템 도입과 함께 조정 예정:
- 몬스터 HP 총량 하향 조정, 대신 몬스터 종류를 늘려 "여러 마리를 빠르게 처치"하는 리듬으로 전환
- 연출 애니메이션(`flashAndShake` 등) 시간 단축 검토
- 초급 구간 문제 제한시간 조정 검토(현재 5~10초 → 더 타이트하게)
- 저레벨 몬스터는 방어 턴(몬스터 반격) 생략하는 옵션 검토

## 부가 수익 방안 (가챠/장비 판매 부진 시 대비)

우선순위 순:
1. **리워드 광고**: 부활(이미 계획됨) 외에 "자모 2배 획득", "일일 퀘스트 추가 시도" 등으로 확장
2. **시즌 패스**: 기존 4주 시즌 이벤트에 유료 트랙 추가(무료 트랙+유료 트랙 이원화), 가챠보다 확정 보상이라 결제 저항 낮음
3. **편의성 판매(확률 없는 직접 구매)**: 자모 인벤토리 슬롯 확장, "부족한 자모 1개 구매권" 등 — 특히 자모 시스템과 자연스럽게 연결됨
4. **코스메틱 확장**: 자모 타일 UI 스킨 등 추가 카테고리
5. **(장기) 교육 시장 B2B**: 학원/기관용 라이선스(교사가 여러 학생 진도 관리하는 대시보드) — 게임이 자리잡은 후 검토, 지금은 메모만

## UI 패널 (단축키 고정)

| 키 | 패널 | 비고 |
|---|---|---|
| I | 인벤토리 | 소유 아이템 전체, 강화/판매(추후) |
| E | 장비 | 4슬롯(무기/방어구/장신구/칭호) 장착, 인벤토리와 연동 |
| T | 스탯 및 특성 | baseStats 확인 + traitPoints 분배 |
| K | 스킬 | 패시브 스킬 목록 + skillPoints 분배 |

- ESC로 전체 패널 닫기, 패널 열려 있는 동안 필드 이동/전투 진입 차단
- 모바일 대응 시 하단 아이콘 4개로 동일 기능 제공 (추후)

## 사운드 계획

**필드별 BGM**: Suno AI로 생성 (초급/중급/고급/보스전/마을 5종, 프롬프트는 별도 문서 참고). 대안으로 itch.io 무료 칩튠 BGM 팩 활용 가능. Audacity로 루프 포인트 후처리 필요할 수 있음.

**효과음(SFX)**: 정답/오답/크리티컬/레벨업/아이템 획득 등 핵심 5~6종. freesound.org 또는 itch.io SFX 팩에서 조달, 라이선스(CC) 확인 필수.

**몬스터/캐릭터 음성**: 제작 난이도 높음. 우선순위 최하. 초반엔 말풍선+텍스트 이펙트로 대체, 이후 ElevenLabs로 짧은 의성어 클립 정도만 검토. 실제 대사 음성은 후순위.

## 퀘스트 시스템

**반복 퀘스트 (우선 구현 대상)**
| 종류 | 예시 | 보상 |
|---|---|---|
| 일일 | 문제 10개 풀기, 몬스터 5마리 처치 | 골드 + 가챠권 |
| 주간 | 특정 테마 어휘 30개 복습 완료 | 다이아 소량 + 장비 상자 |
| 월간 | 도감 완성도 XX% 달성 | 에픽 등급 아이템 확정 |

**메인 퀘스트(스토리라인)**: 콘텐츠 제작량이 커서 다음 단계에서 별도로 설계 진행 예정. 방향성만 메모 — NPC 대화를 상황별 어휘/높임법 선택지로 구성해 "노가다가 아닌 학습"이 되도록 하고, 스토리 진행에 따라 새 마을이 해금되는 구조. 반복 퀘스트부터 먼저 구현하고, 메인 스토리는 마을 시스템이 갖춰진 뒤 별도 트랙으로 진행.

## 메인 화면 / 캐릭터 생성 디자인

- 로그인 화면: 마을 원경 도트 일러스트 배경 + 은은한 파티클, "시작하기" 버튼 하나 (익명 로그인 자동 처리, 추후 "계정 연결" 보조 버튼 추가)
- 캐릭터 선택: 계정당 3슬롯, 빈 슬롯은 "+"로 생성 유도
- 캐릭터 생성: 헤어스타일/눈 모양/피부색/머리색을 좌우 화살표로 넘기며 실시간 미리보기

## 마을 컨셉 (다중 마을, 서로 다른 분위기)

| 마을(가칭) | 분위기 | 모티프 | 해금 조건 |
|---|---|---|---|
| 첫마을 | 정겹고 소박한 촌락 | 초가집, 장터 | 기본 |
| 달빛나루 | 신비롭고 몽환적, 밤 테마 | 강가 나루터, 은하수 | 레벨 15 (14단계로 구현됨) |
| 불꽃대장간마을 | 활기차고 뜨거움 | 대장간, 불의 신 설화 | 중급 사냥터 클리어 |
| 구름산성 | 웅장하고 고요함 | 산성, 신선 사상 | 고급 사냥터 클리어 |

첫마을 NPC 예시: 방물장수(상점), 옛이야기 할머니(메인 퀘스트 전달자, 추후), 서당 훈장님(튜토리얼/도감 안내)

달빛나루 NPC(14단계로 대사만 구현): 뱃사공 은가람(지역 이동/스토리 진행 — 실제 이동 기능은 미착수), 주모 달분이(휴식/체력 회복 — 실제 회복 기능은 미착수)

## 신규 마을 구축 체크리스트 (14단계 — 달빛나루 파일럿에서 확립, 불꽃대장간마을/구름산성에 재사용)

첫마을(TownScene)의 구조를 새 마을에 옮길 때 실제로 필요했던 단계만 순서대로 정리 — 달빛나루 세션에서
그대로 밟았던 경로다. "사냥터 연결/상점 등 부가 기능 없이 NPC 대화만 가능한 마을"을 만드는 최소 범위 기준.

1. **원화 인제스트 스크립트 작성**: `data/raw-assets/map/{마을명}.png`가 첫마을.png/초급사냥터.png 같은
   균일 128px 그리드 시트인지 먼저 확인(sharp `metadata()`로 width/height가 128의 배수인지) — 맞으면
   `ingestMapAssets.ts`의 `buildTileset()` 패턴(`col*GRID_CELL+margin` 크롭)을 그대로 재사용. **아니라면**
   (달빛나루.png처럼 도크/보트/랜턴 등이 자유 배치된 혼합 레퍼런스 시트라면) Read 도구로 원화를 직접
   열어본 뒤, 걸어보고 싶은 "반복 타일링 가능한 바닥 구획"을 찾아 좌표를 실측 크롭 — 작은 크기로 잘라
   Read로 확인 → 안 맞으면 좌표 조정 → 재확인을 반복하는 방식(이번엔 3~4회 정도 걸림). 기본/변형1/변형2
   3종을 32px로 리사이즈해 `town_tiles.png`와 동일한 3x1 가로 스트립으로 합성, `public/assets/tilesets/{마을명}/{마을명}_tiles.png`에 저장.
   신규 npm 스크립트로 등록(`ingest-{마을명}-assets`).
2. **NPC 원화 확인**: `data/raw-assets/characters/`, `data/raw-assets/npc/` 등을 이름으로 grep/find해서
   실제 이미지가 있는지 **먼저 확인**(없는데 있다고 가정하고 진행하지 말 것 — 달빛나루의 은가람/달분이는
   이번 세션 기준 원화가 존재하지 않아 색상 원 placeholder로 진행했다). 있으면 `ingestTownNpcAssets.ts`
   패턴(마젠타 배경 제거 + `removeStrayBlobs`) 재사용. 없으면 `NpcDef`에 `portraitTextureKey`를 아예
   생략 — 씬의 렌더링 함수가 이미 "없으면 색상 원" 폴백을 갖고 있어 코드 변경 없이 자연스럽게 동작한다.
   나중에 원화가 들어오면 그 필드만 채우면 됨.
3. **신규 씬 파일 작성**(`src/game/scenes/{마을명}TownScene.ts`): TownScene.ts를 뼈대로 복사해 범위에
   맞게 덜어낸다 — 이번 요청처럼 "대화만 가능한 공간"이면 명예의 전당/자모비 상시 NPC/복장 선물
   이벤트/장식 소품은 전부 빼고 타일맵+플레이어+NPC 2종+포탈만 남긴다(공유 베이스 클래스로 추출하지
   않고 씬마다 통째로 복제 — 기존 TutorialScene도 TownScene과 코드 공유 없이 독립적으로 있어 같은
   컨벤션). BGM은 전용 트랙이 없으면 `town_common`을 그대로 재사용(신규 `MapBgmKey` 값 추가는 실제
   트랙이 생긴 뒤).
4. **`config.ts`에 씬 등록**: import + `scene: [...]` 배열에 추가(배열 순서는 index 0만 부팅 씬으로
   의미가 있고 그 외는 순서 무관).
5. **첫마을(또는 적절한 마을)에 게이팅 포탈 추가**: TownScene의 `checkAdvancedPortal()`(거리 기반 힌트
   텍스트 + bounds-intersection 전환)을 그대로 복제해 `check{마을명}Portal()` 신규 — 목적지가
   FieldScene이 아니라 마을 씬이므로 `registry`의 `mapSpawnPoints`/`mapBgmKey`/`currentMapId`는 건드리지
   않고 `this.scene.start("{마을명}TownScene")`만 호출. 좌표는 기존 포탈/NPC/소품과 최소 70~100px
   이격(기존 세션들의 실측 기준 그대로) — TownScene이 이미 꽤 붐벼서 빈 공간을 찾기 까다로우면
   상단 구석(예: 폐허 유적 포탈 옆)이 그나마 여유 있다.
6. **새 마을 안에 첫마을로 돌아가는 포탈**: 레벨 게이팅 없이(왔던 길을 막을 이유 없음) 상단 중앙 등
   눈에 띄는 자리에 배치, `this.scene.start("TownScene")`으로 즉시 전환.
7. **`maps/{mapId}` 문서로 requiredLevel 게이팅**: 마을은 사냥터가 아니라 `spawnPoints`가 필요 없지만,
   `MapDoc` 스키마를 그대로 재사용해 `spawnPoints: []`, `bgmKey`는 씬이 실제로 안 읽더라도 스키마상
   채워야 하니 재생 중인 BGM 키를 그대로 적어둔다. `requiredLevel`만 씬이 실제로 참조. `seedMap.ts`에
   문서 추가 + `npm run seed:map`.
8. **`play/page.tsx` → `PhaserGame.tsx` → registry 배선**: `maps/{mapId}`에서 `requiredLevel`만 fetch,
   `{마을명}RequiredLevel` state → `PhaserGame` prop → `game.registry.set()` — `advancedFieldRequiredLevel`과
   완전히 동일한 3단 배선 패턴. 로딩 가드 조건문에도 `=== null` 체크 추가 잊지 말 것.
9. **검증**: 이 환경은 Browser pane 프레임 컴포지팅이 비활성이라(반복적으로 겪은 제약) 일반 조작으로는
   Phaser의 requestAnimationFrame 루프 자체가 안 돈다 — `window.__debugGame`(임시 훅) 확보 후
   `game.loop.step(performance.now())`를 수동으로 1~2회 호출해야 `scene.start()`로 큐잉된 씬 전환이
   실제로 처리된다(한 번은 이전 씬 정리, 한 번 더는 새 씬 부팅 — 최소 2회 호출 필요했음). 레벨 미달
   상태에서 안내 문구가 뜨는지, 레벨을 임시로 registry에서 올려 실제 전환되는지, 새 씬의 텍스처/NPC가
   로드됐는지, `handleInteract()`로 NPC 대화가 실제 대사 내용까지 정확히 뜨는지(`get_page_text`로 확인
   가능, DialoguePanel은 실제 DOM이라 스크린샷 없이도 검증 가능), 복귀 포탈로 원래 마을로 잘 돌아오는지
   순서대로 확인. 검증에 쓴 디버그 훅은 확인 후 제거.

## 거래 시스템 (설계, 구현은 로드맵 5순위)

- 골드로 획득한 아이템(`itemSource: "goldShop"`)만 거래 가능 — 다이아/가챠 획득 아이템은 거래 불가로 RMT 우회 및 희소성 훼손 방지
- 양측 "확인" 절차 필수 (일방향 증여로 인한 편법 완화)

```
trades/{tradeId}
  - fromUid, toUid
  - itemId, itemSource: "goldShop"   // 서버에서 검증, goldShop 아니면 요청 자체 거부
  - status: "pending" | "confirmed" | "cancelled"
  - createdAt, confirmedAt
```
- 인벤토리 이전은 Firestore 트랜잭션으로 원자적 처리 필수

## 정책 문서 (Gumroad 연동 직전 초안 작성 예정)

- 개인정보처리방침: 수집 항목(uid, 이후 이메일 등), 수집 목적/보유기간, 제3자 제공(Gumroad 결제정보), 이용자 권리
- 이용약관: 서비스 정의, 가상 재화(골드/다이아) 환불·환전 불가 명시, 계정 정지 사유, 미성년자 이용 조항

## 배경/타일셋 제작 워크플로우

- Gemini Gem "말문 배경 아트 메이커" 신규 활용: 캐릭터/몬스터 Gem과 동일 세계관 톤 유지, 타일셋(반복 지형)과 배경 원경(패럴랙스 레이어)을 구분해서 요청
- 배경은 통짜 이미지가 아니라 타일셋 방식으로 제작 (용량/재사용성 이유)
- worldbuilding.md에 정의된 마을 4곳/사냥터 4곳의 분위기를 그대로 프롬프트에 활용
- 실제 맵 조립은 Tiled 에디터(https://www.mapeditor.org, 무료)로 수작업 — AI가 대신할 수 없는 영역, 타일셋을 불러와 맵 디자인 후 `.json` export
- 자산 반입은 캐릭터와 동일하게 `data/raw-assets/backgrounds/` → 처리 스크립트 → `public/assets/tilesets/` 흐름으로 자동화 예정

## 메인 캐릭터 (확정)

- 남성 캐릭터: **다온** ("다 오다" — 모든 단어가 다시 돌아온다는 스토리와 연결)
- 여성 캐릭터: **소리** (훈민정음/한글이 소리 글자라는 점과 직결되는 이름)
- 공통 설정: 할머니와 함께 첫마을에서 살던 아이. 훈민의 눈이 발현된 날부터 사라진 단어를 찾는 여정을 시작

## 오프닝 컷신 (스킵 가능, 처음 접속 시 5장 슬라이드 — 스크립트 확정)

콘텐츠(이미지) 제작은 지금 병행 가능, 실제 코드 연결은 온보딩 단계(후순위)에서 진행. [주인공]은 다온/소리 이름으로 치환.

| 컷 | 장면 연출 | 내레이션 |
|---|---|---|
| 1 | 평화로운 첫마을 — 초가집 연기, 다정하게 대화하는 주민들 | "오랜 옛날, 세상은 사람들의 다정한 이야기와 정겨운 인사가 가득한 따스한 곳이었습니다." |
| 2 | 신성한 붓끝 먹물이 뭉쳐 먹물 불가사리가 눈을 뜸 | "그러나 사람들의 외면 속에 굳어버린 먹물은 까만 요괴가 되어, 세상의 빛나는 단어들을 하나둘 삼켜버리기 시작했지요." |
| 3 | 글자들이 까맣게 사라짐, 할머니가 '사랑한다'는 말을 잊고 눈물 | "말문이 막혀버린 세상 속, 할머니의 슬픈 눈물은 [주인공]의 마음을 아프게 했습니다." |
| 4 | [주인공] 눈동자 클로즈업, 자모 빛조각이 반짝이며 훈민의 눈 각성 | "바로 그때, 너의 눈동자 속에서 잊혀간 글자들의 작은 빛, '훈민의 눈'이 조용히 깨어났습니다." |
| 5 | [주인공]이 들판 언덕에 올라섬, 카메라 등 뒤 이동하며 4개 마을 원경 | "잃어버린 마음과 다정한 말을 되찾기 위해, [주인공], 너의 신비로운 첫 걸음이 이제 시작됩니다." |

**1장 연결 내레이션** (컷신 종료 후 실제 플레이 화면 전환 시): "가장 먼저, 매일 나누던 따뜻한 안부부터 되찾아볼까요? 잃어버린 첫 인사를 찾아서." → 화면 상단에 [1장: 잃어버린 인사를 찾아서] 퀘스트 타이틀 표시 후 튜토리얼/보따리 첫 만남으로 연결

- 구현: `users/{uid}.hasSeenIntro: boolean`으로 재접속 시 재노출 방지, "건너뛰기" 버튼 상시 노출
- 이미지는 "말문 배경 아트 메이커" Gem에 16:9 비율, 컷신용 고디테일 일러스트로 요청 (32x32 타일셋과 별개 형식), 위 장면 연출 지시를 프롬프트에 그대로 활용

## 몬스터 전투 방식 3계층 (신규 설계)

기존 "모든 몬스터 = 턴제 퀴즈" 방식이 단조로워질 우려가 있어, 몬스터를 3계층으로 나누고 전투 방식을 차등 적용.

| 계층 | 전투 방식 | 학습 밀도 | 속도감 | 역할 |
|---|---|---|---|---|
| 네임드 몬스터 | 턴제 퀴즈(기존 BattleScene) | 높음 | 느림 | 서사, 핵심 학습, 확정 보상. worldbuilding.md에 이름 붙은 몬스터들 |
| 커먼몹 | 일필휘지전(속사 인식, 신규) | 중간 | 빠름 | 학습+손맛 중간 지대. 이름은 있으나 수식어 없음, 몸집 작고 오라 없음으로 시각 차별화 |
| 미니몹(먹물 알갱이) | 즉시처치+콤보(신규) | 없음 | 매우 빠름 | 순수 손맛, 먹물방울 파밍 전용. 먹물 불가사리에서 떨어져나온 파편 설정 |

### 커먼몹 — 일필휘지전(一筆揮之戰)

- BattleScene 전환 없이 가벼운 오버레이로 즉시 시작 (템포 유지)
- 정답 후보 2~3개가 화면에서 움직임(떠다니거나 스쳐 지나감), 최대한 빨리 클릭/탭
- 반응 속도가 데미지로 직결 — 빠를수록 큰 피해, 느리면 적은 피해. 턴 대기 없이 연속 처치
- 오답/시간초과 시 몬스터가 즉시 소량 반격(별도 방어 턴 없음)
- 콤보 스트릭: 연속 정답 시 배율 상승 + 먹물방울/자모 드랍 확률도 함께 상승
- SRS(`vocabProgress`)에 정상 기록 — 네임드와 동일한 학습 데이터 소스(`vocabulary_items`) 재사용, 별도 컬렉션 불필요
- 몬스터 HP는 낮게(2~4회 정답이면 처치)

```
POST /api/quickBattle/answer
  - itemId, responseTimeMs, comboCount
  - 서버에서 responseTimeMs 기준 데미지 계산 + comboCount 유효성 검증(마지막 처치 시각 비교)
  - 응답: { damage, monsterHpRemaining, comboBonus, dropResult }
```

### 미니몹(먹물 알갱이) — 즉시처치+콤보

- 필드에서 클릭/탭 한 번으로 즉시 처치 (퀴즈 없음)
- 연속 처치 시 콤보 카운터 상승, 일정 시간(예: 2초) 내 다음 처치 못 하면 리셋
- 콤보 높을수록 먹물방울 드랍량/등급 비례 상승
- 가변 보상: 처치당 먹물방울 1~3개 랜덤, 낮은 확률(약 3%)로 "대박 알갱이"(평소 5~10배 보상)
- 니어미스 연출: 콤보 타이머 임박 시 화면 테두리 등으로 긴장감 부여
- 티어(색상)는 자모 시스템과 동일하게 구분, 지역별로 해당 티어 먹물방울만 드랍

```
POST /api/miniMonster/kill
  - comboCount (서버가 마지막 처치 시각 기준으로 유효성 재검증, 클라이언트 값 그대로 신뢰 안 함)
  - 응답: { dropAmount, isJackpot, tier }
```

### 적용 원리 (참고)
가변 보상, 콤보/스트릭, 니어미스 — 세 가지 검증된 게임 중독 메커니즘을 미니몹에 먼저 적용하고, 커먼몹에는 여기에 실제 학습 판정(정답 인식)을 결합해서 "학습이 되는 손맛"을 만드는 구조.

## 시점 / 이동 방식 (결정사항 — 기존 플랫포머 계획 폐기)

- **폐기됨**: 점프, 밧줄 타기 등 중력 기반 플랫포머 이동 계획
- **채택**: 45도 쿼터뷰 탑다운 시점. 배경 아트는 위에서 내려다보는 각도로 표현하되, 캐릭터/몬스터는 기존 2D 스프라이트를 그대로 사용
- 이동은 8방향(상하좌우+대각선) 평면 이동, 중력 개념 없음
- 렌더링 순서는 Y-정렬(Y-sort)로 처리 — Y좌표가 클수록(화면 아래일수록) 앞에 그려지도록 depth 재정렬
- 기존 몬스터 패트롤 AI, overlap 기반 조우 판정 로직은 물리 속성(gravity, bounce 등)만 탑다운에 맞게 조정하고 재사용
- 배경 타일 아트는 이번 시점 변경에 맞춰 45도 쿼터뷰 스타일로 제작 필요 (기존 "말문 배경 아트 메이커" Gem 프롬프트에 "45도 쿼터뷰 탑다운" 조건 추가해서 재생성 권장)

## 조우 시스템 보완: 강제 조우(싸움 걸기)

- 문제: 기존 전투력비 기반 자동 조우(비율 1.5 이상이면 통과)는 파밍 목적(자모/재료 수집)과 충돌 — 레벨 오른 뒤 저티어 몬스터에게서 재료를 못 얻는 문제
- 해결: 자동 조우 로직은 유지하되, 몬스터 근처에서 별도 키 입력(예: Space/F) 시 전투력비 무시하고 무조건 전투 진입하는 "강제 조우" 기능 추가
- 조우 가능 범위 안에 들어오면 UI로 안내(프롬프트 텍스트/아이콘) 표시

## 무기 컨셉: 대형 붓

- 세계관 연결: 훈민의 눈, 먹물 불가사리 설정과 직결되는 무기 — 붓을 휘둘러 먹물 궤적/글자 이펙트를 남기는 공격 연출
- 공격 모션: 붓을 휘두르며 궤적을 그리는 먹물 이펙트, 크리티컬 시 이펙트 강조(진하게/크게/색상 변화). 획 하나가 잠깐 나타났다 사라지는 연출까지 고려 가능(향후)
- 등급별 디테일 성장안:

| 등급 | 붓대 재질 | 먹물 색상 | 장식 |
|---|---|---|---|
| 커먼 | 소박한 나무 붓대 | 흐린 회색 먹물 | 장식 없음 |
| 레어 | 옻칠된 검은 붓대 | 진한 먹색 | 붓대에 얇은 은장식 |
| 에픽 | 자개 장식 붓대 | 푸른빛 도는 먹물 | 붓끝에 은은한 빛 이펙트 |
| 레전더리 | 옥/금 장식 붓대 | 금빛/무지개빛 먹물 | 휘두를 때 글자 파티클 흩날림 |

- 기존 장비 등급 체계(커먼~레전더리)에 그대로 편입, 별도 설계 불필요

## 이미지 파이프라인 개선 백로그 (다음 대량 자산 작업 시 함께 처리)

- `ingestCharacterAssets.ts`의 sharp resize/extend 순서 버그: `trim().extend().resize()` 체이닝 시 sharp가 내부적으로 resize를 extend보다 먼저 적용해서, MAX_DIMENSION=1024 의도와 달리 실제 출력이 최대 1048px까지 나옴(예: male_clothes_front.png가 535x1048). trim → resize → extend를 `toBuffer()`로 단계 분리해서 순서 강제 필요
- `public/assets/characters/` 총 용량 65MB, 웹 최적화 리사이즈/압축 필요
- 위 두 가지는 성격이 같은 작업(이미지 재처리)이라 다음에 자산을 대량으로 다시 손볼 때 한 번에 처리 예정. 지금 급하지 않음

## 신규 원화 자산 대기 목록 (data/raw-assets, 다음 세션 인제스트 예정)

`data/raw-assets/`에 새로 들어온 원화들 — 파일 존재/개수/용도 추정만 확인(용량이 커서 실제 이미지 내용은 열어보지 않음, "작업 효율" 원칙 참고), 인제스트 스크립트 작성·코드 반영은 이번 세션 범위 아님. 다음에 대량 자산 작업할 때 처리.

- **`characters/관리자1.png`**(1장): 파일명상 관리자 전용 캐릭터 완성형 이미지로 추정되나, 기존 인제스트 파이프라인(`ingestCharacterAssets.ts`/`ingestPresetLv3Assets.ts`)은 성별 프리셋 6종 체계만 다뤄서 이 1장이 그 체계에 어떻게 편입되는지(신규 프리셋? 관리자 화면 아이콘? NPC?) 불분명 — 다음 세션에서 실제 용도 확인 먼저 필요.
- **`bgm/로그인페이지.mp3`**(1장): 로그인 화면(`/`, `page.tsx`) 전용 BGM으로 추정. **현재 구조상 바로 못 꽂는다** — `src/types/map.ts`의 `MapBgmKey`(`town_common`/`field_beginner`/`field_intermediate`/`field_advanced`/`boss_trial_tower`)는 전부 `maps/{mapId}.bgmKey`에 종속된 값이라 맵과 무관한 "로그인 화면" 개념 자체가 없고, `page.tsx`(홈)에는 BGM 재생 코드가 아예 없다(`src/lib/bgm.ts`의 `playBgm()`은 Phaser 씬에서만 호출됨) — 타입 확장 + 홈 페이지 재생 로직을 새로 만들어야 한다.
- **`map/추가 오브젝트.png`**(1장): 12.12단계에서 이미 인제스트된 `첫마을 추가 오브젝트.png`(TownScene 소품 7종)와는 별개 파일 — 마을 이름 접두어가 없어 특정 마을 전용이 아니라 여러 맵에 공용으로 쓸 범용 배경 오브젝트 타일셋으로 추정.
- **`map/구름산성.png`, `불꽃대장간마을.png`, `달빛나루.png`**(3장): **신규 파일이 아님** — 파일 시스템 타임스탬프 확인 결과 `첫마을.png`와 같은 날(8/2) 이미 들어와 있던 원화들. 코드 전체(`src/`, `scripts/`)를 grep해 세 이름 모두 어디서도 참조되지 않는 것을 확인 — 요청대로 "아직 게임에 없는 상태"가 맞다. CLAUDE.md "마을 컨셉(다중 마을)" 섹션엔 이 3개 마을의 설정(모티프/해금조건)만 문서화돼 있고, 실제로는 `TownScene.ts` 자체가 첫마을 하나뿐이라 이 3개는 타일셋 원화만 있을 뿐 씬/포탈/해금 로직이 전혀 없다 — 다음 마을 구현 시 "이미 자산은 있다"는 전제로 시작 가능.
- ~~`weapon/대형붓_커먼.png`/`레어.png`/`에픽.png`/`레전더리.png`(4장)~~ → 13단계에서 인제스트+`BattleScene.ts` 연동 완료(`public/assets/weapons/brush_{rarity}.png`, `spawnWeaponSprite()`). 아래 목록 참고.
- **`ui/NPC 대화창.png`**(1장): `DialoguePanel.tsx`의 한지 배경이 현재 CSS 다중 그라데이션 근사(`PAPER_LAYER` 상수)로 되어 있는 부분의 실제 텍스처 후보 — 기존 "8단계 이후 미착수" 목록의 "한지 대화창 실제 텍스처 이미지 적용" 항목과 직결, `PAPER_LAYER`를 `backgroundImage: url(...)`로 교체하면 되는 자리로 이미 분리돼 있음.
- **`story/컷1~5.png`**(5장): CLAUDE.md "오프닝 컷신" 섹션에 이미 확정된 5장 슬라이드 대사 스크립트와 1:1 대응하는 것으로 추정(컷1~5 = 표의 1~5번 행). `IntroCutscene.tsx`는 현재 텍스트 슬라이드만 표시 — 이 5장을 붙이면 실제 일러스트 컷신이 된다.

## 작업 효율 / 크레딧 최소화 원칙 (Claude Code 세션 운영 지침)

- 파일을 열람하기 전, 정말 내용을 봐야 하는지 먼저 판단할 것. 이미 CLAUDE.md에 스키마/구조가 문서화된 내용은 재확인 없이 그대로 신뢰하고 작업 진행
- 코드 탐색은 전체 디렉토리 스캔보다 관련 파일/키워드 중심의 좁은 검색으로 시작. 필요한 범위가 명확하면 넓게 훑지 말 것
- 한 세션에서 여러 파일을 고칠 때, 관련된 변경은 한 번에 모아서 처리(파일별로 왕복 확인하며 조금씩 고치지 말 것)
- 변경 후 전체 빌드/테스트가 꼭 필요한 경우가 아니면, 변경 범위에 해당하는 최소 확인(관련 함수 단위 테스트, 타입체크 등)으로 검증
- 이미 존재하는 것으로 확인된 파일/설정을 다시 만들거나 덮어쓰기 전에, 존재 여부만 가볍게 확인(전체 내용을 다 읽지 않고 존재/최상단 확인 정도로 충분한 경우가 많음)
- 요청 범위 밖의 개선(예: 용량 최적화, 리팩토링)을 발견하면 즉시 처리하지 말고 "발견했지만 범위 밖이라 보고만 함" 형태로 알리고 별도 지시를 기다릴 것 (이미 잘 지켜지고 있음 — 계속 유지)
- 이미지/사운드 등 대용량 바이너리 자산은 내용을 직접 읽지 말고(불필요한 토큰 소모), 파일 존재 여부·크기·경로 정도만 확인해서 작업할 것
- 반복 작업(예: 여러 유사 파일 처리)은 개별 파일마다 설명하지 말고 스크립트/루프로 일괄 처리 후 요약만 보고

## 장기 검토 항목 (지금 안 함 — 배포 임박 시 재검토)

**배포/인프라 운영**: CI/CD, 도메인 연결, 에러 모니터링(Sentry 등), Firestore 비용/성능 관리, 백업/장애 복구 정책

**운영 도구**: 어휘/문제 데이터 관리자 화면(현재는 JSON 시딩뿐), 유저 신고/어뷰징 대응 도구, 문의/피드백(CS) 채널

**보안/어뷰징 방지**: API rate limiting, 다중 계정 어뷰징 방지(특히 거래 시스템과 결합 시 리스크 큼)

**테스트 전략**: 정식 단위/통합 테스트 도입 여부 (현재는 Claude Code의 수동/직접 검증 방식)

**접근성/포용성**: 저시력/색맹 고려 UI (자모 티어를 색상으로만 구분하는 현재 설계는 색맹 사용자에게 불리할 수 있음 — 색상+아이콘/텍스트 병행 필요, UI 설계 단계에서부터 반영 권장), 다국어 UI

**법적/연령**: 미성년자 이용 시 보호자 동의 절차 구체화, AI 생성 콘텐츠(이미지/텍스트)의 저작권 귀속 관련 지역별 법적 이슈 확인 (수익화 전 필요)

**스케일 확장**: 마을 동시 접속자 많을 때 RTDB 부하 대응(룸 개념 구체화 필요), Vercel 서버리스 함수 트래픽 제약 대응

**마케팅/론칭**: 출시 전략, 초기 유저 확보 방법 — 전혀 미논의

## 다국어 지원 방침 (결정사항)

- 지원 언어: 한국어 + 영어만 고려 (그 외 언어는 검토 안 함)
- 기본 원칙: 웬만한 UI 요소는 한국어만 표기
- 예외(영어 병기): NPC와의 대화, 세계관/설정 관련 텍스트 — 이 부분만 한국어+영어 병기
- 구현 방식은 미정 (i18n 라이브러리 도입 여부 등은 실제 구현 시점에 결정)

## 확정된 세계관 설정 (요약)

전체 내용은 `data/story/worldbuilding.md` 참고 (4단계 이후 메인 퀘스트 개발 시 참조용, 현재 개발 미착수).

- **세계관**: 신성한 붓의 먹물이 뭉쳐 태어난 요괴 '먹물 불가사리'가 사람들의 단어를 삼켜 세상에 '백지화 현상'(말문이 막히는 현상)이 퍼짐
- **플레이어**: '훈민의 눈'을 가진 '말문 탐험가', 할머니가 잊은 단어를 계기로 여정 시작
- **마을 4곳**: 첫마을(기초 명사)/달빛나루(형용사·부사)/불꽃대장간마을(동사)/구름산성(추상어·한자어) — 각 마을이 잃은 품사에 맞춰 NPC 말투가 무너지는 설정으로 학습 테마를 체감시킴
- **몬스터-문양**: 사냥터별 몬스터 신체 형태에서 담당 자모(ㄱ/ㅇ/ㅁ/ㅏ/ㅎ/ㅗ 등)를 자연스럽게 형상화, 드롭 아이템은 등급/슬롯 균형 맞춰 배치됨
- **최종 보스**: '지식의 불가사리'(중간보스, 먹물 불가사리의 분신) → '먹물 불가사리'(최종보스, 백지화 현상의 원흉 본체)
- **메인 퀘스트 5챕터**: 어휘 학습 중심으로 확정(화행 콘텐츠는 제외, 향후 콘텐츠 확장의 "1차 확장 - 대화 시스템"에서 별도로 다룰 예정). 챕터-사냥터는 폐허 유적을 외곽(챕터3)/심층부(챕터4)로 나눠 매핑

## 향후 콘텐츠 확장 방향 (어휘 → 대화 → 글쓰기)

지금은 어휘(vocabulary_items) 중심이나, 콘텐츠 유형별로 다른 화면/메커니즘을 붙이는 방식으로 확장 예정. 전투 프레임에 억지로 통합하지 않고 콘텐츠 성격에 맞는 화면을 따로 설계.

**1차 확장 — 대화(화행) 콘텐츠**
- `questionType: "dialogueChoice"` 추가, 기존 전투 프레임 재사용 가능
- 상황(P/D 변수: 상대와의 친밀도/권력차) 제시 → 적절한 발화 선택 (기존 CCSARP 요청 화행 연구 자료 구조 활용 가능)
- NPC 대화 시스템과 자연스럽게 연결, 가장 먼저 확장할 후보

**2차 확장 — 짧은 글쓰기**
- 전투 프레임과 분리된 별도 화면 신설 (예: "서당" 시스템)
- 문장 완성형(Gemini 채점), 개요 재구성형(Perelman 논증 구조와 연결 가능)
- 정오답이 명확하지 않아 "몬스터 처치"보다 "NPC 첨삭 피드백" 형태 연출이 적합

**3차 확장 — 자유 대화 시뮬레이션**
- Gemini 기반 NPC 자유 대화, 목표 달성형 (예: 흥정하기)
- 완전히 별도 게임모드/UX 필요, 제작 난이도 최고 — 가장 나중 단계

**데이터 구조 확장안**
```
vocabulary_items/{itemId}   - contentType: "vocab" (기존)
dialogue_items/{itemId}     - contentType: "dialogue", situation:{relationship,formality}, context, choices:[{text,isAppropriate,feedback}]
writing_items/{itemId}      - contentType: "writing", prompt, keywords, rubric (Gemini 채점 기준)
```

## 개발 우선순위 로드맵 (2단계 이후)

1. 인벤토리/장비/스탯/스킬 UI (I/E/T/K 패널) — 이미 만든 시스템을 유저가 볼 수 있게
2. 사운드 최소 적용 (효과음 5~6종)
3. 일일/주간/월간 반복 퀘스트
4. 마을 씬 (3단계 예정: RTDB 동기화, 정식 로그인, 다중 마을 중 첫마을부터)
5. 거래 시스템
6. 정책 문서 작성 + Gumroad 연동
7. 메인 퀘스트(스토리라인), 모바일 대응, 알림, 온보딩 등 후순위

## 단어 설명/예문 (자모 챌린지 확장, 구현됨)

- `wordChallenges`에 `definition`(티어별 난이도에 맞춘 설명, 사전적 정의 그대로 쓰지 않음 — `vocabulary_items` 뜻풀이 난이도 규칙과 동일 원칙), `exampleSentence`(세계관 연결 문장 권장) 필드 추가
- 챌린지 완료 시(`/api/jamo/complete-challenge` 응답)에 두 필드를 포함해서 반환, 완료 모달/패널에 표시

```
wordChallenges/{challengeId}
  - definition: string
  - exampleSentence: string
```

## 명예의 전당 (마을 내 필드, 구현됨)

3개 부문 각 상위 3명 표시. 유저 전체 문서를 읽지 않도록 공개 통계 전용 문서 분리.

| 부문 | 기준 |
|---|---|
| 단어왕 | `wordsCreatedCount` |
| 전투왕 | `combatPower` |
| 성장왕 | `level` |

```
users/{uid}
  - wordsCreatedCount: number   // 챌린지 완료마다 증가

leaderboardStats/{uid}   // 공개 읽기 전용, 최소 필드만
  - nickname, wordsCreatedCount, combatPower, level, updatedAt
```

- 값 변경 시점(전투 승리/레벨업/챌린지 완료)마다 해당 API가 `leaderboardStats/{uid}` 동시 갱신
- 마을 진입 시 부문별 `orderBy + limit(3)` 쿼리(인덱스 필요할 수 있음)
- 마을 씬에 전당 구역을 만들어 조각상/현판 형태로 시각화

## 닉네임 / 캐릭터 이름 분리 (결정사항 — 캐릭터별 닉네임 아님, 계정 단위로 확정)

- "다온/소리"는 세계관 속 인물 이름(컷신 내레이션용 고정 이름, 성별로만 결정), 게임 내 실제 표시(리더보드, 인사 등)는 유저가 직접 정한 닉네임으로 분리
- **캐릭터별 닉네임은 만들지 않는다** — 레벨/전투력 등 진행도가 애초에 캐릭터가 아니라 계정(uid) 단위이므로, 닉네임도 계정 단위 하나로 유지하는 게 일관적이라고 판단. `characters/{characterId}`에는 닉네임 필드가 없다(위 "캐릭터 커스터마이징" 스키마 섹션 참고)
- 닉네임은 `/`(홈)에서 최초 접속 시 1회만 입력받아 `users/{uid}.nickname`에 저장(`/api/user/set-nickname`)
- **디스크리미네이터(신규)**: 닉네임 자체는 중복을 허용하고, 서버가 저장 시 4자리 랜덤 숫자를 함께 생성해 `users/{uid}.discriminator`에 저장 — 유니크니스 조회 없이 "닉네임#1234" 형태로만 구분(중복 방지 목적이 아니라 표시 구분용)

```
users/{uid}
  - nickname: string | null
  - discriminator: string | null   // "1234" 형태 4자리, nickname과 함께 생성
```

## 온보딩 흐름 (결정사항, 구현됨)

```
로그인(익명, `/`) → 닉네임+디스크리미네이터 입력(계정 단위, 최초 1회만) + 선택적 학번 입력(12.3단계, 아래 "학습 트랙 & 관리자 학번 배정" 참고)
→ 캐릭터 생성/선택(`/characters`, appearance만, 3슬롯 — 닉네임 입력란 없음, 위 "닉네임/캐릭터 이름 분리" 참고)
→ [신규 유저만] 세계관 컷신 5장 (스킵 가능, 재방문 시 우상단 "다시보기" 버튼 상시 노출)
→ [신규 유저만] 튜토리얼 존(TutorialScene, 별도 씬, 자모비 동행)
   1. 자모비 등장 애니메이션("뿅") → idle 전환 → 한지 대화창 자동 오픈
   2. 대화 내용: 세계관 소개 → 조작법(이동/상호작용) → 진행 방식(전투/자모 결합)
→ 포탈 → 첫마을(TownScene, NPC 고정 대사, 명예의 전당 포함)
→ 포탈 → 초급 사냥터(FieldScene, 사냥+자모 활용)
→ 잠긴 "중급 사냥터" 포탈 접근 시 "아직 갈 수 없습니다" 안내(requiredLevel 기반)
```

**자모비(가이드 NPC)**: 흩어진 자모 조각들이 뭉쳐 태어난 작은 정령이라는 설정. 8단계에서 원+라벨 placeholder를 실제 인제스트된 이미지/애니메이션으로 교체(아래 "8단계" 로그 참고) — `TutorialScene.ts` 진입 시 등장 애니메이션 1회 재생 후 idle 이미지로 전환, 자동으로 한지 대화창이 열려 세계관/조작법/진행방식을 순서대로 안내. F로 다시 상호작용하면 애니메이션 없이 같은 대화를 재확인 가능

**통합 상호작용 버튼**: FieldScene의 F키(몬스터 대상, 기존 "F: 강제로 싸움 걸기" 라벨이 사실상 싸우기 역할)와 별개로 `TownScene.ts`에 F키 핸들러 신규 — 사거리 안 NPC/명예의 전당 표지 중 가장 가까운 대상에 반응, 라벨은 "F: 상호작용"/"F: 명예의 전당 보기"로 대상에 따라 전환. 몬스터와 NPC가 물리적으로 같은 씬에 동시에 존재하는 경우가 없어서(몬스터=FieldScene, NPC=TownScene) 한 함수로 통합하지 않고 두 씬이 각자 자기 대상 타입에 맞는 라벨을 쓰는 방식으로 구현

**NPC 대화**: 고정 대사(`TownScene.NPCS[].dialogue`, 배열 — NPC당 1~2줄), F키로 상호작용 시 `game.events.emit("npc-dialogue-opened", ...)`(payload 타입 `src/types/dialogue.ts`의 `NpcDialoguePayload`)로 화면 하단 한지 대화창(`DialoguePanel.tsx`, React 오버레이)을 연다. 좌측 NPC 초상 — 실제 이미지가 있으면(`portraitSrc`, 자모비의 `jamobi_idle.png` 등) 그 이미지를, 없으면(TownScene의 방물장수 등 기존 NPC들) `color` 색상 원 placeholder를 대신 그림. 우측 플레이어 초상(BattleScene과 동일하게 `/assets/characters/{textureKey}.png` 재사용), 중앙에 대사 텍스트 — 클릭/스페이스로 다음 줄, 마지막 줄에서 한 번 더 누르면 닫힘(ESC로도 즉시 닫힘). 배경은 실제 한지 텍스처 이미지가 아직 없어서 CSS 다중 그라데이션(누런 바탕+가장자리 그을림 비네트)으로 근사 — `DialoguePanel.tsx`의 `PAPER_LAYER` 상수 하나만 `backgroundImage: url(...)`로 교체하면 실제 텍스처로 전환 가능하게 분리해둠. 다른 오버레이 패널들(HallOfFamePanel 등)과 동일하게 `uiPanelOpen` registry로 필드 이동 차단

**잠긴 포탈 안내**: FieldScene에 "중급 사냥터" placeholder 포탈 신규(실제 콘텐츠는 없음). `maps/intermediate-field.requiredLevel`(신규 시딩, 5)과 `registry.get('level')`을 실제로 비교해서 미달 시 "아직 갈 수 없습니다 (레벨 N 필요)" 툴팁, 요건 충족 시에도 실제 전환 없이 "콘텐츠 준비 중입니다"로 문구만 전환(가짜 언락 방지)

## 학습 트랙 & 관리자 학번 배정 (결정사항, 12.3단계 — 대규모 확장 1단계)

어학원 실사용을 위해 학생마다 학습 난이도(분반)를 배정하는 기반 구조. 이번 단계는 스키마+배정
흐름만 — 트랙별 실제 콘텐츠 분기(문제 유형/자모 티어 제한 등)는 다음 세션.

**트랙 스키마**
```
users/{uid}
  - track: "absoluteBeginner" | "standard" | "writing"   // 기본값 standard(기존 콘텐츠 그대로)
```
`writing`은 아직 화면/기능이 없는 값만 존재하는 플레이스홀더.

**관리자 인증 방식 — Google Sign-In + 서버 측 이메일 허용목록**(Custom Claims 아님, 이유 아래):
- 관리자가 정확히 1명(`ot.helper7@gmail.com`)뿐인 지금 단계에서는 Custom Claims(계정에 클레임을
  부여하는 별도 스크립트/수동 단계가 필요)보다 이메일 허용목록 하드코딩이 더 간단하고, 나중에
  관리자가 늘어나도 `src/lib/adminAuth.ts`의 `ADMIN_EMAILS` 배열만 늘리면 됨 — 로그인 흐름 자체를
  바꿀 필요가 없다. 진짜 스케일이 필요해지면 그때 Custom Claims로 옮기면 된다.
- 공유 비밀번호 같은 대안은 Firebase의 검증된 신원(이메일 소유권 증명)을 활용하지 못하고 유출
  위험이 있으며 `assignedBy`에 남길 만한 식별자가 없어서 채택하지 않았다.
- `/admin/roster`가 `signInWithPopup(auth, new GoogleAuthProvider())`로 로그인시키고, 매 admin
  API 호출마다 `requireAdmin()`(`src/lib/adminAuth.ts`)이 Admin SDK `verifyIdToken()`으로 디코딩한
  뒤 `email === 허용목록` && `email_verified` && `firebase.sign_in_provider === "google.com"`을
  서버에서 검증 — 클라이언트 쪽 "로그인됨" 표시는 UX 안내일 뿐 보안 경계가 아니다(CLAUDE.md
  "모든 재화/전투 판정은 서버에서 최종 검증" 원칙과 동일선상).
- **필수 사전 조건(코드로 할 수 없음, 직접 해야 함)**: Firebase 콘솔 → Authentication → Sign-in
  method → Google 제공업체 활성화. 활성화 전까지는 로그인 버튼을 눌러도 Firebase 에러가 그대로
  뜬다(의도적으로 에러 메시지를 감추지 않음).
- **검증 한계**: 이 세션은 샌드박스 브라우저라 실제 Google OAuth 팝업 로그인을 수행할 수 없었다.
  서버 측 게이트는 (1) 토큰 없음, (2) 가짜 토큰, (3) 유효하지만 admin이 아닌 실제 익명 토큰 —
  세 경우 전부 각각 401/401/403으로 정확히 막히는 것을 확인했지만, 실제 관리자 이메일로 로그인해
  화면이 정상 동작하는지는 사용자가 직접 최종 확인 필요.

**스키마**
```
classRoster/{studentId}
  - assignedTrack: "absoluteBeginner" | "standard" | "writing"
  - assignedBy: string       // 등록한 관리자 이메일
  - createdAt: number
  - claimedByUid: string | null
```
`allow read/write: if false` — 기존 카탈로그 컬렉션과 동일하게 전부 Admin SDK(API route)로만 접근.

**관리자 화면** `/admin/roster`: 로그인 안 됐거나(또는 허용 이메일이 아니면 API가 403) 학번+트랙
입력 폼("등록", `POST /api/admin/roster/register` — 이미 존재하는 학번이면 거부)과 등록된 학번
목록(`POST /api/admin/roster/list`, 배정 상태 표시) 제공.

**학생 흐름**: `/`(홈) 닉네임 입력 폼 아래 선택적 "학번" 입력란. 닉네임 저장 성공 후 학번을
입력했으면 `POST /api/user/claim-roster { studentId }` 호출 — 학번 존재+미배정이면 트랜잭션으로
`users/{uid}.track` 설정 + `classRoster/{studentId}.claimedByUid` 기록, 같은 uid가 재시도하면
멱등 성공, 다른 uid에 이미 배정됐으면 에러. 학번이 존재하지 않아도 온보딩 자체는 막지 않고
안내만 보여준 뒤 "계속하기"로 그대로 진행(트랙은 기본값 `standard` 유지).

**마이그레이션**: 기존 유저는 전부 `scripts/migrateToPresetsAndTracks.ts`가 `track` 필드 없으면
`"standard"`로 채운다(위 "캐릭터 커스터마이징" 섹션의 프리셋 마이그레이션과 같은 스크립트).

## 작문(writing) 트랙 콘텐츠 설계 (1차 구현 완료 — 실제 반영 내용은 "현재 개발 단계"의 12.9단계 참고)

`writing` 트랙은 전투/자모 시스템이 없는 별도 허브. AI 채점 불필요한 것부터 우선 구현, 백일장(정식 대회, 명예의 전당 연동)은 별도 후속 단계로 분리.

**3개 유형**
| 유형 | AI 필요 | 설명 |
|---|---|---|
| 오늘의 한 문장 | Gemini | 제시어로 짧은 문장 짓기 → 통과/재시도 + 격려 위주 짧은 피드백 |
| 시조 짓기 | 불필요 | 3·4·3·4 음절 형식, `hangul.ts`로 음절 수만 코드 검증(내용 채점 없음) |
| 자모비에게 편지 쓰기 | Gemini | 자유 작문 → 자모비 캐릭터를 유지한 짧고 다정한 답장 (엄격한 문법 채점 아님) |

**허브 화면**: `/writing` 신규, `users/{uid}.track === "writing"`이면 `/play` 대신 이곳으로 진입. 기존 한지 텍스처(`DialoguePanel.tsx`의 `PAPER_LAYER`) 톤 재사용, 3개 메뉴 카드 구성.

**스키마**
```
writingSubmissions/{uid}/entries/{entryId}
  - type: "dailySentence" | "sijo" | "letterToJamobi"
  - prompt, content, submittedAt
  - aiResponse: string | null       // Gemini 피드백 또는 자모비 답장
  - passed: boolean | null          // dailySentence만 해당

writingPrompts/{promptId}
  - type: "dailySentence"
  - keyword: string
  - active: boolean
```

**Gemini 연동**: 기존 프로젝트 연동 패턴 재사용(있으면), 없으면 서버 API route에서 `GEMINI_API_KEY` 사용하는 최소 구현. 유저당 유형별 일일 제출 횟수 제한(예: 각 3회/일) 필요 — 호출량 관리.

**초기 데이터**: "오늘의 한 문장" keyword 5~10개, 왕초보 수준 단어로 임시 시딩 (학교/친구/사과/아침 등).

**후속(이번 범위 아님)**: 백일장(정식 대회) — 명예의 전당 동상 연동, 발표일 로직, 순위 산정 등 규모가 커서 3개 유형이 자리잡은 뒤 별도 진행.

## 테스트 배포 공개 범위

| 범위 | 상태 |
|---|---|
| 컷신/튜토리얼/첫마을/초급사냥터/명예의전당 | 공개(테스트 대상) |
| 중급 이상 사냥터, 다른 마을 | 잠금 상태로 노출(콘텐츠 없음, 안내만) |
| 상점/가챠/Gumroad 결제 | UI 자체 숨김(미구현 상태 노출 시 혼란) |
| 거래 시스템 | 숨김(미착수) |

**배포 전 최소 보안 체크**: Firestore 보안 규칙이 "본인 uid만 자기 데이터 쓰기 가능" 상태인지 재확인 필수 (개인 테스트라도 공개 URL이므로)

## 배포 전략 (결정사항)

- **Vercel 대신 Firebase App Hosting 채택**. 이유: Firebase Admin SDK는 GCP 외부 호스팅(Vercel 등)에서는 서비스 계정 키 파일이 반드시 필요한데, 조직 정책(`iam.managed.disableServiceAccountKeyCreation`)으로 키 생성이 차단된 상태(로컬 개발은 gcloud ADC로 우회했으나 이 방식은 배포 서버에서는 동작 안 함)
- Firebase App Hosting/Cloud Run/Cloud Functions 같은 Google 환경에서는 ADC가 완전 자동으로 동작해서 키 파일 없이 배포 가능 — 로컬 gcloud ADC와 동일한 원리가 배포 환경에도 그대로 적용됨
- 배포는 로컬에서 로그인-캐릭터생성-마을-사냥터이동-사냥의 전체 흐름이 완성된 뒤 진행 예정 (7단계 완료 후)
- `apphosting.yaml`: `NEXT_PUBLIC_*` Firebase config는 값 자체가 클라이언트 번들에 어차피 노출되므로 평문으로 `env`에 기입(BUILD+RUNTIME). `FIREBASE_PROJECT_ID`(Admin SDK 필수)는 RUNTIME만. `GEMINI_API_KEY`/`GUMROAD_*`는 아직 코드에서 참조하지 않는 상태라 Secret Manager 연동 명령만 주석으로 남겨둠(`firebase apphosting:secrets:set` → `grantaccess` → yaml 주석 해제 순서)
- **`firebase deploy --only apphosting` 소스 업로드 용량 이슈(발견 및 수정)**: `.next/`(빌드 산출물, 306M)와 `data/raw-assets/`(ingest 전 원본 자산, 196M)가 `firebase.json`의 `apphosting.ignore`에 빠져 있어서 배포 소스에 통째로 포함되고 있었음(`node_modules`/`.git`은 이미 제외돼 있었는데 이 둘만 누락) — Cloud Storage 업로드 용량 초과로 `firebase deploy`가 XML 에러 응답을 JSON으로 파싱 시도하며 실패. `apphosting.ignore`에 `.next`/`data/raw-assets`/`scripts` 추가 + `.gcloudignore` 신규(gcloud/Cloud Build 업로드 경로 보조 안전장치, `.gitignore`와 별개 — git 추적 여부와 무관하게 로컬에 존재하는 파일은 전부 배포 패키징 대상이 되므로 별도 제외 규칙이 필요, 실제로 `data/raw-assets`는 git에 추적조차 안 되는데도 배포 소스엔 포함되고 있었음). 수정 전/후 압축 소스 용량 실측: 430.5MB → 117.1MB(72.8% 감소)
- 참고: `node_modules`는 752M로 이미 처음부터 `apphosting.ignore`에 제외돼 있었음(제외 안 됐다면 문제가 훨씬 컸을 것)
- **2차 용량 초과("EntityTooLarge") 및 최종 해결**: 위 117.1MB도 Storage 업로드 정책 한도를 초과("EntityTooLarge")해서 재발. 원인은 소스 제외 문제가 아니라 `public/assets/` 자체가 무거웠던 것(120M) — 세 가지를 수정:
  1. **sharp 순서 버그 실제 수정**(`scripts/ingestCharacterAssets.ts`, 기존 백로그 항목): `trim().extend().resize()` 체이닝이 sharp 내부적으로 resize를 extend보다 먼저 적용하던 문제를, `trim`→`resize`→`extend` 각 단계를 `.toBuffer()`로 분리해 강제 순서 실행으로 수정. 크로마키 배경 제거 경로가 raw 픽셀 버퍼(`sharp(buf, {raw:...})`, 포맷 헤더 없음)에서 시작하기 때문에 중간 `.toBuffer()`마다 명시적으로 `.png()`를 붙여야 다음 단계가 포맷을 인식함(빠뜨리면 "Input buffer contains unsupported image format" 에러)
  2. **MAX_DIMENSION 1024 → 256 하향**(`ingestCharacterAssets.ts`, `ingest_monster_assets.py` 둘 다): 실제 게임 내 최대 표시 크기(캐릭터 생성 미리보기 160px)를 grep으로 확인 후 여유 있게 256으로 설정. 재실행 결과 `public/assets/characters/` 9.3M→892K, `public/assets/monsters/` 4.7M→504K
  3. **`public/assets/tilesets/` 죽은 참조 원화 이동**: 실제 코드가 로드하는 건 `town/town_tiles.png`(5K)·`field/field_tiles.png`(7K) 두 개뿐인데, 루트에 코드 참조가 전혀 없는 원화 13개(첫마을.png 등 11개 원본 + 이전 세션에서 만든 미사용 ASCII 복사본 2개, 합 79M)가 그대로 남아있었음 — 삭제 대신 `data/raw-assets/tilesets/`로 이동(이미 배포 제외 대상이라 안전하게 보존됨). `public/assets/tilesets/` 76M→20K
  - `public/assets/bgm/`(31M)은 `src/lib/bgm.ts`에서 TownScene/FieldScene/BattleScene 전체가 실제로 사용 중인 게 확인되어 제외 대상에서 제외(당초 "미사용으로 추정" 가설은 틀렸음, MP3라 추가 무손실 압축 여지도 거의 없어 그대로 유지)
  - 결과: `public/assets/` 120M → 32M. 배포 페이로드 zip 실측(PowerShell `Compress-Archive`) **32.1MB** — Storage 업로드 한도 내로 확인, 재배포 시도 가능한 상태

## 인증 / 라우트 구조 (결정사항)

**인증**
- **12.14단계부터: 일반 유저(학생)도 구글 로그인 또는 이메일/비밀번호 로그인 중 하나를 홈(`/`)에서 선택**(`signInWithPopup`+`GoogleAuthProvider` / `signInWithEmailAndPassword`+`createUserWithEmailAndPassword`) — 1단계에 있던 `signInAnonymously` 자동 발급은 폐기됨. 학번 테스트 계정을 반복 재사용할 수 없던 문제(익명 로그인은 매번 새 uid) 해결이 계기. `/characters`·`/play`·`/writing`은 로그인을 강제하지 않고 각자 `signInAnonymously` 폴백을 갖고 있었으나 이것도 함께 제거 — 이제 로그인 안 된 상태로 이 화면들에 직접 들어오면 홈으로 리다이렉트된다(홈에서만 로그인 게이트를 관리하는 단일 경로).
- 카카오/애플 로그인은 여전히 후보로 남아있음(미착수). 기존에 만들어진 익명 테스트 계정들을 정식 계정으로 승격하는 `linkWithCredential()` 마이그레이션 경로도 아직 미착수(이번 단계는 신규 로그인 흐름 교체만, 기존 익명 계정 이전은 범위 밖) — 익명 계정으로 이미 로그인돼 있는 세션은 계속 그 상태로 남고, `SettingsPanel.tsx`의 로그아웃 버튼도 `isAnonymous`일 때는 여전히 안전을 위해 실제 `signOut()`을 호출하지 않는다.
- **12.3단계: 관리자 전용 Google Sign-In 추가**(위 "일반 유저 정식 로그인"과는 별개, `/admin/roster`·`/admin/audio` 전용) — 아래 "학습 트랙 & 관리자 학번 배정" 섹션 참고. 12.14단계로 일반 유저도 구글 로그인이 가능해졌지만, 관리자 권한은 여전히 `requireAdmin()`의 이메일 화이트리스트로만 판별되므로 화이트리스트 밖 이메일로 구글 로그인해도 admin 화면엔 접근 불가.

**라우트 구조**
- `/` : 홈 — 익명 로그인 + 최초 접속 시 닉네임 입력(`users/{uid}.nickname`) + 선택적 학번 입력, 이후 접속은 "시작하기" 버튼만 노출
- `/characters` : 캐릭터 생성/선택(계정당 3슬롯, 12.3단계부터 프리셋 6종 중 선택)
- `/play` : 게임 화면 진입점 (Phaser 캔버스 마운트, TownScene부터 시작)
- `/admin/roster` (12.3단계 신규) : 관리자 전용 학번-트랙 배정 화면, Google Sign-In 필요
- `/admin/report` (15단계 신규) : 관리자 전용 학습 리포트(학생별 트랙 진행도 요약+상세), Google Sign-In 필요
- ~~`/town`~~ : 별도 라우트로 만들지 않음 — 마을은 같은 Phaser 게임 인스턴스 안의 TownScene이고, 사냥터 진입은 페이지 이동이 아니라 `scene.start("FieldScene")` 씬 전환으로 처리(7단계 결정, 아래 "현재 개발 단계" 참고)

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

**1단계 (완료)**: 코어 전투 루프 + 도감(SRS) + 초급 사냥터 1개, 익명 인증, 패배 시 필드 스폰 복귀
**2단계 (완료)**: 몬스터 패트롤 AI, 전투력 기반 조우 판정, 레벨업 스탯 성장, 특성/패시브 스킬 시스템
**3단계 (완료)**: 
- UI 패널 4종(`GamePanels.tsx`+`panels/`): I/E/T/K 토글+ESC, `registry.set('uiPanelOpen')`로 Phaser 이동/조우 판정 차단 연동. StatsPanel/SkillsPanel/InventoryPanel/EquipmentPanel 구성
- `equipment`(카탈로그 8종 시딩)/`users/{uid}/inventory` 컬렉션 신규. `/api/character/equip-item`이 소유·슬롯 검증 후 트랜잭션으로 장착+combatPower 재계산. `applyEquipmentBonus`로 실제 전투 스탯(`playerStats`)에도 반영
- SFX: `HTMLAudioElement` 래퍼(`sfx.ts`), 파일 없어도 조용히 무시. 정답/오답/크리티컬/레벨업 연결 완료, "아이템 획득"은 상점/가챠 부재로 장비 장착 성공 시 임시 트리거(주석 처리됨, 추후 정식 연결 필요)
- BattleScene에 캐릭터/몬스터 이미지 표시 완료. 몬스터는 FieldScene에서 넘겨받은 `monster.config.monsterType`으로 정상 연결. **캐릭터는 진짜 레이어 조합이 아니라 `Player.ts`의 `PLAYER_TEXTURE_KEY` 상수로 완성형 전신 이미지(`male_clothes_front` 등) 하나를 임시 고정**해서 사용 중 — 원본 헤어/눈 에셋이 슬라이싱 안 된 레퍼런스 시트인 데다 배경도 불투명이라 실제 레이어링 불가능한 상태였음. 캐릭터 생성 화면(appearance 데이터) 구현 시점에 원본 에셋 재가공 후 진짜 레이어 조합으로 교체 예정
- `flashAndShake` 연출(흔들림+반투명 트윈)을 사각형 전용에서 이미지도 받도록 확장, 정답 시 몬스터/오답 시 캐릭터에 적용
**4단계 (완료)**:
- 탑다운 전환: 조사 결과 중력/bounce/jump/rope 관련 코드가 애초에 없었음(문서상 결정사항만 있었고 실제 구현된 적 없음) — 그래서 "제거"할 게 없었고, `Player.ts`의 vx/vy 대각선 이동도 이미 동작 중이었음. 실질적 수정은 대각선 이동 시 `Phaser.Math.Vector2` normalize+scale로 속력을 카디널과 동일하게 정규화한 것 하나
- Y-정렬: `FieldScene.ts`의 `updateYSort()`가 매 프레임 플레이어/몬스터 `setDepth(DYNAMIC_DEPTH_BASE + sprite.y)` 재계산
- 강제 조우: `F` 키(`keydown-F`)로 사거리(`FORCE_ENGAGE_RANGE_PX=60`) 안 가장 가까운 몬스터에게 전투력비 무시하고 즉시 전투 진입 — 기존 `startBattle(monster, forced)`를 그대로 재사용(이미 `forced=true`일 때 BattleScene이 "강제 조우!" 텍스트를 표시). 기존 overlap 기반 자동 조우(`checkEncounters`)와 완전히 별개 경로로 병행. 사거리 안에 들어오면 몬스터 머리 위에 "F: 강제로 싸움 걸기" 안내(`forceEngageHint`) 표시
- 붓 공격 연출: `BattleScene.ts`의 `spawnBrushSwing(critical)` — 실제 붓 이미지가 없어 플레이어 아바타 회전 트윈 + `Phaser.Curves.QuadraticBezier` 곡선 궤적(Graphics, 페이드아웃 후 destroy)으로 대체. 크리티컬이면 선 굵기/색상(회색 먹물→크리티컬 파티클과 동일한 금색)으로 구분. 실제 이미지·장비 등급별 색상 반영은 이후 과제

**5단계 (완료)**: 
- 자모 드랍: `src/lib/jamo.ts`(티어별 가중치 테이블, `rollJamoDrop(tier, critCount)` — 크리티컬 횟수만큼 드랍 확률 보너스), `src/lib/hangul.ts`(유니코드 음절 분해), `src/types/jamo.ts`. `src/app/api/battle/result/route.ts`의 승리 트랜잭션 안에서 `users/{uid}/jamoInventory/{tier}_{jamo}` 반영
- 단어 조합 UI: `src/components/panels/JamoPanel.tsx`("보유 자모"/"단어 도전" 탭, `J` 단축키로 `GamePanels.tsx`에 연결), `src/app/api/jamo/complete-challenge/route.ts`(서버 재검증 후 차감+보상), `scripts/seedWordChallenges.ts`(beginner 단어 8개 시딩)
- 먹물방울: `src/app/api/jamo/convert-to-droplet/route.ts`(같은 자모 5개 초과분만 전환), `src/app/api/jamo/refine-droplet/route.ts`(먹물방울 3개 소모, 95%/5% 정제)
- 전투 템포: `scripts/seedMap.ts`(`TEMPO_HP_MULTIPLIER=0.65`, 몬스터 HP 35% 하향), `BattleScene.ts`(`SHAKE_DURATION_MS` 60→30, `FLASH_DURATION_MS` 70→35, `TURN_PACING_MS` 1400→800), `src/lib/traits.ts`(`TIER_BASE_TIME_LIMIT_MS`, 초급 사냥터 제한시간 10→7초)

**5.5단계 (완료, 별도 세션 — 시청각 폴리싱)**:
- 오라: `equipment.ts`의 `EQUIPMENT_RARITY_COLORS`(등급별 색상), `Player.ts`가 `registry.events.on('changedata-equippedTitleRarity')`로 칭호 장착 시 `postFX.addGlow()` 실시간 적용. 몬스터는 커먼몹/미니몹 미구현 상태라 전부 네임드 취급, 보라 글로우 적용(필드+전투화면 양쪽)
- 타격 반짝이: `flashAndShake`에 `critical` 파라미터 추가, 런타임 생성 원형 텍스처로 파티클 버스트(일반 6개/크리티컬 14개, 자동 destroy)
- 발걸음: `footstep_01~03.ogg`(Kenney RPG Audio), `Player.update()`에서 이동 중 300~400ms 랜덤 간격 재생
- 클릭음: `click.ogg`(Kenney Interface Sounds), React는 `GamePanels.tsx`의 `document` 레벨 `pointerdown` 위임으로 전역 커버, Phaser 전투 화면 버튼은 개별 연결

**6단계 (완료)**: 몬스터 3계층(`types/map.ts`의 `MonsterTier`, `Monster.ts` 생성자가 계층별 분기 — named는 기존 이미지+보라 글로우, common은 같은 이미지를 축소해 재활용(글로우 없음), mini는 이미지 없이 자모 티어 색상 원(`TIER_COLORS_NUMERIC`)으로 클릭 가능하게 렌더링)
- 커먼몹 일필휘지전: `FieldScene.startQuickBattle()`이 전투력비 판정 없이 `quick-battle-started` 이벤트만 쏘고, `QuickBattlePanel.tsx`(React 오버레이, BattleScene 미사용)가 `/api/quickBattle/answer`로 반응속도 기반 데미지+콤보 드랍을 받아 로컬 HP를 차감. 종료 시 기존 `battle-ended` 이벤트를 그대로 재사용해서 `FieldScene.handleBattleEnded`가 승/패 처리를 그대로 담당(새 리스너 추가 없음)
- 미니몹 즉시처치: `Monster.ts`가 mini면 클릭 시 `mini-monster-clicked` 씬 이벤트, `FieldScene.handleContact`도 접촉이면 같은 처리로 합류 → `handleMiniKill()`이 축소+페이드 연출 후 기존 `spawner.defeat()` 리스폰 재사용 + `/api/miniMonster/kill` 호출. 콤보 표시는 `FieldScene`이 로컬 타이머로(니어미스 500ms 이하 시 경고색)
- 콤보 유효성 검증 공통 유틸: `src/lib/comboState.ts`의 `nextComboCount()` — 클라이언트가 보낸 comboCount는 신뢰하지 않고 `users/{uid}/comboState/{context}`(context: `"quickBattle"` | `"miniMonster"`) 문서 기준으로 서버가 직접 계산. 두 API 라우트가 윈도우 값만 다르게(5000ms/2000ms) 동일 함수 재사용
- 자모 드랍은 기존 `rollJamoDrop(tier, comboCount)`(`lib/jamo.ts`) 그대로 재사용, 먹물방울 가변 보상(1~3개 + 콤보 보너스, 3% 잭팟 5~10배)은 `rollMiniMonsterDrop()` 신규
- exp/골드는 커먼몹/미니몹 둘 다 이번 범위에서 제외(완료 기준에 없어서) — 자모/먹물방울 드랍 + SRS 기록(`gradeAnswer` 재사용)만
**7단계 (완료)**:
- 맵(TownScene, FieldScene): 처음엔 `첫마을.png`/`초급사냥터-마을근교들판.png` 원화를 통째로 배경 이미지로 늘려 썼다가(타일 그리드가 그대로 드러나는 문제 발견 후 수정) 둘 다 실제 Phaser Tilemap API로 교체. 두 원화 모두 128px 그리드 타일셋 시트라는 걸 확인(sharp로 그리드 크롭 검증). TownScene은 잔디/돌길/울타리 3종을 `public/assets/tilesets/town/town_tiles.png`로, FieldScene은 잔디/키큰풀/꽃밭 3종을 `public/assets/tilesets/field/field_tiles.png`로 32px 미니 타일셋 제작 후 `this.make.tilemap({data, tileWidth:32, tileHeight:32})` + `addTilesetImage`/`createLayer`로 25x19 배열 기반 맵 실제 배치. TownScene은 중앙 3칸 폭 돌길이 스폰~포탈을 연결(상단 울타리에 돌길 자리만 입구로 비움), FieldScene은 길 없이 순수 잔디 위에 키큰풀/꽃밭을 `(row,col)` 기반 결정적 패턴으로 흩뿌려 단조로움 방지
- TownScene 신규(`src/game/scenes/TownScene.ts`): RTDB 동기화 없음. NPC 3종(방물장수/옛이야기 할머니/서당 훈장님)은 정적 도형+라벨 placeholder(대화 없음), 돌길/울타리와 겹치지 않는 좌표로 배치. 포탈 존에 접촉하면 `this.scene.start("FieldScene")`으로 전환 — **별도 `/town` 라우트가 아니라 같은 Phaser 게임 인스턴스 안의 씬 전환으로 구현**(FieldScene→BattleScene의 기존 pause/launch 패턴과 동일 계열 결정, 위 "인증/라우트 구조" 참고). `config.ts`의 scene 배열이 `[TownScene, FieldScene, BattleScene]`으로 TownScene부터 부팅
- 캐릭터 생성/선택(`/characters`): 계정당 3슬롯, `users/{uid}/characters/{characterId}` 서브컬렉션(위 스키마 섹션 참고). `/api/character/create`(3슬롯 제한 트랜잭션 검증 + 생성 즉시 자동 선택)/`/api/character/select` 신규. 성별만 실제 텍스처(`male_clothes_front`/`female_clothes_front`)에 반영, 헤어/눈/피부색/머리색은 선택 UI+저장만. **닉네임은 이 화면이 아니라 `/`에서 계정 단위로 입력**(아래 참고, "닉네임/캐릭터 이름 분리" 섹션의 캐릭터별 닉네임 설계와는 다름)
- `Player.ts`가 고정 `PLAYER_TEXTURE_KEY` 대신 `getPlayerTextureKey(gender)`로 생성자 파라미터를 받도록 변경(TownScene/FieldScene/BattleScene 전부 `registry.get('characterGender')` 기반으로 통일)
- 로그인: 익명 인증 유지 + `/`에서 최초 접속 시만 닉네임 입력(`/api/user/set-nickname`, `users/{uid}.nickname`), 이후 접속은 "시작하기" 버튼만
- `/play`는 `userDoc.activeCharacterId`가 없으면 `/characters`로 리다이렉트하는 가드 추가
- 검증됨: 접속→닉네임→캐릭터 생성/선택→마을(TownScene)→포탈→사냥터(FieldScene)→전투(네임드/커먼/미니 전부)까지 끊김 없이 동작 확인

**7.5단계 (완료, 별도 세션 — 7단계 마무리: 왕복 이동/명예의 전당/단어 설명/온보딩/디스크리미네이터)**:
- 아키텍처 결정: 캐릭터별 닉네임은 만들지 않고 계정 단위(`users/{uid}.nickname`) 유지로 확정(위 "닉네임/캐릭터 이름 분리" 참고). 대신 닉네임 저장 시(`/api/user/set-nickname`) 서버가 4자리 랜덤 `discriminator`를 함께 생성해 "닉네임#1234" 형태로 구분(유니크니스 조회 없음 — 중복 허용이 전제)
- 마을↔사냥터 왕복: `FieldScene.ts`에 마을 복귀 포탈(우하단, 몬스터 패트롤 반경과 안 겹치는 자리) 신규, TownScene 포탈과 동일한 bounds-intersection 패턴으로 `scene.start("TownScene")`
- 명예의 전당: `leaderboardStats/{uid}` 최상위 컬렉션 신규(공개 읽기), `users/{uid}.wordsCreatedCount` 신규. `src/lib/leaderboard.ts`의 `buildLeaderboardStats(user)`를 `/api/battle/result`(승리 시)와 `/api/jamo/complete-challenge`(완료 시, wordsCreatedCount +1)가 자기 트랜잭션 안에서 그대로 재사용해 동기화 — 새 API 없이 기존 라우트에 한 줄씩만 추가. TownScene 좌하단에 표지 오브젝트 배치, F키 상호작용 시 `hall-of-fame-opened` 이벤트로 `HallOfFamePanel.tsx`(신규, 클라이언트에서 3부문 `orderBy+limit(3)` 직접 조회)가 열려 "닉네임#1234 — 값" 형식으로 표시
- 단어 설명/예문: `WordChallengeDoc`에 `definition`/`exampleSentence` 추가, 기존 8개 챌린지에 실제 값 채워 재시딩(`scripts/seedWordChallenges.ts`). `/api/jamo/complete-challenge` 응답에 포함, `JamoPanel.tsx`가 완료 직후 곧장 닫지 않고 설명/예문 카드를 보여준 뒤 닫기 버튼으로 닫힘
- 온보딩 흐름: 위 "온보딩 흐름" 섹션 참고. `users/{uid}.hasSeenIntro` 신규(`/api/user/mark-intro-seen`). `IntroCutscene.tsx`(신규, 5장 텍스트 슬라이드+스킵)를 `/play/page.tsx`가 `hasSeenIntro=false`일 때 자동 표시, 우상단 "다시보기" 버튼으로 재생 가능(재생은 hasSeenIntro/튜토리얼 전환에 영향 없음 — 최초 1회 여부는 `isFirstTimeIntroRef`로 별도 추적). `TutorialScene.ts` 신규(잔디 단색 맵, 자모비 placeholder, F키 대사 순환, 포탈로 TownScene 복귀), `config.ts` scene 배열에 추가하되 자동 부팅 대상은 아니고 컷신 종료 직후 `/play/page.tsx`가 명시 전환
  - **버그 발견 및 수정**: `gameInstance.scene.start(key)`(전역 SceneManager)는 씬 내부의 `this.scene.start(key)`와 달리 "현재 씬"을 자동으로 멈춰주지 않는다 — 처음엔 TutorialScene 시작 전에 `scene.stop("TownScene")`을 안 해서 두 씬이 동시에 활성 상태로 남아있었음(둘 다 입력을 받아 캐릭터가 겹쳐 움직이는 문제). 명시적 `scene.stop()` 추가로 수정, 브라우저에서 재검증 완료
- 검증됨: 신규 계정으로 전체 온보딩(닉네임+디스크리미네이터→캐릭터 생성→컷신 자동표시+`[주인공]`치환 확인→튜토리얼 대사 순환→포탈로 마을→마을 F키 NPC 대화/명예의 전당→사냥터 왕복 포탈→잠긴 포탈 툴팁) 전부 실제 동작 확인. `leaderboardStats`/`wordsCreatedCount`는 실제 전투 승리·챌린지 완료 API 호출로 값이 갱신되는 것까지 확인

**8단계 (완료, 별도 세션 — BGM 전체 교체 / 자모비 에셋 인제스트 / 튜토리얼 온보딩 대화 재구성)**:
- **BGM 교체**: `data/raw-assets/bgm/`(원래 프로젝트 루트에 `bgm처리 전/`으로 와 있던 걸 다른 raw-assets 하위폴더들과 동일한 위치 규칙으로 이동)의 신규 음원 5개로 `public/assets/bgm/*.mp3` 전량 교체(마을/초급/중급/고급/최상급). 기존 `field_advanced_2.mp3`(고급 사냥터 변주곡)는 이번 세트에 없어서 파일 자체를 삭제하고, `src/lib/bgm.ts`의 `BGM_FILES`도 `Record<BgmKey, string[]>`(변주곡 랜덤 재생용)에서 `Record<BgmKey, string>`으로 단순화 — `playBgm()`의 랜덤 선택 로직도 함께 제거(다시 변주곡이 생기면 `string[]`로 되돌릴 것)
- **자모비 에셋 인제스트**: `scripts/ingestNpcAssets.ts` 신규(`npm run ingest-npc-assets`), 기존 인제스트 스크립트들과 동일한 마젠타 배경 판별 색조 패턴(`isMagentaish`) 재사용
  - `data/raw-assets/monsters/요정-자모비.png`(정지 이미지) → 배경 제거 + trim/resize(256px 상한, 캐릭터/몬스터와 동일 기준) → `public/assets/npcs/jamobi_idle.png`
  - `data/raw-assets/monsters/자모비-애니메이션.mp4`(원본 10초, 24fps 루프) → 실측 결과 "뿅" 등장 플래시는 처음 0.2초뿐이고 이후는 계속 도는 잔잔한 반짝임 아이들 루프라, 전체를 안 쓰고 앞 1.5초(10fps, 15프레임)만 추출 → 프레임별 배경 제거 → 전체 프레임 공통(합집합) 알파 바운딩박스로 잘라 128px 정사각 셀에 균일 정렬 → 4x4 그리드 스프라이트시트 `public/assets/npcs/jamobi_intro_spritesheet.png` + 메타데이터 `jamobi_intro_spritesheet.json`(frameWidth/frameHeight/frameCount/columns/rows/fps — `TutorialScene.ts`가 이 값과 반드시 일치하는 상수를 하드코딩해서 씀, JSON을 런타임에 fetch하진 않음)
  - ffmpeg 프레임 추출용 `ffmpeg-static`(바이너리 포함, ~80MB)은 이 스크립트 실행 시에만 필요해서 **package.json에 상시 의존성으로 남기지 않음**(Cloud Build가 매 배포마다 devDependencies를 전부 내려받는데 이 무거운 패키지가 상시 포함되면 배포마다 불필요한 비용 발생 — 이전 세션의 "이미지 파이프라인/배포 용량" 교훈과 동일 원칙). 재실행 필요 시 `npm install --save-dev ffmpeg-static` 먼저 실행
- **튜토리얼 온보딩 대화 재구성**: `TutorialScene.ts`가 씬 시작 시 자모비 스프라이트시트로 등장 애니메이션을 1회 재생(`repeat:0`, 재생 중엔 `uiPanelOpen=true`로 이동 차단) → `ANIMATION_COMPLETE`에서 `jamobi_idle` 정지 이미지로 텍스처 전환 → 곧바로 `game.events.emit("npc-dialogue-opened", ...)`로 한지 대화창을 자동으로 연다. 이후 F로 자모비와 다시 상호작용하면 애니메이션 없이(이미 idle 상태) 같은 대화를 처음부터 다시 볼 수 있음
  - 대화 8줄 구성: 세계관 소개(worldbuilding.md 요약 — 자모비 자기소개, 먹물 불가사리/백지화 현상, 훈민의 눈 각성) 3줄 → 조작법(이동/상호작용) 2줄 → 진행 방식(전투 정답=공격·크리티컬, 몬스터 처치→자모 획득→J 패널 단어 조합) 2줄 → 마을 이동 안내 1줄. 기존엔 화면 하단 단순 텍스트 박스+F로 한 줄씩 순환이었던 걸 NPC 대화 UI 작업 때 만든 한지 `DialoguePanel.tsx`로 완전히 갈아탐
  - `NpcDialoguePayload` 타입을 `TownScene.ts` 로컬 정의에서 `src/types/dialogue.ts`로 분리(TutorialScene도 같은 타입을 써야 해서) — `color`(색상 원 placeholder)는 선택 필드가 되고, 신규 `portraitSrc`(실제 이미지 경로)가 있으면 `DialoguePanel.tsx`가 원 대신 그 이미지를 그림. TownScene의 기존 NPC들은 계속 `color`만 쓰고, 자모비만 `portraitSrc: "/assets/npcs/jamobi_idle.png"` 사용
- 검증됨: 수동으로 애니메이션 프레임을 진행시켜 확인 — 등장 애니메이션 재생 → idle 전환 → 대화 자동 오픈(1/8부터) → 8번 클릭 시 정상 종료(`uiPanelOpen` false로 원복) → F로 재상호작용 시 애니메이션 없이 대화만 처음부터 재생 전부 확인. `town_common.mp3` 등 교체된 BGM 파일이 실제로 로드되는 것도 네트워크 요청으로 확인

**9단계 (완료, 별도 세션 — 그래픽 선명도/캐릭터 가시성/OG 메타태그/전체화면 스케일링)**:
- **그래픽 깨짐(흐림) 수정**: `config.ts`에 `pixelArt: true`(nearest-neighbor 필터링 강제, 기본값인 bilinear가 도트 그래픽을 흐릿하게 스케일링하고 있었음) + `roundPixels: true`(서브픽셀 좌표 이동 시 타일 경계 시밍/이음선 방지) 추가. 브라우저에서 `canvas`의 `image-rendering: pixelated` 계산값으로 적용 확인
- **캐릭터 가시성**: `Player.ts`에 발밑 반투명 검정 타원 그림자 신규(`SHADOW_ALPHA=0.32`, depth 고정값 5 — 타일 레이어(depth 0)보다 위, 모든 동적 오브젝트(`DYNAMIC_DEPTH_BASE=10` 이상)보다 아래라 다른 캐릭터/몬스터를 가리지 않음). glow(`postFX.addGlow`)도 검토했으나 그 슬롯은 이미 칭호 등급 글로우가 `fx.clear()`로 통째로 관리 중이라 상시 발광과 공존시키기 번거롭고, 타일 배경과의 명도 대비 목적엔 그림자가 더 직관적이라 채택. `Player`가 공유 클래스라 FieldScene/TownScene/TutorialScene 전부 자동 적용, BattleScene은 `Player` 클래스를 쓰지 않고 별도 정적 아바타 이미지라 영향 없음(의도대로)
- **Open Graph 메타태그**: `layout.tsx`에 실제 타이틀/설명("말문 - 사라진 단어를 찾아 떠나는 여행" / "사라진 한글을 찾아 떠나는 여행")과 `openGraph.images`(`title_logo.png`) 추가, 기존 "Create Next App" 보일러플레이트 방치돼 있던 것 교체. `metadataBase`가 없으면 상대 경로 `og:image`가 빌드 시 `localhost`로 잘못 고정되는 Next.js 특성 때문에 Firebase App Hosting 기본 URL(`https://mal-moon--mal-moon.asia-east1.hosted.app`)을 잠정값으로 지정 — **결정사항 아님**, 커스텀 도메인 연결 시 반드시 갱신 필요. 겸사겸사 `<html lang="en">`(보일러플레이트 잔재, 다국어 지원 방침상 한국어 기본과 불일치)도 `"ko"`로 수정
- **전체화면 스케일링**: `config.ts`의 Scale Manager를 `Phaser.Scale.FIT` + `CENTER_BOTH`로 설정. RESIZE는 채택 안 함 — 모든 씬이 `GAME_WIDTH`/`GAME_HEIGHT`(800x600) 기준 절대좌표로 UI/포탈/NPC 위치를 하드코딩하고 있어서 내부 해상도 자체가 바뀌면 그 좌표들이 전부 어긋남. FIT은 내부 해상도는 고정한 채 캔버스만 비율 유지로 스케일링(여백 레터박스)하므로 기존 좌표 체계를 안 건드리고 화면 크기 대응 가능. Scale Manager가 채울 공간을 측정할 수 있도록 `PhaserGame.tsx`의 컨테이너 div와 `/play/page.tsx`의 게임 렌더링 컨테이너(`gameContainerStyle`, 로딩/에러 텍스트 중앙정렬용 `containerStyle`과는 분리)에 각각 `100%`/`100vw·100vh` 명시 필요했음(없으면 캔버스 자기 크기로 수렴해 스케일링이 아예 안 일어남)
- 검증됨: 브라우저에서 `canvas.width/height`(내부 해상도 800x600 유지) vs `getBoundingClientRect()`(뷰포트 1280x720 기준 960x720으로 확대, 좌우 160px씩 대칭 레터박스) 실측으로 FIT+CENTER_BOTH 동작 확인. `image-rendering: pixelated` 계산값 확인. `Player.shadow`(Ellipse, depth 5, fillAlpha 0.32, 스프라이트 발밑 좌표) 존재 및 위치 확인. `document.querySelector('meta[property="og:title"]')` 등으로 OG 태그 렌더링 확인

**10단계 (완료, 별도 세션 — 캐릭터 복장/커먼몹/먹물방울 이미지 반영)**:
- **캐릭터 복장(레벨별, 손/발 포함)**: `data/raw-assets/clothes/`(남/여 각 3종, "복장1~3")를 `ingestCharacterAssets.ts`가 처리 — 기존 스크립트가 `data/raw-assets/characters/`만 스캔하던 걸 `OUTFIT_RAW_DIR`(clothes/) 병행 스캔으로 확장하고, `AssetType`에 `"outfit"` 추가 + `복장(\d+)` 패턴 파서 신규(파일명 숫자를 그대로 outfit 레벨 접미사로 사용). 출력: `public/assets/characters/{gender}_outfit_lv{1|2|3}.png`. **레벨 구간별 복장 스왑 로직(Lv1~4/10~14 등 실제 장착 판정)은 아직 미구현** — 지금은 이미지 파일만 표준 경로에 준비된 상태이고, `Player.ts`는 여전히 고정 `male_clothes_front`/`female_clothes_front` 텍스처만 사용 중(스왑 로직은 다음 단계)
- **커먼몹 전용 이미지**: `data/raw-assets/monsters/커먼-*.png`(6종) → 신규 `scripts/ingestMonsterVariantAssets.ts`(`npm run ingest-monster-variants`)가 처리. 실측 결과 이 소스들은 (네임드 몬스터와 달리) 캐릭터/UI 에셋과 동일한 단색 마젠타 배경이라 무거운 rembg AI 파이프라인 대신 `ingestUiAssets.ts`에서 검증된 소프트 알파 램프+디스필 로직을 재사용하는 가벼운 TS 스크립트로 분리(Python `ingest_monster_assets.py`를 확장하지 않음). 출력 파일명은 기존 `MONSTER_NAME_SLUGS`(`ingest_monster_assets.py`)의 슬러그를 그대로 재사용해 계열 일관성 유지: `monster_common_{slug}.png`(예: `monster_common_ttejaengi_daltokki.png`). 매핑: 토끼←떼쟁이달토끼, 요괴←새내기도깨비, 여우←길잃은구미호, 허수아비←장난꾸러기장승, 유령←게으른저승사자, 바위정령←바위산신령
  - `Monster.ts`/`MonsterSpawner.ts`/`types/map.ts`(`MapSpawnPoint`)에 `name?: string` 필드 신규 — 커먼몹 표시 이름("토끼" 등)을 스폰 데이터에서 그대로 흘려보냄. `QuickBattlePanel.tsx`에 이름 라벨 추가(없으면 "몬스터" 폴백)
  - `scripts/seedMap.ts`의 `commonSpawnDesigns`가 기존엔 네임드와 같은 `monsterType`(예: `monster_tier1_ttejaengi_daltokki`)을 재활용했는데, 이제 전용 이미지(`monster_common_ttejaengi_daltokki`)로 교체 — `Monster.ts`의 렌더링 코드 자체는 이미 `config.monsterType`을 그대로 텍스처 키로 쓰는 범용 구조라 **코드 변경 없이 데이터(seedMap.ts)만 바꿔서 해결됨**(단, 코드에 남아있던 "네임드 이미지 재활용" 관련 주석은 최신화). Firestore에 실제 재시딩 완료(`npm run seed:map`)
  - 6종 전부 인제스트는 완료됐지만 `beginner-field` 맵엔 아직 커먼 스폰 포인트가 1개(토끼)뿐 — 나머지 5개(`monster_common_saenaegi_dokkaebi` 등)는 이미지+슬러그 매핑까지 준비된 상태로 대기, 실제 배치는 맵 밸런스 결정이라 임의로 늘리지 않음(**다음 단계**)
- **먹물방울(미니몹) 티어별 이미지**: `data/raw-assets/monsters/먹물방울(*).png`(4종, 초급/중급/고급/최상급)도 같은 `ingestMonsterVariantAssets.ts`가 처리(동일 마젠타 소스). `JamoTier`(beginner/intermediate/advanced/topTier)와 1:1 매핑해 `public/assets/monsters/ink_droplet_{tier}.png`로 저장. `Monster.ts`가 미니몹 렌더링 시 `ink_droplet_{jamoDropTier}` 텍스처가 로드돼 있으면 이미지로, 없으면 기존 `TIER_COLORS_NUMERIC` 색상 원으로 폴백(하위 호환). `FieldScene.preload()`가 실제 배치된 티어만 골라 로드(현재 맵은 beginner만 사용 중)
- 검증됨: 브라우저에서 `FieldScene`을 직접 스텝시켜 스폰된 몬스터 목록을 실측 — named 2종은 기존 이미지 그대로, common 1종은 `monster_common_ttejaengi_daltokki` 텍스처+`name:"토끼"` 확인, mini 2종은 `ink_droplet_beginner` 텍스처(색상 원 아님) 확인. `quick-battle-started` 이벤트를 직접 발생시켜 `QuickBattlePanel`에 "토끼" 라벨이 실제로 렌더링되는 것까지 확인. `npx tsc --noEmit`/`npm run build` 통과

**10.5단계 (완료, 별도 세션 — 헤어/눈 실제 레이어 합성)**:
- **인제스트**: `data/raw-assets/hair/`, `data/raw-assets/eyes/`(8종씩, 남4/여4) 신규 — 기존 `data/raw-assets/characters/`의 구형 부분 세트(성별당 2~3종, "기본눈2" 등)는 파일명이 겹쳐서(같은 `male_hair_01.png` 등으로 출력) `data/raw-assets/characters/_deprecated_partial_hair_eyes/`로 이동(삭제 아님, 보존). `ingestCharacterAssets.ts`에 세 가지 확장: (1) `HAIR_RAW_DIR`/`EYE_RAW_DIR` 스캔 추가, (2) `parseHairOrEyeFileName()` 신규 — 이 두 폴더는 "남자-더벅머리.png"처럼 캐주얼 성별 토큰(남성/여성이 아니라 남자/여자)+하이픈 구분자를 쓰고 번호 대신 스타일 이름이라, `HAIR_STYLE_ORDER`/`EYE_STYLE_ORDER`(고정 순서 배열)로 스타일명→variant 번호를 매핑, (3) **워터마크 제거**(`removeStrayBlobs()`) — 원화 우하단에 작은 반짝이 워터마크(Gemini Gem 서명 추정)가 항상 찍혀 있는데, 기존 `trim()`이 이미지 전체 불투명 픽셀의 bounding box를 잡다 보니 본체와 떨어진 이 점 하나가 trim 결과를 우하단으로 확장시켜 레이어 정렬을 어긋나게 만들었음(연결성분 단위로 나눠 전체 픽셀의 1% 미만인 작은 성분만 투명화 — 위치가 파일마다 달라 고정 좌표로는 못 자름, 눈은 좌우가 분리된 두 덩어리라 "가장 큰 것만 남기기"도 못 씀). 출력: `public/assets/characters/{gender}_hair_01~04.png`, `{gender}_eye_01~04.png`
- **정렬 비율 보정(1차, 이후 10.6단계에서 실제로는 불충분했던 것으로 재확인됨)**: sharp로 오프라인 합성 테스트를 반복해 실제 8×8 조합을 눈으로 확인하며 보정. 처음 시도한 "세로 중심 앵커"는 긴 머리(여성 style1 "긴머리")처럼 아래로 길게 늘어지는 스타일에서 이미지 전체 높이에 끌려 내려가 얼굴이 완전히 가려지는 심각한 오정렬을 일으켰음 — "머리 이미지의 **윗변**을 바디 상단 기준 고정 오프셋에 앵커"하는 방식으로 바꾸자 오프라인 테스트에서는 8종 전부 정렬돼 보였음(`HAIR_WIDTH_RATIO=0.95`/`HAIR_TOP_OFFSET_RATIO=-0.275`/`EYE_WIDTH_RATIO=0.55`/`EYE_CENTER_Y_RATIO=0.24`). 실제로는 이 단일 전역 오프셋만으로는 부족했다 — 아래 10.6단계 참고
- **타입**: `src/types/character.ts`의 `HairStyle`/`EyeShape`를 `style1~2` → `style1~4`로 확장(기존 "style1"/"style2" 저장 문서와 호환), `HAIR_STYLE_LABELS`/`EYE_SHAPE_LABELS`(성별별 실제 스타일명 표시용) 신규
- **렌더링(공용)**: `src/lib/characterLayers.ts` 신규 — 정렬 비율 상수 + 텍스처 키/URL 헬퍼를 Phaser(`Player.ts`)와 React DOM(`/characters` 미리보기) 양쪽이 공유(비율이 어긋나면 두 렌더링 결과가 서로 달라지므로 반드시 공유 필요)
- **Player.ts**: 기존 `sprite`(바디, 완성형 "기본복장" 이미지 — 대머리+이목구비 포함) 위에 `eyeLayer`/`hairLayer`(순수 장식용 `Phaser.GameObjects.Image`, null 가능) 신규. 외부 씬 코드(FieldScene/TownScene/TutorialScene의 depth 정렬·`getBounds()` 충돌판정)는 계속 `sprite`만 참조하면 되도록 유지하고, 장식 레이어는 `update()`에서 매 프레임 `sprite`를 따라가며(`syncDecorativeLayers()`) depth도 `sprite.depth + 0.1/0.2`로 함께 갱신(정확히는 그 프레임 Y-정렬이 `player.update()` 이후 실행되는 씬도 있어 1프레임 지연이 있을 수 있으나 연속적인 값이라 시각적으로 무의미). 칭호 글로우(`applyTitleGlow`)도 바디뿐 아니라 눈/헤어 레이어까지 함께 적용(반쪽만 빛나는 어색함 방지). 생성자 시그니처가 `textureKey: string` → `gender, hairStyle, eyeShape` 3개 파라미터로 변경 — 호출부(FieldScene/TownScene/TutorialScene) 전부 갱신, `readCharacterAppearanceFromRegistry()`/`preloadPlayerTextures()` 신규 헬퍼로 세 씬의 반복 코드 제거. **BattleScene은 범위 밖**(Player 클래스를 안 쓰고 별도 정적 아바타 이미지라 계속 바디만 표시 — 필드에서는 헤어/눈이 보이는데 전투 화면에서는 대머리로 보이는 시각적 불일치가 생김, 다음 단계 후보로 보고)
- **registry 배선**: `PhaserGame.tsx`에 `characterHairStyle`/`characterEyeShape` props 추가(`characterGender`와 동일 패턴), `/play/page.tsx`가 이미 불러오던 `characterData`(CharacterDoc)에서 `hairStyle`/`eyeShape`도 함께 state로 저장해 전달
- **`/characters` 화면**: `CharacterLayeredPreview.tsx`(신규, `src/components/`) — body+eye+hair 3개 `<img>`를 절대좌표로 스택. Phaser처럼 텍스처의 실제 픽셀 크기를 미리 알 수 없어 `onLoad`에서 `naturalWidth/Height`를 읽어 `characterLayers.ts`와 같은 비율 계산을 JS로 재현(레이어 크기 확정 전엔 `opacity:0`으로 숨겨 레이아웃 튐 방지). 슬롯 카드 썸네일(120px)과 생성 폼 미리보기(160px) 양쪽에 적용, 헤어/눈 선택 버튼 라벨을 `style1`/`style2` 원문 대신 `HAIR_STYLE_LABELS`/`EYE_SHAPE_LABELS` 실제 스타일명으로 교체 — 버튼 클릭 시 즉시 리렌더되어 실시간 미리보기 반영 확인됨
- 검증됨: 브라우저에서 실제로 닉네임 입력 → 캐릭터 생성 화면 진입 → "장난기" 눈 버튼 클릭 시 미리보기가 `male_eye_03.png`로 즉시 전환되는 것을 DOM에서 확인, 남성+더벅머리+장난기눈 조합으로 캐릭터 생성 후 `/play`(TutorialScene)에 진입해 Phaser 캔버스를 직접 캡처 — 인게임 캐릭터가 `/characters` 미리보기와 동일하게(같은 정렬 비율) 헤어/눈이 정확히 합성되어 렌더링되는 것을 확인. `npx tsc --noEmit`/`npm run build` 통과

**10.6단계 (완료, 별도 세션 — 10.5단계 사용자 검수 후 버그 수정 일괄)**: 실제 사용자가 캐릭터 화면을 써보고 보고한 7가지 문제를 한 번에 처리.
- **헤어/눈 정렬 실제 재검증 및 근본 수정**: 10.5단계의 "8종 전부 정렬됨" 판단이 실제로는 틀렸음이 확인됨 — 남성 style2("땋은머리")는 눈이 머리카락에 상당 부분 가려지고, 여성 style1("긴머리")은 눈이 아예 안 보이는 심각한 오정렬이 실제 브라우저 렌더링(오프라인 sharp 테스트가 아니라 `/characters` 페이지의 실제 React 컴포넌트, Phaser 인게임 캔버스)에서 재현됨. 원인 규명: 알파 채널에서 "머리카락에 완전히 둘러싸인 투명 영역(얼굴 구멍)"을 flood-fill로 찾아보니, 그 구멍이 **헤어 이미지 자신의 트리밍된 높이 대비** 스타일마다 서로 다른 위치에 있었음(각 스타일이 별도로 생성된 원화라 "카메라"가 다름) — 전역 `HAIR_TOP_OFFSET_RATIO` 하나로는 애초에 8종 전부를 맞출 수 없는 구조적 문제였음. 해결: `src/lib/characterLayers.ts`에 `HAIR_TOP_OFFSET_OVERRIDES`(성별+스타일별 보정값) + `getHairTopOffsetRatio()` 신규 — 얼굴 구멍 중심이 `EYE_CENTER_Y_RATIO`와 일치하도록 역산한 보정값을 문제가 확인된 두 스타일(남성 style2 `-0.1765`, 여성 style1 `-0.0731`)에만 적용, 나머지 6종은 실제 렌더링에서 이상 없음을 재확인해 전역 기본값(`-0.275`) 유지. `Player.ts`/`CharacterLayeredPreview.tsx` 둘 다 이 함수를 거치도록 교체
- **머리색/피부색 실제 렌더링 반영**: 별도 피부/머리 전용 레이어 자산이 없어(바디 텍스처가 피부+의상 통합, 헤어는 이미 분리 레이어) 곱연산(multiply) 틴트로 근사 — Phaser는 `Image.setTint()`, DOM은 `mix-blend-mode: multiply` 오버레이(`isolation:isolate`로 감싸서 블렌드가 다른 레이어로 새지 않게 함). `src/lib/characterLayers.ts`의 `SKIN_TONE_TINTS`(index 0 = `#ffffff` = 곱연산 항등원이라 기존 캐릭터 외형 불변) 신규. **알려진 한계**: 피부 톤 틴트가 의상까지 함께 물들임(분리된 피부 전용 레이어가 없어서 — 정식 해결은 향후 원화 재작업 필요, 지금은 시각적으로 "톤이 바뀐다"는 요구는 충족하되 의상 색까지 같이 바뀌는 부작용은 알려진 트레이드오프로 문서화)
- **로그아웃 버튼**: `SettingsPanel.tsx`(⚙ 패널)에 추가하되, 실제 `signOut()`은 호출하지 않음 — 현재 인증이 익명 로그인뿐이라 signOut 후 재접속 시 `signInAnonymously()`가 완전히 새 uid를 발급해서 지금까지 데이터(레벨/골드/캐릭터 등)로 되돌아올 방법이 없어짐(실질적으로 계정 삭제와 동급인 되돌릴 수 없는 데이터 손실). "로그아웃" 버튼의 실제 동작은 `router.push("/")`(메인 화면 이동)만 수행 — 정식 로그인(구글 등) 연동 후 익명→정식 계정 업그레이드가 갖춰지면 그때 진짜 signOut을 붙이는 게 안전
- **캐릭터별 닉네임**: 계정 단위 `users/{uid}.nickname`(로그인 시 1회, 리더보드/전당용)은 "닉네임/캐릭터 이름 분리" 결정대로 그대로 유지하되, 별도로 `CharacterDoc.nickname`(신규, `CHARACTER_NICKNAME_MAX_LENGTH=12`) 필드를 캐릭터 생성 폼에 입력란으로 추가 — 서버(`/api/character/create`)가 같은 계정의 기존 캐릭터들과 트랜잭션 내에서 중복 검사(계정 내 유니크, 전체 유저 대상 아님). `getCharacterNickname()` 헬퍼가 `/characters` 슬롯 카드 라벨에 사용되고, 필드가 없는 구형 캐릭터 문서는 기존 `getCharacterDisplayName(gender)`(다온/소리)로 자동 폴백 — 마이그레이션 없이 하위 호환
- **NPC 대화창 플레이어 초상**: `DialoguePanel.tsx`가 `playerTextureKey`(바디만, 대머리로 보임) 대신 `CharacterLayeredPreview`로 교체 — `NpcDialoguePayload.playerAppearance: CharacterAppearance` 전체를 넘기도록 `types/dialogue.ts` 변경, `TownScene.ts`/`TutorialScene.ts`가 `playerTextureKey` 필드를 `playerAppearance`로 교체해 전달
- **먹물방울(미니몹) 처치 피드백**: `FieldScene.handleMiniKill()`에 클릭 즉시 `playSfx("itemAcquired")`(서버 응답 기다리지 않고 반응성 확보) + 서버 응답이 오면 실제 보상량으로 "+N"(잭팟이면 "대박! +N") 텍스트가 처치 위치에서 위로 떠오르며 사라지는 연출(`showMiniKillPopup`) 추가 — 이전엔 인벤토리 state만 조용히 갱신되고 아무 피드백이 없어 처치 여부를 알기 어려웠음
- **일필휘지전 다음 문제 순삭 버그**: `QuickBattlePanel.tsx`의 라운드별 자동 시간초과 타이머가 `handleAnswer` 호출 시 즉시 해제되지 않고, `currentItem`이 실제로 바뀌는 시점(정답 처리 후 `NEXT_ROUND_DELAY_MS=700ms` 뒤)까지 계속 살아있던 레이스 컨디션이 원인 — 답변이 늦을수록 그 간격이 좁아져서, 응답 처리 지연이 겹치면 이미 답한 라운드에 대해 옛 타이머가 뒤늦게 발동해 "시간초과"를 한 번 더 처리하고 라운드를 통째로 하나 건너뛰게 만들었음(다음 문제가 순식간에 지나가며 의도치 않은 오답으로 이어짐). `handleAnswer` 진입 즉시 `timeoutRef`를 직접 해제하도록 수정해 재발동 원천 차단
- 검증됨: 브라우저에서 8종(헤어)×대표 눈 조합 전부를 `/characters` 실시간 미리보기로 재캡처해 정렬 확인(문제였던 2종 포함 전부 정상), Phaser 인게임(TownScene)에서 스킨톤/헤어컬러 틴트 적용 확인, 신규 캐릭터에 닉네임 입력 후 슬롯 카드에 반영되는 것과 기존(닉네임 필드 없는) 캐릭터가 다온/소리로 폴백되는 것 둘 다 확인. `npx tsc --noEmit`/`npm run build` 통과

**10.7단계 (완료, 별도 세션 — 초급 사냥터 커먼몹 2종 배치)**:
- `data/raw-assets/monsters/` 원본 파일명(`1_초급_떼쟁이달토끼.png`, `2_중급_길잃은구미호.png`, `3_고급_게으른저승사자.png` 등, `N_티어_이름` 접두어)을 근거로 인제스트된 커먼몹 6종의 실제 네임드-티어 매핑을 재확인: 토끼/요괴(← 떼쟁이달토끼/새내기도깨비)=**초급**, 여우/허수아비(← 길잃은구미호/장난꾸러기장승)=**중급**, 유령/바위정령(← 게으른저승사자/바위산신령)=**고급**. "몬스터는 자신이 속한 사냥터 티어의 자모만 드랍"(CLAUDE.md 자모 드랍 섹션) 원칙상, 지금 실제 콘텐츠가 있는 사냥터는 `beginner-field` 하나뿐이라 **요괴(초급) 1종만** `commonSpawnDesigns`에 추가(좌표 250,550 · 토끼와 동일 스탯 패턴: maxHp 30/attack 3/patrolRadius 60). 나머지 4종(여우/허수아비/유령/바위정령)은 중급/고급 사냥터가 아직 잠긴 포탈 placeholder(`intermediate-field.spawnPoints: []`)뿐이라 배치할 대상 필드 자체가 없어 **보류** — 요청받은 "5종 전부 추가"보다 좁게 처리한 것이지만, 사용자가 직접 지정한 티어-일치 기준을 그대로 따른 결과
- `npm run seed:map` 재시딩 후 브라우저에서 `game.__debugGame`(임시 디버그 훅, 검증 후 제거)으로 `FieldScene.spawner.getAll()`을 직접 조회해 6개 스폰(named 2 + common 2 + mini 2) 전부 올바른 `monsterTier`/`monsterType`/좌표인지 확인, Phaser 캔버스 캡처로 토끼(흰 토끼)와 요괴(초록 도깨비) 두 커먼몹이 필드에 시각적으로 동시에 보이는 것까지 확인. `npx tsc --noEmit` 통과

**11단계 (완료, 별도 세션 — 레벨 구간별 복장 지급: 자모비 선물 이벤트)**:
- **결정사항(자동 스왑 아님)**: 레벨 5/10 도달 시 새 복장(`{gender}_outfit_lv{2,3}.png`)을 그냥 자동으로 갈아입히지 않고, 자모비가 마을에 나타나 선물로 건네는 연출을 거쳐서 반영한다 — 진행도 변화가 화면 밖에서 조용히 일어나는 것보다 세계관 캐릭터를 통해 "성장을 지켜보고 축하해주는" 감정적 순간으로 만드는 편이 동기부여에 더 유효하다고 판단. 흐름: 전투 승리로 레벨 5/10을 막 넘김(BattleScene) → 서버(`/api/battle/result`)가 감지해 `users/{uid}/characters/{activeCharacterId}.pendingOutfitTier`에 기록 → 다음 마을(TownScene) 진입 시 자모비 등장 애니메이션(`jamobi_intro_spritesheet` 재사용) → idle 전환 → 한지 DialoguePanel에 "[닉네임]! 몰라보게 늠름해졌구나. 그동안 애쓴 걸 다 지켜봤어 — 이 옷을 선물로 줄게!" → 대사 종료 시 `/api/character/claim-outfit-gift` 호출 → `outfitTier` 확정 반영 + Player 텍스처 즉시 교체 + 반짝임 파티클
- **스키마**: `CharacterDoc`에 `outfitTier: number`(1 기본/2 레벨5/3 레벨10, 실제 렌더링에 쓰이는 값)와 `pendingOutfitTier: number | null`(대기 중, null이면 없음) 신규 — 대사를 보기 전까지는 `outfitTier`가 바뀌면 안 된다는 요구사항 때문에 "확정값"과 "대기값"을 분리했다. 서버는 `newOutfitTier > currentOutfitTier && (currentPending===null || newOutfitTier > currentPending)`일 때만 새로 기록해 중복 지급을 막는다. 신규 `POST /api/character/claim-outfit-gift { characterId }`가 pendingOutfitTier를 outfitTier로 확정하고 null로 되돌린다.
- **복장은 레벨이 아니라 "활성 캐릭터"에 귀속**: 레벨/exp는 계정 단위(`users/{uid}`)지만 외형은 캐릭터 단위(`characters/{characterId}`)라, 선물은 그 레벨업 배틀 시점에 활성 캐릭터였던 슬롯에만 적용된다. 같은 계정의 다른 캐릭터로 전환해서 플레이해도 그 캐릭터가 레벨업 순간에 활성이 아니었으면 선물을 못 받는다(계정 레벨이 이미 5를 넘겨놔서 이후 전환해도 새 크로싱이 없으면 트리거 안 됨) — 사양에 명시되진 않았지만 스키마 구조상 자연스러운 트레이드오프로 남겨둠.
- **같은 세션 내 즉시 반영**: `/api/battle/result` 응답에 `outfitGiftTier`를 함께 실어(`BattleScene`의 기존 `user-summary-updated` 이벤트에 필드만 추가) 새로고침 없이도 바로 다음 마을 진입 시 이벤트가 뜨도록 함 — 그렇지 않으면 `/play/page.tsx`가 캐릭터 문서를 마운트 시 1회만 읽어와서 세션 중 레벨업이 반영 안 되고 브라우저를 새로고침해야만 감지되는 문제가 있었음(구현 중 발견, 응답 필드 추가로 해결).
- **적용 범위는 TownScene만**: 요청 사양은 "다음 마을 진입 시(또는 필드에서 레벨업 직후)"로 둘 다 허용했지만, FieldScene에도 동일 연출을 넣으면 자모비 자산 프리로드/스폰 로직이 두 씬에 중복되고 필드에서 몬스터와 겹쳐 보일 위험이 있어 TownScene 하나로 좁혔다 — 필드에서 레벨업해도 결국 다음 마을 방문(왕복 포탈 또는 최초 복귀) 때 자동으로 뜨므로 기능 자체는 놓치지 않는다. BattleScene 아바타는 여전히 범위 밖(Player 클래스를 안 써서 계속 tier1 모습, 기존 헤어/눈 레이어링과 동일한 제약).
- **구현**: `src/lib/leveling.ts`의 `outfitTierForLevel(level)`이 레벨→티어 매핑을 계산, `/api/battle/result`가 이 배틀에서 새로 크로싱했는지 판단해 활성 캐릭터 문서에 기록. `Player.ts`의 `applyOutfitTier(tier)`가 바디 텍스처 교체 + 눈/헤어 레이어 재배치(티어별로 원본 폭이 서로 달라서 기존 레이어를 지우고 새 bodyDisplayWidth 기준으로 다시 그림) + 반짝임 파티클(BattleScene의 `spawnHitSparkle`과 동일한 패턴)을 전부 처리. `TownScene.ts`가 `characterPendingOutfitTier` registry 값을 진입 시 확인해 자모비 이벤트를 시작하고, `/play/page.tsx`가 `outfit-gift-claimed` 게임 이벤트로 완료를 씬에 알린다.
- 검증됨: 테스트 계정을 레벨 4/exp 390으로 직접 세팅 후 실제 `/api/battle/result` 승리 요청으로 레벨 5 크로싱을 재현 — 서버 응답의 `outfitGiftTier:2`, 캐릭터 문서의 `pendingOutfitTier:2` 기록, 클라이언트 registry 동기화, TownScene 진입 시 자모비 등장(스프라이트시트 애니메이션→idle), 한지 대화창에 실제 닉네임("테스트캐릭")이 치환된 "테스트캐릭! 몰라보게 늠름해졌구나." 대사, 대사 종료 시 `/api/character/claim-outfit-gift` 200 응답, `outfitTier:2`로 확정 반영, Player 스프라이트가 새 복장(`male_outfit_lv2`)으로 즉시 교체되며 반짝임 파티클이 터지는 것까지 Phaser 캔버스 캡처로 전부 확인. `npx tsc --noEmit`/`npm run build` 통과

**11.1단계 (완료, 별도 세션 — 헤어×눈 16종 전 조합 재검증, 4번째 오정렬 발견/수정)**: Browser pane이 프레임 컴포지팅을 지원하지 않아 실제 스크린샷 대신 `characterLayers.ts`와 동일한 정렬 수식을 오프라인 Node 스크립트(sharp)로 그대로 재현해 남성/여성 각각 헤어 4종×눈 4종 = 16개 전 조합을 그리드 이미지로 렌더링해 육안 검증. 남성 style4("승려풍")/여성 style4("쪽머리")에서 머리가 정수리 위로 붕 뜬 채 렌더링되는 오정렬을 새로 발견 — 10.5/10.6단계의 flood-fill 기반 보정(눈으로 둘러싸인 "얼굴 구멍" 검출)은 이 두 스타일처럼 구멍이 없는(알파가 이미지 대부분을 차지하는) 형태에는 애초에 적용되지 않아 "기본값으로 문제없음"이라고 잘못 결론 내렸던 것이 원인. 후보 오프셋(-0.275~0)을 오프라인 렌더링으로 비교해 `-0.05`가 두피에 자연스럽게 붙는 지점임을 확인, `HAIR_TOP_OFFSET_OVERRIDES`에 두 스타일 추가(`characterLayers.ts`). 나머지 6종은 재검증에서도 문제 없음 재확인.
- **추가 발견(사용자 재보고 1)**: 위 그리드 캡처를 사용자에게 전달한 후 "여성 긴머리가 몸을 가린다"는 지적을 받아 재조사 — 여성 style1("긴머리") 원화 자체가 세로로 긴 비율(h/w≈1.44, 다른 스타일은 1.0~1.3)이라 기존 폭 기준 스케일(HAIR_WIDTH_RATIO=0.95)로는 머리카락이 어깨를 지나 허리까지 내려와 저고리/치마 등 상체 의상을 통째로 가리고 있었음(이전 세션들에서 이 스타일에 적용했던 보정은 전부 "눈이 안 보임" 문제만 잡았을 뿐 "몸을 가림" 문제는 놓쳤던 것). `HAIR_WIDTH_RATIO_OVERRIDES`(신규, `characterLayers.ts`) 도입해 여성 style1만 폭 비율 0.95→0.80으로 축소(후보 0.5~0.95 오프라인 렌더링 비교 — 0.70 이하로 내려가면 "얼굴 구멍"이 눈 이미지보다 작아져 머리카락 가장자리가 눈에 걸치는 재오정렬 발생, 0.80이 상체가 드러나면서도 눈은 안전한 경계). 폭이 바뀌면 이미지 전체가 비례로 축소되어 "얼굴 구멍"의 절대 위치도 함께 바뀌므로, `HAIR_TOP_OFFSET_OVERRIDES`의 여성 style1 값도 같은 flood-fill 구멍 중심 역산 공식으로 0.80 폭 기준으로 다시 계산(-0.0731→-0.0236). `Player.ts`/`CharacterLayeredPreview.tsx` 둘 다 기존 평평한 `HAIR_WIDTH_RATIO` 상수 대신 신규 `getHairWidthRatio(gender, hairStyle)` 헬퍼를 거치도록 교체
- **추가 발견(사용자 재보고 2)**: 수정본을 다시 전달하니 "머리 뒷부분이 몸 앞부분을 가리는 머리들이 있다"는 지적 — 남성 style2("땋은머리")의 댕기, 여성 style4("쪽머리")의 포니테일처럼 원래 뒤로 넘어가야 할 "꼬리" 부분이, 헤어 레이어가 항상 몸보다 z-order 앞에 그려지는 구조 때문에 저고리 앞가슴 위로 그대로 겹쳐 보이고 있었음(꼬리를 뒤로 보내는 별도 레이어가 없어 z-order 자체는 고칠 수 없는 구조적 제약). 같은 폭 축소 방식을 적용해 두 스타일 모두 `HAIR_WIDTH_RATIO_OVERRIDES`에 0.65 추가 — 이미지 전체가 비례로 작아지면서 꼬리 길이도 함께 짧아져 목/귀 높이에서 끝나고 가슴에 닿지 않게 됨(0.55 이하는 두피를 덮는 "캡" 부분이 좁아져 옆머리가 비는 문제 확인, 0.65가 꼬리의 몸 침범과 캡의 두피 노출 둘 다 없는 지점). 오프셋도 폭 변경에 맞춰 재계산 — 남성 style2는 얼굴 구멍이 있어 flood-fill 공식으로(-0.1765→-0.0448), 여성 style4는 얼굴 구멍이 없어 후보 비교 방식으로(-0.05→-0.04). 남은 여성 style3("양갈래")는 땋은 머리가 얼굴 옆에서 위로 둥글게 말려 올라가는 형태라 애초에 몸에 닿지 않아 문제 없음을 재확인
- 참고: 이 오프라인 그리드 검증 스크립트는 세션 임시 스크래치패드에만 있고 레포에는 커밋되지 않음 — 다음에 헤어/눈 자산이 추가/변경될 때 동일한 방식(characterLayers.ts 상수를 그대로 옮겨 sharp로 합성)으로 재현 가능

**12단계 (완료, 별도 세션 — 캐릭터 삭제 기능)**:
- 신규 `POST /api/character/delete { characterId }` — 트랜잭션으로 캐릭터 문서를 삭제하고, 삭제 대상이 현재 `activeCharacterId`였다면 남은 캐릭터 중 하나로 자동 전환(없으면 `null`) — 기존 `/play` 페이지의 `activeCharacterId` 가드가 그 경우 자동으로 `/characters`로 돌려보내므로 별도 처리 불필요. 응답에 확정된 `activeCharacterId`를 함께 반환.
- `/characters` 페이지: 각 슬롯 카드에 "삭제" 버튼 추가(기존 "선택" 버튼과 별도, 빨간 계열로 시각적 구분). 클릭 시 `window.confirm()`으로 1차 확인(닉네임 표시 + "되돌릴 수 없다" + "계정 진행도는 영향 없다" 안내) 후에만 API 호출, 성공 시 로컬 `characters` state에서 즉시 제거(재조회 없이 UI 반영). 카드 높이를 220→250px로 소폭 확장(버튼 하나가 늘어난 만큼 여유 확보).
- 레벨/골드/장비 등 진행도는 애초에 계정 단위(`users/{uid}` 루트)라 캐릭터 삭제와 무관 — 삭제되는 건 외형 문서(`characters/{characterId}`)뿐.
- 검증됨: (1) 비활성 캐릭터 삭제 시 다른 캐릭터/`activeCharacterId` 불변, (2) 활성 캐릭터를 삭제했는데 다른 캐릭터가 남아있는 경우 그쪽으로 자동 전환되어 `/play`가 리다이렉트 없이 정상 진입, (3) 마지막 캐릭터(활성) 삭제 시 `activeCharacterId`가 `null`이 되고 `/play`가 기존 가드로 `/characters`에 정상 리다이렉트, (4) 확인 다이얼로그 취소 시 API 자체가 호출되지 않음 — 총 4가지 시나리오 전부 브라우저에서 재현 확인. `npx tsc --noEmit` 통과

**12.1단계 (완료, 별도 세션 — 헤어 미리보기 검은 사각형 버그 수정 + 여성 단발 뜬 머리 재발견)**: 사용자가 `/characters` 화면에서 헤어가 투명 배경 없이 완전히 불투명한 검은 사각형으로 렌더링되는 스크린샷을 제보. 원인은 `CharacterLayeredPreview.tsx`의 `TintedImage`(곱연산 색상 오버레이) — 오버레이 `<div>`가 `mix-blend-mode: multiply`로 아래 이미지와 색만 섞을 뿐, 오버레이 자신의 알파는 항상 1(불투명 사각형 전체)이라 원본 이미지의 투명 영역까지 그대로 덮어버리고 있었음. 투명 PNG 픽셀의 저장된 RGB가 보통 (0,0,0)이라 그 위에 아무 색이나 곱연산해도 결과가 거의 검정이 되고, 그 검정이 불투명하게 그려지는 것 — 기본 머리색(`#2b2b2b`, 거의 검정)에서 가장 눈에 띄게 나타났다(다른 색은 검은 사각형이 덜 도드라져 보였을 뿐 같은 버그였음). Phaser의 `setTint()`는 픽셀별 알파를 자동으로 보존해서 이 문제가 애초에 없음 — 인게임(Player.ts) 렌더링과 NPC 대화창은 영향 없고, DOM 미리보기(`/characters` 슬롯 카드+생성 폼, `DialoguePanel.tsx`의 플레이어 초상)만 해당. 수정: 오버레이에 `mask-image`/`-webkit-mask-image`를 원본과 같은 PNG URL로 지정(`maskSize: 100% 100%`, `maskRepeat: no-repeat`)해서 오버레이 자신의 알파가 원본 이미지의 알파를 그대로 따라가도록 강제. 검증: 브라우저 스크린샷이 막힌 환경이라 실제 마스킹 연산(Canvas 2D `multiply` + `destination-in`)을 원본 자산에 재현해 픽셀 단위로 대조 — 버그 버전은 투명 픽셀에서도 항상 `alpha=255`, 수정 버전은 원본 알파값과 정확히 일치(`alpha=0`/`alpha=1`/`alpha=255` 각각 재현 확인) + 실제 DOM에서 `getComputedStyle`로 `mask-image`가 실제 적용된 것도 함께 확인.
- **추가 발견(사용자 재보고 3, 검은 사각형이 풀리고 나서야 드러남)**: "머리카락이 머리 위에 떠있고 눈도 여러 개 겹쳐 보인다"는 지적으로 재조사 — 여성 style2("단발")에서 정수리~앞머리 사이에 배경이 비치는 뜬 틈을 발견. 이전 세션들의 "8종 전부 검증 완료"가 또 틀렸던 원인은 매번 육안 판단에 의존했기 때문 — 이번엔 캔버스 중심 x축 기준으로 "바디 정수리 y좌표" vs "헤어 중심열 최하단 불투명 y좌표"를 픽셀 단위로 실측하는 방식으로 8종 전부를 재검증해서 처음으로 정량적으로 잡아냄. "눈이 여러 개 겹쳐 보인다"는 착시는 별도 버그가 아니라 이 갭이 원인이었던 것으로 추정 — 갭 바로 아래가 눈썹 위치라 갭 가장자리의 어두운 헤어 실루엣이 실제 눈썹과 겹쳐 보였고, 갭을 없애자 두 증상이 함께 해소됨(body+eye 레이어만 따로 합성해서 확인한 결과 원래도 눈은 깨끗하게 겹쳐 있었음 — 즉 "눈 자체"가 두 벌 그려지는 버그는 아니었음). 같은 픽셀 실측으로 여성 style3("양갈래")도 재확인했는데, 이쪽은 진짜 뜬 게 아니라 중앙 가르마로 두피가 살짝 비치는 자연스러운 형태(눈으로 재확인해 문제없음 확정) — 그대로 둠. 여성 style2 오프셋을 후보 비교로 -0.275→-0.19로 수정. 나머지 7종은 이번 정량 재검증에서도 문제 없음 재확인.
- `npx tsc --noEmit` 통과

**12.2단계 (완료, 별도 세션 — 바디 텍스처에 이미 그려진 눈 제거)**: 사용자가 "복장용 얼굴에 눈을 지워야 될 거 같아"라고 근본 원인을 직접 지적 — 실제로 `{gender}_clothes_front.png`(tier1 바디) 자체에 눈썹+눈이 완성형으로 그려져 있었고(대머리 캐릭터 원화가 원래 "완전한 얼굴+대머리"였음, 10.5단계 이전부터 그랬던 상태), 그 위에 커스터마이징용 눈 레이어를 얹는 구조라 둘이 함께 보이고 있었음. 특히 바디의 기본 눈은 크고 둥근 형태(눈동자 위아래로 흰자가 넓게 보임)인데 "졸린눈"(style4)처럼 가늘고 처진 눈 레이어를 고르면 레이어가 바디의 원래 눈을 다 못 가려서 흰자 자락이 옆으로 삐져나와 "눈이 여러 개"로 보였던 것 — 이게 바로 앞서 12.1단계에서 "헤어가 몸을 가린다"로 오인했던 착시와는 별개의, 진짜 원인이었음(12.1단계의 단발 갭 수정과는 다른 문제, 우연히 비슷한 시기에 발견됨). "헤어스타일이 머리 크기와 안 맞아 보인다"는 두 번째 지적도 같은 원인으로 재확인 — 이중 눈이 얼굴 전체 비례를 어색하게 보이게 만든 것이었고, 눈을 지우고 나니 헤어 크기 자체는 별도 문제 없음을 확인.
- **수정**: 연결 요소(connected-component) 분석으로 눈썹+눈 영역만 정확히 픽셀 단위로 찾아냄(귀/입은 색상이 피부와 다르지만 눈 영역과 공간적으로 분리돼 있어 별도 컴포넌트로 잡힘 — 단순 bounding box로는 귀·입까지 같이 잡혀서 이 방식이 필요했음) → 해당 영역을 이마에서 샘플링한 피부색으로 평평하게 채워 지움(이 pixel-art 스타일은 피부 음영이 거의 평면적이라 단순 flat fill로도 이음새 없이 자연스럽게 섞임, clone-stamp 등 복잡한 방식 불필요했음). `public/assets/characters/male_clothes_front.png`/`female_clothes_front.png` 두 파일을 직접 덮어씀(스크립트는 세션 스크래치패드에만 존재, 레포에 커밋 안 됨 — 다음에 이 원화가 다시 인제스트될 일이 있으면 같은 방식으로 재현 가능).
- **범위 밖 발견(별도 보고, 이번엔 손대지 않음)**: `male_outfit_lv2/lv3.png`, `female_outfit_lv2/lv3.png`(레벨업 복장, 11단계)를 열어보니 애초에 머리/얼굴 자체가 없는 목 아래 의상 전용 원화였음 — "눈 지우기" 대상이 아니라 아예 다른 문제(레벨 5/10 복장 선물을 받은 캐릭터가 필드/마을에서 머리가 없이 보일 가능성). 이번 요청 범위(기본 tier1 얼굴의 눈 중복) 밖이라 수정하지 않고 보고만 함 — 8단계 이후 미착수 목록의 "레벨 10~14 구간 이후 복장 확장"과 함께 다음에 복장 원화를 다시 손볼 때 같이 확인 필요.
- 검증됨: 남/녀 각각 8종 헤어×4종 눈 = 전 조합을 눈 제거된 바디로 재합성해 재확인, 전부 눈이 한 벌만 깔끔하게 보임(이전엔 특히 졸린눈/날카로운 등 바디 기본 눈과 크게 다른 스타일에서 두드러졌음). `npx tsc --noEmit` 통과(코드 변경 없음, 자산 파일만 수정).

**12.3단계 (완료, 별도 세션 — 대규모 확장 1단계: 캐릭터 프리셋 고정 + 트랙 시스템 + 관리자 학번 배정)**: 어학원 실사용을 위한 기반 구조 작업(자세한 설계는 위 "캐릭터 커스터마이징" 섹션 12.3단계 갱신 문단, "학습 트랙 & 관리자 학번 배정" 섹션 참고). 요약:
- 자유 조합 캐릭터 외형을 프리셋 6종(성별당 3개)으로 고정, `CharacterDoc`을 `presetId` 단일 필드로 재정의. `getPresetAppearance()`가 기존 `CharacterAppearance` 형태로 복원해줘서 Player.ts/CharacterLayeredPreview.tsx는 코드 변경 없이 그대로 재사용(Explore 서브에이전트로 전체 코드베이스 재확인 — registry/props로 이미 해석된 값만 소비하는 구조였음).
- `UserDoc.track`("absoluteBeginner"/"standard"/"writing", 기본값 standard) 신규 — 스키마만, 트랙별 콘텐츠 분기는 다음 세션.
- `classRoster/{studentId}` 신규 컬렉션 + `/admin/roster`(Google Sign-In 게이트) + `/api/admin/roster/{register,list}` + `/api/user/claim-roster` — 관리자가 학번-트랙을 미리 등록해두면 학생이 `/` 온보딩에서 학번을 입력해 배정받는 구조.
- `scripts/migrateToPresetsAndTracks.ts`(`npm run migrate:presets-tracks`)로 기존 데이터(유저 15명, 캐릭터 17개) 1회 마이그레이션 — 전부 프리셋과 정확히 일치하지 않아 `{gender}_1`로 폴백된 것을 로그로 확인.
- 검증됨: 실제 온보딩(닉네임+학번 입력 → `claim-roster` 200 → `users/{uid}.track`/`classRoster.claimedByUid` Admin SDK로 직접 대조 확인) → `/characters` 프리셋 6장 카드 정상 렌더링 → 프리셋 선택+캐릭터 생성 → `/play` Phaser 캔버스 정상 부팅(콘솔/서버 에러 없음)까지 전체 흐름 확인. 관리자 API 게이트는 (1) 토큰 없음 401, (2) 가짜 토큰 401, (3) 유효하지만 admin 아닌 실제 익명 토큰 403 — 세 케이스 모두 브라우저에서 직접 fetch로 확인(실제 Google 로그인 라이브 검증은 샌드박스 한계로 사용자 몫). `npx tsc --noEmit` 통과.
- **미착수(다음 세션)**: Firebase 콘솔 Google 제공업체 활성화(사용자가 직접 해야 함, 안 하면 관리자 로그인 버튼에서 Firebase 에러), 실제 관리자 이메일로 로그인해 `/admin/roster` 화면 최종 확인. (트랙별 콘텐츠 분기는 12.4단계에서 처리)

**12.4단계 (완료, 별도 세션 — 대규모 확장 2단계: 왕초보(absoluteBeginner) 트랙 콘텐츠)**: 12.3단계에서 스키마만 마련해둔 `users/{uid}.track`을 실제로 분기해 absoluteBeginner 트랙 유저에게 다른 콘텐츠를 보여주는 첫 구현. 콘텐츠(실제 단어/문장 목록)는 이번에 만들지 않고 스키마·판정 로직·라우팅만 준비 — 다음에 Gemini Gem에서 생성한 실제 데이터를 바로 시딩할 수 있는 상태가 목표.
- **신규 문제 유형**: `VocabItem.contentType?: "vocab" | "particleFill" | "greetingChoice"`(`src/types/vocab.ts`, optional + `getContentType(item)`가 `?? "vocab"`으로 기본값 처리 — 기존 문서는 필드 자체가 없어서 전부 자동으로 "vocab"). `combat.ts`/`BattleScene.ts`/`QuickBattlePanel.tsx`가 이미 "prompt 문자열(`exampleSentence`) + 선택지(`choices`) + 정답 문자열(`answer`)" 구조로 문제 유형 불특정적이었어서 판정 로직 변경이 전혀 필요 없었다 — `BattleScene.ts`의 턴 라벨 하나만 `CONTENT_TYPE_PROMPT_LABELS`(vocab/particleFill/greetingChoice별 "빈칸에 알맞은 단어는?"/"조사는?"/"알맞은 인사말은?")로 분기. 조사 넣기/인사말 고르기 둘 다 새 데이터 구조가 필요 없이 기존 필드(`exampleSentence`=빈칸 문장 또는 상황 설명, `choices`/`answer`=후보/정답)를 그대로 쓴다.
- **`grayscale`(왕초보) 자모 티어 신규**: `TIER_ORDER`에 최하위로 추가(`src/types/jamo.ts`) — beginner(자음9+모음6)보다 축소된 자음 8종(ㄱㄴㄷㄹㅁㅂㅅㅇ)+모음 2종(ㅏㅣ), 색상 회색(`#9ca3af`/`0x9ca3af`), 라벨 "왕초보". `TIER_ORDER`를 순회하는 기존 코드(`JamoPanel.tsx` 먹물방울 목록, `refineDroplet` 승급 로직, `seedWordChallenges.ts` 티어 자동 계산 등)가 전부 제네릭 구조였어서 `JAMO_TIER_TABLE.grayscale`(`src/lib/jamo.ts`, beginner와 동일한 상대 가중치 구조를 축소 적용) 하나만 채우면 나머지는 자동 전파됨(하드코딩된 4단계 티어 목록이 코드베이스 전체에 없었음을 Explore 서브에이전트로 확인 후 설계).
- **`grayscale-field` 신규 맵**: `scripts/seedMap.ts`에 문서 추가("왕초보 들판", `bgmKey: "field_beginner"` 재사용 — 신규 오디오 자산 없음, `requiredLevel: 1`, named 1+common 1+mini 1로 beginner-field보다 가볍게 구성). `FieldScene`이 registry로 받은 `mapSpawnPoints`를 그대로 그리는 맵-불특정 구조라 씬 코드 변경이 필요 없었음. 몬스터는 신규 아트 없이 기존 beginner 텍스처(`monster_tier1_ttejaengi_daltokki`/`monster_common_ttejaengi_daltokki`)를 재사용하되, `Monster.ts` 생성자가 `jamoDropTier === "grayscale"`이면 `Player.ts`의 `tintColor()`와 동일한 패턴으로 named/common 스프라이트에 회색(`TIER_COLORS_NUMERIC.grayscale`) 틴트를 적용해 시각적으로 구분. 미니몹은 이미 텍스처 없을 때 `TIER_COLORS_NUMERIC[jamoDropTier]` 색상 원으로 폴백하던 기존 로직이 그대로 회색 원을 그려줘서 코드 변경 없이 자동 반영됨.
- **초급 단어 설명/예문 — 쉬운 톤(스키마만)**: `WordChallengeDoc.definition`/`exampleSentence`가 이미 자유 문자열이라 스키마 변경 불필요. `computeWordTier()`(`seedWordChallenges.ts`)가 자모 기준으로 티어를 자동 계산해서 grayscale 자모만으로 이루어진 단어는 자동으로 `tier: "grayscale"`이 된다. 향후 실제 콘텐츠 시딩 시 톤 가이드: **극도로 짧고 단순한 문장, 가능하면 한자어를 배제한 순우리말 위주 설명** — beginner보다도 더 쉬운 수준으로.
- **absoluteBeginner 트랙 분기(신규 UI 코드 없이 fetch 시점 필터링)**: `src/app/play/page.tsx`가 `loadedUserDoc.track` 기준으로 데이터 fetch 시점에 필터 — 사냥터 맵은 `absoluteBeginner`→`grayscale-field`, 그 외(`standard`/`writing`)→기존 `beginner-field` 그대로(리그레션 없음). 문제 큐(`vocabulary_items`)는 `getContentType()` 기준 필터(absoluteBeginner→`particleFill`/`greetingChoice`만, 그 외→`vocab`만 — 기존 시딩 데이터가 전부 `vocab` 기본값이라 standard 유저는 오늘과 100% 동일한 문제 집합). 단어 도전 목록(`wordChallenges`)도 `tier === "grayscale"` 기준 동일 필터. `JamoPanel.tsx`는 먹물방울 목록(`TIER_ORDER` 직접 순회하던 유일한 지점)만 `userDoc.track` 기준 `visibleTiers`로 교체(absoluteBeginner→grayscale만, 그 외→grayscale 제외 4단계 그대로) — 자모 인벤토리/단어 도전 UI 자체는 부모가 이미 필터링해서 넘긴 데이터만 그리는 구조라 별도 분기 코드가 필요 없었음(자연스럽게 격리됨).
- 검증됨: 기존 학번 배정 테스트 계정(`track: "absoluteBeginner"`)으로 브라우저에서 확인 — `/play` 데이터 로드 시 `resolvedMapId`가 실제로 `grayscale-field`로 계산됨을 콘솔 로그로 확인 후 제거, 임시 `particleFill` 검증용 문항 1개를 시딩해 큐가 채워지는 것과 BattleScene 턴 라벨이 실제로 "빈칸에 알맞은 조사는?"으로(item.contentType="particleFill") 렌더링되는 것을 Phaser 씬 상태(`currentItem`/`modeText.text`) 직접 조회로 확인, FieldScene 몬스터 3종(named/common/mini) 전부 `jamoDropTier: "grayscale"`이고 named/common 스프라이트의 `tintTopLeft`가 `0x9ca3af`(회색)로 실제 적용된 것을 확인 — 이 환경은 Browser pane 프레임 컴포지팅이 비활성이라 일반 스크린샷 대신 씬 객체를 직접 조회하는 방식(8단계 폰트 검증과 동일 계열)으로 확인했다. 검증용 임시 문항과 디버그 훅(`window.__debugGame`, 콘솔 로그)은 확인 후 전부 제거. 회귀 확인은 Admin SDK로 실측 — `vocabulary_items` 51개 중 50개가 `getContentType()==="vocab"`(신규 문항 1개 제외 시 기존 전체와 정확히 일치), `wordChallenges` 54개 전부 `tier !== "grayscale"`(전부 standard 트랙에 그대로 노출), `beginner-field` 스폰 6개 그대로 — standard 트랙은 오늘과 100% 동일한 사냥터/문제 집합/자모 패널임을 확인. `npx tsc --noEmit` 통과, `npm run seed:map` 재시딩 완료.
- **미착수(다음 세션)**: ~~실제 grayscale 콘텐츠 시딩~~ → 12.5단계에서 완료.

**12.5단계 (완료, 별도 세션 — 왕초보 실제 콘텐츠 시딩 + 시딩 과정에서 발견한 버그 3건 수정)**: Gemini Gem으로 생성된 실제 콘텐츠(`data/seeds/particle-fill/`, `data/seeds/grayscale-vocab/`, `data/seeds/word-challanges/`)를 12.4단계가 마련해둔 스키마에 시딩. 시딩 과정에서 12.4단계 설계의 실제 결함 3건이 드러나 함께 수정.
- **조사 넣기(particleFill) 20개**: `scripts/seedParticleFill.ts` 신규(`npm run seed:particleFill`) — 원본 포맷(`sentence`/`correctAnswer`/`choices`/`explanation`)이 `VocabItem`과 달라 전용 변환 스크립트로 분리. `word`는 `particleFill_{seedId}_{순번}` 형태로 합성(원본에 단어 개념이 없음), `meaning`은 `explanation`을 그대로 사용, `difficulty: "grayscale"`, `contentType: "particleFill"`.
- **왕초보 뜻 맞추기 어휘 20개**: 처음엔 기존 `seedQuestions.ts`(문서 ID = `word` 그대로)를 그대로 재사용했다가 **실사고 발생** — `data/seeds/grayscale-vocab/기초단어1.json`의 단어 20개 중 14개(사과/우유/물/밥/빵/옷/신발/가방/모자/책/눈/친구/집/바지)가 기존 `초급001.json`이 이미 같은 `word`로 시딩해둔 표준(초급) 문서와 겹쳐서, 그대로 실행하니 기존 표준 문서 14개가 grayscale 버전으로 덮어써짐("기존 데이터는 건드리지 말고 추가만" 원칙 위반). **복구**: `초급001.json`(원본 그대로 로컬에 남아있음)을 재시딩해서 14개 문서를 원래 내용으로 되돌림 — Firestore 문서 자체를 직접 복구한 게 아니라 진본 소스 파일을 다시 흘려보내는 방식이라 안전하게 복구 가능했음. **재발 방지**: `scripts/seedGrayscaleVocab.ts` 신규(`npm run seed:grayscaleVocab`) — 문서 ID를 `grayscale_{word}` 접두어로 네임스페이스 분리(`word` 필드 자체는 원래 단어 그대로 유지, 화면 표시/정답 판정에 영향 없음). `vocabulary_items` 문서 ID는 클라이언트가 컬렉션 전체 스캔 후 `.data()`만 쓰고 전혀 참조하지 않는다는 걸 코드로 재확인한 뒤 안전하다고 판단(`play/page.tsx`). **교훈**: `vocabulary_items` 문서 ID가 `word` 하나뿐인 평평한 네임스페이스라, 새 배치를 추가할 때마다 기존 단어와 안 겹치는지 반드시 사전에 교차 확인하거나 애초에 접두어로 분리해야 한다 — 이후 신규 배치 스크립트는 전부 이 패턴(namespaced doc ID)을 기본으로 쓸 것.
- **왕초보 자모 조합 챌린지 9개(요청은 10개, 1개는 기존 `나무`와 targetWord 충돌로 스킵)**: `scripts/seedWordChallenges.ts`에 `GRAYSCALE_BATCH_FILES`(`data/seeds/word-challanges/기초 단어.json`) 신규 — 기존 `ADDITIONAL_BATCH_FILES`(`1차추가.json`, 이전 세션에 이미 연결돼 있었으나 미실행 상태였던 걸 이번에 처음 실행, tier는 `computeWordTier()` 자동 계산)와 달리, 이 배치는 파일에 `tier: "grayscale"`이 명시돼 있고 사용자가 "tier: grayscale로 시딩"을 명시적으로 요청했으므로 자동 계산을 건너뛰고 강제 적용(`forcedTier` 맵). 두 배치가 targetWord 다수(바지/치마/구두/모자/사자/포도/오리 등)를 공유해서, grayscale 배치를 먼저 처리해 우선권을 주고 이미 처리된 단어는 나머지 배치에서 건너뛰도록 순서를 조정. **알려진 한계(다음에 검토 필요)**: 강제 지정한 9개 중 "아이"를 제외한 나머지는 `JAMO_TIER_TABLE.grayscale`(자음 8종+모음 2종)보다 넓은 자모(ㅗㅜㅓㅡ, ㅈㅊㅍ 등)를 targetWord에 쓴다 — 즉 grayscale-field 파밍만으로는 이 자모들을 얻을 수 없어서 해당 챌린지들이 지금은 사실상 완성 불가능하다. 데이터 자체는 깨지지 않았고(정상 렌더링·정상 판정) 콘텐츠 밸런스 문제라 보고만 하고 그대로 둠 — 자모 드랍 테이블 확장 여부는 다음 세션에서 별도 결정 필요.
- **트랙 라우팅 버그 발견 및 수정**: 12.4단계의 `play/page.tsx` 필터링이 `contentType`만 보고 있어서(`difficulty` 미고려), `contentType: "vocab"`인 grayscale 어휘가 absoluteBeginner가 아니라 **standard 트랙 큐로 잘못 흘러들어가는** 버그가 실제 시딩 후 브라우저 검증에서 드러남(12.4단계 설계 당시엔 grayscale-vocab 콘텐츠가 없어서 발견되지 않았던 사각지대). `filteredItems` 조건을 `contentType === "vocab" && item.difficulty === "grayscale"`도 absoluteBeginner에 포함, standard는 `difficulty !== "grayscale"`로 명시 제외하도록 수정.
- **문제 큐 미조합(mixing) 버그 발견 및 수정**: Firestore `getDocs(collection(...))`는 기본적으로 문서 ID 오름차순이라, `grayscale_*`(20개)가 `particleFill_*`(20개)보다 항상 먼저 온다. `selectDueItems`는 진행도 없는(fresh) 항목을 입력 순서 그대로 유지하므로, `QUEUE_SIZE=20`이 정확히 grayscale-vocab 20개와 일치해 신규 유저 큐가 100% 어휘 문제로만 채워지고 조사 문제가 하나도 안 섞이는 문제를 브라우저 검증 중 발견. `play/page.tsx`에 `shuffleArray()`(Fisher-Yates) 신규 — `selectDueItems` 호출 직전에 필터링된 배열을 섞어서 해결(모든 트랙에 적용되는 일반적 수정, standard 트랙에도 안전 — 진행도 없는 신규 유저 한정으로만 순서에 영향).
- 검증됨: 새 테스트 계정(`track: "absoluteBeginner"`)으로 전체 온보딩→캐릭터 생성→`/play` 진입까지 실제로 거쳐서 확인 — 문제 큐 20개가 `vocab`/`particleFill` 섞여서(예: 12/8 비율) 나오는 것, `J` 패널 "단어 도전" 탭에 grayscale 챌린지 9개(구두/모자/바지/사자/아이/오리/우유/치마/포도) 전부 표시되는 것, "먹물방울" 목록이 "왕초보" 티어 하나만 보이는 것을 Phaser registry 직접 조회 + DOM 텍스트로 확인. Admin SDK로 최종 회귀 확인 — `vocabulary_items` 90개(그대로 유지되는 standard 50 + 신규 particleFill 20 + 신규 grayscale-vocab 20), standard 트랙 필터 결과 정확히 50개(원본과 일치), `wordChallenges` 56개 중 standard 필터 결과 47개(grayscale 9개 제외 전부). `npx tsc --noEmit` 통과. 이번 세션에서 만든 검증용 임시 스크립트(`scripts/_tmp_*.ts`)와 디버그 훅(`window.__debugGame`)은 전부 확인 후 삭제/원복.
- **미착수(다음 세션)**: `greetingChoice`(인사말 고르기)는 이번 배치에서 제외됨(사용자 확정) — `ContentType`/`CONTENT_TYPE_PROMPT_LABELS`에 남겨둔 미사용 케이스는 실제 콘텐츠가 생기기 전까지 그대로 둠(다른 플레이스홀더 패턴과 동일선상, 예: `track: "writing"`). ~~grayscale 자모 챌린지 8개의 완성 가능성 문제~~ → 12.6단계에서 해결.

**12.6단계 (완료, 별도 세션 — grayscale 자모 드랍 테이블 targeted 확장 + 다중 티어 소모 로직 수정)**: 12.5단계에서 발견된 "grayscale 자모 챌린지 9개 중 8개가 드랍 테이블 밖 자모를 요구해 완주 불가능" 문제 해결. 단순히 자모 테이블에 항목을 추가하는 것만으로는 안 됐다 — `JAMO_TIER_LOOKUP`(자모 문자 → 티어)이 자모 하나당 티어 하나만 저장하는 평평한 맵이라, grayscale과 beginner가 같은 자모를 공유하게 되면 `complete-challenge` API가 엉뚱한 티어의 인벤토리 문서를 조회해서 오히려 기존 표준 트랙 콘텐츠가 깨질 뻔했음(아래 참고). 실제 구조 변경까지 필요했던 케이스.
- **드랍 테이블 확장**: `src/lib/jamo.ts`의 `JAMO_TIER_TABLE.grayscale`에 자음 3종(ㅈㅊㅍ)+모음 5종(ㅗㅓㅜㅡ**+ㅠ**) 추가(총 17개 자모) — 요청받은 7종(ㅗㅜㅓㅡㅈㅊㅍ)으로 9개 챌린지 중 8개는 해결됐지만 "우유"(ㅇㅜㅇㅠ)가 ㅠ(ㅜ와 다른 별도 모음)를 추가로 요구해서 함께 넣음. 가중치는 기존 grayscale 10개와 비슷한 스케일(자음 3~4, 모음 7~11, ㅠ만 희귀도 고려해 3)로 부여, beginner/intermediate 테이블은 전혀 건드리지 않음(요청대로 targeted).
- **구조적 버그 발견 및 수정 — `JAMO_TIER_LOOKUP` 단일값→배열**: 자모가 두 티어(예: ㅗ는 이제 grayscale이면서 원래도 beginner)에 동시에 속하게 되면서, `TIER_ORDER`를 순회하며 마지막에 처리된 티어가 덮어쓰는 기존 구조(`Record<string, JamoTier>`)로는 "ㅗ의 티어는 beginner"로 고정돼버려 grayscale로 파밍한 `grayscale_ㅗ` 재고를 grayscale 챌린지 완료에 쓸 수 없는 상태가 됨 — 반대로 덮어쓰기 순서를 바꾸면 이번엔 standard 트랙의 기존 beginner 챌린지들이 깨지는 식으로, 이 자료구조로는 어느 쪽으로 두어도 한쪽이 반드시 깨지는 구조적 문제였음. `JAMO_TIER_LOOKUP`을 `Record<string, JamoTier[]>`(그 자모가 속한 모든 티어 목록)로 변경해서 해결.
  - `scripts/seedWordChallenges.ts`의 `computeWordTier()`: 자모별로 "가장 높은 티어"를 취하는 배열 버전으로 수정하되, 이 선택이 예전 단일값 룩업(덮어쓰기 방식)과 **정확히 같은 결과**를 내도록 일부러 유지 — grayscale 확장 여파로 1차추가.json 등 무관한 기존 챌린지들의 난이도가 재시딩 시 의도치 않게 재분류되는 걸 막기 위함(요청이 "targeted 자모 추가"였지 "기존 챌린지 재분류"가 아니었음). 재실행해서 출력이 확장 전과 완전히 동일함을 확인.
  - `src/app/api/jamo/complete-challenge/route.ts`: 필요 자모마다 그 자모가 속한 모든 티어의 인벤토리 문서를 후보로 모아 트랜잭션 내에서 전부 조회 → 합산해서 충분한지 검증 → 챌린지 자신의 티어(`challenge.tier`) 재고를 우선 소모하고 모자라면 다른 티어 보유분으로 채우는 방식으로 재작성. 자모가 티어 하나에만 속하는 기존 콘텐츠(전체 사용량의 대다수)는 후보가 1개뿐이라 예전과 완전히 동일하게 동작 — 회귀 없음.
- 검증됨: (1) 정적 계산 — `decomposeWord()`로 9개 챌린지의 필요 자모를 전부 구해 `JAMO_TIER_LOOKUP`에 `"grayscale"`이 포함되는지 스크립트로 대조, 9개 전부 통과 확인. (2) 실제 API 종단 검증 — 브라우저에서 absoluteBeginner 테스트 계정에 Admin SDK로 "모자" 완성에 필요한 grayscale 자모(ㅁㅗㅈㅏ) 각 1개씩만 지급(다른 티어는 0개) → 실제 UI로 J 패널 열어 "모자" 선택 → 자모 순서대로 클릭 → "완성" 버튼 클릭 → `/api/jamo/complete-challenge` 실제 호출이 200으로 성공하며 골드/경험치/설명 반환 확인 → Firestore에서 `completedWordChallengeIds`에 "모자" 기록됨과 `jamoInventory/grayscale_{ㅁ,ㅗ,ㅈ,ㅏ}` 전부 0으로 정확히 차감됨을 직접 대조 확인. `npx tsc --noEmit` 통과, `npm run seed:wordChallenges` 재실행 결과 기존 콘텐츠 분류 불변 확인.

**12.7단계 (완료, 별도 세션 — 대규모 확장 3단계: 발음 듣기 기능, 관리자 업로드)**: 단어 조합 챌린지에 관리자가 수동 업로드한 mp3 발음을 붙이는 기능. ElevenLabs 등 TTS 자동 생성 파이프라인은 의도적으로 범위 밖 — 관리자가 외부에서 만든 mp3를 업로드하면 학생이 챌린지 완료 카드에서 재생하는 구조까지만.
- **Firebase Storage 신규 연결**: 이 프로젝트에 Storage가 아예 프로비저닝돼 있지 않아서 Firebase 콘솔에서 수동으로 "시작하기"(리전 `asia-east1`)를 먼저 거쳐야 했음 — CLI/Admin SDK로 우회 불가능한 사전 조건이라는 점에서 12.3단계의 "Google 제공업체 활성화"와 같은 패턴. `storage.rules`(신규) — `pronunciation-audio/{fileName}` 경로만 `allow read: if true; allow write: if false;`(Firestore의 "공개 읽기, 쓰기는 Admin SDK만" 원칙과 동일 철학), `firebase.json`에 `storage` 블록 추가 후 `firebase deploy --only storage`로 배포. `src/lib/firebaseAdmin.ts`에 `getAdminStorageBucket()` 신규(`getAdminDb()`/`getAdminAuth()`와 동일한 지연 초기화 패턴) — `initializeApp()`에 `storageBucket`을 안 넘겨서 버킷명을 `.bucket()`에 명시적으로 지정해야 함(안 그러면 레거시 `{projectId}.appspot.com`으로 잘못 해석될 위험), 기존 `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` env var를 서버에서 재사용(신규 env var 불필요).
- **재생 URL 방식**: 서명 URL이나 다운로드 토큰(`firebase-admin/storage`의 `getDownloadURL()`은 사전에 토큰이 있어야 해서 이번 흐름엔 안 맞음) 대신, Storage Rules로 인가되는 REST 공개 다운로드 URL(`https://firebasestorage.googleapis.com/v0/b/{bucket}/o/{encodeURIComponent(path)}?alt=media`)을 서버가 직접 구성 — `allow read: if true`이므로 토큰 없이도 누구나 재생 가능.
- **스키마**: `WordChallengeDoc.pronunciationAudioUrl: string | null`(`src/types/jamo.ts`) 신규. **`scripts/seedWordChallenges.ts`가 이 필드를 절대 쓰지 않도록 타입에서 제외**(`ChallengeInput = Omit<WordChallengeDoc, "tier" | "pronunciationAudioUrl">`)해야 했음 — 그 스크립트는 `merge:true`로 쓰는데, 필드를 포함시키면 재시딩할 때마다 관리자가 업로드해둔 URL이 `null`로 도로 지워지는 실사고가 날 뻔했음(구현 중 발견, 실제 데이터 사고는 아님).
- **관리자 API**(`/api/admin/audio/{list,upload}`, 신규): `/api/admin/roster/*`와 동일 골격(`requireAdmin()` 통과 후 처리, `AdminAuthError`는 그 `status`로 응답). `upload`는 `req.formData()`로 `challengeId`+`file` 파싱 → 챌린지 존재 확인 → MIME(`audio/mpeg`/`.mp3`) 검증 → **용량 1,048,576바이트(1MiB) 초과 시 400 거부**(이전 세션에 배포 소스 용량 문제를 여러 번 겪었던 경험 때문에 특히 신경써서 방어, 클라이언트에서도 동일 값으로 먼저 걸러 즉각 피드백) → `pronunciation-audio/{challengeId}.mp3`에 저장(재업로드 시 덮어씀) → 위 URL 형식으로 `wordChallenges/{challengeId}.pronunciationAudioUrl` 갱신.
- **관리자 화면**(`/admin/audio`, 신규): `/admin/roster/page.tsx`를 뼈대로 재사용(Google Sign-In 게이트, 동일 스타일). 챌린지 테이블에 행마다 파일 입력+업로드 버튼, 이미 업로드된 항목은 "▶ 미리듣기"(`new Audio(url).play()`, 관리자 확인용이라 sfx 설정과 무관하게 독립 재생).
- **학생 화면**: `src/lib/sfx.ts`에 `playAudioUrl(url)` 신규 — `playSfx()`와 볼륨/음소거 설정은 공유하되 캐시 없이 매번 새 `Audio` 인스턴스(챌린지마다 다른 동적 URL이라 고정 `SfxKey` 캐시 구조와 안 맞음). `/api/jamo/complete-challenge`가 이미 트랜잭션 안에서 읽던 `challenge` 객체에서 `pronunciationAudioUrl`을 그대로 응답에 얹음(추가 조회 없음). `JamoPanel.tsx`의 완료 카드(definition/exampleSentence 표시 위치)에 🔊 버튼 추가 — `pronunciationAudioUrl`이 truthy일 때만 렌더링.
- **검증**: (1) 관리자 API 게이트 — 토큰 없음/가짜 토큰 401, 유효하지만 비관리자인 실제 익명 토큰(브라우저에서 실제 로그인 세션의 idToken을 얻어 호출) 403, roster API와 동일 패턴 확인. (2) ffmpeg가 환경에 없어서 `lamejs`(순수 JS mp3 인코더)를 `npm install --no-save`로 임시 설치해 1.5초 무음 테스트 mp3(12KB) 생성 후 검증 완료 즉시 제거(8단계 `ffmpeg-static` 임시 설치와 동일 원칙 — package.json/lock에 흔적 없음 확인). (3) 실제 Google OAuth 팝업 로그인은 샌드박스 브라우저에서 수행 불가(12.3단계와 동일 한계)라 `/admin/audio` 업로드 라우트의 핵심 로직(Storage 저장+URL 구성+Firestore 기록)은 Admin SDK로 직접 재현해서 검증 — 실제 "구두" 챌린지에 테스트 mp3 업로드 성공, 생성된 URL을 별도 탭에서 직접 열어 `document.contentType === "audio/mpeg"`로 공개 재생 가능함을 확인. (4) 학생 화면 종단 검증 — absoluteBeginner 테스트 계정으로 "구두"(음성 있음) 완성 → 완료 카드에 🔊 버튼 렌더링 확인 → `Audio.play()`를 monkey-patch해서 실제 Promise가 `resolved`됨을 확인(재생 성공). "모자"(음성 없음)는 완료해도 🔊 버튼 자체가 렌더링되지 않음을 확인. (5) 검증에 쓴 테스트 업로드(Storage 파일 + `wordChallenges/구두.pronunciationAudioUrl`)는 확인 후 삭제/`null` 원복 — 실제 콘텐츠처럼 남기지 않음. `npx tsc --noEmit` 통과.
- **미착수(다음 세션)**: 실제 발음 mp3 콘텐츠(ElevenLabs 등으로 관리자가 직접 생성) 업로드 자체는 사용자 몫 — 이번 세션은 업로드/재생 파이프라인만. 관리자가 실제 Google 계정으로 `/admin/audio`에 로그인해 화면이 기대대로 동작하는지 최종 확인 필요(샌드박스 한계로 이 세션에서는 API 레벨까지만 검증).

**12.8단계 (완료, 별도 세션 — 중급(오래된 숲)/고급(폐허 유적) 사냥터 실 콘텐츠)**: 10.7단계부터 requiredLevel 비교만 되는 잠긴 포탈 placeholder였던 중급/고급 사냥터에 실제 몬스터 배치 + 씬 전환 로직을 구현. 필요한 자산(네임드/커먼몹 이미지, BGM, 먹물방울 이미지)은 전부 8~10단계에 이미 준비돼 있었고, 이번 세션은 그것들을 실제로 연결하는 배선 작업.
- **몬스터 배치**(`scripts/seedMap.ts`): `intermediate-field`(기존 문서, `spawnPoints: []`였던 것을 채움)와 `advanced-field`(신규 문서) 둘 다 beginner-field와 동일한 패턴(named 2+common 2+mini 2, 같은 800x600 레이아웃 좌표 재사용)으로 구성. `jamoDropTier`만 각각 `"intermediate"`/`"advanced"`. 스탯은 beginner 대비 근사 스케일업(정밀 밸런싱 아님, 이후 플레이 데이터 보고 조정 예정) — intermediate named HP 70/85·attack 10/12·level 6/7, common HP 45·attack 6; advanced named HP 100/120·attack 15/17·level 10/11, common HP 60·attack 9. `advanced-field` 문서: `name: "폐허 유적"`, `bgmKey: "field_advanced"`, `requiredLevel: 10`(중급 5 다음 단계 + 11단계 레벨10 복장 선물 이벤트와 서사적으로 맞물림).
- **다중 필드 전환 메커니즘(신규 registry 설계)**: 기존엔 "활성 필드 하나"(`mapSpawnPoints`/`mapBgmKey`, track에 따라 beginner-field 또는 grayscale-field)만 다루는 구조였는데, 중급/고급까지 오가려면 여러 목적지 데이터를 미리 registry에 다 심어두고 포탈 전환 시점에 "활성 필드" 값만 갈아끼우는 방식이 필요했다. `PhaserGame.tsx`가 부팅 시 활성 맵과 별개로 `defaultMapId`/`defaultMapSpawnPoints`/`defaultMapBgmKey`(트랙 기본 맵의 복제본, "사냥터 입구" 포탈이 되돌아올 기준점), `currentMapId`(초기값=defaultMapId), `intermediateMapSpawnPoints`/`intermediateMapBgmKey`, `advancedMapSpawnPoints`/`advancedMapBgmKey`/`advancedFieldRequiredLevel`(신규)까지 전부 registry에 심는다. 포탈 전환은 어디서나 "목적지 데이터를 `mapSpawnPoints`/`mapBgmKey`/`currentMapId`에 복사 → `scene.start('FieldScene')`"로 통일 — `FieldScene`이 `create()`마다 registry를 다시 읽는 기존 맵-불특정 구조 덕분에 씬 코드 자체를 더 건드릴 필요가 없었다.
- **포탈 배치**: "오래된 숲(중급)"은 `FieldScene.ts`의 기존 잠긴 포탈(거리 기반 안내 텍스트만 바꾸던 `updateLockedPortalHint`)을 실제 작동 포탈로 승격(`checkIntermediatePortal()`, bounds-overlap+요건 충족 시 전환) — `currentMapId`가 `beginner-field`/`grayscale-field`일 때만 이 포탈 자체를 그려서, 중급/고급 필드 안에서 자기 자신으로 가는 포탈이 보이지 않게 함. "폐허 유적(고급)"은 `TownScene.ts`에 동일 패턴으로 신규 포탈 추가(좌표 `(720,180)`, 기존 NPC/명예의전당/사냥터 입구와 100px 이상 이격).
- **회귀 방지 핵심 — 기존 "사냥터 입구" 포탈 리셋**: `TownScene.checkPortal()`이 원래는 무조건 `scene.start("FieldScene")`만 호출해서, 중급/고급을 다녀온 뒤 다시 밟으면 registry에 남아있던 중급/고급 데이터로 잘못 들어가는 문제가 있었다 — 전환 직전에 `mapSpawnPoints`/`mapBgmKey`/`currentMapId`를 `defaultMapSpawnPoints`/`defaultMapBgmKey`/`defaultMapId`로 명시적으로 재설정하도록 수정.
- **검증**(Browser pane 프레임 컴포지팅 비활성 환경이라 8단계와 동일하게 `game.loop.step()` 수동 진행 + 씬/registry 직접 조회 방식): absoluteBeginner 테스트 계정 레벨을 12로 임시 설정 → grayscale-field에서 "오래된 숲" 포탈 진입(bounds-overlap 강제 트리거) → intermediate-field로 실제 전환, 몬스터 6종(named 2+common 2+mini 2) 전부 `jamoDropTier:"intermediate"`로 스폰 확인 → 마을 경유해 "폐허 유적" 포탈 진입 → advanced-field 전환, 몬스터 6종 전부 `jamoDropTier:"advanced"` 확인 → 강제 조우로 실제 전투 진입(`handleAnswer` 직접 호출로 8문제 연속 정답 처리) → 승리 → `/api/battle/result` 실호출로 EXP/골드 획득 + **advanced 티어 자모(ㅆ) 드랍까지 실제 API 응답으로 확인**. 마을의 기존 "사냥터 입구" 포탈로 재진입 시 `currentMapId`가 정확히 트랙 기본 맵(`grayscale-field`)으로 리셋되는 것을 확인(핵심 회귀 방지 포인트). 레벨을 3으로 낮춘 상태에서 두 포탈 모두 "아직 갈 수 없습니다 (레벨 N 필요)" 안내만 뜨고 실제 전환은 일어나지 않는 것도 확인. standard 트랙 회귀는 `play/page.tsx`의 `resolvedMapId` 결정 로직(트랙별 beginner-field/grayscale-field 분기)이 이번 세션에서 전혀 변경되지 않았고, 새로 추가된 포탈 조건문(`currentMapId === "beginner-field" || "grayscale-field"`)이 두 트랙의 기본 맵을 모두 명시적으로 포함하도록 설계된 것을 코드로 재확인 — standard 트랙 테스트 계정("한글마스터")으로 레벨만 임시로 12까지 올렸다가 검증 없이 원래 값(3)으로 복원(별도 로그인 세션 전환이 익명 인증 특성상 불가능해 실브라우저 재현은 생략, 코드 경로 동일성으로 충분히 확인됨). `npx tsc --noEmit` 통과, `npm run seed:map` 재시딩 완료(4개 맵: beginner-field 6 / grayscale-field 3 / intermediate-field 6 / advanced-field 6).
- **다음 단계(정식 타일셋 없음, 명시적으로 남김)**: 중급/고급 사냥터 모두 `public/assets/tilesets/field/field_tiles.png`(초급용 잔디/키큰풀/꽃밭 타일셋)를 그대로 재사용 중 — "오래된 숲"이 초급 들판과 시각적으로 동일하고 "폐허 유적"도 마찬가지라 분위기 구분이 안 됨. worldbuilding.md의 분위기(오래된 숲=울창한 숲, 폐허 유적=무너진 석조 구조물)에 맞는 전용 타일셋 제작이 다음 자산 작업 우선순위. 스탯도 정밀 밸런싱이 아닌 근사치라 실플레이 피드백 후 조정 필요.

**12.9단계 (완료, 별도 세션 — writing 트랙 1차 구현: 오늘의 한 문장/시조 짓기/자모비 편지)**: 12.3단계에서 스키마만 만들어두고 화면이 없던 `track: "writing"`에 실제 콘텐츠(전투/자모 시스템과 분리된 별도 허브)를 구현. 설계는 위 "작문(writing) 트랙 콘텐츠 설계" 섹션 그대로.
- **Gemini API 신규 연동**: 이 프로젝트에 기존 연동이 전혀 없어서(`GEMINI_API_KEY`는 `.env.local`에 이미 있었으나 코드에서 참조하는 곳이 없었음) `src/lib/gemini.ts` 신규 — SDK 패키지 설치 없이 REST `generateContent` 엔드포인트를 직접 fetch로 호출(호출량이 작아 SDK 도입 비용을 들일 필요가 없다고 판단). `callGeminiJson()`(오늘의 한 문장 채점 — `responseMimeType: application/json` + `responseSchema`로 `{passed, feedback}` 형태를 강제해 자유 텍스트 파싱 실패를 원천 차단)과 `callGeminiText()`(자모비 편지 답장 — 자유 텍스트라 스키마 강제 시 오히려 말투가 어색해져서 일반 텍스트 응답 그대로 사용) 두 헬퍼로 분리.
  - **모델명 실사고 및 수정**: 처음 `gemini-2.5-flash`로 구현했다가 실제 호출에서 `404 "This model ... is no longer available to new users"` 발생 — `ListModels` 응답에는 나타나지만 `generateContent` 호출 자체는 거부되는 상태였음(이 API 키/프로젝트의 세대교체 이슈로 추정). `gemini-flash-latest`(별칭)로 교체해 해결 — latest 별칭은 Google이 내부적으로 사용 가능한 모델로 라우팅해줘서 이런 특정 버전 폐기 이슈에서 자유롭다.
- **일일 제출 횟수 제한(호출량 관리)**: `src/lib/writingLimit.ts` 신규 — `users/{uid}/writingDailyCounts/{type}` 카운터 문서를 트랜잭션으로 원자적 검증+증가(`WRITING_DAILY_LIMIT=3`, KST 자정 기준 리셋). 카운트 증가를 Gemini 호출과 같은 트랜잭션에 묶지 않고 먼저 별도 트랜잭션으로 확정한 뒤 Gemini를 호출하는 구조로 설계했다 — Firestore 트랜잭션이 충돌 시 재시도되는데, 외부 API 호출까지 트랜잭션 안에 있으면 재시도마다 Gemini가 중복 호출될 위험이 있기 때문.
  - **실제 검증 중 발견한 문제 및 수정**: 최초 구현엔 Gemini 호출이 실패해도(예: 위 모델명 오류) 이미 소모된 카운트가 그대로 남아, 학생이 서버 쪽 일시 오류만으로 억울하게 시도 횟수를 잃는 문제가 있었음(실제로 브라우저 검증 중 모델명 버그로 인해 1회가 이렇게 소모된 것을 Admin SDK로 직접 확인). `rollbackDailyCount()` 신규 — Gemini 호출이 명확히 실패한 시점(catch 블록)에만 별도 트랜잭션으로 카운트를 -1 되돌리도록 `daily-sentence`/`letter-to-jamobi` 두 라우트에 추가(카운트 증가와 API 호출을 분리한 설계 의도는 그대로 유지하면서, 실패가 확정된 뒤에만 보정).
- **시조 짓기(AI 불필요)**: `src/lib/hangul.ts`의 기존 `decomposeSyllable()`을 재사용해 각 구가 한글 완성형 음절로만 이루어졌는지 확인하고, 공백 제거 후 문자 수(= 음절 수, 한글 완성형은 BMP 내부라 `string.length`가 정확히 음절 수와 일치)를 3·4·3·4와 정확히 비교 — 내용 채점은 하지 않고 형식만 판정한다는 설계 그대로.
- **스키마 결정**: 설계 초안은 `writingSubmissions/{uid}/entries/{entryId}`(톱레벨 컬렉션)였지만, 이 프로젝트의 기존 유저 서브데이터(vocabProgress/inventory/jamoInventory/characters 등)가 전부 `users/{uid}/서브컬렉션` 형태라 그 컨벤션을 그대로 따라 `users/{uid}/writingSubmissions/{entryId}`로 구현(설계 문서와 실제 구현이 다른 부분, 이유는 기존 패턴과의 일관성). `firestore.rules`에 `writingPrompts`(공개 읽기, 시딩 스크립트만 쓰기 — 기존 카탈로그 컬렉션과 동일 패턴), `users/{uid}/writingSubmissions`·`writingDailyCounts`(본인만 읽기, 쓰기는 서버만) 추가 후 배포.
- **허브 화면**(`/writing`, 신규): `DialoguePanel.tsx` 전용이었던 한지 텍스처 CSS 상수(`PAPER_LAYER`/`VIGNETTE_LAYER`)를 `src/lib/paperTheme.ts`로 분리해 재사용(요청대로). 3개 메뉴 카드 → 클릭 시 해당 모드로 전환하는 단일 페이지 컴포넌트, 각 유형 제출 후 결과를 같은 한지 톤 카드로 표시. `src/app/play/page.tsx`가 유저 문서 로드 직후(`activeCharacterId` 가드보다 먼저) `track === "writing"`이면 `/writing`으로 리다이렉트 — writing 트랙은 RPG 캐릭터가 필요 없어서 이 가드보다 먼저 분기했다. `/writing` 자신도 역방향 가드(다른 트랙이 URL을 직접 치면 `/play`로 돌려보냄)를 둠.
- **초기 데이터**: `scripts/seedWritingPrompts.ts`(`npm run seed:writingPrompts`) — "오늘의 한 문장" keyword 8개(학교/친구/사과/아침/가족/우유/책/비) 시딩.
- **범위 밖 발견(보고만, 손대지 않음)**: 홈 화면(`/`)이 로그인 후 무조건 `/characters`로 보내는 구조라, writing 트랙 유저도 RPG 캐릭터를 하나 만들어야만 `/writing`에 도달할 수 있다(실제로는 쓸 일이 없는 캐릭터). 이번 요청 범위("`/play` 대신 이 화면으로 진입")를 벗어나는 온보딩 흐름 변경이라 손대지 않았음 — writing 트랙 전용 온보딩(캐릭터 생성 스킵)이 필요하면 다음 세션에서 별도로 다룰 것.
- **검증**: 신규 익명 계정 생성 → 닉네임 설정 → 캐릭터 생성(RPG 캐릭터, 위 "범위 밖 발견" 참고) → Admin SDK로 `track`을 `"writing"`으로 설정 → `/play` 접근 시 `/writing`으로 자동 리다이렉트 확인 → 3개 유형 전부 실제 제출: "오늘의 한 문장"(제시어 "학교"로 문장 제출 → `passed:true` + 격려 피드백 실수신), "시조 짓기"(정상 3·4·3·4 제출 → 통과, 일부러 틀린 음절수로 재제출 → 정확히 "3음절 아님"/"4음절 아님" 개별 표시), "자모비에게 편지 쓰기"(편지 제출 → 세계관 톤("탐험가님", "자모 조각들") 유지된 답장 실수신) — 전부 브라우저 UI로 종단 확인. Admin SDK로 `users/{uid}/writingSubmissions`(4건, 필드값 전부 대조) / `writingDailyCounts`(유형별 카운트) 실제 기록 확인. 일일 한도(3회) 초과 시 4번째 제출에서 "오늘의 제출 횟수를 모두 사용했습니다" 429 응답을 UI로 직접 재현 확인. `npx tsc --noEmit` 통과, `firebase deploy --only firestore:rules` 배포 완료. 검증에 쓴 임시 스크립트(`scripts/_tmp_findUser.ts` 등)는 확인 후 전부 삭제.

**12.10단계 (완료, 별도 세션 — writing 트랙 전용 온보딩: 캐릭터 생성 스킵)**: 12.9단계가 남겨둔 "범위 밖 발견"(홈 화면이 무조건 `/characters`로 보내서 writing 트랙 유저도 안 쓰는 RPG 캐릭터를 만들어야 함)을 해소.
- `src/app/page.tsx`에 공용 헬퍼 `nextRouteForTrack(track)`(`"writing"`이면 `/writing`, 그 외는 `/characters`) 신규 — 트랙 판단이 필요한 지점 4곳(①신규 유저·학번 미입력, ②신규 유저·학번 배정 성공, ③학번 배정 실패 시 "계속하기", ④기존 유저 재로그인 "시작하기")에 전부 적용해서 분기 로직을 한 곳에 모았다.
  - ①/③은 학번으로 트랙이 갱신되지 않은 경우라 이미 로드해둔 `userDoc.track`(신규 유저는 기본값 `standard`) 기준.
  - ②는 방금 `/api/user/claim-roster` 응답으로 받은 `track`이 `userDoc`(로드 시점 스냅샷)보다 최신이라 그 값을 우선 사용.
  - ④(재로그인)도 `userDoc.track` 기준 — 이 경로가 이번 요청의 3번째 조건("이미 캐릭터 생성 화면을 거친 적 있는 writing 트랙 유저")을 그대로 처리한다. `activeCharacterId` 유무와 무관하게 `track`만으로 분기하므로 캐릭터가 있어도/없어도 동일하게 동작.
- **검증**: (1) `classRoster`에 writing 트랙 배정용 테스트 학번을 임시 등록 → 신규 익명 계정으로 닉네임+그 학번 입력 → `/characters`를 거치지 않고 곧장 `/writing`으로 진입, Admin SDK로 `activeCharacterId: null`인 상태로도 정상 진입한 것을 확인(캐릭터 생성 자체가 스킵됨). (2) 신규 계정을 학번 없이 온보딩(기본 트랙 `standard`) → 기존과 동일하게 `/characters`로 진행되는 것을 확인(회귀 없음). (3) 다른 테스트 계정으로 실제로 RPG 캐릭터를 하나 생성한 뒤 Admin SDK로 `track`을 `"writing"`으로 변경 → 홈으로 재방문해 "시작하기" 클릭 → `/characters`를 거치지 않고 곧장 `/writing`으로 진입하는 것을 확인(3번째 요청 조건 재현). 검증에 쓴 임시 `classRoster` 문서와 스크립트는 확인 후 전부 삭제. `npx tsc --noEmit` 통과.

**12.11단계 (완료, 별도 세션 — 레벨구간3(Lv10~14) 완성형 캐릭터 이미지 + NPC 3종 초상 반영)**: 두 가지 독립 작업.
- **조사 결과(반영 전 상태)**: outfitTier 로직 자체(`outfitTierForLevel()`, `bodyTextureKey()`)는 폴백 없이 레벨10에서 정확히 tier3(`{gender}_outfit_lv3.png`)를 쓰고 있었다 — 미착수 목록의 "레벨 10~14 구간 이후 복장 확장"은 "Lv15+가 없다"는 뜻이었지 Lv3 자체가 미구현이라는 뜻이 아니었다. 다만 기존 `outfit_lv3.png`는 12.2단계에 이미 기록된 대로 "목 아래 의상 전용"(머리/얼굴 없음) 원화라, Player.ts가 그 위에 별도 헤어/눈 레이어를 계속 얹어 보완하는 구조였다. NPC 3종(방물장수/옛이야기 할머니/서당 훈장님)은 8단계 기록 그대로 여전히 색상 원 placeholder — `NpcDef`에 초상 필드 자체가 없었다.
- **프리셋 매핑 불일치 발견 및 사용자 확인**: `data/raw-assets/characters/new/`의 18장(헤어+얼굴+의상 통합 완성형, "남성1~3_1~3"/"여성1~3_1~3")을 실제로 열어 헤어스타일을 `CHARACTER_PRESETS` 정의와 대조한 결과, 파일명 번호와 프리셋 번호가 정확히 일치하지 않음을 발견(예: "남성1"의 상투머리는 `male_1`이 아니라 `male_2` 정의와 일치, 남성 승려머리/여성 긴머리 프리셋용 이미지 자체가 세트에 없고 대신 프리셋에 없는 조합(남성 땋은머리/여성 쪽머리)이 포함됨). 사용자에게 확인한 결과 "파일명 순서를 그대로 신뢰"(남성N→male_N, 여성N→female_N)하기로 결정 — 헤어 불일치는 감수.
- **인제스트**: `scripts/ingestPresetLv3Assets.ts`(`npm run ingest-preset-lv3-assets`, 신규) — 레벨구간3(`_3.png`) 6장만 처리, `ingestCharacterAssets.ts`의 `isMagentaish`/`removeStrayBlobs`/trim→resize→extend 분리 저장(MAX_DIMENSION=256, 기존 캐릭터 자산과 동일 기준) 패턴을 그대로 재사용해 `public/assets/characters/{gender}_preset{1-3}_lv3.png`로 저장. `scripts/ingestTownNpcAssets.ts`(`npm run ingest-town-npc-assets`, 신규) — `data/raw-assets/npc/`의 3장을 `public/assets/npcs/npc_{peddler|teacher|storyteller_grandma}.png`로 저장. **NPC 3장은 캐릭터 6장과 달리 좌상단에 다른 캐릭터의 잘린 조각(레퍼런스 시트 잔여물)이 실제로 남아있어서** `removeStrayBlobs`를 절대 면적 임계값(1%) 방식이 아니라 "가장 큰 연결성분만 남기기" 방식으로 바꿔야 했다 — 실측 결과 이 3장은 항상 정확히 "본체(약 절반) + 잔여물(약 2%)" 두 덩어리뿐이라 절대 임계값(1%)보다 작아 안 지워졌었음.
- **프리셋별 완성형 텍스처 아키텍처(신규)**: `src/types/character.ts`에 `findPresetIdByAppearance(gender, hairStyle, eyeShape)` 신규(6개 프리셋이 서로 다른 조합을 가져 역으로 유일하게 결정됨). `src/lib/characterLayers.ts`에 `presetLv3TextureKey(presetId)`(파일명 규칙이 `{gender}_preset{N}_lv3`로 presetId 값 자체와 다른 문자열이라 별도 조립 필요)와 `resolveBodyTexture(scene, gender, hairStyle, eyeShape, outfitTier)` 신규 — outfitTier≥3이고 프리셋과 일치하며 완성형 텍스처가 실제 로드돼 있으면 그 키를(`isCompleteBody: true`, 헤어/눈 레이어를 그리면 안 됨), 그 외에는 기존 `{gender}_outfit_lv{tier}` 키를(`isCompleteBody: false`, 기존처럼 레이어 유지) 반환 — outfitTier<3에서는 항상 기존과 동일한 결과라 회귀 없음.
- **Player.ts**: constructor/`applyOutfitTier()` 둘 다 `resolveBodyTexture()`를 거치도록 교체, `usingCompleteBody` 필드로 완성형 텍스처 사용 중이면 `setupDecorativeLayers()`(눈/헤어 레이어 생성)를 건너뛴다(이중 렌더링 방지). `preloadPlayerTextures()`도 이 외형이 프리셋과 일치하면 해당 lv3 완성형 텍스처를 함께 미리 로드(레벨업 복장 선물이 세션 도중 언제든 일어날 수 있어 즉시 `setTexture()` 교체 가능해야 함, 11단계와 동일 원칙). 자모비 레벨업 선물 이벤트(`TownScene.handleOutfitGiftClaimed` → `Player.applyOutfitTier()`)는 이미 이 함수를 그대로 호출하는 구조라 별도 수정 없이 자동으로 완성형 이미지를 받는다.
- **BattleScene(범위 확장)**: 사용자가 "전투 화면"도 명시적으로 요청 — 기존엔 Player 클래스를 안 쓰고 `getPlayerTextureKey(gender)`(항상 tier1 고정, 대머리 아님·완전한 얼굴이지만 outfitTier 자체를 전혀 반영 안 함)만 썼다. outfitTier≥3이고 프리셋 완성형 텍스처가 있을 때만 그 텍스처로 교체하고, 그 외(tier1/tier2 또는 매칭 실패)는 기존 `getPlayerTextureKey(gender)`를 그대로 유지 — tier2 텍스처(목 아래만)를 섣불리 썼다면 머리 없는 회귀가 생겼을 것이므로 tier<3은 손대지 않았다(미착수 목록의 "BattleScene 아바타 헤어/눈/outfitTier 미반영" 문제는 tier3(프리셋 매칭 시)만 이번에 해결, tier1/2는 여전히 미반영 상태로 남음).
- **TownScene NPC 초상**: `NpcDef`에 `portraitTextureKey?: string` 추가, 3개 NPC 각각 `npc_peddler`/`npc_storyteller_grandma`/`npc_teacher` 지정. `preload()`가 이 텍스처들을 로드하고, `handleInteract()`의 payload에 `portraitSrc: /assets/npcs/{key}.png`를 채운다(필드 위 표시는 기존 색상 원 그대로 유지 — DialoguePanel 초상만 교체, 요청 범위 그대로).
- **검증**: 신규 테스트 계정(프리셋 `male_1`, 더벅머리·기본)을 생성해 Admin SDK로 `level:12`/캐릭터 `outfitTier:3`을 직접 설정 → 브라우저에서 필드(TutorialScene) 진입 시 `Player.sprite.texture.key === "male_preset1_lv3"`이고 `eyeLayer`/`hairLayer`가 둘 다 없음(`usingCompleteBody: true`)을 registry/인스턴스 직접 조회로 확인, 캔버스 `toDataURL()` 캡처로 실제 완성형 한복 캐릭터가 필드에 정상 렌더링되는 것도 시각 확인. `BattleScene`으로 강제 전환해 `playerAvatar.texture.key === "male_preset1_lv3"` 확인 → `characterOutfitTier`를 1로 되돌려 재진입 시 `male_clothes_front`(기존 tier1)로 정확히 돌아가는 것 확인(회귀 없음). `TownScene`에서 NPC 3종 전부 F키 상호작용 시뮬레이션(`handleInteract()` 직접 호출)으로 payload의 `portraitSrc`가 3종 모두 정확한 경로로 채워지는 것과, 실제 DOM에 `<img src=".../npc_peddler.png">`가 렌더링되는 것을 확인. `npx tsc --noEmit` 통과. 검증에 쓴 디버그 훅(`window.__debugGame`)과 임시 스크립트는 확인 후 전부 제거.

**12.12단계 (완료, 별도 세션 — 중급/고급 사냥터 정식 타일셋+원경, 첫마을 소품 추가)**: 12.8단계부터 "다음 단계"로 남아있던 중급(오래된 숲)/고급(폐허 유적) 사냥터의 초급 타일셋 임시 재사용을 정식 원화로 교체, 첫마을에 소품을 추가 배치.
- **인제스트**: `scripts/ingestMapAssets.ts`(`npm run ingest-map-assets`, 신규) — `data/raw-assets/map/`의 원화 5장을 처리. (1) 지형 타일셋(오래된 숲 추가.png/폐허유적 추가.png): 기존 `field_tiles.png`/`town_tiles.png`와 동일한 "128px 그리드 원화에서 대표 타일 3종만 32px로 크롭해 3x1 미니 타일셋 합성" 패턴을 스크립트로 재현(이 패턴 자체는 7단계부터 있었지만 그동안 수작업이라 스크립트가 없었음) — 타일 사이 마젠타 경계선을 피하려고 각 128px 셀을 안쪽으로 26~30px 마진을 두고 크롭한 뒤 32px로 리사이즈(마진 값은 시트마다 실측으로 확정). 출력: `intermediate_tiles.png`(연한낙엽/짙은낙엽/이끼돌), `advanced_tiles.png`(무결점→균열진행 3단계 돌바닥). (2) 원경 레이어(중급사냥터-오래된숲(레이어이미지).png/폐허유적 배경 추가.png): 마젠타 키잉 대상이 아닌 완결된 배경 그림이라 크롭 없이 800x600(게임 캔버스 크기)으로 cover 리사이즈만. 출력: `intermediate_background.png`, `advanced_background.png`. (3) 첫마을 소품(첫마을 추가 오브젝트.png): 참조 시트가 마젠타가 아니라 이미 완성된 지면(흙길/잔디) 위에 오브젝트가 놓인 형태라, 기존 마젠타 색상 키잉 패턴을 못 쓰고 **신규 flood-fill 배경 제거**(`floodFillBackground()`)를 구현 — 크롭한 영역의 가장자리 전체(네 변)를 시드로 큐잉해, 그 시드 평균색과 유클리드 거리 34 이내인 픽셀만 BFS로 확산시켜 투명화(매직완드 도구와 동일 원리, 오브젝트 내부에 배경과 비슷한 색이 있어도 가장자리와 연결 안 돼 있으면 안전). 7개 소품(정자표지판/장터표지판/평상/석등/짚더미/우물/벚나무) 출력.
  - **flood-fill 크롭 여백 버그(발견 및 수정)**: 평상(bench) 소품을 오브젝트 실루엣에 딱 맞춰 크롭했더니, 나무 질감의 어두운 결(그루브) 선이 크롭 경계에 닿아있어서 flood-fill이 이걸 "가장자리와 연결된 배경"으로 오인해 오브젝트 내부까지 하얗게/투명하게 침식하는 버그 발생 — 크롭 여백을 넓혀(오브젝트가 크롭 경계에 안 닿게) 해결. **교훈**: 이 flood-fill 방식은 크롭을 실루엣에 딱 맞추면 안 되고, 오브젝트 전체가 크롭 프레임 안쪽 여유 공간에 완전히 들어오도록 넉넉하게 잡아야 안전하다.
- **FieldScene 레지스트리 기반 타일셋/원경 전환**: 12.8단계의 "여러 맵 데이터를 registry에 미리 심어두고 `currentMapId`에 맞춰 전환" 패턴을 타일셋/배경에도 그대로 확장 — `FIELD_TILESET_SPECS: Record<string, FieldTilesetSpec>`(맵ID→`{tilesetKey, tilesetFile, backgroundKey?, backgroundFile?}`)와 `resolveFieldTilesetSpec(currentMapId)` 신규. `preload()`/`create()`가 하드코딩된 `TILESET_KEY = "field_tiles"` 상수 대신 이 함수로 그때그때 로드/배치할 타일셋+배경을 결정. `TILE_GRASS`/`TILE_TALL_GRASS`/`TILE_FLOWER`(타일 인덱스 0/1/2) 자체는 이름 그대로가 아니라 "그 자리의 대표/변형1/변형2" 의미로 전 필드가 공유 재사용 — `buildFieldMapData()`가 인덱스 패턴만 참조하고 실제 타일 그림엔 무관해서 별도 맵별 배치 로직 없이 타일셋 이미지만 바꿔도 자동 적용된다.
- **원경 적용 방식 — 패럴랙스 아님, 고정 배경**: 코드베이스에 패럴랙스 스크롤 패턴이 이미 있는지 확인(`grep -rn "parallax|scrollFactor" src/game/`) 결과 전혀 없었음 — 요청대로 우선 고정 배경으로 적용. `backgroundKey`가 있으면 타일 레이어(depth 0)보다 뒤(depth -1)에 `Phaser.GameObjects.Image` 1장을 배치, `beginner-field`/`grayscale-field`는 `backgroundKey`가 없어 아예 그려지지 않음(기존과 동일, 회귀 없음). **패럴랙스는 다음 단계로 남김**(아래 "8단계 이후" 참고).
- **첫마을 소품 배치**: `TownScene.ts`에 `TownPropDef[]`(`TOWN_PROPS`) 신규 — 벚나무/정자표지판/장터표지판/평상/석등/우물/짚더미 7종을 기존 NPC 3명·포탈 2개(사냥터 입구/폐허 유적)·명예의 전당 표지와 최소 70px 이상 이격되도록 좌표 계산해 배치, `createTownProp()`이 `createNpc()`와 동일한 Y-정렬 depth 공식(`DYNAMIC_DEPTH_BASE + y - 1`)을 재사용해 플레이어가 소품 앞/뒤로 자연스럽게 지나가도록 함.
- **검증**: Browser pane 프레임 컴포지팅이 비활성인 환경이라(8단계 이후 반복된 패턴) 실제 스크린샷 대신 `window.__debugGame`으로 씬 인스턴스를 직접 조회 — (1) TownScene: 소품 7개 전부 텍스처 로드 확인(`textures.exists`) + 실제 배치 좌표/깊이 확인, 기존 NPC/포탈과 좌표 비교로 겹침 없음 확인. (2) intermediate-field: `intermediate_tiles`/`intermediate_background` 텍스처 로드 확인, 배경 이미지 depth -1 확인, 몬스터 6종(named 2/common 2/mini 2) 전부 `jamoDropTier: "intermediate"`로 정상 스폰 확인. (3) advanced-field: 동일하게 `advanced_tiles`/`advanced_background` 확인 + 몬스터 6종 `jamoDropTier: "advanced"` 확인 + 이미 고급 필드 안에 있을 때 "오래된 숲(자기 자신)" 포탈이 안 그려지는 것(`intermediatePortalZone` undefined) 확인. (4) beginner-field 회귀 확인: 배경 이미지 0개(고정 배경 없음, 기존과 동일), `field_tiles` 텍스처 그대로, 몬스터 6종 `jamoDropTier: "beginner"`, "오래된 숲" 포탈은 정상적으로 다시 표시됨을 확인. 과정 중 발견한 `FieldScene.ts`의 `currentMapId` 중복 선언(리팩터링 중 실수로 같은 이름을 `create()` 안에서 두 번 선언 — 하나는 타일셋 결정용 신규, 하나는 기존 중급 포탈 표시 조건문용) 버그도 함께 수정(두 번째 선언 제거, 기존 조건문이 첫 선언을 재사용하도록 정리) — 이 버그로 한동안 브라우저 콘솔에 컴파일 에러가 남아있었으나, 실제로는 파일이 이미 수정된 뒤에도 Next.js dev 콘솔 로그 버퍼가 이전 실패했던 컴파일 시도의 에러를 그대로 들고 있어서 혼동을 일으켰음(`preview_logs`의 최신 컴파일 결과와 `javascript_exec`로 확인한 실제 페이지 상태 기준으로 최종 정상 동작 확인) — **교훈**: 이 환경에서 dev 서버 에러 여부는 `read_console_messages` 누적 로그만 보지 말고 `preview_logs`의 최신 컴파일 상태 + 페이지의 실제 DOM/state를 함께 대조해서 판단할 것. `npx tsc --noEmit` 통과. 검증에 쓴 디버그 훅(`window.__debugGame`)과 임시 크롭 테스트 이미지(`.tmp-tile-preview/`)는 확인 후 전부 제거.

**12.13단계 (완료, 별도 세션 — 캐릭터 생성 화면 완성형 이미지 + 성별 토글)**: 사용자가 `/characters` 생성 화면 스크린샷을 보고 "예전 설정으로 보인다"고 지적 — 헤어+눈+바디를 DOM에서 겹쳐 합성하는 `CharacterLayeredPreview`(10.5단계 방식)를 그대로 쓰고 있어 정렬이 완벽하지 않은 미리보기로 보였던 것. 12.11단계에서 이미 인제스트해둔 프리셋별 완성형(Lv3) 이미지(`public/assets/characters/{gender}_preset{1-3}_lv3.png`, `presetLv3TextureKey()`)가 있었으므로 새로 만들 필요 없이 이걸 그대로 노출하도록 교체.
- `src/app/characters/page.tsx`의 `CharacterCreateForm`에 로컬 `selectedGender` 상태(기본값 `male`) + 남성/여성 토글 버튼 신규, `PRESET_IDS`를 `getPresetGender(presetId) === selectedGender`로 필터링해 항상 3개만 표시(기존엔 6개 전부를 3열 그리드에 한 번에 표시).
- 프리셋 카드가 `CharacterLayeredPreview`(레이어 합성) 대신 `<img src={characterAssetUrl(presetLv3TextureKey(presetId))}>`로 완성형 이미지를 직접 그림(`height:150px`로 기존 100px보다 확대, `imageRendering:pixelated`로 도트 그래픽 선명도 유지) — "잘 갖춰진 상태로, 잘 보이게" 요청 반영. 이미 생성된 캐릭터 슬롯 목록(상단)은 실제 진행도(outfitTier 등)를 반영해야 하므로 `CharacterLayeredPreview`를 그대로 유지(변경 범위 아님 — 이쪽은 레벨 1 캐릭터가 Lv3 완성형으로 잘못 보이면 안 됨).
- 검증됨: 브라우저에서 캐릭터 생성 폼을 열어 남성 3종(`male_preset1~3_lv3.png`) 이미지가 정상 로드되는 것을 확인, 여성 토글 클릭 시 여성 3종(`female_preset1~3_lv3.png`)으로 즉시 전환되는 것 확인, 프리셋 선택+닉네임 입력 후 실제 `/api/character/create` 호출로 캐릭터가 정상 생성되는 것까지 종단 확인(테스트로 생성한 캐릭터는 확인 후 삭제). `npx tsc --noEmit` 통과.

**12.14단계 (완료, 별도 세션 — 사용자 버그 리포트 5건 일괄 수정: 캐릭터 생성 화면 tier1 정합, 지도 위 NPC 이미지, 캐릭터 선택 겹침, 자모비 랜덤 인사말, 구글/이메일 로그인)**:
- **캐릭터 생성 화면을 tier1(최저 레벨)로 되돌림**: 12.13단계에서 생성 화면에 Lv3 완성형 이미지를 썼던 것이 "생성 화면에서는 멋있게 보이는데 실제 게임에 들어가면 다른(초라한) 모습"이라는 불일치를 낳았다 — 신규 캐릭터는 항상 `outfitTier=1`로 시작하므로, 생성 화면 미리보기도 실제 시작 모습과 일치하도록 `CharacterLayeredPreview(outfitTier=1)`로 되돌렸다(성별 토글은 12.13단계 그대로 유지). 이미 생성된 캐릭터의 슬롯 목록(상단)은 원래도 실제 `outfitTier`를 반영하는 `CharacterLayeredPreview`라 손대지 않음.
- **TownScene NPC를 지도 위에서도 실제 이미지로 표시**: 12.11단계가 대화창(DialoguePanel) 초상만 `portraitTextureKey` 이미지로 바꾸고 필드 위 표시는 색상 원 placeholder로 남겨뒀던 것을, `createNpc()`가 `portraitTextureKey` 텍스처를 지도 위 스프라이트로도 그대로 사용하도록 확장(없으면 기존 원 placeholder로 폴백, 하위 호환). Player/Monster와 동일하게 origin(0.5,0.5) 중심 기준 배치, 높이는 `NPC_DISPLAY_HEIGHT=48`(Player.ts `DISPLAY_HEIGHT=40`과 비슷한 크기감).
- **캐릭터 선택 화면 닉네임/캐릭터 이미지 겹침 버그**: 브라우저에서 DOM 좌표를 직접 측정해 원인 규명 — 슬롯 카드(`slotCardStyle`, 고정 `height:250`)에 프리뷰(162px)+닉네임+버튼 2개를 다 넣으면 실제 필요 높이(약 276px)가 카드 높이를 초과해서, 브라우저 기본 flexbox `flex-shrink`가 카드 내부 프리뷰 컨테이너의 렌더링 높이를 강제로 압축했다 — 그런데 `CharacterLayeredPreview` 내부의 눈/헤어/바디 이미지는 JS가 계산한 고정 px로 절대배치돼 있어 함께 줄어들지 않고, 압축된 컨테이너 경계 밖으로 그대로 삐져나와 아래 닉네임 텍스트/버튼과 겹쳐 보였다(닉네임이 12자에 가까울수록 2줄로 늘어나 필요 높이가 더 커져 증상이 심해짐). 수정: 카드 높이를 실제 콘텐츠에 맞게 `290px`로 확장 + 프리뷰/닉네임/버튼 전부에 `flexShrink:0` 명시(재발 방지 안전장치) + 닉네임을 `whiteSpace:nowrap`+`textOverflow:ellipsis`로 한 줄 고정(길어도 카드 높이가 다시 늘어나지 않게).
- **자모비: 최초 로그인만 세계관 설명, 이후는 매 게임 입장마다 랜덤 인사말**: 기존 TutorialScene의 8줄 세계관+조작법 설명(최초 로그인 1회, 변경 없음)과 별개로, `TownScene`에 자모비를 상시 NPC(`JAMOBI_NPC_X/Y=(500,450)`, 기존 NPC 3명·포탈 2개·명예의전당·`OUTFIT_GIFT` 스폰 지점과 전부 안전거리 확보)로 승격 — F키 상호작용마다 `JAMOBI_GREETINGS`(8종) 중 하나를 매번 새로 뽑아 짧은 한 줄 인사를 보여준다(`openJamobiGreeting()`, 기존 NPC 대화 인프라 `findNearestInteractable`/`handleInteract` 재사용). 세션(페이지 로드)당 처음 마을에 들어올 때 자동으로도 한 번 열리도록 신규 registry 플래그 `jamobiSessionGreeted`(`PhaserGame.tsx`가 부팅 시 `false`로 초기화) 추가 — `TutorialScene.playIntroSequence()`가 세계관 설명을 여는 시점에 이 플래그를 미리 `true`로 세팅해둬서, 최초 로그인 유저가 튜토리얼을 마치고 처음 마을에 들어왔을 때 랜덤 인사말이 중복으로 뜨지 않는다.
  - **버그 발견 및 수정**: 처음 구현 후 실제 신규 유저 플로우로 검증하니, 컷신이 뜨는 순간 자모비 랜덤 인사말 대화창이 컷신과 동시에 겹쳐 뜨는 버그가 재현됐다 — 원인은 `config.ts`의 기본 부팅 씬이 `TownScene`이라, 신규 유저도 `/play/page.tsx`가 컷신 종료 후 `scene.stop("TownScene")+scene.start("TutorialScene")`을 호출하기 전 아주 짧은 순간 `TownScene.create()`가 한 번 실행되기 때문(11단계 복장 선물 이벤트는 `pendingTier`가 신규 캐릭터엔 항상 없어서 우연히 이 문제를 피해갔었음). 해결: `hasSeenIntro`를 신규 registry 값으로 `PhaserGame.tsx`→`TownScene`에 전달(`play/page.tsx`가 `userDoc.hasSeenIntro`를 그대로 넘김), `TownScene.create()`가 `hasSeenIntro === true`일 때만(=신규 유저의 그 찰나의 부팅이 아닐 때만) 자동 인사말을 시도하도록 가드.
- **익명 로그인 대신 구글/이메일 로그인**: 홈(`/`)의 `signInAnonymously()` 자동 호출을 제거하고, "Google로 계속하기"/"이메일로 계속하기"(로그인/회원가입 토글) 로그인 게이트로 교체 — Firebase 콘솔에 두 로그인 제공업체가 이미 활성화돼 있다는 전제(12.3단계 관리자 Google Sign-In과 동일 사전조건). 이메일 오류 코드(`auth/wrong-password`, `auth/email-already-in-use` 등)를 한국어 메시지로 매핑. 학번 테스트 계정을 반복 재사용할 수 없던 문제(익명 로그인은 매번 새 uid 발급)가 이걸로 해결 — 이메일/비밀번호로 가입해두면 언제든 같은 계정으로 재로그인 가능.
  - **숨어있던 버그 발견 및 수정**: 홈 화면만 고치고 나니 로그아웃 시나리오에서 실제로는 `/characters`·`/play`·`/writing` 세 페이지가 **각자 독립적으로** `onAuthStateChanged`+`signInAnonymously()` 폴백을 갖고 있었다는 게 드러났다(각 페이지가 "로그인 없이 이 화면에 직접 진입할 수 있다"는 가정하에 자체 안전망을 뒀던 것, 원래는 홈에서만 로그인하면 됐으니 문제가 없었음) — 로그아웃 후 `/play`가 `uid=null`을 감지하자마자 새 익명 계정을 조용히 만들어버려서, 로그아웃했는데 닉네임 입력 화면(다른 계정)이 뜨는 것처럼 보이는 버그로 실제 재현됐다. 세 파일 전부 `signInAnonymously` 폴백을 제거하고 `router.replace("/")`로 교체(로그인 안 된 상태로 이 화면들에 직접 진입하면 홈으로 돌려보내 실제 로그인을 거치게 함).
  - **로그아웃 동작 갱신**: `SettingsPanel.tsx`의 "로그아웃" 버튼이 10.6단계 이후 `router.push("/")`만 하던 것(익명 계정은 signOut 시 데이터가 되돌릴 수 없이 사라지는 문제 때문)을, 이제 `auth.currentUser.isAnonymous`로 분기 — 정식 계정(구글/이메일)이면 실제 `signOut()` 후 홈으로 이동(같은 계정으로 재로그인하면 데이터 그대로 복원됨, 안전), 이 기능 이전에 만들어진 익명 계정이면 여전히 예전처럼 Firebase 세션은 유지한 채 홈으로만 이동(하위 호환).
  - 관리자 로그인(`/admin/roster`, `/admin/audio`)과 Firestore 보안 규칙은 인증 방식에 무관하게 동작하는 구조라(각각 `requireAdmin()`의 이메일 화이트리스트 검사, `request.auth.uid` 기반 규칙) 변경 불필요했음(코드 전체에서 `isAnonymous`/`sign_in_provider` 참조를 grep으로 재확인).
  - 검증됨: 이메일로 신규 회원가입 → 닉네임/캐릭터 생성 → 설정 패널에서 로그아웃(실제 `signOut()` 호출 확인 — 이후 새 로그인 게이트로 이동) → 같은 이메일/비밀번호로 재로그인 → 동일 계정(같은 닉네임+캐릭터)으로 정상 복귀되는 것까지 전체 왕복 확인. 오타 비밀번호로 로그인 시도 시 "이메일 또는 비밀번호가 일치하지 않습니다" 에러 메시지 정상 표시 확인. 구글 로그인은 샌드박스 브라우저 특성상 실제 OAuth 팝업 완주는 불가(12.3단계와 동일 한계) — 버튼 클릭까지의 코드 경로만 확인.
  - 검증 전반: 네 항목 모두 브라우저에서 실제 재현/수정 확인(각 항목 설명 참고). `npx tsc --noEmit` 통과. 검증에 쓴 디버그 훅(`window.__debugGame`)은 확인 후 전부 제거, 테스트 계정(이메일 `malmoon.test1@example.com` 등)은 관례대로 남겨둠(다른 세션들의 `맵테스트*` 등과 동일하게 처분).

**12.14단계 배포 후속 (같은 날, 별도 세션 — 배포 실패 수정 + 사용자 리포트 3건)**:
- **배포 실패 수정**: 12.14단계 코드를 처음 배포했을 때 Cloud Build가 `./src/app/play/page.tsx`의 `'signInAnonymously' is defined but never used` ESLint 에러로 실패했다 — `npx tsc --noEmit`은 미사용 import를 잡지 않고(타입 에러만 검사), Next.js의 `next build`(배포 파이프라인이 내부적으로 실행하는 것과 동일 명령)만 ESLint까지 함께 돈다는 걸 이번에 직접 겪었다. **교훈**: 이후로는 로컬 검증을 `npx tsc --noEmit` 대신(또는 추가로) `npm run build`로 하는 게 안전 — 특히 이번처럼 import를 정리하는 리팩터링 직후엔 필수.
- **PowerShell 2>&1 배포 중단 이슈(발견)**: 사용자가 `firebase deploy --only apphosting 2>&1 | Tee-Object -FilePath deploy_log.txt`로 배포 로그를 남기려다, PowerShell 5.1이 네이티브 실행파일(firebase-tools)의 정상적인 진행 안내 stderr 줄("Starting rollout(s)... It's safe to exit now.")을 `NativeCommandError`로 감싸면서 파이프라인이 중간에 끊겨 로컬 CLI가 롤아웃 완료를 기다리지 못하고 먼저 죽는 현상을 겪었다(서버 쪽 배포 자체는 별개로 계속 진행됐을 수 있음) — `2>&1` 없이 `firebase deploy --only apphosting | Tee-Object -FilePath deploy_log.txt`로 재시도해서 해결. 이 프로젝트에서 PowerShell로 firebase-tools를 감싸 로깅할 때는 `2>&1`을 쓰지 말 것.
- **배포 후에도 "시작하기"만 보이는 문제**: 배포는 정상 완료됐는데도 사용자가 실제 사이트에서 로그인 게이트 대신 "시작하기"만 봤던 원인은 브라우저에 **이미 저장된 익명 로그인 세션**이었다(Firebase Auth는 배포/새로고침과 무관하게 브라우저에 영구 저장) — 시크릿 창에서 정상 확인되어 확정. Edge에서 "쿠키 및 사이트 데이터" 패널만으로는 지워지지 않는다는 것도 함께 확인됨(Firebase Auth 세션은 쿠키가 아니라 IndexedDB에 저장되므로, DevTools → Application → Storage → "Clear site data"나 `edge://settings/content/all`에서 사이트 전체 삭제로 지워야 함).
- **계정 전환(로그아웃) 버튼 — `/characters` 화면**: 구글 로그인 후 계정을 바꿀 방법이 없어(캐시 삭제 반복이 번거롭다는 리포트) 캐릭터 선택 화면 우측 상단에 "계정 전환(로그아웃)" 버튼 신규. `SettingsPanel.tsx`에만 있던 익명 계정 보호 로직(`isAnonymous`면 실제 `signOut()` 생략)을 `src/lib/authActions.ts`의 `signOutIfNotAnonymous()` 공용 헬퍼로 추출해 두 곳에서 재사용.
- **관리자 페이지 바로가기 버튼 — `/characters` 우측 상단**: 로그인한 계정이 관리자 화이트리스트(`ot.helper7@gmail.com`)이고 구글 제공자로 로그인했을 때만 "관리자 페이지"(`/admin/roster`로 이동) 버튼을 노출. 화이트리스트를 클라이언트에서 참조해야 하는데 기존 `adminAuth.ts`는 `firebaseAdmin.ts`(Admin SDK, 서버 전용)를 import하고 있어 클라이언트 컴포넌트가 그대로 가져오면 서버 전용 코드가 클라이언트 번들에 끼어들 위험이 있었다 — `ADMIN_EMAILS` 상수만 Admin SDK 의존성 없는 `src/lib/adminEmails.ts`로 분리하고 `adminAuth.ts`는 거기서 import해서 재사용하도록 리팩터링(단일 소스 유지). 이 버튼은 UX 편의일 뿐 보안 경계가 아님 — 실제 관리자 API는 여전히 `requireAdmin()`이 서버에서 토큰을 검증(화이트리스트 밖 이메일이 URL을 직접 쳐서 `/admin/roster`에 들어가도 API 호출은 403).
- **프리셋 라벨을 "스타일 N"으로 단순화**: 캐릭터 생성 화면의 프리셋 카드 라벨이 "더벅머리 · 기본"처럼 헤어/눈 설명이었는데, 사용자가 그냥 "스타일 1/2/3"으로 표시해달라고 요청 — `getPresetLabel()`(헤어/눈 이름 조합) 대신 `presetId`("male_2" 등)의 숫자 접미사만 뽑아 `스타일 ${N}`으로 표시하는 로컬 헬퍼로 교체. `getPresetLabel`/`HAIR_STYLE_LABELS`/`EYE_SHAPE_LABELS`는 이제 이 화면에서 안 쓰이지만 다른 곳에서 참조할 수 있어 타입 파일에서 삭제하지 않고 그대로 둠.
- **로컬 개발 서버 사이드 이슈(발견 및 대응)**: 이번 세션에서 배포 전 검증용으로 `npm run build`(프로덕션 빌드)를 `next dev`가 이미 떠 있는 상태에서 실행하니, 프로덕션 빌드가 `.next/` 디렉토리를 덮어써서 dev 서버가 참조하던 청크 해시가 깨지고 이후 페이지가 전부 흰 화면("불러오는 중..."에 멈춤) + 정적 자산 404로 이어지는 현상이 발생했다 — dev 서버 프로세스를 재시작(`preview_stop` → `preview_start`)하면 즉시 정상화됨. **교훈**: 로컬 dev 서버가 실행 중일 때 배포 전 검증으로 `npm run build`를 돌려야 한다면, 빌드 직후 반드시 dev 서버를 재시작할 것(같은 `.next/` 디렉토리를 공유하기 때문).
- 검증됨: 신규 로그인 게이트 정상 노출(시크릿 창), 이메일 로그인 계정으로 `/characters` 진입 시 "계정 전환(로그아웃)" 버튼이 보이고 클릭 시 실제 `signOut()` 후 로그인 게이트로 복귀하는 것 확인, 비관리자 계정으로는 "관리자 페이지" 버튼이 안 뜨는 것 확인(관리자 계정 실제 로그인은 샌드박스 한계로 버튼 노출 조건 코드 검토로 대체), 캐릭터 생성 화면 프리셋 라벨이 "스타일 1"/"스타일 2"/"스타일 3"으로 정상 표시되는 것 확인. `npx tsc --noEmit` + `npm run build` 둘 다 통과.

**12.16단계 (완료, 별도 세션 — 필드 맵 확장: 카메라 스크롤 + 스폰 구역 랜덤화)**: "사냥터가 좁고 단조롭다"는 피드백 반영. FieldScene(TownScene은 이번 범위 밖, 요청이 명시적으로 "필드 맵"이었음)의 월드를 뷰포트(800x600)의 2배(가로세로 각 2배 = 면적 4배, 1600x1200)로 키우고 카메라가 플레이어를 따라 스크롤하게 했다.
- **월드 확장 + 카메라 스크롤**: `FieldScene.ts`에 `FIELD_WORLD_WIDTH/HEIGHT`(1600x1200) 신규 — `GAME_WIDTH/HEIGHT`(뷰포트, 800x600)는 그대로 두고 FieldScene 전용 상수로 분리했다(GAME_WIDTH/HEIGHT를 직접 키우면 TownScene/BattleScene의 하드코딩된 UI/포탈 좌표가 전부 깨진다 — config.ts의 Scale.FIT 설명과 동일 이유). `physics.world.setBounds()`/`cameras.main.setBounds()`를 새 상수로, `cameras.main.startFollow(player.sprite, true, 0.1, 0.1)`(살짝 lerp를 줘 방향 전환 시 카메라가 뚝뚝 끊기지 않게)로 추적 시작. 화면에 고정돼야 하는 HUD 텍스트(좌상단 조작 안내, 상단 미니몹 콤보 표시)는 `setScrollFactor(0)`으로 뷰포트에 고정, 몬스터 머리 위 강제조우 안내처럼 월드 좌표를 따라가야 하는 텍스트는 기본 scrollFactor(1) 유지. 중급/고급 사냥터의 원경 배경 이미지(12.12단계)도 `setScrollFactor(0)`으로 바꿔 카메라가 스크롤해도 항상 뷰포트 전체를 채우도록 함(패럴랙스는 여전히 미착수, 아래 참고). 플레이어 스폰/마을 복귀 포탈/오래된 숲 포탈 좌표를 새 월드 크기에 맞춰 재배치(기존 800x600 기준 좌표를 그대로 2배해 상대적 위치 유지).
- **타일 밀도 구역화**: 월드가 4배 커지면서 기존 "칸마다 %19/23 노이즈"만으로는 화면 전체가 같은 밀도로 반복돼 격자 반복처럼 보였다 — `buildFieldMapData()`를 12타일(384px) 단위 매크로 구역으로 나눠 구역별로 sparse(40%)/normal(40%)/dense(20%)를 결정적 해시로 배정하고 구역 안에서만 노이즈 임계값을 다르게 적용(여전히 완전 랜덤이 아니라 고정 패턴, 재현 가능). 빈 공간과 밀집 구역이 실제로 섞여 보이도록 개선.
- **몬스터 스폰 구역화**: `types/map.ts`의 `MapSpawnPoint`에 `spawnZoneWidth`/`spawnZoneHeight`(선택 필드) 추가 — 있으면 x,y를 "그 사각형의 중심"으로 재해석해 `MonsterSpawner.ts`가 매 스폰(최초 스폰 포함, 리스폰도 동일)마다 그 안의 랜덤 좌표를 고른다. 없으면(구형 데이터) 기존처럼 고정 좌표 그대로 — 스키마 하위 호환.
- **리스폰 간격 지터**: `MonsterSpawner.ts`에 `RESPAWN_JITTER_RATIO=0.25` 신규 — 기본 8000ms에 ±25% 랜덤(`Phaser.Math.FloatBetween`)을 곱해 여러 스폰 포인트가 항상 같은 박자로 동시에 리팝되는 단조로움을 줄임.
- **스폰 개수 확장**: `scripts/seedMap.ts`를 12개 구역(네임드 4+커먼 4+미니 4) 좌표로 전면 재작성 — 플레이어 스폰(월드 정중앙)과 마을 복귀 포탈·오래된 숲 포탈 세 지점에서 전부 150px 이상 이격되도록 배치. beginner/intermediate/advanced-field는 기존 2+2+2(6개)→4+4+4(12개, 2배)로, grayscale-field는 1+1+1(3개)→2+2+2(6개, 2배)로 늘렸다. **"비례해서 늘려달라"는 요청을 면적 배수(4배)가 아니라 가로세로 확장 배수(2배)로 해석한 판단 콜** — 순수 면적(4배) 그대로 늘리면 과밀/성능 부담이 커질 수 있어 절충했다(플레이해보며 추가 조정 여지 있음). 신규 스폰 자리는 새 아트 제작 없이 같은 몬스터 종을 다른 구역에 하나 더 배치하는 방식(예: 네임드 2종 각각 2곳씩 = 4자리).
- **검증**: Browser pane 프레임 컴포지팅이 비활성인 환경이라(8단계 이후 반복된 패턴) `window.__debugGame`으로 씬 상태를 직접 조회 — (1) `physics.world.bounds`/`cameras.main` 모두 1600x1200으로 정확히 설정됨, 플레이어가 월드 정중앙(800,600)에 스폰되고 카메라 scrollX/Y가 정확히 그 중심 기준으로 계산됨(400,300 = 800-400, 600-300) 확인. (2) `cam.centerOn()`으로 월드 네 모서리를 직접 확인해 카메라가 경계를 벗어나지 않고 정확히 클램프됨(좌상단→(0,0), 우하단→(800,600)=world-viewport) 확인. (3) 몬스터 12개가 각각 지정된 구역 범위 안의 랜덤 좌표에 스폰된 것을 좌표 대조로 확인(예: 네임드존1 중심(290,230) 폭280x220 → 실제 스폰(230,272), 모두 존 범위 안). (4) `spawner.defeat()` 호출 후 예약된 `delayedCall`의 실제 delay 값이 9258ms로(기준 8000ms의 +15.7%) 정확히 지터 범위 안에서 랜덤화됨을 `scene.time._active`/`_pendingInsertion` 직접 조회로 확인. (5) 전투력비 강제 조우(ratio<0.7) 시 `handleContact→startBattle`이 정상적으로 BattleScene을 실행하는 것과, 강제 조우(F키) 대상 탐지(`findNearestMonsterInRange`)가 사거리 안 네임드를 정확히 찾아내는 것을 각각 확인 — 기존 조우/강제조우 로직에 회귀 없음. (6) intermediate-field로 전환해도 동일하게 world 1600x1200 + 몬스터 12개(4+4+4) + 기존 정식 타일셋/원경(12.12단계)이 함께 정상 동작함을 확인. 성능은 정밀 프로파일링 도구가 이 환경에 없어 정량 측정은 못 했으나, 타일 수(50x38=1900, 단일 타일셋 draw call)와 몬스터 수(최대 12, 기존 6의 2배) 모두 2D 캔버스 렌더링 기준으로 무리 없는 규모라 판단(에러/경고 없이 정상 동작 확인). `npx tsc --noEmit` + `npm run build` 둘 다 통과, `npm run seed:map` 재시딩 완료(beginner 12/intermediate 12/grayscale 6/advanced 12). 검증에 쓴 디버그 훅(`window.__debugGame`)은 확인 후 제거.
- **다음 단계로 남김**: 원경 패럴랙스 스크롤(12.12단계부터 미착수 — 이번에도 고정 배경 유지, 카메라 스크롤이 생긴 지금은 오히려 패럴랙스 도입 시 체감 효과가 더 커질 것), 스폰 구역/개수 실플레이 밸런스 튜닝(이번 배치는 좌표 계산 기반 추정치), TownScene은 이번 확장 범위 밖(여전히 800x600 고정, 요청 범위 그대로 필드만 확장).

**12.17단계 (완료, 별도 세션 — 캐릭터 슬롯 구조 개편 1단계: 트랙별 진행도 스키마 + 마이그레이션 + 생성/전환 UI)**: 트랙(absoluteBeginner/standard/writing)이 3개뿐이고 슬롯도 최대 3개라 "슬롯:트랙 1:1"로 묶는 구조 개편. 이번 세션은 스키마+마이그레이션+캐릭터 생성/전환 화면까지만 — 전투/자모/장비 등 개별 API를 실제로 이 문서로 전환하는 작업은 다음 세션(아래 "다음 단계" 참고).

- **범위 판단(요청 문구와 실제 구현의 차이, 명시적으로 알림)**: 요청 원문은 트랙 진행도 예시에 `jamoInventory`/`inkDroplets`도 나열했지만, 실제 스키마 조사 결과 그 둘은 `users/{uid}` **루트 필드가 아니라** 별도 서브컬렉션(`users/{uid}/jamoInventory/{tier}_{jamo}`, `users/{uid}/inkDroplets/{tier}`, 항목별 개별 문서 — 자모 인벤토리는 티어당 최대 수십 개)이다. `equippedItems`(장착 4슬롯 맵)처럼 문서 하나의 필드로 옮길 수 있는 게 아니라, 옮기려면 그 서브컬렉션을 읽고 쓰는 모든 API(`jamo/*`, `quickBattle/answer`, `miniMonster/kill`, `battle/result` 등)를 전부 함께 바꿔야 하는 작업이라 — 이번 세션 범위("개별 API 전환은 다음 세션")와 정면으로 충돌한다. 그래서 이번 세션은 **`users/{uid}` 루트에 실제로 있던 스칼라/맵 필드만** `trackProgress/{track}`로 옮겼고, `jamoInventory`/`inkDroplets`(+ 마찬가지로 서브컬렉션인 장비 인벤토리 `inventory`, SRS 진행도 `vocabProgress`)는 다음 세션(API 전환)에서 그 서브컬렉션을 읽는 API를 바꾸는 시점에 함께 `trackProgress/{track}/jamoInventory/...` 형태로 이전하기로 결정 — 지금 옮겨봐야 어떤 API도 새 위치를 안 봐서 그냥 죽은 복제본만 남는다.
- **스키마**: `src/types/trackProgress.ts` 신규 — `TrackProgressDoc`(level/exp/gold/baseStats/traits/traitPoints/skillPoints/learnedSkills/combatPower/equippedItems/completedWordChallengeIds/wordsCreatedCount, 기존 `UserDoc`에서 그대로 가져온 필드들)+`createDefaultTrackProgressDoc()`(기존 `createDefaultUserDoc()`과 값 동일)+`extractTrackProgressFromUserDoc()`(마이그레이션 전용). `settings`/`nickname`/`activeCharacterId`/`discriminator`/`hasSeenIntro`/`track`은 "계정 전체에 걸친 설정/신원"이라 옮기지 않고 `users/{uid}` 루트에 그대로 둔다. **`UserDoc` 타입 자체와 Firestore 루트 문서의 기존 필드는 이번에 손대지 않음**(삭제 안 함, 요청대로 "우선 남겨두고 다음 세션에서 제거 검토") — 개별 API가 여전히 루트를 읽고 쓰기 때문에 지금 지우면 게임이 즉시 깨진다.
- **`CharacterDoc.track` 신규**(`src/types/character.ts`): 이 캐릭터가 묶인 트랙. `getCharacterTrack()` 헬퍼가 마이그레이션 이전 문서(필드 없음) 대비 `"standard"`로 폴백.
- **슬롯 규칙 구현(캐릭터 개수로 판별, "슬롯 인덱스"가 아니라 "몇 번째로 만드는 캐릭터인가")**: `/api/character/create`가 트랜잭션 안에서 계정의 기존 캐릭터 수를 본다 — **0개(계정의 첫 캐릭터)면 클라이언트가 보낸 track을 무시하고 무조건 `users/{uid}.track`(학번 배정 트랙, 없으면 기본값 standard)으로 강제 지정**, **1개 이상이면 클라이언트가 보낸 track이 필수**이고 이미 계정의 다른 캐릭터가 쓰는 트랙이면(`existingSnap.docs`에서 수집한 usedTracks) 거부(`TRACK_ALREADY_USED`). 트랙 자체는 계정 생성 훨씬 이전부터 있던 `users/{uid}.track` 값 하나뿐이라 "슬롯1"이라는 위치 개념을 별도로 저장할 필요가 없었다 — 캐릭터를 삭제하고 다시 첫 캐릭터를 만들어도 항상 같은 트랙으로 돌아오므로 "이후 트랙 변경 불가" 요구사항이 자연히 성립한다. `trackProgress/{track}` 문서가 계정에 아직 없으면(그 트랙을 처음 쓰는 경우) 같은 트랜잭션 안에서 기본값으로 생성해둔다(Firestore 트랜잭션은 모든 읽기가 모든 쓰기보다 먼저 끝나야 해서, track을 결정하는 데 필요한 읽기 두 개(캐릭터 목록/유저 문서)와 trackProgress 존재 확인 읽기까지 전부 마친 뒤에야 문서 쓰기를 시작하도록 순서를 맞췄다).
- **`/api/character/select` 셀프힐링**: 캐릭터 전환 시 대상 트랙의 `trackProgress` 문서가 없으면(마이그레이션 이전 캐릭터의 track이 폴백값으로 처리된 경우 등 예외 상황 대비) 기본값으로 생성 — 다음 세션에서 게임플레이가 이 문서를 읽기 시작했을 때 문서가 없어서 깨지는 일이 없도록 하는 안전장치. 지금은 이 문서를 실제로 읽는 화면이 없어 정상 경로에서는 트리거될 일이 거의 없음.
- **마이그레이션**(`scripts/migrateToTrackProgress.ts`, `npm run migrate:trackProgress`, 재실행해도 안전 — 이미 있으면 건너뜀): 유저마다 `users/{uid}` 루트를 `normalizeUserDoc()`으로 정규화한 뒤 `users/{uid}.track` 값을 문서 ID로 `trackProgress/{track}`를 생성, 계정의 기존 모든 캐릭터 문서에 `track` 필드가 없으면 같은 값으로 백필. **레거시 다중 캐릭터 계정의 알려진 상태**: 마이그레이션 이전엔 트랙이 계정당 하나뿐이었으므로, 이미 캐릭터를 2~3개 만들어둔 계정은 마이그레이션 후 그 캐릭터들이 전부 같은 track 값을 갖게 된다(예: 3개 다 standard) — "같은 트랙 중복 생성 금지"는 이 시점부터 새로 만드는 캐릭터에만 적용되는 전진 적용 규칙이고, 기존 캐릭터들을 억지로 재배정하지 않는다(임의로 손대는 게 더 위험). 실행 결과: 유저 28명 전원 `trackProgress` 생성, 캐릭터 28개 track 백필(전부 기존 문서라 처음 실행이라 스킵 0건).
- **`/characters` 생성 화면**: 계정의 첫 캐릭터(기존 캐릭터 0개)면 트랙 선택 UI 자체를 숨기고 "OO 트랙으로 자동 배정됩니다(계정에 배정된 트랙, 변경 불가)" 안내만 표시, 그 외엔 아직 안 쓴 트랙만 버튼으로 제시(`TRACKS.filter(t => !usedTracks.includes(t))`). 슬롯 카드에도 트랙 배지("표준 트랙" 등) 추가. `TRACK_LABELS`/`TRACKS`를 `admin/roster/page.tsx`에 있던 로컬 상수에서 `src/types/user.ts`로 중앙화(이번 세션에서 세 번째 소비처가 생겨 중복이 실제로 드러났음) — 겸사겸사 `writing` 라벨을 "쓰기 (준비 중)"에서 "글쓰기"로 정정(12.9단계에 이미 구현 완료됐는데 라벨만 미착수 취급으로 남아있던 사소한 오기).
- **검증됨**: 기존 테스트 계정("이메일계정", 캐릭터 1개 `standard`)으로 브라우저에서 실제 왕복 확인 — 2번째 슬롯 생성 폼에 "왕초보"/"글쓰기" 두 버튼만 노출(표준 정상 제외) → "왕초보" 선택+생성 → `/api/character/create` 200, Admin SDK로 새 캐릭터 문서에 `track:"absoluteBeginner"` 기록과 `trackProgress/absoluteBeginner` 신규 문서(기본값) 생성, 기존 `trackProgress/standard`(마이그레이션분) 불변 확인 → 3번째 슬롯을 열어보니 이제 "글쓰기" 하나만 남아있는 것 확인(두 트랙 다 정상 제외) → 기존 캐릭터로 "선택" 클릭 시 `/api/character/select` 200 + `/play` 정상 진입(셀프힐링 경로도 에러 없이 통과) 확인. `npx tsc --noEmit` + `npm run build`(ESLint 포함) 둘 다 통과, `firebase deploy --only firestore:rules` 배포 완료. 검증에 쓴 임시 조회 스크립트(`scripts/_tmp_verifyTrackProgress.ts`)는 확인 후 삭제.
- **다음 단계(2단계 — API 전환, 이번 세션 범위 아님)**: 전투(`/api/battle/result`)/자모(`jamo/*`, `quickBattle/answer`, `miniMonster/kill`)/장비(`equip-item`)/특성·스킬(`allocate-trait`, `allocate-skill`) 등 개별 API가 `users/{uid}` 루트 대신 `users/{uid}/trackProgress/{활성 캐릭터의 track}`을 읽고 쓰도록 전환. `/play/page.tsx`의 데이터 로딩(현재 `loadedUserDoc.level`/`traits`/`equippedItems` 등 루트를 그대로 읽어 registry에 심음)도 함께 활성 캐릭터의 트랙 기준으로 바꿔야 한다 — **지금은 일부러 안 바꿈**: 게임플레이 API는 여전히 루트에 쓰는데 `/play`만 먼저 trackProgress를 읽게 하면 "전투에서 이긴 골드가 반영 안 되는 것처럼 보이는" 실제 회귀가 생기기 때문에, 읽기/쓰기 위치는 반드시 API 전환과 `/play` 전환을 **같은 세션에서 함께** 처리해야 한다. 그 시점에 `jamoInventory`/`inkDroplets`/`inventory`/`vocabProgress` 서브컬렉션의 트랙별 이전도 같이 다루고, 전환이 끝나 루트 필드가 더 이상 안 쓰이는 게 확인되면 `UserDoc`에서 진행도 필드 제거 및 루트 문서 정리도 검토.

**12.18단계 (완료, 별도 세션 — 아이디/비밀번호 로그인 + 캐릭터 초상 HUD)**: 두 가지 독립 기능.

- **아이디/비밀번호 로그인**: Firebase Auth 이메일/비밀번호 인증을 그대로 쓰되 사용자에게는 "아이디"로만 보이게 감쌌다. `src/lib/username.ts` 신규 — `USERNAME_REGEX = /^[a-z0-9]{4,20}$/`(영문 소문자+숫자 4~20자), **합성 이메일 도메인은 `mal-moon.local`로 확정**(가입 시 `${아이디}@mal-moon.local`로 `createUserWithEmailAndPassword` 호출) — 실제 존재하지 않는 도메인이라 이 계정들은 이메일 발송 기반 기능(비밀번호 재설정 등)을 못 쓴다는 뜻, 알려진 한계로 아래 "미착수"에 남김.
  - **중복 확인**: `POST /api/auth/check-username`(인증 불필요, `usernames/{아이디}` 존재 여부만 반환) — 가입 폼이 아이디를 입력하는 동안 400ms 디바운스로 호출해 "사용 가능/이미 사용 중" 실시간 표시.
  - **가입 순서**: (1) 클라이언트가 합성 이메일로 `createUserWithEmailAndPassword` 먼저 호출 → 이 시점에 Firebase Auth의 이메일 유일성이 사실상 아이디 중복을 걸러준다(같은 아이디 → 같은 합성 이메일 → 두 번째 시도는 그 자체로 `auth/email-already-in-use` 실패). (2) 성공하면 `POST /api/auth/signup-username`이 트랜잭션으로 `usernames/{아이디}` 존재를 재확인 후 생성 + `users/{uid}.username`을 채운다 — 요청대로 "동시 가입 경합 방지" 목적의 방어적 재확인, 실제로는 1단계에서 이미 걸러지는 경우가 대부분이라 이 트랜잭션이 `USERNAME_TAKEN`을 던지는 경로는 정상 플로우에서 거의 발생하지 않는다.
  - **로그인**: 아이디+비밀번호 → 클라이언트가 같은 합성 이메일 규칙으로 변환 → `signInWithEmailAndPassword` 그대로 호출(서버 API 불필요).
  - **UI**: `/`(홈)에 기존 "Google로 계속하기"/"이메일로 계속하기"와 나란히 "아이디로 계속하기" 3번째 버튼 추가(기존 두 방식과 완전히 공존, 대체 아님). `mapAuthError()`에 `subject: "이메일" | "아이디"` 파라미터를 추가해 내부적으로 동일한 Firebase Auth 에러 코드를 쓰면서도 사용자에게는 "이메일"이라는 단어가 절대 노출되지 않도록 분리.
  - **스키마**: `UserDoc.username: string | null` 신규(구글/기존 이메일 계정은 계속 null), `firestore.rules`에 `usernames/{username}` 컬렉션 추가(classRoster와 동일 원칙 — 클라이언트 직접 read/write 금지, 전부 API 경유).
- **캐릭터 초상 HUD**: `/play` 진입 중(마을/필드/전투/튜토리얼 전부 공통, React 오버레이라 씬 무관) 좌측 하단에 활성 캐릭터 얼굴을 상시 표시. `src/components/CharacterPortraitHud.tsx` 신규.
  - **표시 방식(요청의 "가능하면 얼굴만 크롭" 조건 충족)**: 전용 얼굴 크롭 이미지 자산은 없다(모든 캐릭터 스프라이트가 전신). 새 이미지 파이프라인을 만드는 대신, 이미 헤어/눈 정렬 비율까지 정확한 `CharacterLayeredPreview`(`/characters` 화면과 동일 컴포넌트)를 크게(220px) 렌더링한 뒤 56px 원형 창(`overflow:hidden`)으로 얼굴 부분만 보이게 CSS로 잘라내는 방식을 택했다 — `characterLayers.ts`의 `EYE_CENTER_Y_RATIO` 상수로 눈 중심 좌표를 역산해 원형 창 정중앙에 오도록 `marginTop` 오프셋을 계산(하드코딩 아님, 상수가 바뀌면 자동으로 같이 맞음). 전신 축소보다 훨씬 "초상"에 가깝고 신규 아트 작업이 전혀 필요 없다.
  - **표시/숨김**: GamePanels(I/E/T/K/자모/설정)·컷신·명예의전당·NPC대화·자모비 인사말·일필휘지전이 전부 공유하는 단일 registry 키 `uiPanelOpen`을 구독(Player.ts의 `changedata-equippedTitleRarity` 구독과 동일 패턴) — 어떤 오버레이가 열려도 자동으로 숨겨져서 "패널이 열려있지 않을 때"만 보인다는 요구사항을 새 상태 없이 만족.
  - **레벨 표시(트랙별 진행도 분리 반영, 중요한 트레이드오프)**: `userDoc.level`(계정 루트, 트랙 무관 단일 값) 대신 활성 캐릭터가 묶인 트랙의 `trackProgress/{track}` 문서에서 읽은 레벨을 쓴다(`/play/page.tsx`가 로딩 시 `getCharacterTrack(characterData)`로 문서를 조회해 `activeTrackLevel` state로 보관). 요청대로 구현했지만 **알려진 한계**: 12.17단계가 스키마만 만들어뒀을 뿐 전투 등 개별 게임플레이 API는 여전히 `users/{uid}` 루트만 갱신하는 과도기라(다음 세션 "API 전환" 전), `trackProgress`의 레벨은 트랙 생성/마이그레이션 시점 스냅샷에서 멈춰있고 실제 전투 승리로는 갱신되지 않는다 — 다중 트랙 계정에서 비-기본 트랙 캐릭터로 플레이하면 이 숫자가 실제 진행과 무관하게 고정돼 보일 수 있다. 그럼에도 이 방식을 택한 이유는 (1) 요청이 명시적으로 "트랙별 진행도가 적용된 상태라면 활성 트랙의 레벨을 참조"를 요구했고 (2) API 전환이 끝나면 이 HUD는 코드 변경 없이 자동으로 라이브 값을 보여주게 되어 있어(이미 정확한 위치를 보고 있으므로) 다음 세션에서 되돌릴 작업이 없다는 점 — `userDoc.level`을 계속 썼다면 당장은 더 정확해 보이지만 API 전환 후 다시 바꿔야 했을 것이다.
  - 닉네임/레벨을 초상 옆에 작게 표시, 기존 좌상단 힌트바/우상단 설정 톱니와 겹치지 않는 좌측 하단(`left:16, bottom:16`)에 배치.
- **검증됨**: 브라우저에서 로그아웃 후 "아이디로 계속하기" → 회원가입 모드에서 아이디 입력 중 실시간으로 "사용 가능한 아이디입니다." 표시(디바운스 확인) → 가입 성공(`/api/auth/signup-username` 200) → Admin SDK로 `usernames/testuser123.uid`, `users/{uid}.username`, Firebase Auth의 실제 `email`이 각각 `testuser123@mal-moon.local`로 정확히 기록된 것을 직접 대조 확인. 캐릭터 생성(슬롯1, 트랙 자동 배정 재확인) → `/play` 진입 → 컷신 스킵 → TownScene에서 자모비 자동 인사말이 뜨는 동안 초상 HUD가 안 보이다가(`uiPanelOpen:true` 직접 조회로 확인) 대사를 닫자 즉시 나타나는 것(`uiPanelOpen:false`), 닉네임 "초상테스트"/"Lv.1"이 정확히 표시되는 것, DOM에서 `position:fixed; left:16px; bottom:16px; border-radius:999px`로 정확한 위치에 렌더링되는 것, `I` 키로 인벤토리 패널을 열면 다시 숨겨지고 `Escape`로 닫으면 재등장하는 것까지 전부 확인. 검증에 쓴 임시 디버그 훅(`window.__debugGame`)과 스크립트(`scripts/_tmp_verifyUsername.ts`)는 확인 후 제거. `npx tsc --noEmit` + `npm run build`(ESLint 포함) 둘 다 통과, `firebase deploy --only firestore:rules` 배포 완료.
- **미착수**: 아이디 계정 비밀번호 분실 시 자가 재설정 불가(합성 이메일이 실존 도메인이 아니라 이메일 발송 기반 재설정이 원천적으로 안 됨 — 필요해지면 "본인 확인 후 관리자가 재설정" 같은 별도 관리자 도구 검토). ~~초상 HUD의 레벨이 다중 트랙 계정에서 API 전환 전까지 스냅샷에 머무는 문제~~ → 12.19단계에서 API 전환이 완료되어 자동 해소됨(코드 변경 없이 라이브 값으로 전환 확인).

**12.19단계 (완료, 별도 세션 — 캐릭터 슬롯 구조 개편 2단계: 게임플레이 API를 trackProgress로 전환)**: 12.17단계가 스키마(`trackProgress/{track}`)만 만들어두고 실제로는 아무 API도 그 문서를 안 쓰던 과도기를 끝냈다. 전투/자모/장비/특성·스킬 API와 `/play` 페이지 전부가 이제 `users/{uid}` 루트 대신 활성 캐릭터의 트랙이 가리키는 `users/{uid}/trackProgress/{track}`을 읽고 쓴다.

- **`src/lib/activeTrackProgress.ts`(신규) — 공용 진입점**: `resolveActiveTrackContext(tx, adminDb, uid)`가 트랜잭션 안에서 (1)`users/{uid}.activeCharacterId` 확인 → (2)그 캐릭터 문서에서 `getCharacterTrack()`(12.17단계 헬퍼, 필드 없는 구형 문서는 `standard` 폴백)으로 트랙 해석 → (3)`trackProgress/{track}` 문서를 읽어 `normalizeTrackProgressDoc()`으로 정규화, 이 세 단계를 순서대로(각 읽기가 이전 읽기 결과에 의존해 병렬화 불가) 수행한다. 활성 캐릭터가 없으면 `NO_ACTIVE_CHARACTER`를 던지고 각 라우트가 이를 400으로 매핑 — 9개 API 전부 이 헬퍼를 트랜잭션의 첫 단계로 호출하는 동일 패턴으로 통일됐다.
- **전환된 API 9개**: `battle/result`, `jamo/complete-challenge`, `jamo/convert-to-droplet`, `jamo/refine-droplet`, `quickBattle/answer`, `miniMonster/kill`, `character/equip-item`, `character/allocate-trait`, `character/allocate-skill`. 전부 `progress`/`trackProgressRef`를 `resolveActiveTrackContext`에서 받아 그 문서를 최종적으로 `tx.set(trackProgressRef, ..., {merge:true})`로 갱신하는 구조로 재작성.
- **`comboState`는 의도적으로 루트에 남김**: `users/{uid}/comboState/{context}`(quickBattle/miniMonster 콤보 유효성 서버 재검증용, 5초/2초 윈도우)는 사용자가 지정한 4개 서브컬렉션 목록(jamoInventory/inkDroplets/inventory/vocabProgress)에 없었고, 성격상 "진행도"가 아니라 부정행위 방지용 단기 서버 상태라 트랙과 묶일 이유가 없다 — 계속 계정(uid) 단위로 둔다.
- **서브컬렉션 4종 이전**: `jamoInventory`/`inkDroplets`/`inventory`(장비)/`vocabProgress`(SRS)를 각 API가 `trackProgressRef.collection(...)`로 읽고 쓰도록 전환. `scripts/migrateSubcollectionsToTrackProgress.ts`(`npm run migrate:subcollections`, `migrateToTrackProgress.ts`와 동일하게 재실행해도 안전 — 대상에 이미 있으면 건너뜀)가 기존 `users/{uid}/{subcollection}` 문서를 `users/{uid}.track`(이 마이그레이션 이전엔 트랙이 계정당 하나뿐이었으므로, 그 값이 "실제로 플레이해온 유일한 트랙"과 같다)이 가리키는 `trackProgress/{track}` 하위로 복사 — 원본은 안전을 위해 삭제하지 않음. 실행 결과: 13명 유저에서 문서 366개 이전, 0개 건너뜀(첫 실행).
- **`src/lib/leveling.ts` 제네릭화**: `applyExpAndLevel`/`applyExpPenalty`가 `UserDoc` 대신 구조적 타입 `Levelable`(level/exp/baseStats/traitPoints/skillPoints 필드만 요구)에 대해 동작하도록 변경 — `UserDoc`과 `TrackProgressDoc` 둘 다 이 필드들을 같은 이름으로 가지고 있어서 캐스팅 없이 양쪽에서 재사용 가능.
- **`src/lib/leaderboard.ts` 시그니처 분리**: `buildLeaderboardStats(identity, progress)` — `nickname`/`discriminator`(계정 루트 `users/{uid}`)와 `wordsCreatedCount`/`combatPower`/`level`(트랙별 `trackProgress`)이 이제 서로 다른 문서에 있어서, 호출부가 각각 다른 소스에서 읽어 조합해 넘기도록 시그니처를 나눴다.
- **부수적으로 발견해 함께 고친 데이터 유실 버그(`set-nickname`, `signup-username`)**: 두 라우트 모두 기존엔 `tx.set(userRef, {...normalizeUserDoc(기존값), 바뀐필드}, {merge:true})` 패턴 — 트랜잭션으로 루트 문서를 읽어 정규화한 뒤 전체를 다시 펼쳐 쓰고 있었다. 게임플레이 진행도 필드가 루트에서 더 이상 갱신되지 않는 이번 전환 이후에는, 닉네임을 바꾸거나 아이디로 가입할 때마다 이 스프레드가 루트에 남아있던 (이제는 비권위) 진행도 필드를 `normalizeUserDoc()`의 기본값으로 조용히 되돌려 쓸 위험이 있었다(레벨/골드 등이 실제로 안 쓰이니 눈에 안 띄지만, 나중에 그 필드들을 완전히 제거하려는 시도를 방해하는 유령 데이터가 계속 쌓이는 문제). 두 라우트 다 바뀐 필드만 쓰는 `userRef.set({ nickname, discriminator }, {merge:true})`/`userRef.set({ username }, {merge:true})`로 단순화해 근본 해결.
- **`/play/page.tsx` 전환 + 부수 발견한 트랙 판정 버그 3건**: 데이터 로딩에서 `activeTrack = getCharacterTrack(characterData)`(활성 캐릭터의 실제 트랙)를 구해 `users/{uid}/trackProgress/{activeTrack}` 문서와 그 하위 4개 서브컬렉션을 fetch하도록 재작성, `trackProgress` state 하나로 교체(`activeTrackLevel`은 폐기). 이 과정에서 사냥터 맵 선택/단어 챌린지 필터/어휘 문제 필터 3곳이 실제로는 활성 캐릭터의 트랙이 아니라 `loadedUserDoc.track`(계정 루트, 학번 배정 시점의 "주 트랙")을 보고 있었다는 걸 발견 — 다중 트랙 계정의 2번째/3번째 캐릭터로 플레이하면 엉뚱한 사냥터/문제 세트가 나올 뻔한 잠재 버그였다(12.17단계가 캐릭터별 트랙을 도입하면서 이 세 지점을 놓쳤던 것). 셋 다 `activeTrack` 기준으로 수정. 캐릭터 로딩 이전에 실행되는 `writing` 트랙 리다이렉트 판정(계정에 캐릭터가 아예 없을 수도 있는 시점)만 원래대로 `loadedUserDoc.track`을 그대로 씀 — 이 지점은 활성 캐릭터가 없어도 동작해야 해서 계정 루트 값이 맞다.
- **`GamePanels`+`StatsPanel`/`SkillsPanel`/`EquipmentPanel`/`JamoPanel`**: `userDoc`/`onUserDocChange` prop을 `trackProgress`/`onTrackProgressChange`로 교체(설정 전용인 `SettingsPanel`/`InventoryPanel`은 변경 없음). `handleTrackProgressChange`(신규, `/play/page.tsx`)가 예전 `handleUserDocChange`가 하던 registry 동기화(traits/learnedSkills/combatPower/level → Phaser registry) 로직을 그대로 이어받고, `handleUserDocChange`는 설정(bgm/sfx 볼륨 등)만 다루는 원래 목적으로 축소됐다.
- **`firestore.rules`**: `trackProgress/{track}` 블록 안에 `vocabProgress`/`inventory`/`jamoInventory`/`inkDroplets` 하위 규칙(본인 읽기만, 쓰기는 전부 Admin SDK 경유) 신규 추가, 루트의 기존 동명 서브컬렉션 규칙은 이제 죽었지만 무해한 레거시 경로로 남겨두고 주석만 갱신. `firebase deploy --only firestore:rules` 배포 완료.
- **검증**: Admin SDK로 커스텀 토큰을 만들려 했으나 이 환경(ADC)엔 `signBlob` 권한이 없어 실패(`getaddrinfo ENOTFOUND metadata`) — 대신 다중 트랙 테스트 계정(`malmoon.test1@example.com`, uid `GeJC4vGAypaTO8V2k2X3jisXvc93`, 캐릭터 "이메일캐릭"=standard/"왕초보캐릭"=absoluteBeginner)의 비밀번호를 Admin SDK `updateUser()`로 임시 지정한 뒤 Identity Toolkit REST(`signInWithPassword`)로 진짜 idToken을 발급받아, 로컬 서버의 실제 API 라우트를 HTTP로 직접 호출하는 방식으로 종단 검증했다(모의 없이 실제 트랜잭션 코드 경로 그대로 실행).
  - `activeCharacterId`를 standard로 설정 후 `/api/battle/result`(win) 호출 → `trackProgress/standard`만 exp/gold 반영, `trackProgress/absoluteBeginner`는 무변화(0,0) 확인. 이어서 `activeCharacterId`를 absoluteBeginner로 전환 후 같은 API 재호출 → `absoluteBeginner`만 갱신되고, `standard`는 직전 값(15,12)에서 정확히 그대로 유지(중복 반영 없음) 확인.
  - `absoluteBeginner` 활성 상태로 `/api/character/allocate-trait`(luck) 호출 → `absoluteBeginner.traits.luck`만 1 증가, `standard.traits`는 전부 0으로 무변화 확인.
  - `trackProgress/absoluteBeginner/jamoInventory`에 "모자"(그레이스케일 자모 ㅁㅗㅈㅏ) 완성 재료를 직접 지급 후 `/api/jamo/complete-challenge` 호출 → 정확히 그 서브컬렉션 문서들만 3→2로 차감, `trackProgress/standard/jamoInventory`엔 동일 문서ID 자체가 존재하지 않음(완전 격리) 확인.
  - `activeCharacterId`를 standard로 되돌리고 `trackProgress/standard/inventory`에 장비 하나를 직접 지급 후 `/api/character/equip-item` 호출 → `standard.equippedItems`만 반영, `absoluteBeginner.equippedItems`는 무변화 확인.
  - HUD 라이브 갱신은 실제 로그인(방금 지정한 임시 비밀번호로 브라우저에서 "이메일로 계속하기") 후 `/play`에서 `absoluteBeginner` 캐릭터로 진입해 확인 — 자모비 자동 인사말을 닫자 초상 HUD가 "왕초보캐릭 / Lv.1"로 표시되는 것을 먼저 확인한 뒤, 임시 디버그 훅(`window.__debugGame`, `/play/page.tsx`에 검증 목적으로 잠깐 추가했다가 확인 후 제거)으로 BattleScene이 실제로 쏘는 것과 동일한 `user-summary-updated` 이벤트(`{level:3, ...}`)를 발생시켜 HUD가 새로고침 없이 즉시 "Lv.3"로 바뀌는 것을 확인 — 12.18단계가 남겨둔 "API 전환 전까지 스냅샷에 고정" 한계가 실제로 해소됐음을 재현 확인.
  - 이 과정에서 만든 임시 스크립트(`scripts/_tmp_verifyTrackProgressApi.ts` 등)와 `/play/page.tsx`의 임시 디버그 훅은 확인 후 전부 삭제/원복, `npx tsc --noEmit` 재통과 확인. 검증에 쓴 계정 비밀번호 변경/트랜잭션 결과(exp·gold 증가, "모자" 완료 기록, 장비 장착 등)는 되돌리지 않음 — CLAUDE.md에 이미 기록된 관례(테스트 계정은 디스포저블 픽스처로 처분)를 그대로 따름.
- **정리(UserDoc 루트 진행도 필드 제거 여부) — 보류로 결정**: 사용자가 명시적으로 "당장 지우지 않아도 됨 — 안전이 더 중요합니다"라고 지정했고, 실제로 지금 시점엔 안전하게 지울 수 있다고 단정하기 이르다 — 이번 세션은 신규 코드 경로만 trackProgress를 보도록 바꿨을 뿐 `UserDoc` 타입과 Firestore 루트 문서의 기존 필드(level/exp/gold/baseStats/traits 등)는 전혀 건드리지 않았다. 제거를 다음 세션으로 미루는 이유: (1) 이번 마이그레이션·전환이 실제 운영 트래픽에서 며칠 이상 안정적으로 검증된 뒤에 지우는 게 더 안전하고, (2) 루트 필드를 제거하면 `normalizeUserDoc()`/`createDefaultUserDoc()`과 그걸 소비하는 다른 코드(예: 관리자 화면, 향후 통계)에 회귀가 없는지 별도로 훑어야 하는데 이번 세션 범위(API 전환)와는 결이 다른 작업이라 섞지 않는 게 낫다. 결론: **이번 세션에서는 삭제하지 않음** — 다음에 "루트 필드 완전 제거"를 명시적으로 요청받으면 그때 별도 세션으로 진행.
- `npx tsc --noEmit` + `npm run build`(ESLint 포함) 둘 다 통과, `firebase deploy --only firestore:rules` 배포 완료.

**13단계 (완료, 별도 세션 — 대형 붓 무기 등급별 완성 이미지 실제 연동)**: CLAUDE.md "무기 컨셉: 대형 붓" 섹션에 등급별 디테일 표만 정의돼 있고, 4단계 결정사항대로 실제 붓 이미지가 없어 회전 트윈+베지어 궤적으로만 대체돼 있던 것을 `data/raw-assets/weapon/`의 완성 이미지 4종으로 교체.
- **인제스트**: `scripts/ingestWeaponAssets.ts`(`npm run ingest-weapon-assets`, 신규) — `ingestMonsterVariantAssets.ts`와 동일한 마젠타 소프트키 로직 재사용(실측 결과 4장 전부 `magenta-keyed`), `MAX_DIMENSION=200`(BattleScene 플레이어 아바타 150px보다 작게 손에 든 크기로 표시돼야 해서 커먼몹 256px보다 낮춤). 출력: `public/assets/weapons/brush_{common|rare|epic|legendary}.png`(18~43KB, 총 100KB 내외 — 배포 용량 영향 미미).
- **`EquipmentRarity`에 `legendary` 추가**(`src/types/equipment.ts`): 기존 3단계(common/rare/epic)만 있던 등급 타입에 CLAUDE.md 무기 표의 4번째 등급을 추가, `EQUIPMENT_RARITY_COLORS`에 `legendary: 0xffd700`(금색) 추가 — `Record<EquipmentRarity, number>` 타입이라 누락 시 컴파일 에러로 강제됨(칭호 글로우 등 기존 소비처 회귀 없이 자동 적용).
- **`src/lib/weaponVisuals.ts`(신규)**: 무기는 슬롯에 아이템이 몇 개든 "등급이 곧 시각 정체성"이라(CLAUDE.md 표가 등급별로만 디테일을 나눔), `EquipmentDoc`에 개별 `icon` 필드를 추가하는 대신 `WEAPON_RARITY_VISUALS: Record<EquipmentRarity, {iconUrl, inkColor, sparkColors, sparkCountMultiplier}>` 순수 lookup 하나로 뒀다 — React 패널과 Phaser BattleScene이 이 표 하나만 공유. 색상은 CLAUDE.md 표의 "먹물 색상" 칸을 그대로 코드화(커먼=흐린 회색, 레어=진한 먹색, 에픽=푸른빛, 레전더리=금빛+보라 힌트로 무지개빛 암시).
- **`seedEquipment.ts` 갱신**: 기존 `weapon_wood_sword`("목검")/`weapon_iron_sword`("철검")는 세계관(대형 붓)과 안 맞는 "검" 테마 placeholder였던 것을 발견 — 문서 ID는 기존 인벤토리/장착 참조를 깨지 않도록 그대로 두고 `name`만 "소박한 나무 붓"/"옻칠된 검은 붓"으로 교체(CLAUDE.md 표의 "붓대 재질" 칸 기준). `weapon_epic_brush`("자개 장식 붓", attack+10)/`weapon_legendary_brush`("옥금 장식 대형붓", attack+16) 신규 추가 — 기존 common(3)/rare(6) 스케일을 자연스럽게 이어감. `npm run seed:equipment` 재실행(10개 문서).
- **InventoryPanel/EquipmentPanel 아이콘**: 무기 슬롯 아이템에 한해 `WEAPON_RARITY_VISUALS[rarity].iconUrl`을 28~64px `<img imageRendering:"pixelated">`로 표시(인벤토리 목록/상세, 장비창 슬롯 요약/후보 목록 4곳). `RARITY_LABELS`(InventoryPanel)에 `legendary: "레전더리"` 추가.
- **`play/page.tsx`**: `equippedWeaponRarity`(신규, `equippedTitleRarity`와 동일한 useMemo+registry.set 패턴)를 활성 트랙의 `trackProgress.equippedItems.weapon` 기준으로 계산해 `registry.set("equippedWeaponRarity", ...)`로 BattleScene에 흘려보낸다.
- **BattleScene**: 신규 `preload()`(그동안 없었음 — FieldScene의 preload가 로드해둔 텍스처를 전역 텍스처 매니저에서 재사용하는 구조였는데, 무기 이미지는 FieldScene이 모르는 전투 전용 자산이라 BattleScene 자신이 로드하도록 추가, `scene.launch()`로 매 전투마다 새로 부트되므로 exists 체크로 중복 로드만 방지) 4종 전부 로드. `create()`가 `registry.get("equippedWeaponRarity")`를 읽어 `weaponRarity`(미장착 시 `"common"` 폴백 — 맨손이 아니라 기본 붓을 든 것으로 취급) 필드에 저장. `spawnBrushSwing()`이 신규 `spawnWeaponSprite()`를 호출해 플레이어 손 위치 근사 좌표에 등급별 붓 이미지를 짧게 회전시켰다가 페이드아웃(매 공격마다 새로 생성 후 destroy — 상시 유지 안 함), 기존 궤적(먹물 곡선)의 비크리티컬 색상도 `WEAPON_RARITY_VISUALS[rarity].inkColor`로 교체(크리티컬 강조색은 기존 금색 유지 — "크리티컬 = 항상 화려한 한 방" 신호를 등급과 무관하게 유지). `spawnHitSparkle()`(타격 반짝이 파티클 버스트)에 `rarity?` 파라미터 추가 — 플레이어가 몬스터를 맞출 때만 `weaponRarity`를 넘겨 색상을 등급 고유색으로 덮어쓰고 개수에 `sparkCountMultiplier`를 곱한다(몬스터에게 맞을 때는 무기와 무관하므로 rarity 없이 기존 동작 그대로).
- **검증**: 브라우저에서 실제 로그인 → Admin SDK로 테스트 계정에 `weapon_legendary_brush`를 지급 → 인벤토리 패널에서 아이콘 렌더링(`naturalWidth:214`로 실제 로드 확인) 및 "등급: 레전더리" 표시 확인 → 장착 → 장비 패널에 아이콘+"무기: 옥금 장식 대형붓" 반영, 전투력 50→83 확인. 이 환경은 Browser pane 프레임 컴포지팅이 비활성이라(8단계 이후 반복된 패턴) 실제 스크린샷 대신 `window.__debugGame`으로 BattleScene 인스턴스를 직접 얻어(`game.scene.run("BattleScene", {...})` — 전역 SceneManager는 `launch`가 아니라 `run`을 써야 함, `launch`는 씬 내부의 `this.scene`(ScenePlugin) 전용 메서드라는 걸 이번에 확인) 프로토타입 메서드를 monkey-patch하는 방식으로 런타임 값을 직접 검증: `weaponRarity:"legendary"` 정상 반영, 4종 텍스처 전부 `textures.exists()` true, 실제 정답 처리(`handleAnswer`) 트리거 시 `spawnWeaponSprite`가 `brush_legendary` 텍스처의 Image를 생성하고 `spawnHitSparkle`이 `rarity:"legendary"`로 호출되는 것 확인. 파티클 emitter 설정 자체를 가로채 실측 대조 — 레전더리(크리티컬): tint `[0xffd700,0xff9d3d,0xffffff,0xc084fc]` · count 28(=14×2), `weaponRarity`를 `"common"`으로 바꿔 재현: tint `[0xcccccc,0xffffff]` · count 14(=14×1) — "커먼은 회색/적게, 레전더리는 금빛+많게" 요구사항이 정확한 배율로 동작함을 색상표/개수 둘 다 정량 확인. 검증에 쓴 임시 디버그 훅(`window.__debugGame`)과 monkey-patch, Admin SDK로 지급한 테스트 아이템은 확인 후 코드만 원복(테스트 계정 자체의 장착 상태는 기존 세션들과 동일한 관례로 남겨둠). `npx tsc --noEmit` + `npm run build`(ESLint 포함) 둘 다 통과(기존에도 있던 `<img>` 관련 경고만, 에러 없음).
- **범위 밖(보고만)**: BattleScene 궤적 연출은 플레이어 한쪽만 대상 — 몬스터 반격 시 몬스터 쪽에 무기 이미지가 필요한 디자인은 아니라 애초에 대칭 작업이 아님. 장비 상점/가챠가 없어 이 4종을 실제로 획득할 경로는 여전히 없음(3단계 결정사항과 동일한 "UI 검증용 시딩" 한계, 8단계 이후 미착수 목록의 "장비 상점/가챠" 항목 참고).

**14단계 (완료, 별도 세션 — 신규 마을 파일럿: 달빛나루)**: 마을 컨셉 표에 이름만 있던 4개 마을 중 두
번째인 "달빛나루"를 첫마을(TownScene) 패턴을 재사용해 실제로 구축 — "들어가서 NPC와 대화 나눌 수
있는 공간까지만"으로 범위를 명시적으로 제한(사냥터 연결/상점은 미착수). 확립된 재사용 절차는 위
"신규 마을 구축 체크리스트" 섹션에 별도 정리(다음 마을들이 그대로 따를 표준 경로).
- **원화 인제스트**: `data/raw-assets/map/달빛나루.png`(2816x1536)를 sharp `metadata()`로 먼저 확인한
  결과 128px 배수이긴 했지만(2816=128×22, 1536=128×12) 실제로는 첫마을.png 계열과 달리 도크 판자/
  보트/랜턴/암석/성운 배경 조각이 자유 배치된 혼합 레퍼런스 시트였다(균일 그리드 가정이 틀렸던
  경우) — `ingestMapAssets.ts`의 `col*GRID_CELL` 방식을 그대로 못 쓰고, Read 도구로 원화를 직접
  열어 반복 타일링 가능한 "돌바닥+은하수" 구획을 찾은 뒤 작은 크기로 시험 크롭 → Read로 확인 →
  좌표/마진 조정을 4~5회 반복해 정확한 위치를 실측(최종: `left:1253/1463/1655, top:585, size:145`,
  margin을 넉넉히 둬 인접 타일 경계선 침범 방지). 기본(균열 돌바닥)/변형1(별자리 다이아몬드)/변형2
  (금빛 균열) 3종을 32px로 리사이즈해 `town_tiles.png`와 동일한 3x1 스트립으로 합성 —
  `scripts/ingestMoonlitPortAssets.ts`(`npm run ingest-moonlit-port-assets`) 신규,
  `public/assets/tilesets/moonlit_port/moonlit_port_tiles.png` 출력.
- **NPC 원화 없음 확인 후 진행**: 요청에 은가람/달분이 이미지가 "raw-assets에 있다"는 전제가 있었으나
  `data/raw-assets/characters/`, `data/raw-assets/npc/`(첫마을 NPC 3종만 존재) 등을 전부 grep/find로
  확인한 결과 두 캐릭터의 원화는 이 세션 기준 존재하지 않았다 — 없는 걸 있다고 가정해 진행하지 않고,
  `NpcDef`에서 `portraitTextureKey`를 생략해 TownScene의 기존 폴백(없으면 색상 원)을 그대로 활용했다.
  나중에 원화가 들어오면 `ingestTownNpcAssets.ts`와 동일한 패턴으로 처리 후 필드만 채우면 됨(코드
  변경 불필요).
- **`MoonlitPortTownScene.ts`(신규)**: TownScene.ts 구조를 참고하되 범위에 맞게 축소 — 타일맵+
  플레이어+NPC 2종(은가람/달분이)+포탈(달빛나루행/첫마을 복귀)만 있고, 명예의 전당/자모비 상시
  NPC/복장 선물 이벤트/장식 소품은 전부 제외(이번 요청 범위 밖). 전용 BGM 자산이 없어 `town_common`
  재사용. 바닥 타일 스캐터는 FieldScene.buildFieldMapData()와 동일한 결정적 노이즈 공식을 재사용해
  전부 기본 돌바닥 위에 별자리/금빛 문양 타일을 낮은 밀도로 흩뿌림.
- **NPC 대사 — worldbuilding.md 말투 반영**: 은가람(뱃사공, "감수성 풍부한 시인이었으나 꾸밈말 상실,
  팩트만 말함")은 사용자가 예시로 준 "강물이... 참... 하군" 표현을 그대로 대사에 반영(잃어버린
  형용사를 찾다가 포기하고 사실만 말하는 패턴). 달분이(주모, "다정하나 인사말을 잊어 엉뚱한 소리를
  함")는 인사말이 어색하게 뭉개지는 대사로 구성. 두 NPC 모두 마지막 대사에서 "지역 이동"/"휴식 회복"
  기능을 암시만 하고 "아직은 때가 아니다"로 마무리 — 실제 기능 없음을 대사 자체로 자연스럽게 전달
  (미구현 기능이 있는 것처럼 보이지 않도록, 4단계 결정사항 "가짜 언락 방지"와 동일한 원칙).
- **첫마을 포탈 게이팅**: `TownScene.ts`에 "폐허 유적" 포탈과 동일한 패턴(`checkMoonlitPortPortal()`)으로
  신규 포탈 추가 — 좌표 `(700,70)`, 기존 사냥터 입구(400,80)·폐허 유적(720,180) 포탈과 100px 이상
  이격. `registry`의 `mapSpawnPoints`/`currentMapId` 등 사냥터 전용 값은 건드리지 않고
  `this.scene.start("MoonlitPortTownScene")`만 호출(마을↔마을 전환은 필드 데이터와 무관).
- **`maps/moonlit-port` 문서**: `MapDoc` 스키마를 그대로 재사용하되 `spawnPoints: []`(마을이라 몬스터
  없음), `requiredLevel: 15`(12.11단계 Lv10~14 복장 구간 다음 단계로 자연스럽게 이어지는 지점, 요청
  예시 그대로 채택). `play/page.tsx`가 `advancedFieldRequiredLevel`과 완전히 동일한 3단 배선
  패턴(fetch → state → PhaserGame prop → registry.set)으로 `moonlitPortRequiredLevel`을 전달.
- **검증**: 이 환경은 Browser pane 프레임 컴포지팅이 비활성이라 실제 rAF 루프가 자동으로 안 돈다는
  걸 이번에 다시 확인 — `window.__debugGame`으로 얻은 씬의 게이팅 메서드를 직접 호출하면 로직 자체는
  즉시 실행되지만(레벨 미달 시 "아직 갈 수 없습니다 (레벨 15 필요)" 안내 정상 출력 확인),
  `this.scene.start()`로 큐잉된 실제 씬 전환은 `game.loop.step(performance.now())`를 최소 2회 수동
  호출해야만 처리된다는 걸 새로 확인(1회는 이전 씬 종료, 1회 더는 새 씬 부팅) — 이 사실을 "신규 마을
  구축 체크리스트"에 반영해뒀다. 레벨을 registry에서 15로 올린 뒤 포탈 접촉 시 실제로
  `MoonlitPortTownScene`으로 전환되는 것, 타일셋/플레이어가 정상 로드되는 것, 은가람 대사 1~2번째
  줄("어서 오시오...", "강물이... 참... 하군...")과 달분이 대사가 `get_page_text`로 정확히 확인되는
  것(DialoguePanel은 실제 React DOM이라 스크린샷 없이도 검증 가능), 첫마을 복귀 포탈로 다시
  TownScene으로 돌아오는 것까지 전부 확인. 검증에 쓴 임시 디버그 훅(`window.__debugGame`)은 확인 후
  제거. `npx tsc --noEmit` + `npm run build`(ESLint 포함) 둘 다 통과(기존 `<img>` 경고만, 에러 없음).
  `npm run seed:map` 재시딩 완료(5개 맵 문서: beginner/intermediate/grayscale/advanced-field +
  moonlit-port).
- **범위 밖(보고만)**: 달빛나루 전용 BGM(현재 town_common 재사용, `data/raw-assets/bgm/`에도 후보 없음),
  은가람/달분이 실제 초상 원화(원화 도착 시 `ingestTownNpcAssets.ts` 패턴으로 추가 가능), 지역 이동/휴식
  회복 실제 기능(대사로만 암시), 장식 소품(달빛나루 자체가 이미 도크/보트 테마 원화를 갖고 있어 다음에
  추가하기 좋은 후보), 사냥터 연결(worldbuilding.md 챕터2가 "달빛나루 ↔ 오래된 숲"으로 이미 매핑해둔
  상태라 나중에 자연스럽게 이어붙일 수 있음).

**15단계 (완료, 별도 세션 — 학습 리포트/도전 과제/도감 3종 신규 화면)**: 기존 데이터를 읽고
표시하는 화면 위주("핵심 게임플레이 로직은 건드리지 않는다"는 요청 전제)였지만, 실제로는 업적
조건 판정을 기존 API 트랜잭션에 끼워 넣는 작업과 설계 상 정정이 하나 필요했다.

- **도전 과제(업적) 스키마 — 요청 원문과 다르게 트랙 단위로 배치**: 요청은
  `users/{uid}/unlockedAchievements`(계정 단위)였지만 실제로는
  `users/{uid}/trackProgress/{track}/unlockedAchievements/{achievementId}`로 구현했다 — 이번
  요청의 업적 조건(레벨/단어 완성/몬스터 처치)이 전부 12.19단계로 이미 트랙별로 분리 집계되는
  `trackProgress` 값을 기준으로 판정되는데, 잠금해제 기록을 계정 단위에 두면 예를 들어 standard
  트랙에서 레벨 10을 달성해 풀린 업적이 아직 레벨 1인 absoluteBeginner 트랙 화면에도 그대로
  "달성됨"으로 보이는 등, 요청 자체에 명시된 "업적/도감도 활성 캐릭터의 트랙 기준으로 집계"
  요구사항과 정면으로 충돌하기 때문(`src/types/achievement.ts`의 `UnlockedAchievementDoc` 주석
  참고). `achievements/{achievementId}`(카탈로그) 자체는 트랙 무관 공개 컬렉션으로 그대로 뒀다.
- **`monstersDefeatedCount` 신규 필드**(`TrackProgressDoc`) — 네임드(BattleScene 승리)+커먼몹
  (일필휘지전 승리) 처치 누적. **미니몹(먹물 알갱이)은 의도적으로 제외** — 세계관상 "몬스터"가
  아니라 그 파편이고, 클릭 한 번으로 끝나는 순수 파밍 콘텐츠라 카운트에 포함시키면 업적이 클릭
  반복만으로 트리비얼하게 완성돼버린다.
- **도감(defeatedMonsters) 스코프 — 실제 스폰되는 12종만**: `src/lib/bestiary.ts`의
  `MONSTER_BESTIARY`가 네임드 6종+커먼몹 6종만 나열하고, `monster_tier4_jisigui_bulgasari`/
  `monster_tier4_meokmul_bulgasari`(시련의 탑 최종/중간보스)는 **의도적으로 제외**했다 — 시련의
  탑 자체가 아직 어떤 맵에도 구현돼 있지 않아, 포함시키면 영원히 채울 수 없는 도감 칸이 생긴다.
  나중에 시련의 탑을 구현하는 세션에서 두 항목을 추가하면 됨.
- **설계 정정 — 커먼몹 처치 기록을 별도 엔드포인트로 분리**: 처음엔 `/api/quickBattle/answer`
  요청/응답에 `monsterType`을 얹어 그 트랜잭션 안에서 함께 처리하려 했으나, 구현 중 이게
  구조적으로 불가능하다는 걸 확인했다 — `QuickBattlePanel`이 이 요청을 보내는 시점엔 서버가 아직
  데미지를 계산하기 전이라, "이번 답변이 몬스터를 쓰러뜨리는 마지막 타격인지" 클라이언트가 미리
  알 방법이 없다(데미지 자체가 `computeQuickBattleDamage`로 그 응답에서야 확정됨). 클라이언트가
  예측해서 같이 보내는 방식도 검토했으나 반올림 등으로 서버 계산과 어긋나면 카운트가 부정확해질
  위험이 있어 폐기 — 대신 신규 `POST /api/monster/record-defeat`를 만들어, `QuickBattlePanel`이
  데미지 응답을 받아 로컬로 `nextHp<=0`을 확인한 **이후에만** 별도로(fire-and-forget, 전투 종료
  흐름을 기다리게 하지 않음) 호출하도록 분리했다(`src/app/api/monster/record-defeat/route.ts`
  상단 주석에 이 판단 과정을 그대로 남겨둠).
- **처치 기록의 신뢰 모델 — 골드/희귀도 등 실제 재화와 다르게 취급**: `monster/record-defeat`는
  클라이언트가 보낸 `monsterType`의 진위(정말 그 몬스터와 싸우고 있었는지)를 검증하지 않는다 —
  조작해도 얻는 이득이 "도감에 몬스터가 조금 일찍 뜨는 것" 정도뿐이라 실제 재화를 다루는 다른
  API의 "서버 최종 검증" 원칙(CLAUDE.md 코딩 컨벤션)과는 리스크 수준이 다르다고 판단, 다만 표시
  이름(`name`)만큼은 클라이언트 값을 신뢰하지 않고 항상 `BESTIARY_NAME_BY_TYPE`로 서버가 재조회.
- **업적 잠금해제 순간의 멱등성**: `firstWin` 조건은 별도 카운터 없이 "이미 잠금해제된 업적
  집합에 없으면"이라는 일반 판정만으로 자연스럽게 최초 승리에서 정확히 1회만 발동한다
  (`src/lib/achievementUnlock.ts`의 `evaluateNewlyUnlocked`가 매 호출마다 이미 있는 걸 건너뜀).
- **초기 업적 9개 시딩**(`scripts/seedAchievements.ts`, `npm run seed:achievements`): `first_win`
  (첫 승리), `level_3/5/10/15`(레벨 구간 — 3은 "첫 걸음"으로 조기 동기부여, 5/10/15는 각각
  레벨업 복장 선물(11단계)·달빛나루 게이팅(14단계)과 서사적으로 맞물림), `words_5/20`(단어 완성
  — **50이 아니라 5/20으로 낮게 잡음**: absoluteBeginner 트랙은 12.5/12.6단계 기록상 완성 가능한
  grayscale 단어 챌린지가 총 9개뿐이라, 50 같은 높은 기준을 두면 그 트랙에서는 영원히 달성
  불가능해진다), `monsters_20/50`(처치 누적).
- **토스트 알림 — 기존 이벤트 버스 재사용 + JamoPanel 전용 콜백 경로 추가**: `BattleScene`/
  `QuickBattlePanel`(via `monster/record-defeat`)은 이미 있던 `game.events.emit("user-summary-
  updated", ...)` 채널에 `unlockedAchievements` 필드만 얹어서 흘려보낸다(레벨/골드/자모드랍/
  복장선물 알림과 동일 경로). 다만 `JamoPanel`(단어 조합 챌린지 완료)은 Phaser 인스턴스에 접근할
  이유가 없는 순수 React 컴포넌트라, 이 경로를 억지로 taps하지 않고 신규 `onAchievementsUnlocked`
  prop을 `GamePanels`→`play/page.tsx`까지 straight through로 연결해 별도 경로를 뒀다. 두 경로
  모두 `play/page.tsx`의 공용 `pushUnlockedAchievements()`가 `unlockedAchievements` state 갱신+
  `AchievementToast` 큐 push를 처리 — `AchievementToast.tsx`는 `flashAndShake`(Phaser 캔버스
  이펙트)와 같은 취지("짧게 튀었다 가라앉는" 연출)를 순수 CSS `@keyframes`로 재현한 React
  오버레이(3.5초 자동 소멸, 여러 개가 쌓이면 한 번에 하나씩 순서대로 소진).
- **패널 단축키**: 업적 `U`, 도감 `C`(요청 지정) — `A`가 아니라 `U`를 쓴 이유는 `A`가 이미
  `Player.ts`의 WASD 스타일 좌측 이동 키라, 같은 물리 키를 GamePanels(`window.addEventListener`)
  와 Phaser(`keyboard.addKey`) 양쪽이 각자 폴링하면 패널을 열려는 입력이 이동으로도 동시에
  씹히는 문제가 생길 수 있어 피했다.
- **학습 리포트(`/admin/report`) 접근 제어 및 데이터 설계**: `/admin/roster`와 동일한 Google
  Sign-In 게이트(UX 안내일 뿐, 실제 권한 검증은 서버 `requireAdmin()`)를 재사용. `classRoster.
  assignedTrack`을 그대로 `trackProgress` 문서 id로 사용해서 학생마다 캐릭터 문서를 별도
  조회하지 않고 바로 진행도를 읽는다 — 12.17단계 결정사항("계정의 첫 캐릭터는 무조건 학번 배정
  트랙으로 강제")상 학교 환경의 학생은 사실상 트랙이 하나뿐이라 이 단축이 안전하다.
  "마지막 활동 시각"은 `TrackProgressDoc`에 타임스탬프 필드가 없어 `leaderboardStats/{uid}.
  updatedAt`(전투 승리/챌린지 완료마다 갱신되는 기존 필드)을 근사치로 재사용했다 — **알려진
  한계**: 이 문서는 계정당 하나뿐이라 다중 트랙 계정에서는 "이 트랙에서의 마지막 활동"이 아니라
  "계정 전체에서 가장 최근에 갱신된 시각"이 되지만, 학교 환경에서 학생 1명=트랙 1개가 보통이라
  실질적으로 거의 항상 같은 의미다. 트랙 필터/정렬(레벨순/전투력순/최근활동순/학번순)은 학생
  수가 학교 단위 규모라 클라이언트 사이드로 처리(`/api/admin/report/list`는 필터 없이 전체
  반환). 상세 보기(`/api/admin/report/detail`)는 자모 인벤토리 전량 + `completedWordChallengeIds`
  를 `wordChallenges`에서 재조회한 `definition` 포함 완성 단어 목록을 반환.
- **검증**: 이 환경은 Browser pane 프레임 컴포지팅이 비활성이라(반복된 제약) 실제 로그인
  세션으로 종단 검증 — 이메일 테스트 계정으로 로그인 → 트랙 하나(standard)에서 네임드 승리
  2연속(`first_win`+`level_3` 동시 잠금해제 확인, 2차 승리에서 중복 잠금해제 없음+
  `firstDefeatedAt` 안 덮어써짐 확인) → `monster/record-defeat`로 커먼몹 별도 기록(신규
  `defeatedMonsters` 문서+이름 서버 재조회 확인) → `U`/`C` 키로 패널 열어 실제 DOM에
  "업적(2/9)"·"몬스터(2/12)"가 잠금해제/미확인(`❔`) 상태 정확히 표시되는 것 확인. 실시간 토스트
  경로는 실제 `/api/battle/result` 승리 호출(레벨 4→5 크로싱, `level_5` 신규 잠금해제)의 응답을
  임시 디버그 훅(`window.__debugGame`, 확인 후 제거)으로 `game.events.emit("user-summary-
  updated", ...)`에 그대로 흘려보내 재현 — 토스트("🌱 업적 달성! 무럭무럭 자라는 중")가 뜨고
  3.5초 뒤 자동 소멸, 초상 HUD가 새로고침 없이 Lv.5로 즉시 갱신되는 것까지 확인. 관리자 API
  게이트는 `/admin/roster`와 동일하게 (1) 토큰 없음 401, (2) 가짜 토큰 401, (3) 유효하지만
  비관리자인 실제 로그인 토큰 403 — `list`/`detail` 둘 다 확인(실제 관리자 Google 로그인 라이브
  검증은 기존 관리자 화면들과 동일한 샌드박스 한계로 API 레벨까지만). 이 과정에서 테스트 계정의
  캐릭터 문서에 `nickname` 필드를 빠뜨려 로딩 가드가 영원히 "불러오는 중"에 멈추는 걸 겪었는데 —
  이건 앱 버그가 아니라 검증용으로 Admin SDK로 직접 만든 캐릭터 문서 자체가 스키마(10.6단계
  "캐릭터별 닉네임" 필수 필드)를 안 지켰던 테스트 데이터 실수였다(정식 `/api/character/create`
  경로를 안 거쳐서 발생, 실제 유저 플로우에서는 재현되지 않음). `npx tsc --noEmit` + `npm run
  build`(ESLint 포함) 둘 다 통과, `firebase deploy --only firestore:rules` 배포 완료,
  `npm run seed:achievements` 실행 완료(9개). 검증에 쓴 디버그 훅과 임시 스크립트는 전부 제거.
- **범위 밖(보고만)**: 실제 관리자 Google 계정으로 `/admin/report` 로그인 후 테이블 렌더링 최종
  확인(샌드박스 한계, 기존 `/admin/roster`·`/admin/audio`와 동일한 미착수 항목), 업적 달성 시
  SFX(현재는 시각 토스트만 — 정답/레벨업 등 기존 SFX 재사용 여지는 있으나 이번 요청 범위 밖이라
  손대지 않음), 업적 아이콘 실제 이미지 자산(현재 이모지 lookup, `ACHIEVEMENT_ICON_EMOJI`만
  교체하면 나중에 이미지로 전환 가능하게 분리해둠).

**16단계 (완료, 별도 세션 — 자모 티어 상속 규칙 + 누적형 장비 보상)**: 두 기능 모두
`/api/jamo/complete-challenge` 안에서 맞물려 있어 같은 세션에서 함께 처리 — 1번(상속 규칙)이
2번(누적 보상)의 전제조건이라는 요청 순서 그대로 구현했다.

- **자모 티어 상속 — 기존 로직이 실제로는 정반대 방향으로 버그가 있었음(발견)**: 기존
  `JAMO_TIER_LOOKUP` 기반 소모 로직은 "그 자모가 드랍 테이블에 우연히 같이 등장하는 모든 티어"를
  후보로 삼았을 뿐 티어 계층과 무관했고, 후보 정렬에 쓰던 `.sort((a) => (a === challenge.tier ?
  -1 : 0))`는 비교 함수가 두 번째 인자를 무시하는 버그라 실제로는 challenge.tier가 앞으로
  오지 않고 TIER_ORDER 원래 순서(낮은 티어 먼저)가 그대로 유지됐다 — 즉 **하위 티어 자모가
  먼저 소모되고, 하위 티어 자모로 상위 티어 챌린지를 완성하는 것도 가능했다(이번 요청과 정반대
  방향)**. `src/lib/jamo.ts`의 `inheritedTierCandidates(requiredTier)`(신규) — TIER_ORDER를
  요구 티어 인덱스부터 끝까지 그대로 슬라이스해 `[T, T+1, ..., topTier]` 오름차순을 반환하는
  깔끔한 함수로 완전히 교체했다. `complete-challenge/route.ts`가 이 후보 순서 그대로 검증·소모하므로
  "정확히 T부터 소모, 모자라면 한 단계씩 위 티어 확인"이 함수 자체의 반환 순서만으로 자동 만족된다.
  `computeWordTier`(`scripts/seedWordChallenges.ts`, 단어의 난이도 티어를 자동 분류하는 시딩
  전용 로직)는 여전히 기존 `JAMO_TIER_LOOKUP`을 그대로 쓴다 — 이건 "이 자모가 어느 티어들에서
  드랍되는가"라는 별개 질문(콘텐츠 분류)이라 이번 상속 규칙(런타임 소모 검증)과 성격이 다르고,
  건드리면 이미 시딩된 기존 챌린지들의 분류가 재실행 시 의도치 않게 바뀔 위험이 있어 손대지 않았다.
- **UI 반영**: `JamoPanel.tsx`의 챌린지 완성 화면에서 보유 자모 버튼이 `inheritedTierCandidates
  (selectedChallenge.tier)`에 없는 티어면 문자가 일치해도 비활성 처리 + "OO 자모는 XX 단어에
  사용할 수 없습니다(하위 티어)" 툴팁을 단다(서버 검증과 동일 규칙을 클라이언트에도 반영, 클릭 후
  서버에서 뒤늦게 거부당하는 혼란 방지). 완료 후 로컬 낙관적 상태 갱신(소모된 자모를 즉시
  차감해 보여주는 부분)도 기존엔 `owned.find(jamo만 일치)`로 티어 무관하게 아무 항목이나 골랐는데,
  이러면 서버가 실제로 손대지 않은 더 낮은 티어 재고를 화면에서만 잘못 깎아 보이는 문제가 생겨서
  — 서버와 동일하게 `inheritedTierCandidates` 순서로 티어를 가려가며 차감하도록 함께 고쳤다.
- **검증(자모 상속)**: 로컬 dev 서버에 실제 HTTP 요청으로 4가지 시나리오 확인 — (A) 정확히 같은
  티어 재고로 완성(기준선, 성공) (B) 하위 티어(grayscale) 재고만으로 상위 티어(beginner) 챌린지
  시도 → `INSUFFICIENT_JAMO` 400으로 정확히 거부 (C) 상위 티어(beginner) 재고만으로 하위
  티어(grayscale) 챌린지 완성 → 성공 + 실제 소모가 beginner 문서에서만 일어남 확인 (D) 정확한
  티어와 상위 티어 재고가 둘 다 있을 때 정확한 티어부터 소모하고 상위 티어는 건드리지 않음(자원
  낭비 방지) 확인. 브라우저에서도 실제 standard 트랙 계정(자모는 grayscale 티어만 보유)으로
  beginner 티어 챌린지 "우산"을 선택해, 첫 번째 필요 자모 'ㅇ'을 보유하고 있음에도(문자는 일치)
  버튼이 비활성 처리되고 "왕초보 자모는 초급 단어에 사용할 수 없습니다(하위 티어)" 툴팁이 실제
  DOM에 렌더링되는 것까지 확인.
  - **요청 예시 문장과의 불일치(사용자에게 보고)**: 요청 원문의 검증 지시 중 "기존 grayscale-field에서
    파밍한 자모로 beginner 단어 일부를 완성할 수 있게 되는 등"이라는 예시는, 바로 앞줄에 명시된
    규칙("T와 같거나 T보다 높은 티어의 자모로 T를 충족 가능, T보다 낮은 티어는 불가능")과 방향이
    반대다 — grayscale은 beginner보다 낮은 티어라 규칙대로면 grayscale 자모는 beginner 단어를
    충족할 수 없어야 한다. 규칙 자체(정확한 수학적 정의)를 그대로 구현·검증했고, 이 예시 문장은
    아마 "beginner 이상에서 얻은 자모로 grayscale 단어를 완성"의 방향이 바뀐 것으로 추정 — 실제
    구현이 의도와 다르면 알려달라.
- **누적형 장비 보상 스키마**: 요청 원문 그대로 `users/{uid}/tierCompletionCounts/{tier}`,
  `wordChallengeRewardRules/{tier}`를 스키마에 넣되, **트랙별 진행도 분리(12.19단계)가 이미
  완료된 상태라 요청 지시대로 `tierCompletionCounts`를 트랙 아래로 옮겼다** —
  `users/{uid}/trackProgress/{track}/tierCompletionCounts/{tier}` (`unlockedAchievements`/
  `defeatedMonsters`와 동일한 15단계 패턴). `wordChallengeRewardRules`는 트랙 무관 공개
  카탈로그라 최상위에 그대로 둠(achievements/equipment와 동일 원칙).
- **기준 수치 확정(요청은 "범위" 제안, 스키마는 단일 등급이라 하나씩 골라야 했음)**:
  grayscale 3개→common, **beginner 5개→rare**(제안 "common~rare"의 상단 — grayscale과의
  차별화), **intermediate 7개→epic**(제안 "rare~epic"의 상단 — intermediate는 자모 자체가
  완전히 다른 세트라 양보다 질적으로 어렵다고 판단), advanced 10개→epic(요청 고정값), topTier
  10개→legendary(요청 고정값). 카탈로그가 4개 등급뿐이라 intermediate·advanced가 등급(epic)을
  공유하지만, 필요 완성 개수(7 vs 10)로 노력 차등은 유지된다. `scripts/seedWordChallengeRewardRules.ts`
  (`npm run seed:wordChallengeRewardRules`)로 5개 문서 시딩.
- **동시 완료 시 이중 지급 방지**: `complete-challenge`의 기존 Firestore 트랜잭션 안에 그대로
  끼워 넣었다(별도 락 불필요) — 두 챌린지를 거의 동시에 완료해도 Firestore 트랜잭션의 낙관적
  동시성 제어가 두 번째 시도를 자동 재시도시켜, 재시도 시점에 이미 갱신된 `tierCompletionCounts`
  를 다시 읽고 나서야 임계값을 재계산하므로 이중 지급이 구조적으로 불가능하다.
- **지급 로직**: 임계값(`completedCount - rewardsClaimed*wordsRequired >= wordsRequired`) 도달
  시 `equipment` 카탈로그에서 해당 등급 문서를 쿼리(`where("rarity","==",...)`, 트랜잭션 내
  read-before-write 순서 유지)해 무작위 1개를 인벤토리에 지급 — 실제로 상점/가챠 없이 게임
  콘텐츠만으로 장비를 얻는 최초의 정식 획득 경로다(13단계 기록의 "실제 획득 경로가 없다"는
  한계가 이걸로 해소됨). 후보가 비어 있으면(카탈로그 시딩 누락 등 방어적 상황) 카운터만 올리고
  지급은 다음 완료 시도로 미룬다.
- **UI**: 완성 카드에 "이 티어(OO) 단어 N/M 완성" 진행률 텍스트 상시 표시, 보상 지급 시 별도
  강조 박스("🎁 장비 획득! {이름} ({등급})")를 추가 표시. 사운드는 기존 `itemAcquired` SFX를
  그대로 재사용(요청 지시대로) — 레벨업과 겹치면 `levelUp` SFX와 함께 짧게 겹쳐 재생될 수 있으나
  둘 다 1초 미만이라 어색하지 않다고 판단해 그대로 둠. `JamoPanel`이 장비 지급을 감지하면
  `onEquipmentGranted(itemId, slot)` 콜백(신규, `GamePanels`→`play/page.tsx`)으로 로컬
  `inventory` state에 즉시 반영 — 새로고침 없이 인벤토리 패널에서 바로 확인 가능.
- **검증(누적 보상)**: 동일 HTTP 검증에서 grayscale 챌린지 4개를 연달아 완료 — 1번째(1/3, 보상
  없음) → 2번째(2/3, 보상 없음) → 3번째(임계값 도달, common 등급 실제 지급 + `inventory` 문서
  생성 확인 + `tierCompletionCounts/grayscale`이 정확히 `{completedCount:3, rewardsClaimed:1}`
  확인) → 4번째(새 사이클 1/3로 정상 리셋, 중복 지급 없음 확인) — 총 12개 항목 전부 통과.
  브라우저에서도 같은 계정으로 재로그인해 인벤토리 패널에 지급된 "소박한 나무 붓"이 실제로
  로드되는 것(서버 영속성 확인, 로컬 낙관적 갱신이 아닌 진짜 재조회)까지 확인.
- 검증에 사용한 테스트 전용 `wordChallenges` 문서(`test16_*`, 8개)는 실제 게임 콘텐츠 목록에
  섞여 노출되므로 검증 직후 전부 삭제 — 테스트 계정 자체(디스포저블 픽스처)와 그 계정의
  진행도/인벤토리 데이터는 기존 세션들과 동일한 관례로 남겨둠. `npx tsc --noEmit` + `npm run
  build`(ESLint 포함) 둘 다 통과, `firebase deploy --only firestore:rules` 배포 완료.

**17단계 (완료, 별도 세션 — 레이어링 시스템 완전 폐기: 헤어/눈 합성 → 프리셋별 완성형 단일 이미지)**:
10.5단계부터 써온 "바디+눈+헤어를 런타임에 좌표 계산으로 겹쳐 합성"하는 방식
(`CharacterLayeredPreview.tsx`, `Player.ts`의 `eyeLayer`/`hairLayer`, `characterLayers.ts`의
`HAIR_TOP_OFFSET_OVERRIDES`/`HAIR_WIDTH_RATIO_OVERRIDES`/`SKIN_TONE_TINTS` 등)이 10.5~12.2단계에
걸쳐 반복적으로 터진 정렬 버그(붕 뜬 머리, 이중 눈, 피부톤 틴트가 의상까지 물드는 문제 등)의
근본 원인이었다고 보고, outfitTier 3(프리셋 매칭 시)에만 예외적으로 적용돼 있던 12.11단계의
"완성형 단일 이미지" 방식을 전 티어(1/2/3)·전 렌더 지점으로 확장해 레이어링 자체를 완전히
없앴다.

- **1단계 자산 감사 — 12.11단계 기록이 실제로는 부정확했음을 확인**: 12.11단계 CLAUDE.md 기록은
  `data/raw-assets/characters/new/`에 레벨구간3(`_3.png`)만 있다고 남겼지만, 실제로 확인해보니
  `남성{1,2,3}_{1,2,3}.png`/`여성{1,2,3}_{1,2,3}.png` **18장(6프리셋×3티어) 전부**가 이미 존재하고
  있었다 — 12.11단계가 `_1`/`_2` 파일을 그냥 처리하지 않고 넘어갔을 뿐, 자산 자체는 처음부터
  갖춰져 있었던 것. `남성1_1.png`(소박한 베이지 복장) vs `남성1_2.png`(파란/흰색 고급 한복) vs
  이미 인제스트돼 있던 `male_preset1_lv3.png`(금장식 남보라 한복)를 직접 열어 대조해
  `_1→_2→_3`이 실제로 `lv1→lv2→lv3` 등급 진행과 일치함을 확인했다(`여성2_1.png`도 동일 패턴으로
  교차 확인). **결과: 6프리셋×3티어 18칸 중 18칸 전부 존재 — "다음 세션에 이미지 필요" 폴백은
  한 번도 쓸 필요가 없었다.**
- **인제스트**: `scripts/ingestPresetLv3Assets.ts`(tier3 6장만 처리)를 삭제하고
  `scripts/ingestPresetAssets.ts`(`npm run ingest-preset-assets`, 신규)로 교체 — 마젠타 배경
  제거/잔여 얼룩 제거(`removeStrayBlobs`, 연결성분 1% 미만 제거)/trim→resize→extend
  (MAX_DIMENSION=256) 파이프라인은 12.11단계 것을 그대로 재사용하고, 3티어×6프리셋(18장) 전체를
  순회하도록만 확장. 출력: `public/assets/characters/{gender}_preset{1-3}_lv{1-3}.png`(18개 신규
  파일, 기존 lv3 6개는 동일 로직 재생성으로 대체).
- **`src/lib/characterLayers.ts` 전면 재작성**: 헤어/눈 정렬 비율 상수(`HAIR_WIDTH_RATIO`,
  `HAIR_TOP_OFFSET_RATIO`, `EYE_WIDTH_RATIO`, `EYE_CENTER_Y_RATIO`, 스타일별 오버라이드
  `HAIR_WIDTH_RATIO_OVERRIDES`/`HAIR_TOP_OFFSET_OVERRIDES`), 피부톤 틴트 테이블
  (`SKIN_TONE_TINTS`), 개별 레이어 텍스처 키 헬퍼(`bodyTextureKey`/`hairTextureKey`/
  `eyeTextureKey`), tier3 전용이었던 구 `resolveBodyTexture()`(`{key, isCompleteBody}` 반환)를
  전부 제거하고, 신규 `resolveCharacterTextureKey(gender, hairStyle, eyeShape, outfitTier)` 함수
  하나로 대체 — `findPresetIdByAppearance()`로 프리셋을 역산해 `{gender}_preset{N}_lv{tier}`
  텍스처 키를 반환(1~6개 필드 조합 대신 이 함수 하나가 6곳 전체 렌더링 지점의 유일한 진입점).
  프리셋과 일치하지 않는 예외 상황(마이그레이션 이전 자유조합 데이터 등, 12.3단계 이후 실사용
  데이터에서는 사실상 발생하지 않음)만 `{gender}_clothes_front`(기존 완성형 tier1 이미지)로
  안전하게 폴백. `allCharacterTextureKeysFor()`가 프리로드용으로 그 프리셋의 tier1~3 키 3개를
  한 번에 반환.
- **전환된 6개 렌더링 지점**: (1) `Player.ts` — `eyeLayer`/`hairLayer` 필드와
  `setupDecorativeLayers()`/`syncDecorativeLayers()` 메서드 완전 삭제, 생성자와
  `applyOutfitTier()` 둘 다 `resolveCharacterTextureKey()`로 단일 텍스처만 바꿔 끼우도록 단순화,
  `preloadPlayerTextures()`도 `allCharacterTextureKeysFor()` 기반으로 축소. (2) `BattleScene.ts`
  — 기존 `getPlayerTextureKey(gender)`(항상 tier1 고정 대머리 텍스처) 호출을 제거하고 동일한
  `resolveCharacterTextureKey()`로 교체 — **부수 효과로 "8단계 이후 미착수" 목록에 있던
  "BattleScene 캐릭터 아바타 tier1/2 헤어/눈 레이어 반영" 항목이 자동으로 해소됨**(이제 tier
  구분 자체가 없어 tier1/2/3 전부 완성형 이미지가 그대로 반영). (3) `/characters` 생성 화면
  (`CharacterCreateForm`) — 프리셋 카드가 `<img src={presetTextureKey(presetId, 1)}>`(12.14단계
  결정대로 항상 tier1 고정 유지). (4) `/characters` 슬롯 카드 — 실제 `character.outfitTier`
  반영. (5) `DialoguePanel.tsx` 플레이어 초상 — `resolveCharacterTextureKey(...,
  dialogue.playerOutfitTier ?? 1)`. (6) `CharacterPortraitHud.tsx` — 크롭 방식(원형 창으로 얼굴만
  보이게)은 유지하되 소스를 완성형 이미지로 교체, 예전엔 레이어링 컨테이너에 별도 `padTop`
  여백이 있었지만 이제 완성형 이미지가 컨테이너 전체를 채우므로 `HEAD_CENTER_Y_RATIO=0.24`(구
  `EYE_CENTER_Y_RATIO`와 동일값 재사용 — 같은 인제스트 파이프라인/화풍이라 크게 다르지 않을
  것으로 보고 재사용, 픽셀 단위 재검증은 안 함)를 전체 이미지 높이 기준 그대로 적용.
- **삭제/보존 판단**: `src/components/CharacterLayeredPreview.tsx`(DOM 레이어 합성+마스크 기반
  틴트, ~180줄)는 완전 삭제 — 전 코드베이스 grep으로 참조 0건 확인 후 안전하게 제거. 반면
  `CharacterAppearance.skinTone`/`hairColor` 필드 자체와 그걸 나르는 registry
  키(`characterSkinTone`/`characterHairColor`)·prop 배선은 **일부러 남겨둠**(렌더링에는 더 이상
  전혀 안 쓰이지만, 이걸 걷어내려면 `PhaserGame.tsx`/`play/page.tsx`/`NpcDialoguePayload` 등
  훨씬 넓은 범위의 데이터 모델 정리가 필요해 이번 요청("레이어링 시스템 폐기")의 범위를
  벗어난다고 판단 — 다음에 필요하면 별도 세션으로).
- **검증**: Browser pane 프레임 컴포지팅이 비활성인 환경이라(반복된 제약) `window.__debugGame`
  임시 훅 + DOM `<img src>`/`naturalWidth` 직접 조회 방식으로 6개 렌더 지점 전부 실측 —
  `/characters` 생성 화면(남/여 각 3프리셋 전부 `_lv1.png` 정상 로드), 슬롯 카드(테스트 캐릭터
  `outfitTier`를 1→3으로 바꿔가며 `_lv1`→`_lv3` 전환 확인), 필드(`scene.player.sprite.texture.key
  === "male_preset1_lv3"`이고 `'eyeLayer' in player === false`로 필드 자체가 사라졌음도 확인),
  DialoguePanel(가짜 `npc-dialogue-opened` 이벤트로 `playerOutfitTier:3` → `_lv3.png` 렌더 확인),
  BattleScene(`game.scene.run("BattleScene", {...})`으로 `characterOutfitTier` 2/3 각각 재현 —
  `male_preset1_lv2`/`male_preset1_lv3` 정확히 분기되는 것을 확인, 예전엔 tier1/2가 항상 고정
  텍스처였던 버그가 해소됨), CharacterPortraitHud(`/play` 진입 중 `_lv3.png` 렌더 확인) — 6곳
  전부 동일한 완성형 이미지가 뜨고 어디서도 헤어/눈이 별도로 겹쳐지지 않는 것을 확인. 검증에
  쓴 테스트 계정(`verify-tier-inherit-test@example.com`, 캐릭터 "상속캐릭")의 `outfitTier`는 3으로
  남겨둠(디스포저블 픽스처 관례). 임시 디버그 훅(`window.__debugGame`)은 확인 후
  `play/page.tsx`에서 제거. `npx tsc --noEmit` + `npm run build`(ESLint 포함) 둘 다 통과(신규
  `<img>` 4곳 전부 `eslint-disable-next-line @next/next/no-img-element` 부착, 경고 수 기존과
  동일).

**18단계 (완료, 별도 세션 — NPC 대사 음성 업로드 + 관리자 화면 "게임으로 돌아가기" 버튼)**:
두 가지 독립 작업.

- **NPC 대사 음성 업로드**: 12.7단계에서 만든 단어 발음 mp3 업로드 파이프라인(관리자가 올리면
  학생이 🔊 버튼으로 재생)을 NPC 대사에도 적용. **`dialogue: string[]`을 `{text, voiceAudioUrl}[]`
  객체 배열로 바꾸지 않기로 판단**(요청이 명시적으로 이 부분을 판단해달라고 함) — 대사 텍스트는
  TownScene.ts/TutorialScene.ts/MoonlitPortTownScene.ts에 하드코딩된 컴파일타임 데이터인 반면
  음성 URL은 관리자가 언제든 갱신하는 런타임 Firestore 데이터라, 둘을 같은 배열에 억지로 합치면
  서로 다른 생명주기의 데이터가 한 구조에 섞인다. 대신 `NpcDialoguePayload`에 `npcId?: string`
  (`src/lib/npcVoiceCatalog.ts`의 안정적 식별자)만 추가하고, 실제 오디오 URL은 `npcVoiceLines`
  라는 별도 공개 컬렉션에서 `play/page.tsx`가 한 번에 fetch해 `npcId → 줄 번호별 URL[]` 맵으로
  만들어 `DialoguePanel`에 내려준다 — `HallOfFamePanel`의 `leaderboardStats` 직접 조회와 동일한
  "공개 카탈로그, 클라이언트에서 직접 fetch" 패턴 재사용, 기존 `dialogue: string[]` 시그니처는
  전혀 안 바뀌어 하위 호환 문제 자체가 발생하지 않는다.
  - **스키마**: `npcVoiceLines/{npcId}_{lineIndex}` → `{npcId, lineIndex, voiceAudioUrl}`
    (`src/types/npcVoice.ts`, 문서 ID 관례는 `jamoInventoryDocId(tier,jamo)`와 동일). Firestore
    rules는 `wordChallenges`와 동일(`allow read: if true; allow write: if false`), Storage도
    `pronunciation-audio/**`와 동일 철학으로 `npc-voice/**` 신규 추가.
  - **관리자 표시용 카탈로그**(`src/lib/npcVoiceCatalog.ts`, 신규): 대사 텍스트가 Firestore에
    없어서(코드에만 있음) admin 화면이 "이 npcId가 몇 줄짜리 대사를 갖는지" 알 방법이 없다 — 각
    씬의 대사 배열을 그대로 복제해 관리자 표시 전용 카탈로그로 별도 유지(게임이 실제로 재생하는
    소스는 여전히 각 씬 파일). 줄 개수/순서가 씬 파일과 어긋나면 오디오가 엉뚱한 줄에 붙으므로,
    대사를 고칠 때 카탈로그도 함께 갱신하라는 주석을 남겨둠(줄 개수만 정확하면 되고 텍스트가
    약간 다른 건 치명적이지 않음 — 관리자 화면 라벨일 뿐).
  - **자모비 랜덤 인사말(JAMOBI_GREETINGS)도 지원하기로 판단**(요청이 이 부분도 판단해달라고 함)
    — 8개 고정 텍스트 중 매번 랜덤으로 하나만 뽑는 구조라, "몇 종류든 전부 미리 녹음 가능한
    고정 텍스트"라는 점에서 NPC 고정 대사와 본질적으로 다르지 않다고 판단(매 마을 재방문마다
    들리는 대사라 음성이 있으면 체감 효과도 큼). 관리자 화면 복잡도 증가는 표 한 그룹 추가
    수준이라 낮다고 판단. **`lines`가 8줄 전체가 아니라 뽑힌 1줄만 담고 있어서** `NpcDialoguePayload`
    에 `voiceLineOffset?: number`(lines[0]이 카탈로그의 몇 번째 줄인지, 기본 0)를 추가로 도입 —
    `DialoguePanel`은 `(voiceLineOffset ?? 0) + 패널의 현재 줄 인덱스`로 카탈로그 인덱스를 계산한다.
    고정 대사 NPC(방물장수 등)는 `lines`가 카탈로그 전체를 순서대로 담고 있어 `voiceLineOffset`
    없이도 패널의 줄 인덱스가 곧 카탈로그 인덱스와 일치.
  - **자모비 복장 선물 대사는 의도적으로 제외**(TownScene.openOutfitGiftDialogue) — 첫 줄에
    `${닉네임}!...`처럼 런타임에 유저별 닉네임이 삽입되는 동적 텍스트라 미리 녹음해둘 수 없다.
    `npcId`를 아예 지정하지 않아 🔊 버튼이 뜨지 않는다.
  - **관리자 화면**(`/admin/audio`): 기존 "단어 발음" 화면을 그대로 두고 탭("단어 발음"/"NPC 대사")
    을 추가 — 기본 탭은 단어 발음(변경 없음), NPC 탭은 처음 전환할 때만 지연 조회(`/api/admin/audio/npc/list`
    신규, `requireAdmin` 게이트 동일). NPC별로 대사 줄마다 텍스트 미리보기+업로드+미리듣기 행을
    표(NPC당 표 하나)로 렌더링, 검증 로직(mp3만/1MiB 이하)은 단어 발음 업로드와 동일 헬퍼로 통일.
    `/api/admin/audio/npc/upload`(신규)는 `npcId`+`lineIndex`를 카탈로그 기준으로 검증(Firestore
    문서 존재 여부가 아니라 `NPC_VOICE_CATALOG` 목록 대조 — 대사가 Firestore에 없어서 단어
    발음처럼 "챌린지 문서 존재 확인"을 못 하니 카탈로그가 그 역할을 대신함) 후 Storage
    `npc-voice/{npcId}_{lineIndex}.mp3`에 저장.
  - **`DialoguePanel.tsx`**: `npcVoiceMap` prop(신규) 추가, 현재 줄에 해당하는 URL이 있으면 텍스트
    옆에 🔊 버튼(기존 JamoPanel의 "🔊 발음 듣기" 패턴 그대로 `playAudioUrl` 재사용) — 패널 전체가
    클릭으로 다음 줄 넘김을 처리하는 구조라(`onClick={advance}`가 프레임 전체에 걸림) 버튼 클릭
    핸들러에 `e.stopPropagation()`을 반드시 넣어야 클릭이 곧장 다음 줄로 넘어가버리지 않는다(실제
    검증에서 이 부분이 정확히 동작함을 확인).
  - **검증**: Firestore에 `npc_peddler_0`, `jamobi_greeting_3` 두 테스트 문서를 Admin SDK로 직접
    심어(관리자 Google OAuth는 이 샌드박스에서 완주 불가 — 12.3단계 이후 반복된 한계, 그래서
    upload API의 `requireAdmin` 게이트는 (1)토큰 없음 401 (2)가짜 토큰 401 (3)유효하지만 비관리자인
    실제 로그인 세션 403까지만 확인하고 실제 파일 저장 경로는 코드 검토+타입체크로 대체) 브라우저
    에서 `play/page.tsx`가 실제로 그 값을 fetch해 만든 `npcVoiceMap`이 `DialoguePanel`까지 정확히
    전달되는지 종단 확인: 방물장수 대사 1번째 줄(오디오 있음)엔 🔊가 뜨고 2번째 줄(오디오 없음)엔
    안 뜨는 것, 🔊 클릭 시 실제 `Audio.play()`가 호출되면서도 대사 줄은 그대로 유지되는 것
    (stopPropagation 확인), 자모비 랜덤 인사말을 `voiceLineOffset:3`(오디오 있음)으로 재현하면
    🔊가 뜨고 `voiceLineOffset:4`(오디오 없음)로 재현하면 안 뜨는 것까지 전부 확인 — `window.__debugGame`
    으로 `game.events.emit("npc-dialogue-opened", ...)`을 직접 발생시켜 각 씬의 실제 emit 호출과
    동일한 payload 형태를 재현하는 방식(8단계 이후 반복된 패턴). 검증에 쓴 임시 테스트 문서/스크립트
    (`scripts/_tmp_seedNpcVoice.ts`)와 `play/page.tsx`의 임시 디버그 훅은 확인 후 전부 제거.
    `npx tsc --noEmit` + `npm run build`(ESLint 포함) 둘 다 통과, `firebase deploy --only
    firestore:rules,storage` 배포 완료.

- **관리자 페이지 "게임으로 돌아가기" 버튼**: `/admin/roster`, `/admin/audio`, `/admin/report` 세
  화면 전부 우측 상단에 추가. 세 화면 모두 컨테이너가 `minHeight:100vh` in-flow 레이아웃이라
  버튼을 각자 다르게 배치하면 화면마다 위치가 미묘하게 달라질 여지가 있어, `src/components/admin/
  AdminBackToGameButton.tsx`(신규, `position:fixed; top:16; right:16`) 공용 컴포넌트로 분리해
  세 페이지의 모든 return 분기(로딩 중/로그인 필요/로그인됨)에 하나씩만 삽입 — `/characters`의
  기존 "관리자 페이지" 버튼과 동일한 `useRouter().push(...)` 패턴 재사용(`router.push("/play")`).
  검증: 브라우저에서 `/admin/roster`의 버튼을 실제 클릭해 `/play`로 정상 이동하는 것을
  `window.location.href` 대조로 확인(나머지 두 화면은 완전히 동일한 컴포넌트라 별도 재현 없이
  코드 동일성으로 충분하다고 판단).

**19단계 (완료, 별도 세션 — 전투/처치 판정 서버 권위화 + 저장소 첫 정식 커밋)**: 앱 점검 중
"모든 재화/전투 판정은 서버에서 최종 검증"(코딩 컨벤션) 원칙이 실제 코드에서 지켜지지 않던 것을
발견해 수정. 이전엔 `/api/battle/result`가 `outcome:"win"`/`monsterLevel`(상한 없음)/`jamoDropTier`/
턴별 `correct`를 클라이언트 값 그대로 믿어서, 로그인한 누구나 요청 하나로 무한한 경험치·골드·
최상급 자모를 만들 수 있었다. `quickBattle/answer`(`isCorrect`/`jamoDropTier`), `miniMonster/kill`
(`tier`, 호출 횟수 제한도 없음 — 반복 호출하면 콤보 보너스까지 붙어 먹물방울 무한 획득),
`monster/record-defeat`(`monsterType`, 15단계에서 "리스크 낮음"으로 의도적으로 검증 생략했던 것 —
이번에 처치 수/업적과 연결돼 있어 함께 막음)도 같은 구조였다.

- **원칙: 클라이언트는 "어느 스폰 포인트와 싸우는지 + 고른 답"만 보낸다.** 몬스터 레벨/HP/공격력/
  드랍 티어/종류는 서버가 `maps/{mapId}.spawnPoints[spawnIndex]`에서 직접 읽고(`src/lib/serverSpawn.ts`
  의 `resolveSpawn`, 맵 레벨 게이팅 `assertSpawnAccessible`), 정답 여부는 `vocabulary_items`로 서버가
  재채점한다(`loadAnswerChecker` — word 기준 정답 집합, 문서 ID가 `grayscale_사과`처럼 word와 다르고
  같은 word가 여러 문서에 있을 수 있어서). 스폰 인덱스는 `MonsterSpawner`의 몬스터 id 규칙
  `monster-${i}`를 `spawnIndexFromMonsterId()`로 역산(`src/lib/spawnRules.ts`). 맵/어휘 카탈로그는
  서버 인스턴스 메모리에 60초 캐시(재시딩 후 최대 1분 늦게 반영).
- **네임드 전투 = 세션 + 서버 재현**: `POST /api/battle/start {mapId, spawnIndex, forced}`(신규)가
  `users/{uid}/battleSessions/current`(1회용, 계정당 1개)에 몬스터 스냅샷/트랙/시작 시각을 고정하고
  `battleId`를 준다. `BattleScene`은 첫 문제 전에 이걸 호출하고(거부되면 "전투를 시작할 수 없습니다"
  후 `battle-ended {outcome:"cancelled"}`로 승패 없이 필드 복귀 — `FieldScene.handleBattleEnded`가
  재개만 함), 끝나면 `{battleId, turns:[{itemId, choice, critical}]}`만 보낸다. 서버는
  `src/lib/battleVerification.ts`의 `simulateNamedBattle()`로 세션의 몬스터 스탯 + 서버가 계산한
  플레이어 스탯(trackProgress baseStats+장비, vitality 반영 maxHp, focus, guardMercy)으로 전투를
  처음부터 재현해 승패를 **스스로 판정**하고(응답에 `outcome` 포함, BattleScene은 이 값을 따름),
  처치 이후에도 턴이 이어지는 등 불가능한 기록은 400으로 거부. 재현 불가능한 확률 요소 두 가지:
  크리티컬(시간/luck 기반)은 클라이언트 주장을 받되 "정답인 공격 턴"에서만 인정, guardMercy는
  플레이어에게 가장 유리한 경우(항상 발동)로 계산 — 정직한 클라이언트의 실제 HP는 항상 이 값
  이하라 정상 승리를 잘못 거부하지 않는다. 방어 수식은 `combat.ts`의 `defenseDamageMultiplier()`
  (신규, `resolveDefense`가 내부적으로 사용)로 클라이언트와 공유. 추가 방어선: 턴 수 상한 60,
  세션 시작~결과 사이 서버 시계 경과 ≥ (턴수−1)×700ms(BattleScene의 턴 간 대기 800ms 기준),
  세션 30분 만료, 전투 중 캐릭터(트랙) 변경 시 거부.
- **처치 쿨다운**: `users/{uid}/fieldState/spawnKills`(신규, `{kills:{"mapId#index": ts}}`)에 스폰
  포인트별 마지막 처치 시각을 남기고 `SPAWN_KILL_COOLDOWN_MS`(=클라이언트 최소 리스폰 6000ms −
  여유 1초) 안의 재처치/재전투를 429로 거부 — 같은 몬스터를 리스폰보다 빨리 반복 사냥하는 자동화를
  막는다. 리스폰 상수(`RESPAWN_DELAY_MS`/`RESPAWN_JITTER_RATIO`)를 `spawnRules.ts`로 옮겨
  `MonsterSpawner`와 서버가 공유. 알려진 부작용: 처치 직후 페이지를 새로고침하면 클라이언트는 몬스터를
  즉시 다시 그리지만 서버는 6초간 거부한다(안내 문구 후 필드 복귀, 실질적 불편 없음).
- **일필휘지전**: `quickBattle/answer`가 `{itemId, choice, responseTimeMs, mapId, spawnIndex}`를 받아
  정답·드랍 티어를 서버가 정하고(응답에 `correct` 포함, `QuickBattlePanel`은 이 값을 따름), 기존
  `comboState/quickBattle` 문서에 `targetSpawnKey`/`damageDealt`(`src/lib/quickBattleState.ts`)를
  함께 쌓는다. `record-defeat`는 이 누적 데미지가 그 몬스터의 maxHp 이상일 때만 처치로 인정(몬스터
  종류도 맵에서 직접 읽음)하고 쿨다운을 건다. 300ms 미만 간격 답변 429, 이미 쓰러뜨린 몬스터에 대한
  추가 답변 409. 서버가 거부하면 패널이 안내 후 `cancelled`로 닫힌다(예전엔 타이머 없이 멈춰 있을 수
  있었음).
- **남은 위험(의도적으로 남김, 다음 보안 작업 후보)**: (1) `vocabulary_items`가 공개 읽기라 정답을
  미리 알 수 있다 — 봇이 "완벽하게 빠른 정상 플레이"를 흉내 내는 건 가능하지만, 보상은 실제 맵
  몬스터 기준·최소 전투 시간·스폰 쿨다운에 묶여 정상 플레이 속도를 넘지 못한다. (2) 크리티컬 주장과
  일필휘지전 `responseTimeMs`는 여전히 클라이언트 값(효과 상한: 데미지 1.5배/15~30, 자모 드랍
  확률 소폭) — 완전히 막으려면 문제마다 서버가 출제 시각을 발급해야 함. (3) API 전반의 호출 횟수
  제한(rate limiting)은 아직 없음(점검 보고서 P0-3).
- **저장소 정리 + 첫 정식 커밋**: 그동안 커밋이 3개뿐이고 `src/app/api`/`src/game`/`src/components`/
  스크립트/규칙 파일 등 거의 전부가 미추적 상태였다. `.gitignore`에 `data/raw-assets/`(491MB 원본),
  `deploy_log.txt`/`*.log`, `.claude/settings.local.json`·`scheduled_tasks.lock`(개인 설정),
  `.tmp-*/`·`scripts/_tmp_*`(임시 검증 산출물)을 추가하고, 루트의 잘못 생성된 파일 2개(배포 로그
  조각 `1`, 경로가 파일명이 된 PNG)를 치운 뒤 `chore/snapshot-and-server-battle` 브랜치에 1~18단계
  스냅샷 커밋 + 이번 보안 수정 커밋으로 나눠 기록(main 병합/푸시는 사용자 몫). 커밋 전 `.env.local`/
  비밀키 패턴이 스테이징되지 않았음을 확인 — `apphosting.yaml`의 `NEXT_PUBLIC_FIREBASE_API_KEY`는
  클라이언트 번들에 원래 공개되는 값이라 그대로 커밋.
- **검증**: 포트 3000을 다른 프로젝트(`C:\paperflow` dev 서버)가 쓰고 있어 dev 서버가 3001에 떴고,
  기존 테스트 계정 로그인 세션은 `localhost:3000` 오리진에 저장돼 있어 이번엔 실제 로그인 세션으로
  HTTP 종단 검증을 못 했다(비밀번호 재설정 후 자동 로그인은 하지 않음). 대신 (1) `simulateNamedBattle`
  순수 로직 7케이스(정상 승리, 오답+크리티컬 주장 무시, 처치 후 턴 계속 무효, 크리티컬 처치, 1타 승리
  주장 거부, 사망 후 턴 계속 무효, guardMercy 최선 경우), (2) 실제 Firestore 맵/어휘 데이터로
  `resolveSpawn`(계층 불일치 400, 없는 인덱스/맵 404, 경로 주입형 id 400, 예전 요청 형태 400, 레벨 1의
  중급 사냥터 403)·`loadAnswerChecker`(정답/오답/시간초과/모르는 문제), (3) 임시 uid 문서로 처치
  쿨다운 트랜잭션(즉시 재처치 429, 다른 스폰 무관, 6초 후 허용, 확인 후 문서 삭제) — 총 23개 전부
  통과. 5개 라우트 전부 토큰 없음/가짜 토큰 401 확인. `npx tsc --noEmit` + `npm run build`(ESLint
  포함) 통과(기존 `<img>` 경고 4개 그대로). **남은 확인(사용자 몫 또는 다음 세션)**: 실제 로그인
  상태로 필드에서 네임드/커먼/미니몹을 한 번씩 잡아보는 플레이 확인 — 포트 3000을 비우면 기존 세션으로
  바로 재현 가능.

**20단계 (완료, 별도 세션 — API 호출 횟수 제한, 점검 보고서 P0-3)**: 19단계까지는 글쓰기 Gemini
호출의 일일 3회 한도(`writingLimit.ts`)를 빼면 모든 API가 무제한 호출 가능했다. `src/middleware.ts`
(신규, `matcher: "/api/:path*"`) 하나로 32개 라우트 전부에 고정 윈도우 카운터(`src/lib/rateLimit.ts`의
`FixedWindowLimiter`)를 건다 — 라우트마다 코드를 넣지 않아 새 API가 생겨도 자동 적용된다.

- **키는 IP가 아니라 uid**: 학교는 한 반이 같은 공인 IP(NAT)를 쓰는 경우가 많아, 로그인 사용자를
  IP로 묶으면 반 전체가 한도 하나를 나눠 쓰게 된다. 그래서 로그인 사용자는 uid, 로그인 전 공개 API
  (`auth/check-username`/`auth/signup-username`)와 토큰 없는 요청만 IP(`X-Forwarded-For` 첫 값) 기준.
- **uid는 서명 검증 없이 JWT payload에서만 꺼낸다**(`uidFromBearerToken`) — 미들웨어는 edge 런타임이라
  firebase-admin을 못 쓴다. 그래도 안전한 이유: uid를 위조한 토큰은 제한 키만 바꿀 뿐 라우트의
  `verifyIdToken()`에서 401로 거절돼 Firestore 작업까지 못 간다(실측으로 확인, 아래).
- **한도(분당, 위에서부터 먼저 맞는 규칙 하나)**: 아이디 중복 확인 120/IP, 아이디 가입 60/IP(반 단위
  동시 가입 고려), `writing/*` 10/uid(Gemini 비용), `admin/*` 120/uid, `character/*`+`user/*` 합산
  30/uid, 그 외 전투/자모 등 150/uid(일필휘지전 답변 간격이 최소 0.7초라 분당 최대 ~85회 + 먹물
  알갱이 연속 처치 여유), 토큰 없는 요청 300/IP. 초과 시 `429 {error:"요청이 너무 많습니다..."}` +
  `Retry-After` 헤더 — 클라이언트는 기존 `postWithAuth`의 에러 표시 경로를 그대로 탄다(전투는 19단계의
  `cancelled` 경로로 필드 복귀).
- **알려진 한계(의도)**: 카운터가 서버 인스턴스 메모리에만 있어 App Hosting이 인스턴스를 늘리면 실제
  허용량이 "한도 × 인스턴스 수"가 되고, 재시작하면 초기화된다 — 정확한 전역 한도가 아니라 스크립트
  폭주/비용 폭증을 막는 1차 방어선. 게임 보상 남용 자체는 19단계의 서버 판정(스폰 쿨다운, 최소 전투
  시간 등)이 따로 막는다. 전역 정확도가 필요해지면 Firestore 카운터나 Redis 계열로 옮길 것.
  사용자 결정으로 `apphosting.yaml`에 `maxInstances: 4`를 설정(기존엔 주석 처리돼 App Hosting
  기본값 100까지 늘어날 수 있었음) — 비용 폭증 상한 + 호출 한도의 실제 허용량을 최대 4배로 묶음.
  동시 접속이 많아 응답이 느려지면 이 값을 올리는 것부터 검토.
- **검증**: 단위 검사 12개(한도/리셋/키 분리/남은 시간, JWT uid 추출, 깨진 토큰, 경로 규칙 매칭, XFF,
  6000개 키 쌓인 뒤 만료 키 정리) 통과. 실제 dev 서버에 연속 요청으로 확인 — 위조 uid A로 전투 151회 →
  150×401 후 429(위조 토큰은 한도 안에서도 전부 401이라 실제 작업 불가 재확인), 다른 uid B는 영향
  없음, 글쓰기 11회째·character 31회째 429, `Retry-After: 56`, 토큰 없는 요청 301회째 429(다른 IP는
  영향 없음), `check-username` 121회째 429, 일반 페이지(`/`)는 미들웨어 대상 아님(200). `npx tsc
  --noEmit` + `npm run build` 통과(Middleware 25.7kB, 기존 `<img>` 경고 4개 그대로).

**21단계 (완료, 별도 세션 — 화면 선명도/확대, 미니맵, 사냥터 몬스터 2배)**: 사용자 스크린샷
(2000x1040 창) 피드백 — "화면이 작고 깨져 보인다, 조금 확대하고 좌상단에 미니맵, 맵에 비해 몬스터가
너무 적다".

- **깨짐의 원인 3가지와 수정**: (1) 캔버스가 800x600이라 큰 화면에서 ~1.7배로 늘려 보여줬다 →
  `config.ts`의 실제 캔버스를 `GAME_WIDTH/HEIGHT × RENDER_SCALE(2)` = 1600x1200으로 그리고, 각 씬
  카메라를 같은 배율로 확대해 **기존 800x600 논리 좌표는 한 줄도 안 바꿨다**(`src/game/camera.ts`의
  `setupScreenCamera`/`setupWorldCamera`, `constants.ts`의 `RENDER_SCALE`). (2) `pixelArt: true`(9단계)
  때문에 모든 텍스처가 nearest 필터였는데, 캐릭터/몬스터/NPC는 진짜 도트가 아니라 256px 일러스트를
  40~50px로 줄여 쓰는 거라 nearest 축소에서 픽셀이 듬성듬성 빠져 깨져 보였다 → `pixelArt` 제거
  (`antialias: true`, 기본 linear 필터)하고, 32px 도트 타일셋만 각 씬에서 `applyCrispFilter()`로 nearest
  유지. (3) 글자도 1배 해상도로 그린 뒤 확대됐다 → `createTextStyle()`에 `resolution:
  ceil(RENDER_SCALE×WORLD_ZOOM)=3` 기본 적용(모든 씬이 이 헬퍼를 거치므로 한 곳 수정으로 전체 반영).
  **9단계 결정(pixelArt: true)을 뒤집은 것** — 9단계 당시엔 캔버스가 원본보다 커질 때의 흐림만
  봤고, 일러스트를 크게 줄이는 경우는 고려하지 않았다.
- **확대**: 걸어 다니는 씬(Town/Field/Tutorial/MoonlitPort)은 `WORLD_ZOOM=1.4`배 추가 확대(보이는 월드
  범위 800x600 → 약 571x429) + 카메라가 월드 경계 안에서 플레이어를 따라감(마을/튜토리얼/달빛나루는
  원래 카메라가 고정이었음). BattleScene은 화면 고정 카메라(확대만).
- **HudScene(신규, `src/game/scenes/HudScene.ts`)**: 확대/스크롤되는 카메라에서 `scrollFactor(0)`
  요소는 확대 중심 때문에 위치가 어긋나므로, 화면에 붙어 있어야 하는 것(미니맵, 조작 안내, 미니몹 콤보
  알림)은 걸어 다니는 씬이 직접 그리지 않고 별도 오버레이 씬이 논리 좌표로 그린다. 각 씬은
  `HudSource.getHudSnapshot()`(`src/game/hud.ts`)으로 제목/안내/월드 크기/플레이어·카메라 범위/
  표시점만 넘긴다. 씬 목록 맨 끝이라 항상 맨 위, 걸어 다니는 씬의 `create()`가 `ensureHudRunning()`으로
  한 번 띄우고, BattleScene이 떠 있으면 숨긴다. 미니맵은 좌상단(React 단축키 안내 줄 바로 아래) 150px
  폭 — 맵 이름, 바닥색(맵별), 포탈(파란 사각형), NPC(노랑), 명예의 전당(주황), 몬스터(네임드 빨강/
  커먼 주황/미니 보라), 현재 화면 범위(흰 테두리), 플레이어(흰 점). 예전에 좌상단에서 React 단축키
  안내 줄과 겹쳐 보이던 각 씬의 조작 안내 문구는 HUD 하단 중앙으로 옮겼다. 필드 원경 배경(12.12단계,
  scrollFactor 0)은 `fillCameraBackdrop()`으로 확대 배율을 반영해 계속 화면을 꽉 채운다.
- **몬스터 2배**: `scripts/seedMap.ts`의 스폰 구역을 12 → 24개(네임드 6/커먼 8/미니 10)로 늘림 — 신규
  구역 12개 전부 월드 안이고 플레이어 시작점·두 포탈에서 150px 이상 떨어진 것을 계산으로 확인.
  왕초보 들판은 절반(3/4/5=12개). 맵마다 4번 반복되던 배치 코드를 `populate(구역, 종 목록, 계층,
  티어)` 하나로 정리(구역마다 종을 번갈아 배치 — 기존과 같은 규칙). 재시딩 완료 — Firestore 데이터라
  코드 배포와 무관하게 즉시 적용됨. 스폰 쿨다운(19단계)은 스폰 인덱스별이라 개수 변화와 무관.
- **검증**: `npx tsc --noEmit` + `npm run build` 통과, dev 서버 에러 없음. 이번 세션엔 브라우저 창의
  로그인 기록이 없어 실제 화면 확인은 사용자가 직접 하기로 함 — 다음에 문제가 보고되면 확인할 곳:
  확대 배율(`WORLD_ZOOM`), 미니맵 위치(`HudScene`의 `MINIMAP_X/Y`), 타일/일러스트 필터.

**22단계 (완료, 별도 세션 — 렉 개선 + 서당 훈장님 문제 관리 + NPC 안내 문구)**:

- **"F: 이야기하기" 안내**: NPC 근처의 F키 안내가 머리 위 이름표를 가린다는 피드백 — 문구를
  "F: 상호작용" → "F: 이야기하기"로 바꾸고 대상 발밑 아래(`origin(0.5,0)`, 검은 테두리)에 띄움(첫마을/
  달빛나루/튜토리얼). 명예의 전당은 "F: 명예의 전당 보기" 그대로, 위치만 아래로. 튜토리얼 자모비 대사
  "NPC는 '상호작용'"도 "'이야기하기'"로(음성 카탈로그도 동일 수정).
- **렉 개선(21단계 직후 "몬스터가 많아져서 렉" 피드백)**: 실측 전 추정 원인은 몬스터 수보다 네임드마다
  붙은 `postFX` 글로우 — postFX는 효과 붙은 물체마다 **캔버스 전체 크기**로 한 번 더 그리는데, 21단계로
  캔버스가 4배(1600x1200)가 되고 네임드도 4→6마리가 돼 비용이 곱으로 커졌다. (1) 필드 네임드 몬스터는
  한 번만 만드는 방사형 그라데이션 오라 이미지(`Monster.ts`의 `named-monster-aura`)를 몬스터 뒤에 까는
  방식으로 교체 — 매 프레임 추가 계산 없음, `syncAura()`로 Y-정렬 직후 따라감. (2) 플레이어 칭호 빛/
  전투 화면 아바타 빛(물체 1~2개)은 `src/game/glow.ts`의 `setImageGlow()` — 물체 크기만큼만 그리는
  `preFX`로 교체(preFX는 원본 텍스처 해상도 기준이라 "화면에 보일 두께 ÷ 축소 배율"로 거리를 환산).
  (3) `RENDER_SCALE`을 고정 2에서 실제 표시 크기×기기 픽셀 밀도 기준 1/1.5/2 자동 선택으로
  (`constants.ts`의 `pickRenderScale`, 게임 시작 시 1회) — 1040px 높이·dpr 1 화면은 1.5. (4) 카메라
  범위에서 160px 넘게 떨어진 몬스터는 순찰 트윈 일시정지(`FieldScene.updatePatrolActivity`, 250ms
  간격 확인). (5) 미니맵은 초당 20번만 다시 그림. 몬스터 수(24)는 유지. **F9**로 화면 우하단에
  FPS/해상도 배율을 켜고 끌 수 있게 함(체감 확인용, 기본 숨김). 이번 세션엔 로그인된 게임 화면이 없어
  FPS 실측 전후 비교는 못 함 — 렉이 남으면 F9로 수치부터 확인.
- **서당 훈장님 문제 관리(관리자 전용)**: 첫마을 서당 훈장님(`npc_teacher`)에게 말을 걸면 — 관리자면
  `question-manager-opened` 이벤트로 React 관리 창(`QuestionManagerPanel.tsx`)이 열리고, 학생이면 고정
  1줄 + "오늘 복습할 단어가 N개 있구나…"(`srs.ts`의 `countDueItems`, `/play` 로딩 시점 기준이라 그 뒤
  전투로 줄어든 건 새로고침해야 반영) 대사. 관리자 여부(`registry.isAdmin`)는 `/characters`의 관리자
  버튼과 같은 UX 판단(`ADMIN_EMAILS` + 구글 로그인)이고, 실제 조회/저장은 신규
  `/api/admin/questions/{list,save,set-hidden}`이 매번 `requireAdmin()`으로 검증.
  - **문제 종류를 트랙 기준으로 표시**(`src/lib/questionAdmin.ts`의 `QUESTION_KINDS`): 어휘(표준)=
    common/vocab, 어휘(왕초보)=grayscale/vocab, 조사 넣기=grayscale/particleFill, 인사말 고르기=
    grayscale/greetingChoice — `play/page.tsx`의 트랙별 문제 필터와 같은 조합. 기존 90문제 전부 이 4종에
    정확히 들어맞는 것을 확인.
  - **수정 가능한 건 문장/뜻/보기 4개/정답뿐**: `word`는 학생 복습 기록(`vocabProgress/{word}`)의 키,
    종류는 어느 트랙이 받는지라 둘 다 생성 후 고정. 새 어휘 문제의 word는 정답 단어(기존 시딩 관례),
    같은 트랙(difficulty)에 같은 단어가 있으면 409(복습 기록이 섞이므로). 조사/인사말은 정답이 반복되므로
    word를 `{유형}_custom_{시각}` 내부 id로. 문서 id는 `{종류}_{시각}{랜덤}`, `create()`로 덮어쓰기 방지.
  - **삭제 대신 숨기기**(`VocabItem.hidden`, 신규): 숨긴 문제는 `play/page.tsx`가 모든 트랙 큐에서 뺀다.
  - **저장 전 검사**(클라이언트/서버 공용 `normalizeDraft`): 문장에 빈칸 `___` 필수, 보기 정확히 4개·
    빈칸/중복 없음, 정답은 보기 중 하나, 길이 제한. 저장하면 그 서버 인스턴스의 정답 캐시
    (`serverSpawn.ts`의 `invalidateAnswerCache`, 19단계 전투 재채점용)를 비움 — 다른 인스턴스는 최대
    60초 뒤 반영. 학생은 게임을 새로 열어야 바뀐 문제를 받는다.
  - **입력 중 단축키 충돌 2건 수정**: 관리 창이 열리면 `game.input.keyboard.enabled=false`(Phaser가
    WASD/스페이스/방향키를 preventDefault로 가로채 입력칸에 글자가 안 들어가는 문제), `GamePanels`의
    I/E/T/K… 단축키는 입력칸(input/textarea/select)에서는 무시.
  - 음성 카탈로그(18단계)의 훈장님 대사는 고정 1줄만 남김(2번째 줄은 학생별 동적 문장).
- **검증**: 저장 검사/종류 매핑/중복 조회 13개 항목(기존 90문제 전부 검사 통과 포함) 통과, 신규 API 3개
  토큰 없음/가짜 토큰 401, `npx tsc --noEmit` + `npm run build` 통과(경고 4개 그대로). 브라우저의 로그인
  계정에 캐릭터가 없어 게임 화면 진입은 못 했고, 관리 창은 관리자 구글 로그인이 필요해 실제 화면
  확인은 사용자 몫.

**23단계 (완료, 별도 세션 — 운영 Gemini 키 연결 준비 + 일일 퀘스트 + 꾸미기 아이템 + 포토존)**:

- **Gemini 키(운영)**: 점검 결과 `mal-moon` 프로젝트 Secret Manager에 시크릿이 하나도 없었고
  `apphosting.yaml`의 `GEMINI_API_KEY`도 주석 처리돼 있어, 배포된 글쓰기 트랙의 Gemini 기능("오늘의 한
  문장", 자모비 편지)은 지금까지 운영에서 작동하지 않았을 것. yaml에 `secret: GEMINI_API_KEY` 참조를
  활성화했다 — **시크릿이 없으면 다음 배포 빌드가 실패하므로 사용자가 먼저
  `firebase apphosting:secrets:set GEMINI_API_KEY --project mal-moon`을 실행해야 함**(키 값 입력은 사용자
  몫, 접근 권한 부여도 이 명령이 함께 물어봄).
- **일일 퀘스트(Q)**: `src/lib/dailyQuests.ts`(공용 정의) — 문제 10개 맞히기(50골드)/몬스터 5마리
  처치(50)/단어 1개 완성(80). 진행도는 `users/{uid}/trackProgress/{track}/dailyQuests/{KST 날짜}`에
  쌓여 자정에 자연히 리셋. 집계는 기존 게임플레이 API 트랜잭션 안에서 `addDailyQuestProgress()`
  (`FieldValue.increment`, 사전 읽기 불필요): `battle/result`(서버 재채점 정답 수, 승리 시 처치 1),
  `quickBattle/answer`(정답 1), `monster/record-defeat`(처치 1), `jamo/complete-challenge`(단어 1). 미니몹은
  업적과 같은 기준으로 처치에서 제외. `/api/quests/status`, `/api/quests/claim`(claimed 표시+골드 지급을
  한 트랜잭션에서 → 중복 수령 불가). `GamePanels`에 "퀘스트 (Q)" 탭(`QuestPanel.tsx`), 패널 폭 420→560.
- **꾸미기 아이템 = 방물장수 상점**: 지금까지 골드를 쓸 곳이 없었고 방물장수는 "보여드릴 물건이
  없네요"만 말했다 → 방물장수에게 말을 걸면 `CosmeticShopPanel`이 열려 골드로 산다. 17단계(완성형
  캐릭터 이미지)와 충돌하지 않도록 **캐릭터 그림과 위치를 맞출 필요 없는 것만**: 펫 3종(먹물 방울이
  300/꼬마 달토끼 400/꼬마 자모비 600 — 기존 자산 재사용, 새 그림 없음)과 발밑 오라 3종(벚꽃 200/달빛
  250/금빛 400 — 코드로 그린 방사형 빛). **능력치 없음**(전투력 무관). 목록은 `src/lib/cosmetics.ts`,
  가격/소지 검증은 서버(`src/lib/cosmeticServer.ts`의 `buyCosmetic`/`equipCosmetic`, 산 즉시 착용).
  `TrackProgressDoc`에 `ownedCosmetics`/`equippedCosmetics` 추가(골드가 트랙별이라 꾸미기도 트랙별, 기존
  문서는 normalize에서 빈 값). `Player.ts`가 `registry.equippedCosmetics`를 구독해 펫(옆에서 살짝 늦게
  따라오며 둥실, y 기준 앞뒤 정렬)과 오라(그림자 위 고정 깊이)를 그림 — 처음 값은 `setdata`, 이후는
  `changedata` 이벤트라 둘 다 구독. 펫 텍스처는 `preloadPlayerTextures`가 모든 걷는 씬에서 미리 로드.
  방물장수 음성 카탈로그 항목은 대사가 더 안 나와서 삭제.
  - **곁다리 수정**: `Player`의 registry 구독(칭호 빛 포함)이 씬 종료 때 해제되지 않아, 씬을 오갈 때마다
    사라진 Player의 핸들러가 쌓이던 문제를 SHUTDOWN 시 해제하도록 고침.
- **포토존(인증샷 공간)**: 첫마을 벚나무 옆(240,230)에 액자 모양 포토존 + "F: 기념사진 찍기" →
  `PhotoBoothPanel`. 확대/미니맵이 섞인 게임 화면을 캡처하는 대신 HTML 캔버스로 720x900 카드를 직접
  그림: 캐릭터 완성 이미지 + 착용 펫/오라, 닉네임·레벨·칭호, 완성한 단어/물리친 몬스터/달성한 업적 수,
  날짜, 배경 3종(한지/벚꽃/달빛). PNG 다운로드만(서버 업로드 없음 — 학생 데이터를 서버에 쌓지 않음).
  미니맵에 포토존 표시.
- **구조**: 신규 플레이어 API 4개는 처리 로직을 `dailyQuestServer.ts`/`cosmeticServer.ts` 함수로 빼고
  라우트는 `src/lib/playerAuth.ts`의 `handlePlayerRequest()`(토큰 검증+공통 에러 응답)로 얇게 —
  로그인 토큰 없이도 실제 Firestore 트랜잭션을 검증할 수 있게 하려는 분리.
- **검증**: 임시 사용자 문서(`users/zz_tmp_quest_verify`, 검증 후 recursiveDelete)로 실제 트랜잭션 17개
  항목 통과 — 여러 트랜잭션 진행도 누적, 보상 지급(골드 +50), 중복 수령 409, 목표 미달 400, 꾸미기 구매
  (골드 차감·소지·즉시 착용), 재구매 409, 골드 부족 400, 해제/칸 불일치/미소지 착용 거부, 꾸미기 필드
  없는 예전 문서에서도 정상 동작. 신규 API 4개 토큰 없음/가짜 토큰 401. 기념사진 카드/상점 화면은
  임시 미리보기 페이지로 컴파일까지 확인했으나 브라우저 창이 숨겨져 있어 화면 확인은 못 함(임시
  페이지 삭제). 게임 안 펫/오라 표시도 로그인된 화면이 없어 사용자 확인 필요. `npx tsc --noEmit` +
  `npm run build` 통과(경고 4개 그대로).

**8단계 이후 (미착수)**: 마을 씬 RTDB 실시간 동기화(다중 유저), 카카오/애플 로그인(12.14단계로 구글/이메일만 우선 추가, CLAUDE.md 원래 계획엔 카카오/애플도 후보로 있었음), 익명→정식 계정 `linkWithCredential()` 업그레이드(기존에 이미 존재하는 익명 테스트 계정들을 정식 계정으로 승격하는 마이그레이션 경로 — 이번엔 신규 로그인 흐름만 교체했고 기존 익명 계정 이전은 범위 밖), 장비 상점/가챠, Gumroad 연동, 전투력 랭킹(리더보드와 별개), 반복 퀘스트(자모 챌린지 자동 부여 포함), 시즌 패스, 최상급 자모 연동, 보스전 전용 연출(타이밍 액션형), **피부 전용 레이어 분리**(17단계로 레이어링 자체가 폐기되면서 피부톤 틴트도 전부 사라짐 — 이제 "의상까지 물드는 부작용"이 아니라 "피부톤 커스터마이징 자체가 렌더링에 미반영" 상태로 성격이 바뀜, 재도입하려면 프리셋별 피부톤 변형 원화가 별도로 필요), **중급/고급 사냥터 원경 패럴랙스 스크롤**(12.12단계로 정식 타일셋+원경은 반영됐으나, 코드베이스에 패럴랙스 패턴이 없어 우선 고정 배경으로 적용 — 카메라 이동보다 느리게 움직이는 연출은 추후 개선 항목), NPC 진화형 대화, 테스트 배포 공개 범위 제어(잠금 UI/상점·가챠 UI 숨김 등 — 해당 UI 자체가 아직 없어서 숨길 대상 없음), 한지 대화창 실제 텍스처 이미지 적용(현재는 CSS 그라데이션 근사, `DialoguePanel.tsx`의 `PAPER_LAYER` 상수만 교체하면 됨), 커스텀 도메인 연결 시 `layout.tsx`의 `SITE_URL`(metadataBase) 갱신, **레벨 15+ 구간 복장 확장**(17단계로 lv1~3(전 구간)이 프리셋별 완성형으로 통일됨, 그 이상 구간은 원화 준비 후), **프리셋-원화 헤어스타일 재매핑 여부**(12.11단계에서 발견한 불일치 — 남성 승려풍/여성 긴머리 프리셋은 완성형 이미지 자체가 그 헤어스타일을 안 쓰고 파일명 순서를 그대로 신뢰하기로 확정됨, 재작업 필요시 원화 재의뢰), **greetingChoice 실제 콘텐츠**(스키마만 존재, 12.5단계에서 의도적으로 제외), **발음 mp3/NPC 대사 음성 실제 콘텐츠 업로드**(단어 발음 파이프라인은 12.7단계, NPC 대사 파이프라인은 18단계에서 완료 — 둘 다 업로드 UI/API만 완성된 상태고 실제 음성 파일은 관리자가 직접 녹음해 올려야 함), **관리자 화면 실제 Google 로그인 최종 확인**(`/admin/roster`, `/admin/audio`, `/admin/report` 전부 샌드박스 한계로 API 레벨까지만 검증됨), **writing 백일장(정식 대회)**(명예의 전당 연동, 발표일 로직 등 — CLAUDE.md "작문 트랙 콘텐츠 설계"의 "후속" 섹션 참고, 12.9단계는 3개 일상 유형만 구현), **`UserDoc` 루트의 이제 안 쓰는 진행도 필드 제거 여부**(12.19단계로 게임플레이 API가 전부 `trackProgress`로 전환됐지만, `level`/`exp`/`gold`/`baseStats`/`traits` 등 루트 필드 자체는 안전을 우선해 그대로 남겨둠 — 운영 트래픽에서 충분히 안정성이 확인된 뒤 별도 세션에서 판단)
