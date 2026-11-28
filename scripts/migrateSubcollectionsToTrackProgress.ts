// 12.19단계(캐릭터 슬롯 구조 개편 2단계 — API 전환) 1회성 마이그레이션 — migrateToTrackProgress.ts와
// 유사한 패턴. users/{uid} 바로 아래에 있던 진행도 서브컬렉션 4종(jamoInventory/inkDroplets/
// inventory/vocabProgress)을, 그 유저의 현재 users/{uid}.track이 가리키는
// users/{uid}/trackProgress/{track} 문서 하위로 그대로 복사한다.
//
// track 선택 근거: 이 마이그레이션 이전에는 모든 게임플레이 API가 users/{uid} 루트/서브컬렉션
// 하나만 공유해서 썼으므로(캐릭터가 여러 개여도 트랙 개념 없이 전부 같은 진행도를 봤다), 루트
// 서브컬렉션의 데이터는 "그 계정이 실제로 플레이해온 유일한 트랙"에 귀속된다 — 그 값이 바로
// users/{uid}.track(12.17단계 필드 마이그레이션이 trackProgress 문서를 만들 때 쓴 것과 동일한
// 값)이다. 12.17단계 이후 새로 만든 2번째/3번째 캐릭터(다른 트랙)는 아직 실제 플레이 데이터가
// 없으므로 서브컬렉션을 받을 필요가 없다 — 이미 빈 기본값 상태인 게 맞다.
//
// 기존 users/{uid}/{subcollection} 문서는 삭제하지 않는다(안전 우선, CLAUDE.md 참고).
// 재실행해도 안전 — 문서별로 대상에 이미 있으면 건너뛴다.
// 사용법: npm run migrate:subcollections
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import { normalizeUserDoc, type Track, type UserDoc } from "../src/types/user";

const SUBCOLLECTIONS = ["jamoInventory", "inkDroplets", "inventory", "vocabProgress"] as const;

async function main() {
  const adminDb = getAdminDb();

  let migratedDocs = 0;
  let skippedDocs = 0;
  let usersWithWork = 0;

  const usersSnap = await adminDb.collection("users").get();
  for (const userDoc of usersSnap.docs) {
    const normalized: UserDoc = normalizeUserDoc(userDoc.data() as Partial<UserDoc> | undefined);
    const track: Track = normalized.track;
    const trackProgressRef = userDoc.ref.collection("trackProgress").doc(track);

    let userHadWork = false;
    for (const subcollection of SUBCOLLECTIONS) {
      const sourceSnap = await userDoc.ref.collection(subcollection).get();
      if (sourceSnap.empty) continue;

      const batch = adminDb.batch();
      let batchCount = 0;
      for (const itemDoc of sourceSnap.docs) {
        const destRef = trackProgressRef.collection(subcollection).doc(itemDoc.id);
        const destSnap = await destRef.get();
        if (destSnap.exists) {
          skippedDocs++;
          continue;
        }
        batch.set(destRef, itemDoc.data());
        batchCount++;
      }
      if (batchCount > 0) {
        await batch.commit();
        migratedDocs += batchCount;
        userHadWork = true;
        console.log(
          `[migrate] users/${userDoc.id}/${subcollection} → trackProgress/${track}/${subcollection} (${batchCount}개)`
        );
      }
    }
    if (userHadWork) usersWithWork++;
  }

  console.log(
    `[migrate] 완료: ${usersWithWork}명 유저에서 문서 ${migratedDocs}개 이전(이미 있던 ${skippedDocs}개 건너뜀)`
  );
}

main().catch((err) => {
  console.error("[migrate] 실패:", err);
  process.exit(1);
});
