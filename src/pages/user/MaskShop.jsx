import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation, Trans } from 'react-i18next'
import i18n from '../../i18n'
import { api } from '../../lib/api'
import useStore from '../../store/useStore'
import LayoutPortal from '../../components/LayoutPortal'
import { isNativeBillingAvailable, initBilling, getProducts, purchaseProduct, getSubscriptionProducts, purchaseSubscription, getActiveSubscriptions, getLastBillingFailure, isPurchaseCanceledError, purchaseCancelDetail } from '../../lib/billing'
import { recoverPendingPurchases, queueFailedPurchase, verifyOwnedMaskPurchase, isPurchaseAccount } from '../../lib/purchaseRecovery'
import { isAdMobAvailable, initAdMob, showRewardedAd } from '../../lib/admob'
import { requestInAppReview, REVIEW_REWARD_UI_ENABLED } from '../../lib/review'
import { goToLogin } from '../../lib/auth'
import MaskIcon from '../../components/MaskIcon'
import XmasBundleCard from '../../components/XmasBundleCard'
import { XMAS_BUNDLE_BANNER_URL } from '../../lib/xmasBundleBanner'
import useXmasBundle from '../../hooks/useXmasBundle'
import { XMAS_BUNDLE_PRODUCT_ID, isXmasBundleVisible, isBundleLimitError, isBundleUnavailableError } from '../../lib/xmasBundle'
import { applyMaskPurchaseResult, captureMaskPurchaseContext, isCurrentPurchaseAccount } from '../../lib/maskPurchaseResult'
import { maskPurchaseAttemptBody, isPurchaseUpdateRequired } from '../../lib/maskPurchaseProtocol'
import StyleTicketIcon from '../../components/StyleTicketIcon'
import ShopPromoSection from '../../components/ShopPromoSection'
import LightCardBackdrop, { CHARGE_ROW_CHARACTERS, ChargeRowBackdrop } from '../../components/LightCardBackdrop'
import MaskPass from './MaskPass'
import { markStyleSeen, readSeenStyles, showStyleNewBadge } from '../../lib/seenStyles'
import Gacha from './Gacha'
import { MASK_SHOP_DIRECTORY, MASK_SHOP_OVERVIEW, maskShopTab, maskShopTabParams } from '../../lib/maskShopNavigation'
import {
  isNativeApp,
  isPortOneConfigured,
  loadPortOne,
  createMerchantUid,
  PORTONE_CHANNEL_KEY,
} from '../../lib/webPayment'
import { fetchGrobleEnabled, startGrobleCheckout, confirmGroblePurchase } from '../../lib/groblePayment'

// LIGHT 카드 배경 캐릭터 위로 넘어가는 텍스트 가독성용
const LIGHT_TEXT_SHADOW = { textShadow: '0 1px 2px rgba(12,10,24,0.9), 0 0 8px rgba(12,10,24,0.7)' }

const YOONHARIN_IMAGE_URL = 'https://zstwgwszakivdnhwbuei.supabase.co/storage/v1/object/public/pesona/dev/sprites/25/NEUTRAL.png'

export default function MaskShop() {
  const { t } = useTranslation()
  const { token, masks, setMasks, setStyleTickets, subscription, user } = useStore()
  // 의상 구매권 잔량 (구매 패스 보상) — 있으면 의상 상세에 '구매권으로 받기'가 뜬다
  const styleTickets = user?.styleTickets ?? 0
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const rawTab = searchParams.get('tab')
  // C안 — 'shop'(기본)은 overview(라이트 + 마스크 충전 + 디렉터리), 나머지는 하위 화면
  const activeTab = maskShopTab(rawTab)
  const isOverview = activeTab === MASK_SHOP_OVERVIEW
  const chargeRef = useRef(null)
  const paymentImpUid = searchParams.get('imp_uid')
  const paymentMerchantUid = searchParams.get('merchant_uid')
  const paymentProductId = searchParams.get('productId')

  // overview 에서 들어간 하위 화면은 history state 로 표시 — 상단 뒤로가기가 overview 로 되돌아간다
  function setActiveTab(tab) {
    setSearchParams((current) => maskShopTabParams(current, tab), { state: tab === MASK_SHOP_OVERVIEW ? null : { fromOverview: true } })
  }
  const handleBack = () => {
    if (isOverview) return navigate(-1)
    // overview 에서 들어왔으면 history 를 되감고, 딥링크로 바로 들어왔으면 overview 로 교체한다
    if (location.state?.fromOverview) return navigate(-1)
    setSearchParams((current) => maskShopTabParams(current, MASK_SHOP_OVERVIEW), { replace: true })
  }

  const PACKAGES = [
    { amount: 30, price: t('pricing.masks30'), originalPrice: t('pricing.masks30Original'), discount: '50%', label: t('masks.pkg30'), productId: 'masks_30' },
    { amount: 120, price: t('pricing.masks100'), originalPrice: t('pricing.masks100Original'), discount: '50%', label: t('masks.pkg100'), badge: t('masks.badgePopular'), productId: 'masks_100' },
    { amount: 450, price: t('pricing.masks300'), originalPrice: t('pricing.masks300Original'), discount: '50%', label: t('masks.pkg300'), productId: 'masks_300' },
  ]

  const currentTier = subscription?.tier || 'FREE'

  const [unclaimedPassCount, setUnclaimedPassCount] = useState(0)
  const gachaFreeRemaining = useStore((s) => s.gachaFreeRemaining)
  const [selectedPkg, setSelectedPkg] = useState(1)
  const [purchasing, setPurchasing] = useState(false)
  const [purchaseError, setPurchaseError] = useState('')
  const [billingReady, setBillingReady] = useState(false)
  const [isNative, setIsNative] = useState(isNativeBillingAvailable)
  const bundle = useXmasBundle()
  const [bundleMessage, setBundleMessage] = useState('')
  const bundleBusy = useRef(false)
  // 웹 전용 PG 상품 가격표 (서버가 신뢰하는 값). 앱에서는 조회하지 않는다.
  const [pgProducts, setPgProducts] = useState([])
  const [pgPlans, setPgPlans] = useState([])
  // 서버가 판단한 웹 결제 허용 여부. 계약 전에는 심사·테스트 계정에만 열린다.
  const [pgAllowed, setPgAllowed] = useState(false)
  // 웹 전용 그로블 결제창 사용 여부 (서버가 설정·허용 계정으로 판단). 앱에서는 항상 false.
  const [grobleEnabled, setGrobleEnabled] = useState(false)

  // 구독
  const [subLoading, setSubLoading] = useState(false)
  const [subError, setSubError] = useState('')
  const [restoring, setRestoring] = useState(false)

  // 구독 마스크 지급 기록
  const [grants, setGrants] = useState(null)
  const [grantsCursor, setGrantsCursor] = useState(null)
  const [grantsLoading, setGrantsLoading] = useState(false)
  const [grantsLoadingMore, setGrantsLoadingMore] = useState(false)

  // 리워드 광고
  const [adRewardAvailable, setAdRewardAvailable] = useState(false)
  const [adRewardRemaining, setAdRewardRemaining] = useState(0)
  const [adLoading, setAdLoading] = useState(false)
  const [adMobReady, setAdMobReady] = useState(false)
  const [maskModalTab, setMaskModalTab] = useState('daily')
  const [missions, setMissions] = useState(null)
  const [claimingMission, setClaimingMission] = useState(null)
  const [videoReward, setVideoReward] = useState(null)
  const [checkinClaimed, setCheckinClaimed] = useState(null)
  const [claimingCheckin, setClaimingCheckin] = useState(false)
  const [firstPurchaseEligible, setFirstPurchaseEligible] = useState(false)
  const [toast, setToast] = useState(null) // { kind: 'error' | 'success', text }
  // 상점 의상 목록·상세는 유효 SAFE(홈과 같은 규칙: 비로그인·미인증·SAFE ON) 기준으로 받는다 — SAFE 면 safe=1.
  // 응답·상세 모두 요청 키(SAFE·계정·인증·언어)와 함께 저장해, 키가 바뀌면 이전 목록/상세(성인 미리보기 포함)를 즉시 쓰지 않는다.
  const effectiveSafe = !token || !user?.adultVerified || user?.safetyMode !== false
  const stylesKey = `${effectiveSafe ? 1 : 0}:${token || ''}:${user?.adultVerified ? 1 : 0}:${i18n.language}`
  const [shopStylesState, setShopStylesState] = useState(null) // { key, items } — 상점 표정 스타일 목록 (lazy)
  const shopStyles = shopStylesState?.key === stylesKey ? shopStylesState.items : null
  const stylesLoading = activeTab === 'styles' && shopStyles === null
  const [purchasingStyleId, setPurchasingStyleId] = useState(null)
  const [detailState, setDetailState] = useState(null) // { key, item } — 의상 상세 모달 대상
  const detailStyle = detailState?.key === stylesKey ? detailState.item : null
  // 유저별 '열어본 의상' — 상세를 한 번 열면 그 유저에게서 NEW 뱃지가 사라진다 (홈 의상 탭과 공유)
  const seenUserId = user?.id ?? null
  const [seenStylesState, setSeenStylesState] = useState(() => ({ userId: seenUserId, seen: readSeenStyles(seenUserId) }))
  const seenStyles = seenStylesState.userId === seenUserId ? seenStylesState.seen : readSeenStyles(seenUserId)
  const setDetailStyle = (item) => {
    if (item) setSeenStylesState({ userId: seenUserId, seen: markStyleSeen(seenUserId, item.styleId) })
    setDetailState(item ? { key: stylesKey, item } : null)
  }

  // 다른 페이지에서 스크롤된 상태로 진입해도 상점은 항상 최상단부터 보이게.
  // UserLayout 의 main 이 실제 스크롤 컨테이너 — 그쪽을 0 으로.
  // 화면(overview ↔ 하위 화면)이 바뀔 때도 맨 위부터. ?tab=shop 으로 명시해 들어오면(잔액 부족 등) 충전 섹션으로.
  useEffect(() => {
    const main = document.querySelector('main')
    if (rawTab === 'shop' && chargeRef.current) {
      chargeRef.current.scrollIntoView({ block: 'start' })
      return
    }
    if (main) main.scrollTop = 0
    else window.scrollTo(0, 0)
  }, [activeTab, rawTab])

  // 배지 소유자는 하나 — 패스 탭(MaskPass)이 보고한 값이 있으면 그게 최신이므로, 그 뒤 도착한 초기 스냅샷은 버린다
  const passBadgeEpochRef = useRef(0)
  const handleUnclaimedChange = useCallback((count) => {
    passBadgeEpochRef.current += 1
    setUnclaimedPassCount(count)
    useStore.getState().setPassUnclaimed(count)
  }, [])
  useEffect(() => {
    let cancelled = false
    setUnclaimedPassCount(0)
    const epoch = passBadgeEpochRef.current
    if (token) api.get('/mask-pass?minimal=true')
      .then(({ unclaimedEligibleCount }) => {
        if (!cancelled && passBadgeEpochRef.current === epoch) setUnclaimedPassCount(unclaimedEligibleCount || 0)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [token])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 2400)
    return () => clearTimeout(id)
  }, [toast])

  const requireLogin = () => {
    if (!token) {
      goToLogin(navigate)
      return true
    }
    return false
  }

  // 웹 전용: PG 가격표 조회 + 모바일 결제창 리다이렉트 복귀 처리.
  // 앱에서는 아무것도 하지 않는다 (구글 인앱결제 경로만 사용).
  useEffect(() => {
    if (isNativeApp() || !isPortOneConfigured() || !token || user?.id == null) return

    api
      .get('/payments/products')
      .then((res) => {
        setPgProducts(res.products || [])
        setPgPlans(res.plans || [])
        setPgAllowed(Boolean(res.allowed))
      })
      .catch(() => {})

    const impUid = paymentImpUid
    const merchantUid = paymentMerchantUid
    const productId = paymentProductId
    if (!impUid || !merchantUid || !productId) return

    const purchaseContext = captureMaskPurchaseContext()
    api
      .post('/payments/complete', { impUid, merchantUid, productId })
      .then((result) => applyPgPurchaseResult(result, purchaseContext))
      .catch((err) => setPurchaseError(err?.data?.error || t('myPage.purchaseFailed')))
  // Tab/track changes must not replay payment completion when callback params remain.
  }, [token, user?.id, paymentImpUid, paymentMerchantUid, paymentProductId])

  // 웹 전용: 그로블 결제창 사용 여부 조회 + 결제창에서 돌아왔을 때 지급 확인.
  // 결제창은 그로블 사이트로 탭이 넘어갔다 오므로, 돌아온 화면이 서버에 지급 여부를 되묻는다.
  useEffect(() => {
    if (isNativeApp() || !token || user?.id == null) { setGrobleEnabled(false); return }
    let cancelled = false
    fetchGrobleEnabled().then((enabled) => { if (!cancelled) setGrobleEnabled(enabled) })

    const confirm = () => {
      confirmGroblePurchase(captureMaskPurchaseContext(), { isCancelled: () => cancelled }).then((result) => {
        if (cancelled || !result) return
        if (result.firstPurchaseBonus) setFirstPurchaseEligible(false)
        setToast({ kind: 'success', text: t('maskShop.webPayConfirmed', { amount: result.granted }) })
      })
    }
    confirm()
    // 뒤로가기로 돌아오면 브라우저가 떠나기 직전 화면(결제 진행 중 상태)을 그대로 되살린다.
    const onPageShow = (event) => {
      if (!event.persisted) return
      setPurchasing(false)
      confirm()
    }
    window.addEventListener('pageshow', onPageShow)
    return () => { cancelled = true; window.removeEventListener('pageshow', onPageShow) }
  }, [token, user?.id])

  useEffect(() => {
    const native = isNativeBillingAvailable()
    setIsNative(native)
    if (native) {
      initBilling().then(async (ready) => {
        setBillingReady(ready)
        if (ready) {
          await getProducts()
          await getSubscriptionProducts()
          // 미지급 구매 복구 (실패한 토큰을 보존하는 공용 로직)
          await recoverPendingPurchases()
        }
      })
    }
    if (isAdMobAvailable()) {
      initAdMob().then(setAdMobReady)
    }
  }, [])

  // 웹 전용 PG 정기결제. 빌링키(customer_uid)를 발급받고 서버가 첫 회를 승인한다.
  // 앱에서는 절대 호출되지 않는다 — 구글 구독을 그대로 쓴다.
  const handleWebPgSubscribe = async () => {
    const plan = pgPlans.find((p) => p.id === 'light')
    if (!plan) {
      setSubError(t('subscription.googlePlayError'))
      setSubLoading(false)
      return
    }

    const IMP = await loadPortOne()
    const customerUid = `pesona-customer-${user?.id}`

    IMP.request_pay(
      {
        channelKey: PORTONE_CHANNEL_KEY,
        pay_method: 'card', // 다날 비인증(빌링) 결제는 card 만 지원
        merchant_uid: createMerchantUid('pesona-sub'),
        name: plan.name,
        // amount 0 = 빌링키 발급만 하고 승인은 서버에서 따로 일으킨다.
        amount: 0,
        customer_uid: customerUid,
        m_redirect_url: `${window.location.origin}/mask-shop?tab=subscription`,
        buyer_name: user?.name || '구매자',
        buyer_email: user?.email || undefined,
        buyer_tel: '010-0000-0000',
      },
      async (rsp) => {
        if (!rsp.success && !rsp.imp_uid) {
          const msg = rsp.error_msg || ''
          if (msg && !msg.includes('취소')) setSubError(msg)
          setSubLoading(false)
          return
        }
        try {
          const result = await api.post('/payments/billing/pay', { customerUid, planId: plan.id })
          if (result.subscription) useStore.getState().setSubscription(result.subscription)
          window.gtag?.('event', 'subscription_purchase', { plan: 'light_plan' })
          const meRes = await api.get('/auth/me')
          if (meRes.user) useStore.getState().setUser(meRes.user)
        } catch (err) {
          setSubError(err?.data?.error || t('subscription.subscribeError'))
        } finally {
          setSubLoading(false)
        }
      }
    )
  }

  const handleSubscribe = async () => {
    if (requireLogin()) return
    if (currentTier === 'LIGHT') return
    setSubLoading(true)
    setSubError('')
    try {
      // 웹에서는 PG 정기결제로 분기. 허용 계정에만 열린다.
      if (!isNativeApp() && isPortOneConfigured() && pgAllowed) {
        await handleWebPgSubscribe()
        return
      }

      // 마스크 구매와 같은 이유로, 한 번 실패한 초기화를 여기서 되살려 본다.
      let ready = billingReady
      if (isNative && !ready) {
        ready = await initBilling()
        setBillingReady(ready)
        if (ready) await getSubscriptionProducts()
      }

      if (!isNative || !ready) {
        setSubError(t('subscription.googlePlayError'))
        setSubLoading(false)
        return
      }
      const result = await purchaseSubscription('light_plan')
      const purchaseToken = result?.purchaseToken || result?.transactionReceipt?.purchaseToken || result?.receipt
      if (!purchaseToken) {
        setSubError(t('subscription.tokenNotFound'))
        setSubLoading(false)
        return
      }
      const serverRes = await api.post('/subscriptions/verify', { productId: 'light_plan', purchaseToken })
      if (serverRes.error) {
        setSubError(serverRes.error)
        setSubLoading(false)
        return
      }
      useStore.getState().setSubscription(serverRes.subscription)
      window.gtag?.('event', 'subscription_purchase', { plan: 'light_plan' })
      const meRes = await api.get('/auth/me')
      if (meRes.user) useStore.getState().setUser(meRes.user)
    } catch (err) {
      // 취소면 아무것도 띄우지 않는다. 실패여도 플러그인 원문(영어)은 노출하지 않는다.
      if (!isPurchaseCanceledError(err)) {
        setSubError(t('subscription.subscribeError'))
      }
    }
    setSubLoading(false)
  }

  const handleRestore = async () => {
    if (requireLogin()) return
    setRestoring(true)
    setSubError('')
    try {
      const activeSubs = await getActiveSubscriptions()
      let restored = false
      for (const sub of activeSubs) {
        const pt = sub.purchaseToken
        if (pt) {
          const res = await api.post('/subscriptions/restore', { purchaseToken: pt })
          if (res.subscription) {
            useStore.getState().setSubscription(res.subscription)
            restored = true
            break
          }
        }
      }
      if (!restored) setSubError(t('subscription.restoreNone'))
    } catch {
      setSubError(t('subscription.restoreFailed'))
    }
    setRestoring(false)
  }

  const manageSubscription = () => {
    window.open('https://play.google.com/store/account/subscriptions?sku=light_plan&package=com.pesona.app', '_blank')
  }

  useEffect(() => {
    if (!token) return
    // 패스 탭 수령 POST 가 먼저 끝나면 이 스냅샷은 낡은 값 — 세대가 바뀌었으면 버린다
    // 로그아웃(clearAuth 도 세대를 올림)·계정 전환·언마운트 뒤 도착한 응답도 버린다
    let cancelled = false
    const masksVersion = useStore.getState().masksVersion
    api.get('/masks/balance').then(({ masks }) => {
      if (cancelled || useStore.getState().token !== token) return
      useStore.getState().setMasksIfFresh(masks, masksVersion)
    }).catch(() => {})
    api.get('/masks/ad-reward/available').then(({ available, remaining }) => { setAdRewardAvailable(available); setAdRewardRemaining(remaining) }).catch(() => {})
    api.get('/masks/missions').then(({ missions }) => setMissions(missions)).catch(() => {})
    api.get('/masks/checkin/available').then(({ claimed }) => setCheckinClaimed(claimed)).catch(() => {})
    api.get('/masks/first-purchase-eligible').then(({ eligible }) => setFirstPurchaseEligible(eligible)).catch(() => {})
    return () => { cancelled = true }
  }, [token])

  // 구독 탭 진입 시 라이트 구독자에게 마스크 지급 기록 지연 로드
  useEffect(() => {
    if (activeTab !== 'subscription' || currentTier !== 'LIGHT' || !token) return
    if (grants !== null || grantsLoading) return
    setGrantsLoading(true)
    api.get('/subscriptions/mask-grants')
      .then(({ grants, nextCursor }) => { setGrants(grants || []); setGrantsCursor(nextCursor) })
      .catch(() => setGrants([]))
      .finally(() => setGrantsLoading(false))
  }, [activeTab, currentTier, token, grants, grantsLoading])

  const loadMoreGrants = async () => {
    if (!grantsCursor || grantsLoadingMore) return
    setGrantsLoadingMore(true)
    try {
      const { grants: more, nextCursor } = await api.get(`/subscriptions/mask-grants?cursor=${grantsCursor}`)
      setGrants((prev) => [...(prev || []), ...(more || [])])
      setGrantsCursor(nextCursor)
    } catch {
      // 무시 — 재시도 가능
    }
    setGrantsLoadingMore(false)
  }

  // 표정 스타일 탭 진입 시 지연 로드
  useEffect(() => {
    if (activeTab !== 'styles' || shopStylesState?.key === stylesKey) return
    let cancelled = false
    const key = stylesKey
    api.get(`/characters/shop/styles${effectiveSafe ? '?safe=1' : ''}`)
      .then(({ items }) => { if (!cancelled) setShopStylesState({ key, items: items || [] }) })
      .catch(() => { if (!cancelled) setShopStylesState({ key, items: [] }) })
    return () => { cancelled = true }
  }, [activeTab, stylesKey, effectiveSafe, shopStylesState?.key])

  // SAFE·계정이 바뀌면 열려 있던 상세는 바로 닫는다 (렌더 단계에서도 키 불일치면 그리지 않는다)
  useEffect(() => { setDetailState((d) => (d && d.key !== stylesKey ? null : d)) }, [stylesKey])

  // 홈 '의상' 탭 카드에서 들어오면(state.openStyleId) 목록 로드 후 그 의상의 상세 모달을 연다.
  // 구매는 기존 상세 모달 그대로. 한 번 열면 state 를 비워 뒤로/새로고침 때 다시 열리지 않게 한다.
  const openStyleId = location.state?.openStyleId
  useEffect(() => {
    if (activeTab !== 'styles' || !openStyleId || !shopStyles) return
    const target = shopStyles.find((s) => s.styleId === openStyleId)
    if (target) setDetailStyle(target)
    navigate(`${location.pathname}${location.search}`, { replace: true, state: { fromOverview: !!location.state?.fromOverview } })
  }, [activeTab, openStyleId, shopStyles])

  // 상점 표정 스타일 구매 — variant: 'set'(이미지+영상, maskCost) | 'single'(이미지만, singleMaskCost)
  // payWith: 'ticket' 이면 마스크 대신 의상 구매권 1장으로 세트(영상 포함)를 받는다.
  const purchaseStyle = async (item, variant = 'set', payWith = 'masks') => {
    if (requireLogin()) return
    if (purchasingStyleId) return
    const useTicket = payWith === 'ticket'
    // 성인 전용 의상은 성인 인증 완료 유저만 구매 가능
    if (item.adultOnly && !user?.adultVerified) {
      navigate('/adult-verify')
      return
    }
    // 가격 0 은 variant 단위로 유효하다 (예: 단일 무료 + 세트 150). 0 이면 잔액 검사 없이 받는다.
    const cost = variant === 'single' ? (item.singleMaskCost ?? 10) : item.maskCost
    if (useTicket) {
      // 구매권은 되돌릴 수 없으니 한 번 더 확인한다
      if (!window.confirm(t('maskShop.styleTicketConfirm', { name: item.name || '' }))) return
    } else if (masks < cost) {
      setDetailStyle(null)
      setActiveTab('shop')
      return
    }
    setPurchasingStyleId(item.styleId)
    try {
      const res = await api.post(
        `/characters/${item.characterId}/styles/${item.styleId}/purchase`,
        useTicket ? { variant: 'set', payWith: 'ticket' } : { variant },
      )
      if (res.masks !== undefined) setMasks(res.masks)
      if (res.styleTickets !== undefined) setStyleTickets(res.styleTickets)
      setShopStylesState((prev) => (prev ? { ...prev, items: prev.items.map((s) => (s.styleId === item.styleId ? { ...s, owned: true, ownedVariant: useTicket ? 'set' : variant } : s)) } : prev))
      setDetailStyle(null)
      setToast({ kind: 'success', text: t(useTicket ? 'maskShop.styleTicketUsed' : 'maskShop.stylePurchased') })
    } catch (err) {
      if (err?.error === 'INSUFFICIENT_MASKS') {
        setDetailStyle(null)
        setActiveTab('shop')
      } else if (err?.error === 'NO_STYLE_TICKET') {
        setStyleTickets(0)
        setToast({ kind: 'error', text: t('maskShop.styleTicketNone') })
      } else setToast({ kind: 'error', text: t('common.error') })
    } finally {
      setPurchasingStyleId(null)
    }
  }

  // 결제 시도가 어디서 끝났는지 서버에 남긴다.
  // 이게 없으면 "시도했다"는 기록만 남아, 결제창조차 못 연 유저와 결제창을 닫은 유저를
  // 구분할 수 없다. 실패해도 결제 흐름을 막지 않으므로 await 하지 않는다.
  const reportAttemptOutcome = (attemptId, stage, detail) => {
    if (!attemptId || useStore.getState().token !== token) return
    api
      .post(`/masks/purchase-attempt/${attemptId}/outcome`, { stage, detail: detail || undefined })
      .catch(() => {})
  }

  // 웹 PG 결제 성공 후 처리. 구글 인앱결제 경로와 동일하게 첫 구매 보너스를 반영한다.
  const applyPgPurchaseResult = async (result, context) => {
    if (!await applyMaskPurchaseResult(result, context)) return
    if (result.firstPurchaseBonus) {
      setFirstPurchaseEligible(false)
      window.gtag?.('event', 'first_purchase_bonus', { bonus: result.firstPurchaseBonus })
    }
  }

  // 웹 전용 PG(포트원·다날) 결제. 앱에서는 절대 호출되지 않는다.
  const handleWebPgPurchase = async (pkg) => {
    const product = pgProducts.find((p) => p.id === pkg.productId)
    if (!product) {
      setPurchaseError(t('myPage.purchaseEnvError'))
      setPurchasing(false)
      return
    }

    const IMP = await loadPortOne()
    const merchantUid = createMerchantUid()

    IMP.request_pay(
      {
        channelKey: PORTONE_CHANNEL_KEY,
        pay_method: 'card',
        merchant_uid: merchantUid,
        name: product.name,
        amount: product.amount,
        m_redirect_url: `${window.location.origin}/mask-shop?productId=${product.id}`,
        buyer_name: user?.name || '구매자',
        buyer_email: user?.email || undefined,
        // 다날은 buyer_tel 미설정 시 결제창에서 오류가 날 수 있어 항상 채운다.
        buyer_tel: '010-0000-0000',
      },
      async (rsp) => {
        if (!rsp.imp_uid) {
          const msg = rsp.error_msg || ''
          // 사용자가 결제창을 닫은 경우는 오류로 표시하지 않는다.
          if (msg && !msg.includes('취소')) setPurchaseError(msg)
          setPurchasing(false)
          return
        }
        try {
          if (useStore.getState().token !== token) return
          const purchaseContext = captureMaskPurchaseContext()
          const result = await api.post('/payments/complete', {
            impUid: rsp.imp_uid,
            merchantUid: rsp.merchant_uid,
            productId: product.id,
          })
          await applyPgPurchaseResult(result, purchaseContext)
        } catch (err) {
          setPurchaseError(err?.data?.error || t('myPage.purchaseFailed'))
        } finally {
          setPurchasing(false)
        }
      }
    )
  }

  const handlePurchase = async (purchaseBundle = false) => {
    if (purchasing || bundleBusy.current) return
    if (requireLogin()) return
    const setError = purchaseBundle ? setBundleMessage : setPurchaseError
    const accountContext = captureMaskPurchaseContext()
    if (!accountContext || accountContext.token !== token) { setError(t('myPage.purchaseEnvError')); return }
    if (purchaseBundle) {
      if (!isXmasBundleVisible()) { setError(t('xmasBundle.notOnSale')); return }
      if (bundle.purchased) { setError(t('xmasBundle.limitReached')); return }
      if (bundle.loading || bundle.error) { setError(t('xmasBundle.statusError')); return }
      if (!bundle.visible) return
      if (!isNative) { setError(t('xmasBundle.appHint')); return }
      bundleBusy.current = true
    }
    setPurchasing(true)
    setError('')
    let attemptId = null
    try {
      const pkg = purchaseBundle ? { productId: XMAS_BUNDLE_PRODUCT_ID } : PACKAGES[selectedPkg]
      let purchaseAccount

      // 구매 시도 기록 겸 서버 연결 확인.
      // 여기서 실패하면 결제 후 지급 요청도 닿지 못할 가능성이 높다.
      // 돈만 빠져나가고 마스크가 들어가지 않는 상황을 막기 위해 결제창을 열지 않는다.
      try {
        const started = await api.post('/masks/purchase-attempt', maskPurchaseAttemptBody(pkg.productId))
        purchaseAccount = started
        attemptId = started?.id ?? null
      } catch (error) {
        if (!isCurrentPurchaseAccount(accountContext)) { setPurchasing(false); return }
        if (isPurchaseUpdateRequired(error)) {
          setError(t('myPage.purchaseUpdateRequired'))
        } else if (purchaseBundle && isBundleUnavailableError(error)) {
          bundle.refresh()
        } else if (purchaseBundle && isBundleLimitError(error)) {
          bundle.markPurchased()
          setError(t('xmasBundle.limitReached'))
        } else setError(t('myPage.purchaseNetworkError'))
        setPurchasing(false)
        return
      }

      if (!isCurrentPurchaseAccount(accountContext)) { setPurchasing(false); return }

      // 웹에서는 그로블 결제창으로 보낸다. 앱(WebView 포함)에서는 이 분기를 절대 타지 않는다.
      // 성공하면 탭이 그로블로 넘어가므로 purchasing 은 켜 둔 채로 둔다 (돌아오면 화면이 새로 뜬다).
      if (!purchaseBundle && !isNativeApp() && grobleEnabled) {
        try {
          await startGrobleCheckout(pkg.productId, accountContext.userId)
        } catch (error) {
          reportAttemptOutcome(attemptId, 'ERROR', `GROBLE_CHECKOUT:${error?.data?.error || error?.error || error?.message || ''}`.slice(0, 120))
          setError(t('myPage.purchaseEnvError'))
          setPurchasing(false)
        }
        return
      }

      // 웹에서는 PG 결제로 분기한다. 앱(WebView 포함)에서는 이 분기를 절대 타지 않는다.
      // pgAllowed 는 서버가 이메일 허용목록으로 판단한 값 — 계약 전에는 테스트 계정만 true.
      if (!purchaseBundle && !isNativeApp() && isPortOneConfigured() && pgAllowed) {
        await handleWebPgPurchase(pkg)
        return
      }

      // billingReady 가 false 여도 여기서 한 번 더 되살려 본다.
      // 초기화가 한 번 실패했다는 이유만으로 포기하면, 유저는 앱을 완전히 껐다 켜기 전까지
      // 결제할 방법이 없다 — 그 사이 계속 "결제 환경을 확인할 수 없습니다"만 본다.
      let ready = billingReady
      if (isNative && !ready) {
        ready = await initBilling()
        setBillingReady(ready)
        if (ready) await getProducts()
      }

      if (!isNative || !ready || !isPurchaseAccount(purchaseAccount, accountContext)) {
        reportAttemptOutcome(attemptId, 'BLOCKED', isNative ? getLastBillingFailure() : 'NOT_NATIVE')
        setError(t('myPage.purchaseEnvError'))
        setPurchasing(false)
        return
      }

      if (purchaseBundle && !isXmasBundleVisible()) {
        reportAttemptOutcome(attemptId, 'BLOCKED', 'BUNDLE_SALE_ENDED')
        setError(t('xmasBundle.notOnSale'))
        return
      }
      if (!isCurrentPurchaseAccount(accountContext)) { setPurchasing(false); return }
      const result = await purchaseProduct(pkg.productId, purchaseAccount.appAccountToken)
      const purchaseToken = result?.purchaseToken || result?.transactionReceipt?.purchaseToken || result?.receipt
      if (!purchaseToken) {
        reportAttemptOutcome(attemptId, 'NO_TOKEN')
        setError(t('myPage.purchaseInfoError'))
        setPurchasing(false)
        return
      }
      queueFailedPurchase(pkg.productId, purchaseToken, purchaseAccount)
      if (!isCurrentPurchaseAccount(accountContext)) { setPurchasing(false); return }
      if (result.appAccountToken !== purchaseAccount.appAccountToken) {
        setError(t('myPage.purchasePendingRecovery'))
        setPurchasing(false)
        return
      }

      // 지급 요청. 실패해도 토큰을 버리지 않는다 — 결제는 이미 성공했으므로
      // 큐에 남겨 다음 앱 실행 때 자동으로 다시 지급을 시도한다.
      let serverRes
      let applied
      try {
        const verified = await verifyOwnedMaskPurchase(pkg.productId, purchaseToken, purchaseAccount, accountContext)
        serverRes = verified.result
        applied = verified.applied
      } catch (err) {
        if (isCurrentPurchaseAccount(accountContext)) {
          reportAttemptOutcome(attemptId, 'VERIFY_FAILED', err?.message)
          setError(t('myPage.purchasePendingRecovery'))
        }
        setPurchasing(false)
        return
      }

      if (!isCurrentPurchaseAccount(accountContext)) { setPurchasing(false); return }
      if (purchaseBundle && applied) {
        bundle.markPurchased()
        if (serverRes.bundleLimitReached) setError(t('xmasBundle.ticketsNotGranted'))
      }
      reportAttemptOutcome(attemptId, 'PURCHASED')
      if (applied && !purchaseBundle && serverRes.firstPurchaseBonus) {
        setFirstPurchaseEligible(false)
        window.gtag?.('event', 'first_purchase_bonus', { bonus: serverRes.firstPurchaseBonus })
      }
    } catch (err) {
      const msg = err?.message || ''
      const canceled = isPurchaseCanceledError(err)
      reportAttemptOutcome(attemptId, canceled ? 'CANCELED' : 'ERROR', canceled ? purchaseCancelDetail(err) : msg)
      // 취소면 아무것도 띄우지 않는다. 실패여도 플러그인 원문(영어)은 노출하지 않는다.
      if (!canceled) {
        setError(t('myPage.purchaseFailed'))
      }
    } finally {
      if (purchaseBundle) { bundleBusy.current = false; setPurchasing(false) }
    }
    setPurchasing(false)
  }

  return (
    <div className="fs-scaled relative px-4 pt-4 pb-8">
      <Helmet>
        <title>{t('maskShop.title')}</title>
      </Helmet>

      {/* 뒤로가기 + 타이틀 + 잔액 — 하위 화면이면 제목이 목적지 이름, 뒤로가기는 overview 로 */}
      <div className="flex min-h-12 items-center justify-between gap-2 mb-4">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            aria-label={t('common.back')}
            onClick={handleBack}
            className="-ml-3 w-11 h-11 shrink-0 flex items-center justify-center text-gray-400 rounded-xl focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <h1 className="truncate text-xl font-bold text-[#F5F5F7]">{isOverview ? t('maskShop.heading') : t(`maskShop.tab${activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}`)}</h1>
        </div>
        {/* 잔액 — 비로그인은 개인 숫자 대신 로그인 진입점, /auth/me 응답 전에는 0 이 아니라 '—' */}
        {token ? (
          <div className="flex shrink-0 items-center gap-1.5" aria-label={user ? t('maskShop.balanceAria', { count: masks }) : undefined}>
            <MaskIcon style={{ width: 20, height: 20 }} />
            <span className="text-base font-bold text-[#A78BFA] tabular-nums" aria-hidden={user ? 'true' : undefined}>{user ? masks.toLocaleString(i18n.language) : '—'}</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => goToLogin(navigate)}
            className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-[#A78BFA] focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]"
            style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
          >
            {t('common.login')}
          </button>
        )}
      </div>

      {activeTab === 'pass' && <MaskPass embedded onUnclaimedChange={handleUnclaimedChange} />}

      {/* 가챠 탭 — 박스 목록만. 뽑기·결제는 /gacha/:id 상세(GachaBox)에서 그대로 진행 */}
      {activeTab === 'gacha' && <Gacha embedded />}

      {/* 구독 탭 */}
      {activeTab === 'subscription' && (
        <>
          {/* 무료 박스 */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-5">
            <div className="flex items-baseline justify-between mb-1">
              <div className="flex items-center gap-2">
                <p className="text-base font-bold text-gray-100">{t('subscription.free')}</p>
                {currentTier === 'FREE' && (
                  <span className="inline-block px-1.5 py-0.5 bg-green-600/80 rounded fs-[9px] font-bold text-white">
                    {t('subscription.current')}
                  </span>
                )}
              </div>
              <p className="text-sm text-gray-400">{t('pricing.free')}</p>
            </div>
            <p className="text-xs text-gray-500 mb-4">{t('subscription.freeBoxTagline')}</p>
            <ul className="space-y-2">
              <li className="text-xs text-gray-300 flex items-center gap-2">
                <span className="text-gray-500">&#10003;</span>
                <span>{t('subscription.feature.characters')} · {t('subscription.featureValue.tenCharacters')}</span>
              </li>
            </ul>
          </div>

          {/* 라이트 박스 */}
          <div className="mt-4 bg-gradient-to-br from-indigo-500/15 via-purple-500/10 to-indigo-500/15 rounded-2xl border border-indigo-500/30 p-5">
            <div className="flex items-baseline justify-between mb-3">
              <div className="flex items-center gap-2">
                <p className="text-base font-bold text-indigo-300">{t('subscription.light')}</p>
                {currentTier === 'LIGHT' && (
                  <span className="inline-block px-1.5 py-0.5 bg-green-600/80 rounded fs-[9px] font-bold text-white">
                    {t('subscription.current')}
                  </span>
                )}
              </div>
              <div className="text-right">
                <p className="text-sm font-bold text-gray-100">
                  {t('pricing.light')}
                  <span className="text-gray-500 font-normal text-xs">{t('subscription.perMonth')}</span>
                </p>
              </div>
            </div>

            {/* 윤하린 + 가입 보너스 말풍선 */}
            <div className="flex items-end gap-2 my-4">
              <img
                src={YOONHARIN_IMAGE_URL}
                alt=""
                className="sw-14 sh-14 rounded-full object-cover border-2 border-indigo-500/40 shrink-0 bg-indigo-500/10"
                onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
              />
              <div className="relative flex-1 bg-indigo-500/25 border border-indigo-400/40 rounded-2xl rounded-bl-sm px-3 py-2">
                <div className="flex items-center gap-1.5">
                  <MaskIcon className="text-base shrink-0" />
                  <p className="text-xs text-indigo-50 leading-snug font-medium">
                    {t('subscription.signupBonusBubble')}
                  </p>
                </div>
              </div>
            </div>

            {/* 혜택 리스트 */}
            <ul className="space-y-2 mb-4">
              {[1, 2, 4, 5].map((i) => (
                <li key={i} className="text-xs text-gray-200 flex items-start gap-2">
                  <span className="text-indigo-400 mt-0.5">&#10003;</span>
                  <span className="inline-flex items-center gap-1 flex-wrap">
                    <Trans
                      i18nKey={`subscription.lightBenefit${i}`}
                      components={{ mask: <MaskIcon className="text-sm" /> }}
                    />
                  </span>
                </li>
              ))}
            </ul>

            {/* 각주 — 구독해도 채팅 마스크는 그대로 소모된다는 점을 명시.
                이 안내가 없어 "구독 = 무제한 채팅"으로 오해하는 문의가 반복됐다. */}
            <p className="fs-[11px] text-gray-400 mb-4 pl-1">{t('subscription.lightNote')}</p>

            {/* CTA */}
            {currentTier === 'LIGHT' ? (
              <button
                onClick={manageSubscription}
                className="w-full py-3 text-sm font-medium text-gray-300 bg-gray-800 rounded-lg border border-gray-700"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('subscription.manageSubscription')}
              </button>
            ) : (
              <button
                onClick={handleSubscribe}
                disabled={subLoading}
                className="w-full py-3 text-sm font-bold text-white bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 rounded-lg transition-colors disabled:opacity-50"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {subLoading ? t('common.processing') : t('subscription.startFree')}
              </button>
            )}
          </div>

          {/* 마스크 지급 기록 — 라이트 구독자에게만 노출 */}
          {currentTier === 'LIGHT' && (
            <div className="mt-4 bg-gray-900 rounded-2xl border border-gray-800 p-5">
              <p className="text-base font-bold text-gray-100">{t('subscription.grantHistoryTitle')}</p>
              <p className="text-xs text-gray-500 mt-0.5 mb-4">{t('subscription.grantHistoryDesc')}</p>

              {grantsLoading ? (
                <p className="text-sm text-gray-500 text-center py-6">{t('common.loading')}</p>
              ) : !grants || grants.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-6">{t('subscription.grantHistoryEmpty')}</p>
              ) : (
                <>
                  <ul className="flex flex-col divide-y divide-gray-800">
                    {grants.map((g) => (
                      <li key={g.id} className="flex items-center justify-between py-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <MaskIcon className="text-base shrink-0" />
                          <div className="min-w-0">
                            <p className="text-sm text-gray-200 truncate">{t('subscription.grantHistoryLabel')}</p>
                            <p className="fs-[11px] text-gray-500">
                              {new Date(g.createdAt).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' })}
                            </p>
                          </div>
                        </div>
                        <span className="text-sm font-bold text-indigo-400 shrink-0">+{g.amount}</span>
                      </li>
                    ))}
                  </ul>
                  {grantsCursor && (
                    <button
                      onClick={loadMoreGrants}
                      disabled={grantsLoadingMore}
                      className="w-full mt-3 py-2.5 text-xs font-medium text-gray-400 bg-gray-800 rounded-lg border border-gray-700 disabled:opacity-50"
                      style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                    >
                      {grantsLoadingMore ? t('common.loading') : t('subscription.grantHistoryMore')}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {subError && (
            <p className="text-sm text-red-400 text-center mt-4">{subError}</p>
          )}

          {/* 하단 링크 */}
          <div className="mt-4 flex flex-col items-center gap-3">
            <button
              onClick={handleRestore}
              disabled={restoring}
              className="text-xs text-gray-500 hover:text-gray-400 transition-colors"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {restoring ? t('subscription.restoring') : t('subscription.restoreLink')}
            </button>
            <p className="fs-[10px] text-gray-600 text-center leading-relaxed">
              {t('subscription.managedByGoogle')}<br />
              {t('subscription.cancelAnytime')}
            </p>
          </div>
        </>
      )}

      {/* overview — 라이트 구독 → 마스크 충전 → 하단 디렉터리 (C안 라이트 중심 통합 상점) */}
      {isOverview && (
        <>
          {/* 라이트 모듈 — CTA 는 바로 결제하지 않고 기존 구독 상세(?tab=subscription)로 보낸다 */}
          <section aria-labelledby="shop-light-title" className="relative isolate overflow-hidden rounded-[14px] border border-[#303441] bg-[#1C1730] p-4">
            <LightCardBackdrop />
            <div className="relative flex items-center gap-2">
              <h2 id="shop-light-title" className="text-lg font-bold text-[#F5F5F7]">{t('subscription.light')}</h2>
              {currentTier === 'LIGHT' && (
                <span className="rounded px-1.5 py-0.5 bg-green-600/80 fs-[11px] font-bold text-white">{t('subscription.current')}</span>
              )}
            </div>
            <p className="relative mt-1 flex items-baseline gap-1" style={LIGHT_TEXT_SHADOW}>
              <span className="text-2xl font-bold text-[#F5F5F7] tabular-nums">{t('pricing.light')}</span>
              <span className="text-sm text-[#BDB9CA]">{t('subscription.perMonth')}</span>
            </p>
            <ul className="relative mt-3 space-y-1.5" style={LIGHT_TEXT_SHADOW}>
              {[1, 2, 4].map((i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-[#F5F5F7]">
                  <svg className="mt-0.5 shrink-0 text-[#A78BFA]" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <Trans i18nKey={`subscription.lightBenefit${i}`} components={{ mask: <MaskIcon style={{ width: 20, height: 20 }} /> }} />
                  </span>
                </li>
              ))}
            </ul>
            <p className="relative mt-2 text-xs text-[#BDB9CA]" style={LIGHT_TEXT_SHADOW}>{t('subscription.lightNote')}</p>
            <button
              type="button"
              onClick={() => setActiveTab('subscription')}
              className="relative mt-4 w-full min-h-12 rounded-xl border-2 border-[#A78BFA] bg-[#1C1730]/60 fs-[15px] font-bold text-[#C4B5FD] focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {currentTier === 'LIGHT' ? t('subscription.manageSubscription') : t('subscription.startFree')}
            </button>
          </section>

          {/* 마스크 충전 — 상품 선택·결제 로직은 기존 그대로 (selectedPkg / handlePurchase) */}
          <section ref={chargeRef} aria-labelledby="shop-charge-title" className="mt-6 scroll-mt-4">
            <h2 id="shop-charge-title" className="mb-3 text-lg font-bold text-[#F5F5F7]">{t('maskShop.chargeHeading')}</h2>

            <XmasBundleCard bundle={bundle} native={isNative} busy={purchasing} message={bundleMessage} onPurchase={() => handlePurchase(true)} bannerUrl={XMAS_BUNDLE_BANNER_URL} />

            {firstPurchaseEligible && (
              <div className="mb-3 p-3 bg-gradient-to-r from-amber-500/15 to-orange-500/15 border border-amber-500/30 rounded-xl flex items-center gap-3">
                <span className="text-2xl" aria-hidden="true">🎉</span>
                <div>
                  <p className="text-sm font-bold text-amber-300">{t('masks.firstPurchaseBanner')}</p>
                  <p className="text-xs text-amber-400/70">{t('masks.firstPurchaseDesc')}</p>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2" role="radiogroup" aria-labelledby="shop-charge-title">
              {PACKAGES.map((pkg, i) => {
                const selected = selectedPkg === i
                return (
                  <button
                    key={pkg.amount}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setSelectedPkg(i)}
                    className={`relative isolate flex min-h-14 items-center justify-between gap-2 overflow-hidden rounded-xl px-4 py-3 text-left transition-colors focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA] ${
                      selected ? 'border-2 border-[#A78BFA] bg-[#1C1730]' : 'border border-[#303441] bg-[#111827]'
                    }`}
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    <ChargeRowBackdrop character={CHARGE_ROW_CHARACTERS[i]} bg={selected ? '#1C1730' : '#111827'} />
                    <span className="relative flex min-w-0 items-center gap-2">
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-[#A78BFA]' : 'border-gray-500'}`} aria-hidden="true">
                        {selected && <span className="h-2.5 w-2.5 rounded-full bg-[#A78BFA]" />}
                      </span>
                      <MaskIcon style={{ width: 24, height: 24 }} />
                      <span className="whitespace-nowrap text-base font-semibold text-[#F5F5F7]">{pkg.label}</span>
                      {pkg.badge && <span className="rounded-full bg-[#8055DF] px-2 py-0.5 fs-[11px] font-bold text-white">{pkg.badge}</span>}
                      {firstPurchaseEligible && (
                        <span className="text-xs font-bold text-amber-400">{t('masks.firstPurchaseBonus', { count: Math.floor(pkg.amount / 2) })}</span>
                      )}
                    </span>
                    {/* 정가는 판매가 위에 작게 — 320px 에서도 수량·배지·판매가가 한 줄에 남는다 */}
                    <span className="relative flex shrink-0 flex-col items-end whitespace-nowrap leading-tight" style={LIGHT_TEXT_SHADOW}>
                      {pkg.originalPrice && <span className="fs-[11px] text-gray-500 line-through">{pkg.originalPrice}</span>}
                      <span className="text-base font-bold text-[#F5F5F7]">{pkg.price}</span>
                    </span>
                  </button>
                )
              })}
            </div>

            {purchaseError && (
              <p className="mt-3 text-sm text-red-400 text-center" role="alert">{purchaseError}</p>
            )}

            <button
              type="button"
              onClick={() => handlePurchase()}
              disabled={purchasing}
              className="mt-4 w-full min-h-12 rounded-xl bg-[#8055DF] text-base font-bold text-white transition-colors hover:bg-[#8f66ea] disabled:opacity-50 focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {purchasing ? t('common.processing') : t('myPage.purchase', { price: PACKAGES[selectedPkg].price })}
            </button>
            <p className="mt-2 flex items-center justify-center gap-1 text-xs text-[#BDB9CA]">
              <MaskIcon style={{ width: 20, height: 20 }} />
              {t('myPage.masksHint')}
            </p>
          </section>

          {/* 디렉터리 — 패스 · 가챠 / 의상 · 무료. 배지는 목적지별로 따로 (합산 배지는 하단 내비 상점 버튼에만) */}
          <nav aria-label={t('maskShop.directoryAria')} className="mt-6 grid grid-cols-2 gap-x-4 border-t border-[#303441]">
            {MASK_SHOP_DIRECTORY.map((tab) => {
              const label = t(`maskShop.tab${tab.charAt(0).toUpperCase() + tab.slice(1)}`)
              const passCount = tab === 'pass' && token ? unclaimedPassCount : 0
              const freeDraws = tab === 'gacha' && token ? gachaFreeRemaining : 0
              const aria = passCount > 0
                ? t('maskShop.passBadgeAria', { label, count: passCount })
                : freeDraws > 0 ? t('maskShop.gachaBadgeAria', { label, count: freeDraws }) : label
              return (
                <button
                  key={tab}
                  type="button"
                  aria-label={aria}
                  onClick={() => setActiveTab(tab)}
                  className="flex min-h-12 min-w-0 items-center justify-between gap-1 border-b border-[#303441] py-2 text-left focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-2 focus-visible:!outline-[#A78BFA]"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="whitespace-nowrap text-base font-semibold text-[#F5F5F7]">{label}</span>
                    {passCount > 0 && (
                      <span className="rounded-full bg-[#8055DF] px-1.5 min-w-5 text-center text-[11px] font-bold leading-5 text-white" aria-hidden="true">{passCount > 99 ? '99+' : passCount}</span>
                    )}
                    {freeDraws > 0 && (
                      <span className="truncate rounded-full bg-[#A7F3D0] px-2 fs-[11px] font-bold leading-5 text-[#064E3B]" aria-hidden="true">{t('maskShop.gachaFreeBadge', { n: freeDraws > 99 ? '99+' : freeDraws })}</span>
                    )}
                  </span>
                  <svg className="shrink-0 text-gray-500" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
                </button>
              )
            })}
          </nav>

          <ShopPromoSection />
        </>
      )}

      {/* 무료 탭 */}
      {activeTab === 'free' && (
        <div className="p-4 bg-gray-900 rounded-xl border border-gray-800">
          {/* 서브 탭 */}
          <div className="flex gap-1 mb-4 bg-gray-800 rounded-lg p-1">
            {['daily', 'mission'].map((tab) => (
              <button
                key={tab}
                onClick={() => setMaskModalTab(tab)}
                className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
                  maskModalTab === tab
                    ? 'bg-gray-700 text-white'
                    : 'text-gray-400'
                }`}
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t(`myPage.tab${tab.charAt(0).toUpperCase() + tab.slice(1)}`)}
              </button>
            ))}
          </div>

          {/* 데일리 탭 */}
          {maskModalTab === 'daily' && (
            <>
              {/* 출석체크 */}
              <button
                onClick={async () => {
                  if (requireLogin()) return
                  if (checkinClaimed || claimingCheckin) return
                  setClaimingCheckin(true)
                  try {
                    const result = await api.post('/masks/checkin')
                    if (!result.alreadyClaimed) setMasks(result.masks)
                    setCheckinClaimed(true)
                  } catch (e) {
                    console.error('Checkin error:', e)
                  }
                  setClaimingCheckin(false)
                }}
                disabled={checkinClaimed}
                className={`w-full flex items-center justify-between px-4 py-4 rounded-xl border mb-3 transition-all ${
                  checkinClaimed
                    ? 'border-gray-700 bg-gray-800/50'
                    : 'border-amber-500/50 bg-amber-500/10'
                }`}
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                <div className="flex items-center gap-3">
                  <span className="text-2xl">📅</span>
                  <div className="text-left">
                    <p className="text-sm font-bold text-gray-100">{t('myPage.dailyCheckin')}</p>
                    <p className="text-xs text-gray-400">{t('myPage.dailyCheckinDesc')}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {checkinClaimed ? (
                    <span className="text-xs text-gray-500">{t('myPage.watchAdClaimed')}</span>
                  ) : (
                    <>
                      <MaskIcon className="text-lg" />
                      <span className="text-sm font-bold text-amber-400">+2</span>
                    </>
                  )}
                </div>
              </button>

              {adMobReady && (
                <button
                  onClick={async () => {
                    if (requireLogin()) return
                    if (!adRewardAvailable || adLoading) return
                    setAdLoading(true)
                    try {
                      await showRewardedAd()
                      const result = await api.post('/masks/ad-reward')
                      setMasks(result.masks)
                      const newRemaining = adRewardRemaining - 1
                      setAdRewardRemaining(newRemaining)
                      setAdRewardAvailable(newRemaining > 0)
                    } catch (e) {
                      if (e.message === 'AD_DISMISSED') {
                        // 광고를 끝까지 시청하지 않음 — 토스트 없이 조용히 무시
                      } else {
                        // No fill / AD_FAILED / 기타 SDK 에러: 사용자에게 안내
                        setToast({ kind: 'error', text: t('myPage.watchAdNoFill') })
                        if (e.message !== 'AD_FAILED') console.error('Ad reward error:', e)
                      }
                    }
                    setAdLoading(false)
                  }}
                  disabled={!adRewardAvailable || adLoading}
                  className={`w-full flex items-center justify-between px-4 py-4 rounded-xl border mb-3 transition-all ${
                    adRewardAvailable
                      ? 'border-amber-500/50 bg-amber-500/10'
                      : 'border-gray-700 bg-gray-800/50'
                  }`}
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">🎬</span>
                    <div className="text-left">
                      <p className="text-sm font-bold text-gray-100">{t('myPage.watchAd')}</p>
                      <p className="text-xs text-gray-400">
                        {adRewardAvailable ? t('myPage.watchAdRemaining', { count: adRewardRemaining }) : t('myPage.watchAdClaimed')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {adRewardAvailable && (
                      <>
                        <MaskIcon className="text-lg" />
                        <span className="text-sm font-bold text-amber-400">+3</span>
                      </>
                    )}
                    {!adRewardAvailable && <span className="text-xs text-gray-500">{t('myPage.watchAdLimit')}</span>}
                  </div>
                </button>
              )}
              <p className="text-xs text-gray-600 text-center mt-2">{t('myPage.comingSoon')}</p>
            </>
          )}

          {/* 미션 탭 */}
          {maskModalTab === 'mission' && (
            <div className="flex flex-col gap-2">
              {/* 앱 후기 작성 미션 — 10마스크 리뷰 보상 (REVIEW_REWARD_UI_ENABLED 로 토글) */}
              {REVIEW_REWARD_UI_ENABLED && (missions?.review?.claimed ? (
                <div className="w-full flex items-center justify-center px-4 py-4 rounded-xl border border-gray-700 bg-gray-800/50">
                  <span className="text-xs text-gray-500">{t('myPage.missionClaimed')}</span>
                </div>
              ) : (
                <button
                  onClick={async () => {
                    if (requireLogin()) return
                    if (claimingMission) return
                    setClaimingMission('review')
                    try {
                      await requestInAppReview()
                      const result = await api.post('/masks/review-reward')
                      if (!result.alreadyClaimed) {
                        setMasks(result.masks)
                      }
                      setMissions((prev) => ({ ...prev, review: { ...prev.review, claimed: true } }))
                    } catch (e) {
                      console.error('Review reward error:', e)
                    }
                    setClaimingMission(null)
                  }}
                  disabled={claimingMission === 'review'}
                  className="w-full flex items-center justify-center gap-2 px-4 py-4 rounded-xl border border-amber-500/50 bg-amber-500/10 text-amber-400 font-bold text-sm hover:bg-amber-500/20 transition-all"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <span>⭐</span>
                  <span>{t('myPage.missionReviewButton')}</span>
                </button>
              ))}

              {/* 성인 인증 미션 (1회성) */}
              {missions?.adultVerify?.claimed ? (
                <div className="w-full flex items-center justify-center px-4 py-4 rounded-xl border border-gray-700 bg-gray-800/50">
                  <span className="text-xs text-gray-500">{t('myPage.missionClaimed')}</span>
                </div>
              ) : missions?.adultVerify?.completed ? (
                <button
                  onClick={async () => {
                    if (requireLogin()) return
                    if (claimingMission) return
                    setClaimingMission('adultVerify')
                    try {
                      const result = await api.post('/masks/adult-verify-reward')
                      if (result.rewardType === 'EMOTION_VIDEO' && result.video) {
                        setVideoReward(result.video)
                      } else if (!result.alreadyClaimed && result.masks !== undefined) {
                        setMasks(result.masks)
                      }
                      setMissions((prev) => ({ ...prev, adultVerify: { ...prev.adultVerify, claimed: true } }))
                    } catch (e) {
                      console.error('Adult verify reward error:', e)
                    }
                    setClaimingMission(null)
                  }}
                  disabled={claimingMission === 'adultVerify'}
                  className="w-full flex items-center justify-center gap-2 px-4 py-4 rounded-xl border border-rose-500/50 bg-rose-500/10 text-rose-300 font-bold text-sm hover:bg-rose-500/20 transition-all disabled:opacity-50"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <span>🔞</span>
                  <span>{t('myPage.missionAdultVerifyClaim')}</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    if (requireLogin()) return
                    navigate('/adult-verify')
                  }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-4 rounded-xl border border-rose-500/50 bg-rose-500/10 text-rose-300 font-bold text-sm hover:bg-rose-500/20 transition-all"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <span>🔞</span>
                  <span>{t('myPage.missionAdultVerifyVerify')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 표정 스타일 상점 탭 */}
      {activeTab === 'styles' && (
        <div>
          <p className="text-xs text-gray-500 mb-4">{t('maskShop.stylesTagline')}</p>
          {/* 의상 구매권 보유 안내 (구매 패스 보상) */}
          {styleTickets > 0 && (
            <div className="mb-4 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/40 flex items-center gap-2.5">
              <span className="text-amber-300 text-lg flex-shrink-0"><StyleTicketIcon /></span>
              <div className="min-w-0">
                <p className="fs-[13px] font-bold text-amber-200">{t('maskShop.styleTicketBanner', { count: styleTickets })}</p>
                <p className="fs-[11px] text-amber-200/70 leading-snug">{t('maskShop.styleTicketBannerDesc')}</p>
              </div>
            </div>
          )}
          {stylesLoading ? (
            <p className="text-sm text-gray-500 text-center py-10">{t('common.loading')}</p>
          ) : !shopStyles || shopStyles.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-10">{t('maskShop.stylesEmpty')}</p>
          ) : (
            <div className="grid grid-cols-3 gap-x-2 gap-y-4">
              {shopStyles.map((item) => {
                const isBusy = purchasingStyleId === item.styleId
                const needVerify = item.adultOnly && !user?.adultVerified
                return (
                  <button
                    key={item.styleId}
                    onClick={() => setDetailStyle(item)}
                    className="flex flex-col items-center gap-1.5"
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    {/* 의상 썸네일 — 홈 스토리처럼 그라데이션 링 원형 */}
                    <div
                      className={`relative sw-16 sh-16 rounded-full p-[2px] ${
                        item.owned
                          ? 'bg-gradient-to-br from-emerald-400 to-teal-500'
                          : 'bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400'
                      }`}
                    >
                      <div className="w-full h-full rounded-full bg-gray-950 p-[2px]">
                        <div className="relative w-full h-full rounded-full overflow-hidden bg-gray-800">
                          {/* 미인증 유저에게 성인전용 의상: 미리보기 완전 숨김 + 가운데 safety */}
                          {item.thumbnailUrl && !needVerify && (
                            <img
                              src={item.thumbnailUrl}
                              alt={item.name || ''}
                              draggable={false}
                              className={`absolute inset-0 w-full h-full object-cover avatar-crop ${item.owned ? '' : 'brightness-[0.55]'}`}
                              loading="lazy"
                            />
                          )}
                          {needVerify && (
                            <div className="absolute inset-0 flex items-center justify-center bg-gray-800 pointer-events-none">
                              <span className="fs-[10px] font-bold tracking-wide text-white/90 uppercase">safety</span>
                            </div>
                          )}
                          {item.owned && (
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                              <div className="w-6 h-6 rounded-full bg-emerald-600/85 flex items-center justify-center ring-1 ring-white/30">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-white">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                      {/* 최근 공개 의상 (서버 isNew = 공개 7일 이내) 중 이 유저가 아직 안 열어본 것. 보유하면 숨김 */}
                      {showStyleNewBadge(item, seenStyles) && (
                        <span
                          className="absolute -top-1 -right-1.5 px-1.5 py-[2px] bg-red-500 text-white fs-[9px] font-bold rounded-md leading-none ring-2 ring-gray-950 pointer-events-none"
                          style={{ letterSpacing: '0.03em' }}
                        >
                          NEW
                        </span>
                      )}
                    </div>
                    {/* 캐릭터 프로필 이미지 + 이름 */}
                    <div className="flex items-center gap-1 max-w-full px-0.5">
                      {item.characterProfileImage ? (
                        <img
                          src={item.characterProfileImage}
                          alt=""
                          draggable={false}
                          className="sw-3.5 sh-3.5 rounded-full object-cover avatar-crop flex-shrink-0 ring-1 ring-gray-700"
                        />
                      ) : (
                        <div className="sw-3.5 sh-3.5 rounded-full bg-gray-800 flex-shrink-0" />
                      )}
                      <span className="fs-[11px] text-gray-200 truncate">{item.characterName}</span>
                    </div>
                    {/* 가격 / 상태 */}
                    <span className="fs-[10px] leading-tight w-full text-center truncate">
                      {isBusy ? (
                        <span className="text-gray-400">{t('common.loading')}</span>
                      ) : item.owned ? (
                        <span className="text-emerald-400 font-semibold">{t('maskShop.styleOwned')}</span>
                      ) : needVerify ? (
                        <span className="text-rose-300 font-semibold">{t('maskShop.styleAdultVerify')}</span>
                      ) : (item.videoCount > 0 ? (item.singleMaskCost ?? 10) : item.maskCost) === 0 ? (
                        <span className="text-amber-300 font-bold">{t('maskShop.styleFree')}</span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-indigo-300 font-bold">
                          {/* 영상 있는 스타일은 단일가(최저가)부터 노출 */}
                          <MaskIcon /> {item.videoCount > 0 ? `${item.singleMaskCost ?? 10}~` : item.maskCost}
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* 의상 상세 모달 — 흥분/도발 영상 블러 미리보기 + 구매 */}
      {detailStyle && (
        <LayoutPortal>
        <div
          className="fs-scaled absolute inset-0 z-[80] bg-black/75 flex items-end"
          onClick={() => { if (purchasingStyleId !== detailStyle.styleId) setDetailStyle(null) }}
        >
          <div
            className="w-full max-h-full overflow-y-auto overscroll-contain rounded-t-3xl bg-gray-900 border-t border-gray-700 p-5"
            // FREE 티어 네이티브에서는 하단 AdMob 배너(~60px)가 시트를 덮으므로 그만큼 여백 추가
            style={{ paddingBottom: `calc(env(safe-area-inset-bottom) + ${20 + ((currentTier === 'FREE' && isAdMobAvailable()) ? 60 : 0)}px)` }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 헤더: 캐릭터 프로필 + 이름 + 의상명 */}
            <div className="flex items-center gap-2 mb-4">
              {detailStyle.characterProfileImage ? (
                <img src={detailStyle.characterProfileImage} alt="" draggable={false} className="sw-9 sh-9 rounded-full object-cover avatar-crop ring-1 ring-gray-700" />
              ) : (
                <div className="sw-9 sh-9 rounded-full bg-gray-800" />
              )}
              <div className="min-w-0">
                <p className="fs-[11px] text-gray-400 truncate">{detailStyle.characterName}</p>
                <p className="text-sm font-bold text-white truncate flex items-center gap-1.5">
                  {detailStyle.name}
                  {detailStyle.adultOnly && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-600/90 text-white fs-[9px] font-bold">19+</span>
                  )}
                </p>
              </div>
            </div>

            {/* 미리보기 — 흥분/도발 영상 2개 (미보유 시 블러) */}
            <div className="flex items-center justify-between mb-2">
              <p className="fs-[11px] text-gray-500">{t('maskShop.stylePreviewLabel')}</p>
              {detailStyle.videoCount > 0 && (
                <span className="fs-[11px] font-semibold text-indigo-300">
                  {t('maskShop.styleVideoCount', { count: detailStyle.videoCount })}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 mb-4">
              {/* SAFE(비로그인·미인증·SAFE ON)에서는 서버 미리보기(흥분/도발 영상 포함)를 쓰지 않고 대표 썸네일만 — safe=1 응답에 더한 렌더 방어선 */}
              {(!effectiveSafe && detailStyle.previewMedia?.length
                ? detailStyle.previewMedia
                : (detailStyle.thumbnailUrl ? [{ type: 'image', src: detailStyle.thumbnailUrl }] : [])
              ).slice(0, 2).map((m, idx) => (
                <div key={idx} className="relative rounded-xl overflow-hidden bg-gray-800" style={{ aspectRatio: '9 / 16' }}>
                  {m.type === 'video' ? (
                    <video
                      src={m.src}
                      className="absolute inset-0 w-full h-full object-cover"
                      muted
                      loop
                      autoPlay
                      playsInline
                      preload="metadata"
                    />
                  ) : (
                    <img
                      src={m.src}
                      alt=""
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  )}
                </div>
              ))}
            </div>

            {/* 이 의상에 연결된 상황극 카드 */}
            {detailStyle.linkedSituationCards?.length > 0 && (
              <div className="mb-4">
                <p className="fs-[11px] text-gray-500 mb-2">
                  {t('maskShop.linkedSituation', { defaultValue: '이 의상으로 즐기는 상황극' })}
                </p>
                <div className="flex flex-col gap-2">
                  {detailStyle.linkedSituationCards.map((card) => (
                    <div
                      key={card.id}
                      className="flex items-start gap-2.5 rounded-xl bg-gray-800/70 border border-gray-700 p-3"
                    >
                      <div className="sw-9 sh-9 rounded-lg bg-gray-900 flex items-center justify-center text-lg flex-shrink-0">
                        {card.emoji || '🎬'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="fs-[13px] font-semibold text-white truncate">{card.title}</p>
                          {card.safety === 'NSFW' && (
                            <span className="flex-shrink-0 px-1.5 py-0.5 rounded-full bg-rose-600/90 text-white fs-[9px] font-bold">19+</span>
                          )}
                        </div>
                        {card.summary && (
                          <p className="fs-[11px] text-gray-400 mt-0.5 leading-snug line-clamp-2">{card.summary}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="fs-[11px] text-gray-500 text-center mb-3">{t('maskShop.styleUnlockNote')}</p>

            {/* 구매 버튼 */}
            {detailStyle.owned ? (
              detailStyle.ownedVariant === 'single' && detailStyle.videoCount > 0 ? (
                <div className="w-full py-3 rounded-xl bg-gray-800 text-gray-400 fs-[12px] font-medium text-center leading-relaxed px-3">
                  {t('maskShop.styleOwnedSingle')}
                </div>
              ) : (
                <div className="w-full py-3.5 rounded-xl bg-gray-800 text-gray-500 text-sm font-bold text-center">
                  {t('maskShop.styleOwned')}
                </div>
              )
            ) : detailStyle.adultOnly && !user?.adultVerified ? (
              <button
                onClick={() => purchaseStyle(detailStyle, 'set')}
                className="w-full py-3.5 rounded-xl bg-indigo-600 text-white text-sm font-bold active:bg-indigo-500 transition-colors flex items-center justify-center gap-1.5"
                style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              >
                {t('maskShop.styleAdultVerify')}
              </button>
            ) : (
              <div className="flex flex-col gap-2">
                {/* 의상 구매권 — 마스크 대신 1장으로 세트 전체 (무료 의상엔 안 띄운다) */}
                {styleTickets > 0 && detailStyle.maskCost > 0 && (
                  <button
                    onClick={() => purchaseStyle(detailStyle, 'set', 'ticket')}
                    disabled={purchasingStyleId === detailStyle.styleId}
                    className="w-full py-3 rounded-xl bg-amber-500 text-gray-950 active:bg-amber-400 transition-colors disabled:opacity-50 flex flex-col items-center justify-center gap-0.5"
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    <span className="text-sm font-bold inline-flex items-center gap-1.5">
                      <StyleTicketIcon /> {t('maskShop.styleUseTicket')} · {t('maskShop.styleTicketOwned', { count: styleTickets })}
                    </span>
                    <span className="fs-[10px] text-gray-900/80">{t('maskShop.styleTicketDesc')}</span>
                  </button>
                )}
                {/* 세트 — 이미지 + 연계 영상 전체 */}
                <button
                  onClick={() => purchaseStyle(detailStyle, 'set')}
                  disabled={purchasingStyleId === detailStyle.styleId}
                  className="w-full py-3 rounded-xl bg-indigo-600 text-white active:bg-indigo-500 transition-colors disabled:opacity-50 flex flex-col items-center justify-center gap-0.5"
                  style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  {purchasingStyleId === detailStyle.styleId ? (
                    <span className="text-sm font-bold py-0.5">{t('common.loading')}</span>
                  ) : (
                    <>
                      <span className="text-sm font-bold inline-flex items-center gap-1.5">
                        {detailStyle.maskCost === 0 ? (
                          t('maskShop.styleFreeClaim')
                        ) : (
                          <>
                            <MaskIcon /> {detailStyle.maskCost} · {t('maskShop.stylePurchaseSet')}
                          </>
                        )}
                      </span>
                      {/* 세트 설명 */}
                      <span className="fs-[10px] text-indigo-200/90">{t('maskShop.styleSetDesc')}</span>
                    </>
                  )}
                </button>
                {/* 단일 — 표정 이미지만 (영상 개별 해금). 영상이 있는 스타일에서만 노출 */}
                {detailStyle.videoCount > 0 && (
                  <button
                    onClick={() => purchaseStyle(detailStyle, 'single')}
                    disabled={purchasingStyleId === detailStyle.styleId}
                    className="w-full py-3 rounded-xl bg-gray-800 text-gray-100 border border-gray-700 active:bg-gray-750 transition-colors disabled:opacity-50 flex flex-col items-center justify-center gap-0.5"
                    style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
                  >
                    <span className="text-sm font-bold inline-flex items-center gap-1.5">
                      {(detailStyle.singleMaskCost ?? 10) === 0 ? (
                        `${t('maskShop.styleFreeClaim')} · ${t('maskShop.stylePurchaseSingle')}`
                      ) : (
                        <>
                          <MaskIcon /> {detailStyle.singleMaskCost ?? 10} · {t('maskShop.stylePurchaseSingle')}
                        </>
                      )}
                    </span>
                    <span className="fs-[10px] text-gray-400">{t('maskShop.styleSingleDesc')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        </LayoutPortal>
      )}

      {/* 성인인증 보상: 랜덤 표정영상 지급 리빌 */}
      {videoReward && (
        <LayoutPortal>
        <div
          className="fs-scaled absolute inset-0 z-[90] bg-black/85 flex items-center justify-center p-6"
          onClick={() => setVideoReward(null)}
        >
          <div
            className="w-full rounded-3xl bg-gray-900 border border-gray-700 p-5 flex flex-col items-center"
            style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-bold text-rose-300 mb-1">{t('maskShop.videoRewardTitle')}</p>
            <p className="fs-[11px] text-gray-400 mb-3 text-center">{t('maskShop.videoRewardDesc')}</p>

            <div className="relative rounded-2xl overflow-hidden bg-gray-800 w-40 mb-3" style={{ aspectRatio: '9 / 16' }}>
              <video
                src={videoReward.videoFilePath}
                poster={videoReward.filePath}
                className="absolute inset-0 w-full h-full object-cover"
                muted
                loop
                autoPlay
                playsInline
                preload="metadata"
              />
            </div>

            <p className="text-sm font-bold text-white mb-4">{videoReward.characterName}</p>

            <button
              onClick={() => {
                const cid = videoReward.characterId
                setVideoReward(null)
                navigate(`/collection/${cid}`)
              }}
              className="w-full py-3.5 rounded-xl bg-rose-600 text-white text-sm font-bold active:bg-rose-500 transition-colors mb-2"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {t('maskShop.videoRewardView')}
            </button>
            <button
              onClick={() => setVideoReward(null)}
              className="w-full py-2 text-xs text-gray-500"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
            >
              {t('common.close')}
            </button>
          </div>
        </div>
        </LayoutPortal>
      )}

      {toast && (
        <div
          className="absolute left-1/2 -translate-x-1/2 px-4 py-2 rounded-md text-xs text-white shadow-lg z-50 max-w-[90%] text-center"
          style={{
            bottom: 'calc(env(safe-area-inset-bottom) + 24px)',
            background: toast.kind === 'success' ? 'rgba(16,185,129,0.92)' : 'rgba(239,68,68,0.92)',
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  )
}
