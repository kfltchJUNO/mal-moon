"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type Phaser from "phaser";
import { onAuthStateChanged } from "firebase/auth";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { countDueItems, selectDueItems } from "@/lib/srs";
import { ADMIN_EMAILS } from "@/lib/adminEmails";
import { applyEquipmentBonus, computeEquipmentBonus } from "@/lib/equipment";
import { setBgmMuted, setBgmVolume } from "@/lib/bgm";
import { setSfxMuted, setSfxVolume } from "@/lib/sfx";
import { postWithAuth } from "@/lib/apiClient";
import { normalizeUserDoc, type UserDoc } from "@/types/user";
import { getContentType, type VocabItem, type VocabProgress } from "@/types/vocab";
import type { MapBgmKey, MapDoc, MapSpawnPoint } from "@/types/map";
import type { EquipmentDoc, EquipmentRarity, EquipmentSlot, InventoryItemDoc } from "@/types/equipment";
import { jamoInventoryDocId, type InkDropletDoc, type JamoInventoryDoc, type JamoTier, type WordChallengeDoc } from "@/types/jamo";
import {
  getCharacterDisplayName,
  getCharacterTrack,
  getPresetAppearance,
  type CharacterDoc,
  type Gender,
  type HairStyle,
  type EyeShape,
} from "@/types/character";
import { normalizeTrackProgressDoc, type TrackProgressDoc } from "@/types/trackProgress";
import type { AchievementDoc, UnlockedAchievementDoc } from "@/types/achievement";
import type { NpcVoiceLineDoc } from "@/types/npcVoice";
import CharacterPortraitHud from "@/components/CharacterPortraitHud";
import type { PlayerStats } from "@/game/entities/Player";
import type { MonsterConfig } from "@/game/entities/Monster";
import GamePanels from "@/components/GamePanels";
import QuickBattlePanel from "@/components/QuickBattlePanel";
import IntroCutscene from "@/components/IntroCutscene";
import HallOfFamePanel from "@/components/panels/HallOfFamePanel";
import DialoguePanel from "@/components/panels/DialoguePanel";
import QuestionManagerPanel from "@/components/panels/QuestionManagerPanel";
import CosmeticShopPanel from "@/components/panels/CosmeticShopPanel";
import PhotoBoothPanel, { type PhotoBoothInfo } from "@/components/panels/PhotoBoothPanel";
import { characterAssetUrl, resolveCharacterTextureKey } from "@/lib/characterLayers";
import AchievementToast, { type AchievementToastItem } from "@/components/AchievementToast";
import type { EquipResult } from "@/components/panels/InventoryPanel";
import type { NpcDialoguePayload } from "@/types/dialogue";

// 15단계(도전 과제/도감): defeatedMonsters 서브컬렉션 문서 형태 — GamePanels.tsx의 동일 로컬
// 타입과 일치시켜야 한다(공용 타입 파일을 새로 만들 만큼 크지 않아 두 곳에 동일하게 유지).
interface DefeatedMonsterDoc {
  name: string;
  firstDefeatedAt: number;
}

const PhaserGame = dynamic(() => import("@/game/PhaserGame"), { ssr: false });

const INTERMEDIATE_MAP_ID = "intermediate-field";
const ADVANCED_MAP_ID = "advanced-field";
// 13단계(신규 마을 파일럿: 달빛나루) — 마을은 사냥터가 아니라 requiredLevel만 필요하다
// (TownScene.checkMoonlitPortPortal 참고, spawnPoints/bgmKey는 fetch는 하되 실제로 안 쓴다).
const MOONLIT_PORT_MAP_ID = "moonlit-port";

const QUEUE_SIZE = 20;
const MAP_ID = "beginner-field";
// 대규모 확장 2단계: absoluteBeginner 트랙 유저의 기본 진입 사냥터. track 기준으로 어떤 mapId를
// fetch할지만 여기서 결정하고, FieldScene 자체는 어떤 맵인지 모르는 registry 기반 범용 구조라
// 씬 쪽 변경은 필요 없다.
const GRAYSCALE_MAP_ID = "grayscale-field";

// Firestore 컬렉션 조회 결과는 문서 ID 기준 정렬이라, 서로 다른 콘텐츠 유형이 doc ID 접두어별로
// 뭉쳐서 나온다(예: grayscale_* 20개가 particleFill_* 20개보다 항상 먼저 옴). selectDueItems가
// 진행도 없는(fresh) 항목은 입력 순서를 그대로 유지하므로, 셔플 없이 그대로 넘기면 QUEUE_SIZE가
// 앞쪽 그룹만으로 다 채워져 콘텐츠 유형이 섞이지 않는다 — fetch 직후 한 번 섞어서 해결한다.
function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export default function PlayPage() {
  const router = useRouter();
  const [uid, setUid] = useState<string | null>(null);
  const [characterGender, setCharacterGender] = useState<Gender | null>(null);
  const [characterHairStyle, setCharacterHairStyle] = useState<HairStyle | null>(null);
  const [characterEyeShape, setCharacterEyeShape] = useState<EyeShape | null>(null);
  const [characterSkinTone, setCharacterSkinTone] = useState<number | null>(null);
  const [characterHairColor, setCharacterHairColor] = useState<string | null>(null);
  const [characterId, setCharacterId] = useState<string | null>(null);
  const [characterNickname, setCharacterNickname] = useState<string | null>(null);
  const [characterOutfitTier, setCharacterOutfitTier] = useState<number>(1);
  // 12.19단계(API 전환): 활성 캐릭터가 묶인 트랙의 진행도(레벨/골드/장비/특성/스킬 등) 전체 —
  // 12.18단계까지는 레벨 하나만 따로 읽었지만, 이제 게임플레이 API 전부가 이 문서를 실제로
  // 읽고 쓰므로 UserDoc 대신 이 state가 진행도의 단일 진실 공급원이 된다.
  const [trackProgress, setTrackProgress] = useState<TrackProgressDoc | null>(null);
  // undefined = 아직 캐릭터 문서를 못 불러옴, null = 불러왔지만 대기 중인 선물 없음, number = 대기 중
  const [characterPendingOutfitTier, setCharacterPendingOutfitTier] = useState<number | null | undefined>(undefined);
  const [queue, setQueue] = useState<VocabItem[] | null>(null);
  // 22단계: 서당 훈장님 대사("오늘 복습할 단어가 N개")와 관리자용 문제 관리 창.
  const [dueReviewCount, setDueReviewCount] = useState(0);
  const [showQuestionManager, setShowQuestionManager] = useState(false);
  const [showCosmeticShop, setShowCosmeticShop] = useState(false);
  const [showPhotoBooth, setShowPhotoBooth] = useState(false);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [defaultMapId, setDefaultMapId] = useState<string | null>(null);
  const [mapSpawnPoints, setMapSpawnPoints] = useState<MapSpawnPoint[] | null>(null);
  const [mapBgmKey, setMapBgmKey] = useState<MapBgmKey | null>(null);
  const [intermediateFieldRequiredLevel, setIntermediateFieldRequiredLevel] = useState<number | null>(null);
  const [intermediateMapSpawnPoints, setIntermediateMapSpawnPoints] = useState<MapSpawnPoint[] | null>(null);
  const [intermediateMapBgmKey, setIntermediateMapBgmKey] = useState<MapBgmKey | null>(null);
  const [advancedMapSpawnPoints, setAdvancedMapSpawnPoints] = useState<MapSpawnPoint[] | null>(null);
  const [advancedMapBgmKey, setAdvancedMapBgmKey] = useState<MapBgmKey | null>(null);
  const [advancedFieldRequiredLevel, setAdvancedFieldRequiredLevel] = useState<number | null>(null);
  const [moonlitPortRequiredLevel, setMoonlitPortRequiredLevel] = useState<number | null>(null);
  const [equipmentCatalog, setEquipmentCatalog] = useState<Record<string, EquipmentDoc> | null>(null);
  const [inventory, setInventory] = useState<Record<string, InventoryItemDoc> | null>(null);
  const [wordChallenges, setWordChallenges] = useState<Record<string, WordChallengeDoc> | null>(null);
  const [jamoInventory, setJamoInventory] = useState<Record<string, JamoInventoryDoc> | null>(null);
  const [inkDroplets, setInkDroplets] = useState<Record<string, InkDropletDoc> | null>(null);
  // 15단계(도전 과제/도감)
  const [achievements, setAchievements] = useState<Record<string, AchievementDoc> | null>(null);
  const [unlockedAchievements, setUnlockedAchievements] = useState<Record<string, UnlockedAchievementDoc> | null>(
    null
  );
  const [defeatedMonsters, setDefeatedMonsters] = useState<Record<string, DefeatedMonsterDoc> | null>(null);
  const [achievementToastQueue, setAchievementToastQueue] = useState<AchievementToastItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [gameInstance, setGameInstance] = useState<Phaser.Game | null>(null);
  const [quickBattleMonster, setQuickBattleMonster] = useState<MonsterConfig | null>(null);
  const [showCutscene, setShowCutscene] = useState(false);
  const [showHallOfFame, setShowHallOfFame] = useState(false);
  const [npcDialogue, setNpcDialogue] = useState<NpcDialoguePayload | null>(null);
  // 18단계(NPC 대사 음성 업로드): npcId → 카탈로그 줄 번호별 오디오 URL. npcVoiceLines 컬렉션은
  // achievements/wordChallenges와 마찬가지로 공개 톱레벨 컬렉션이라 다른 카탈로그들과 함께
  // 아래 큰 데이터 로딩 useEffect에서 한 번에 fetch한다.
  const [npcVoiceMap, setNpcVoiceMap] = useState<Record<string, (string | null)[]>>({});
  // 최초 로드 시점의 hasSeenIntro를 한 번만 기억 — "다시보기"로 컷신을 다시 봐도
  // 이 값은 false로 안 바뀌므로, 컷신이 끝났을 때 튜토리얼로 보낼지(최초뿐) 판단하는 기준이 된다.
  const isFirstTimeIntroRef = useRef<boolean | null>(null);

  // 12.14단계: 홈(/)의 익명 로그인 자동 발급이 폐기되면서, 로그인 없이 이 화면에 직접
  // 진입하면(북마크, 새로고침, 로그아웃 직후 등) 더 이상 새 익명 계정을 만들어주지 않는다 —
  // 홈으로 돌려보내 실제 로그인(구글/이메일)을 거치게 한다.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setUid(user.uid);
      } else {
        router.replace("/");
      }
    });
    return unsubscribe;
  }, [router]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;

    (async () => {
      try {
        const itemsSnap = await getDocs(collection(db, "vocabulary_items"));
        const items = itemsSnap.docs.map((d) => d.data() as VocabItem);

        const userSnap = await getDoc(doc(db, "users", uid));
        const loadedUserDoc = normalizeUserDoc(userSnap.data() as Partial<UserDoc> | undefined);

        // writing 트랙은 전투/자모 시스템이 없는 별도 허브(/writing)로 진입한다 — RPG 캐릭터가
        // 필요 없으므로 activeCharacterId 가드보다 먼저 분기한다(CLAUDE.md "작문 트랙" 참고).
        if (loadedUserDoc.track === "writing") {
          router.replace("/writing");
          return;
        }

        // 캐릭터를 아직 생성/선택하지 않았으면(7단계 흐름 가드) 캐릭터 선택 화면으로 되돌린다
        if (!loadedUserDoc.activeCharacterId) {
          router.replace("/characters");
          return;
        }
        const characterSnap = await getDoc(doc(db, "users", uid, "characters", loadedUserDoc.activeCharacterId));
        const characterData = characterSnap.data() as CharacterDoc | undefined;
        if (!characterData) {
          router.replace("/characters");
          return;
        }

        // 12.19단계(API 전환): 활성 캐릭터의 트랙을 여기서 한 번 확정 — 이후 진행도/서브컬렉션
        // 전부 이 트랙의 trackProgress 문서 하위에서 읽는다. 문서가 아직 없으면(레거시 캐릭터
        // 등) 기본값으로 정규화 — character/select가 이미 셀프힐링으로 대부분 생성해두지만,
        // 방어적으로 한 번 더 처리한다.
        const activeTrack = getCharacterTrack(characterData);
        const trackProgressDocRef = doc(db, "users", uid, "trackProgress", activeTrack);
        const trackProgressSnap = await getDoc(trackProgressDocRef);
        const loadedTrackProgress = normalizeTrackProgressDoc(
          trackProgressSnap.data() as Partial<TrackProgressDoc> | undefined
        );

        const progressSnap = await getDocs(collection(trackProgressDocRef, "vocabProgress"));
        const progressMap: Record<string, VocabProgress> = {};
        progressSnap.docs.forEach((d) => {
          progressMap[d.id] = d.data() as VocabProgress;
        });

        // absoluteBeginner 트랙은 전용 grayscale-field로, 그 외(standard/writing)는 기존
        // beginner-field 그대로 — 리그레션 없음(오늘과 100% 동일한 사냥터).
        // 12.19단계: 계정 루트의 loadedUserDoc.track(학번 배정 트랙, 캐릭터 무관 단일 값) 대신
        // 활성 캐릭터가 실제로 묶인 activeTrack 기준으로 판단 — 다중 트랙 계정에서 2번째/3번째
        // 캐릭터로 플레이할 때도 그 캐릭터의 실제 트랙에 맞는 콘텐츠가 나오도록 한다.
        const resolvedMapId = activeTrack === "absoluteBeginner" ? GRAYSCALE_MAP_ID : MAP_ID;
        const mapSnap = await getDoc(doc(db, "maps", resolvedMapId));
        const mapData = mapSnap.exists() ? (mapSnap.data() as MapDoc) : null;
        const spawnPoints = mapData?.spawnPoints ?? [];
        const bgmKey = mapData?.bgmKey ?? "field_beginner";

        // 중급/고급 사냥터 — 실 콘텐츠 구축(요청 세션) 이후로는 requiredLevel뿐 아니라
        // spawnPoints/bgmKey까지 미리 fetch해서 registry에 심어둔다(TownScene/FieldScene의 포탈
        // 전환 로직이 목적지 데이터로 mapSpawnPoints/mapBgmKey를 갈아끼우는 방식이라 필요).
        const intermediateMapSnap = await getDoc(doc(db, "maps", INTERMEDIATE_MAP_ID));
        const intermediateMapData = intermediateMapSnap.exists() ? (intermediateMapSnap.data() as MapDoc) : null;
        const intermediateRequiredLevel = intermediateMapData?.requiredLevel ?? 5;
        const intermediateSpawnPoints = intermediateMapData?.spawnPoints ?? [];
        const intermediateBgmKey = intermediateMapData?.bgmKey ?? "field_intermediate";

        const advancedMapSnap = await getDoc(doc(db, "maps", ADVANCED_MAP_ID));
        const advancedMapData = advancedMapSnap.exists() ? (advancedMapSnap.data() as MapDoc) : null;
        const advancedRequiredLevel = advancedMapData?.requiredLevel ?? 10;
        const advancedSpawnPoints = advancedMapData?.spawnPoints ?? [];
        const advancedBgmKey = advancedMapData?.bgmKey ?? "field_advanced";

        // 13단계: 달빛나루는 사냥터가 아니라 requiredLevel 게이팅에만 쓰이므로 그 값만 뽑아쓴다.
        const moonlitPortMapSnap = await getDoc(doc(db, "maps", MOONLIT_PORT_MAP_ID));
        const moonlitPortMapData = moonlitPortMapSnap.exists() ? (moonlitPortMapSnap.data() as MapDoc) : null;
        const moonlitPortRequiredLevelValue = moonlitPortMapData?.requiredLevel ?? 15;

        const equipmentSnap = await getDocs(collection(db, "equipment"));
        const catalog: Record<string, EquipmentDoc> = {};
        equipmentSnap.docs.forEach((d) => {
          catalog[d.id] = d.data() as EquipmentDoc;
        });

        const inventorySnap = await getDocs(collection(trackProgressDocRef, "inventory"));
        const inventoryMap: Record<string, InventoryItemDoc> = {};
        inventorySnap.docs.forEach((d) => {
          inventoryMap[d.id] = d.data() as InventoryItemDoc;
        });

        const wordChallengesSnap = await getDocs(collection(db, "wordChallenges"));
        const wordChallengeMap: Record<string, WordChallengeDoc> = {};
        wordChallengesSnap.docs.forEach((d) => {
          const challenge = d.data() as WordChallengeDoc;
          // absoluteBeginner는 grayscale 티어만, 그 외는 오늘과 동일하게 grayscale 제외 전부.
          const isGrayscale = challenge.tier === "grayscale";
          if (activeTrack === "absoluteBeginner" ? isGrayscale : !isGrayscale) {
            wordChallengeMap[d.id] = challenge;
          }
        });

        const jamoInventorySnap = await getDocs(collection(trackProgressDocRef, "jamoInventory"));
        const jamoInventoryMap: Record<string, JamoInventoryDoc> = {};
        jamoInventorySnap.docs.forEach((d) => {
          jamoInventoryMap[d.id] = d.data() as JamoInventoryDoc;
        });

        const inkDropletsSnap = await getDocs(collection(trackProgressDocRef, "inkDroplets"));
        const inkDropletsMap: Record<string, InkDropletDoc> = {};
        inkDropletsSnap.docs.forEach((d) => {
          inkDropletsMap[d.id] = d.data() as InkDropletDoc;
        });

        // 15단계(도전 과제/도감): 업적 카탈로그는 equipment/wordChallenges와 동일하게 공개
        // 톱레벨 컬렉션(트랙 무관), 잠금해제 기록/처치 몬스터는 jamoInventory 등과 동일하게
        // 활성 트랙의 trackProgress 하위 서브컬렉션.
        const achievementsSnap = await getDocs(collection(db, "achievements"));
        const achievementsMap: Record<string, AchievementDoc> = {};
        achievementsSnap.docs.forEach((d) => {
          achievementsMap[d.id] = d.data() as AchievementDoc;
        });

        const unlockedAchievementsSnap = await getDocs(collection(trackProgressDocRef, "unlockedAchievements"));
        const unlockedAchievementsMap: Record<string, UnlockedAchievementDoc> = {};
        unlockedAchievementsSnap.docs.forEach((d) => {
          unlockedAchievementsMap[d.id] = d.data() as UnlockedAchievementDoc;
        });

        const defeatedMonstersSnap = await getDocs(collection(trackProgressDocRef, "defeatedMonsters"));
        const defeatedMonstersMap: Record<string, DefeatedMonsterDoc> = {};
        defeatedMonstersSnap.docs.forEach((d) => {
          defeatedMonstersMap[d.id] = d.data() as DefeatedMonsterDoc;
        });

        // 18단계(NPC 대사 음성 업로드): 대사 텍스트는 씬 파일에 있어 Firestore엔 없고, 이 컬렉션은
        // npcId+lineIndex별 오디오 URL만 담는다 — 문서 하나하나가 "줄 하나"라 배열로 재조립한다.
        const npcVoiceSnap = await getDocs(collection(db, "npcVoiceLines"));
        const npcVoiceMapValue: Record<string, (string | null)[]> = {};
        npcVoiceSnap.docs.forEach((d) => {
          const data = d.data() as NpcVoiceLineDoc;
          if (!npcVoiceMapValue[data.npcId]) npcVoiceMapValue[data.npcId] = [];
          npcVoiceMapValue[data.npcId][data.lineIndex] = data.voiceAudioUrl;
        });

        if (cancelled) return;
        const appearance = getPresetAppearance(characterData.presetId);
        // absoluteBeginner는 조사 넣기/인사말 고르기 + difficulty:"grayscale"인 뜻 맞추기 어휘까지
        // 섞어서 출제, 그 외는 기존 vocab(grayscale 제외)만 — 기존에 시딩된 데이터는 전부 vocab
        // 기본값+grayscale 아닌 difficulty라 standard 유저는 오늘과 100% 동일한 문제 집합을 본다.
        // 22단계: 관리자가 훈장님 문제 관리 창에서 숨긴 문제는 어느 트랙에도 내지 않는다.
        const filteredItems = items.filter((item) => {
          if (item.hidden) return false;
          const contentType = getContentType(item);
          if (activeTrack === "absoluteBeginner") {
            return (
              contentType === "particleFill" ||
              contentType === "greetingChoice" ||
              (contentType === "vocab" && item.difficulty === "grayscale")
            );
          }
          return contentType === "vocab" && item.difficulty !== "grayscale";
        });
        setQueue(selectDueItems(shuffleArray(filteredItems), progressMap, QUEUE_SIZE));
        setDueReviewCount(countDueItems(filteredItems, progressMap));
        setUserDoc(loadedUserDoc);
        setCharacterGender(appearance.gender);
        setCharacterHairStyle(appearance.hairStyle);
        setCharacterEyeShape(appearance.eyeShape);
        setCharacterSkinTone(appearance.skinTone);
        setCharacterHairColor(appearance.hairColor);
        setCharacterId(loadedUserDoc.activeCharacterId);
        setCharacterNickname(characterData.nickname);
        setCharacterOutfitTier(characterData.outfitTier ?? 1);
        setCharacterPendingOutfitTier(characterData.pendingOutfitTier ?? null);
        setTrackProgress(loadedTrackProgress);
        setDefaultMapId(resolvedMapId);
        setMapSpawnPoints(spawnPoints);
        setMapBgmKey(bgmKey);
        setIntermediateFieldRequiredLevel(intermediateRequiredLevel);
        setIntermediateMapSpawnPoints(intermediateSpawnPoints);
        setIntermediateMapBgmKey(intermediateBgmKey);
        setAdvancedMapSpawnPoints(advancedSpawnPoints);
        setAdvancedMapBgmKey(advancedBgmKey);
        setAdvancedFieldRequiredLevel(advancedRequiredLevel);
        setMoonlitPortRequiredLevel(moonlitPortRequiredLevelValue);
        setEquipmentCatalog(catalog);
        setInventory(inventoryMap);
        setWordChallenges(wordChallengeMap);
        setJamoInventory(jamoInventoryMap);
        setInkDroplets(inkDropletsMap);
        setAchievements(achievementsMap);
        setUnlockedAchievements(unlockedAchievementsMap);
        setDefeatedMonsters(defeatedMonstersMap);
        setNpcVoiceMap(npcVoiceMapValue);
      } catch (err) {
        console.error("[play] 데이터 로드 실패", err);
        if (!cancelled) {
          setError("게임 데이터를 불러오지 못했습니다. Firestore 규칙/시딩 상태를 확인하세요.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [uid, router]);

  // Firestore에서 불러온(또는 설정 패널에서 갱신된) 볼륨/음소거 값을 bgm.ts/sfx.ts의 재생
  // 로직이 실제로 참조하도록 동기화. PhaserGame은 userDoc이 로드된 후에만 마운트되므로
  // FieldScene이 첫 BGM을 재생하기 전에 이미 반영돼 있다.
  useEffect(() => {
    const settings = userDoc?.settings;
    if (!settings) return;
    setBgmVolume(settings.bgmVolume);
    setBgmMuted(settings.bgmMuted);
    setSfxVolume(settings.sfxVolume);
    setSfxMuted(settings.sfxMuted);
    // handleUserDocChange({...prev, ...partial})는 partial에 settings가 없으면 참조를 그대로
    // 유지하므로, 이 배열은 실제 설정값이 바뀔 때만(초기 로드 + 설정 패널 변경) 재실행된다.
  }, [userDoc?.settings]);

  // 15단계(도전 과제): battle/result·jamo/complete-challenge·monster/record-defeat 등 여러
  // API가 공통으로 돌려주는 unlockedAchievements([{id,title}])를 (1) unlockedAchievements
  // state에 기록하고 (2) AchievementToast 큐에 올리는 공용 헬퍼 — game.events 경로(BattleScene/
  // QuickBattlePanel)와 순수 React 콜백 경로(JamoPanel) 양쪽에서 재사용한다.
  function pushUnlockedAchievements(list: { id: string; title: string }[]) {
    if (list.length === 0) return;
    setUnlockedAchievements((prev) => {
      if (!prev) return prev;
      const next = { ...prev };
      list.forEach((a) => {
        next[a.id] = { unlockedAt: Date.now() };
      });
      return next;
    });
    setAchievementToastQueue((prev) => [
      ...prev,
      ...list.map((a, i) => ({
        key: `${a.id}-${Date.now()}-${i}`,
        title: a.title,
        iconKey: achievements?.[a.id]?.iconKey,
      })),
    ]);
  }

  function handleAchievementsUnlocked(list: { id: string; title: string }[]) {
    pushUnlockedAchievements(list);
  }

  function handleAchievementToastDismiss(key: string) {
    setAchievementToastQueue((prev) => prev.filter((item) => item.key !== key));
  }

  // BattleScene이 전투 결과 후 game.events로 쏘는 요약 갱신을 React 상태에도 반영.
  // 12.19단계(API 전환): battle/result가 돌려주는 level/exp/gold/traitPoints/skillPoints/
  // combatPower는 이제 trackProgress 필드라 trackProgress state에 patch한다.
  // jamoDropped는 이 문서 필드가 아니라서 분리해서 jamoInventory state에 반영한다.
  // outfitGiftTier(11단계)도 이 문서 필드가 아니라 캐릭터 문서 값이라 별도 state로 분리 —
  // 이 배틀에서 레벨 5/10을 막 넘겼을 때만 채워지고, 그 즉시(페이지 재방문 없이) 다음 마을
  // 진입 시 자모비 이벤트가 뜨도록 characterPendingOutfitTier를 갱신한다.
  // 15단계: unlockedAchievements(battle/result 승리, QuickBattlePanel의 monster/record-defeat
  // fire-and-forget 후속 호출 둘 다 이 채널로 쏜다)도 함께 처리.
  useEffect(() => {
    if (!gameInstance) return;
    const handler = (
      payload: Partial<TrackProgressDoc> & {
        jamoDropped?: { jamo: string; tier: JamoTier } | null;
        outfitGiftTier?: number | null;
        unlockedAchievements?: { id: string; title: string }[];
      }
    ) => {
      const { jamoDropped, outfitGiftTier, unlockedAchievements: unlocked, ...progressPatch } = payload;
      setTrackProgress((prev) => (prev ? { ...prev, ...progressPatch } : prev));
      if (jamoDropped) {
        const docId = jamoInventoryDocId(jamoDropped.tier, jamoDropped.jamo);
        setJamoInventory((prev) => {
          if (!prev) return prev;
          const existing = prev[docId]?.count ?? 0;
          return { ...prev, [docId]: { count: existing + 1 } };
        });
      }
      if (outfitGiftTier) {
        setCharacterPendingOutfitTier(outfitGiftTier);
      }
      if (unlocked && unlocked.length > 0) {
        pushUnlockedAchievements(unlocked);
      }
    };
    gameInstance.events.on("user-summary-updated", handler);
    return () => {
      gameInstance.events.off("user-summary-updated", handler);
    };
    // pushUnlockedAchievements는 렌더마다 새로 만들어지는 일반 함수라 의존성에 넣으면 매 렌더마다
    // 이벤트 재구독이 일어난다 — achievements는 게임이 마운트되기 전(로딩 가드)에 이미 로드가
    // 끝나 있어 이 핸들러가 참조하는 값은 항상 최신이다(다른 핸들러 useEffect들과 동일 패턴).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameInstance]);

  // characterPendingOutfitTier가 바뀔 때마다(초기 로드 + 방금 위 핸들러가 새 선물을 감지했을 때)
  // registry에 반영 — TownScene이 다음 create() 때 이 값을 읽어 자모비 선물 이벤트를 띄운다.
  // equippedTitleRarity와 동일한 "React state → registry.set()" 패턴(Phaser changedata 이벤트로 전파).
  useEffect(() => {
    if (characterPendingOutfitTier === undefined) return;
    gameInstance?.registry.set("characterPendingOutfitTier", characterPendingOutfitTier);
  }, [gameInstance, characterPendingOutfitTier]);

  useEffect(() => {
    gameInstance?.registry.set("characterOutfitTier", characterOutfitTier);
  }, [gameInstance, characterOutfitTier]);

  // 커먼몹 접촉 시 FieldScene이 쏘는 이벤트를 받아 QuickBattlePanel 오버레이를 띄운다.
  // 미니몹 처치 보상(mini-monster-drop)도 같은 자리에서 받아 inkDroplets state에 반영.
  useEffect(() => {
    if (!gameInstance) return;
    const handleQuickBattleStarted = (payload: { monsterConfig: MonsterConfig }) => {
      setQuickBattleMonster(payload.monsterConfig);
      gameInstance.registry.set("uiPanelOpen", true);
    };
    const handleMiniMonsterDrop = (payload: { dropAmount: number; tier: string }) => {
      setInkDroplets((prev) => {
        if (!prev) return prev;
        const existing = prev[payload.tier]?.count ?? 0;
        return { ...prev, [payload.tier]: { count: existing + payload.dropAmount } };
      });
    };
    gameInstance.events.on("quick-battle-started", handleQuickBattleStarted);
    gameInstance.events.on("mini-monster-drop", handleMiniMonsterDrop);
    return () => {
      gameInstance.events.off("quick-battle-started", handleQuickBattleStarted);
      gameInstance.events.off("mini-monster-drop", handleMiniMonsterDrop);
    };
  }, [gameInstance]);

  function handleQuickBattleClose() {
    setQuickBattleMonster(null);
    gameInstance?.registry.set("uiPanelOpen", false);
  }

  // userDoc이 처음 로드된 그 순간에만 컷신 자동 표시 여부를 판단한다(이후 handleUserDocChange로
  // userDoc이 갱신될 때마다 재판단하면 안 되므로 ref로 한 번만 기록).
  useEffect(() => {
    if (!userDoc || isFirstTimeIntroRef.current !== null) return;
    isFirstTimeIntroRef.current = !userDoc.hasSeenIntro;
    if (!userDoc.hasSeenIntro) setShowCutscene(true);
  }, [userDoc]);

  // gameInstance가 준비되는 시점이 showCutscene=true보다 늦을 수 있어(신규 유저 최초 자동 표시),
  // 준비되는 즉시 한 번 더 반영한다 — 닫힐 때는 각 close 핸들러가 명시적으로 false를 설정한다.
  useEffect(() => {
    if (!gameInstance) return;
    if (showCutscene || showHallOfFame || npcDialogue) gameInstance.registry.set("uiPanelOpen", true);
  }, [gameInstance, showCutscene, showHallOfFame, npcDialogue]);

  // 컷신은 스킵/완주 둘 다 이 핸들러로 들어온다. 최초 시청(다시보기가 아닌 경우)일 때만
  // hasSeenIntro를 서버에 기록하고 튜토리얼 존으로 전환한다.
  async function handleCutsceneClose() {
    setShowCutscene(false);
    gameInstance?.registry.set("uiPanelOpen", false);
    const wasFirstTime = isFirstTimeIntroRef.current;
    if (wasFirstTime && userDoc && !userDoc.hasSeenIntro) {
      await postWithAuth("/api/user/mark-intro-seen", {});
      setUserDoc((prev) => (prev ? { ...prev, hasSeenIntro: true } : prev));
      // gameInstance.scene(전역 SceneManager)의 start()는 "현재 씬"이라는 개념이 없어서
      // 호출한 씬을 자동으로 멈춰주지 않는다(씬 내부의 this.scene.start()와 다름) — 그대로 두면
      // TownScene이 TutorialScene 밑에서 계속 돌아간다. 명시적으로 먼저 멈춰야 한다.
      gameInstance?.scene.stop("TownScene");
      gameInstance?.scene.start("TutorialScene");
    }
  }

  function handleReplayCutscene() {
    setShowCutscene(true);
    gameInstance?.registry.set("uiPanelOpen", true);
  }

  // TownScene이 명예의 전당 표지 상호작용 시 쏘는 이벤트
  useEffect(() => {
    if (!gameInstance) return;
    const handler = () => {
      setShowHallOfFame(true);
      gameInstance.registry.set("uiPanelOpen", true);
    };
    gameInstance.events.on("hall-of-fame-opened", handler);
    return () => {
      gameInstance.events.off("hall-of-fame-opened", handler);
    };
  }, [gameInstance]);

  function handleHallOfFameClose() {
    setShowHallOfFame(false);
    gameInstance?.registry.set("uiPanelOpen", false);
  }

  // 22단계(서당 훈장님 문제 관리): 훈장님 대사/관리 창이 쓸 값을 registry로 넘긴다. isAdmin은 UX용
  // 판단일 뿐(관리 창을 열지 일반 대사를 보여줄지) — 실제 문제 조회/저장은 서버 requireAdmin()이 검증한다.
  useEffect(() => {
    if (!gameInstance) return;
    const user = auth.currentUser;
    const isAdmin =
      !!user?.email &&
      ADMIN_EMAILS.includes(user.email) &&
      user.providerData.some((provider) => provider.providerId === "google.com");
    gameInstance.registry.set("isAdmin", isAdmin);
    gameInstance.registry.set("dueReviewCount", dueReviewCount);
  }, [gameInstance, dueReviewCount]);

  // 관리 창에 글자를 입력하는 동안 Phaser가 WASD/스페이스/방향키를 가로채지(preventDefault) 않도록
  // 게임 키보드 입력을 잠시 끈다.
  useEffect(() => {
    if (!gameInstance) return;
    const handler = () => {
      setShowQuestionManager(true);
      gameInstance.registry.set("uiPanelOpen", true);
      if (gameInstance.input.keyboard) gameInstance.input.keyboard.enabled = false;
    };
    gameInstance.events.on("question-manager-opened", handler);
    return () => {
      gameInstance.events.off("question-manager-opened", handler);
    };
  }, [gameInstance]);

  // 23단계(인증샷 공간): 첫마을 포토존 → 기념사진 카드
  useEffect(() => {
    if (!gameInstance) return;
    const handler = () => {
      setShowPhotoBooth(true);
      gameInstance.registry.set("uiPanelOpen", true);
    };
    gameInstance.events.on("photo-zone-opened", handler);
    return () => {
      gameInstance.events.off("photo-zone-opened", handler);
    };
  }, [gameInstance]);

  function handlePhotoBoothClose() {
    setShowPhotoBooth(false);
    gameInstance?.registry.set("uiPanelOpen", false);
  }

  // 23단계: 첫마을 방물장수 = 꾸미기 상점
  useEffect(() => {
    if (!gameInstance) return;
    const handler = () => {
      setShowCosmeticShop(true);
      gameInstance.registry.set("uiPanelOpen", true);
    };
    gameInstance.events.on("cosmetic-shop-opened", handler);
    return () => {
      gameInstance.events.off("cosmetic-shop-opened", handler);
    };
  }, [gameInstance]);

  function handleCosmeticShopClose() {
    setShowCosmeticShop(false);
    gameInstance?.registry.set("uiPanelOpen", false);
  }

  function handleQuestionManagerClose() {
    setShowQuestionManager(false);
    if (gameInstance?.input.keyboard) gameInstance.input.keyboard.enabled = true;
    gameInstance?.registry.set("uiPanelOpen", false);
  }

  // TownScene이 NPC 상호작용 시 쏘는 이벤트 — 한지 대화창(DialoguePanel) 오픈
  useEffect(() => {
    if (!gameInstance) return;
    const handler = (payload: NpcDialoguePayload) => {
      setNpcDialogue(payload);
      gameInstance.registry.set("uiPanelOpen", true);
    };
    gameInstance.events.on("npc-dialogue-opened", handler);
    return () => {
      gameInstance.events.off("npc-dialogue-opened", handler);
    };
  }, [gameInstance]);

  // 11단계: 자모비 선물 대사였으면 대사가 완전히 끝난 시점에 claim-outfit-gift를 호출해
  // outfitTier를 확정 반영한다("대사 종료 시 새 복장 자동 장착" 결정사항) — TownScene에는
  // "outfit-gift-claimed" 이벤트로 알려 Player.applyOutfitTier()가 실제 스프라이트를 바꾸고
  // 반짝임 이펙트를 재생하게 한다.
  function handleNpcDialogueClose() {
    const outfitGift = npcDialogue?.outfitGift;
    setNpcDialogue(null);
    gameInstance?.registry.set("uiPanelOpen", false);

    if (outfitGift) {
      void postWithAuth<{ outfitTier: number }>("/api/character/claim-outfit-gift", {
        characterId: outfitGift.characterId,
      }).then((result) => {
        if (!result.ok) {
          console.error("[play] 복장 선물 확정 실패", result.error);
          return;
        }
        setCharacterOutfitTier(result.data.outfitTier);
        setCharacterPendingOutfitTier(null);
        gameInstance?.events.emit("outfit-gift-claimed", { tier: result.data.outfitTier });
      });
    }
  }

  function handleJamoStateChange(patch: {
    jamoInventory?: Record<string, JamoInventoryDoc>;
    inkDroplets?: Record<string, InkDropletDoc>;
  }) {
    if (patch.jamoInventory) {
      setJamoInventory((prev) => (prev ? { ...prev, ...patch.jamoInventory } : prev));
    }
    if (patch.inkDroplets) {
      setInkDroplets((prev) => (prev ? { ...prev, ...patch.inkDroplets } : prev));
    }
  }

  // 12.19단계(API 전환): 계정 단위 필드(현재는 settings뿐)만 남았다 — 게임플레이 진행도는
  // handleTrackProgressChange가 대신 맡는다.
  function handleUserDocChange(partial: Partial<UserDoc>) {
    setUserDoc((prev) => (prev ? { ...prev, ...partial } : prev));
  }

  function handleTrackProgressChange(partial: Partial<TrackProgressDoc>) {
    setTrackProgress((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...partial };
      if (gameInstance) {
        if (partial.traits) gameInstance.registry.set("traits", next.traits);
        if (partial.learnedSkills) gameInstance.registry.set("learnedSkills", next.learnedSkills);
        if (partial.combatPower !== undefined) gameInstance.registry.set("combatPower", next.combatPower);
        if (partial.level !== undefined) gameInstance.registry.set("level", next.level);
      }
      return next;
    });
  }

  function handleEquipResult(result: EquipResult, newItemId: string | null) {
    handleTrackProgressChange({ equippedItems: result.equippedItems, combatPower: result.combatPower });
    setInventory((prev) => {
      if (!prev) return prev;
      const next = { ...prev };
      if (newItemId && next[newItemId]) next[newItemId] = { ...next[newItemId], equipped: true };
      if (result.unequippedItemId && next[result.unequippedItemId]) {
        next[result.unequippedItemId] = { ...next[result.unequippedItemId], equipped: false };
      }
      return next;
    });
  }

  // 16단계(누적형 장비 보상): JamoPanel이 티어 완성 누적 보상으로 새 장비를 받으면, 새로고침
  // 없이 인벤토리 패널에도 즉시 반영되도록 로컬 inventory state에 추가한다. equipmentCatalog는
  // 이미 /play 마운트 시 equipment 컬렉션 전체를 불러와 있어 별도 갱신이 필요 없다.
  function handleEquipmentGranted(itemId: string, slot: EquipmentSlot) {
    setInventory((prev) => {
      if (!prev) return prev;
      return { ...prev, [itemId]: { acquiredAt: new Date().toISOString(), equipped: false, slot } };
    });
  }

  // 장비 보너스가 실제 전투 스탯(attack/maxHp)에도 반영되도록 계산 — combatPower와 동일한 보너스 적용
  const playerStats: PlayerStats | null = useMemo(() => {
    if (!trackProgress || !equipmentCatalog) return null;
    const bonus = computeEquipmentBonus(trackProgress.equippedItems, equipmentCatalog);
    const effective = applyEquipmentBonus(trackProgress.baseStats, bonus);
    return { attack: effective.attack, defense: effective.defense, maxHp: effective.maxHp };
  }, [trackProgress, equipmentCatalog]);

  useEffect(() => {
    if (gameInstance && playerStats) {
      gameInstance.registry.set("playerStats", playerStats);
    }
  }, [gameInstance, playerStats]);

  // 칭호(title) 장착 시 캐릭터에 등급별 글로우를 씌우기 위해 Player.ts에 rarity를 흘려보낸다.
  // registry.set은 Phaser의 changedata 이벤트를 쏘므로 Player.ts가 씬 밖(React)의 변경에도 반응한다.
  const equippedTitleRarity: EquipmentRarity | null = useMemo(() => {
    if (!trackProgress || !equipmentCatalog) return null;
    const titleId = trackProgress.equippedItems.title;
    return titleId ? (equipmentCatalog[titleId]?.rarity ?? null) : null;
  }, [trackProgress, equipmentCatalog]);

  useEffect(() => {
    gameInstance?.registry.set("equippedTitleRarity", equippedTitleRarity);
  }, [gameInstance, equippedTitleRarity]);

  // 23단계(인증샷 공간): 기념사진 카드에 들어갈 정보 — 바뀔 때만 카드를 다시 그리도록 memo.
  const photoBoothInfo: PhotoBoothInfo | null = useMemo(() => {
    if (!trackProgress || !characterGender || !characterHairStyle || !characterEyeShape) return null;
    const titleId = trackProgress.equippedItems.title;
    return {
      nickname: characterNickname ?? getCharacterDisplayName(characterGender),
      level: trackProgress.level,
      characterImageUrl: characterAssetUrl(
        resolveCharacterTextureKey(characterGender, characterHairStyle, characterEyeShape, characterOutfitTier)
      ),
      titleName: titleId ? (equipmentCatalog?.[titleId]?.name ?? null) : null,
      wordsCreated: trackProgress.wordsCreatedCount,
      monstersDefeated: trackProgress.monstersDefeatedCount,
      achievementsUnlocked: Object.keys(unlockedAchievements ?? {}).length,
      equippedCosmetics: trackProgress.equippedCosmetics,
    };
  }, [
    trackProgress,
    characterGender,
    characterHairStyle,
    characterEyeShape,
    characterOutfitTier,
    characterNickname,
    equipmentCatalog,
    unlockedAchievements,
  ]);

  // 23단계(꾸미기 아이템): Player.ts가 이 값을 구독해 펫/오라를 그린다.
  const equippedCosmetics = trackProgress?.equippedCosmetics;
  useEffect(() => {
    if (gameInstance && equippedCosmetics) gameInstance.registry.set("equippedCosmetics", equippedCosmetics);
  }, [gameInstance, equippedCosmetics]);

  // 13단계: 장착한 무기(대형 붓) 등급 — BattleScene이 공격 연출(붓 이미지/타격 파티클)을
  // 등급별로 다르게 그리기 위해 필요. equippedTitleRarity와 동일 패턴.
  const equippedWeaponRarity: EquipmentRarity | null = useMemo(() => {
    if (!trackProgress || !equipmentCatalog) return null;
    const weaponId = trackProgress.equippedItems.weapon;
    return weaponId ? (equipmentCatalog[weaponId]?.rarity ?? null) : null;
  }, [trackProgress, equipmentCatalog]);

  useEffect(() => {
    gameInstance?.registry.set("equippedWeaponRarity", equippedWeaponRarity);
  }, [gameInstance, equippedWeaponRarity]);

  const containerStyle: React.CSSProperties = {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#0f1a12",
    color: "#ffffff",
  };

  // 게임이 실제로 마운트되는 상태 전용 — Phaser Scale Manager(FIT)가 채울 공간을 측정할 수
  // 있도록 뷰포트 전체 크기를 명시적으로 준다(위 containerStyle은 로딩/에러 텍스트를
  // 가운데 정렬하는 용도라 그대로 두고 분리).
  const gameContainerStyle: React.CSSProperties = {
    width: "100vw",
    height: "100vh",
    overflow: "hidden",
    background: "#0f1a12",
    color: "#ffffff",
  };

  if (error) {
    return (
      <div style={containerStyle}>
        <p style={{ color: "#ff6b6b" }}>{error}</p>
      </div>
    );
  }

  if (
    !uid ||
    !queue ||
    !userDoc ||
    !characterGender ||
    !characterHairStyle ||
    !characterEyeShape ||
    characterSkinTone === null ||
    !characterHairColor ||
    !characterId ||
    !characterNickname ||
    characterPendingOutfitTier === undefined ||
    !trackProgress ||
    !defaultMapId ||
    !mapSpawnPoints ||
    !mapBgmKey ||
    intermediateFieldRequiredLevel === null ||
    !intermediateMapSpawnPoints ||
    !intermediateMapBgmKey ||
    !advancedMapSpawnPoints ||
    !advancedMapBgmKey ||
    advancedFieldRequiredLevel === null ||
    moonlitPortRequiredLevel === null ||
    !equipmentCatalog ||
    !inventory ||
    !wordChallenges ||
    !jamoInventory ||
    !inkDroplets ||
    !achievements ||
    !unlockedAchievements ||
    !defeatedMonsters ||
    !playerStats
  ) {
    return (
      <div style={containerStyle}>
        <p>불러오는 중...</p>
      </div>
    );
  }

  if (queue.length === 0) {
    return (
      <div style={containerStyle}>
        <p>문제 데이터가 없습니다. `npm run seed`로 vocabulary_items를 먼저 등록하세요.</p>
      </div>
    );
  }

  return (
    <div style={gameContainerStyle}>
      <PhaserGame
        uid={uid}
        queue={queue}
        playerStats={playerStats}
        traits={trackProgress.traits}
        learnedSkills={trackProgress.learnedSkills}
        combatPower={trackProgress.combatPower}
        level={trackProgress.level}
        intermediateFieldRequiredLevel={intermediateFieldRequiredLevel}
        defaultMapId={defaultMapId}
        mapSpawnPoints={mapSpawnPoints}
        mapBgmKey={mapBgmKey}
        intermediateMapSpawnPoints={intermediateMapSpawnPoints}
        intermediateMapBgmKey={intermediateMapBgmKey}
        advancedMapSpawnPoints={advancedMapSpawnPoints}
        advancedMapBgmKey={advancedMapBgmKey}
        advancedFieldRequiredLevel={advancedFieldRequiredLevel}
        moonlitPortRequiredLevel={moonlitPortRequiredLevel}
        characterGender={characterGender}
        characterHairStyle={characterHairStyle}
        characterEyeShape={characterEyeShape}
        characterSkinTone={characterSkinTone}
        characterHairColor={characterHairColor}
        characterId={characterId}
        characterNickname={characterNickname}
        characterOutfitTier={characterOutfitTier}
        characterPendingOutfitTier={characterPendingOutfitTier}
        hasSeenIntro={Boolean(userDoc.hasSeenIntro)}
        onGameReady={setGameInstance}
      />
      <GamePanels
        gameInstance={gameInstance}
        userDoc={userDoc}
        trackProgress={trackProgress}
        inventory={inventory}
        equipmentCatalog={equipmentCatalog}
        jamoInventory={jamoInventory}
        inkDroplets={inkDroplets}
        wordChallenges={wordChallenges}
        achievements={achievements}
        unlockedAchievements={unlockedAchievements}
        defeatedMonsters={defeatedMonsters}
        onUserDocChange={handleUserDocChange}
        onTrackProgressChange={handleTrackProgressChange}
        onEquipResult={handleEquipResult}
        onJamoStateChange={handleJamoStateChange}
        onAchievementsUnlocked={handleAchievementsUnlocked}
        onEquipmentGranted={handleEquipmentGranted}
      />
      <AchievementToast queue={achievementToastQueue} onDismiss={handleAchievementToastDismiss} />
      <CharacterPortraitHud
        gameInstance={gameInstance}
        gender={characterGender}
        hairStyle={characterHairStyle}
        eyeShape={characterEyeShape}
        skinTone={characterSkinTone}
        hairColor={characterHairColor}
        outfitTier={characterOutfitTier}
        nickname={characterNickname}
        level={trackProgress.level}
      />
      {quickBattleMonster && gameInstance && (
        <QuickBattlePanel
          gameInstance={gameInstance}
          monsterConfig={quickBattleMonster}
          queue={queue}
          onClose={handleQuickBattleClose}
        />
      )}
      {!showCutscene && (
        <button
          onClick={handleReplayCutscene}
          style={{
            position: "fixed",
            top: 60,
            right: 16,
            zIndex: 20,
            padding: "4px 10px",
            fontSize: 12,
            background: "rgba(0,0,0,0.4)",
            border: "1px solid #4da6ff",
            borderRadius: 6,
            color: "#ffffff",
            cursor: "pointer",
          }}
        >
          다시보기
        </button>
      )}
      {showCutscene && (
        <IntroCutscene characterName={getCharacterDisplayName(characterGender)} onClose={handleCutsceneClose} />
      )}
      {showHallOfFame && <HallOfFamePanel onClose={handleHallOfFameClose} />}
      {showQuestionManager && <QuestionManagerPanel onClose={handleQuestionManagerClose} />}
      {showPhotoBooth && photoBoothInfo && <PhotoBoothPanel info={photoBoothInfo} onClose={handlePhotoBoothClose} />}
      {showCosmeticShop && trackProgress && (
        <CosmeticShopPanel
          trackProgress={trackProgress}
          onTrackProgressChange={handleTrackProgressChange}
          onClose={handleCosmeticShopClose}
        />
      )}
      {npcDialogue && (
        <DialoguePanel dialogue={npcDialogue} onClose={handleNpcDialogueClose} npcVoiceMap={npcVoiceMap} />
      )}
    </div>
  );
}
