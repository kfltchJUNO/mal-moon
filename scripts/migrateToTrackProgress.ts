// 12.17단계(캐릭터 슬롯 구조 개편 1단계) 1회성 마이그레이션 — 두 가지를 처리한다:
//   1. users/{uid} 루트의 진행도 필드(level/exp/gold/baseStats/traits/traitPoints/skillPoints/
//      learnedSkills/combatPower/equippedItems/completedWordChallengeIds/wordsCreatedCount)를
//      그대로 users/{uid}/trackProgress/{track} 문서로 복사한다. track은 그 유저의 현재
//      users/{uid}.track 값(마이그레이션 이전엔 계정당 트랙이 하나뿐이었으므로 이 값이 그
//      유저가 지금까지 쌓아온 진행도의 유일한 트랙이다).
//   2. users/{uid}/characters/{characterId}에 track 필드가 없으면 같은 값으로 채운다 — 이전엔
//      캐릭터마다 트랙 개념이 없었으므로, 계정이 가진 모든 기존 캐릭터가 이 하나의 트랙을 공유한
//      것으로 간주한다(계정에 캐릭터가 여러 개였다면 마이그레이션 후에도 전부 같은 트랙을 갖게
//      되는데, 이건 의도된 legacy 상태 — "같은 트랙 중복 생성 금지" 규칙은 이 시점부터 새로
//      만들어지는 캐릭터에만 적용된다).
// 기존 users/{uid} 루트 필드는 그대로 남겨둔다(삭제하지 않음) — 개별 API가 아직 루트를 읽고
// 쓰기 때문에(과도기) 지금 지우면 게임이 깨진다. 정리는 다음 세션(API 전환) 완료 후 검토.
// 재실행해도 안전(이미 있는 trackProgress/캐릭터 track은 건너뜀).
// 사용법: npm run migrate:trackProgress
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import { normalizeUserDoc, type Track, type UserDoc } from "../src/types/user";
import { extractTrackProgressFromUserDoc } from "../src/types/trackProgress";

async function main() {
  const adminDb = getAdminDb();

  let migratedTrackProgress = 0;
  let skippedTrackProgress = 0;
  let migratedCharacters = 0;
  let skippedCharacters = 0;

  const usersSnap = await adminDb.collection("users").get();
  for (const userDoc of usersSnap.docs) {
    const normalized: UserDoc = normalizeUserDoc(userDoc.data() as Partial<UserDoc> | undefined);
    const track: Track = normalized.track;

    const trackProgressRef = userDoc.ref.collection("trackProgress").doc(track);
    const trackProgressSnap = await trackProgressRef.get();
    if (trackProgressSnap.exists) {
      skippedTrackProgress++;
    } else {
      await trackProgressRef.set(extractTrackProgressFromUserDoc(normalized));
      migratedTrackProgress++;
      console.log(`[migrate] users/${userDoc.id}/trackProgress/${track} 생성 (level=${normalized.level}, gold=${normalized.gold})`);
    }

    const charactersSnap = await userDoc.ref.collection("characters").get();
    for (const characterDoc of charactersSnap.docs) {
      const data = characterDoc.data();
      if (data.track) {
        skippedCharacters++;
        continue;
      }
      await characterDoc.ref.set({ track }, { merge: true });
      migratedCharacters++;
      console.log(`[migrate] users/${userDoc.id}/characters/${characterDoc.id} → track=${track}`);
    }
  }

  console.log(
    `[migrate] 완료: trackProgress ${migratedTrackProgress}개 생성(이미 있던 ${skippedTrackProgress}개 건너뜀), ` +
      `캐릭터 ${migratedCharacters}개 track 백필(이미 있던 ${skippedCharacters}개 건너뜀)`
  );
}

main().catch((err) => {
  console.error("[migrate] 실패:", err);
  process.exit(1);
});
