// 필드별 배경음악(BGM) 재생 유틸. sfx.ts와 마찬가지로 Phaser Sound Manager 대신
// HTMLAudioElement를 직접 써서 Phaser 씬 라이프사이클과 분리했다 — 씬이 pause/resume
// 되어도(전투 진입 등) BGM은 독립적으로 계속 흐르게 하기 위함.
import type { MapBgmKey } from "@/types/map";

export type BgmKey = MapBgmKey;

// 키당 트랙 1개 — 이전엔 고급 사냥터에 변주곡 2개를 랜덤 재생했으나 지금은 트랙 세트가
// 단일곡으로 전부 교체돼서 변주 로직 자체를 걷어냈다(다시 필요해지면 string[]로 되돌릴 것).
const BGM_FILES: Record<BgmKey, string> = {
  town_common: "/assets/bgm/town_common.mp3",
  field_beginner: "/assets/bgm/field_beginner.mp3",
  field_intermediate: "/assets/bgm/field_intermediate.mp3",
  field_advanced: "/assets/bgm/field_advanced.mp3",
  boss_trial_tower: "/assets/bgm/boss_trial_tower.mp3",
};

// 설정 패널에서 갱신되는 현재 볼륨/음소거 상태. 모듈 전역 변수로 두는 이유는 이 함수들이
// Phaser 씬(FieldScene)과 React 설정 패널 양쪽에서 호출되기 때문 — React state 하나로는
// Phaser 쪽에서 동기적으로 참조할 방법이 없다. 진짜 값의 출처(Firestore)는 React 쪽에서 관리하고,
// 여기는 재생 로직이 참조하는 실행 시점 캐시 역할만 한다.
let bgmVolume = 0.5;
let bgmMuted = false;

let currentAudio: HTMLAudioElement | null = null;
let currentKey: BgmKey | null = null;
let pendingRetry: (() => void) | null = null;

export function setBgmVolume(volume: number) {
  bgmVolume = Math.max(0, Math.min(1, volume));
  if (currentAudio && !bgmMuted) currentAudio.volume = bgmVolume;
}

// 음소거 시 재생 자체를 스킵한다 — 이미 재생 중이면 즉시 정지하고, 해제 시 같은 트랙을
// 이어서 재개한다(새로 만들지 않음, 처음부터 다시 트는 어색함 방지).
export function setBgmMuted(muted: boolean) {
  bgmMuted = muted;
  if (!currentAudio) return;
  if (muted) {
    currentAudio.pause();
  } else {
    currentAudio.volume = bgmVolume;
    attemptPlay(currentAudio);
  }
}

function retryOnce() {
  pendingRetry?.();
  pendingRetry = null;
}

function attemptPlay(audio: HTMLAudioElement) {
  audio.play().catch(() => {
    // 브라우저 자동재생 정책에 막힌 경우 — 사용자의 첫 상호작용 시 한 번만 재시도
    pendingRetry = () => {
      audio.play().catch(() => {});
    };
    document.addEventListener("pointerdown", retryOnce, { once: true });
    document.addEventListener("keydown", retryOnce, { once: true });
  });
}

// 이미 같은 곡이 재생 중이면 아무것도 하지 않는다(같은 씬 재진입 시 중복 재생 방지).
// 다른 곡이면 기존 곡을 정지하고 새로 재생한다.
export function playBgm(key: BgmKey) {
  if (typeof window === "undefined") return;
  if (currentKey === key && currentAudio && !currentAudio.paused) return;

  stopBgm();

  const audio = new Audio(BGM_FILES[key]);
  audio.loop = true;
  audio.volume = bgmVolume;
  currentAudio = audio;
  currentKey = key;
  // 음소거 상태면 트랙 추적(currentAudio/currentKey)은 그대로 두되 실제 재생만 스킵한다 —
  // 이후 setBgmMuted(false)가 호출되면 처음부터 다시 트는 대신 그대로 이어서 재개할 수 있다.
  if (!bgmMuted) attemptPlay(audio);
}

export function stopBgm() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
  }
  currentAudio = null;
  currentKey = null;
  if (pendingRetry) {
    document.removeEventListener("pointerdown", retryOnce);
    document.removeEventListener("keydown", retryOnce);
    pendingRetry = null;
  }
}
