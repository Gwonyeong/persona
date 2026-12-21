// 광고로 들어온 비로그인 방문자를 캐릭터 전용 랜딩으로 보낸다.
// 집행 중인 광고 주소(/characters/:id?…utm_medium=paid…)를 그대로 쓸 수 있게 앱 안에서 옮긴다.
// 랜딩 원고·영상은 pages/user/adLandingScripts.js
export const AD_LANDING_SLUGS = { 111: 'miso', 144: 'dayeon', 76: 'seohee' }

/** @returns {string|null} 옮겨 갈 주소(utm 유지). 광고 유입이 아니거나 로그인했으면 null */
export function getAdLandingPath({ characterId, search, token }) {
  const slug = AD_LANDING_SLUGS[characterId]
  if (!slug || token) return null
  return new URLSearchParams(search).get('utm_medium') === 'paid' ? `/hello/${slug}${search}` : null
}
