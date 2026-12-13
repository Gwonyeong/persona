import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')
const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const storage = new Map()
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
const promo = await import(moduleUrl(await source('src/lib/xmasHomePromo.js')))
for (const [width, rootHeight, top, bottom, ad] of [
  [480, 640, 28, 34, 0], [480, 700, 28, 34, 0], [480, 800, 28, 34, 0], [480, 900, 28, 34, 0],
  [320, 568, 24, 24, 0], [320, 568, 24, 24, 60],
  [480, 702, 28, 34, 0], [480, 762, 28, 34, 0], [480, 862, 28, 34, 0], [480, 962, 28, 34, 0],
]) {
  const slotWidth = width - (width < 360 ? 16 : 24)
  const slotHeight = rootHeight - top - Math.max(bottom, ad) - 16 - 52 - 240
  const art = promo.xmasPromoArtworkSize(slotWidth, slotHeight)
  assert.ok(art.width <= slotWidth + 0.001)
  assert.ok(art.width / 941 * 720 <= slotHeight + 0.001)
  assert.ok(Math.abs(art.width / art.height - 941 / 1672) < 0.0001)
}
const localeKeys = []
for (const lang of ['ko', 'en', 'ja']) {
  const translations = JSON.parse(await source(`public/locales/${lang}/translation.json`))
  localeKeys.push(Object.keys(translations.xmasHomePromo).sort())
  assert.match(translations.xmasHomePromo.composition, /{{masks}}/)
  assert.match(translations.xmasHomePromo.composition, /{{tickets}}/)
  if (lang === 'ja') assert.match(translations.xmasHomePromo.compositionLabel, /マスク/)
}
assert.deepEqual(localeKeys[0], localeKeys[1]); assert.deepEqual(localeKeys[0], localeKeys[2])
console.log('PASS v3 artwork safe area, original aspect ratio, short/tall/ad-inset geometry, locale keys/accessibility label')
const dialogCode = await source('src/components/XmasHomePromo.jsx')
const dialogStart = dialogCode.indexOf('export function XmasHomePromoDialog')
const dialogLogic = dialogCode.slice(dialogStart, dialogCode.indexOf('\n  return (', dialogStart)).replace('export function', 'function')
function dialogGeometry(height, bodyHeight) {
  let shown = 0, closed = 0, index = 0
  const effects = [], listeners = new Map()
  const main = { style: { overflow: 'auto' }, inert: false }
  const body = { offsetHeight: bodyHeight }
  const image = { style: {} }
  const refs = [{ clientHeight: height }, { focus() {} }, { clientWidth: 304, get clientHeight() { return Math.max(0, height - 52 - body.offsetHeight) } }, image, body]
  const doc = { activeElement: null, querySelector: () => main, fonts: { ready: Promise.resolve() } }
  const win = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name) => listeners.delete(name) }
  const Dialog = Function('useTranslation', 'useRef', 'useLayoutEffect', 'useBackHandler', 'xmasPromoArtworkSize', 'window', 'document', 'ResizeObserver',
    `${dialogLogic}\n}\nreturn XmasHomePromoDialog`)(() => ({ t: (key) => key }), () => ({ current: refs[index++] }), (effect) => effects.push(effect), () => {}, promo.xmasPromoArtworkSize, win, doc, undefined)
  Dialog({ onClose: () => { closed += 1 }, onShown: () => { shown += 1; return true }, onShop: () => {} })
  const cleanup = effects[0]()
  return { counts: () => ({ shown, closed }), image, main,
    enlarge(value) { body.offsetHeight = value; listeners.get('resize')?.() }, cleanup }
}
const normalGeometry = dialogGeometry(504, 240)
assert.deepEqual(normalGeometry.counts(), { shown: 1, closed: 0 })
assert.ok(parseFloat(normalGeometry.image.style.width) <= 212 / 720 * 941)
normalGeometry.enlarge(350)
assert.ok(parseFloat(normalGeometry.image.style.width) <= 102 / 720 * 941)
normalGeometry.enlarge(500)
assert.deepEqual(normalGeometry.counts(), { shown: 1, closed: 1 })
normalGeometry.cleanup(); assert.equal(normalGeometry.main.inert, false)
const impossibleGeometry = dialogGeometry(292, 240)
assert.deepEqual(impossibleGeometry.counts(), { shown: 0, closed: 1 })
console.log('PASS actual dialog geometry effect: enlarged copy shrinks art, impossible content closes before exposure, cleanup restores main')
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

// Execute the actual controller, replacing only its JSX return and external boundaries.
const controllerSource = (await source('src/components/XmasHomePromo.jsx'))
  .split('export default function XmasHomePromo')[1]
  .replace('return <XmasHomePromoDialog onClose={close} onShop={openShop} onShown={shown} />', 'return { onClose: close, onShop: openShop, onShown: shown }')
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done }); return { promise, resolve } }
function controllerHarness({ restoring = false, bundleVisible = true } = {}) {
  const target = new EventTarget()
  const visibility = new EventTarget()
  visibility.hidden = false
  globalThis.window = target
  globalThis.document = visibility
  storage.clear()
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
  let time = 0, cursor = 0, pauseCount = 0, released = 0, timerId = 0
  let account = { token: 'token-A', user: restoring ? null : { id: 'A', onboardingState: { welcomeSheet: true } } }
  let bundle = { visible: bundleVisible, loading: true, error: false, purchased: false }
  let location = { key: 'home' }, blocked = false
  const decode = deferred()
  let pause = null
  const timers = new Map(), slots = [], layouts = [], effects = []
  const changed = (old, deps) => !old || deps.some((value, index) => !Object.is(value, old[index]))
  const useRef = (value) => slots[cursor++] ??= { current: value }
  const useState = (value) => {
    const index = cursor++
    slots[index] ??= { value }
    return [slots[index].value, (update) => { slots[index].value = typeof update === 'function' ? update(slots[index].value) : update }]
  }
  const useCallback = (value, deps) => {
    const index = cursor++
    if (changed(slots[index]?.deps, deps)) slots[index] = { value, deps }
    return slots[index].value
  }
  const effect = (queue) => (run, deps) => {
    const index = cursor++
    if (!changed(slots[index]?.deps, deps)) return
    queue.push(() => { slots[index]?.cleanup?.(); slots[index] = { deps, cleanup: run() } })
  }
  const store = () => account
  store.getState = () => account
  const beginHomePromo = async () => {
    pauseCount += 1
    if (pause) await pause.promise
    let done = false
    return () => { if (!done) { done = true; released += 1 } }
  }
  const Controller = Function('useCallback', 'useEffect', 'useLayoutEffect', 'useRef', 'useState', 'useStore',
    'useXmasBundle', 'useNavigate', 'useOutletContext', 'useLocation', 'Image', ...Object.keys(promo),
    `return function XmasHomePromo${controllerSource}`)(
    useCallback, effect(effects), effect(layouts), useRef, useState, store, () => bundle, () => () => {},
    () => ({ beginHomePromo }), () => location, class { decode() { return decode.promise } },
    ...Object.entries(promo).map(([name, value]) => name === 'reserveXmasPromoEntry'
      ? (options) => value({ ...options, target, visibilityTarget: visibility, now: () => time,
        schedule: (callback) => { timers.set(++timerId, callback); return timerId }, unschedule: (id) => timers.delete(id) }) : value),
  )
  return {
    render() { cursor = 0; const dialog = Controller({ blocked }); layouts.splice(0).forEach((run) => run()); effects.splice(0).forEach((run) => run()); return dialog },
    ready() { bundle = { ...bundle, loading: false, error: false } },
    emit: (name) => target.dispatchEvent(new Event(name)),
    decode: () => decode.resolve(),
    waitBanner() { pause = deferred(); return () => pause.resolve() },
    expire() { time = promo.XMAS_PROMO_PREPARE_MS; [...timers.values()].forEach((callback) => callback()) },
    changeAccount() { account = { ...account, token: 'token-B', user: { ...account.user, id: 'B' } } },
    restore(welcomeSheet = true) { account = { ...account, user: { id: 'A', onboardingState: { welcomeSheet } } } },
    switchUserOnly() { account = { ...account, user: { ...account.user, id: 'B' } } },
    leave() { location = { key: 'other-route' } },
    block() { blocked = true },
    hide() { visibility.hidden = true; visibility.dispatchEvent(new Event('visibilitychange')) },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()) },
    counts: () => ({ pauseCount, released, seen: storage.size }),
  }
}
const tick = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() }
// Cold start restores the persisted token before /auth/me supplies its first user.
const restored = controllerHarness({ restoring: true }); restored.render(); restored.restore(); restored.ready(); restored.decode(); restored.render(); await tick()
const restoredDialog = restored.render(); assert.ok(restoredDialog, 'same-token initial auth restore must remain eligible')
assert.equal(restoredDialog.onShown(), true)
assert.deepEqual(restored.counts(), { pauseCount: 1, released: 0, seen: 1 }); restored.unmount()
for (const cancel of ['input', 'expire']) {
  const h = controllerHarness({ restoring: true }); h.render()
  if (cancel === 'input') h.emit('input'); else h.expire()
  h.restore(); h.ready(); h.decode(); h.render(); await tick()
  assert.equal(h.render(), null)
  assert.deepEqual(h.counts(), { pauseCount: 0, released: 0, seen: 0 }); h.unmount()
}
for (const switchAccount of ['changeAccount', 'switchUserOnly']) {
  const h = controllerHarness({ restoring: true }); h.render(); h.restore(); h.render(); h[switchAccount](); h.render()
  h.ready(); h.decode(); h.render(); await tick()
  assert.equal(h.render(), null)
  assert.deepEqual(h.counts(), { pauseCount: 0, released: 0, seen: 0 }); h.unmount()
}
const welcomeRestore = controllerHarness({ restoring: true }); welcomeRestore.render(); welcomeRestore.restore(false); welcomeRestore.render()
welcomeRestore.restore(true); welcomeRestore.ready(); welcomeRestore.decode(); welcomeRestore.render(); await tick()
assert.equal(welcomeRestore.render(), null)
assert.deepEqual(welcomeRestore.counts(), { pauseCount: 0, released: 0, seen: 0 }); welcomeRestore.unmount()
console.log('PASS cold start: initial same-token user binding, prior input/timeout stay cancelled, real account switches cancel, welcome priority')
const denied = controllerHarness({ bundleVisible: false }); denied.render(); denied.ready(); denied.decode(); denied.render(); await tick()
assert.equal(denied.render(), null)
assert.deepEqual(denied.counts(), { pauseCount: 0, released: 0, seen: 0 }); denied.unmount()
console.log('PASS server-hidden bundle never opens promo, pauses banner, or records exposure')
for (const event of ['pointerdown', 'touchstart', 'keydown', 'input', 'scroll', 'wheel', 'focusin', 'blur', 'pagehide']) {
  const h = controllerHarness(); h.render(); h.emit(event); h.ready(); h.decode(); h.render(); await tick()
  assert.equal(h.render(), null)
  // A later focus/visibility refetch succeeds, but cannot reserve this entry again.
  h.ready(); h.render(); await tick()
  assert.deepEqual(h.counts(), { pauseCount: 0, released: 0, seen: 0 }); h.unmount()
}
for (const cancel of ['expire', 'leave', 'block', 'hide', 'changeAccount', 'unmount']) {
  const h = controllerHarness(); h.render(); h.ready(); h.render(); h[cancel]();
  if (cancel !== 'unmount') h.render()
  h.decode(); await tick()
  assert.deepEqual(h.counts(), { pauseCount: 0, released: 0, seen: 0 }); h.unmount()
}
// Cancellation while the native hide is in flight releases its eventual lease, without showing or recording.
const inflight = controllerHarness(); inflight.render(); inflight.ready(); const finishHide = inflight.waitBanner()
inflight.render(); inflight.decode(); await tick(); assert.equal(inflight.counts().pauseCount, 1)
inflight.emit('pointerdown'); finishHide(); await tick(); assert.equal(inflight.render(), null)
assert.deepEqual(inflight.counts(), { pauseCount: 1, released: 1, seen: 0 }); inflight.unmount()
// Input between scheduling the presentation and its layout effect must not mark the day as seen.
const beforePaint = controllerHarness(); beforePaint.render(); beforePaint.ready(); beforePaint.render(); beforePaint.decode(); await tick()
const staleDialog = beforePaint.render(); assert.ok(staleDialog); beforePaint.emit('input')
assert.equal(staleDialog.onShown(), false); assert.equal(beforePaint.render(), null)
assert.deepEqual(beforePaint.counts(), { pauseCount: 1, released: 1, seen: 0 }); beforePaint.unmount()
// A fresh entry remains eligible; after actual exposure, ordinary modal input must not close it.
const fresh = controllerHarness(); fresh.render(); fresh.ready(); fresh.render(); fresh.decode(); await tick()
const dialog = fresh.render(); assert.ok(dialog); assert.equal(dialog.onShown(), true)
assert.equal(dialog.onShown(), true) // StrictMode layout replay
fresh.emit('keydown'); assert.ok(fresh.render()); dialog.onClose()
assert.deepEqual(fresh.counts(), { pauseCount: 1, released: 1, seen: 1 }); fresh.unmount()
console.log('PASS actual controller: late status/decode + interaction, timeout, route/account change, unmount, native lease cleanup, fresh entry')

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
