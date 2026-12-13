import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import MaskIcon from './MaskIcon'
import StyleTicketIcon from './StyleTicketIcon'
import { preloadXmasBundleBanner } from '../lib/xmasBundleBanner'

const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

export default function XmasBundleCard({ bundle, native, busy, message, onPurchase, bannerUrl }) {
  const { t } = useTranslation()
  const [artwork, setArtwork] = useState(null)
  const shown = native && bundle.visible
  const artworkReady = !!bannerUrl && artwork?.url === bannerUrl && artwork.status === 'ready'
  useEffect(() => {
    if (!shown || !bannerUrl) return
    return preloadXmasBundleBanner(bannerUrl,
      () => setArtwork({ url: bannerUrl, status: 'ready' }),
      () => setArtwork({ url: bannerUrl, status: 'error' }))
  }, [bannerUrl, shown])
  if (!native || !bundle.visible) return null
  return (
    <section aria-label={t('xmasBundle.title')} className="mb-4 overflow-hidden rounded-2xl border border-[#514165] bg-[#1C1730]">
      <div className={artworkReady ? 'relative aspect-[2/1] bg-[#090B14]' : 'relative min-h-14 bg-gradient-to-r from-[#1C1730] to-[#111827]'}>
        {artworkReady && <img src={bannerUrl} alt="" width="1774" height="887"
          className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: 'right center' }}
          onError={() => setArtwork({ url: bannerUrl, status: 'error' })} />}
        <h3 className={`relative flex items-center px-3 py-4 text-sm font-bold leading-relaxed text-[#F5F5F7] ${artworkReady ? 'h-full w-[45%]' : 'min-h-14 w-full'}`}>{t('xmasBundle.title')}</h3>
      </div>
      <div className="p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm font-semibold text-[#F5F5F7]">
          <span className="flex items-center gap-1"><MaskIcon style={{ width: 24, height: 24 }} />{t('xmasBundle.masks', { count: 350 })}</span>
          <span className="flex items-center gap-1"><StyleTicketIcon />{t('xmasBundle.tickets', { count: 2 })}</span>
        </div>
        <p className="mt-2 text-xs text-[#BDB9CA]">{t('xmasBundle.period')}</p>
        <p className="mt-1 text-xs leading-relaxed text-[#BDB9CA]">{t('xmasBundle.hint')}</p>
        <button type="button" onClick={onPurchase}
          disabled={busy || bundle.purchased || bundle.loading || bundle.error || !native}
          className="mt-3 min-h-11 w-full rounded-xl bg-[#8055DF] px-3 py-2 text-sm font-bold text-white disabled:opacity-50 focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]" style={NO_TAP}>
          {bundle.purchased ? t('xmasBundle.purchased') : busy ? t('common.processing') : bundle.loading ? t('common.loading') : !native ? t('xmasBundle.appOnly') : t('xmasBundle.buy', { price: t('xmasBundle.price') })}
        </button>
        {!native && <p className="mt-2 text-xs text-[#BDB9CA]">{t('xmasBundle.appHint')}</p>}
        {bundle.error && !bundle.purchased && <div className="mt-2 text-xs text-red-300" role="alert">
          <p>{t('xmasBundle.statusError')}</p>
          <button type="button" onClick={bundle.refresh} className="mt-1 min-h-11 px-3 underline" style={NO_TAP}>{t('home.discovery.retry')}</button>
        </div>}
        {message && <p className="mt-2 text-sm text-amber-200" role="status">{message}</p>}
      </div>
    </section>
  )
}
