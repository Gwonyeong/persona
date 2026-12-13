import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import useStore from '../store/useStore'
import { isXmasBundleVisible, XMAS_BUNDLE_START, XMAS_BUNDLE_END, XMAS_BUNDLE_PRODUCT_ID } from '../lib/xmasBundle'

export default function useXmasBundle() {
  const token = useStore((s) => s.token)
  const [now, setNow] = useState(Date.now)
  const [revision, setRevision] = useState(0)
  const [status, setStatus] = useState(null)
  const requestId = useRef(0)
  const saleActive = isXmasBundleVisible(now)
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  const markPurchased = useCallback(() => {
    if (useStore.getState().token !== token) return
    requestId.current += 1 // Invalidate a pre-purchase status response still in flight.
    setStatus((prev) => ({ token, visible: prev?.token === token && prev.visible === true,
      purchased: true, loading: false, error: false }))
    window.dispatchEvent(new Event('mask-purchase-updated'))
  }, [token])

  useEffect(() => {
    const update = () => { setNow(Date.now()); refresh() }
    window.addEventListener('focus', update)
    window.addEventListener('mask-purchase-updated', update)
    const onVisibility = () => { if (!document.hidden) update() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', update)
      window.removeEventListener('mask-purchase-updated', update)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh])

  useEffect(() => {
    const boundary = now < XMAS_BUNDLE_START ? XMAS_BUNDLE_START : XMAS_BUNDLE_END
    if (now >= boundary) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(boundary - now, 2_147_483_647))
    return () => clearTimeout(timer)
  }, [now])

  useEffect(() => {
    if (!token || !saleActive) return
    const id = ++requestId.current
    setStatus((prev) => ({ token, visible: false, purchased: prev?.token === token && prev.purchased, loading: true, error: false }))
    api.get('/masks/bundle-status').then((result) => {
      if (result.productId !== XMAS_BUNDLE_PRODUCT_ID || typeof result.purchased !== 'boolean') throw new Error('Invalid bundle status')
      if (requestId.current === id && useStore.getState().token === token) {
        setStatus({ token, visible: result.visible === true, purchased: result.purchased, loading: false, error: false })
      }
    }).catch(() => {
      if (requestId.current === id && useStore.getState().token === token) {
        setStatus((prev) => ({ token, visible: false, purchased: prev?.token === token && prev.purchased, loading: false, error: true }))
      }
    })
    return () => { requestId.current += 1 }
  }, [token, saleActive, revision])

  const current = status?.token === token ? status : null
  return {
    visible: saleActive && !!token && current?.visible === true && !current.loading && !current.error,
    purchased: !!token && !!current?.purchased,
    loading: !!token && (!current || current.loading),
    error: !!token && !!current?.error,
    refresh,
    markPurchased,
  }
}
