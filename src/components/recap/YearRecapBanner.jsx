import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { RECAP_ASSET_PATH, RECAP_YEAR, RECAP_BANNER_WINDOW, isRecapBannerOpen } from '../../lib/yearRecap'
import './yearRecap.css'

export default function YearRecapBanner() {
  const { t } = useTranslation()
  const { search } = useLocation()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    // Refresh at the next boundary even if home stays mounted overnight.
    const next = now < RECAP_BANNER_WINDOW.start ? RECAP_BANNER_WINDOW.start : RECAP_BANNER_WINDOW.endExclusive
    const timer = next > now ? setTimeout(refresh, Math.min(next - now, 2147483647)) : null
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      if (timer !== null) clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [now])
  // Vite removes this development-only override from production output.
  const preview = import.meta.env.DEV && new URLSearchParams(search).get('recapPreview') === '1'
  if (!preview && !isRecapBannerOpen(now)) return null
  return <Link className="recap-home-banner" to="/recap">
    <img src={`${RECAP_ASSET_PATH}year-recap-letter-home@1x.webp`} srcSet={`${RECAP_ASSET_PATH}year-recap-letter-home@1x.webp 1x, ${RECAP_ASSET_PATH}year-recap-letter-home@2x.webp 2x`} alt="" />
    <span className="recap-banner-copy"><span className="recap-eyebrow">{t('recap.bannerYear', { year: RECAP_YEAR })}</span><strong>{t('recap.title')}</strong><span>{t('recap.bannerIntro')}</span><span className="recap-banner-cta">{t('recap.view')}</span></span>
  </Link>
}
