import { XMAS_BUNDLE_PRODUCT_ID } from './xmasBundle'
import { Capacitor } from '@capacitor/core'

const PRODUCT_IDS = ['masks_30', 'masks_100', 'masks_300', XMAS_BUNDLE_PRODUCT_ID]
const SUBSCRIPTION_IDS = ['light_plan']

let NativePurchases = null
let PURCHASE_TYPE = null
// MaskShop 컴포넌트가 페이지 이동으로 remount될 때마다 initBilling이 재호출되면
// @capgo/native-purchases의 BillingClient lifecycle이 꼬여 hang하는 이슈가 있어,
// 한 번 성공한 init 결과는 in-flight promise까지 모듈 레벨에 캐싱해 재호출 차단.
// 단 캐싱하는 건 "성공"뿐이다 — 실패까지 캐싱하면 앱을 껐다 켜기 전까지 결제가 영구히 막힌다.
// (2026-09-01: 결제창조차 못 연 유저가 1시간 동안 115번 버튼을 누른 사례)
let initPromise = null

// isBillingSupported()가 응답하지 않는 경우(Play 스토어 상태 이상 등)를 끊는다.
// 타임아웃 없이 두면 promise가 영원히 pending으로 남아 billingReady가 계속 false다.
const INIT_TIMEOUT_MS = 8000
// 네이티브 플러그인은 내부적으로 BillingClient 연결을 최대 약 10초 기다린다.
// JS 타임아웃 직후 곧바로 다시 호출하면 아직 정리 중인 첫 연결과 충돌할 수 있으므로,
// 첫 실패 뒤 정리 시간을 준 다음 한 번만 자동 재시도한다.
const INIT_MAX_ATTEMPTS = 2
const INIT_RETRY_DELAY_MS = 3000

// 마지막 init 실패 원인. 결제 시도 실패를 서버에 남길 때 함께 보낸다.
let lastInitFailure = null

export function getLastBillingFailure() {
  return lastInitFailure
}

// 결제창을 유저가 닫은(취소한) 에러인지 판정한다.
//
// @capgo/native-purchases 8.3.0 안드로이드는 Play 결제 결과가 OK 가 아니면 응답코드와 무관하게
// (USER_CANCELED · ITEM_ALREADY_OWNED · ERROR 전부) 코드 없이 "Purchase is not purchased" 로
// reject 한다. 그래서 기존의 'USER_CANCELED' 문자열 판정은 한 번도 맞지 않았고, 취소가 전부
// 결제 실패로 처리돼 단품 결제 취소 시 영어 원문 에러가 떴다 (PurchaseAttempt CANCELED 전 기간 0건,
// ERROR 가 시도의 19~33% — 2026-12-16 조사).
// 진짜 실패(카드 거절 등)는 Play 가 자체 오류 화면을 먼저 보여주므로, 코드 없는 이 문구는
// 취소로 취급한다. "이미 보유" 잠김은 Play API 로 확인해 해당 사례가 없었다.
// 9.x 는 err.code 로 실제 응답코드(USER_CANCELED 등)를 넘긴다 — 코드가 있으면 그걸 믿는다.
const AMBIGUOUS_NOT_PURCHASED = 'Purchase is not purchased'

export function isPurchaseCanceledError(err) {
  const msg = err?.message || ''
  const code = typeof err?.code === 'string' ? err.code : ''
  if (code === 'USER_CANCELED' || msg.includes('USER_CANCELED') || msg.includes('userCancelled')) return true
  return !code && msg.includes(AMBIGUOUS_NOT_PURCHASED)
}

// 취소가 확실한 경우와 위의 "코드 없는 애매한 문구"를 구분해 서버 기록(detail)에 남긴다.
// 플러그인을 9.x 로 올리면 AMBIGUOUS 가 사라지는지로 효과를 확인할 수 있다.
export function purchaseCancelDetail(err) {
  const msg = err?.message || ''
  return !err?.code && msg.includes(AMBIGUOUS_NOT_PURCHASED) ? 'AMBIGUOUS_NOT_PURCHASED' : null
}

export function isNativeBillingAvailable() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    promise.then(
      (v) => { clearTimeout(timer); resolve(v) },
      (e) => { clearTimeout(timer); reject(e) },
    )
  })
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function initBilling() {
  if (initPromise) return initPromise

  const attempt = (async () => {
    if (!isNativeBillingAvailable()) {
      lastInitFailure = 'NOT_NATIVE'
      return false
    }

    try {
      const module = await withTimeout(import('@capgo/native-purchases'), INIT_TIMEOUT_MS, 'billing import')
      NativePurchases = module.NativePurchases
      PURCHASE_TYPE = module.PURCHASE_TYPE

      let lastError = null
      for (let attemptNumber = 1; attemptNumber <= INIT_MAX_ATTEMPTS; attemptNumber += 1) {
        try {
          const { isBillingSupported } = await withTimeout(
            NativePurchases.isBillingSupported(),
            INIT_TIMEOUT_MS,
            'isBillingSupported',
          )
          if (isBillingSupported) return true
          lastError = new Error('NOT_SUPPORTED')
        } catch (e) {
          lastError = e
        }

        if (attemptNumber < INIT_MAX_ATTEMPTS) {
          console.warn(`Billing init attempt ${attemptNumber} failed; retrying`, lastError)
          await wait(INIT_RETRY_DELAY_MS)
        }
      }

      const detail = lastError?.message || lastError
      lastInitFailure = detail === 'NOT_SUPPORTED'
        ? 'NOT_SUPPORTED_AFTER_RETRY'
        : `INIT_ERROR_AFTER_RETRY: ${detail}`
      console.error('Billing init failed after retry:', lastError)
      return false
    } catch (e) {
      console.error('Billing init failed:', e)
      lastInitFailure = `INIT_ERROR: ${e?.message || e}`
      return false
    }
  })()

  // 실패는 캐싱하지 않는다 — 다음 호출이 처음부터 다시 시도할 수 있어야 한다.
  // (guard가 돌려주는 것과 같은 promise여야 하므로 initPromise 자체를 래퍼로 둔다)
  initPromise = attempt.then((ready) => {
    if (!ready) initPromise = null
    else lastInitFailure = null
    return ready
  })

  return initPromise
}

export async function getProducts() {
  if (!NativePurchases) return null

  try {
    const { products } = await NativePurchases.getProducts({
      productIdentifiers: PRODUCT_IDS,
      productType: PURCHASE_TYPE.INAPP,
    })
    return products
  } catch (e) {
    console.error('Get products failed:', e)
    return null
  }
}

export async function purchaseProduct(productId, appAccountToken) {
  if (!NativePurchases) throw new Error('Billing not available')
  if (!appAccountToken) throw new Error('Purchase account required')

  const result = await NativePurchases.purchaseProduct({
    productIdentifier: productId,
    productType: PURCHASE_TYPE.INAPP,
    appAccountToken,
    // Keep the receipt available until our server has verified its owner and grant.
    isConsumable: false,
    autoAcknowledgePurchases: false,
  })

  return result
}

export async function consumePurchase(purchaseToken) {
  if (!NativePurchases) return false

  try {
    await NativePurchases.consumePurchase({ purchaseToken })
    return true
  } catch (e) {
    console.error('Consume purchase failed:', e)
    return false
  }
}

export async function getPendingPurchases(appAccountToken) {
  if (!NativePurchases || !appAccountToken) return []

  try {
    const { purchases } = await NativePurchases.getPurchases({
      productType: PURCHASE_TYPE.INAPP,
      appAccountToken,
    })
    return purchases.filter((p) => p.appAccountToken === appAccountToken && ['PURCHASED', '1'].includes(p.purchaseState ?? ''))
  } catch (e) {
    console.error('Get pending purchases failed:', e)
    return []
  }
}

// === 구독 (Subscription) ===

export async function getSubscriptionProducts() {
  if (!NativePurchases) return null

  try {
    const { products } = await NativePurchases.getProducts({
      productIdentifiers: SUBSCRIPTION_IDS,
      productType: PURCHASE_TYPE.SUBS,
    })
    return products
  } catch (e) {
    console.error('Get subscription products failed:', e)
    return null
  }
}

export async function purchaseSubscription(productId, planIdentifier = 'light') {
  if (!NativePurchases) throw new Error('Billing not available')

  const result = await NativePurchases.purchaseProduct({
    productIdentifier: productId,
    planIdentifier,
    productType: PURCHASE_TYPE.SUBS,
    isConsumable: false,
  })

  return result
}

export async function getActiveSubscriptions() {
  if (!NativePurchases) return []

  try {
    const { purchases } = await NativePurchases.getPurchases({
      productType: PURCHASE_TYPE.SUBS,
    })
    return purchases
  } catch (e) {
    console.error('Get active subscriptions failed:', e)
    return []
  }
}
