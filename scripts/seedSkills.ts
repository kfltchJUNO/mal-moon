// 패시브 스킬 표시 데이터 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:skills
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import { SKILL_DEFS } from "../src/lib/skills";
import type { SkillDoc } from "../src/types/skill";

const DISPLAY: Record<string, { name: string; description: string }> = {
  critBoost: { name: "치명타 강화", description: "크리티컬 확률이 랭크당 3%p 증가합니다." },
  guardMercy: { name: "수호의 가호", description: "방어에 실패해도 랭크당 4%p 확률로 데미지를 50% 무효화합니다." },
  goldFinder: { name: "탐욕의 손길", description: "전투 승리 시 골드 획득량이 랭크당 5% 증가합니다." },
  comboKeeper: { name: "콤보 유지", description: "오답이 나와도 랭크당 1회까지 콤보가 끊기지 않습니다." },
};

async function seed() {
  const adminDb = getAdminDb();
  const batch = adminDb.batch();

  for (const [skillId, def] of Object.entries(SKILL_DEFS)) {
    const display = DISPLAY[skillId];
    if (!display) {
      throw new Error(`[seed] "${skillId}"의 표시 텍스트가 없습니다.`);
    }

    const doc: SkillDoc = {
      name: display.name,
      description: display.description,
      effectType: def.effectType,
      valuePerRank: def.valuePerRank,
      maxRank: def.maxRank,
    };
    batch.set(adminDb.collection("skills").doc(skillId), doc, { merge: true });
  }

  await batch.commit();
  console.log(`[seed] 완료: skills 컬렉션에 ${Object.keys(SKILL_DEFS).length}개 문서 업로드`);
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
