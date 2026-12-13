export const XMAS_HOME_PROMO_IMAGE = '/images/christmas-2026/xmas-home-characters.webp'

export function xmasPromoDay(now = Date.now()) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

export function xmasPromoStorageKey(userId) {
  return `pesona.xmasBundle.2026.seen.${userId}`
}

export function hasSeenXmasPromo(userId, day = xmasPromoDay()) {
  try { return localStorage.getItem(xmasPromoStorageKey(userId)) === day } catch { return true }
}

export function recordXmasPromo(userId, day = xmasPromoDay()) {
  try {
    localStorage.setItem(xmasPromoStorageKey(userId), day)
    return true
  } catch { return false }
}
