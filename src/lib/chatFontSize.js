// 글자 크기(채팅 + 메인 홈) — 계정에 저장한다(User.onboardingState.chatFontSize, /auth/me 로 내려온다).
// localStorage 는 응답 전 첫 화면이 다른 크기로 깜빡이지 않게 하는 캐시일 뿐이고, 기준은 항상 계정 값이다.
// <html> 의 CSS 변수만 바꾼다. 채팅은 --chat-fs(index.css 의 .chat-fs-*), 홈은 --ui-scale(글자·카드 배율)을 쓴다.
const KEY = 'pesona_chat_font_size'
export const DEFAULT_CHAT_FONT_SIZE = 'M'
export const CHAT_FONT_SIZES = { S: 14, M: 15.5, L: 17, XL: 19 }
const UI_SCALES = { S: 0.93, M: 1, L: 1.12, XL: 1.25 }

const normalize = (size) => (Object.keys(CHAT_FONT_SIZES).includes(size) ? size : DEFAULT_CHAT_FONT_SIZE)

export function getUserChatFontSize(user) {
  return normalize(user?.onboardingState?.chatFontSize)
}

export function applyChatFontSize(size) {
  const next = normalize(size)
  document.documentElement.style.setProperty('--chat-fs', `${CHAT_FONT_SIZES[next]}px`)
  document.documentElement.style.setProperty('--ui-scale', String(UI_SCALES[next]))
  try { localStorage.setItem(KEY, next) } catch { /* 캐시 실패 무시 */ }
}

export function applyCachedChatFontSize() {
  let cached = null
  try { cached = localStorage.getItem(KEY) } catch { /* noop */ }
  applyChatFontSize(cached)
}
