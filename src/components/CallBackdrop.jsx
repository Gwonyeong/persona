import { useEffect, useRef, useState } from 'react'
import { isVideoUrl, SpriteMedia } from './SpriteMedia'
import { isArousedEmotion, pickFallbackEmotion } from '../lib/emotionFallback'

const SHOT_MS = 7000 // 같은 감정이 이어져도 이 간격으로 장면을 바꾼다
const VIDEO_HOLD_MS = 10000 // 해금한 영상은 끝까지 볼 수 있게 이만큼은 유지한다 (감정이 바뀌면 넘어간다)

// 카메라 움직임 [시작, 끝]. 이동 폭은 확대로 생긴 여유 안쪽이라 가장자리가 드러나지 않는다.
const CAMERAS = [
  ['scale(1.02)', 'scale(1.12) translateY(2.5%)'],
  ['scale(1.25) translateY(8%)', 'scale(1.16) translateY(5%)'],
  ['scale(1.14) translate(-3%, 3%)', 'scale(1.14) translate(3%, 3%)'],
  ['scale(1.1) translateY(-3%)', 'scale(1.1) translateY(3%)'],
]

// 감정에 맞는 장면 후보. 일상 감정에 흥분 이미지를 대신 쓰지 않는다 (없으면 프로필).
function buildPlaylist({ images, emotion, safetyMode, speaking, profileUrl }) {
  const daily = images.filter((img) => !isArousedEmotion(img.emotion))
  const pool = isArousedEmotion(emotion) && safetyMode === false ? images : daily
  const picked = pickFallbackEmotion(emotion, [...new Set(pool.map((img) => img.emotion))])
  const shots = pool.filter((img) => img.emotion === picked)
  // 일상 표정은 대개 한 장뿐이다. 듣는 동안에는 평소 얼굴로도 돌아오게 해 멈춘 느낌을 줄인다.
  if (shots.length < 2 && !speaking && !isArousedEmotion(picked)) {
    shots.push(...daily.filter((img) => img.emotion === 'NEUTRAL' && img.emotion !== picked))
  }
  if (shots.length) return shots
  return profileUrl ? [{ id: null, filePath: profileUrl }] : []
}

const srcOf = (img, unlockedVideoIds) =>
  (img.videoFilePath && unlockedVideoIds?.has(img.id) ? img.videoFilePath : img.filePath)

async function preload(src) {
  if (isVideoUrl(src)) return
  const img = new Image()
  img.src = src
  await img.decode()
}

/**
 * 영상통화처럼 계속 바뀌는 통화 배경.
 * 장면이 바뀌면 onShot(image) 로 알린다. 보고 있는 장면의 영상을 해금하면 그 자리에서 영상으로 바뀐다.
 * beat 가 오를 때(= 캐릭터가 새로 답하거나 감정이 바뀔 때) 즉시, 그 사이에는 SHOT_MS 마다 장면을 바꾼다.
 */
export default function CallBackdrop({ images, emotion, beat, speaking, live, safetyMode, unlockedVideoIds, profileUrl, frozen, onShot }) {
  // 최근 두 장만 쌓아 둔다 — 새 장면이 이전 장면 위로 떠올라 중간에 검은 화면이 비치지 않는다.
  const [shots, setShots] = useState([])
  const propsRef = useRef(null)
  const lastRef = useRef({ id: 0, image: null, emotion: null, videoSince: 0 })
  useEffect(() => {
    propsRef.current = { images, emotion, safetyMode, speaking, unlockedVideoIds, profileUrl, frozen, onShot }
    const last = lastRef.current
    const playing = !!last.image && isVideoUrl(srcOf(last.image, unlockedVideoIds))
    if (!playing) last.videoSince = 0
    else if (!last.videoSince) last.videoSince = Date.now()
  })

  useEffect(() => {
    let cancelled = false
    const next = async () => {
      const props = propsRef.current
      const last = lastRef.current
      if (props.frozen) return
      if (last.emotion === emotion && last.videoSince && Date.now() - last.videoSince < VIDEO_HOLD_MS) return
      const list = buildPlaylist(props)
      const fresh = list.filter((img) => img.id !== last.image?.id)
      // 영상 하나뿐이면 이미 움직이고 있으니 처음으로 되감지 않는다.
      if (!list.length || (!fresh.length && last.videoSince)) return
      const from = fresh.length ? fresh : list
      const image = from[Math.floor(Math.random() * from.length)]
      try { await preload(srcOf(image, props.unlockedVideoIds)) } catch { return }
      if (cancelled || propsRef.current.frozen) return
      const id = lastRef.current.id + 1
      lastRef.current = { id, image, emotion, videoSince: 0 }
      setShots((prev) => [...prev.slice(-1), { id, image, camera: CAMERAS[id % CAMERAS.length] }])
      propsRef.current.onShot?.(image)
    }
    next()
    const timer = live ? setInterval(next, SHOT_MS) : null
    return () => { cancelled = true; clearInterval(timer) }
  }, [emotion, beat, live])

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none" aria-hidden="true">
      {shots.map(({ id, image, camera }) => {
        const src = srcOf(image, unlockedVideoIds)
        return (
          <div key={id} className="call-shot absolute inset-0">
            <div
              className={`w-full h-full ${isVideoUrl(src) ? '' : 'call-camera'}`}
              style={{ '--cam-from': camera[0], '--cam-to': camera[1] }}
            >
              <SpriteMedia src={src} className="w-full h-full object-cover" />
            </div>
          </div>
        )
      })}
    </div>
  )
}
