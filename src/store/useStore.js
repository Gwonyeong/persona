import { create } from 'zustand'

const useStore = create((set) => ({
  user: null,
  token: localStorage.getItem('token') || null,
  masks: 0,
  // 잔액이 바뀔 때마다 +1 — 느리게 도착한 잔액 GET 이 그 사이 수령/사용 결과를 덮지 않게 하는 읽기 세대
  masksVersion: 0,
  styleTicketsVersion: 0,
  subscription: null, // { tier, status, expiresAt, autoRenewing }
  // 남은 무료 뽑기 수 (전 박스 합) — 하단 상점 버튼·홈 상점 바로가기·상점 가챠 탭 배지 공용
  gachaFreeRemaining: 0,
  setGachaFreeRemaining: (gachaFreeRemaining) => set({ gachaFreeRemaining }),
  // 받을 수 있는 패스 보상 수 — 하단 상점 버튼 보상 배지(= 패스 미수령 + 무료 뽑기)
  passUnclaimed: 0,
  setPassUnclaimed: (passUnclaimed) => set({ passUnclaimed }),
  setUser: (user) => set((s) => ({
    user,
    masks: user?.masks ?? 0,
    masksVersion: s.masksVersion + 1,
    styleTicketsVersion: s.styleTicketsVersion + 1,
    subscription: user?.subscription
      ? { ...user.subscription, tier: user.subscriptionTier || 'FREE' }
      : null,
  })),
  setToken: (token) => {
    localStorage.setItem('token', token)
    set({ token })
  },
  setMasks: (masks) => set((s) => ({ masks, masksVersion: s.masksVersion + 1 })),
  // 읽기 전에 masksVersion 을 잡아 두고, 응답 시점에 그대로일 때만 반영한다
  setMasksIfFresh: (masks, version) =>
    set((s) => (s.masksVersion === version ? { masks, masksVersion: s.masksVersion + 1 } : {})),
  // 의상 구매권 잔량 (구매 패스 보상). /auth/me 의 user.styleTickets 를 그대로 쓴다.
  setStyleTickets: (styleTickets) =>
    set((s) => ({ user: s.user ? { ...s.user, styleTickets } : s.user, styleTicketsVersion: s.styleTicketsVersion + 1 })),
  // Purchase and reconciliation responses update both balances atomically, only if
  // neither balance has changed since the request was sent.
  setPurchaseBalancesIfFresh: (result, context) => {
    let applied = false
    set((s) => {
      if (!context || s.token !== context.token || String(s.user?.id) !== context.userId ||
          s.masksVersion !== context.masksVersion || s.styleTicketsVersion !== context.styleTicketsVersion) return s
      applied = true
      return {
        ...(typeof result.masks === 'number' ? { masks: result.masks, masksVersion: s.masksVersion + 1 } : {}),
        ...(typeof result.styleTickets === 'number' ? {
          user: { ...s.user, styleTickets: result.styleTickets }, styleTicketsVersion: s.styleTicketsVersion + 1,
        } : {}),
      }
    })
    return applied
  },
  setSubscription: (subscription) => set({ subscription }),
  setSafetyMode: (safetyMode) =>
    set((s) => ({ user: s.user ? { ...s.user, safetyMode } : s.user })),
  setPushEnabled: (pushEnabled) =>
    set((s) => ({ user: s.user ? { ...s.user, pushEnabled } : s.user })),
  setChatFontSize: (chatFontSize) =>
    set((s) => ({
      user: s.user ? { ...s.user, onboardingState: { ...(s.user.onboardingState || {}), chatFontSize } } : s.user,
    })),
  setAdultVerified: (verified, verifiedAt = null) =>
    set((s) => ({
      user: s.user
        ? { ...s.user, adultVerified: verified, adultVerifiedAt: verifiedAt ?? s.user.adultVerifiedAt }
        : s.user,
    })),
  clearAuth: () => {
    localStorage.removeItem('token')
    // 로컬 dev 자동 로그인 — 로그아웃했으면 이 탭에서는 다시 자동 로그인하지 않는다 (프로덕션 빌드에선 제거됨)
    if (import.meta.env.DEV && import.meta.env.VITE_DEV_AUTO_LOGIN === 'true') sessionStorage.setItem('devAutoLoginOff', '1')
    set((s) => ({ user: null, token: null, masks: 0, masksVersion: s.masksVersion + 1, styleTicketsVersion: s.styleTicketsVersion + 1, subscription: null, gachaFreeRemaining: 0, passUnclaimed: 0 }))
  },
}))

export default useStore
