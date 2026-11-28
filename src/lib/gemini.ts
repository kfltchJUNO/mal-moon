// Gemini API 최소 연동 (서버 전용, GEMINI_API_KEY는 클라이언트에 노출 안 함).
// 이 프로젝트에 기존 Gemini SDK 연동이 없어서 신규 패키지 의존성 추가 없이 REST 엔드포인트를
// 직접 fetch로 호출하는 방식으로 구현 — writing 트랙 두 곳(오늘의 한 문장 채점, 자모비 편지 답장)
// 에서만 쓰는 작은 호출량이라 SDK 도입 비용을 들일 필요가 없다고 판단.
// "latest" 별칭 사용 — 구체적 버전(gemini-2.5-flash 등)은 이 API 키/프로젝트에서 "no longer
// available to new users" 404로 막혀 있는 것을 실제 호출로 확인했다(모델 목록 조회에는 나오지만
// generateContent 호출은 거부됨). latest 별칭은 Google이 내부적으로 사용 가능한 모델로 라우팅해줘서
// 이런 세대교체 이슈에서 자유롭다.
const GEMINI_MODEL = "gemini-flash-latest";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

interface GeminiJsonSchema {
  type: "OBJECT";
  properties: Record<string, { type: "STRING" | "BOOLEAN" }>;
  required: string[];
}

// responseMimeType: application/json + responseSchema로 Gemini가 지정한 JSON 형태로만 답하도록
// 강제한다 — 자유 텍스트 응답을 파싱하다 실패하는 경우를 원천 차단.
export async function callGeminiJson<T>(systemPrompt: string, userText: string, schema: GeminiJsonSchema): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");

  const res = await fetch(`${GEMINI_ENDPOINT}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: schema,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API 호출 실패 (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini 응답에 텍스트가 없습니다.");

  return JSON.parse(text) as T;
}

// 자모비 편지 답장은 자유 텍스트라 JSON 스키마 강제가 오히려 부자연스러워(따옴표 이스케이프로
// 어색한 말투가 됨) 일반 텍스트 응답을 그대로 받는다.
export async function callGeminiText(systemPrompt: string, userText: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");

  const res = await fetch(`${GEMINI_ENDPOINT}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API 호출 실패 (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini 응답에 텍스트가 없습니다.");
  return text.trim();
}
