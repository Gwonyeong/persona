export const XMAS_BUNDLE_PRODUCT_ID = 'masks_xmas_bundle'
// With no scheduled start, the bundle is available as soon as this build is deployed.
const configuredStart = import.meta.env?.VITE_XMAS_BUNDLE_START_AT
export const XMAS_BUNDLE_START = configuredStart ? Date.parse(configuredStart) : -Infinity
export const XMAS_BUNDLE_END = Date.parse('2027-01-01T00:00:00+09:00')

export function isXmasBundleVisible(now = Date.now()) {
  return Number.isFinite(now) && now >= XMAS_BUNDLE_START && now < XMAS_BUNDLE_END
}

export function isBundleLimitError(error) {
  return error?.status === 409 &&
    (error?.data?.code === 'BUNDLE_LIMIT_REACHED' || error?.data?.error === 'BUNDLE_LIMIT_REACHED')
}

export function isBundleUnavailableError(error) {
  return error?.status === 403 &&
    (error?.data?.code === 'BUNDLE_NOT_AVAILABLE' || error?.data?.error === 'BUNDLE_NOT_AVAILABLE')
}
