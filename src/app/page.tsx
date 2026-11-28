"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import { normalizeUserDoc, type UserDoc } from "@/types/user";
import { isValidUsernameFormat, USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH, usernameToSyntheticEmail } from "@/lib/username";

const NICKNAME_MAX_LENGTH = 12;

// writing 트랙은 전투/캐릭터가 없는 별도 허브(/writing)라 온보딩에서 아예 /characters를
// 건너뛴다 — 이 판단이 필요한 지점이 여러 곳(신규/기존 유저, 학번 배정 성공/실패)이라 공용 함수로 뺐다.
function nextRouteForTrack(track: string): "/writing" | "/characters" {
  return track === "writing" ? "/writing" : "/characters";
}

// 12.14단계: 익명 로그인 자동 발급을 폐기하고 구글/이메일 중 하나를 실제로 선택하게 했다 —
// 학번 테스트 계정을 반복 재사용할 수 없던 문제(익명 로그인은 매번 새 uid)를 해결하려는 목적.
// Firebase 콘솔에서 Google/이메일 로그인 제공업체가 이미 활성화돼 있다는 전제(admin Google
// Sign-In과 동일한 사전 조건, CLAUDE.md "학습 트랙 & 관리자 학번 배정" 섹션 참고).
// 12.18단계: 아이디 로그인은 내부적으로 같은 이메일/비밀번호 인증 API를 쓰므로 에러 코드는
// 동일하게 들어온다 — subject만 바꿔서 "이메일"이 사용자에게 노출되지 않고 항상 "아이디"로
// 보이게 한다(합성 이메일은 UI 어디에도 노출하지 않는다는 결정사항, CLAUDE.md 참고).
function mapAuthError(err: unknown, subject: "이메일" | "아이디" = "이메일"): string {
  const code = (err as { code?: string } | undefined)?.code ?? "";
  switch (code) {
    case "auth/email-already-in-use":
      return subject === "아이디"
        ? "이미 사용 중인 아이디입니다."
        : "이미 가입된 이메일입니다. 로그인을 시도해주세요.";
    case "auth/weak-password":
      return "비밀번호는 6자 이상이어야 합니다.";
    case "auth/invalid-email":
      return subject === "아이디" ? "아이디 형식이 올바르지 않습니다." : "올바른 이메일 형식이 아닙니다.";
    case "auth/user-not-found":
      return subject === "아이디"
        ? "가입되지 않은 아이디입니다. 회원가입을 시도해주세요."
        : "가입되지 않은 이메일입니다. 회원가입을 시도해주세요.";
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return subject === "아이디" ? "아이디 또는 비밀번호가 일치하지 않습니다." : "이메일 또는 비밀번호가 일치하지 않습니다.";
    case "auth/too-many-requests":
      return "너무 많이 시도했습니다. 잠시 후 다시 시도해주세요.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "로그인 창이 닫혔습니다. 다시 시도해주세요.";
    default:
      return "로그인에 실패했습니다. 잠시 후 다시 시도해주세요.";
  }
}

export default function Home() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [uid, setUid] = useState<string | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [nicknameInput, setNicknameInput] = useState("");
  const [studentIdInput, setStudentIdInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 학번 배정 실패(존재하지 않음/이미 배정됨) 시 온보딩을 막지 않고 안내만 보여준 뒤
  // 사용자가 직접 "계속하기"를 눌러야 다음 화면으로 넘어가게 한다(성공 시엔 바로 이동).
  const [rosterNotice, setRosterNotice] = useState<string | null>(null);

  // 로그인 화면 상태 — "choice"(구글/이메일/아이디 선택) → "email"(이메일+비밀번호 폼)
  // → "username"(아이디+비밀번호 폼, 12.18단계 신규), 로그인/회원가입은 각각 자체 토글로 관리.
  const [authView, setAuthView] = useState<"choice" | "email" | "username">("choice");
  const [emailMode, setEmailMode] = useState<"signin" | "signup">("signin");
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  // 12.18단계: 아이디/비밀번호 로그인 — Firebase Auth 이메일/비밀번호 인증을 합성 이메일
  // (usernameToSyntheticEmail)로 감싸 쓴다. 실시간 중복 확인은 회원가입 모드에서만 의미가 있다.
  const [usernameMode, setUsernameMode] = useState<"signin" | "signup">("signin");
  const [usernameInput, setUsernameInput] = useState("");
  const [usernamePasswordInput, setUsernamePasswordInput] = useState("");
  const [usernamePasswordConfirmInput, setUsernamePasswordConfirmInput] = useState("");
  const [usernameAvailability, setUsernameAvailability] = useState<
    "idle" | "checking" | "available" | "taken" | "invalid"
  >("idle");

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUid(user ? user.uid : null);
      setAuthChecked(true);
    });
    return unsubscribe;
  }, []);

  // 회원가입 모드에서 아이디를 입력하는 동안 실시간으로 사용 가능 여부를 확인한다 — 아직
  // 로그인하지 않은 상태(계정 자체를 만들기 전)라 인증 없이 호출 가능한 공개 API를 쓴다.
  useEffect(() => {
    if (authView !== "username" || usernameMode !== "signup") return;
    const trimmed = usernameInput.trim().toLowerCase();
    if (!trimmed) {
      setUsernameAvailability("idle");
      return;
    }
    if (!isValidUsernameFormat(trimmed)) {
      setUsernameAvailability("invalid");
      return;
    }
    setUsernameAvailability("checking");
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/auth/check-username", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: trimmed }),
        });
        const data = await res.json();
        if (!cancelled) setUsernameAvailability(data.available ? "available" : "taken");
      } catch (err) {
        console.error("[home] 아이디 중복 확인 실패", err);
        if (!cancelled) setUsernameAvailability("idle");
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [usernameInput, usernameMode, authView]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, "users", uid));
        if (cancelled) return;
        setUserDoc(normalizeUserDoc(snap.data() as Partial<UserDoc> | undefined));
      } catch (err) {
        console.error("[home] 유저 문서 로드 실패", err);
        if (!cancelled) setError("유저 정보를 불러오지 못했습니다.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid]);

  async function handleGoogleLogin() {
    setAuthBusy(true);
    setError(null);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
      // 성공하면 onAuthStateChanged가 uid를 채워준다 — 여기서 별도 라우팅 불필요.
    } catch (err) {
      console.error("[home] 구글 로그인 실패", err);
      setError(mapAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    const email = emailInput.trim();
    if (!email || passwordInput.length < 1) {
      setError("이메일과 비밀번호를 입력해주세요.");
      return;
    }
    setAuthBusy(true);
    setError(null);
    try {
      if (emailMode === "signup") {
        await createUserWithEmailAndPassword(auth, email, passwordInput);
      } else {
        await signInWithEmailAndPassword(auth, email, passwordInput);
      }
    } catch (err) {
      console.error("[home] 이메일 로그인 실패", err);
      setError(mapAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }

  // 12.18단계: 아이디/비밀번호 로그인 제출. 회원가입은 (1) 합성 이메일로 Firebase Auth 계정을
  // 먼저 만들고 (2) 서버(/api/auth/signup-username)가 트랜잭션으로 usernames/{아이디}→uid
  // 매핑을 재확인 후 생성 + users/{uid}.username을 채우는 2단계로 진행한다 — 같은 아이디를
  // 동시에 두 명이 가입 시도해도 1단계(Firebase Auth 이메일 유일성)에서 이미 하나는 실패하므로
  // 2단계 트랜잭션은 방어적 재확인 성격이다.
  async function handleUsernameSubmit(e: React.FormEvent) {
    e.preventDefault();
    const username = usernameInput.trim().toLowerCase();
    if (!isValidUsernameFormat(username)) {
      setError(`아이디는 영문 소문자+숫자 ${USERNAME_MIN_LENGTH}~${USERNAME_MAX_LENGTH}자로 입력해주세요.`);
      return;
    }
    if (usernamePasswordInput.length < 1) {
      setError("비밀번호를 입력해주세요.");
      return;
    }
    if (usernameMode === "signup") {
      if (usernamePasswordInput !== usernamePasswordConfirmInput) {
        setError("비밀번호가 일치하지 않습니다.");
        return;
      }
      if (usernameAvailability === "taken") {
        setError("이미 사용 중인 아이디입니다.");
        return;
      }
    }

    setAuthBusy(true);
    setError(null);
    const syntheticEmail = usernameToSyntheticEmail(username);
    try {
      if (usernameMode === "signup") {
        await createUserWithEmailAndPassword(auth, syntheticEmail, usernamePasswordInput);
        const result = await postWithAuth<{ username: string }>("/api/auth/signup-username", { username });
        if (!result.ok) {
          setError(result.error);
          setAuthBusy(false);
          return;
        }
      } else {
        await signInWithEmailAndPassword(auth, syntheticEmail, usernamePasswordInput);
      }
      // 성공하면 onAuthStateChanged가 uid를 채워준다 — 여기서 별도 라우팅 불필요.
    } catch (err) {
      console.error("[home] 아이디 로그인 실패", err);
      setError(mapAuthError(err, "아이디"));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleNicknameSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = nicknameInput.trim();
    if (trimmed.length < 1 || trimmed.length > NICKNAME_MAX_LENGTH) {
      setError(`닉네임은 1~${NICKNAME_MAX_LENGTH}자로 입력해주세요.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await postWithAuth<{ nickname: string }>("/api/user/set-nickname", { nickname: trimmed });
    if (!result.ok) {
      setSubmitting(false);
      setError(result.error);
      return;
    }

    const studentId = studentIdInput.trim();
    if (!studentId) {
      setSubmitting(false);
      // 학번 미입력 — 관리자가 학번 없이도 미리 track을 writing으로 설정해뒀을 가능성까지
      // 고려해, 방금 로드해둔 userDoc.track을 기준으로 분기한다(신규 유저는 기본값 standard).
      router.push(nextRouteForTrack(userDoc?.track ?? "standard"));
      return;
    }

    const rosterResult = await postWithAuth<{ found: boolean; track: string }>("/api/user/claim-roster", {
      studentId,
    });
    setSubmitting(false);
    if (!rosterResult.ok) {
      // 학번 배정이 실패해도(학번이 없거나 이미 배정됨) 온보딩 자체는 막지 않는다 — 안내만
      // 보여주고 "계속하기"를 누르면 트랙 기본값(standard)인 채로 그대로 진행한다.
      setRosterNotice(rosterResult.error);
      return;
    }
    // 학번 배정이 방금 성공했으니 그 응답의 track이 가장 최신 값 — userDoc(로드 시점 스냅샷)보다 우선한다.
    router.push(nextRouteForTrack(rosterResult.data.track));
  }

  const containerStyle: React.CSSProperties = {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    background: "#0f1a12",
    color: "#ffffff",
    padding: 24,
    textAlign: "center",
  };

  const inputStyle: React.CSSProperties = {
    padding: "10px 14px",
    fontSize: 16,
    borderRadius: 6,
    border: "1px solid #4da6ff",
    background: "#1c2b20",
    color: "#ffffff",
  };

  const buttonStyle: React.CSSProperties = {
    padding: "12px 28px",
    fontSize: 16,
    borderRadius: 8,
    border: "1px solid #c084fc",
    background: "#2a1e3a",
    color: "#ffffff",
    cursor: "pointer",
  };

  const linkButtonStyle: React.CSSProperties = {
    background: "none",
    border: "none",
    color: "#7dd3fc",
    fontSize: 13,
    cursor: "pointer",
    textDecoration: "underline",
    padding: 0,
  };

  function usernameAvailabilityLabel(): string | null {
    if (usernameMode !== "signup") return null;
    switch (usernameAvailability) {
      case "checking":
        return "확인 중...";
      case "available":
        return "사용 가능한 아이디입니다.";
      case "taken":
        return "이미 사용 중인 아이디입니다.";
      case "invalid":
        return usernameInput.trim().length > 0
          ? `아이디는 영문 소문자+숫자 ${USERNAME_MIN_LENGTH}~${USERNAME_MAX_LENGTH}자로 입력해주세요.`
          : null;
      default:
        return null;
    }
  }

  function renderLoginGate() {
    if (authView === "username") {
      const availabilityText = usernameAvailabilityLabel();
      const availabilityColor =
        usernameAvailability === "available" ? "#8ce99a" : usernameAvailability === "taken" ? "#ff6b6b" : "#cccccc";
      return (
        <form
          onSubmit={handleUsernameSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center", width: "min(320px, 90vw)" }}
        >
          <p style={{ margin: 0 }}>{usernameMode === "signup" ? "아이디로 회원가입" : "아이디로 로그인"}</p>
          <input
            style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
            type="text"
            value={usernameInput}
            onChange={(e) => setUsernameInput(e.target.value.toLowerCase())}
            placeholder={`아이디 (영문 소문자+숫자 ${USERNAME_MIN_LENGTH}~${USERNAME_MAX_LENGTH}자)`}
            autoFocus
          />
          {availabilityText && (
            <p style={{ margin: 0, fontSize: 12, color: availabilityColor }}>{availabilityText}</p>
          )}
          <input
            style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
            type="password"
            value={usernamePasswordInput}
            onChange={(e) => setUsernamePasswordInput(e.target.value)}
            placeholder="비밀번호 (6자 이상)"
          />
          {usernameMode === "signup" && (
            <input
              style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
              type="password"
              value={usernamePasswordConfirmInput}
              onChange={(e) => setUsernamePasswordConfirmInput(e.target.value)}
              placeholder="비밀번호 확인"
            />
          )}
          <button style={buttonStyle} type="submit" disabled={authBusy}>
            {usernameMode === "signup" ? "회원가입" : "로그인"}
          </button>
          <button
            type="button"
            style={linkButtonStyle}
            onClick={() => {
              setUsernameMode((m) => (m === "signup" ? "signin" : "signup"));
              setUsernamePasswordConfirmInput("");
              setError(null);
            }}
          >
            {usernameMode === "signup" ? "이미 계정이 있으신가요? 로그인" : "계정이 없으신가요? 회원가입"}
          </button>
          <button
            type="button"
            style={linkButtonStyle}
            onClick={() => {
              setAuthView("choice");
              setError(null);
            }}
          >
            ← 뒤로
          </button>
        </form>
      );
    }

    if (authView === "email") {
      return (
        <form
          onSubmit={handleEmailSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center", width: "min(320px, 90vw)" }}
        >
          <p style={{ margin: 0 }}>{emailMode === "signup" ? "이메일로 회원가입" : "이메일로 로그인"}</p>
          <input
            style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="이메일"
            autoFocus
          />
          <input
            style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="비밀번호 (6자 이상)"
          />
          <button style={buttonStyle} type="submit" disabled={authBusy}>
            {emailMode === "signup" ? "회원가입" : "로그인"}
          </button>
          <button
            type="button"
            style={linkButtonStyle}
            onClick={() => {
              setEmailMode((m) => (m === "signup" ? "signin" : "signup"));
              setError(null);
            }}
          >
            {emailMode === "signup" ? "이미 계정이 있으신가요? 로그인" : "계정이 없으신가요? 회원가입"}
          </button>
          <button
            type="button"
            style={linkButtonStyle}
            onClick={() => {
              setAuthView("choice");
              setError(null);
            }}
          >
            ← 뒤로
          </button>
        </form>
      );
    }

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
        <button style={buttonStyle} onClick={handleGoogleLogin} disabled={authBusy}>
          Google로 계속하기
        </button>
        <button
          style={{ ...buttonStyle, background: "#1c2b20", border: "1px solid #4da6ff" }}
          onClick={() => {
            setAuthView("email");
            setError(null);
          }}
          disabled={authBusy}
        >
          이메일로 계속하기
        </button>
        <button
          style={{ ...buttonStyle, background: "#1c2b20", border: "1px solid #4da6ff" }}
          onClick={() => {
            setAuthView("username");
            setError(null);
          }}
          disabled={authBusy}
        >
          아이디로 계속하기
        </button>
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/assets/ui/title_logo.png"
        alt="말문"
        style={{ width: "min(360px, 80vw)", height: "auto", marginBottom: 0 }}
      />
      <p style={{ color: "#cccccc", marginTop: 0 }}>사라진 단어들을 찾아 떠나는 여정</p>

      {!authChecked ? (
        <p>불러오는 중...</p>
      ) : !uid ? (
        renderLoginGate()
      ) : !userDoc ? (
        <p>불러오는 중...</p>
      ) : userDoc.nickname ? (
        <button style={buttonStyle} onClick={() => router.push(nextRouteForTrack(userDoc.track))}>
          시작하기
        </button>
      ) : (
        <form onSubmit={handleNicknameSubmit} style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
          <p>환영합니다! 닉네임을 입력해주세요.</p>
          <input
            style={inputStyle}
            value={nicknameInput}
            onChange={(e) => setNicknameInput(e.target.value)}
            maxLength={NICKNAME_MAX_LENGTH}
            placeholder="닉네임"
            autoFocus
          />
          {/* 어학원 학번 배정(선택) — 관리자가 미리 등록해둔 학번이 있으면 트랙이 자동 배정된다.
              없으면 그냥 비워두고 넘어가면 된다(기본 트랙 standard 유지). */}
          <input
            style={inputStyle}
            value={studentIdInput}
            onChange={(e) => setStudentIdInput(e.target.value)}
            placeholder="학번이 있으신가요? (선택)"
          />
          <button style={buttonStyle} type="submit" disabled={submitting}>
            확인
          </button>
        </form>
      )}

      {rosterNotice && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}>
          <p style={{ color: "#ffcc66" }}>{rosterNotice}</p>
          <button style={buttonStyle} onClick={() => router.push(nextRouteForTrack(userDoc?.track ?? "standard"))}>
            계속하기
          </button>
        </div>
      )}

      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}
    </div>
  );
}
