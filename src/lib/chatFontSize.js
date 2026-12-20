// 채팅 글자 크기 — 계정에 저장한다(User.onboardingState.chatFontSize, /auth/me 로 내려온다).
// localStorage 는 응답 전 첫 화면이 다른 크기로 깜빡이지 않게 하는 캐시일 뿐이고, 기준은 항상 계정 값이다.
// <html> 의 CSS 변수 --chat-fs 하나만 바꾸고, 나머지 크기는 index.css 의 .chat-fs-* 가 여기서 계산한다.
const KEY = 'pesona_chat_font_size'
export const DEFAULT_CHAT_FONT_SIZE = 'M'
export const CHAT_FONT_SIZES = { S: 14, M: 15.5, L: 17, XL: 19 }

const normalize = (size) => (Object.keys(CHAT_FONT_SIZES).includes(size) ? size : DEFAULT_CHAT_FONT_SIZE)

export function getUserChatFontSize(user) {
  return normalize(user?.onboardingState?.chatFontSize)
}

export function applyChatFontSize(size) {
  const next = normalize(size)
  document.documentElement.style.setProperty('--chat-fs', `${CHAT_FONT_SIZES[next]}px`)
  try { localStorage.setItem(KEY, next) } catch { /* 캐시 실패 무시 */ }
}

export function applyCachedChatFontSize() {
  let cached = null
  try { cached = localStorage.getItem(KEY) } catch { /* noop */ }
  applyChatFontSize(cached)
}
