"use client";

import { useEffect, useRef, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import type { JamoTier } from "@/types/jamo";
import { TIER_LABELS } from "@/types/jamo";
import AdminBackToGameButton from "@/components/admin/AdminBackToGameButton";

// 이전 세션에 배포 소스 용량 문제를 여러 번 겪었던 경험 때문에 클라이언트에서도 서버(upload/route.ts
// MAX_AUDIO_FILE_BYTES)와 동일한 값으로 먼저 걸러 즉각적인 피드백을 준다 — 진짜 방어선은 서버.
const MAX_AUDIO_FILE_BYTES = 1024 * 1024; // 1MiB

interface ChallengeRow {
  challengeId: string;
  targetWord: string;
  tier: JamoTier;
  pronunciationAudioUrl: string | null;
}

// 18단계(NPC 대사 음성 업로드): 단어 발음과 달리 대사 텍스트가 Firestore가 아니라 씬 파일에
// 있어서, 목록은 npcVoiceCatalog.ts(관리자 표시용 복제본) 기준으로 서버가 조립해서 내려준다.
interface NpcLineRow {
  lineIndex: number;
  text: string;
  voiceAudioUrl: string | null;
}
interface NpcRow {
  npcId: string;
  npcLabel: string;
  lines: NpcLineRow[];
}

type AudioTab = "word" | "npc";

// 대규모 확장 3단계: 단어 조합 챌린지 발음 mp3 관리자 업로드 화면. /admin/roster와 동일한 인증
// 게이트(Google Sign-In) — 여기서 보여주는 "로그인됨" 표시도 UX 안내일 뿐 보안 경계가 아니고,
// 실제 권한은 매 API 호출마다 서버(requireAdmin)가 검증한다.
// 18단계: "단어 발음"/"NPC 대사" 탭 추가 — 두 카탈로그가 서로 다른 소스(Firestore 문서 목록 vs
// 코드에 하드코딩된 대사)라 목록 조회 API도 분리했다.
export default function AdminAudioPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AudioTab>("word");

  const [challenges, setChallenges] = useState<ChallengeRow[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [npcs, setNpcs] = useState<NpcRow[] | null>(null);
  const [npcListError, setNpcListError] = useState<string | null>(null);
  const [npcUploadingKey, setNpcUploadingKey] = useState<string | null>(null);
  const [npcRowErrors, setNpcRowErrors] = useState<Record<string, string>>({});
  const npcFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setUser(u));
  }, []);

  async function loadChallenges() {
    setListError(null);
    const result = await postWithAuth<{ challenges: ChallengeRow[] }>("/api/admin/audio/list", {});
    if (!result.ok) {
      setListError(result.error);
      return;
    }
    setChallenges(result.data.challenges);
  }

  async function loadNpcs() {
    setNpcListError(null);
    const result = await postWithAuth<{ npcs: NpcRow[] }>("/api/admin/audio/npc/list", {});
    if (!result.ok) {
      setNpcListError(result.error);
      return;
    }
    setNpcs(result.data.npcs);
  }

  useEffect(() => {
    if (user?.email) void loadChallenges();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email]);

  // NPC 탭은 로그인 직후가 아니라 처음 그 탭으로 전환할 때 지연 조회(둘 다 매번 로드할 만큼
  // 크지 않지만, 기본 탭이 "단어 발음"이라 안 쓸 수도 있는 목록을 미리 조회할 필요는 없음).
  useEffect(() => {
    if (user?.email && activeTab === "npc" && npcs === null && !npcListError) void loadNpcs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email, activeTab]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      console.error("[admin/audio] 구글 로그인 실패", err);
      setAuthError(err instanceof Error ? err.message : "로그인에 실패했습니다.");
    }
    setSigningIn(false);
  }

  async function handleSignOut() {
    await signOut(auth);
    setChallenges(null);
    setNpcs(null);
  }

  function validateAudioFile(file: File | undefined): string | null {
    if (!file) return "mp3 파일을 선택하세요.";
    if (!file.name.toLowerCase().endsWith(".mp3") && file.type !== "audio/mpeg") {
      return "mp3 파일만 업로드할 수 있습니다.";
    }
    if (file.size > MAX_AUDIO_FILE_BYTES) {
      return `파일이 너무 큽니다 (${(file.size / 1024 / 1024).toFixed(2)}MB). 1MB 이하만 가능합니다.`;
    }
    return null;
  }

  async function handleUpload(challengeId: string) {
    const input = fileInputRefs.current[challengeId];
    const file = input?.files?.[0];
    setRowErrors((prev) => ({ ...prev, [challengeId]: "" }));

    const validationError = validateAudioFile(file);
    if (validationError) {
      setRowErrors((prev) => ({ ...prev, [challengeId]: validationError }));
      return;
    }

    setUploadingId(challengeId);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const formData = new FormData();
      formData.append("challengeId", challengeId);
      formData.append("file", file!);
      const res = await fetch("/api/admin/audio/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken ?? ""}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setRowErrors((prev) => ({ ...prev, [challengeId]: data.error ?? "업로드 실패" }));
        return;
      }
      setChallenges((prev) =>
        prev
          ? prev.map((c) => (c.challengeId === challengeId ? { ...c, pronunciationAudioUrl: data.pronunciationAudioUrl } : c))
          : prev
      );
      if (input) input.value = "";
    } catch (err) {
      console.error("[admin/audio] 업로드 실패", err);
      setRowErrors((prev) => ({ ...prev, [challengeId]: "업로드 실패 — 콘솔을 확인하세요" }));
    } finally {
      setUploadingId(null);
    }
  }

  async function handleNpcUpload(npcId: string, lineIndex: number) {
    const key = `${npcId}_${lineIndex}`;
    const input = npcFileInputRefs.current[key];
    const file = input?.files?.[0];
    setNpcRowErrors((prev) => ({ ...prev, [key]: "" }));

    const validationError = validateAudioFile(file);
    if (validationError) {
      setNpcRowErrors((prev) => ({ ...prev, [key]: validationError }));
      return;
    }

    setNpcUploadingKey(key);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const formData = new FormData();
      formData.append("npcId", npcId);
      formData.append("lineIndex", String(lineIndex));
      formData.append("file", file!);
      const res = await fetch("/api/admin/audio/npc/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken ?? ""}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setNpcRowErrors((prev) => ({ ...prev, [key]: data.error ?? "업로드 실패" }));
        return;
      }
      setNpcs((prev) =>
        prev
          ? prev.map((npc) =>
              npc.npcId !== npcId
                ? npc
                : {
                    ...npc,
                    lines: npc.lines.map((line) =>
                      line.lineIndex === lineIndex ? { ...line, voiceAudioUrl: data.voiceAudioUrl } : line
                    ),
                  }
            )
          : prev
      );
      if (input) input.value = "";
    } catch (err) {
      console.error("[admin/audio] NPC 대사 업로드 실패", err);
      setNpcRowErrors((prev) => ({ ...prev, [key]: "업로드 실패 — 콘솔을 확인하세요" }));
    } finally {
      setNpcUploadingKey(null);
    }
  }

  function handlePreview(url: string) {
    new Audio(url).play().catch((err) => console.error("[admin/audio] 미리듣기 실패", err));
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
    padding: "6px 14px",
    fontSize: 13,
    borderRadius: 6,
    border: "1px solid #c084fc",
    background: "#2a1e3a",
    color: "#ffffff",
    cursor: "pointer",
  };

  const tabButtonStyle = (active: boolean): React.CSSProperties => ({
    padding: "8px 18px",
    fontSize: 14,
    borderRadius: 6,
    border: `1px solid ${active ? "#4da6ff" : "#444444"}`,
    background: active ? "#1c2b3a" : "#1c2b20",
    color: active ? "#ffffff" : "#999999",
    cursor: "pointer",
  });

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
        <p style={{ color: "#cccccc" }}>말문 발음 음성 관리 화면입니다. 관리자 구글 계정으로 로그인하세요.</p>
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
      <h1 style={{ fontSize: 22 }}>발음 음성 관리</h1>
      <p style={{ color: "#cccccc" }}>
        {user.email}로 로그인됨{" "}
        <button style={{ ...buttonStyle, padding: "4px 10px", fontSize: 12 }} onClick={handleSignOut}>
          로그아웃
        </button>
      </p>

      <div style={{ display: "flex", gap: 8 }}>
        <button style={tabButtonStyle(activeTab === "word")} onClick={() => setActiveTab("word")}>
          단어 발음
        </button>
        <button style={tabButtonStyle(activeTab === "npc")} onClick={() => setActiveTab("npc")}>
          NPC 대사
        </button>
      </div>

      {activeTab === "word" && (
        <>
          {listError && <p style={{ color: "#ff6b6b" }}>{listError}</p>}
          {!challenges && !listError && <p>불러오는 중...</p>}

          {challenges && (
            <table style={{ borderCollapse: "collapse", width: "min(760px, 95vw)" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #4da6ff", textAlign: "left" }}>
                  <th style={{ padding: 8 }}>단어</th>
                  <th style={{ padding: 8 }}>티어</th>
                  <th style={{ padding: 8 }}>발음 mp3</th>
                </tr>
              </thead>
              <tbody>
                {challenges.map((c) => (
                  <tr key={c.challengeId} style={{ borderBottom: "1px solid #1c2b20" }}>
                    <td style={{ padding: 8 }}>{c.targetWord}</td>
                    <td style={{ padding: 8, color: "#cccccc" }}>{TIER_LABELS[c.tier]}</td>
                    <td style={{ padding: 8 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        {c.pronunciationAudioUrl && (
                          <button style={buttonStyle} onClick={() => handlePreview(c.pronunciationAudioUrl!)}>
                            ▶ 미리듣기
                          </button>
                        )}
                        <input
                          ref={(el) => {
                            fileInputRefs.current[c.challengeId] = el;
                          }}
                          type="file"
                          accept="audio/mpeg,.mp3"
                          style={{ fontSize: 12, maxWidth: 180 }}
                        />
                        <button
                          style={buttonStyle}
                          disabled={uploadingId === c.challengeId}
                          onClick={() => handleUpload(c.challengeId)}
                        >
                          {c.pronunciationAudioUrl ? "재업로드" : "업로드"}
                        </button>
                      </div>
                      {rowErrors[c.challengeId] && (
                        <p style={{ color: "#ff6b6b", fontSize: 12, margin: "4px 0 0" }}>{rowErrors[c.challengeId]}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {activeTab === "npc" && (
        <>
          {npcListError && <p style={{ color: "#ff6b6b" }}>{npcListError}</p>}
          {!npcs && !npcListError && <p>불러오는 중...</p>}

          {npcs && (
            <div style={{ width: "min(760px, 95vw)", display: "flex", flexDirection: "column", gap: 24 }}>
              {npcs.map((npc) => (
                <div key={npc.npcId}>
                  <h3 style={{ fontSize: 15, marginBottom: 8, color: "#7dd3fc" }}>{npc.npcLabel}</h3>
                  <table style={{ borderCollapse: "collapse", width: "100%" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #4da6ff", textAlign: "left" }}>
                        <th style={{ padding: 8, width: 40 }}>#</th>
                        <th style={{ padding: 8 }}>대사</th>
                        <th style={{ padding: 8 }}>발음 mp3</th>
                      </tr>
                    </thead>
                    <tbody>
                      {npc.lines.map((line) => {
                        const key = `${npc.npcId}_${line.lineIndex}`;
                        return (
                          <tr key={key} style={{ borderBottom: "1px solid #1c2b20" }}>
                            <td style={{ padding: 8, color: "#888888" }}>{line.lineIndex + 1}</td>
                            <td style={{ padding: 8, fontSize: 13 }}>{line.text}</td>
                            <td style={{ padding: 8 }}>
                              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                {line.voiceAudioUrl && (
                                  <button style={buttonStyle} onClick={() => handlePreview(line.voiceAudioUrl!)}>
                                    ▶ 미리듣기
                                  </button>
                                )}
                                <input
                                  ref={(el) => {
                                    npcFileInputRefs.current[key] = el;
                                  }}
                                  type="file"
                                  accept="audio/mpeg,.mp3"
                                  style={{ fontSize: 12, maxWidth: 160 }}
                                />
                                <button
                                  style={buttonStyle}
                                  disabled={npcUploadingKey === key}
                                  onClick={() => handleNpcUpload(npc.npcId, line.lineIndex)}
                                >
                                  {line.voiceAudioUrl ? "재업로드" : "업로드"}
                                </button>
                              </div>
                              {npcRowErrors[key] && (
                                <p style={{ color: "#ff6b6b", fontSize: 12, margin: "4px 0 0" }}>{npcRowErrors[key]}</p>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
