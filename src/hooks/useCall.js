import { useCallback, useEffect, useRef, useState } from 'react'
import useStore from '../store/useStore'
import i18n from '../i18n'
import { openVoiceCapture } from '../lib/voiceCapture'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api'

// idle: 종료/시작 전 / connecting: 연결 중 / listening: 유저 차례 / sending: 답을 만드는 중 / speaking: 캐릭터 음성 재생 중
const CHUNK_GAP_MS = 350 // 문장 사이 호흡
const FREE_LEAD_MS = 5000 // 연결 직후 이만큼은 요금을 받지 않는다 (그 전에 말하면 그때부터)
const RENEW_BEFORE_MS = 5000 // 구간이 끝나기 전 이만큼 남았을 때 다음 구간을 산다
const SILENCE_NUDGE_MS = 12_000 // 유저가 이만큼 조용하면 캐릭터가 한 번 먼저 말을 건다
const IDLE_END_MS = 45_000 // 아무도 말하지 않으면 통화를 끊는다 — 방치된 통화에 요금이 쌓이지 않게
const HIDDEN_END_MS = 10_000 // 화면을 벗어난 채 이만큼 지나면 끊는다
const MAX_FAILED_TURNS = 2

const codeError = (code, message = code) => Object.assign(new Error(message), { code })

async function callFetch(path, { headers, ...init }) {
  const token = useStore.getState().token
  return fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      Authorization: token ? `Bearer ${token}` : '',
      'Accept-Language': i18n.language || 'en',
      ...headers,
    },
  })
}

async function* readSse(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop()
    for (const block of blocks) {
      const type = block.match(/^event: (.*)$/m)?.[1]
      const data = block.match(/^data: (.*)$/m)?.[1]
      if (!type || !data) continue
      try { yield [type, JSON.parse(data)] } catch { /* 깨진 이벤트는 건너뛴다 */ }
    }
  }
}

function base64ToBlobUrl(base64) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }))
}

/**
 * 통화 훅. 유저는 말하거나 글로 보내고, 캐릭터는 음성으로 답한다.
 * 캐릭터가 말하는 중에 유저가 말하면 재생을 바로 멈추고 듣는다. 말이 아니었으면 이어서 재생한다.
 * 요금은 연결 시간 30초 단위 선불 (server/src/lib/call/time.js).
 *
 * @param {object} options
 * @param {number} options.conversationId
 * @param {'continue'|'separate'} [options.callMode='continue'] - 채팅을 이어받는 통화 / 채팅과 상관없는 통화
 * @param {(e: { code: string, message?: string }) => void} [options.onError]
 * @param {(e: { masks: number, freeCallUses: number, canPayNext: boolean }) => void} [options.onCharged]
 * @param {() => void} [options.onUserSpeech] - 유저가 말을 시작함 (다른 소리도 멈추게)
 */
export default function useCall({ conversationId, callMode = 'continue', onError, onCharged, onUserSpeech } = {}) {
  const [phase, setPhase] = useState('idle')
  const [transcript, setTranscript] = useState(null)
  const [aiText, setAiText] = useState(null)
  // 지금 말하는 문장의 감정. 배경 장면을 고르는 데 쓴다.
  const [aiEmotion, setAiEmotion] = useState('NEUTRAL')
  const [emotionBeat, setEmotionBeat] = useState(0) // 새 답변·감정 변화마다 +1. 같은 감정이어도 배경을 바꾸는 신호
  const [connectedAt, setConnectedAt] = useState(null)
  const [rate, setRate] = useState(null) // { blockSeconds, blockCost } — 요금은 서버가 정한다
  const [endingSoon, setEndingSoon] = useState(false) // 다음 구간을 낼 마스크가 없다
  // 통화 화면 대화 기록. [{role: 'user'|'assistant', content}]
  const [sessionHistory, setSessionHistory] = useState([])
  // off: 꺼짐(유저가 끔) / on: 듣는 중 / blocked: 권한 없음·미지원 — 글로만 통화
  const [mic, setMic] = useState('off')

  const cb = useRef({})
  useEffect(() => { cb.current = { onError, onCharged, onUserSpeech } })

  const callRef = useRef(null) // 통화 한 건의 상태. 종료하면 null
  const endedRef = useRef(Promise.resolve()) // 마지막 통화의 서버 정리가 끝나는 시점

  const fail = (code, message) => cb.current.onError?.({ code, message })

  // ── 종료 ──
  const endCall = useCallback((code) => {
    const call = callRef.current
    if (!call) return
    callRef.current = null
    clearTimeout(call.timeTimer)
    clearInterval(call.watchTimer)
    document.removeEventListener('visibilitychange', call.onVisibility)
    call.capture?.close()
    call.turn?.cancel()
    call.audio.pause()
    call.audio.removeAttribute('src')
    setMic('off')
    setPhase('idle')
    setConnectedAt(null)
    setEndingSoon(false)
    if (call.pass && call.cuts.length) {
      endedRef.current = callFetch(`/conversations/${conversationId}/call/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pass: call.pass, cuts: call.cuts.slice(-10) }),
        keepalive: true,
      }).then(() => {}, () => {})
    }
    if (code) fail(code)
  }, [conversationId])

  // ── 요금: 30초 구간을 미리 산다 ──
  const buyTime = useCallback((call) => {
    if (call.buying) return call.buying
    const run = async () => {
      const res = await callFetch(`/conversations/${conversationId}/call/time`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pass: call.pass }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw codeError(data.error || 'CALL_FAILED')
      call.pass = data.pass
      call.paidUntil = Date.now() + data.remainingMs
      if (callRef.current !== call) return
      cb.current.onCharged?.(data)
      setEndingSoon(!data.canPayNext && data.freeCallUses === 0)
      schedule(data.remainingMs - RENEW_BEFORE_MS)
    }
    const schedule = (ms) => {
      clearTimeout(call.timeTimer)
      call.timeTimer = setTimeout(renew, Math.max(0, ms))
    }
    const renew = async () => {
      if (callRef.current !== call) return
      try {
        await buyTime(call)
      } catch (err) {
        if (callRef.current !== call) return
        const left = call.paidUntil - Date.now()
        if (err.code === 'INSUFFICIENT_MASKS' || err.code === 'VOICE_UNAVAILABLE') {
          // 이미 낸 시간은 다 쓰고 끊는다.
          call.timeTimer = setTimeout(() => callRef.current === call && endCall(err.code), Math.max(0, left))
        } else if (left > -3000) schedule(1500) // 일시적인 오류
        else endCall('NETWORK')
      }
    }
    call.buying = run().finally(() => { call.buying = null })
    return call.buying
  }, [conversationId, endCall])

  const ensurePaid = useCallback(async (call) => {
    if (Date.now() < call.paidUntil) return
    clearTimeout(call.timeTimer)
    await buyTime(call)
  }, [buyTime])

  // ── 한 턴 ──
  // first: 서버가 만들어 둔 첫마디. text 가 비면 조용한 유저에게 캐릭터가 먼저 말을 건다.
  const startTurn = useCallback(async (call, text, first = null) => {
    // 이전 답을 한마디도 못 들은 채 말을 이었으면 두 말을 합쳐 다시 묻는다.
    const prev = call.turn
    if (prev) {
      prev.cancel()
      if (!prev.heard) text = `${prev.text} ${text}`.trim()
    }

    const controller = new AbortController()
    const queue = []
    let streamDone = false
    let wake = () => {}
    let stopPlaying = () => {}
    // 멈춤(AbortError)이 아니라 재생 자체가 거부됐으면 다음으로 넘어간다 — 안 그러면 턴이 영영 끝나지 않는다.
    const skipIfBlocked = (err) => { if (err?.name !== 'AbortError') stopPlaying() }
    const turn = {
      id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,
      text,
      heard: '',
      cancelled: false,
      playing: false,
      cancel() {
        if (turn.cancelled || turn.finished) return
        turn.cancelled = true
        controller.abort()
        stopPlaying()
        wake()
        if (!first) call.cuts.push({ turnId: turn.id, heard: turn.heard })
        commit()
      },
      hold() { if (turn.playing) call.audio.pause() },
      release() { if (turn.playing) call.audio.play().catch(skipIfBlocked); wake() },
    }
    call.turn = turn
    const live = () => callRef.current === call && call.turn === turn && !turn.cancelled

    // 끊긴 턴은 유저가 실제로 들은 데까지만 대화로 남긴다 — 캐릭터가 못 한 말을 한 것처럼 이어 가지 않게.
    function commit() {
      turn.finished = true
      if (!turn.heard) return
      call.history = [
        ...call.history,
        ...(turn.text ? [{ role: 'user', content: turn.text }] : []),
        { role: 'assistant', content: turn.heard },
      ]
      setSessionHistory(call.history)
      setTranscript(null)
      setAiText(null)
    }

    const play = (url) => new Promise((resolve) => {
      const { audio } = call
      const done = () => {
        audio.onended = null
        audio.onerror = null
        turn.playing = false
        stopPlaying = () => {}
        resolve()
      }
      stopPlaying = () => { audio.pause(); done() }
      audio.onended = done
      audio.onerror = done
      turn.playing = true
      audio.src = url
      if (!call.hearing) audio.play().catch(skipIfBlocked)
    })

    const playLoop = async () => {
      while (live()) {
        if (call.hearing || !queue.length) {
          if (!queue.length && streamDone && !call.hearing) return
          await new Promise((r) => { wake = r })
          continue
        }
        const { url, text: line, emotion } = queue.shift()
        // 표정과 자막은 그 문장을 말하기 시작할 때 바꾼다.
        if (!turn.heard || emotion !== turn.emotion) setEmotionBeat((n) => n + 1)
        turn.emotion = emotion
        turn.heard = `${turn.heard} ${line}`.trim()
        setAiEmotion(emotion)
        setAiText(turn.heard)
        setPhase('speaking')
        await play(url)
        URL.revokeObjectURL(url)
        call.lastVoiceAt = Date.now()
        if (live() && queue.length) await new Promise((r) => setTimeout(r, CHUNK_GAP_MS))
      }
    }
    const enqueue = ({ audioBase64, text: line, emotion }) => { queue.push({ url: base64ToBlobUrl(audioBase64), text: line, emotion }); wake() }

    if (!first) setPhase('sending')
    setTranscript(text || null)
    setAiText(null)

    let errorCode = null
    let playback = null
    try {
      if (first) {
        enqueue(first)
        streamDone = true
        playback = playLoop()
        await playback
      } else {
        await ensurePaid(call)
        if (!live()) return
        const res = await callFetch(`/conversations/${conversationId}/call/speak`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({
            pass: call.pass,
            turnId: turn.id,
            text,
            history: call.history.slice(-16),
            cuts: call.cuts.slice(-10),
          }),
          signal: controller.signal,
        })
        if (!res.ok || !res.body) throw codeError('CALL_FAILED', `HTTP ${res.status}`)
        playback = playLoop()
        for await (const [type, data] of readSse(res.body)) {
          if (!live()) return
          if (type === 'audio-chunk') enqueue(data)
          else if (type === 'blocked' || type === 'error') errorCode = data.error || 'CALL_FAILED'
        }
        streamDone = true
        wake()
        await playback
      }
    } catch (err) {
      if (!live()) return
      errorCode = err.code || 'NETWORK'
      streamDone = true
      wake()
      if (playback) await playback
    } finally {
      queue.forEach(({ url }) => URL.revokeObjectURL(url))
    }
    if (!live()) return

    commit()
    call.turn = null
    call.lastVoiceAt = Date.now()
    if (errorCode) {
      if (errorCode === 'INSUFFICIENT_MASKS' || errorCode === 'VOICE_UNAVAILABLE') return endCall(errorCode)
      // 답을 못 주는 통화에 시간 요금이 계속 붙지 않게 연속 실패면 끊는다.
      if (++call.failedTurns >= MAX_FAILED_TURNS) return endCall(errorCode)
      setTranscript(null)
      setAiText(null)
      fail(errorCode)
    } else call.failedTurns = 0
    if (!call.hearing) setPhase('listening')
  }, [conversationId, endCall, ensurePaid])

  // ── 마이크 ──
  const settlePhase = (call) => {
    if (callRef.current !== call) return
    setPhase(!call.turn ? 'listening' : call.turn.playing ? 'speaking' : 'sending')
  }

  const openMic = useCallback(async (call) => {
    // 말이 끝나고 받아쓰기도 다 돌아오면, 순서대로 이어 붙여 한 번에 보낸다. 말이 아니었으면 하던 재생을 잇는다.
    const settleSpeech = () => {
      if (callRef.current !== call || call.speaking || call.transcribing) return
      const say = call.heardParts.filter(Boolean).join(' ')
      call.heardParts = []
      call.hearing = false
      if (say) return startTurn(call, say)
      call.turn?.release()
      settlePhase(call)
    }
    try {
      const capture = await openVoiceCapture({
        // 문장 사이의 짧은 틈에도 스피커 잔향이 남으므로 첫 문장부터 답이 끝날 때까지로 본다.
        isPlaying: () => !!call.turn?.heard,
        onSpeechStart: () => {
          if (callRef.current !== call || !call.ready) return
          call.hearing = true
          call.speaking = true
          call.turn?.hold()
          cb.current.onUserSpeech?.()
          call.nudged = false
          setPhase('listening')
        },
        onSpeechEnd: async (wav) => {
          if (callRef.current !== call || !call.speaking) return
          call.lastVoiceAt = Date.now()
          call.speaking = false
          if (!wav) return settleSpeech()
          const parts = call.heardParts
          const at = parts.push('') - 1
          call.transcribing++
          setPhase('sending')
          try {
            await ensurePaid(call)
            const form = new FormData()
            form.append('audio', wav, 'speech.wav')
            form.append('pass', call.pass)
            const res = await callFetch(`/conversations/${conversationId}/call/transcribe`, { method: 'POST', body: form })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw codeError(data.error || 'STT_FAILED')
            parts[at] = data.text || ''
            call.failedHearing = 0
          } catch (err) {
            if (callRef.current !== call) return
            if (err.code === 'INSUFFICIENT_MASKS' || err.code === 'VOICE_UNAVAILABLE') return endCall(err.code)
            // 못 알아듣는 통화에도 시간 요금이 계속 붙지 않게 한다.
            if (++call.failedHearing >= MAX_FAILED_TURNS) return endCall('STT_FAILED')
            fail('STT_FAILED')
          } finally {
            call.transcribing--
          }
          settleSpeech()
        },
      })
      if (callRef.current !== call) return capture.close()
      call.capture = capture
      setMic('on')
    } catch (err) {
      console.warn('[Call] microphone unavailable:', err)
      if (callRef.current === call) setMic('blocked')
    }
  }, [conversationId, endCall, ensurePaid, startTurn])

  const toggleMic = useCallback(() => {
    const call = callRef.current
    if (!call) return
    if (!call.capture) { openMic(call); return }
    const muted = !call.muted
    call.muted = muted
    call.capture.setMuted(muted)
    setMic(muted ? 'off' : 'on')
    if (muted && call.speaking) {
      // 말하던 중에 끄면 그 말은 버린다.
      call.speaking = false
      if (call.transcribing) return // 먼저 한 말의 받아쓰기가 끝나면 이어진다
      call.hearing = false
      call.turn?.release()
      settlePhase(call)
    }
  }, [openMic])

  const sendText = useCallback((rawText) => {
    const call = callRef.current
    const text = (rawText || '').trim()
    if (!call || !call.ready || !text) return false
    call.lastVoiceAt = Date.now()
    call.nudged = false
    startTurn(call, text)
    return true
  }, [startTurn])

  const connect = useCallback(async () => {
    if (callRef.current) return
    const call = {
      audio: new Audio(),
      history: [],
      cuts: [], // 유저가 끊은 턴 — 서버 기록을 들은 데까지로 맞춘다
      pass: null,
      paidUntil: 0,
      failedTurns: 0,
      failedHearing: 0,
      nudged: false,
      hearing: false, // 유저 말을 듣거나 받아쓰는 중 — 캐릭터 재생을 멈춰 둔다
      speaking: false,
      transcribing: 0,
      heardParts: [],
      lastVoiceAt: Date.now(),
    }
    callRef.current = call
    setTranscript(null)
    setAiText(null)
    setSessionHistory([])
    setPhase('connecting')

    let hiddenAt = null
    call.onVisibility = () => { hiddenAt = document.hidden ? Date.now() : null }
    document.addEventListener('visibilitychange', call.onVisibility)
    call.watchTimer = setInterval(() => {
      if (hiddenAt && Date.now() - hiddenAt > HIDDEN_END_MS) return endCall('CALL_IDLE')
      if (!call.ready || call.turn || call.hearing) { call.lastVoiceAt = Date.now(); return }
      const quiet = Date.now() - call.lastVoiceAt
      if (quiet > IDLE_END_MS) endCall('CALL_IDLE')
      else if (quiet > SILENCE_NUDGE_MS && !call.nudged && !hiddenAt) { call.nudged = true; startTurn(call, '') }
    }, 1000)

    try {
      const [res] = await Promise.all([
        callFetch(`/conversations/${conversationId}/call/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: callMode }),
        }),
        openMic(call),
      ])
      const started = await res.json().catch(() => ({}))
      if (callRef.current !== call) return
      if (!res.ok) return endCall(started.error || 'CALL_FAILED')
      call.pass = started.pass
      call.ready = true
      setRate({ blockSeconds: started.blockSeconds, blockCost: started.blockCost })
      setConnectedAt(Date.now())
      call.timeTimer = setTimeout(() => {
        if (callRef.current !== call) return
        buyTime(call).catch((err) => callRef.current === call && endCall(err.code || 'NETWORK'))
      }, FREE_LEAD_MS)
      startTurn(call, '', started.first)
    } catch {
      if (callRef.current === call) endCall('NETWORK')
    }
  }, [callMode, conversationId, openMic, startTurn, buyTime, endCall])

  /** 끊는다. 서버 기록까지 정리되면 resolve. */
  const disconnect = useCallback(() => { endCall(); return endedRef.current }, [endCall])
  useEffect(() => () => endCall(), [endCall])

  return { phase, transcript, aiText, aiEmotion, emotionBeat, sessionHistory, mic, connectedAt, rate, endingSoon, connect, disconnect, sendText, toggleMic }
}
