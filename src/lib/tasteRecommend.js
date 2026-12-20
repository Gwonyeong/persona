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
