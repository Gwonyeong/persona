export const XMAS_BUNDLE_PRODUCT_ID = 'masks_xmas_bundle'
export const XMAS_BUNDLE_START = Date.parse('2026-12-20T00:00:00+09:00')
export const XMAS_BUNDLE_END = Date.parse('2027-01-01T00:00:00+09:00')

export function isXmasBundleVisible(now = Date.now()) {
  return now >= XMAS_BUNDLE_START && now < XMAS_BUNDLE_END
}

export function isBundleLimitError(error) {
  return error?.status === 409 &&
    (error?.data?.code === 'BUNDLE_LIMIT_REACHED' || error?.data?.error === 'BUNDLE_LIMIT_REACHED')
}
