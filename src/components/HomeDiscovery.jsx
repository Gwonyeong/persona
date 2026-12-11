import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useTagCategories } from '../lib/useTagCategories'
import { api } from '../lib/api'
import { goToLogin } from '../lib/auth'
import useStore from '../store/useStore'
import { buildHomeGroups, homeCharacterMedia } from '../lib/homeDiscovery'
import { resizedImageUrl } from '../lib/imageUrl'
import HomeIcon from './HomeIcon'
import HomeStoryGrid from './HomeStoryGrid'
import HomeOutfitGrid from './HomeOutfitGrid'
import HomeBannerSlider from './HomeBannerSlider'
import NewOutfitsRow from './NewOutfitsRow'
import LazyVideo from './LazyVideo'
import './HomeDiscovery.css'

function CharacterMedia({ character, reducedData, safetyMode, hero = false }) {
  const { t } = useTranslation()
  const src = homeCharacterMedia(character, reducedData, safetyMode)
  const [failedUrls, setFailedUrls] = useState([])
  const displaySrc = [src, character.profileImage].find((url) => url && !failedUrls.includes(url))
  if (!displaySrc) return <span className="home-media-empty">{t('home.discovery.noPortrait')}</span>
  if (/\.(mp4|webm)(\?|$)/i.test(displaySrc)) {
    return <LazyVideo src={displaySrc} poster={resizedImageUrl(character.profileImage, 400)} className="h-full w-full" rootMargin="40px" />
  }
  return (
    <img src={resizedImageUrl(displaySrc, hero ? 360 : 400)} alt="" draggable={false}
      loading={hero ? 'eager' : 'lazy'} decoding="async"
      onError={() => setFailedUrls((urls) => [...urls, displaySrc])} />
  )
}

function CharacterTile({ character, labels, reducedData, safetyMode }) {
  const navigate = useNavigate()
  const relationship = character.tags?.find((tag) => tag.startsWith('relation:') && labels.has(tag))
  const mood = character.tags?.find((tag) => tag.startsWith('mood:') && labels.has(tag))
  const tags = [relationship, mood].filter(Boolean)
  return (
    <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-character-tile" onClick={() => navigate(`/characters/${character.id}`)}>
      <div className="home-character-photo"><CharacterMedia character={character} reducedData={reducedData} safetyMode={safetyMode} /></div>
      <div className="home-character-caption">
        <h3>{character.name}</h3>
        <p className="home-character-premise">{character.description}</p>
        {tags.length > 0 && <p className="home-character-tags">{tags.map((tag) => <span key={tag}>#{labels.get(tag)}</span>)}</p>}
      </div>
    </button>
  )
}

function CharacterShelf({ title, characters, labels, reducedData, safetyMode }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  if (!characters.length) return null
  return (
    <section className="home-character-shelf" aria-label={title}>
      <div className="home-section-heading">
        <h2>{title}</h2>
        <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t('common.collapse') : t('common.seeMore')}<HomeIcon name="chevron" />
        </button>
      </div>
      <div className={expanded ? 'home-character-grid' : 'home-character-track'}>
        {characters.map((character) => <CharacterTile key={character.id} character={character} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />)}
      </div>
    </section>
  )
}

const HOME_TABS = ['characters', 'stories', 'outfits']

export default function HomeDiscovery({ characters, search, loading, error, onRetry, reducedData, safetyMode }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [tab, setTab] = useState('characters')
  const userId = useStore((s) => s.user?.id)
  const [followFilter, setFollowFilter] = useState(null)
  const [relation, setRelation] = useState('all')
  const categories = useTagCategories()
  const sectionRef = useRef(null)
  const tabRefs = useRef({})
  const labels = useMemo(() => new Map(categories.flatMap((category) => category.options.map((option) => [option.value, option.label]))), [categories])
  const groups = useMemo(() => buildHomeGroups(characters, categories.find((category) => category.key === 'relation')?.options || []), [characters, categories])
  const activeGroup = groups.find((group) => group.id === relation && group.allItems.length)
  const visibleGroups = activeGroup ? [{ ...activeGroup, items: activeGroup.allItems }] : groups.filter((group) => group.items.length)
  const featured = groups.find((group) => group.id === 'neighbor')?.allItems[0]
  const titleFor = (group) => group.titleKey ? t(`home.discovery.shelves.${group.titleKey}`) : group.label
  const chipFor = (group) => ['neighbor', 'work', 'stranger'].includes(group.id) ? t(`home.discovery.filters.${group.id}`) : titleFor(group)

  const selectTab = (next) => {
    setTab(next)
    sectionRef.current?.scrollIntoView({ block: 'start' })
  }
  const handleTabKey = (event, current) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const i = HOME_TABS.indexOf(current)
    const next = event.key === 'Home' ? HOME_TABS[0]
      : event.key === 'End' ? HOME_TABS[HOME_TABS.length - 1]
      : HOME_TABS[(i + (event.key === 'ArrowRight' ? 1 : HOME_TABS.length - 1)) % HOME_TABS.length]
    selectTab(next)
    tabRefs.current[next]?.focus()
  }
  const chooseRelation = (value) => setRelation(value)

  // '스토리' 탭 배지 — 1화를 아직 시작하지 않은 스토리 수. 비로그인·0 이면 숨김, 10 이상은 9+.
  // Home 은 라우트라 스토리를 보고 돌아오면 다시 마운트되며 새로 읽는다.
  // 응답을 요청 키와 함께 저장 — SAFE 를 켠 직후 첫 렌더에 OFF 기준 숫자가 남지 않게 한다.
  const token = useStore((s) => s.token)
  const followedOnly = !!token && followFilter?.userId === userId && !!followFilter?.enabled
  const toggleFollowed = () => {
    if (!token) return goToLogin(navigate)
    setFollowFilter({ userId, enabled: !followedOnly })
  }
  const storyKey = `${token || ''}:${safetyMode ? 1 : 0}`
  const [unstarted, setUnstarted] = useState(null)
  useEffect(() => {
    if (!token) return
    let cancelled = false
    api.get(`/storylines/unstarted-count${safetyMode ? '?safe=1' : ''}`)
      .then(({ count }) => { if (!cancelled) setUnstarted({ key: storyKey, count }) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [token, safetyMode, storyKey])
  const newStoryCount = token && unstarted?.key === storyKey ? unstarted.count || 0 : 0

  return (
    <div className="home-discovery" ref={sectionRef}>
      <div className="home-content-tabs" role="tablist" aria-label={t('home.discovery.browse')}>
        {HOME_TABS.map((value) => (
          <button key={value} ref={(element) => { tabRefs.current[value] = element }} type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} role="tab"
            id={`home-tab-${value}`} aria-selected={tab === value} aria-controls={`home-panel-${value}`}
            tabIndex={tab === value ? 0 : -1} onKeyDown={(event) => handleTabKey(event, value)} onClick={() => selectTab(value)}
            aria-label={value === 'stories' && newStoryCount > 0 ? t('home.discovery.storiesTabAria', { count: newStoryCount }) : undefined}>
            {t(`home.discovery.tabs.${value}`)}
            {value === 'stories' && newStoryCount > 0 && <span className="home-tab-badge" aria-hidden="true">{newStoryCount > 9 ? '9+' : newStoryCount}</span>}
          </button>
        ))}
      </div>

      {tab !== 'characters' && (
        <div className="home-follow-filter">
          <button type="button" className="home-follow-toggle" role="switch" aria-checked={followedOnly} aria-controls={`home-panel-${tab}`} onClick={toggleFollowed} style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
            <span>{t('home.followedFilter.label')}</span>
            <span className="home-follow-indicator" aria-hidden="true" />
          </button>
        </div>
      )}

      <div role="tabpanel" id="home-panel-characters" aria-labelledby="home-tab-characters" hidden={tab !== 'characters'}>
        <div className="home-relation-filters" role="group" aria-label={t('home.discovery.relationships')}>
          <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-pressed={!activeGroup} onClick={() => chooseRelation('all')}><span>{t('home.discovery.filters.all')}</span></button>
          {groups.filter((group) => group.id !== 'other' && group.allItems.length > 0).map((group) => (
            <button key={group.id} type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-pressed={activeGroup?.id === group.id} onClick={() => chooseRelation(group.id)}><span>{chipFor(group)}</span></button>
          ))}
        </div>

        {search && !loading && !error && <p className="home-search-summary" role="status">{t('home.discovery.searchResults', { query: search, count: activeGroup?.allItems.length ?? characters.length })}</p>}

        {loading ? (
          <div className="home-loading" role="status"><span>{t('home.discovery.loading')}</span><div className="home-loading-tiles" aria-hidden="true"><div /><div /><div /></div></div>
        ) : error ? (
          <div className="home-discovery-empty" role="alert"><p>{t('home.discovery.loadError')}</p><button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} onClick={onRetry}>{t('home.discovery.retry')}</button></div>
        ) : characters.length === 0 ? (
          <div className="home-discovery-empty"><p>{t(search ? 'home.discovery.noResults' : 'home.emptyCharacters')}</p></div>
        ) : (
          <div id="home-character-shelves">
            {!activeGroup && !search && <>
              <HomeBannerSlider />
              <CharacterShelf title={t('home.recentJoined')} characters={characters.filter((character) => character.publishedAt).slice(0, 4)} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />
            </>}
            {!activeGroup && !search && featured && (
              <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-discovery-hero" onClick={() => chooseRelation('neighbor')}>
                <div className="home-hero-photo"><CharacterMedia character={featured} reducedData={reducedData} safetyMode={safetyMode} hero /></div>
                <div className="home-hero-copy"><h2>{t('home.discovery.heroTitle')}</h2><span>{t('home.discovery.heroAction')}<HomeIcon name="chevron" /></span></div>
              </button>
            )}
            {visibleGroups.map((group) => <CharacterShelf key={`${group.id}-${activeGroup?.id || 'all'}`} title={titleFor(group)} characters={group.items} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />)}
          </div>
        )}
        {!search && !activeGroup && !loading && !error && <div className="home-secondary-content"><NewOutfitsRow hideWhenEmpty safetyMode={safetyMode} /></div>}
      </div>

      <div role="tabpanel" id="home-panel-stories" aria-labelledby="home-tab-stories" hidden={tab !== 'stories'} className="home-stories-panel">{tab === 'stories' && <HomeStoryGrid showEmpty safetyMode={safetyMode} followedOnly={followedOnly} />}</div>

      <div role="tabpanel" id="home-panel-outfits" aria-labelledby="home-tab-outfits" hidden={tab !== 'outfits'}>{tab === 'outfits' && <HomeOutfitGrid key={`${userId || 'guest'}:${followedOnly}`} safetyMode={safetyMode} followedOnly={followedOnly} />}</div>
    </div>
  )
}
