// 채팅 글자 크기 — 기기 단위(localStorage)로 기억하고 모든 채팅방에 적용한다.
// <html> 의 CSS 변수 --chat-fs 하나만 바꾸고, 나머지 크기는 index.css 의 .chat-fs-* 가 여기서 계산한다.
const KEY = 'pesona_chat_font_size'
const DEFAULT_SIZE = 'M'

export const CHAT_FONT_SIZES = { S: 14, M: 15.5, L: 17, XL: 19 }

export function getChatFontSize() {
  try {
    const saved = localStorage.getItem(KEY)
    return Object.keys(CHAT_FONT_SIZES).includes(saved) ? saved : DEFAULT_SIZE
  } catch { return DEFAULT_SIZE }
}

export function applyChatFontSize(size = getChatFontSize()) {
  document.documentElement.style.setProperty('--chat-fs', `${CHAT_FONT_SIZES[size]}px`)
}

export function setChatFontSize(size) {
  try { localStorage.setItem(KEY, size) } catch { /* 저장 실패해도 이번 화면에는 적용 */ }
  applyChatFontSize(size)
}
