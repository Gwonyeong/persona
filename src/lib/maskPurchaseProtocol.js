export const MASK_ACCOUNT_BINDING_VERSION = 1

export function maskPurchaseAttemptBody(productId) {
  return { package: productId, accountBindingVersion: MASK_ACCOUNT_BINDING_VERSION }
}

export function isPurchaseUpdateRequired(error) {
  return error?.status === 426 &&
    (error?.data?.code === 'CLIENT_UPDATE_REQUIRED' || error?.data?.error === 'CLIENT_UPDATE_REQUIRED')
}
