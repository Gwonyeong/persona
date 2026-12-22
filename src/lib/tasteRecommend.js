// 가입할 때 고른 취향(user.onboardingState.favoriteTags)으로 추천 캐릭터를 고른다.
export const MAX_FAVORITE_CONCEPTS = 3

const DAY = 24 * 3600 * 1000

// 취향이 맞는 캐릭터끼리의 순서 = 인기(popRank) + 신작.
// 2026-12-20 과거 대화 10,744건 검증에서 이 조합이 인기순 단독보다 잘 맞았다 (상위 6명 적중 27.8% → 37.7%).
function appeal(character, now) {
  const popular = character.popRank ? 1 / (1 + character.popRank / 20) : 0
  const published = character.publishedAt ? new Date(character.publishedAt).getTime() : 0
  const fresh = published ? 1 / (1 + Math.max(0, now - published) / DAY / 14) : 0
  return popular + fresh
}

// 컨셉을 골랐으면 그 컨셉인 캐릭터만, 몸매만 골랐으면 몸매가 맞는 캐릭터만. 둘 다 맞으면 맨 앞에 온다.
export function recommendByTaste(characters, favoriteTags, limit = 12) {
  const concepts = (favoriteTags || []).filter((tag) => tag.startsWith('concept:'))
  const bodies = (favoriteTags || []).filter((tag) => tag.startsWith('body:'))
  if (!concepts.length && !bodies.length) return []
  const now = Date.now()
  const has = (character, tags) => tags.some((tag) => character.tags?.includes(tag))
  return characters
    .filter((character) => has(character, concepts.length ? concepts : bodies))
    .map((character) => ({ character, score: (concepts.length && has(character, bodies) ? 10 : 0) + appeal(character, now) }))
    .sort((a, b) => b.score - a.score || a.character.id - b.character.id)
    .slice(0, limit)
    .map(({ character }) => character)
}

// 컨셉 선택 타일에 쓸 대표 캐릭터 — 여러 컨셉에 걸친 캐릭터가 반복되지 않게 겹치면 다음 순위를 쓴다.
export function conceptCovers(characters, conceptOptions) {
  const used = new Set()
  return conceptOptions
    .filter((option) => option.value !== 'concept:other')
    .map((option) => {
      const ranked = recommendByTaste(characters, [option.value], characters.length).filter((character) => character.profileImage)
      const cover = ranked.find((character) => !used.has(character.id)) || ranked[0]
      if (cover) used.add(cover.id)
      return { ...option, cover }
    })
    .filter((option) => option.cover)
}

// ── 대화 이력 기반: 아직 못 만난 취향 캐릭터 ──
// 2026-12-22 실측: 공개 90일+ 캐릭터 86명 중 52명이 7일간 새 대화 3건 미만. 신작은 '최근 합류' 선반이 따로 있으니
// 여기서는 만난 캐릭터들의 컨셉으로 취향을 잡고, 아직 안 만난 캐릭터 중 덜 알려진 쪽을 앞에 세운다.
// 하루 단위 시드로 섞어 매일 다른 얼굴이 올라오게 한다.

// 만난 캐릭터에 많이 붙은 컨셉 순 (최대 limit 개). 한 명뿐인 컨셉도 취향으로 친다.
export function tasteFromHistory(characters, metIds, limit = MAX_FAVORITE_CONCEPTS) {
  const met = new Set(metIds)
  const counts = new Map()
  for (const character of characters) {
    if (!met.has(character.id)) continue
    for (const tag of character.tags || []) {
      if (tag.startsWith('concept:') && tag !== 'concept:other') counts.set(tag, (counts.get(tag) || 0) + 1)
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([tag]) => tag)
}

function dailyHash(text, day) {
  let h = 0x811c9dc5
  const input = `${day}:${text}`
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 0x01000193)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

// tags: 취향 컨셉(가입 때 고른 것 또는 tasteFromHistory). metIds: 이미 만난 캐릭터 — 결과에서 뺀다.
// 순서 = 겹치는 취향 컨셉 수 + 덜 알려진 정도(인기 순위 밖·하위일수록) + 오늘의 섞기.
// 공개 30일 이내 신작은 '최근 합류'에 이미 나오므로 뺀다.
export function recommendUnmet(characters, tags, metIds, { limit = 12, now = Date.now() } = {}) {
  const concepts = (tags || []).filter((tag) => tag.startsWith('concept:'))
  if (!concepts.length) return []
  const met = new Set(metIds)
  const day = Math.floor((now + 9 * 3600 * 1000) / DAY) // KST 날짜
  const maxRank = Math.max(1, ...characters.map((character) => character.popRank || 0))
  return characters
    .filter((character) => !met.has(character.id))
    .filter((character) => !character.publishedAt || now - new Date(character.publishedAt).getTime() > 30 * DAY)
    .map((character) => {
      const overlap = concepts.filter((tag) => character.tags?.includes(tag)).length
      const obscure = character.popRank ? character.popRank / maxRank : 1 // 0(인기) ~ 1(순위 밖)
      return { character, overlap, score: overlap + obscure * 0.8 + dailyHash(String(character.id), day) * 0.8 }
    })
    .filter(({ overlap }) => overlap > 0)
    .sort((a, b) => b.score - a.score || a.character.id - b.character.id)
    .slice(0, limit)
    .map(({ character }) => character)
}
