"use client";

import { useEffect, useRef } from "react";
import Phaser from "phaser";
import WebFont from "webfontloader";
import { createGameConfig } from "./config";
import { stopBgm } from "@/lib/bgm";
import type { VocabItem } from "@/types/vocab";
import type { PlayerStats } from "./entities/Player";
import type { Traits } from "@/types/user";
import type { MapBgmKey, MapSpawnPoint } from "@/types/map";
import type { Gender, HairStyle, EyeShape } from "@/types/character";

interface PhaserGameProps {
  uid: string;
  queue: VocabItem[];
  playerStats: PlayerStats;
  traits: Traits;
  learnedSkills: Record<string, number>;
  combatPower: number;
  level: number;
  intermediateFieldRequiredLevel: number;
  // 중급/고급 사냥터 실 콘텐츠: 활성 필드(mapSpawnPoints/mapBgmKey)와 별개로 트랙 기본 필드의
  // 복제본(defaultMapId 등, "사냥터 입구" 포탈이 되돌아올 기준점)과 중급/고급 목적지 데이터를
  // 전부 미리 registry에 심어둔다 — 포탈 전환은 이 데이터를 mapSpawnPoints/mapBgmKey/currentMapId에
  // 복사하는 것으로 통일(TownScene.ts/FieldScene.ts 참고).
  defaultMapId: string;
  mapSpawnPoints: MapSpawnPoint[];
  mapBgmKey: MapBgmKey;
  intermediateMapSpawnPoints: MapSpawnPoint[];
  intermediateMapBgmKey: MapBgmKey;
  advancedMapSpawnPoints: MapSpawnPoint[];
  advancedMapBgmKey: MapBgmKey;
  advancedFieldRequiredLevel: number;
  // 13단계(신규 마을 파일럿: 달빛나루) — TownScene의 달빛나루 포탈이 레벨 게이팅에 사용.
  moonlitPortRequiredLevel: number;
  characterGender: Gender;
  characterHairStyle: HairStyle;
  characterEyeShape: EyeShape;
  characterSkinTone: number;
  characterHairColor: string;
  characterId: string;
  characterNickname: string;
  characterOutfitTier: number;
  characterPendingOutfitTier: number | null;
  // 12.14단계: 자모비 랜덤 인사말 자동 트리거가, config.ts 부팅 시 기본 시작 씬인 TownScene이
  // 신규 유저의 경우 컷신/튜토리얼로 리다이렉트되기 직전 잠깐 create()되는 것까지 "마을 입장"으로
  // 오인해 컷신과 동시에 뜨는 버그가 있었다 — hasSeenIntro=false(신규 유저)면 TownScene이 이
  // 트리거를 아예 건너뛰도록 구분하는 용도.
  hasSeenIntro: boolean;
  onGameReady?: (game: Phaser.Game) => void;
}

export default function PhaserGame({
  uid,
  queue,
  playerStats,
  traits,
  learnedSkills,
  combatPower,
  level,
  intermediateFieldRequiredLevel,
  defaultMapId,
  mapSpawnPoints,
  mapBgmKey,
  intermediateMapSpawnPoints,
  intermediateMapBgmKey,
  advancedMapSpawnPoints,
  advancedMapBgmKey,
  advancedFieldRequiredLevel,
  moonlitPortRequiredLevel,
  characterGender,
  characterHairStyle,
  characterEyeShape,
  characterSkinTone,
  characterHairColor,
  characterId,
  characterNickname,
  characterOutfitTier,
  characterPendingOutfitTier,
  hasSeenIntro,
  onGameReady,
}: PhaserGameProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Phaser.Game | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || gameRef.current) return;

    let cancelled = false;

    // Phaser Text가 폰트 로드 완료 전에 그려지면 브라우저가 임시 폴백 폰트로 먼저
    // 렌더링해버려서(자모 단독 문자 등에서 특히 눈에 띔) 게임 인스턴스 생성 자체를
    // Pretendard 로드 완료(or 실패) 시점까지 미룬다. @font-face는 globals.css에 이미
    // 선언돼 있으므로 urls 없이 family 이름만으로 로드 상태를 감지한다.
    WebFont.load({
      custom: { families: ["Pretendard"] },
      active: bootGame,
      inactive: bootGame,
    });

    function bootGame() {
      if (cancelled || gameRef.current) return;

      const config = createGameConfig(container as HTMLElement);
      const game = new Phaser.Game(config);
      game.registry.set("uid", uid);
      game.registry.set("queue", queue);
      game.registry.set("playerStats", playerStats);
      game.registry.set("traits", traits);
      game.registry.set("learnedSkills", learnedSkills);
      game.registry.set("combatPower", combatPower);
      game.registry.set("level", level);
      game.registry.set("intermediateFieldRequiredLevel", intermediateFieldRequiredLevel);
      game.registry.set("mapSpawnPoints", mapSpawnPoints);
      game.registry.set("mapBgmKey", mapBgmKey);
      game.registry.set("defaultMapId", defaultMapId);
      game.registry.set("defaultMapSpawnPoints", mapSpawnPoints);
      game.registry.set("defaultMapBgmKey", mapBgmKey);
      game.registry.set("currentMapId", defaultMapId);
      game.registry.set("intermediateMapSpawnPoints", intermediateMapSpawnPoints);
      game.registry.set("intermediateMapBgmKey", intermediateMapBgmKey);
      game.registry.set("advancedMapSpawnPoints", advancedMapSpawnPoints);
      game.registry.set("advancedMapBgmKey", advancedMapBgmKey);
      game.registry.set("advancedFieldRequiredLevel", advancedFieldRequiredLevel);
      game.registry.set("moonlitPortRequiredLevel", moonlitPortRequiredLevel);
      game.registry.set("characterGender", characterGender);
      game.registry.set("characterHairStyle", characterHairStyle);
      game.registry.set("characterEyeShape", characterEyeShape);
      game.registry.set("characterSkinTone", characterSkinTone);
      game.registry.set("characterHairColor", characterHairColor);
      game.registry.set("characterId", characterId);
      game.registry.set("characterNickname", characterNickname);
      game.registry.set("characterOutfitTier", characterOutfitTier);
      game.registry.set("characterPendingOutfitTier", characterPendingOutfitTier);
      game.registry.set("hasSeenIntro", hasSeenIntro);
      // 12.14단계: 자모비 랜덤 인사말 — 이번 페이지 로드(세션)당 1회만 자동으로 뜨게 하는 플래그.
      // TutorialScene(최초 로그인 세계관 설명)이 열리는 순간 true로 세팅해 중복 인사를 막고,
      // 그 외의 경우 TownScene이 처음 create()될 때 false를 보고 인사말을 자동으로 연 뒤 true로 바꾼다.
      game.registry.set("jamobiSessionGreeted", false);
      gameRef.current = game;
      onGameReady?.(game);
    }

    return () => {
      cancelled = true;
      if (gameRef.current) {
        gameRef.current.destroy(true);
        gameRef.current = null;
        // 개발 모드 StrictMode의 mount→cleanup→mount 사이 Phaser 부트 타이밍과 겹치면
        // destroy(true)가 캔버스를 못 지우고 고아로 남기는 경우가 있어 명시적으로 비운다.
        container.replaceChildren();
      }
      // 페이지를 벗어나도 BGM이 백그라운드에서 계속 재생되는 걸 막는다
      stopBgm();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scale Manager(FIT)가 실제로 채울 공간을 측정할 수 있으려면 이 컨테이너 자체가
  // 명시적 크기를 가져야 한다 — 없으면 캔버스 자기 자신의 크기로 수렴해버려서 스케일링이
  // 일어나지 않는다. 부모(/play/page.tsx)가 뷰포트를 채우는 크기를 준다는 전제.
  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}
