import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const saleSource = await source('src/lib/xmasBundle.js')
const sale = await import(`data:text/javascript;base64,${Buffer.from(saleSource).toString('base64')}`)
const hookSource = (await source('src/hooks/useXmasBundle.js')).split('export default function useXmasBundle')[1]
const tick = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() }
function harness(role = 'ADMIN', token = 'token-A') {
  const win = new EventTarget(), doc = new EventTarget(), timers = new Map()
  doc.hidden = false
  const slots = [], effects = [], requests = []
  let account = { token, user: { id: 'A', role } }, cursor, dirty, timerId = 0
  let now = Date.parse('2026-12-15T00:00:00+09:00')
  const changed = (prev, deps) => !prev || deps.some((value, index) => !Object.is(value, prev[index]))
  const useState = (initial) => {
    const index = cursor++
    if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial }
    return [slots[index].value, (update) => {
      slots[index].value = typeof update === 'function' ? update(slots[index].value) : update
      dirty = true
    }]
  }
  const useRef = (value) => slots[cursor++] ??= { current: value }
  const useCallback = (value, deps) => {
    const index = cursor++
    if (changed(slots[index]?.deps, deps)) slots[index] = { value, deps }
    return slots[index].value
  }
  const useEffect = (run, deps) => {
    const index = cursor++
    if (changed(slots[index]?.deps, deps)) effects.push(() => {
      slots[index]?.cleanup?.(); slots[index] = { deps, cleanup: run() }
    })
  }
  const store = (select) => select(account)
  store.getState = () => account
  const api = { get: (path) => {
    assert.equal(path, '/masks/bundle-status')
    return new Promise((resolve, reject) => requests.push({ resolve, reject }))
  } }
  const Hook = Function('useCallback', 'useEffect', 'useRef', 'useState', 'api', 'useStore', 'window', 'document',
    'Date', 'setTimeout', 'clearTimeout', ...Object.keys(sale), `return function useXmasBundle${hookSource}`)(
    useCallback, useEffect, useRef, useState, api, store, win, doc, { now: () => now },
    (callback) => { timers.set(++timerId, callback); return timerId }, (id) => timers.delete(id), ...Object.values(sale))
  const render = () => {
    let result
    do { dirty = false; cursor = 0; result = Hook(); effects.splice(0).forEach((run) => run()) } while (dirty)
    return result
  }
  return {
    render, requests,
    async respond(data) { requests.shift().resolve({ productId: sale.XMAS_BUNDLE_PRODUCT_ID, purchased: false, ...data }); await tick(); return render() },
    async fail() { requests.shift().reject(Error('offline')); await tick(); return render() },
    focus() { win.dispatchEvent(new Event('focus')); return render() },
    switchAccount() { account = { token: 'token-B', user: { id: 'B', role: 'USER' } }; return render() },
    endSale() { now = sale.XMAS_BUNDLE_END; return this.focus() },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()) },
  }
}

for (const [role, visible] of [['ADMIN', true], ['USER', false]]) {
  const h = harness(role)
  assert.equal(h.render().visible, false)
  assert.equal((await h.respond({ visible })).visible, visible)
  h.focus()
  assert.equal((await h.respond({ visible, purchased: true })).purchased, true)
  h.unmount()
}
const guest = harness('USER', null)
assert.equal(guest.render().visible, false); assert.equal(guest.requests.length, 0); guest.unmount()
for (const visible of [undefined, false, 'true', 1]) {
  const h = harness(); h.render()
  assert.equal((await h.respond({ visible })).visible, false); h.unmount()
}
const errors = harness(); errors.render()
assert.equal((await errors.fail()).visible, false)
errors.focus(); assert.equal((await errors.respond({ visible: true })).visible, true)
errors.focus(); assert.equal((await errors.fail()).visible, false); errors.unmount()
// Server-only rollout change: existing client refetches and follows the new value.
const rollout = harness('USER'); rollout.render()
assert.equal((await rollout.respond({ visible: false })).visible, false)
rollout.focus(); assert.equal((await rollout.respond({ visible: true })).visible, true)
rollout.focus(); assert.equal((await rollout.respond({ visible: false })).visible, false); rollout.unmount()
const switching = harness(); switching.render(); switching.switchAccount()
await switching.respond({ visible: true }) // Ignore account A's delayed reply.
assert.equal(switching.render().visible, false)
assert.equal((await switching.respond({ visible: false })).visible, false); switching.unmount()
const expired = harness(); expired.render(); await expired.respond({ visible: true })
assert.equal(expired.endSale().visible, false); expired.unmount()
const purchased = harness(); purchased.render(); await purchased.respond({ visible: true })
purchased.render().markPurchased(); purchased.render()
assert.equal((await purchased.respond({ visible: true, purchased: true })).purchased, true); purchased.unmount()
// Execute the card's actual render gate; its JSX is unchanged below this boundary.
const cardSource = (await source('src/components/XmasBundleCard.jsx')).split('export default function XmasBundleCard')[1]
const card = Function('useTranslation', 'useState', 'useEffect', `return function XmasBundleCard${cardSource.slice(0, cardSource.indexOf('\n  return ('))}\nreturn true\n}`)(() => ({ t: (key) => key }), () => [null, () => {}], () => {})
assert.equal(card({ bundle: { visible: true }, native: true }), true)
assert.equal(card({ bundle: { visible: true }, native: false }), null)
assert.equal(card({ bundle: { visible: false }, native: true }), null)
console.log('PASS actual bundle hook: admin/user/guest, strict visible flag, loading/failure, server-only rollout, stale account response, sale end')
