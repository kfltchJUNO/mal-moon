// 한글 음절 → 초성/중성/종성 분해 (순수 함수, 게임 로직과 무관한 일반 유틸).
// 유니코드 한글 음절 블록(가~힣, 0xAC00~0xD7A3)은 "(초성*21 + 중성)*28 + 종성"의
// 고정 오프셋 공식으로 분해된다 — 자세한 배경: https://en.wikipedia.org/wiki/Korean_language_and_computers
const HANGUL_BASE = 0xac00;
const HANGUL_LAST = 0xd7a3;

const CHOSEONG_COUNT = 19;
const JUNGSEONG_COUNT = 21;
const JONGSEONG_COUNT = 28;

const CHOSEONG_LIST = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
];

const JUNGSEONG_LIST = [
  "ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ",
  "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ",
];

// index 0 = 종성 없음
const JONGSEONG_LIST = [
  "", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ",
  "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
];

// 음절 하나를 초성/중성/(있으면)종성 순서로 분해. 한글 음절이 아닌 문자는 null.
export function decomposeSyllable(char: string): string[] | null {
  const code = char.codePointAt(0) ?? -1;
  if (code < HANGUL_BASE || code > HANGUL_LAST) return null;

  const offset = code - HANGUL_BASE;
  const jongseongIndex = offset % JONGSEONG_COUNT;
  const jungseongIndex = Math.floor(offset / JONGSEONG_COUNT) % JUNGSEONG_COUNT;
  const choseongIndex = Math.floor(offset / JONGSEONG_COUNT / JUNGSEONG_COUNT) % CHOSEONG_COUNT;

  const jamo = [CHOSEONG_LIST[choseongIndex], JUNGSEONG_LIST[jungseongIndex]];
  const jongseong = JONGSEONG_LIST[jongseongIndex];
  if (jongseong) jamo.push(jongseong);
  return jamo;
}

// 단어 전체를 자모 배열로 평탄화. 한글 음절이 아닌 문자(공백 등)는 건너뛴다.
export function decomposeWord(word: string): string[] {
  const result: string[] = [];
  for (const char of word) {
    const jamo = decomposeSyllable(char);
    if (jamo) result.push(...jamo);
  }
  return result;
}
