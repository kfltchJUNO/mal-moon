// 12.3단계(대규모 확장 1단계) 1회성 마이그레이션 — 두 가지를 동시에 처리한다:
//   1. users/{uid}/characters/{characterId}: 기존 개별 외형 필드(gender/hairStyle/eyeShape/
//      skinTone/hairColor)를 presetId 하나로 대체. 6개 프리셋 중 정확히 일치하는 조합이 있으면
//      그 presetId를, 없으면 성별 기준 기본값({gender}_1)으로 폴백. 이전 필드는 삭제.
//   2. users/{uid}: track 필드가 없으면 "standard"로 채움(기존 콘텐츠 그대로 유지되는 트랙).
// 사용법: npm run migrate:presets-tracks
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "../src/lib/firebaseAdmin";
import { CHARACTER_PRESETS, PRESET_IDS, type CharacterAppearance, type Gender, type PresetId } from "../src/types/character";

interface LegacyAppearanceFields {
  gender?: Gender;
  hairStyle?: string;
  eyeShape?: string;
  skinTone?: number;
  hairColor?: string;
}

function findMatchingPreset(legacy: LegacyAppearanceFields): PresetId {
  for (const presetId of PRESET_IDS) {
    const preset: CharacterAppearance = CHARACTER_PRESETS[presetId];
    if (
      preset.gender === legacy.gender &&
      preset.hairStyle === legacy.hairStyle &&
      preset.eyeShape === legacy.eyeShape &&
      preset.skinTone === legacy.skinTone &&
      preset.hairColor === legacy.hairColor
    ) {
      return presetId;
    }
  }
  // 정확히 일치하는 프리셋이 없으면 성별 기준 기본값으로 폴백(gender 필드 자체가 없는 극단적
  // 구형 문서 대비 male로 최종 폴백)
  return legacy.gender === "female" ? "female_1" : "male_1";
}

async function main() {
  const adminDb = getAdminDb();

  let migratedCharacters = 0;
  let skippedCharacters = 0;
  let migratedUsers = 0;
  let skippedUsers = 0;

  const usersSnap = await adminDb.collection("users").get();
  for (const userDoc of usersSnap.docs) {
    const userData = userDoc.data();
    if (userData.track === undefined) {
      await userDoc.ref.set({ track: "standard" }, { merge: true });
      migratedUsers++;
    } else {
      skippedUsers++;
    }

    const charactersSnap = await userDoc.ref.collection("characters").get();
    for (const characterDoc of charactersSnap.docs) {
      const data = characterDoc.data();
      if (data.presetId) {
        skippedCharacters++;
        continue;
      }
      const presetId = findMatchingPreset(data as LegacyAppearanceFields);
      await characterDoc.ref.set(
        {
          presetId,
          gender: FieldValue.delete(),
          hairStyle: FieldValue.delete(),
          eyeShape: FieldValue.delete(),
          skinTone: FieldValue.delete(),
          hairColor: FieldValue.delete(),
        },
        { merge: true }
      );
      migratedCharacters++;
      console.log(`[migrate] users/${userDoc.id}/characters/${characterDoc.id} → presetId=${presetId}`);
    }
  }

  console.log(
    `[migrate] 완료: 유저 ${migratedUsers}명 track 설정(이미 있던 ${skippedUsers}명 건너뜀), ` +
      `캐릭터 ${migratedCharacters}개 presetId 마이그레이션(이미 있던 ${skippedCharacters}개 건너뜀)`
  );
}

main().catch((err) => {
  console.error("[migrate] 실패:", err);
  process.exit(1);
});
