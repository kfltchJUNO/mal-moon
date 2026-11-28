"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import { PAPER_LAYER, VIGNETTE_LAYER } from "@/lib/paperTheme";
import { normalizeUserDoc, type UserDoc } from "@/types/user";
import type { WritingPromptDoc } from "@/types/writing";

type Mode = "hub" | "dailySentence" | "sijo" | "letter";

const SIJO_SYLLABLE_COUNTS = [3, 4, 3, 4];

export default function WritingPage() {
  const router = useRouter();
  const [uid, setUid] = useState<string | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [mode, setMode] = useState<Mode>("hub");
  const [error, setError] = useState<string | null>(null);

  // 12.14단계: 홈(/)의 익명 로그인 자동 발급이 폐기되면서, 로그인 없이 이 화면에 직접
  // 진입하면 더 이상 새 익명 계정을 만들어주지 않는다 — 홈으로 돌려보내 실제 로그인을 거치게 한다.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setUid(user.uid);
      } else {
        router.replace("/");
      }
    });
    return unsubscribe;
  }, [router]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, "users", uid));
        if (cancelled) return;
        const loaded = normalizeUserDoc(snap.data() as Partial<UserDoc> | undefined);
        if (!loaded.nickname) {
          router.replace("/");
          return;
        }
        // writing 트랙 전용 화면 — 다른 트랙 유저가 URL을 직접 쳐서 들어오면 /play로 돌려보낸다.
        if (loaded.track !== "writing") {
          router.replace("/play");
          return;
        }
        setUserDoc(loaded);
      } catch (err) {
        console.error("[writing] 유저 문서 로드 실패", err);
        if (!cancelled) setError("유저 정보를 불러오지 못했습니다.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, router]);

  const pageStyle: React.CSSProperties = {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    padding: "40px 20px",
    background: "linear-gradient(180deg, #1a140d 0%, #241b11 100%)",
  };

  const paperCardStyle: React.CSSProperties = {
    position: "relative",
    width: "min(680px, 94vw)",
    borderRadius: "10px 26px 14px 30px / 14px 10px 30px 16px",
    background: PAPER_LAYER,
    boxShadow: "inset 0 0 42px rgba(90,60,25,0.35), inset 0 0 4px rgba(255,255,255,0.5), 0 10px 34px rgba(0,0,0,0.5)",
    padding: "28px 32px",
    color: "#2b1c10",
    overflow: "hidden",
  };

  const vignetteStyle: React.CSSProperties = {
    position: "absolute",
    inset: 0,
    borderRadius: "inherit",
    background: VIGNETTE_LAYER,
    pointerEvents: "none",
  };

  if (error) {
    return (
      <div style={pageStyle}>
        <p style={{ color: "#ff6b6b" }}>{error}</p>
      </div>
    );
  }

  if (!uid || !userDoc) {
    return (
      <div style={pageStyle}>
        <p style={{ color: "#e0cb98" }}>불러오는 중...</p>
      </div>
    );
  }

  return (
    <div style={pageStyle}>
      <div style={{ width: "min(680px, 94vw)", marginBottom: 24, textAlign: "center" }}>
        <h1 style={{ color: "#f4e8c8", fontSize: 28, margin: 0 }}>서당 — 작문 마당</h1>
        <p style={{ color: "#c9b183", marginTop: 8 }}>글로 배우는 말문. 오늘은 어떤 글을 지어볼까요?</p>
      </div>

      <div style={paperCardStyle}>
        <div style={vignetteStyle} />
        <div style={{ position: "relative", zIndex: 1 }}>
          {mode === "hub" && <HubMenu onSelect={setMode} />}
          {mode === "dailySentence" && <DailySentence onBack={() => setMode("hub")} />}
          {mode === "sijo" && <SijoWriting onBack={() => setMode("hub")} />}
          {mode === "letter" && <LetterToJamobi onBack={() => setMode("hub")} />}
        </div>
      </div>
    </div>
  );
}

function cardButtonStyle(): React.CSSProperties {
  return {
    display: "block",
    width: "100%",
    textAlign: "left",
    padding: "18px 20px",
    marginBottom: 14,
    borderRadius: 10,
    border: "2px solid rgba(58,34,17,0.35)",
    background: "rgba(255,255,255,0.25)",
    color: "#2b1c10",
    fontSize: 17,
    fontWeight: 700,
    cursor: "pointer",
  };
}

function HubMenu({ onSelect }: { onSelect: (mode: Mode) => void }) {
  return (
    <div>
      <button style={cardButtonStyle()} onClick={() => onSelect("dailySentence")}>
        오늘의 한 문장
        <div style={{ fontSize: 13, fontWeight: 400, marginTop: 4, color: "#5a3f22" }}>
          제시어로 짧은 문장을 지어보세요. 자모비가 채점해줘요.
        </div>
      </button>
      <button style={cardButtonStyle()} onClick={() => onSelect("sijo")}>
        시조 짓기
        <div style={{ fontSize: 13, fontWeight: 400, marginTop: 4, color: "#5a3f22" }}>
          3·4·3·4 음절 형식에 맞춰 시조 한 수를 지어보세요.
        </div>
      </button>
      <button style={cardButtonStyle()} onClick={() => onSelect("letter")}>
        자모비에게 편지 쓰기
        <div style={{ fontSize: 13, fontWeight: 400, marginTop: 4, color: "#5a3f22" }}>
          자유롭게 편지를 쓰면 자모비가 답장을 보내줘요.
        </div>
      </button>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: 8,
  border: "1px solid rgba(58,34,17,0.4)",
  background: "rgba(255,255,255,0.6)",
  color: "#2b1c10",
  fontSize: 15,
  fontFamily: "inherit",
};

const submitButtonStyle: React.CSSProperties = {
  padding: "10px 24px",
  borderRadius: 8,
  border: "none",
  background: "#6b4423",
  color: "#f4e8c8",
  fontSize: 15,
  fontWeight: 700,
  cursor: "pointer",
};

const backLinkStyle: React.CSSProperties = {
  display: "inline-block",
  marginBottom: 16,
  color: "#5a3f22",
  fontSize: 13,
  cursor: "pointer",
  textDecoration: "underline",
  background: "none",
  border: "none",
  padding: 0,
};

function DailySentence({ onBack }: { onBack: () => void }) {
  const [prompt, setPrompt] = useState<{ id: string; keyword: string } | null>(null);
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ passed: boolean; feedback: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "writingPrompts"), where("active", "==", true)));
        if (cancelled || snap.empty) return;
        const docs = snap.docs;
        const picked = docs[Math.floor(Math.random() * docs.length)];
        const data = picked.data() as WritingPromptDoc;
        setPrompt({ id: picked.id, keyword: data.keyword });
      } catch (err) {
        console.error("[writing] 제시어 로드 실패", err);
        if (!cancelled) setError("제시어를 불러오지 못했습니다.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt || content.trim().length === 0) return;
    setSubmitting(true);
    setError(null);
    const res = await postWithAuth<{ passed: boolean; feedback: string }>("/api/writing/daily-sentence", {
      promptId: prompt.id,
      content: content.trim(),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setResult(res.data);
  }

  return (
    <div>
      <button style={backLinkStyle} onClick={onBack}>
        ◀ 돌아가기
      </button>
      <h2 style={{ marginTop: 0 }}>오늘의 한 문장</h2>
      {!prompt && !error && <p>제시어를 불러오는 중...</p>}
      {prompt && (
        <>
          <p>
            제시어: <strong style={{ fontSize: 20 }}>{prompt.keyword}</strong>
          </p>
          {!result ? (
            <form onSubmit={handleSubmit}>
              <input
                style={inputStyle}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={`"${prompt.keyword}"을(를) 활용한 문장을 지어보세요`}
                maxLength={200}
                disabled={submitting}
              />
              <div style={{ marginTop: 14 }}>
                <button type="submit" style={submitButtonStyle} disabled={submitting || content.trim().length === 0}>
                  {submitting ? "채점 중..." : "제출하기"}
                </button>
              </div>
            </form>
          ) : (
            <ResultCard passed={result.passed} message={result.feedback} onRetry={() => setResult(null)} content={content} />
          )}
        </>
      )}
      {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
    </div>
  );
}

function SijoWriting({ onBack }: { onBack: () => void }) {
  const [lines, setLines] = useState(["", "", "", ""]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ passed: boolean; lineResults: boolean[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  function updateLine(index: number, value: string) {
    setLines((prev) => prev.map((l, i) => (i === index ? value : l)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await postWithAuth<{ passed: boolean; lineResults: boolean[] }>("/api/writing/sijo", { lines });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setResult(res.data);
  }

  const allFilled = lines.every((l) => l.trim().length > 0);

  return (
    <div>
      <button style={backLinkStyle} onClick={onBack}>
        ◀ 돌아가기
      </button>
      <h2 style={{ marginTop: 0 }}>시조 짓기</h2>
      <p style={{ fontSize: 13, color: "#5a3f22" }}>각 구를 3·4·3·4 음절에 맞춰 지어보세요. 내용은 채점하지 않고, 형식만 확인해요.</p>
      {!result ? (
        <form onSubmit={handleSubmit}>
          {lines.map((line, i) => (
            <div key={i} style={{ marginBottom: 10 }}>
              <label style={{ fontSize: 12, color: "#5a3f22" }}>{i + 1}구 ({SIJO_SYLLABLE_COUNTS[i]}음절)</label>
              <input
                style={inputStyle}
                value={line}
                onChange={(e) => updateLine(i, e.target.value)}
                disabled={submitting}
              />
            </div>
          ))}
          <button type="submit" style={submitButtonStyle} disabled={submitting || !allFilled}>
            {submitting ? "확인 중..." : "제출하기"}
          </button>
        </form>
      ) : (
        <div>
          <p style={{ fontWeight: 700, color: result.passed ? "#166534" : "#b91c1c" }}>
            {result.passed ? "형식을 완성했습니다!" : "형식이 맞지 않아요."}
          </p>
          <ul>
            {lines.map((line, i) => (
              <li key={i} style={{ color: result.lineResults[i] ? "#166534" : "#b91c1c" }}>
                {i + 1}구: {line} — {result.lineResults[i] ? "통과" : `${SIJO_SYLLABLE_COUNTS[i]}음절 아님`}
              </li>
            ))}
          </ul>
          <button
            style={submitButtonStyle}
            onClick={() => {
              setResult(null);
              setLines(["", "", "", ""]);
            }}
          >
            다시 짓기
          </button>
        </div>
      )}
      {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
    </div>
  );
}

function LetterToJamobi({ onBack }: { onBack: () => void }) {
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await postWithAuth<{ reply: string }>("/api/writing/letter-to-jamobi", { content: content.trim() });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setReply(res.data.reply);
  }

  return (
    <div>
      <button style={backLinkStyle} onClick={onBack}>
        ◀ 돌아가기
      </button>
      <h2 style={{ marginTop: 0 }}>자모비에게 편지 쓰기</h2>
      {!reply ? (
        <form onSubmit={handleSubmit}>
          <textarea
            style={{ ...inputStyle, minHeight: 140, resize: "vertical", fontFamily: "inherit" }}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="자모비에게 하고 싶은 이야기를 자유롭게 써보세요 (10자 이상)"
            maxLength={500}
            disabled={submitting}
          />
          <div style={{ marginTop: 10, fontSize: 12, color: "#5a3f22" }}>{content.trim().length} / 500자</div>
          <div style={{ marginTop: 10 }}>
            <button type="submit" style={submitButtonStyle} disabled={submitting || content.trim().length < 10}>
              {submitting ? "전달하는 중..." : "편지 보내기"}
            </button>
          </div>
        </form>
      ) : (
        <div>
          <div
            style={{
              background: "rgba(255,255,255,0.35)",
              border: "1px solid rgba(58,34,17,0.3)",
              borderRadius: 10,
              padding: 16,
              whiteSpace: "pre-wrap",
              lineHeight: 1.6,
            }}
          >
            {reply}
          </div>
          <button
            style={{ ...submitButtonStyle, marginTop: 14 }}
            onClick={() => {
              setReply(null);
              setContent("");
            }}
          >
            또 편지 쓰기
          </button>
        </div>
      )}
      {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
    </div>
  );
}

function ResultCard({
  passed,
  message,
  content,
  onRetry,
}: {
  passed: boolean;
  message: string;
  content: string;
  onRetry: () => void;
}) {
  return (
    <div>
      <p style={{ fontStyle: "italic", color: "#5a3f22" }}>&ldquo;{content}&rdquo;</p>
      <p style={{ fontWeight: 700, color: passed ? "#166534" : "#b45309" }}>{passed ? "통과했어요!" : "다시 도전해볼까요?"}</p>
      <p>{message}</p>
      <button style={submitButtonStyle} onClick={onRetry}>
        다시 쓰기
      </button>
    </div>
  );
}
