// Run with: node scripts/check-mask-purchase-safety.mjs
// Executes the production store/helpers with mocked API/Billing; never charges or uses a DB.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const root = new URL('../', import.meta.url)
const source = async (path) => readFile(new URL(path, root), 'utf8')
const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const storage = new Map()
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }
const storeUrl = moduleUrl((await source('src/store/useStore.js')).replace("from 'zustand'", `from '${import.meta.resolve('zustand')}'`).replace('import.meta.env.DEV', 'false'))
const { default: store } = await import(storeUrl)
const api = { get: async () => { throw Error('Unexpected GET') }, post: async () => { throw Error('Unexpected POST') } }
globalThis.__purchaseSafetyApi = api
const apiUrl = moduleUrl('export const api = globalThis.__purchaseSafetyApi')
const resultUrl = moduleUrl((await source('src/lib/maskPurchaseResult.js')).replace("from '../store/useStore'", `from '${storeUrl}'`).replace("from './api'", `from '${apiUrl}'`))
const { captureMaskPurchaseContext: capture, applyMaskPurchaseResult: apply, isCurrentPurchaseAccount: current } = await import(resultUrl)
const reset = (id = 'A', token = 'token-a') => { store.getState().setToken(token); store.getState().setUser({ id, masks: 100, styleTickets: 0 }) }
reset()
let context = capture()
assert.equal(await apply({ masks: 350, styleTickets: 2 }, context), true)
assert.equal(store.getState().masks, 350)
assert.equal(store.getState().user.styleTickets, 2)
context = capture()
await apply({ masks: 0, styleTickets: 0, alreadyProcessed: true }, context)
assert.equal(store.getState().masks, 0)
assert.equal(store.getState().user.styleTickets, 0)
// Reproduce review P2: an outfit is spent while a receipt response is delayed.
reset(); context = capture()
store.getState().setMasks(200); store.getState().setStyleTickets(1)
let reads = 0
let releaseRead
api.get = async (path) => { assert.equal(path, '/auth/me'); reads++; return new Promise((resolve) => { releaseRead = resolve }) }
const pending = apply({ masks: 350, styleTickets: 2 }, context)
assert.equal(store.getState().masks, 200)
assert.equal(store.getState().user.styleTickets, 1)
releaseRead({ user: { id: 'A', masks: 200, styleTickets: 1 } })
await pending
assert.equal(reads, 1)
assert.equal(store.getState().masks, 200)
assert.equal(store.getState().user.styleTickets, 1)
// A ticket-only mutation also invalidates an old pair of balances.
context = capture(); store.getState().setStyleTickets(0)
api.get = async () => ({ user: { id: 'A', masks: 200, styleTickets: 0 } })
await apply({ masks: 350, styleTickets: 2 }, context)
assert.equal(store.getState().user.styleTickets, 0)
// A second mutation during the refresh invalidates that refresh too.
context = capture(); store.getState().setMasks(190)
reads = 0
api.get = async () => {
 reads++
 if (reads === 1) { store.getState().setMasks(180); store.getState().setStyleTickets(0); return { user: { id: 'A', masks: 190, styleTickets: 1 } } }
 return { user: { id: 'A', masks: 180, styleTickets: 0 } }
}
await apply({ masks: 350, styleTickets: 2 }, context)
assert.equal(reads, 2)
assert.equal(store.getState().masks, 180)
assert.equal(store.getState().user.styleTickets, 0)
// A failed refresh must retain newer local values, never the old receipt values.
context = capture(); store.getState().setStyleTickets(0)
api.get = async () => { throw Error('offline') }
await apply({ masks: 350, styleTickets: 2 }, context)
assert.equal(store.getState().masks, 180)
assert.equal(store.getState().user.styleTickets, 0)
context = capture(); reset('B', 'token-b')
assert.equal(current(context), false)
assert.equal(await apply({ masks: 999, styleTickets: 999 }, context), false)
assert.equal(store.getState().masks, 100)
console.log('PASS balance snapshots: zero/replay, late receipt, ticket-only change, refresh conflict/failure, cross-account')
const saleSource = await source('src/lib/xmasBundle.js')
const sale = await import(moduleUrl(saleSource))
assert.equal(sale.isXmasBundleVisible(Date.parse('2026-12-13T12:00:00+09:00')), true)
assert.equal(sale.isXmasBundleVisible(sale.XMAS_BUNDLE_END - 1), true)
assert.equal(sale.isXmasBundleVisible(sale.XMAS_BUNDLE_END), false)
assert.equal(sale.isXmasBundleVisible(Date.parse('2027-01-01T00:00:00+09:00')), false)
assert.equal(sale.isXmasBundleVisible(NaN), false)
const scheduled = await import(moduleUrl(saleSource.replace('import.meta.env?.VITE_XMAS_BUNDLE_START_AT', "'2026-12-20T00:00:00+09:00'")))
assert.equal(scheduled.isXmasBundleVisible(scheduled.XMAS_BUNDLE_START - 1), false)
assert.equal(scheduled.isXmasBundleVisible(scheduled.XMAS_BUNDLE_START), true)
assert.equal(scheduled.isXmasBundleVisible(scheduled.XMAS_BUNDLE_END), false)
const invalidSale = await import(moduleUrl(saleSource.replace('import.meta.env?.VITE_XMAS_BUNDLE_START_AT', "'invalid'")))
assert.equal(invalidSale.isXmasBundleVisible(Date.parse('2026-12-21')), false)
console.log('PASS sale boundaries: deployment immediately, KST end, optional scheduled start, invalid config')
const protocol = await import(moduleUrl(await source('src/lib/maskPurchaseProtocol.js')))
assert.deepEqual(protocol.maskPurchaseAttemptBody('masks_30'), { package: 'masks_30', accountBindingVersion: 1 })
assert.equal(protocol.isPurchaseUpdateRequired({ status: 426, data: { code: 'CLIENT_UPDATE_REQUIRED' } }), true)
assert.equal(protocol.isPurchaseUpdateRequired({ status: 500, data: { code: 'CLIENT_UPDATE_REQUIRED' } }), false)
assert.equal(protocol.isPurchaseUpdateRequired({ status: 426, data: { code: 'OTHER' } }), false)

const billingState = { pending: [], consumed: [], queries: [], init: async () => true }
globalThis.__purchaseSafetyBilling = billingState
const billingStubUrl = moduleUrl(`
const state=globalThis.__purchaseSafetyBilling
export const isNativeBillingAvailable=()=>true
export const initBilling=()=>state.init()
export const getPendingPurchases=async(id)=>{state.queries.push(id);return state.pending}
export const consumePurchase=async(token)=>{state.consumed.push(token);return true}
`)
const recoveryUrl = moduleUrl((await source('src/lib/purchaseRecovery.js')).replace("from './api'", `from '${apiUrl}'`).replace("from './maskPurchaseResult'", `from '${resultUrl}'`).replace("from './billing'", `from '${billingStubUrl}'`))
const recovery = await import(recoveryUrl)
const ownerA={userId:'A',appAccountToken:'hashed-account-a'},ownerB={userId:'B',appAccountToken:'hashed-account-b'}
const queueKey='pesona.pendingPurchases'
const queue=()=>JSON.parse(storage.get(queueKey)||'[]')
const clearRecovery=()=>{storage.delete(queueKey);billingState.pending=[];billingState.consumed=[];billingState.queries=[];billingState.init=async()=>true}
let verifies=[]
api.get=async(path)=>{assert.equal(path,'/masks/purchase-account');return store.getState().user.id==='A'?ownerA:ownerB}
api.post=async(path,body)=>{assert.equal(path,'/masks/verify-purchase');verifies.push({user:store.getState().user.id,...body});return {masks:350,styleTickets:2}}
clearRecovery();reset()
recovery.queueFailedPurchase('masks_xmas_bundle','a-receipt',ownerA)
recovery.queueFailedPurchase('masks_xmas_bundle','legacy-unknown')
const original=JSON.stringify(queue())
reset('B','token-b')
billingState.pending=[{productIdentifier:'masks_xmas_bundle',purchaseToken:'a-play',appAccountToken:ownerA.appAccountToken},{productIdentifier:'masks_xmas_bundle',purchaseToken:'legacy-play'}]
await recovery.recoverPendingPurchases()
assert.equal(verifies.length,0);assert.equal(billingState.consumed.length,0);assert.equal(JSON.stringify(queue()),original)
// The same user can recover after a token refresh; owner is a user id, never a JWT.
reset('A','token-a-refreshed');billingState.pending=[]
await recovery.recoverPendingPurchases()
assert.equal(verifies.length,1);assert.equal(verifies[0].user,'A');assert.equal(billingState.consumed.length,1)
assert.deepEqual(queue().map(x=>x.purchaseToken),['legacy-unknown'])
// Reinstall: only native receipts tagged for the signed-in account can be recovered.
clearRecovery();verifies=[];reset()
billingState.pending=[{productIdentifier:'masks_xmas_bundle',purchaseToken:'reinstalled-a',appAccountToken:ownerA.appAccountToken},{productIdentifier:'masks_xmas_bundle',purchaseToken:'reinstalled-b',appAccountToken:ownerB.appAccountToken},{productIdentifier:'masks_xmas_bundle',purchaseToken:'old-untagged'}]
await recovery.recoverPendingPurchases()
assert.deepEqual(verifies.map(x=>x.purchaseToken),['reinstalled-a'])
assert.deepEqual(billingState.queries,[ownerA.appAccountToken])
// A switches to B during verify: no B balance update, no consume, no queue deletion.
clearRecovery();reset();context=capture()
api.post=async()=>{reset('B','token-b');return {masks:350,styleTickets:2}}
await recovery.verifyOwnedMaskPurchase('masks_xmas_bundle','inflight-a',ownerA,context)
assert.equal(store.getState().masks,100);assert.equal(billingState.consumed.length,0)
assert.equal(queue()[0].ownerUserId,'A')
// Owner errors (including unknown legacy receipts) never authorize cleanup/consume.
for(const code of ['PURCHASE_OWNER_MISMATCH','PURCHASE_OWNER_UNKNOWN']){
 clearRecovery();reset();context=capture()
 api.post=async()=>{throw {status:409,data:{code}}}
 await assert.rejects(recovery.verifyOwnedMaskPurchase('masks_xmas_bundle',code,ownerA,context))
 assert.equal(queue().length,1);assert.equal(billingState.consumed.length,0)
}
// Queue retention cannot evict another account's unresolved receipts.
clearRecovery();reset()
for(let i=0;i<25;i++)recovery.queueFailedPurchase('masks_xmas_bundle',`a-${i}`,ownerA)
assert.equal(queue().length,25)
assert.equal(recovery.queueFailedPurchase('masks_xmas_bundle','a-0',ownerB),false)
assert.equal(queue()[0].ownerUserId,'A')
// An in-flight A recovery must not prevent a new B recovery from running.
clearRecovery();reset();verifies=[]
let releaseOwnerA
api.get=async()=>store.getState().user.id==='A'?new Promise(resolve=>{releaseOwnerA=resolve}):ownerB
api.post=async(path,body)=>{verifies.push({user:store.getState().user.id,...body});return {masks:350,styleTickets:2}}
recovery.queueFailedPurchase('masks_xmas_bundle','owned-b',ownerB)
const recoveringA=recovery.recoverPendingPurchases()
while(!releaseOwnerA)await Promise.resolve()
reset('B','token-b')
await recovery.recoverPendingPurchases()
releaseOwnerA(ownerA);await recoveringA
assert.deepEqual(verifies.map(x=>x.user),['B'])
console.log('PASS receipt ownership: cross-account queue/native isolation, refreshed auth, reinstall, verify switch, 409 retention, no eviction, parallel account recovery')

function handlerSource(code){const start=code.indexOf('  const handlePurchase = async');return code.slice(start,code.indexOf('\n  return (',start))+'\nreturn handlePurchase'}
for(const filename of ['src/pages/user/MaskShop.jsx','src/components/MaskChargeModal.jsx']){
 const handler=handlerSource(await source(filename))
 for(const kind of ['switch-during-billing','success','limit','missing-native-owner','missing-server-owner','verify-offline','cancel','ordinary-web','ordinary-native','upgrade-required','ordinary-upgrade-required','hidden','unavailable']){
  clearRecovery();reset();verifies=[]
  let sdkCalls=0,pgCalls=0,statusRefreshes=0
  const errors=[]
  api.post=async(path,body)=>{
   if(path==='/masks/purchase-attempt'){
    assert.equal(body.accountBindingVersion,1)
    if(kind.includes('upgrade-required'))throw {status:426,data:{code:'CLIENT_UPDATE_REQUIRED'}}
    if(kind==='limit')throw {status:409,data:{code:'BUNDLE_LIMIT_REACHED'}}
    if(kind==='unavailable')throw {status:403,data:{code:'BUNDLE_NOT_AVAILABLE'}}
    return kind==='missing-server-owner'?{id:1}:{id:1,...ownerA}
   }
   assert.equal(path,'/masks/verify-purchase');verifies.push({user:store.getState().user.id,...body})
   if(kind==='verify-offline')throw Error('offline')
   return {masks:350,styleTickets:2}
  }
  const ordinary=kind.startsWith('ordinary-')
  const env={purchasing:false,loading:false,bundleBusy:{current:false},token:'token-a',accountToken:'token-a',requireLogin:()=>false,
   bundle:{visible:kind!=='hidden',purchased:false,loading:false,error:false,markPurchased:()=>{},refresh:()=>{statusRefreshes++}},
   setBundleMessage:value=>errors.push(value),setPurchaseError:value=>errors.push(value),setErrorMsg:value=>errors.push(value),setPurchasing:()=>{},setLoading:()=>{},t:key=>key,
   maskPurchaseAttemptBody:protocol.maskPurchaseAttemptBody,isPurchaseUpdateRequired:protocol.isPurchaseUpdateRequired,
   captureMaskPurchaseContext:capture,isCurrentPurchaseAccount:current,isPurchaseAccount:recovery.isPurchaseAccount,
   queueFailedPurchase:recovery.queueFailedPurchase,verifyOwnedMaskPurchase:recovery.verifyOwnedMaskPurchase,
   isXmasBundleVisible:()=>true,isBundleLimitError:sale.isBundleLimitError,isBundleUnavailableError:sale.isBundleUnavailableError,XMAS_BUNDLE_PRODUCT_ID:sale.XMAS_BUNDLE_PRODUCT_ID,
   isNative:kind!=='ordinary-web',billingReady:true,PACKAGES:[{productId:'masks_30'}],selected:0,selectedPkg:0,api,useStore:store,
   isNativeApp:()=>kind!=='ordinary-web',isPortOneConfigured:()=>true,pgAllowed:true,handleWebPgPurchase:async()=>{pgCalls++},
   initBilling:async()=>true,setBillingReady:()=>{},getProducts:async()=>[],getLastBillingFailure:()=>null,reportAttemptOutcome:()=>{},
   purchaseProduct:async(productId,appAccountToken)=>{
    sdkCalls++;assert.equal(appAccountToken,ownerA.appAccountToken)
    if(kind==='cancel')throw Error('USER_CANCELED')
    if(kind==='switch-during-billing')reset('B','token-b')
    return {purchaseToken:`ui-${kind}`,appAccountToken:kind==='missing-native-owner'?null:appAccountToken}
   },setFirstPurchaseEligible:()=>{},window:{gtag:()=>{}},onClose:()=>{}}
  await Function(...Object.keys(env),handler)(...Object.values(env))(!ordinary)
  if(kind==='success'||kind==='ordinary-native'){assert.equal(verifies.length,1);assert.equal(billingState.consumed.length,1);assert.equal(store.getState().user.styleTickets,2)}
  else if(kind==='verify-offline'){assert.equal(verifies.length,1);assert.equal(billingState.consumed.length,0);assert.equal(queue().length,1)}
  else {assert.equal(verifies.length,0);assert.equal(billingState.consumed.length,0)}
  if(kind==='switch-during-billing'){assert.equal(queue()[0].ownerUserId,'A');assert.equal(store.getState().user.id,'B')}
  if(kind==='limit'||kind==='missing-server-owner'||kind==='hidden')assert.equal(sdkCalls,0)
  if(kind==='unavailable'){assert.equal(sdkCalls,0);assert.equal(pgCalls,0);assert.equal(statusRefreshes,1);assert.deepEqual(errors.filter(Boolean),[])}
  if(kind.includes('upgrade-required')){assert.equal(sdkCalls,0);assert.equal(pgCalls,0);assert.equal(queue().length,0);assert.ok(errors.includes('myPage.purchaseUpdateRequired'))}
  if(kind==='ordinary-web'&&filename.includes('MaskShop'))assert.equal(pgCalls,1)
 }
 console.log(`PASS actual handler ${filename}: accountBindingVersion, update-required/SDK blocked, account switch, success, 409, owner missing, verify failure, cancellation, ordinary web`)
}
// Check the real billing wrapper options and native recovery filter too.
const capacitorUrl=moduleUrl('export const Capacitor={isNativePlatform:()=>true,getPlatform:()=>"android"}')
const billingUrl=moduleUrl((await source('src/lib/billing.js')).replace("from './xmasBundle'",`from '${moduleUrl(saleSource)}'`).replace("from '@capacitor/core'",`from '${capacitorUrl}'`)+ '\nexport function injectTestNative(native) { NativePurchases=native; PURCHASE_TYPE={INAPP:"inapp"} }')
const realBilling=await import(billingUrl)
realBilling.injectTestNative({purchaseProduct:async(options)=>{assert.equal(options.appAccountToken,ownerA.appAccountToken);assert.equal(options.isConsumable,false);assert.equal(options.autoAcknowledgePurchases,false);return {}},getPurchases:async(options)=>{assert.equal(options.appAccountToken,ownerA.appAccountToken);return {purchases:[{appAccountToken:ownerA.appAccountToken,purchaseState:'1'},{appAccountToken:ownerB.appAccountToken,purchaseState:'1'},{purchaseState:'1'}]}}})
await realBilling.purchaseProduct('masks_xmas_bundle',ownerA.appAccountToken)
assert.equal((await realBilling.getPendingPurchases(ownerA.appAccountToken)).length,1)
await assert.rejects(realBilling.purchaseProduct('masks_xmas_bundle'))
assert.deepEqual(await realBilling.getPendingPurchases(),[])
console.log('PASS real billing options: owner required, no automatic consume/acknowledge, filtered pending receipts')
