// 답변 출력 속도 — 이 기기에 저장하고 모든 1:1 채팅방에 적용한다. 값은 보통 대비 배속이다.
const KEY = 'pesona_reply_speed'
export const DEFAULT_REPLY_SPEED = 'NORMAL'
export const REPLY_SPEEDS = { SLOW: 0.6, NORMAL: 1, FAST: 2, INSTANT: Infinity }

export function getReplySpeed() {
  try {
    const saved = localStorage.getItem(KEY)
    return Object.keys(REPLY_SPEEDS).includes(saved) ? saved : DEFAULT_REPLY_SPEED
  } catch { return DEFAULT_REPLY_SPEED }
}

export function saveReplySpeed(speed) {
  try { localStorage.setItem(KEY, speed) } catch { /* 저장 실패 시 이번 화면에서만 적용 */ }
}
