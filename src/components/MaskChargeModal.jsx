import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import useStore from '../store/useStore'
import { isNativeBillingAvailable, initBilling, getProducts, purchaseProduct } from '../lib/billing'
import { recoverPendingPurchases, queueFailedPurchase, verifyOwnedMaskPurchase, isPurchaseAccount } from '../lib/purchaseRecovery'
import MaskIcon from './MaskIcon'
import LayoutPortal from './LayoutPortal'
import XmasBundleCard from './XmasBundleCard'
import { XMAS_BUNDLE_BANNER_URL } from '../lib/xmasBundleBanner'
import useXmasBundle from '../hooks/useXmasBundle'
import { XMAS_BUNDLE_PRODUCT_ID, isXmasBundleVisible, isBundleLimitError, isBundleUnavailableError } from '../lib/xmasBundle'
import { captureMaskPurchaseContext, isCurrentPurchaseAccount } from '../lib/maskPurchaseResult'
import { maskPurchaseAttemptBody, isPurchaseUpdateRequired } from '../lib/maskPurchaseProtocol'

export default function MaskChargeModal({ onClose }) {
  const { t } = useTranslation()
  const { masks, token: accountToken } = useStore()

  const PACKAGES = [
    { amount: 30, price: t('pricing.masks30'), label: t('masks.pkg30'), productId: 'masks_30' },
    { amount: 120, price: t('pricing.masks100'), label: t('masks.pkg100'), badge: t('masks.badgePopular'), productId: 'masks_100' },
    { amount: 450, price: t('pricing.masks300'), label: t('masks.pkg300'), badge: t('masks.badgeDiscount'), productId: 'masks_300' },
  ]
  const [selected, setSelected] = useState(1)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [billingReady, setBillingReady] = useState(false)
  const [isNative, setIsNative] = useState(isNativeBillingAvailable)
  const bundle = useXmasBundle()
  const [bundleMessage, setBundleMessage] = useState('')
  const bundleBusy = useRef(false)
  const [firstPurchaseEligible, setFirstPurchaseEligible] = useState(false)

  useEffect(() => {
    api.get('/masks/first-purchase-eligible').then(({ eligible }) => setFirstPurchaseEligible(eligible)).catch(() => {})
  }, [])

  useEffect(() => {
    const init = async () => {
      const native = isNativeBillingAvailable()
      setIsNative(native)
      if (native) {
        const ready = await initBilling()
        setBillingReady(ready)
        if (ready) {
          await getProducts()
          // 미지급 구매 복구 (실패한 토큰을 보존하는 공용 로직)
          await recoverPendingPurchases()
        }
      }
    }
    init()
  }, [])

  const handlePurchase = async (purchaseBundle = false) => {
    if (loading || bundleBusy.current) return
    const setError = purchaseBundle ? setBundleMessage : setErrorMsg
    const accountContext = captureMaskPurchaseContext()
    if (!accountContext || accountContext.token !== accountToken) { setError(t('myPage.purchaseEnvError')); return }
    if (purchaseBundle) {
      if (!isXmasBundleVisible()) { setError(t('xmasBundle.notOnSale')); return }
      if (bundle.purchased) { setError(t('xmasBundle.limitReached')); return }
      if (bundle.loading || bundle.error) { setError(t('xmasBundle.statusError')); return }
      if (!bundle.visible) return
      if (!isNative) { setError(t('xmasBundle.appHint')); return }
      bundleBusy.current = true
    }
    setLoading(true)
    setError('')

    try {
      const pkg = purchaseBundle ? { productId: XMAS_BUNDLE_PRODUCT_ID } : PACKAGES[selected]
      let purchaseAccount

      // 구매 시도 기록 겸 서버 연결 확인.
      // 여기서 실패하면 결제 후 지급 요청도 닿지 못할 가능성이 높다.
      // 돈만 빠져나가고 마스크가 들어가지 않는 상황을 막기 위해 결제창을 열지 않는다.
      try {
        purchaseAccount = await api.post('/masks/purchase-attempt', maskPurchaseAttemptBody(pkg.productId))
      } catch (error) {
        if (!isCurrentPurchaseAccount(accountContext)) return
        if (isPurchaseUpdateRequired(error)) {
          setError(t('myPage.purchaseUpdateRequired'))
        } else if (purchaseBundle && isBundleUnavailableError(error)) {
          bundle.refresh()
        } else if (purchaseBundle && isBundleLimitError(error)) {
          bundle.markPurchased()
          setError(t('xmasBundle.limitReached'))
        } else setError(t('myPage.purchaseNetworkError'))
        setLoading(false)
        return
      }

      if (!isCurrentPurchaseAccount(accountContext)) return
      if (!isNative || !billingReady || !isPurchaseAccount(purchaseAccount, accountContext)) {
        setError(t('myPage.purchaseEnvError'))
        setLoading(false)
        return
      }

      if (purchaseBundle && !isXmasBundleVisible()) { setError(t('xmasBundle.notOnSale')); return }
      // Google Play 결제
      const result = await purchaseProduct(pkg.productId, purchaseAccount.appAccountToken)

      // 서버에서 검증 + 마스크 지급
      const token = result?.purchaseToken || result?.transactionReceipt?.purchaseToken || result?.receipt
      if (!token) {
        setError(t('myPage.purchaseInfoError'))
        setLoading(false)
        return
      }
      queueFailedPurchase(pkg.productId, token, purchaseAccount)
      if (!isCurrentPurchaseAccount(accountContext)) return
      if (result.appAccountToken !== purchaseAccount.appAccountToken) { setError(t('myPage.purchasePendingRecovery')); return }

      // 지급 요청. 실패해도 토큰을 버리지 않는다 — 결제는 이미 성공했으므로
      // 큐에 남겨 다음 앱 실행 때 자동으로 다시 지급을 시도한다.
      let serverRes
      try {
        const verified = await verifyOwnedMaskPurchase(pkg.productId, token, purchaseAccount, accountContext)
        serverRes = verified.result
      } catch (err) {
        if (isCurrentPurchaseAccount(accountContext)) setError(t('myPage.purchasePendingRecovery'))
        setLoading(false)
        return
      }

      if (!isCurrentPurchaseAccount(accountContext)) return
      if (purchaseBundle) {
        bundle.markPurchased()
        if (serverRes.bundleLimitReached) { setError(t('xmasBundle.ticketsNotGranted')); return }
      }
      onClose()
    } catch (err) {
      const msg = err?.message || ''
      if (msg.includes('USER_CANCELED') || msg.includes('userCancelled')) {
        // 사용자 취소 — 에러 표시 안 함
      } else {
        setError(t('myPage.purchaseFailed'))
      }
    } finally {
      bundleBusy.current = false
      setLoading(false)
    }

  }

  return (
    <LayoutPortal>
    <div className="absolute inset-0 z-[80] flex items-center justify-center px-4" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))', paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      <div className="relative max-h-full overflow-y-auto overscroll-contain bg-gray-900 border border-gray-800 rounded-2xl p-4 w-full max-w-sm">
        {/* 헤더 */}
        <div className="text-center mb-5">
          <div className="text-3xl mb-2"><MaskIcon /></div>
          <p className="text-lg font-bold text-gray-100">{t('masks.chargeTitle')}</p>
          <p className="text-sm text-gray-400 mt-1">
            {t('masks.currentBalance', { count: masks })}
          </p>
        </div>

        <XmasBundleCard bundle={bundle} native={isNative} busy={loading} message={bundleMessage} onPurchase={() => handlePurchase(true)} bannerUrl={XMAS_BUNDLE_BANNER_URL} />

        {firstPurchaseEligible && (
          <div className="mb-4 p-2.5 bg-gradient-to-r from-amber-500/15 to-orange-500/15 border border-amber-500/30 rounded-xl flex items-center gap-2.5">
            <span className="text-xl">🎉</span>
            <div>
              <p className="text-xs font-bold text-amber-300">{t('masks.firstPurchaseBanner')}</p>
              <p className="text-[10px] text-amber-400/70">{t('masks.firstPurchaseDesc')}</p>
            </div>
          </div>
        )}

        {/* 패키지 선택 */}
        <div className="flex flex-col gap-2.5 mb-5">
          {PACKAGES.map((pkg, i) => (
            <button
              key={pkg.amount}
              onClick={() => setSelected(i)}
              className={`relative flex items-center justify-between px-4 py-3.5 rounded-xl border transition-all ${
                selected === i
                  ? 'border-indigo-500 bg-indigo-500/10'
                  : 'border-gray-700 bg-gray-800/50 hover:border-gray-600'
              }`}
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              <div className="flex items-center gap-2.5">
                <MaskIcon className="text-lg" />
                <span className="font-semibold text-gray-100">{pkg.label}</span>
                {firstPurchaseEligible && (
                  <span className="px-1.5 py-0.5 bg-amber-500 rounded text-[10px] font-bold text-white">
                    {t('masks.firstPurchaseBadge')}
                  </span>
                )}
                {pkg.badge && (
                  <span className="px-1.5 py-0.5 bg-indigo-600 rounded text-[10px] font-bold text-white">
                    {pkg.badge}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {firstPurchaseEligible && (
                  <span className="text-xs font-bold text-amber-400">{pkg.amount * 2}</span>
                )}
                <span className="text-sm font-medium text-gray-300">{pkg.price}</span>
              </div>
            </button>
          ))}
        </div>

        {/* 안내 */}
        <p className="text-xs text-gray-500 text-center mb-4">
          {t('masks.hint')}
        </p>

        {errorMsg && (
          <p className="text-sm text-red-400 text-center mb-4">{errorMsg}</p>
        )}

        {/* 버튼 */}
        <div className="flex flex-col gap-2.5">
          <button
            onClick={() => handlePurchase()}
            disabled={loading}
            className="w-full py-3 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-500 transition-colors disabled:opacity-50"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {loading ? t('common.processing') : t('masks.purchaseButton', { price: PACKAGES[selected].price })}
          </button>
          <button
            onClick={onClose}
            className="w-full py-3 bg-gray-800 text-gray-300 font-medium rounded-xl hover:bg-gray-700 transition-colors"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
    </LayoutPortal>
  )
}
