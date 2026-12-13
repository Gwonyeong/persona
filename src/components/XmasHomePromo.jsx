import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import useStore from '../store/useStore'
import useXmasBundle from '../hooks/useXmasBundle'
import useBackHandler from '../hooks/useBackHandler'
import LayoutPortal from './LayoutPortal'
import HomeIcon from './HomeIcon'
import MaskIcon from './MaskIcon'
import { hasSeenXmasPromo, recordXmasPromo, reserveXmasPromoEntry, xmasPromoDay, xmasPromoStorageKey, XMAS_HOME_PROMO_IMAGE } from '../lib/xmasHomePromo'
import './XmasHomePromo.css'

const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

export function XmasHomePromoDialog({ onClose, onShop, onShown }) {
  const { t } = useTranslation()
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  useBackHandler(true, onClose)

  useLayoutEffect(() => {
    if (!onShown()) { onClose(); return }
    const previousFocus = document.activeElement
    const main = document.querySelector('.user-layout > main')
    const previousOverflow = main?.style.overflow
    const previousInert = main?.inert
    if (main) { main.style.overflow = 'hidden'; main.inert = true }
    closeRef.current?.focus()
    return () => {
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
          <button ref={closeRef} type="button" className="xmas-promo-close" style={NO_TAP} aria-label={t('common.close')} onClick={onClose}><HomeIcon name="close" className="h-6 w-6" /></button>
          <div className="xmas-promo-scroll">
            <div className="xmas-promo-body">
              <div className="xmas-promo-visual"><img className="xmas-promo-art" src={XMAS_HOME_PROMO_IMAGE} width="941" height="1672" alt="" draggable={false} /></div>
              <div className="xmas-promo-copy">
                <p className="xmas-promo-end">{t('xmasHomePromo.until')}</p>
                <h2 id="xmas-promo-title">{t('xmasHomePromo.title')}</h2>
                <div id="xmas-promo-offer" className="xmas-promo-offer">
                  <p className="xmas-promo-masks"><MaskIcon style={{ width: 32, height: 32 }} />{t('xmasBundle.masks', { count: 350 })}</p>
                  <p>{t('xmasBundle.tickets', { count: 2 })}</p>
                  <p className="xmas-promo-price">{t('xmasBundle.price')}</p>
                </div>
              </div>
            </div>
          </div>
          <div className="xmas-promo-actions"><button type="button" style={NO_TAP} onClick={onShop}>{t('xmasHomePromo.cta')}</button></div>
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
