export const MASK_SHOP_TABS = ['subscription', 'shop', 'pass', 'gacha', 'styles', 'free']

// 가챠 박스 목록은 상점 '가챠' 탭에 있다 (/gacha 는 여기로 리다이렉트). 박스 상세 /gacha/:id 의 뒤로가기도 여기로.
export const GACHA_SHOP_URL = '/mask-shop?tab=gacha'

export function maskShopTab(value) {
  return MASK_SHOP_TABS.includes(value) ? value : 'shop'
}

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
