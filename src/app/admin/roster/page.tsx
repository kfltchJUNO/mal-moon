"use client";

import { useEffect, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import { TRACKS, TRACK_LABELS, type Track } from "@/types/user";
import type { ClassRosterDoc } from "@/types/roster";
import AdminBackToGameButton from "@/components/admin/AdminBackToGameButton";

type RosterEntry = ClassRosterDoc & { studentId: string };

// 12.3단계(대규모 확장 1단계): 관리자 전용 학번-트랙 배정 화면. Google Sign-In으로 로그인하되,
// 실제 권한 검증은 항상 서버(/api/admin/roster/*)의 requireAdmin()이 한다 — 여기서 보여주는
// "로그인됨" 상태는 UX 안내일 뿐 보안 경계가 아니므로, 허용되지 않은 이메일로 로그인해도
// API 호출 시 403이 그대로 노출된다(감추지 않음).
export default function AdminRosterPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined); // undefined = 아직 판단 전
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [studentId, setStudentId] = useState("");
  const [track, setTrack] = useState<Track>("standard");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setUser(u));
  }, []);

  async function loadRoster() {
    const result = await postWithAuth<{ roster: RosterEntry[] }>("/api/admin/roster/list", {});
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setRoster(result.data.roster);
  }

  useEffect(() => {
    if (user?.email) void loadRoster();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      console.error("[admin/roster] 구글 로그인 실패", err);
      setAuthError(err instanceof Error ? err.message : "로그인에 실패했습니다.");
    }
    setSigningIn(false);
  }

  async function handleSignOut() {
    await signOut(auth);
    setRoster(null);
  }

  async function handleRegister() {
    const trimmed = studentId.trim();
    if (!trimmed) {
      setFormError("학번을 입력해주세요.");
      return;
    }
    setBusy(true);
    setFormError(null);
    const result = await postWithAuth<RosterEntry>("/api/admin/roster/register", { studentId: trimmed, track });
    setBusy(false);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setStudentId("");
    await loadRoster();
  }

  const containerStyle: React.CSSProperties = {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 20,
    background: "#0f1a12",
    color: "#ffffff",
    padding: 32,
  };

  const buttonStyle: React.CSSProperties = {
    padding: "10px 20px",
    fontSize: 14,
    borderRadius: 6,
    border: "1px solid #c084fc",
    background: "#2a1e3a",
    color: "#ffffff",
    cursor: "pointer",
  };

  const inputStyle: React.CSSProperties = {
    padding: "8px 12px",
    fontSize: 14,
    borderRadius: 6,
    border: "1px solid #4da6ff",
    background: "#1c2b20",
    color: "#ffffff",
  };

  if (user === undefined) {
    return (
      <div style={containerStyle}>
        <AdminBackToGameButton />
        <p>불러오는 중...</p>
      </div>
    );
  }

  if (!user || !user.email) {
    return (
      <div style={containerStyle}>
        <AdminBackToGameButton />
        <h1 style={{ fontSize: 22 }}>관리자 로그인</h1>
        <p style={{ color: "#cccccc" }}>말문 학번 배정 관리 화면입니다. 관리자 구글 계정으로 로그인하세요.</p>
        <button style={buttonStyle} onClick={handleGoogleSignIn} disabled={signingIn}>
          구글 계정으로 로그인
        </button>
        {authError && <p style={{ color: "#ff6b6b" }}>{authError}</p>}
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      <AdminBackToGameButton />
      <h1 style={{ fontSize: 22 }}>학번 배정 관리</h1>
      <p style={{ color: "#cccccc" }}>
        {user.email}로 로그인됨{" "}
        <button style={{ ...buttonStyle, padding: "4px 10px", fontSize: 12 }} onClick={handleSignOut}>
          로그아웃
        </button>
      </p>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
        <input
          style={inputStyle}
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          placeholder="학번"
        />
        <select style={inputStyle} value={track} onChange={(e) => setTrack(e.target.value as Track)}>
          {TRACKS.map((t) => (
            <option key={t} value={t}>
              {TRACK_LABELS[t]}
            </option>
          ))}
        </select>
        <button style={buttonStyle} onClick={handleRegister} disabled={busy}>
          등록
        </button>
      </div>

      {formError && <p style={{ color: "#ff6b6b" }}>{formError}</p>}

      <table style={{ borderCollapse: "collapse", width: "min(600px, 90vw)" }}>
        <thead>
          <tr style={{ borderBottom: "1px solid #4da6ff", textAlign: "left" }}>
            <th style={{ padding: 8 }}>학번</th>
            <th style={{ padding: 8 }}>트랙</th>
            <th style={{ padding: 8 }}>등록자</th>
            <th style={{ padding: 8 }}>배정 상태</th>
          </tr>
        </thead>
        <tbody>
          {roster?.map((entry) => (
            <tr key={entry.studentId} style={{ borderBottom: "1px solid #1c2b20" }}>
              <td style={{ padding: 8 }}>{entry.studentId}</td>
              <td style={{ padding: 8 }}>{TRACK_LABELS[entry.assignedTrack]}</td>
              <td style={{ padding: 8 }}>{entry.assignedBy}</td>
              <td style={{ padding: 8, color: entry.claimedByUid ? "#4da6ff" : "#cccccc" }}>
                {entry.claimedByUid ? "배정 완료" : "대기 중"}
              </td>
            </tr>
          ))}
          {roster && roster.length === 0 && (
            <tr>
              <td colSpan={4} style={{ padding: 8, color: "#888888" }}>
                등록된 학번이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
