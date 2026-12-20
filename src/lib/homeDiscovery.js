// 홈 컨셉 선반. 순서는 서버 태그 목록(concept 옵션 배열)을 그대로 따른다.
// 유부녀·금기처럼 서버가 미인증 유저에게 숨긴 컨셉은 목록에 없으므로 선반·필터 값도 생기지 않고,
// 그 컨셉만 가진 캐릭터는 '기타'로 모인다.
const OTHER = 'concept:other'
const SHELF_TITLE_KEYS = { 'concept:neighbor': 'neighbors', 'concept:work': 'work', [OTHER]: 'other' }

export const NEIGHBOR_CONCEPT = 'concept:neighbor'

// 선반(items)은 캐릭터가 겹치지 않는다. allItems 는 그 컨셉의 캐릭터 전부.
export function buildHomeGroups(characters, conceptOptions) {
  const known = new Set(conceptOptions.map((option) => option.value).filter((value) => value !== OTHER))
  const assigned = new Set()
  const groups = conceptOptions.filter((option) => known.has(option.value)).map((option) => {
    const allItems = characters.filter((character) => character.tags?.includes(option.value))
    const items = allItems.filter((character) => !assigned.has(character.id))
    items.forEach((character) => assigned.add(character.id))
    return { id: option.value, label: option.label, titleKey: SHELF_TITLE_KEYS[option.value], items, allItems }
  })
  const other = characters.filter((character) => !assigned.has(character.id))
  groups.push({
    id: OTHER,
    label: conceptOptions.find((option) => option.value === OTHER)?.label,
    titleKey: SHELF_TITLE_KEYS[OTHER],
    items: other,
    allItems: other,
  })
  return groups
}

// 보이는 컨셉이 하나도 없는 캐릭터를 '기타'로 채운다 — 필터 결과가 '기타' 선반과 같아지도록.
export function withOtherConcept(characters, conceptOptions) {
  if (!conceptOptions.length) return characters
  const known = new Set(conceptOptions.map((option) => option.value))
  return characters.map((character) => character.tags?.some((tag) => known.has(tag)) ? character : { ...character, tags: [...(character.tags || []), OTHER] })
}

// 필터(컨셉·나이대·성격·몸매) — 같은 항목 안에서는 OR, 항목끼리는 AND.
// 몸매는 서버가 미인증 유저에게 내려주지 않으므로 그때는 항목 자체가 사라진다.
export const HOME_FACETS = ['concept', 'age', 'personality', 'body']

export function filterByFacets(characters, selected) {
  const byFacet = HOME_FACETS.map((key) => selected.filter((tag) => tag.startsWith(`${key}:`))).filter((tags) => tags.length)
  if (!byFacet.length) return characters
  return characters.filter((character) => byFacet.every((tags) => tags.some((tag) => character.tags?.includes(tag))))
}

// 캐릭터 상세를 보고 돌아와도 고른 조건이 남도록 세션 동안만 기억한다.
const STORAGE_KEY = 'home_character_filter'

export function loadHomeFilter() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY))
    return Array.isArray(saved) ? saved.filter((tag) => typeof tag === 'string') : []
  } catch {
    return []
  }
}

export function saveHomeFilter(tags) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tags)) } catch { /* 저장 불가 환경은 무시 */ }
}

export function homeCharacterMedia(character, reducedData, safetyMode) {
  const usable = (url) => typeof url === 'string' && /^https?:\/\//.test(url) ? url : null
  // Keep CharacterCard's media policy: homeImage has no SFW guarantee.
  const home = reducedData ? null : safetyMode ? character.homeImageSquare : character.homeImage
  return usable(home) || usable(character.profileImage) || usable(character.styles?.[0]?.images?.[0]?.filePath)
}
