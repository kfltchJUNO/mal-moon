// 18단계(NPC 대사 음성 업로드): 관리자가 업로드한 NPC 대사 줄별 발음 mp3. 대사 텍스트 자체는
// TownScene.ts/TutorialScene.ts/MoonlitPortTownScene.ts에 하드코딩돼 있어 Firestore에 없다 —
// 이 컬렉션은 오디오 URL만 npcId+줄 번호 기준으로 별도로 붙여주는 보조 데이터다(12.7단계
// wordChallenges.pronunciationAudioUrl과 같은 발상, 대사 텍스트가 코드에 있다는 점만 다름).
// 문서 ID는 jamoInventoryDocId(tier, jamo)와 동일한 관례로 `${npcId}_${lineIndex}`.
export interface NpcVoiceLineDoc {
  npcId: string;
  lineIndex: number;
  voiceAudioUrl: string;
}

export function npcVoiceLineDocId(npcId: string, lineIndex: number): string {
  return `${npcId}_${lineIndex}`;
}
