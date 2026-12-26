// 통화용 마이크 — 말의 시작과 끝을 스스로 찾아 한 발화를 16kHz WAV 로 돌려준다.
//
// 예전 통화는 MediaRecorder 를 말이 시작된 뒤에 켰다. 첫 음절이 잘리고, 짧거나 깨진 파일이 올라가
// 음성 인식의 42% 가 실패했다. 여기서는 소리를 계속 받아 두고, 말로 판정된 구간만 앞 여유를 붙여 잘라낸다.
const OUT_RATE = 16000
const PRE_ROLL_MS = 400 // 말이 시작됐다고 판정하기 전의 소리도 포함
const END_SILENCE_MS = 900 // 이만큼 조용하면 말이 끝난 것
const MIN_VOICED_MS = 250 // 이보다 짧으면 기침·잡음으로 보고 버린다
const MAX_SPEECH_MS = 25_000
const MIN_LEVEL = 0.012
const CALIBRATE_MS = 400 // 켠 직후 주변 소음 크기를 먼저 잰다
const STEADY_MS = 1800 // 이만큼 소리 크기가 고르면 말이 아니라 선풍기·차 소리다 (말은 음절마다 오르내린다)

// 캐릭터 목소리가 스피커로 나오는 동안에는 되돌아온 소리를 유저 말로 착각하지 않게 더 엄격하게 본다.
const START_QUIET = { needMs: 160, windowMs: 260, floor: MIN_LEVEL, ratio: 3 }
const START_PLAYING = { needMs: 260, windowMs: 380, floor: 0.03, ratio: 3.5 }

const WORKLET = `registerProcessor('pcm-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0 }
  process([input]) {
    const ch = input[0]
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i]
      if (this.n === 1024) { this.port.postMessage(this.buf.slice()); this.n = 0 }
    }
    return true
  }
})`

function toWav(frames, inRate) {
  const total = frames.reduce((n, f) => n + f.length, 0)
  const input = new Float32Array(total)
  let at = 0
  for (const f of frames) { input.set(f, at); at += f.length }

  const ratio = Math.max(1, inRate / OUT_RATE)
  const rate = Math.round(inRate / ratio)
  const length = Math.floor(total / ratio)
  const view = new DataView(new ArrayBuffer(44 + length * 2))
  const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); view.setUint32(4, 36 + length * 2, true); str(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  str(36, 'data'); view.setUint32(40, length * 2, true)
  for (let i = 0; i < length; i++) {
    const from = Math.floor(i * ratio)
    const to = Math.max(from + 1, Math.floor((i + 1) * ratio))
    let sum = 0
    for (let j = from; j < to; j++) sum += input[j]
    const v = Math.max(-1, Math.min(1, sum / (to - from)))
    view.setInt16(44 + i * 2, v * 32767, true)
  }
  return new Blob([view], { type: 'audio/wav' })
}

/** 소리 프레임을 받아 말의 시작·끝을 판정한다. 브라우저 API 를 쓰지 않는다. */
export function createSpeechDetector({ rate, isPlaying, onStart, onEnd }) {
  let noise = 0.004
  let calibrated = 0
  let recent = [] // 시작 판정용 [{ frame, ms, voiced }]
  let speech = null

  const reset = () => { recent = []; speech = null }

  const push = (frame) => {
    const ms = (frame.length / rate) * 1000
    let sum = 0
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]
    const level = Math.sqrt(sum / frame.length)

    if (calibrated < CALIBRATE_MS) {
      // 켜자마자 말해도 기준이 치솟지 않게 상한을 둔다.
      noise = Math.min(0.01, calibrated ? Math.min(noise * 1.1, noise * 0.5 + level * 0.5) : level)
      calibrated += ms
      return
    }

    if (speech) {
      speech.peak = Math.max(level, speech.peak * 0.995)
      const voiced = level > Math.max(MIN_LEVEL, noise * 2.2, speech.peak * 0.2)
      speech.levels.push({ level, ms })
      let span = speech.levels.reduce((n, l) => n + l.ms, 0)
      while (span - speech.levels[0].ms >= STEADY_MS) span -= speech.levels.shift().ms
      if (span >= STEADY_MS) {
        const values = speech.levels.map((l) => l.level)
        if (Math.min(...values) > Math.max(...values) * 0.6) {
          noise = level
          reset()
          onEnd(null)
          return
        }
      }
      speech.frames.push(frame)
      speech.ms += ms
      if (voiced) { speech.voicedMs += ms; speech.silentMs = 0 } else speech.silentMs += ms
      if (speech.silentMs < END_SILENCE_MS && speech.ms < MAX_SPEECH_MS) return
      const done = speech
      reset()
      onEnd(done.voicedMs >= MIN_VOICED_MS ? done.frames : null)
      return
    }

    const rule = isPlaying() ? START_PLAYING : START_QUIET
    const voiced = level > Math.max(rule.floor, noise * rule.ratio)
    // 조용한 쪽으로는 빨리, 시끄러운 쪽으로는 천천히 따라간다.
    if (!voiced) noise += (level - noise) * (level < noise ? 0.2 : 0.03)
    recent.push({ frame, ms, voiced })
    let kept = recent.reduce((n, r) => n + r.ms, 0)
    while (recent.length > 1 && kept - recent[0].ms >= PRE_ROLL_MS) kept -= recent.shift().ms

    let windowMs = 0
    let voicedMs = 0
    for (let i = recent.length - 1; i >= 0 && windowMs < rule.windowMs; i--) {
      windowMs += recent[i].ms
      if (recent[i].voiced) voicedMs += recent[i].ms
    }
    if (voicedMs < rule.needMs) return
    speech = { frames: recent.map((r) => r.frame), ms: kept, voicedMs, silentMs: 0, peak: level, levels: [] }
    recent = []
    onStart()
  }

  return { push, reset }
}

/**
 * 마이크를 연다. 유저가 누른 직후에 불러야 권한 창이 뜬다.
 * @param {object} opts
 * @param {() => boolean} opts.isPlaying - 캐릭터 음성이 재생 중인지
 * @param {() => void} opts.onSpeechStart
 * @param {(wav: Blob|null) => void} opts.onSpeechEnd - null 이면 말이 아니었다
 * @returns {Promise<{ setMuted: (muted: boolean) => void, close: () => void }>}
 */
export async function openVoiceCapture({ isPlaying, onSpeechStart, onSpeechEnd }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('UNSUPPORTED')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  })
  let ctx = null
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    let muted = false
    const detector = createSpeechDetector({
      rate: ctx.sampleRate,
      isPlaying,
      onStart: onSpeechStart,
      onEnd: (frames) => onSpeechEnd(frames && toWav(frames, ctx.sampleRate)),
    })
    const onFrame = (frame) => { if (!muted) detector.push(frame) }

    const source = ctx.createMediaStreamSource(stream)
    let node
    if (ctx.audioWorklet) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
      try { await ctx.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
      node = new AudioWorkletNode(ctx, 'pcm-tap')
      node.port.onmessage = (e) => onFrame(e.data)
    } else {
      node = ctx.createScriptProcessor(1024, 1, 1)
      node.onaudioprocess = (e) => onFrame(e.inputBuffer.getChannelData(0).slice())
    }
    source.connect(node)
    node.connect(ctx.destination) // 연결해야 처리가 돈다. 출력은 항상 무음이다.

    return {
      setMuted(next) {
        muted = next
        detector.reset()
        stream.getAudioTracks().forEach((t) => { t.enabled = !next })
      },
      close() {
        muted = true
        stream.getTracks().forEach((t) => t.stop())
        ctx.close().catch(() => {})
      },
    }
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop())
    ctx?.close().catch(() => {})
    throw err
  }
}
