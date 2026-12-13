import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')
const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const storage = new Map()
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
const promo = await import(moduleUrl(await source('src/lib/xmasHomePromo.js')))
assert.equal(promo.xmasPromoDay(Date.parse('2026-12-14T14:59:59Z')), '2026-12-14')
assert.equal(promo.xmasPromoDay(Date.parse('2026-12-14T15:00:00Z')), '2026-12-15')
assert.equal(promo.hasSeenXmasPromo('A', '2026-12-14'), false)
assert.equal(promo.recordXmasPromo('A', '2026-12-14'), true)
assert.equal(promo.hasSeenXmasPromo('A', '2026-12-14'), true)
assert.equal(promo.hasSeenXmasPromo('B', '2026-12-14'), false)
assert.equal(promo.hasSeenXmasPromo('A', '2026-12-15'), false)
globalThis.localStorage = { getItem: () => { throw Error('blocked') }, setItem: () => { throw Error('blocked') } }
assert.equal(promo.hasSeenXmasPromo('A'), true)
assert.equal(promo.recordXmasPromo('A'), false)
console.log('PASS KST midnight, account separation, same-day suppression, next day, unavailable storage')

const effects = []
globalThis.__promoEffects = effects
const reactUrl = moduleUrl('export const useEffect=(effect)=>globalThis.__promoEffects.push(effect);export const useRef=(value)=>({current:value})')
const back = await import(moduleUrl((await source('src/hooks/useBackHandler.js')).replace("from 'react'", `from '${reactUrl}'`)))
const listeners = new Set()
let pushes = 0
let backs = 0
let closes = 0
globalThis.window = {
  history: { state: {}, pushState(state) { this.state = state; pushes += 1 }, back() { this.state = {}; backs += 1; for (const listener of listeners) listener() } },
  addEventListener: (name, listener) => listeners.add(listener),
  removeEventListener: (name, listener) => listeners.delete(listener),
}
back.default(true, () => { closes += 1 })
const strictCleanup = effects.pop()()
strictCleanup()
await Promise.resolve()
assert.equal(pushes, 0)
back.default(true, () => { closes += 1 })
let cleanup = effects.pop()()
await Promise.resolve()
assert.equal(pushes, 1)
cleanup()
assert.equal(backs, 1)
assert.equal(closes, 0)
back.default(true, () => { closes += 1 })
cleanup = effects.pop()()
await Promise.resolve()
window.history.back()
assert.equal(closes, 1)
cleanup()
back.default(true, () => { closes += 1 })
cleanup = effects.pop()()
await Promise.resolve()
window.history.state = { route: '/mask-shop?tab=shop' }
cleanup()
assert.equal(backs, 2)
console.log('PASS StrictMode back-handler replay, X cleanup, Android back, CTA replace')

const layoutSource = await source('src/pages/user/UserLayout.jsx')
const beginStart = layoutSource.indexOf('  const beginHomePromo =')
const beginEnd = layoutSource.indexOf('  const isChatPage', beginStart)
let activePromos = 0
const awaitingPause = []
const beginPromo = Function('useCallback', 'setHomePromoCount', 'pauseBannerAds', layoutSource.slice(beginStart, beginEnd) + '\nreturn beginHomePromo')(
  (callback) => callback,
  (update) => { activePromos = update(activePromos) },
  () => new Promise((resolve) => { awaitingPause.push(resolve) }),
)
const firstPause = beginPromo()
const secondPause = beginPromo()
assert.equal(activePromos, 2)
awaitingPause[0](() => {})
const finishFirst = await firstPause
finishFirst()
assert.equal(activePromos, 1)
awaitingPause[1](() => {})
const finishSecond = await secondPause
finishSecond()
finishFirst()
finishSecond()
assert.equal(activePromos, 0)
console.log('PASS overlapping account preparations cannot resume the banner before the last modal closes')

let releaseShow
let showCount = 0
let removeCount = 0
let failRemoval = false
globalThis.__promoAdMob = {
  initialize: async () => {}, addListener: () => {},
  showBanner: async () => { showCount += 1; await new Promise((resolve) => { releaseShow = resolve }) },
  removeBanner: async () => { removeCount += 1; if (failRemoval) throw Error('native remove failed') },
}
globalThis.document = { documentElement: { style: { setProperty: () => {} } } }
const capacitorUrl = moduleUrl('export const Capacitor={isNativePlatform:()=>true,getPlatform:()=>"android"}')
const nativeUrl = moduleUrl('export const AdMob=globalThis.__promoAdMob;export const BannerAdPosition={BOTTOM_CENTER:0};export const BannerAdSize={ADAPTIVE_BANNER:0};export const BannerAdPluginEvents={SizeChanged:0,FailedToLoad:1}')
const ads = await import(moduleUrl((await source('src/lib/admob.js')).replace("from '@capacitor/core'", `from '${capacitorUrl}'`).replace("import('@capacitor-community/admob')", `import('${nativeUrl}')`).replaceAll('import.meta.env', '({})')))
const showing = ads.showBannerAd()
while (!releaseShow) await new Promise((resolve) => setTimeout(resolve, 0))
let pauseResolved = false
const pausing = ads.pauseBannerAds().then((release) => { pauseResolved = true; return release })
await Promise.resolve()
assert.equal(pauseResolved, false)
releaseShow()
await showing
const releaseBanner = await pausing
assert.ok(removeCount >= 1)
assert.equal(await ads.showBannerAd(), false)
assert.equal(showCount, 1)
releaseBanner()
releaseBanner()
releaseShow = null
const resumed = ads.showBannerAd()
while (!releaseShow) await new Promise((resolve) => setTimeout(resolve, 0))
releaseShow()
await resumed
assert.equal(showCount, 2)
failRemoval = true
const previousError = console.error
console.error = () => {}
await assert.rejects(ads.pauseBannerAds(), /BANNER_REMOVE_FAILED/)
console.error = previousError
console.log('PASS in-flight native banner suppression, confirmed removal, idempotent release, restore, failed-hide protection')
