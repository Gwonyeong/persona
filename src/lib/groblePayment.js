import { api } from './api'
import { isNativeApp } from './webPayment'
import { applyMaskPurchaseResult, isCurrentPurchaseAccount } from './maskPurchaseResult'

// 웹 전용 — 그로블 결제창으로 마스크를 판다 (서버: routes/groble.js, lib/groblePay.js).
//
// Google Play 결제 정책상 앱(WebView) 안에서는 외부 결제를 노출하면 안 된다.
// 이 모듈의 모든 진입점은 isNativeApp() 이면 아무것도 하지 않는다.
//
// 결제창은 그로블 사이트라서 탭이 통째로 넘어갔다 돌아온다. 떠나기 전에 "결제하러 갔다"는 표시를
// sessionStorage 에 남기고, 돌아온 상점이 그 표시를 보고 서버에 지급 여부를 되묻는다(웹훅이 비동기).

const PENDING_KEY = 'pesona:groblePending'
const PENDING_TTL_MS = 30 * 60 * 1000
const GROBLE_HOSTS = ['groble.im', 'www.groble.im']

// 상점이 그로블 결제 버튼을 열지 여부. 실패하면 닫힌 것으로 본다.
export async function fetchGrobleEnabled() {
  if (isNativeApp()) return false
  try {
    const res = await api.get('/payments/groble/status')
    return Boolean(res?.enabled)
  } catch {
    return false
  }
}

function readPending() {
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null')
    if (!pending || typeof pending.at !== 'number' || Date.now() - pending.at > PENDING_TTL_MS) return null
    return pending
  } catch {
    return null
  }
}

function clearPending() {
  try { sessionStorage.removeItem(PENDING_KEY) } catch { /* 저장소를 못 쓰는 브라우저 */ }
}

// 결제창으로 이동한다. 금액·지급량은 서버와 그로블 상품이 정하고, 여기서는 상품 키만 보낸다.
export async function startGrobleCheckout(productId, userId) {
  if (isNativeApp()) throw new Error('NATIVE_APP_BLOCKED')
  const { url } = await api.post('/payments/groble/checkout', { productId })
  const target = new URL(url)
  // 서버 응답이라도 결제 사이트가 아닌 곳으로는 보내지 않는다.
  if (target.protocol !== 'https:' || !GROBLE_HOSTS.includes(target.hostname)) throw new Error('INVALID_CHECKOUT_URL')
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ userId: String(userId), at: Date.now() }))
  } catch { /* 표시를 못 남겨도 결제는 진행 — 잔액은 다음 화면 진입 때 서버 값으로 맞춰진다 */ }
  window.location.assign(target.toString())
}

// 결제창에서 돌아왔으면 지급을 확인해 잔액에 반영한다.
// 반환: 지급이 확인되면 { granted, firstPurchaseBonus }, 결제하러 간 적이 없거나 확인되지 않으면 null.
// 확인되지 않았다고 오류를 띄우지 않는다 — 결제창을 그냥 닫고 돌아온 경우와 구분할 수 없다.
export async function confirmGroblePurchase(context, { tries = 8, intervalMs = 3000, isCancelled = () => false } = {}) {
  if (isNativeApp() || !context) return null
  const pending = readPending()
  if (!pending || pending.userId !== context.userId) {
    if (pending) clearPending()
    return null
  }
  for (let attempt = 0; attempt < tries; attempt += 1) {
    if (isCancelled() || !isCurrentPurchaseAccount(context)) return null
    try {
      const res = await api.get(`/payments/groble/recent?since=${pending.at}`)
      if (res?.granted > 0) {
        clearPending()
        if (!await applyMaskPurchaseResult(res, context)) return null
        return { granted: res.granted, firstPurchaseBonus: res.firstPurchaseBonus }
      }
    } catch { /* 일시 오류 — 다음 시도에서 다시 묻는다 */ }
    if (attempt < tries - 1) await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  // 못 찾았으면 표시를 지운다. 늦게 도착한 지급은 다음 잔액 조회에서 그대로 보인다.
  clearPending()
  return null
}
