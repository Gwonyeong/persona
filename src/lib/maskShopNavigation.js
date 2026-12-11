// 마스크 상점 — 라이트 중심 통합 상점 (C안, 2026-12-11)
// 상단 가로탭 없이 기본 화면(overview = 'shop')이 라이트 구독 + 마스크 충전 + 하단 디렉터리를 보여 준다.
// 나머지 목적지는 overview 의 하위 화면이다. 기존 ?tab= 값과 URL 은 전부 그대로 유효하다.
export const MASK_SHOP_TABS = ['subscription', 'shop', 'pass', 'gacha', 'styles', 'free']

// overview — ?tab 없음 / ?tab=shop / 알 수 없는 값
export const MASK_SHOP_OVERVIEW = 'shop'
// overview 하단 2×2 디렉터리 순서 (패스 · 가챠 / 의상 · 무료)
export const MASK_SHOP_DIRECTORY = ['pass', 'gacha', 'styles', 'free']

// 가챠 박스 목록은 상점 '가챠' 하위 화면에 있다 (/gacha 는 여기로 리다이렉트). 박스 상세 /gacha/:id 의 뒤로가기도 여기로.
export const GACHA_SHOP_URL = '/mask-shop?tab=gacha'

export function maskShopTab(value) {
  return MASK_SHOP_TABS.includes(value) ? value : MASK_SHOP_OVERVIEW
}

export function isMaskShopOverview(tab) {
  return maskShopTab(tab) === MASK_SHOP_OVERVIEW
}

// 다른 파라미터(결제 콜백 imp_uid·productId 등)는 보존한다 — 화면 전환이 결제 처리를 다시 돌리지 않는다
export function maskShopTabParams(current, tab) {
  const params = new URLSearchParams(current)
  params.set('tab', maskShopTab(tab))
  if (tab !== 'pass') params.delete('kind')
  return params
}

// Keep old app links, notifications and bookmarks working, including their track.
export function maskPassShopUrl(search = '') {
  const params = new URLSearchParams(search)
  params.set('tab', 'pass')
  return `/mask-shop?${params}`
}
