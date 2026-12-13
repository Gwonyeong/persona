import useStore from '../store/useStore'
import { api } from './api'

export function captureMaskPurchaseContext() {
  const store = useStore.getState()
  if (!store.token || store.user?.id == null) return null
  return { token: store.token, userId: String(store.user.id), masksVersion: store.masksVersion, styleTicketsVersion: store.styleTicketsVersion }
}

export function isCurrentPurchaseAccount(context) {
  const store = useStore.getState()
  return !!context && !!store.token && store.token === context.token && String(store.user?.id) === context.userId
}

// A late receipt response must not resurrect balances already spent elsewhere.
// On conflict, read a new server snapshot and guard that read with the same versions.
export async function applyMaskPurchaseResult(result, context) {
  if (!isCurrentPurchaseAccount(context)) return false
  if (!useStore.getState().setPurchaseBalancesIfFresh(result, context)) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const freshContext = captureMaskPurchaseContext()
      if (!isCurrentPurchaseAccount(context)) return false
      try {
        const { user } = await api.get('/auth/me')
        if (!isCurrentPurchaseAccount(context)) return false
        if (String(user?.id) !== context.userId || typeof user?.masks !== 'number' || typeof user?.styleTickets !== 'number') break
        if (useStore.getState().setPurchaseBalancesIfFresh(user, freshContext)) break
      } catch { break } // Keep the latest local balances; never fall back to the old receipt.
    }
  }
  if (!isCurrentPurchaseAccount(context)) return false
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('mask-purchase-updated'))
  return true
}
