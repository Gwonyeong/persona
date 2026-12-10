const PRIORITY_GROUPS = [
  { id: 'neighbor', tags: ['relation:neighbor'], titleKey: 'neighbors' },
  { id: 'work', tags: ['relation:coworker', 'relation:boss_sub'], titleKey: 'work' },
  { id: 'stranger', tags: ['relation:stranger'], titleKey: 'strangers' },
]

export function matchesHomeGroup(character, group) {
  return group.tags.some((tag) => character.tags?.includes(tag))
}

// Stable, non-overlapping shelves. A filter still finds every character carrying
// that relationship, including characters assigned to another shelf on All.
export function buildHomeGroups(characters, relationOptions) {
  const claimedTags = new Set(PRIORITY_GROUPS.flatMap((group) => group.tags))
  const definitions = [
    ...PRIORITY_GROUPS,
    ...relationOptions.filter((option) => !claimedTags.has(option.value)).map((option) => ({
      id: option.value,
      tags: [option.value],
      label: option.label,
    })),
  ]
  const assigned = new Set()
  const groups = definitions.map((definition) => {
    const allItems = characters.filter((character) => matchesHomeGroup(character, definition))
    const items = allItems.filter((character) => !assigned.has(character.id))
    items.forEach((character) => assigned.add(character.id))
    return { ...definition, items, allItems }
  })
  const other = characters.filter((character) => !assigned.has(character.id))
  if (other.length) groups.push({ id: 'other', titleKey: 'other', tags: [], items: other, allItems: other })
  return groups
}

export function homeCharacterMedia(character, reducedData, safetyMode) {
  const usable = (url) => typeof url === 'string' && /^https?:\/\//.test(url) ? url : null
  // Keep CharacterCard's media policy: homeImage has no SFW guarantee.
  const home = reducedData ? null : safetyMode ? character.homeImageSquare : character.homeImage
  return usable(home) || usable(character.profileImage) || usable(character.styles?.[0]?.images?.[0]?.filePath)
}
