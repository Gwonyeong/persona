import useStore from '../store/useStore'

// Both balances are absolute server snapshots, including replayed purchase receipts.
export function applyMaskPurchaseResult(result, accountToken) {
  const store = useStore.getState()
  if (!accountToken || store.token !== accountToken) return false
  if (typeof result?.masks === 'number') store.setMasks(result.masks)
  if (typeof result?.styleTickets === 'number') store.setStyleTickets(result.styleTickets)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('mask-purchase-updated'))
  return true
}
