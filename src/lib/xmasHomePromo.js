export const XMAS_HOME_PROMO_IMAGE = '/images/christmas-2026/xmas-home-characters.webp'
export const XMAS_PROMO_PREPARE_MS = 1500

// Contain the essential 941×720 area; only the lower body/background may be clipped.
export function xmasPromoArtworkSize(width, height) {
  const scale = Math.max(0, Math.min(width / 941, height / 720))
  return { width: 941 * scale, height: 1672 * scale }
}

// One reservation per home mount, never renewed by a status refresh or account change.
export function reserveXmasPromoEntry({ onCancel, target = window, visibilityTarget = document,
  now = () => performance.now(), schedule = setTimeout, unschedule = clearTimeout }) {
  const deadline = now() + XMAS_PROMO_PREPARE_MS
  let state = 'pending'
  let timer
  const interactions = ['pointerdown', 'touchstart', 'keydown', 'input', 'scroll', 'wheel', 'focusin', 'blur', 'pagehide']
  const detach = () => {
    unschedule(timer)
    interactions.forEach((name) => target.removeEventListener(name, cancel, true))
    visibilityTarget.removeEventListener('visibilitychange', onVisibility)
  }
  function cancel() {
    if (state !== 'pending') return
    state = 'cancelled'
    detach()
    onCancel()
  }
  function onVisibility() { if (visibilityTarget.hidden) cancel() }
  const pending = () => {
    if (state === 'pending' && now() >= deadline) cancel()
    return state === 'pending'
  }
  interactions.forEach((name) => target.addEventListener(name, cancel, { capture: true, passive: true }))
  visibilityTarget.addEventListener('visibilitychange', onVisibility)
  timer = schedule(cancel, XMAS_PROMO_PREPARE_MS)
  if (visibilityTarget.hidden) cancel()
  return {
    pending,
    show() {
      if (state === 'shown') return true // React StrictMode replays the dialog layout effect.
      if (!pending()) return false
      state = 'shown'
      detach()
      return true
    },
    cancel,
    dispose() { cancel(); detach() },
  }
}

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
