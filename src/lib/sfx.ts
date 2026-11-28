// 최소 SFX 재생 유틸. Phaser Sound Manager(프리로드 필요) 대신 순수 HTMLAudioElement를 써서
// Phaser 씬과 React 패널(장비 장착 등) 양쪽에서 동일하게 쓸 수 있게 했다.
// Kenney 효과음 팩(OGG)을 public/assets/sfx/에 표준 파일명으로 배치해서 씀 — 아직 안 채워진
// 파일(critical/levelUp)이 있어도 재생 실패(404, 자동재생 정책 차단 등)는 조용히 무시한다.
export type SfxKey = "correct" | "incorrect" | "critical" | "levelUp" | "itemAcquired" | "click";

const SFX_FILES: Record<SfxKey, string> = {
  correct: "/assets/sfx/correct.ogg",
  incorrect: "/assets/sfx/wrong.ogg",
  critical: "/assets/sfx/critical.ogg",
  levelUp: "/assets/sfx/levelup.ogg",
  itemAcquired: "/assets/sfx/item_get.ogg",
  click: "/assets/sfx/click.ogg",
};

// 발걸음은 단일 파일이 아니라 2~3개를 번갈아 재생 — playSfx의 단일 키 캐시 구조와 달라서 별도 관리.
const FOOTSTEP_FILES = ["/assets/sfx/footstep_01.ogg", "/assets/sfx/footstep_02.ogg", "/assets/sfx/footstep_03.ogg"];
const footstepCache: Partial<Record<string, HTMLAudioElement>> = {};

const cache: Partial<Record<SfxKey, HTMLAudioElement>> = {};

// bgm.ts와 같은 이유로 모듈 전역 캐시로 둔다 — Phaser 씬과 React 설정 패널 양쪽에서 참조.
let sfxVolume = 0.7;
let sfxMuted = false;

export function setSfxVolume(volume: number) {
  sfxVolume = Math.max(0, Math.min(1, volume));
}

export function setSfxMuted(muted: boolean) {
  sfxMuted = muted;
}

export function playSfx(key: SfxKey) {
  if (typeof window === "undefined" || sfxMuted) return; // 음소거면 재생 자체를 스킵
  try {
    let audio = cache[key];
    if (!audio) {
      audio = new Audio(SFX_FILES[key]);
      cache[key] = audio;
    } else {
      audio.currentTime = 0;
    }
    audio.volume = sfxVolume;
    void audio.play().catch(() => {
      // 파일이 없거나(404) 브라우저 자동재생 정책에 막힌 경우 — 조용히 무시
    });
  } catch {
    // Audio 생성 자체가 실패해도 게임 진행에는 영향 없어야 함
  }
}

// 대규모 확장 3단계: 단어 조합 챌린지 발음 mp3(챌린지마다 다른 동적 URL). 고정 SfxKey 캐시
// 구조와 안 맞아서 별도 함수로 분리 — 매번 새 Audio 인스턴스를 만들지만, 완료 카드에서 1회성으로만
// 재생되므로 캐싱할 이유가 없다. 볼륨/음소거 설정은 playSfx와 동일하게 존중한다.
export function playAudioUrl(url: string) {
  if (typeof window === "undefined" || sfxMuted) return;
  try {
    const audio = new Audio(url);
    audio.volume = sfxVolume;
    void audio.play().catch(() => {
      // 재생 실패(네트워크, 자동재생 정책 등)는 조용히 무시 — 학습 진행에 영향 없어야 함
    });
  } catch {
    // Audio 생성 자체가 실패해도 게임 진행에는 영향 없어야 함
  }
}

// 발걸음: FOOTSTEP_FILES 중 하나를 무작위로 골라 재생 — 같은 소리가 연속으로 나는 기계적인
// 느낌을 줄인다. playSfx와 동일한 볼륨/음소거 설정을 공유하고, 파일이 없으면 조용히 무시한다.
export function playFootstep() {
  if (typeof window === "undefined" || sfxMuted) return;
  const url = FOOTSTEP_FILES[Math.floor(Math.random() * FOOTSTEP_FILES.length)];
  try {
    let audio = footstepCache[url];
    if (!audio) {
      audio = new Audio(url);
      footstepCache[url] = audio;
    } else {
      audio.currentTime = 0;
    }
    audio.volume = sfxVolume;
    void audio.play().catch(() => {
      // 파일이 없거나(404) 브라우저 자동재생 정책에 막힌 경우 — 조용히 무시
    });
  } catch {
    // Audio 생성 자체가 실패해도 게임 진행에는 영향 없어야 함
  }
}
