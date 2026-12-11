import { useTranslation } from 'react-i18next'
import './HomeFollowFilter.css'

const NO_TAP = { outline: 'none', WebkitTapHighlightColor: 'transparent' }

function FollowHeart({ filled = false }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
    </svg>
  )
}

export default function HomeFollowFilter({ followedOnly, onChange, panelId }) {
  const { t } = useTranslation()
  return (
    <div className="home-follow-filter">
      <div className="home-follow-segments" role="group" aria-label={t('home.followedFilter.label')}>
        <span className="home-follow-rail" aria-hidden="true" />
        <span className={`home-follow-selection ${followedOnly ? 'is-followed' : ''}`} aria-hidden="true" />
        <button type="button" aria-pressed={!followedOnly} aria-controls={panelId} onClick={() => onChange(false)} style={NO_TAP}>{t('home.discovery.filters.all')}</button>
        <button type="button" aria-pressed={followedOnly} aria-controls={panelId} onClick={() => onChange(true)} style={NO_TAP}>
          <FollowHeart filled={followedOnly} />{t('home.followedFilter.segmentLabel')}
        </button>
      </div>
    </div>
  )
}

export function FollowedContentEmpty({ kind }) {
  const { t } = useTranslation()
  return (
    <div className="home-follow-empty" role="status">
      <span className="home-follow-empty-icon"><FollowHeart /></span>
      <p>{t(kind === 'stories' ? 'home.followedFilter.storiesEmpty' : 'home.followedFilter.outfitsEmpty')}</p>
      <p className="home-follow-empty-hint">{t('home.followedFilter.emptyHint')}</p>
    </div>
  )
}
