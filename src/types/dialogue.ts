import type { CharacterAppearance } from "./character";

// TownScene(NPC)와 TutorialScene(자모비) 둘 다 game.events.emit("npc-dialogue-opened", ...)로
// 이 payload를 쏘고, play/page.tsx가 받아서 DialoguePanel(한지 대화창)에 그대로 넘긴다.
export interface NpcDialoguePayload {
  label: string;
  lines: string[];
  // DialoguePanel이 resolveCharacterTextureKey(gender, hairStyle, eyeShape, outfitTier)로
  // 프리셋별 완성형 초상 이미지를 그리기 위해 전체 외형을 넘긴다(17단계 참고).
  playerAppearance: CharacterAppearance;
  // 11단계: 복장 티어도 초상에 반영(미지정 시 1로 취급 — DialoguePanel 기본값).
  playerOutfitTier?: number;
  // 색상 원 placeholder(기존 TownScene NPC들) 대신 실제 초상 이미지를 쓰고 싶을 때만 지정
  // (자모비처럼 인제스트된 이미지가 있는 경우). 지정 안 하면 color로 원을 그린다.
  color?: number;
  portraitSrc?: string;
  // 18단계(NPC 대사 음성 업로드): src/lib/npcVoiceCatalog.ts에 등록된 안정적인 식별자 —
  // DialoguePanel이 이 값 + 현재 줄 번호로 npcVoiceMap(play/page.tsx가 npcVoiceLines 컬렉션에서
  // 한 번에 불러온 맵)을 조회해 🔊 버튼을 그릴지 판단한다. 대사 텍스트 자체는 그대로 lines에
  // 남아있고 이 필드는 순전히 음성 룩업용 — 동적 텍스트(닉네임 삽입 등)가 섞인 대사는 미리
  // 녹음할 수 없어 npcId를 아예 지정하지 않는다(예: TownScene의 복장 선물 대사).
  npcId?: string;
  // lines[0]이 카탈로그(npcVoiceCatalog.ts)의 몇 번째 줄에 해당하는지 — 보통 0(lines가 카탈로그
  // 전체를 그대로 순서대로 담고 있어 DialoguePanel의 표시 중 줄 번호가 곧 카탈로그 줄 번호).
  // TownScene의 자모비 랜덤 인사말처럼 매번 8줄 중 하나만 뽑아 lines에 1개만 담는 경우에만
  // 그 줄이 실제 카탈로그의 몇 번째였는지를 여기 넣어준다 — 미지정 시 0.
  voiceLineOffset?: number;
  // 11단계(자모비 복장 선물): 이 대사가 끝나는 시점에 /play/page.tsx가 claim-outfit-gift API를
  // 호출하고 Player에 새 복장을 반영하도록 표시하는 태그. 일반 NPC 대화에는 없음(undefined).
  outfitGift?: { characterId: string; tier: number };
}
