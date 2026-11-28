import { auth } from "@/lib/firebase";

// 캐릭터 패널들이 공통으로 쓰는 인증 POST 헬퍼. 기존 CharacterPanel의 callApi를
// 여러 패널(스탯/스킬/장비)에서 재사용하게 되면서 중복을 피하려고 분리했다.
export async function postWithAuth<T>(
  path: string,
  body: object
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken ?? ""}` },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error ?? "요청 실패" };
    }
    return { ok: true, data };
  } catch (err) {
    console.error("[apiClient] 요청 실패", err);
    return { ok: false, error: "요청 실패 — 콘솔을 확인하세요" };
  }
}
