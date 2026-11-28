"use client";

import { useEffect, useMemo, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import { TRACKS, TRACK_LABELS, type Track } from "@/types/user";
import { TIER_LABELS, type JamoTier } from "@/types/jamo";
import type { ReportRow, ReportDetail } from "@/types/report";
import AdminBackToGameButton from "@/components/admin/AdminBackToGameButton";

type SortKey = "level" | "combatPower" | "lastActiveAt" | "studentId";
type TrackFilter = Track | "all";

const SORT_LABELS: Record<SortKey, string> = {
  level: "레벨순",
  combatPower: "전투력순",
  lastActiveAt: "최근 활동순",
  studentId: "학번순",
};

function formatDate(ms: number | null): string {
  if (ms === null) return "-";
  return new Date(ms).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" });
}

// 자모 인벤토리 문서 id는 jamoInventoryDocId(tier, jamo) === `${tier}_${jamo}` 형태 — 자모
// 자체는 언더스코어를 포함하지 않아 첫 번째 "_" 기준으로 안전하게 분리 가능하다.
function parseJamoDocId(docId: string): { tier: JamoTier; jamo: string } {
  const idx = docId.indexOf("_");
  return { tier: docId.slice(0, idx) as JamoTier, jamo: docId.slice(idx + 1) };
}

// 15단계(학습 리포트, /admin/report): classRoster 기준 학생 진행도 요약 + 개별 상세 보기.
// 접근 제어는 /admin/roster와 동일한 Google Sign-In 게이트(UX 안내일 뿐, 실제 검증은 서버의
// requireAdmin()) — 여기서는 진행도를 조회/표시만 하고 아무것도 쓰지 않는다.
export default function AdminReportPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [trackFilter, setTrackFilter] = useState<TrackFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("lastActiveAt");

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setUser(u));
  }, []);

  async function loadRows() {
    const result = await postWithAuth<{ rows: ReportRow[] }>("/api/admin/report/list", {});
    if (!result.ok) {
      setLoadError(result.error);
      return;
    }
    setLoadError(null);
    setRows(result.data.rows);
  }

  useEffect(() => {
    if (user?.email) void loadRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      console.error("[admin/report] 구글 로그인 실패", err);
      setAuthError(err instanceof Error ? err.message : "로그인에 실패했습니다.");
    }
    setSigningIn(false);
  }

  async function handleSignOut() {
    await signOut(auth);
    setRows(null);
    setSelectedStudentId(null);
    setDetail(null);
  }

  async function handleSelectStudent(studentId: string) {
    setSelectedStudentId(studentId);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    const result = await postWithAuth<ReportDetail>("/api/admin/report/detail", { studentId });
    setDetailLoading(false);
    if (!result.ok) {
      setDetailError(result.error);
      return;
    }
    setDetail(result.data);
  }

  const filteredSortedRows = useMemo(() => {
    if (!rows) return [];
    const filtered = trackFilter === "all" ? rows : rows.filter((r) => r.assignedTrack === trackFilter);
    const sorted = [...filtered].sort((a, b) => {
      if (sortKey === "studentId") return a.studentId.localeCompare(b.studentId);
      if (sortKey === "lastActiveAt") return (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0);
      // level/combatPower: 미배정(null)은 항상 뒤로
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return bv - av;
    });
    return sorted;
  }, [rows, trackFilter, sortKey]);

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

  const selectStyle: React.CSSProperties = {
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
        <p style={{ color: "#cccccc" }}>말문 학습 리포트 화면입니다. 관리자 구글 계정으로 로그인하세요.</p>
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
      <h1 style={{ fontSize: 22 }}>학습 리포트</h1>
      <p style={{ color: "#cccccc" }}>
        {user.email}로 로그인됨{" "}
        <button style={{ ...buttonStyle, padding: "4px 10px", fontSize: 12 }} onClick={handleSignOut}>
          로그아웃
        </button>
      </p>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
        <select style={selectStyle} value={trackFilter} onChange={(e) => setTrackFilter(e.target.value as TrackFilter)}>
          <option value="all">전체 트랙</option>
          {TRACKS.map((t) => (
            <option key={t} value={t}>
              {TRACK_LABELS[t]}
            </option>
          ))}
        </select>
        <select style={selectStyle} value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
          {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
            <option key={k} value={k}>
              {SORT_LABELS[k]}
            </option>
          ))}
        </select>
      </div>

      {loadError && <p style={{ color: "#ff6b6b" }}>{loadError}</p>}

      <div style={{ display: "flex", gap: 20, width: "min(1000px, 95vw)", alignItems: "flex-start" }}>
        <table style={{ borderCollapse: "collapse", flex: 1 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #4da6ff", textAlign: "left" }}>
              <th style={{ padding: 8 }}>학번</th>
              <th style={{ padding: 8 }}>닉네임</th>
              <th style={{ padding: 8 }}>트랙</th>
              <th style={{ padding: 8 }}>레벨</th>
              <th style={{ padding: 8 }}>전투력</th>
              <th style={{ padding: 8 }}>완성 단어</th>
              <th style={{ padding: 8 }}>처치 몬스터</th>
              <th style={{ padding: 8 }}>마지막 활동</th>
            </tr>
          </thead>
          <tbody>
            {filteredSortedRows.map((row) => (
              <tr
                key={row.studentId}
                onClick={() => handleSelectStudent(row.studentId)}
                style={{
                  borderBottom: "1px solid #1c2b20",
                  cursor: "pointer",
                  background: selectedStudentId === row.studentId ? "#1c2b20" : "transparent",
                }}
              >
                <td style={{ padding: 8 }}>{row.studentId}</td>
                <td style={{ padding: 8 }}>
                  {row.nickname ? `${row.nickname}#${row.discriminator ?? "0000"}` : "-"}
                </td>
                <td style={{ padding: 8 }}>{TRACK_LABELS[row.assignedTrack]}</td>
                <td style={{ padding: 8 }}>{row.level ?? "-"}</td>
                <td style={{ padding: 8 }}>{row.combatPower ?? "-"}</td>
                <td style={{ padding: 8 }}>{row.wordsCreatedCount ?? "-"}</td>
                <td style={{ padding: 8 }}>{row.monstersDefeatedCount ?? "-"}</td>
                <td style={{ padding: 8, color: "#cccccc", fontSize: 12 }}>
                  {row.claimedByUid ? formatDate(row.lastActiveAt) : "미배정"}
                </td>
              </tr>
            ))}
            {rows && filteredSortedRows.length === 0 && (
              <tr>
                <td colSpan={8} style={{ padding: 8, color: "#888888" }}>
                  표시할 학생이 없습니다.
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {selectedStudentId && (
          <div style={{ width: 280, border: "1px solid #4ade80", borderRadius: 8, padding: 14, flexShrink: 0 }}>
            <h3 style={{ marginTop: 0, fontSize: 16 }}>{selectedStudentId} 상세</h3>
            {detailLoading && <p style={{ color: "#cccccc", fontSize: 13 }}>불러오는 중...</p>}
            {detailError && <p style={{ color: "#ff6b6b", fontSize: 13 }}>{detailError}</p>}
            {detail && !detail.claimedByUid && (
              <p style={{ color: "#cccccc", fontSize: 13 }}>아직 학번을 배정받지 않았습니다.</p>
            )}
            {detail && detail.claimedByUid && (
              <>
                <p style={{ fontSize: 13, color: "#cccccc" }}>
                  {detail.nickname ? `${detail.nickname}#${detail.discriminator ?? "0000"}` : "닉네임 없음"}
                </p>

                <h4 style={{ fontSize: 13, marginBottom: 4 }}>자모 인벤토리</h4>
                {detail.jamoInventory.length === 0 && (
                  <p style={{ fontSize: 12, color: "#888888" }}>보유한 자모가 없습니다.</p>
                )}
                <ul style={{ listStyle: "none", padding: 0, margin: 0, marginBottom: 12 }}>
                  {detail.jamoInventory.map((entry) => {
                    const { tier, jamo } = parseJamoDocId(entry.docId);
                    return (
                      <li key={entry.docId} style={{ fontSize: 12, color: "#cccccc" }}>
                        [{TIER_LABELS[tier] ?? tier}] {jamo} × {entry.count}
                      </li>
                    );
                  })}
                </ul>

                <h4 style={{ fontSize: 13, marginBottom: 4 }}>완성한 단어 ({detail.completedWords.length})</h4>
                {detail.completedWords.length === 0 && (
                  <p style={{ fontSize: 12, color: "#888888" }}>완성한 단어가 없습니다.</p>
                )}
                <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                  {detail.completedWords.map((word) => (
                    <li key={word.challengeId} style={{ fontSize: 12, marginBottom: 6 }}>
                      <strong style={{ color: "#4ade80" }}>{word.targetWord}</strong>
                      <div style={{ color: "#cccccc" }}>{word.definition}</div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
