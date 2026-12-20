// 광고로 들어온 비로그인 방문자를 전용 랜딩으로 보낸다.
// 집행 중인 광고 주소(/characters/111?…utm_medium=paid…)를 그대로 쓸 수 있게 앱 안에서 옮긴다.
export const MISO_CHARACTER_ID = 111

const LANDINGS = { [MISO_CHARACTER_ID]: '/hello/miso' }

/** @returns {string|null} 옮겨 갈 주소(utm 유지). 광고 유입이 아니거나 로그인했으면 null */
export function getAdLandingPath({ characterId, search, token }) {
  const landing = LANDINGS[characterId]
  if (!landing || token) return null
  return new URLSearchParams(search).get('utm_medium') === 'paid' ? landing + search : null
}
