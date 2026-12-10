export const MASK_SHOP_TABS = ['subscription', 'shop', 'pass', 'styles', 'free']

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
