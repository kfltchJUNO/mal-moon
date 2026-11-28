"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOutIfNotAnonymous } from "@/lib/authActions";
import { postWithAuth } from "@/lib/apiClient";
import { setBgmMuted, setBgmVolume } from "@/lib/bgm";
import { setSfxMuted, setSfxVolume } from "@/lib/sfx";
import type { UserDoc, UserSettings } from "@/types/user";

interface SettingsPanelProps {
  userDoc: UserDoc;
  onUserDocChange: (partial: Partial<UserDoc>) => void;
}

export default function SettingsPanel({ userDoc, onUserDocChange }: SettingsPanelProps) {
  const router = useRouter();
  // 슬라이더를 드래그하는 동안엔 즉시 화면/소리에 반영하되(로컬 상태), Firestore 저장은
  // 놓는 시점(release)에 한 번만 보내서 드래그 중 매 프레임 API 호출을 피한다.
  const [settings, setSettings] = useState<UserSettings>(userDoc.settings);
  const [error, setError] = useState<string | null>(null);

  // 12.14단계: 구글/이메일 정식 로그인이 생기면서(홈 화면 로그인 게이트 참고) 실제 signOut()이
  // 안전해졌다 — 정식 계정은 로그아웃 후에도 같은 이메일/구글 계정으로 다시 로그인하면 데이터가
  // 그대로 남아있다. 익명 계정 보호 로직(signOutIfNotAnonymous)은 src/lib/authActions.ts 공용 헬퍼로 분리.
  async function handleReturnToHome() {
    await signOutIfNotAnonymous();
    router.push("/");
  }

  function applyLive(next: UserSettings) {
    setBgmVolume(next.bgmVolume);
    setBgmMuted(next.bgmMuted);
    setSfxVolume(next.sfxVolume);
    setSfxMuted(next.sfxMuted);
  }

  async function persist(next: UserSettings) {
    const result = await postWithAuth<{ settings: UserSettings }>("/api/user/settings", next);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    onUserDocChange({ settings: next });
  }

  function handleVolumeChange(key: "bgmVolume" | "sfxVolume", value: number) {
    const next = { ...settings, [key]: value };
    setSettings(next);
    applyLive(next);
  }

  function handleMuteToggle(key: "bgmMuted" | "sfxMuted") {
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    applyLive(next);
    void persist(next);
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>환경설정</h3>
      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      <div style={{ marginBottom: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <span>배경음(BGM)</span>
          <button onClick={() => handleMuteToggle("bgmMuted")}>{settings.bgmMuted ? "🔇 꺼짐" : "🔊 켜짐"}</button>
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={settings.bgmVolume}
          disabled={settings.bgmMuted}
          onChange={(e) => handleVolumeChange("bgmVolume", Number(e.target.value))}
          onMouseUp={() => void persist(settings)}
          onTouchEnd={() => void persist(settings)}
          onKeyUp={() => void persist(settings)}
          style={{ width: "100%", opacity: settings.bgmMuted ? 0.4 : 1 }}
        />
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <span>효과음(SFX)</span>
          <button onClick={() => handleMuteToggle("sfxMuted")}>{settings.sfxMuted ? "🔇 꺼짐" : "🔊 켜짐"}</button>
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={settings.sfxVolume}
          disabled={settings.sfxMuted}
          onChange={(e) => handleVolumeChange("sfxVolume", Number(e.target.value))}
          onMouseUp={() => void persist(settings)}
          onTouchEnd={() => void persist(settings)}
          onKeyUp={() => void persist(settings)}
          style={{ width: "100%", opacity: settings.sfxMuted ? 0.4 : 1 }}
        />
      </div>

      <div style={{ marginTop: 24, paddingTop: 16, borderTop: "1px solid #333" }}>
        <button
          onClick={handleReturnToHome}
          style={{
            width: "100%",
            padding: "8px 0",
            fontSize: 14,
            borderRadius: 6,
            border: "1px solid #ff8080",
            background: "#3a1e1e",
            color: "#ffffff",
            cursor: "pointer",
          }}
        >
          로그아웃 (메인 화면으로)
        </button>
      </div>
    </div>
  );
}
