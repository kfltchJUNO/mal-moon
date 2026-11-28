"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import { signOutIfNotAnonymous } from "@/lib/authActions";
import { ADMIN_EMAILS } from "@/lib/adminEmails";
import { normalizeUserDoc, TRACKS, TRACK_LABELS, type Track, type UserDoc } from "@/types/user";
import {
  CHARACTER_NICKNAME_MAX_LENGTH,
  PRESET_IDS,
  getCharacterNickname,
  getCharacterTrack,
  getPresetGender,
  type CharacterDoc,
  type Gender,
  type PresetId,
} from "@/types/character";
import { characterAssetUrl, presetTextureKey } from "@/lib/characterLayers";

// "male_2" -> "2" — 프리셋 카드 라벨을 헤어/눈 설명 대신 "스타일 N"으로 단순 표기하는 데 쓴다.
function presetStyleNumber(presetId: PresetId): string {
  return presetId.split("_")[1];
}

const MAX_SLOTS = 3;

export default function CharactersPage() {
  const router = useRouter();
  const [uid, setUid] = useState<string | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [characters, setCharacters] = useState<Record<string, CharacterDoc> | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState<PresetId | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [nickname, setNickname] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 12.15단계: 우측 상단 "관리자 페이지" 버튼 노출 여부 — 클라이언트 쪽 판단은 UX일 뿐이고
  // 실제 관리자 API는 여전히 requireAdmin()이 서버에서 토큰을 검증한다(adminEmails.ts 참고).
  const [isAdminUser, setIsAdminUser] = useState(false);

  // 12.14단계: 홈(/)의 익명 로그인 자동 발급이 폐기되면서, 로그인 없이 이 화면에 직접
  // 진입하면(북마크, 새로고침 등) 더 이상 새 익명 계정을 만들어주지 않는다 — 홈으로 돌려보내
  // 실제 로그인(구글/이메일)을 거치게 한다.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setUid(user.uid);
        const isGoogle = user.providerData.some((p) => p.providerId === "google.com");
        setIsAdminUser(isGoogle && !!user.email && ADMIN_EMAILS.includes(user.email));
      } else {
        router.replace("/");
      }
    });
    return unsubscribe;
  }, [router]);

  // 12.15단계: 구글 로그인 후 다른 계정으로 전환할 방법이 없다는 사용자 리포트로 추가 — 캐시
  // 삭제 없이도 계정을 바꿀 수 있게 로그아웃 버튼을 캐릭터 선택 화면 상단에 노출한다.
  async function handleLogout() {
    await signOutIfNotAnonymous();
    router.push("/");
  }

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    (async () => {
      try {
        const userSnap = await getDoc(doc(db, "users", uid));
        const normalized = normalizeUserDoc(userSnap.data() as Partial<UserDoc> | undefined);
        if (cancelled) return;
        if (!normalized.nickname) {
          router.replace("/");
          return;
        }
        setUserDoc(normalized);

        const charactersSnap = await getDocs(collection(db, "users", uid, "characters"));
        if (cancelled) return;
        const map: Record<string, CharacterDoc> = {};
        charactersSnap.docs.forEach((d) => {
          map[d.id] = d.data() as CharacterDoc;
        });
        setCharacters(map);
      } catch (err) {
        console.error("[characters] 데이터 로드 실패", err);
        if (!cancelled) setError("캐릭터 정보를 불러오지 못했습니다.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, router]);

  async function handleSelect(characterId: string) {
    setBusy(true);
    setError(null);
    const result = await postWithAuth<{ characterId: string }>("/api/character/select", { characterId });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push("/play");
  }

  async function handleDelete(characterId: string) {
    const character = characters?.[characterId];
    if (!character) return;
    const confirmed = window.confirm(
      `"${getCharacterNickname(character)}" 캐릭터를 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다. (레벨/골드/장비 등 계정 진행도는 영향받지 않습니다)`
    );
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    const result = await postWithAuth<{ characterId: string; activeCharacterId: string | null }>(
      "/api/character/delete",
      { characterId }
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCharacters((prev) => {
      if (!prev) return prev;
      const next = { ...prev };
      delete next[characterId];
      return next;
    });
  }

  const characterEntries = characters ? Object.entries(characters) : [];
  const isFirstCharacter = characterEntries.length === 0;
  const usedTracks = characterEntries.map(([, character]) => getCharacterTrack(character));

  async function handleCreate() {
    const trimmed = nickname.trim();
    if (!trimmed) {
      setError("캐릭터 닉네임을 입력해주세요.");
      return;
    }
    if (!selectedPresetId) {
      setError("캐릭터 외형을 선택해주세요.");
      return;
    }
    // 슬롯1(첫 캐릭터)은 서버가 계정 배정 트랙으로 강제 지정하므로 트랙 선택이 필요 없다.
    if (!isFirstCharacter && !selectedTrack) {
      setError("체험할 트랙을 선택해주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await postWithAuth<{ characterId: string }>("/api/character/create", {
      presetId: selectedPresetId,
      nickname: trimmed,
      ...(isFirstCharacter ? {} : { track: selectedTrack }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push("/play");
  }

  const containerStyle: React.CSSProperties = {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
    background: "#0f1a12",
    color: "#ffffff",
    padding: 24,
  };

  const slotsRowStyle: React.CSSProperties = { display: "flex", gap: 16 };

  const slotCardStyle: React.CSSProperties = {
    width: 160,
    // 12.14단계: 기존 250px는 프리뷰(162px)+닉네임+버튼 2개의 실제 콘텐츠 합보다 작아서,
    // 브라우저의 기본 flex-shrink가 카드 높이를 눌러 압축했다 — 그런데 프리뷰 내부의
    // 눈/헤어/바디 이미지는 JS가 계산한 고정 px 좌표로 절대배치돼 있어 함께 줄어들지
    // 않고, 압축된 카드 경계 밖으로 그대로 삐져나와 아래의 닉네임 텍스트/버튼과
    // 겹쳐 보이는 버그로 이어졌다(사용자 리포트로 발견). 실제 콘텐츠가 들어갈 만큼
    // 넉넉하게 높이를 키워 애초에 압축이 필요 없게 한다.
    height: 290,
    borderRadius: 10,
    border: "1px solid #4da6ff",
    background: "#1c2b20",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 12,
  };

  // 위 압축 버그의 재발 방지용 안전장치 — 카드 높이를 넉넉히 키운 지금도 혹시 모를 축소를
  // flexShrink:0으로 원천 차단하고, 닉네임은 긴 텍스트가 여러 줄로 늘어나 다시 같은 문제를
  // 일으키지 않도록 한 줄+말줄임표로 고정한다.
  const noShrinkStyle: React.CSSProperties = { flexShrink: 0 };
  const nicknameStyle: React.CSSProperties = {
    margin: 0,
    flexShrink: 0,
    maxWidth: 136,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  };

  const buttonStyle: React.CSSProperties = {
    padding: "8px 18px",
    fontSize: 14,
    borderRadius: 6,
    border: "1px solid #c084fc",
    background: "#2a1e3a",
    color: "#ffffff",
    cursor: "pointer",
  };

  const deleteButtonStyle: React.CSSProperties = {
    padding: "4px 12px",
    fontSize: 12,
    borderRadius: 6,
    border: "1px solid #663333",
    background: "transparent",
    color: "#ff6b6b",
    cursor: "pointer",
  };

  if (!uid || !userDoc || !characters) {
    return (
      <div style={containerStyle}>
        <p>불러오는 중...</p>
        {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}
      </div>
    );
  }

  const emptySlots = MAX_SLOTS - characterEntries.length;

  const topBarStyle: React.CSSProperties = {
    position: "fixed",
    top: 16,
    right: 16,
    display: "flex",
    gap: 8,
    zIndex: 10,
  };

  const topBarButtonStyle: React.CSSProperties = {
    padding: "6px 14px",
    fontSize: 13,
    borderRadius: 6,
    border: "1px solid #666",
    background: "#1c2b20",
    color: "#ffffff",
    cursor: "pointer",
  };

  return (
    <div style={containerStyle}>
      <div style={topBarStyle}>
        {isAdminUser && (
          <button style={{ ...topBarButtonStyle, border: "1px solid #4da6ff" }} onClick={() => router.push("/admin/roster")}>
            관리자 페이지
          </button>
        )}
        <button style={topBarButtonStyle} onClick={handleLogout}>
          계정 전환(로그아웃)
        </button>
      </div>

      <h1 style={{ fontSize: 24 }}>{userDoc.nickname}님, 캐릭터를 선택하세요</h1>

      <div style={slotsRowStyle}>
        {characterEntries.map(([characterId, character]) => {
          return (
            <div key={characterId} style={slotCardStyle}>
              <div style={noShrinkStyle}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={characterAssetUrl(presetTextureKey(character.presetId, character.outfitTier ?? 1))}
                  alt=""
                  style={{ height: 120, imageRendering: "pixelated" }}
                />
              </div>
              <p style={nicknameStyle} title={getCharacterNickname(character)}>
                {getCharacterNickname(character)}
              </p>
              <p style={{ margin: 0, fontSize: 11, color: "#4da6ff", flexShrink: 0 }}>
                {TRACK_LABELS[getCharacterTrack(character)]} 트랙
              </p>
              <button style={{ ...buttonStyle, ...noShrinkStyle }} disabled={busy} onClick={() => handleSelect(characterId)}>
                선택
              </button>
              <button style={{ ...deleteButtonStyle, ...noShrinkStyle }} disabled={busy} onClick={() => handleDelete(characterId)}>
                삭제
              </button>
            </div>
          );
        })}

        {emptySlots > 0 &&
          Array.from({ length: emptySlots }).map((_, i) => (
            <button
              key={`empty-${i}`}
              style={{ ...slotCardStyle, cursor: "pointer", fontSize: 40, color: "#666" }}
              onClick={() => {
                setSelectedPresetId(null);
                setSelectedTrack(null);
                setNickname("");
                setError(null);
                setShowCreateForm(true);
              }}
            >
              +
            </button>
          ))}
      </div>

      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      {showCreateForm && (
        <CharacterCreateForm
          selectedPresetId={selectedPresetId}
          onSelectPreset={setSelectedPresetId}
          nickname={nickname}
          setNickname={setNickname}
          busy={busy}
          isFirstCharacter={isFirstCharacter}
          primaryTrack={userDoc.track}
          availableTracks={TRACKS.filter((t) => !usedTracks.includes(t))}
          selectedTrack={selectedTrack}
          onSelectTrack={setSelectedTrack}
          onCancel={() => setShowCreateForm(false)}
          onCreate={handleCreate}
        />
      )}
    </div>
  );
}

interface CharacterCreateFormProps {
  selectedPresetId: PresetId | null;
  onSelectPreset: (presetId: PresetId) => void;
  nickname: string;
  setNickname: React.Dispatch<React.SetStateAction<string>>;
  busy: boolean;
  // 12.17단계(캐릭터 슬롯 구조 개편): 슬롯1(계정의 첫 캐릭터)은 트랙 선택 없이 계정 배정
  // 트랙(primaryTrack)으로 고정, 슬롯2/3은 아직 안 쓴 트랙(availableTracks) 중 하나를 선택.
  isFirstCharacter: boolean;
  primaryTrack: Track;
  availableTracks: Track[];
  selectedTrack: Track | null;
  onSelectTrack: (track: Track) => void;
  onCancel: () => void;
  onCreate: () => void;
}

// 12.3단계(대규모 확장 1단계): 자유 조합 커스터마이징 UI를 폐기하고, 11.1~12.2단계에서 픽셀
// 단위로 재검증을 마친 6개 프리셋 중 하나를 고르는 방식으로 단순화(CLAUDE.md 결정사항 참고).
function CharacterCreateForm({
  selectedPresetId,
  onSelectPreset,
  nickname,
  setNickname,
  busy,
  isFirstCharacter,
  primaryTrack,
  availableTracks,
  selectedTrack,
  onSelectTrack,
  onCancel,
  onCreate,
}: CharacterCreateFormProps) {
  // 선택된 프리셋이 있으면 그 성별을 그대로 반영(예: 슬롯 재생성 흐름), 없으면 기본값 male.
  const [selectedGender, setSelectedGender] = useState<Gender>(
    selectedPresetId ? getPresetGender(selectedPresetId) : "male"
  );

  const panelStyle: React.CSSProperties = {
    width: 520,
    background: "#14100f",
    border: "2px solid #c084fc",
    borderRadius: 10,
    padding: 20,
    display: "flex",
    flexDirection: "column",
    gap: 14,
    alignItems: "center",
  };

  const genderToggleStyle: React.CSSProperties = {
    display: "flex",
    gap: 8,
    width: "100%",
  };

  const genderButtonStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: "8px 0",
    fontSize: 14,
    fontWeight: active ? 700 : 400,
    borderRadius: 6,
    border: active ? "2px solid #4da6ff" : "1px solid #444",
    background: active ? "#1e2f45" : "#1c2b20",
    color: "#ffffff",
    cursor: "pointer",
  });

  const presetGridStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: 12,
    width: "100%",
  };

  const presetCardStyle = (active: boolean): React.CSSProperties => ({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    padding: 10,
    borderRadius: 8,
    border: active ? "2px solid #ffe066" : "1px solid #444",
    background: active ? "#3a3320" : "#1c2b20",
    cursor: "pointer",
  });

  const buttonStyle: React.CSSProperties = {
    padding: "8px 18px",
    fontSize: 14,
    borderRadius: 6,
    border: "1px solid #c084fc",
    background: "#2a1e3a",
    color: "#ffffff",
    cursor: "pointer",
  };

  const visiblePresetIds = PRESET_IDS.filter((presetId) => getPresetGender(presetId) === selectedGender);

  return (
    <div style={panelStyle}>
      <h3 style={{ margin: 0 }}>캐릭터 생성</h3>

      <div style={{ width: "100%" }}>
        <p style={{ margin: "4px 0", fontSize: 12, color: "#cccccc" }}>캐릭터 닉네임</p>
        <input
          type="text"
          value={nickname}
          maxLength={CHARACTER_NICKNAME_MAX_LENGTH}
          onChange={(e) => setNickname(e.target.value)}
          placeholder="예: 다온이"
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "8px 10px",
            fontSize: 14,
            borderRadius: 6,
            border: "1px solid #444",
            background: "#1c2b20",
            color: "#ffffff",
          }}
        />
      </div>

      <div style={{ width: "100%" }}>
        <p style={{ margin: "4px 0", fontSize: 12, color: "#cccccc" }}>트랙</p>
        {isFirstCharacter ? (
          <p style={{ margin: 0, fontSize: 13, color: "#4da6ff" }}>
            {TRACK_LABELS[primaryTrack]} 트랙으로 자동 배정됩니다 (계정에 배정된 트랙, 변경 불가)
          </p>
        ) : (
          <div style={genderToggleStyle}>
            {availableTracks.map((track) => (
              <button
                key={track}
                type="button"
                style={genderButtonStyle(selectedTrack === track)}
                onClick={() => onSelectTrack(track)}
              >
                {TRACK_LABELS[track]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ width: "100%" }}>
        <p style={{ margin: "4px 0", fontSize: 12, color: "#cccccc" }}>성별</p>
        <div style={genderToggleStyle}>
          <button type="button" style={genderButtonStyle(selectedGender === "male")} onClick={() => setSelectedGender("male")}>
            남성
          </button>
          <button
            type="button"
            style={genderButtonStyle(selectedGender === "female")}
            onClick={() => setSelectedGender("female")}
          >
            여성
          </button>
        </div>
      </div>

      <div style={{ width: "100%" }}>
        <p style={{ margin: "4px 0", fontSize: 12, color: "#cccccc" }}>외형 선택</p>
        <div style={presetGridStyle}>
          {visiblePresetIds.map((presetId) => {
            return (
              <div
                key={presetId}
                style={presetCardStyle(selectedPresetId === presetId)}
                onClick={() => onSelectPreset(presetId)}
              >
                {/* 12.14단계 결정 유지: 신규 캐릭터는 outfitTier=1(최저 레벨)로 시작하므로,
                    생성 화면 미리보기도 실제 시작 모습과 일치하도록 항상 tier1 완성형 이미지를
                    보여준다(Lv3 이미지를 쓰면 "생성 화면과 게임 화면이 다르게 보인다"는 혼란). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={characterAssetUrl(presetTextureKey(presetId, 1))}
                  alt=""
                  style={{ height: 140, imageRendering: "pixelated" }}
                />
                <p style={{ margin: 0, fontSize: 12, color: "#cccccc", textAlign: "center" }}>
                  스타일 {presetStyleNumber(presetId)}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
        <button
          style={buttonStyle}
          disabled={busy || !nickname.trim() || !selectedPresetId || (!isFirstCharacter && !selectedTrack)}
          onClick={onCreate}
        >
          생성
        </button>
        <button style={{ ...buttonStyle, border: "1px solid #666", background: "#222" }} disabled={busy} onClick={onCancel}>
          취소
        </button>
      </div>
    </div>
  );
}
