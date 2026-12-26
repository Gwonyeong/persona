export const AROUSED_STAGE_ORDER = [
  'AROUSED_TEASE', 'AROUSED_TOPLESS', 'AROUSED_NUDE', 'AROUSED_FOREPLAY',
  'AROUSED_INSERT', 'AROUSED_INSERT_ALT', 'AROUSED_CLIMAX', 'AROUSED_AFTERGLOW',
]

export const isArousedEmotion = (e) => typeof e === 'string' && e.startsWith('AROUSED_')

// 서버 routes/conversations.js#pickFallbackEmotion 과 동일 규칙 — 미등록 emotion을 가장 가까운 등록 단계로.
export function pickFallbackEmotion(target, available) {
  const set = new Set(available)
  if (set.has(target)) return target
  if (String(target).startsWith('AROUSED_')) {
    const idx = AROUSED_STAGE_ORDER.indexOf(target)
    if (idx >= 0) {
      const ranked = AROUSED_STAGE_ORDER
        .map((e, i) => ({ e, dist: Math.abs(i - idx), order: i }))
        .filter((c) => c.e !== target && set.has(c.e))
        .sort((a, b) => a.dist - b.dist || a.order - b.order)
      if (ranked[0]) return ranked[0].e
    }
    if (set.has('SHY')) return 'SHY'
  }
  if (set.has('NEUTRAL')) return 'NEUTRAL'
  // Safety ON 은 호출부가 흥분 이미지를 미리 빼고 넘긴다 (allowAroused).
  return available[0] || null
}
