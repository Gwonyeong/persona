import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import useStore from '../store/useStore'
import useXmasBundle from '../hooks/useXmasBundle'
import useBackHandler from '../hooks/useBackHandler'
import LayoutPortal from './LayoutPortal'
import HomeIcon from './HomeIcon'
import MaskIcon from './MaskIcon'
import { hasSeenXmasPromo, recordXmasPromo, reserveXmasPromoEntry, xmasPromoArtworkSize, xmasPromoDay, xmasPromoStorageKey, XMAS_HOME_PROMO_IMAGE } from '../lib/xmasHomePromo'
import './XmasHomePromo.css'

const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

export function XmasHomePromoDialog({ onClose, onShop, onShown }) {
  const { t } = useTranslation()
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const artRef = useRef(null)
  const imageRef = useRef(null)
  const copyRef = useRef(null)
  useBackHandler(true, onClose)

  useLayoutEffect(() => {
    const fitArtwork = () => {
      const dialog = dialogRef.current
      const stage = artRef.current
      // Impossible text size/viewport: close before exposure instead of clipping the offer.
      if (dialog.clientHeight <= 52 + copyRef.current.offsetHeight) return false
      imageRef.current.style.width = `${xmasPromoArtworkSize(stage.clientWidth, stage.clientHeight).width}px`
      return true
    }
    if (!fitArtwork()) { onClose(); return }
    if (!onShown()) { onClose(); return }
    let active = true
    const resize = () => { if (active && !fitArtwork()) onClose() }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(dialogRef.current)
    observer?.observe(copyRef.current)
    window.addEventListener('resize', resize)
    document.fonts?.ready.then(resize)
    const previousFocus = document.activeElement
    const main = document.querySelector('.user-layout > main')
    const previousOverflow = main?.style.overflow
    const previousInert = main?.inert
    if (main) { main.style.overflow = 'hidden'; main.inert = true }
    closeRef.current?.focus()
    return () => {
      active = false
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      if (main) { main.style.overflow = previousOverflow; main.inert = previousInert }
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [onShown, onClose])

  const onKeyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
    if (event.key !== 'Tab') return
    const buttons = dialogRef.current.querySelectorAll('button')
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }

  return (
    <LayoutPortal>
      <div className="xmas-promo-overlay">
        <section ref={dialogRef} className="xmas-promo-dialog" role="dialog" aria-modal="true" aria-labelledby="xmas-promo-title" aria-describedby="xmas-promo-offer" onKeyDown={onKeyDown}>
          <div className="xmas-promo-header"><button ref={closeRef} type="button" className="xmas-promo-close" style={NO_TAP} aria-label={t('common.close')} onClick={onClose}><HomeIcon name="close" className="h-6 w-6" /></button></div>
          <div ref={artRef} className="xmas-promo-visual">
            <img ref={imageRef} className="xmas-promo-art" src={XMAS_HOME_PROMO_IMAGE} width="941" height="1672" alt="" draggable={false} />
          </div>
          <div ref={copyRef} className="xmas-promo-copy">
            <p className="xmas-promo-end">{t('xmasHomePromo.until')}</p>
            <h2 id="xmas-promo-title">{t('xmasHomePromo.title')}</h2>
            <p id="xmas-promo-offer" className="xmas-promo-composition">
              <MaskIcon style={{ width: 24, height: 24 }} /><span className="sr-only">{t('xmasHomePromo.compositionLabel', { masks: 350, tickets: 2 })}</span><span aria-hidden="true">{t('xmasHomePromo.composition', { masks: 350, tickets: 2 })}</span>
            </p>
            <p className="xmas-promo-price">{t('xmasBundle.price')}</p>
            <button type="button" className="xmas-promo-cta" style={NO_TAP} onClick={onShop}>{t('xmasHomePromo.cta')}</button>
          </div>
        </section>
      </div>
    </LayoutPortal>
  )
}

export default function XmasHomePromo({ blocked }) {
  const { token, user } = useStore()
  const { beginHomePromo } = useOutletContext()
  const navigate = useNavigate()
  const location = useLocation()
  const bundle = useXmasBundle()
  const [presentation, setPresentation] = useState(null)
  const [storageRevision, setStorageRevision] = useState(0)
  const entryRef = useRef(null)
  const releaseRef = useRef(null)
  const reservationRef = useRef(null)
  const userId = user?.id == null ? null : String(user.id)
  const day = xmasPromoDay()
  const welcomeDone = !!user?.onboardingState?.welcomeSheet
  const skipEntry = entryRef.current?.userId === userId ? entryRef.current.skip : !welcomeDone
  useLayoutEffect(() => {
    if (userId && entryRef.current?.userId !== userId) entryRef.current = { userId, skip: !welcomeDone }
  }, [userId, welcomeDone])
  const canShow = !!token && !!userId && welcomeDone && !skipEntry &&
    bundle.visible && !bundle.loading && !bundle.error && !bundle.purchased && !blocked

  const close = useCallback(() => {
    setPresentation(null)
    releaseRef.current?.()
    releaseRef.current = null
  }, [])

  useLayoutEffect(() => {
    const reservation = reserveXmasPromoEntry({ onCancel: close })
    reservationRef.current = { reservation, token, userId, locationKey: location.key }
    return () => {
      reservation.dispose()
      close()
    }
    // A rerender, token refresh, or successful focus refetch cannot renew this home entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [close])

  useLayoutEffect(() => {
    const entry = reservationRef.current
    if (blocked || entry.token !== token || entry.locationKey !== location.key) {
      entry.reservation.cancel()
    } else if (entry.userId === null && token && userId && entry.reservation.pending()) {
      // Cold start: /auth/me may bind the persisted token's first user within the original deadline.
      // Binding never renews the reservation or revives one cancelled by interaction/timeout.
      entry.userId = userId
    } else if (entry.userId !== userId) {
      entry.reservation.cancel()
    }
  }, [blocked, token, userId, location.key])

  useEffect(() => {
    if (!userId) return
    const onStorage = (event) => {
      if (!event.key || event.key === xmasPromoStorageKey(userId)) setStorageRevision((value) => value + 1)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [userId])

  useEffect(() => {
    const reservation = reservationRef.current?.reservation
    if (!canShow || !reservation?.pending() || hasSeenXmasPromo(userId, day)) return
    let cancelled = false
    let release
    const prepare = async () => {
      try {
        const artwork = new Image()
        artwork.src = XMAS_HOME_PROMO_IMAGE
        await artwork.decode()
        if (cancelled || !reservation.pending() || document.hidden) return
        release = await beginHomePromo()
        const current = useStore.getState()
        if (cancelled || !reservation.pending() || document.hidden || current.token !== token || String(current.user?.id) !== userId ||
            day !== xmasPromoDay() || hasSeenXmasPromo(userId, day)) { release(); return }
        releaseRef.current = release
        setPresentation({ token, userId, day })
      } catch { release?.() }
    }
    prepare()
    return () => {
      cancelled = true
      release?.()
      if (releaseRef.current === release) releaseRef.current = null
      setPresentation(null)
    }
  }, [canShow, userId, token, day, storageRevision, beginHomePromo])

  const shown = useCallback(() => {
    const current = useStore.getState()
    return !document.hidden && current.token === token && String(current.user?.id) === userId &&
      day === xmasPromoDay() && reservationRef.current?.reservation.show() && recordXmasPromo(userId, day)
  }, [token, userId, day])
  if (!canShow || presentation?.token !== token || presentation?.userId !== userId || presentation?.day !== day) return null
  const openShop = () => { close(); navigate('/mask-shop?tab=shop', { replace: true }) }
  return <XmasHomePromoDialog onClose={close} onShop={openShop} onShown={shown} />
}
