import { useTranslation } from 'react-i18next'
import { formatVirtualTimeParts } from '../lib/virtualTime'

function getDefaultStatus(activeHours, t) {
  const hour = new Date().getHours()
  if (!activeHours?.schedule) {
    return { emoji: '💬', mood: '-', location: '-', activity: '-', outfit: '-' }
  }
  const slot = activeHours.schedule.find((s) => {
    if (s.start < s.end) return hour >= s.start && hour < s.end
    return hour >= s.start || hour < s.end
  })
  const status = slot?.status || 'free'
  const label = slot?.label || null
  if (status === 'sleep') return { emoji: '😴', mood: t('chat.statusSleepMood'), location: '-', activity: label || t('chat.statusSleepActivity'), outfit: t('chat.statusSleepOutfit') }
  if (status === 'busy') return { emoji: '🔒', mood: t('chat.statusBusyMood'), location: '-', activity: label || t('chat.statusBusyActivity'), outfit: '-' }
  return { emoji: '🟢', mood: t('chat.statusFreeMood'), location: '-', activity: label || t('chat.statusFreeActivity'), outfit: '-' }
}

// 호감도 → 라벨 변환 (서버 getAffinityLabel과 일치)
function getAffinityLabelKey(affinity) {
  if (affinity <= -50) return 'affinityVeryHostile'
  if (affinity <= -20) return 'affinityHostile'
  if (affinity <= -5) return 'affinityUncomfortable'
  if (affinity <= 5) return 'affinityNeutral'
  if (affinity <= 20) return 'affinitySlightLike'
  if (affinity <= 50) return 'affinityLike'
  if (affinity <= 80) return 'affinityIntimate'
  return 'affinityDeep'
}

// 시간·기분·장소·상황·호감도·복장. 채팅 상단 패널과 통화 화면이 같이 쓴다. 바깥 상자는 쓰는 쪽에서 그린다.
export default function CharacterStatusInfo({ status: current, activeHours, affinity = 0 }) {
  const { t, i18n } = useTranslation()
  const status = current || getDefaultStatus(activeHours, t)
  const affinityLabel = t(`chat.${getAffinityLabelKey(affinity)}`)
  return (
    <div className="flex items-start gap-3">
      <span className="text-2xl leading-none mt-0.5 flex-shrink-0">{status.emoji}</span>
      <div className="flex-1 min-w-0 space-y-1.5">
        {status.virtualTime && (() => {
          const parts = formatVirtualTimeParts(status.virtualTime, i18n.language)
          return parts.length > 0 ? (
            <div className="flex items-baseline gap-2">
              <span className="text-[10px] text-gray-300 font-medium w-12 flex-shrink-0">{t('chat2.timeLabel')}</span>
              <span className="text-xs text-amber-200/90">{parts.join(' · ')}</span>
            </div>
          ) : null
        })()}
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] text-gray-300 font-medium w-12 flex-shrink-0">{t('chat.statusMood')}</span>
          <span className="text-xs text-gray-200">{status.mood}</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] text-gray-300 font-medium w-12 flex-shrink-0">{t('chat.statusLocation')}</span>
          <span className="text-xs text-gray-200">{status.location}</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] text-gray-300 font-medium w-12 flex-shrink-0">{t('chat.statusActivity')}</span>
          <span className="text-xs text-gray-200">{status.activity}</span>
        </div>
        <div className="flex items-baseline gap-2" data-onboarding-target="affinity">
          <span className="text-[10px] text-gray-300 font-medium w-12 flex-shrink-0">{t('chat.statusAffinity')}</span>
          <span className="text-xs text-pink-300">❤️ {affinity} <span className="text-gray-400">· {affinityLabel}</span></span>
        </div>
        {status.outfit && (
          <div className="flex items-baseline gap-2">
            <span className="text-[10px] text-gray-300 font-medium w-12 flex-shrink-0">{t('chat.statusOutfit')}</span>
            <span className="text-xs text-gray-200">{status.outfit}</span>
          </div>
        )}
      </div>
    </div>
  )
}
