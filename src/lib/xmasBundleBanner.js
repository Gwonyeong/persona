export const XMAS_BUNDLE_BANNER_URL = '/images/christmas-2026/xmas-bundle-banner.webp'

// Keep a compact header until the decorative artwork is fully decoded.
export function preloadXmasBundleBanner(url, onReady, onError) {
  const image = new Image()
  let cancelled = false
  image.onload = async () => {
    try {
      await image.decode()
      if (!cancelled) onReady()
    } catch { if (!cancelled) onError() }
  }
  image.onerror = () => { if (!cancelled) onError() }
  image.src = url
  return () => {
    cancelled = true
    image.onload = null
    image.onerror = null
  }
}
