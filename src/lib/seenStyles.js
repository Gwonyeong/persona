// 상점 의상 NEW 뱃지 — 유저별 '본 의상' 기록 (2026-12-17).
// 서버 isNew(공개 7일 이내) 이면서 이 유저가 아직 상세를 열어보지 않은 의상에만 NEW 를 띄운다.
// 기기 localStorage 에 유저 id 별로 저장한다 (xmasHomePromo 와 같은 패턴). 비로그인은 'guest'.
// 공개 7일이 지나면 서버가 isNew=false 를 주므로, 오래된 id 는 MAX 개수 넘으면 앞에서부터 버린다.
const MAX = 300

function storageKey(userId) {
  return `pesona.shopStyles.seen.${userId ?? 'guest'}`
}

export function readSeenStyles(userId) {
  try {
    const arr = JSON.parse(localStorage.getItem(storageKey(userId)) || '[]')
    return new Set(Array.isArray(arr) ? arr : [])
  } catch {
    return new Set()
  }
}

// 기록 후 갱신된 Set 을 돌려준다 (이미 본 의상이면 그대로)
export function markStyleSeen(userId, styleId) {
  const seen = readSeenStyles(userId)
  if (styleId == null || seen.has(styleId)) return seen
  const arr = [...seen, styleId].slice(-MAX)
  try { localStorage.setItem(storageKey(userId), JSON.stringify(arr)) } catch { /* 저장 실패면 이번 세션만 */ }
  return new Set(arr)
}

export function showStyleNewBadge(item, seen) {
  return !!item?.isNew && !item.owned && !seen.has(item.styleId)
}
