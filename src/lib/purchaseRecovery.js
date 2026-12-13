import { api } from './api'
import { applyMaskPurchaseResult, captureMaskPurchaseContext, isCurrentPurchaseAccount } from './maskPurchaseResult'
import { isNativeBillingAvailable, initBilling, getPendingPurchases, consumePurchase } from './billing'

// No auth tokens are stored. A receipt belongs to a stable Pesona user id and
// the server-issued obfuscated id carried by Google Play, including after reinstall.
const QUEUE_KEY = 'pesona.pendingPurchases'

function readQueue() {
  try {
    const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((entry) => entry?.productId && entry?.purchaseToken) : []
  } catch { return [] }
}

function writeQueue(entries) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(entries)); return true } catch { return false }
}

export function isPurchaseAccount(owner, context) {
  return !!context && String(owner?.userId) === context.userId &&
    typeof owner?.appAccountToken === 'string' && owner.appAccountToken.length > 0 && owner.appAccountToken.length <= 64
}

// Called immediately when Billing returns, even if the user has since signed out.
// Never infer a missing owner from whoever is currently logged in.
export function queueFailedPurchase(productId, purchaseToken, owner) {
  if (!productId || !purchaseToken) return false
  const entries = readQueue()
  const existing = entries.find((entry) => entry.purchaseToken === purchaseToken)
  const ownerUserId = owner?.userId != null ? String(owner.userId) : null
  if (existing?.ownerUserId && (existing.ownerUserId !== ownerUserId || existing.appAccountToken !== owner?.appAccountToken)) return false
  const entry = { productId, purchaseToken, ownerUserId, appAccountToken: owner?.appAccountToken || null, queuedAt: existing?.queuedAt || Date.now() }
  if (existing) Object.assign(existing, entry)
  else entries.push(entry)
  // Unresolved receipts, including other accounts' receipts, must never be evicted.
  return writeQueue(entries)
}

function dequeue(purchaseToken, owner) {
  writeQueue(readQueue().filter((entry) => !(entry.purchaseToken === purchaseToken && entry.ownerUserId === String(owner.userId) && entry.appAccountToken === owner.appAccountToken)))
}

export async function verifyOwnedMaskPurchase(productId, purchaseToken, owner, accountContext) {
  const queued = queueFailedPurchase(productId, purchaseToken, owner)
  if (!queued || !isPurchaseAccount(owner, accountContext) || !isCurrentPurchaseAccount(accountContext)) {
    throw new Error('PURCHASE_ACCOUNT_CHANGED')
  }
  // No await between the account check and api.post: api takes the current auth token.
  const balanceContext = captureMaskPurchaseContext()
  const result = await api.post('/masks/verify-purchase', { productId, purchaseToken })
  const applied = await applyMaskPurchaseResult(result, balanceContext)
  // A switched account cannot consume or delete the original account's receipt.
  if (isCurrentPurchaseAccount(accountContext)) {
    await consumePurchase(purchaseToken)
    // A confirmed grant can leave this queue even when the server consumed first.
    // Any still-unconsumed native receipt remains account-filtered.
    if (isCurrentPurchaseAccount(accountContext)) dequeue(purchaseToken, owner)
  }
  return { result, applied }
}

const running = new Map()

export async function recoverPendingPurchases() {
  const context = captureMaskPurchaseContext()
  if (!context || !isNativeBillingAvailable()) return { skipped: true }
  // A different login must not inherit the previous account's in-flight recovery.
  const key = `${context.userId}:${context.token}`
  if (running.has(key)) return running.get(key)
  const recovery = (async () => {
    if (!await initBilling() || !isCurrentPurchaseAccount(context)) return { skipped: true }
    const owner = await api.get('/masks/purchase-account')
    if (!isPurchaseAccount(owner, context) || !isCurrentPurchaseAccount(context)) return { skipped: true }
    const candidates = new Map()
    const entries = readQueue()
    for (const entry of entries) {
      if (entry.ownerUserId === context.userId && entry.appAccountToken === owner.appAccountToken) {
        candidates.set(entry.purchaseToken, entry.productId)
      }
    }
    const pending = await getPendingPurchases(owner.appAccountToken)
    if (!isCurrentPurchaseAccount(context)) return { skipped: true }
    for (const purchase of pending) {
      // Check again in JS, even though the native query is account-filtered.
      if (purchase.appAccountToken !== owner.appAccountToken) continue
      const productId = purchase.productIdentifier || purchase.productId
      const purchaseToken = purchase.purchaseToken
      const previous = entries.find((entry) => entry.purchaseToken === purchaseToken)
      if (previous?.ownerUserId && (previous.ownerUserId !== context.userId || previous.appAccountToken !== owner.appAccountToken)) continue
      if (productId?.startsWith('masks_') && purchaseToken) candidates.set(purchaseToken, productId)
    }
    let recovered = 0
    let retained = 0
    for (const [purchaseToken, productId] of candidates) {
      if (!isCurrentPurchaseAccount(context)) break
      try {
        const { result } = await verifyOwnedMaskPurchase(productId, purchaseToken, owner, context)
        if (!result.alreadyProcessed) recovered += 1
      } catch {
        // 4xx can mean wrong/unknown owner, not permission to consume. Preserve
        // every failed receipt for the rightful account or manual resolution.
        retained += 1
      }
    }
    return { recovered, retained }
  })()
  running.set(key, recovery)
  try { return await recovery } finally { running.delete(key) }
}
