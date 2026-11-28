"use client";

import { useEffect, useMemo, useState } from "react";
import { postWithAuth } from "@/lib/apiClient";
import { PAPER_LAYER } from "@/lib/paperTheme";
import {
  BLANK_MARKER,
  CHOICE_COUNT,
  QUESTION_KINDS,
  normalizeDraft,
  type AdminQuestion,
  type QuestionDraft,
  type QuestionKind,
} from "@/lib/questionAdmin";
import { CONTENT_TYPE_PROMPT_LABELS } from "@/types/vocab";

// 22단계(서당 훈장님 문제 관리): 관리자가 첫마을 서당 훈장님에게 말을 걸면 열리는 문제 관리 창.
// 이 창이 보이는지는 UX일 뿐이고, 실제 조회/저장은 매번 서버 requireAdmin()이 관리자 구글 계정인지 검증한다.
interface QuestionManagerPanelProps {
  onClose: () => void;
}

type KindFilter = QuestionKind | "all";
type Selection = { mode: "edit"; question: AdminQuestion } | { mode: "new" } | null;

const EMPTY_DRAFT: QuestionDraft = { exampleSentence: "", meaning: "", choices: ["", "", "", ""], answer: "" };
const KIND_LABELS = Object.fromEntries(QUESTION_KINDS.map((k) => [k.kind, k.label])) as Record<QuestionKind, string>;

export default function QuestionManagerPanel({ onClose }: QuestionManagerPanelProps) {
  const [questions, setQuestions] = useState<AdminQuestion[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [search, setSearch] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [newKind, setNewKind] = useState<QuestionKind>("standardVocab");
  const [draft, setDraft] = useState<QuestionDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [formMessage, setFormMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    void postWithAuth<{ questions: AdminQuestion[] }>("/api/admin/questions/list", {}).then((result) => {
      if (result.ok) setQuestions(result.data.questions);
      else setLoadError(result.error);
    });
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.code === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const visibleQuestions = useMemo(() => {
    if (!questions) return [];
    const keyword = search.trim();
    return questions
      .filter((q) => showHidden || !q.hidden)
      .filter((q) => kindFilter === "all" || q.kind === kindFilter)
      .filter((q) => !keyword || q.exampleSentence.includes(keyword) || q.answer.includes(keyword) || q.meaning.includes(keyword))
      .sort((a, b) => a.answer.localeCompare(b.answer, "ko"));
  }, [questions, kindFilter, search, showHidden]);

  function startEdit(question: AdminQuestion) {
    setSelection({ mode: "edit", question });
    setDraft({ exampleSentence: question.exampleSentence, meaning: question.meaning, choices: [...question.choices], answer: question.answer });
    setFormMessage(null);
  }

  function startNew() {
    setSelection({ mode: "new" });
    setDraft(EMPTY_DRAFT);
    setFormMessage(null);
  }

  function updateChoice(index: number, value: string) {
    setDraft((prev) => {
      const choices = [...prev.choices];
      const wasAnswer = prev.answer !== "" && prev.answer === choices[index];
      choices[index] = value;
      return { ...prev, choices, answer: wasAnswer ? value : prev.answer };
    });
  }

  async function handleSave() {
    if (!selection) return;
    const { error } = normalizeDraft(draft);
    if (error) {
      setFormMessage({ text: error, isError: true });
      return;
    }
    setSaving(true);
    const body = selection.mode === "edit" ? { id: selection.question.id, ...draft } : { kind: newKind, ...draft };
    const result = await postWithAuth<{ question: AdminQuestion }>("/api/admin/questions/save", body);
    setSaving(false);
    if (!result.ok) {
      setFormMessage({ text: result.error, isError: true });
      return;
    }
    const saved = result.data.question;
    setQuestions((prev) => (prev ? [...prev.filter((q) => q.id !== saved.id), saved] : [saved]));
    startEdit(saved);
    setFormMessage({ text: "저장했습니다. 학생들은 게임을 새로 열면 바뀐 문제를 받습니다.", isError: false });
  }

  async function handleToggleHidden(question: AdminQuestion) {
    const result = await postWithAuth<{ id: string; hidden: boolean }>("/api/admin/questions/set-hidden", {
      id: question.id,
      hidden: !question.hidden,
    });
    if (!result.ok) {
      setFormMessage({ text: result.error, isError: true });
      return;
    }
    const updated = { ...question, hidden: result.data.hidden };
    setQuestions((prev) => (prev ? prev.map((q) => (q.id === updated.id ? updated : q)) : prev));
    if (selection?.mode === "edit" && selection.question.id === updated.id) setSelection({ mode: "edit", question: updated });
  }

  const editingKindLabel =
    selection?.mode === "edit" ? (selection.question.kind ? KIND_LABELS[selection.question.kind] : "기타") : KIND_LABELS[newKind];
  const previewContentType =
    selection?.mode === "edit" ? selection.question.contentType : QUESTION_KINDS.find((k) => k.kind === newKind)!.contentType;

  return (
    <div style={backdropStyle}>
      <div style={panelStyle}>
        <div style={headerStyle}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/npcs/npc_teacher.png" alt="" style={{ height: 56, objectFit: "contain" }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>서당 훈장님</div>
            <div style={{ fontSize: 13, color: "#4a3420" }}>허허, 문제집을 정리해 보겠느냐? (관리자 전용)</div>
          </div>
          <button style={buttonStyle} onClick={onClose}>
            닫기 ✕
          </button>
        </div>

        <div style={bodyStyle}>
          <section style={{ flex: "1 1 360px", minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <select style={inputStyle} value={kindFilter} onChange={(e) => setKindFilter(e.target.value as KindFilter)}>
                <option value="all">전체 종류</option>
                {QUESTION_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
              <input style={{ ...inputStyle, flex: 1, minWidth: 100 }} placeholder="검색 (문장/정답/뜻)" value={search} onChange={(e) => setSearch(e.target.value)} />
              <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
                숨긴 문제 보기
              </label>
              <button style={{ ...buttonStyle, background: "#2f5d2a", color: "#fff" }} onClick={startNew}>
                + 새 문제
              </button>
            </div>
            {loadError && <p style={errorTextStyle}>{loadError}</p>}
            {!questions && !loadError && <p>불러오는 중...</p>}
            {questions && (
              <div style={{ fontSize: 12, color: "#6b4a28" }}>
                {visibleQuestions.length}개 표시 (전체 {questions.length}개)
              </div>
            )}
            <div style={listStyle}>
              {visibleQuestions.map((q) => {
                const selected = selection?.mode === "edit" && selection.question.id === q.id;
                return (
                  <div
                    key={q.id}
                    onClick={() => startEdit(q)}
                    style={{ ...rowStyle, background: selected ? "rgba(77,166,255,0.18)" : "transparent", opacity: q.hidden ? 0.55 : 1 }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <strong>{q.answer}</strong>
                      <span style={{ fontSize: 11, color: "#6b4a28" }}>
                        {q.kind ? KIND_LABELS[q.kind] : "기타"}
                        {q.hidden ? " · 숨김" : ""}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "#4a3420", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {q.exampleSentence}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section style={{ flex: "1 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {!selection && <p style={{ color: "#6b4a28" }}>왼쪽에서 문제를 고르거나 &quot;+ 새 문제&quot;를 눌러주세요.</p>}
            {selection && (
              <>
                <h3 style={{ margin: 0, fontSize: 15 }}>{selection.mode === "new" ? "새 문제" : "문제 수정"}</h3>
                <label style={labelStyle}>
                  종류
                  {selection.mode === "new" ? (
                    <select style={inputStyle} value={newKind} onChange={(e) => setNewKind(e.target.value as QuestionKind)}>
                      {QUESTION_KINDS.map((k) => (
                        <option key={k.kind} value={k.kind}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span style={{ fontSize: 13 }}>{editingKindLabel} (만든 뒤에는 바꿀 수 없음)</span>
                  )}
                </label>
                <label style={labelStyle}>
                  문제 문장 — 빈칸은 {BLANK_MARKER} 로 표시
                  <textarea
                    style={{ ...inputStyle, minHeight: 54, resize: "vertical" }}
                    value={draft.exampleSentence}
                    onChange={(e) => setDraft((prev) => ({ ...prev, exampleSentence: e.target.value }))}
                    placeholder={`예: 시장에서 빨갛고 맛있는 ${BLANK_MARKER}를 샀습니다.`}
                  />
                </label>
                <label style={labelStyle}>
                  뜻 / 설명
                  <input style={inputStyle} value={draft.meaning} onChange={(e) => setDraft((prev) => ({ ...prev, meaning: e.target.value }))} />
                </label>
                <div style={labelStyle}>
                  보기 {CHOICE_COUNT}개 — 정답에 체크
                  {draft.choices.map((choice, i) => (
                    <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        type="radio"
                        name="answer"
                        checked={draft.answer !== "" && draft.answer === choice}
                        onChange={() => setDraft((prev) => ({ ...prev, answer: choice }))}
                        disabled={!choice.trim()}
                      />
                      <input style={{ ...inputStyle, flex: 1 }} value={choice} onChange={(e) => updateChoice(i, e.target.value)} placeholder={`보기 ${i + 1}`} />
                    </div>
                  ))}
                </div>

                <div style={previewStyle}>
                  <div style={{ fontSize: 12, color: "#8fd694" }}>미리보기 — {CONTENT_TYPE_PROMPT_LABELS[previewContentType].attack}</div>
                  <div style={{ fontSize: 15, margin: "6px 0 8px" }}>{draft.exampleSentence || "(문제 문장)"}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    {draft.choices.map((choice, i) => (
                      <div
                        key={i}
                        style={{
                          padding: "6px 8px",
                          borderRadius: 4,
                          border: `1px solid ${draft.answer !== "" && draft.answer === choice ? "#4ade80" : "#4da6ff"}`,
                          background: "#2a3b2e",
                          textAlign: "center",
                          fontSize: 13,
                        }}
                      >
                        {choice || `보기 ${i + 1}`}
                      </div>
                    ))}
                  </div>
                </div>

                {formMessage && <p style={formMessage.isError ? errorTextStyle : { color: "#2f5d2a", margin: 0 }}>{formMessage.text}</p>}
                <div style={{ display: "flex", gap: 8 }}>
                  <button style={{ ...buttonStyle, background: "#2f5d2a", color: "#fff" }} disabled={saving} onClick={handleSave}>
                    {saving ? "저장 중..." : "저장"}
                  </button>
                  {selection.mode === "edit" && (
                    <button style={buttonStyle} onClick={() => handleToggleHidden(selection.question)}>
                      {selection.question.hidden ? "다시 보이기" : "숨기기"}
                    </button>
                  )}
                </div>
                {selection.mode === "edit" && (
                  <p style={{ fontSize: 11, color: "#6b4a28", margin: 0 }}>
                    숨긴 문제는 학생들에게 더 이상 나오지 않습니다. 학생들의 복습 기록이 문제와 연결돼 있어 삭제 대신 숨깁니다.
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

const backdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 40,
  background: "rgba(0,0,0,0.55)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 12,
};

const panelStyle: React.CSSProperties = {
  width: "min(1000px, 96vw)",
  maxHeight: "92vh",
  display: "flex",
  flexDirection: "column",
  borderRadius: 14,
  background: PAPER_LAYER,
  color: "#2b1c10",
  boxShadow: "0 10px 34px rgba(0,0,0,0.6)",
  border: "6px solid #4a2e18",
  overflow: "hidden",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  padding: "10px 16px",
  borderBottom: "1px solid rgba(74,46,24,0.35)",
};

const bodyStyle: React.CSSProperties = {
  display: "flex",
  gap: 16,
  padding: 16,
  overflowY: "auto",
  flexWrap: "wrap",
};

const listStyle: React.CSSProperties = {
  maxHeight: "56vh",
  overflowY: "auto",
  border: "1px solid rgba(74,46,24,0.3)",
  borderRadius: 6,
  background: "rgba(255,255,255,0.35)",
};

const rowStyle: React.CSSProperties = {
  padding: "6px 10px",
  borderBottom: "1px solid rgba(74,46,24,0.15)",
  cursor: "pointer",
};

const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600 };

const inputStyle: React.CSSProperties = {
  padding: "6px 8px",
  fontSize: 13,
  borderRadius: 5,
  border: "1px solid rgba(74,46,24,0.45)",
  background: "rgba(255,255,255,0.85)",
  color: "#2b1c10",
  fontWeight: 400,
};

const buttonStyle: React.CSSProperties = {
  padding: "6px 12px",
  fontSize: 13,
  borderRadius: 6,
  border: "1px solid #4a2e18",
  background: "rgba(255,255,255,0.7)",
  color: "#2b1c10",
  cursor: "pointer",
};

const previewStyle: React.CSSProperties = {
  background: "#14100f",
  color: "#ffffff",
  borderRadius: 8,
  padding: 12,
};

const errorTextStyle: React.CSSProperties = { color: "#b42318", margin: 0 };
