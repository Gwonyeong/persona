export const RECAP_YEAR = 2026
export const RECAP_ASSET_PATH = '/images/year-recap-2026/'
// Only home discovery is time-limited. /recap remains directly accessible.
export const RECAP_BANNER_WINDOW = Object.freeze({
  start: Date.parse('2026-12-28T00:00:00+09:00'),
  endExclusive: Date.parse('2027-01-08T00:00:00+09:00'),
})

export function isRecapBannerOpen(now = Date.now()) {
  return now >= RECAP_BANNER_WINDOW.start && now < RECAP_BANNER_WINDOW.endExclusive
}

const nonNegative = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
const publicImage = (value) => typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null
const character = (value) => value && value.characterId != null && typeof value.name === 'string'
  ? { characterId: value.characterId, name: value.name, profileImage: publicImage(value.profileImage) }
  : null

// Pick only the approved SFW fields. Never pass conversation/user objects to export.
export function normalizeRecap(data, year = RECAP_YEAR) {
  if (data?.year !== year || nonNegative(data.userMessages) === null || typeof data.simple !== 'boolean'
    || !validDate(data.asOfDate) || !data.generatedAt || !Number.isFinite(Date.parse(data.generatedAt))) throw new Error('INVALID_RECAP')
  return {
    year, asOfDate: data.asOfDate, generatedAt: data.generatedAt, simple: data.simple,
    daysTogether: nonNegative(data.daysTogether), userMessages: data.userMessages,
    topCharacters: (Array.isArray(data.topCharacters) ? data.topCharacters : []).map(character).filter(Boolean).slice(0, 3),
    affinityMaxCount: nonNegative(data.affinityMaxCount),
    peakHourKst: Number.isInteger(data.peakHourKst) && data.peakHourKst >= 0 && data.peakHourKst < 24 ? data.peakHourKst : null,
    firstCharacter: character(data.firstCharacter),
  }
}

export function recapFormatters(language) {
  const locale = ['ko', 'en', 'ja'].includes(language?.split('-')[0]) ? language : 'en'
  return {
    number: (value) => new Intl.NumberFormat(locale).format(value),
    date: (value) => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date(value)),
    hour: (value) => new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date(Date.UTC(2026, 0, 1, value - 9))),
  }
}

// A hidden nickname does not even enter the export snapshot.
export function recapExportSnapshot(data, nickname, hideNickname = true) {
  return { ...normalizeRecap(data, data.year), ...(hideNickname ? {} : { nickname: String(nickname || '') }) }
}
