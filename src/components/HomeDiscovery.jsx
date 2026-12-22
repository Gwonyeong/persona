import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useTagCategories } from '../lib/useTagCategories'
import { api } from '../lib/api'
import { goToLogin } from '../lib/auth'
import useStore from '../store/useStore'
import { buildHomeGroups, filterByFacets, homeCharacterMedia, loadHomeFilter, saveHomeFilter, withOtherConcept, HOME_FACETS, NEIGHBOR_CONCEPT } from '../lib/homeDiscovery'
import { recommendByTaste, recommendUnmet, tasteFromHistory } from '../lib/tasteRecommend'
import { resizedImageUrl } from '../lib/imageUrl'
import HomeIcon from './HomeIcon'
import HomeStoryGrid from './HomeStoryGrid'
import StoryGridCard from './StoryGridCard'
import HomeOutfitGrid from './HomeOutfitGrid'
import HomeFollowFilter from './HomeFollowFilter'
import HomeFilterModal from './HomeFilterModal'
import GroupChatList from '../pages/user/GroupChatList'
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
  const concept = character.tags?.find((tag) => tag.startsWith('concept:') && tag !== 'concept:other' && labels.has(tag))
  // '#금기 #금기·불륜' 처럼 컨셉과 같은 말이 겹치는 분위기 태그는 건너뛴다
  const repeated = { 'concept:forbidden': 'mood:forbidden', 'concept:married': 'mood:forbidden', 'concept:fantasy': 'mood:fantasy' }[concept]
  const mood = character.tags?.find((tag) => tag.startsWith('mood:') && tag !== repeated && labels.has(tag))
  const tags = [concept, mood].filter(Boolean)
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

// flat: 필터로 좁힌 결과 — 접지 않고 처음부터 전부 2열로 보여준다.
function CharacterShelf({ title, characters, labels, reducedData, safetyMode, flat = false }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const expanded = flat || open
  if (!characters.length) return null
  return (
    <section className="home-character-shelf" aria-label={title}>
      <div className="home-section-heading">
        <h2>{title}</h2>
        {!flat && <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-expanded={expanded} onClick={() => setOpen(!open)}>
          {expanded ? t('common.collapse') : t('common.seeMore')}<HomeIcon name="chevron" />
        </button>}
      </div>
      <div className={expanded ? 'home-character-grid' : 'home-character-track'}>
        {characters.map((character) => <CharacterTile key={character.id} character={character} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />)}
      </div>
    </section>
  )
}

// 캐릭터 탭에서 바로 보이는 스토리 가로줄 — 팔로우한 페소나의 스토리, 없으면 최근 공개된 스토리.
function StoriesShelf({ followed, stories, onSeeMore }) {
  const { t } = useTranslation()
  if (!stories.length) return null
  const title = t(followed ? 'home.followedFilter.storiesTitle' : 'home.recentStories')
  return (
    <section className="home-character-shelf" aria-label={title}>
      <div className="home-section-heading">
        <h2>{title}</h2>
        <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} onClick={onSeeMore}>{t('common.seeMore')}<HomeIcon name="chevron" /></button>
      </div>
      <div className="home-character-track">
        {stories.map((story) => <StoryGridCard key={story.scenarioId ? `scenario:${story.scenarioId}` : `story:${story.id}`} story={story} />)}
      </div>
    </section>
  )
}

const HOME_TABS = ['characters', 'concepts', 'stories', 'outfits']

export default function HomeDiscovery({ characters: allCharacters, search, loading, error, onRetry, reducedData, safetyMode }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  // 탭은 주소(/?tab=concepts)에 둔다 — 배역 고르기·스토리에서 뒤로 오면 보던 탭으로 돌아오고, 예전 /group-chats 링크도 여기로 온다
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = HOME_TABS.includes(searchParams.get('tab')) ? searchParams.get('tab') : 'characters'
  const userId = useStore((s) => s.user?.id)
  const [followFilter, setFollowFilter] = useState(null)
  const [filter, setFilter] = useState(loadHomeFilter)
  const [filterOpen, setFilterOpen] = useState(false)
  const categories = useTagCategories()
  const sectionRef = useRef(null)
  const tabRefs = useRef({})
  const labels = useMemo(() => new Map(categories.flatMap((category) => category.options.map((option) => [option.value, option.label]))), [categories])
  const conceptOptions = useMemo(() => categories.find((category) => category.key === 'concept')?.options || [], [categories])
  const characters = useMemo(() => withOtherConcept(allCharacters, conceptOptions), [allCharacters, conceptOptions])
  const groups = useMemo(() => buildHomeGroups(characters, conceptOptions), [characters, conceptOptions])
  // 실제로 가진 캐릭터가 있는 값만 고를 수 있게 한다
  const facets = useMemo(() => HOME_FACETS.map((key) => categories.find((category) => category.key === key)).filter(Boolean).map((category) => ({
    ...category,
    options: category.options.filter((option) => characters.some((character) => character.tags?.includes(option.value))),
  })).filter((category) => category.options.length), [characters, categories])
  // 저장된 값 중 지금 고를 수 있는 것만 적용 (세이프티 모드 전환 등으로 사라진 태그 무시)
  const activeFacets = useMemo(() => filter.filter((tag) => facets.some((facet) => facet.options.some((option) => option.value === tag))), [filter, facets])
  const narrowed = activeFacets.length > 0
  // 취향 선반 — 대화해 본 캐릭터가 있으면 '아직 못 만난' 취향 캐릭터(가입 때 고른 취향 → 없으면 대화 이력의 컨셉),
  // 아직 아무도 안 만났으면 가입 때 고른 취향 그대로. 둘 다 없으면 빈 목록이라 선반이 나오지 않는다.
  const favoriteTags = useStore((s) => s.user?.onboardingState?.favoriteTags)
  const [metIds, setMetIds] = useState([])
  useEffect(() => {
    if (!userId) { setMetIds([]); return }
    let alive = true
    api.get('/characters/met').then(({ characterIds }) => { if (alive) setMetIds(characterIds || []) }).catch(() => {})
    return () => { alive = false }
  }, [userId])
  const taste = useMemo(() => {
    if (!metIds.length) return { unmet: false, characters: recommendByTaste(characters, favoriteTags) }
    const picked = (favoriteTags || []).filter((tag) => tag.startsWith('concept:'))
    return { unmet: true, characters: recommendUnmet(characters, picked.length ? picked : tasteFromHistory(characters, metIds), metIds) }
  }, [characters, favoriteTags, metIds])
  const results = useMemo(() => filterByFacets(characters, activeFacets), [characters, activeFacets])
  const featured = groups.find((group) => group.id === NEIGHBOR_CONCEPT)?.items[0]
  const updateFilter = (tags) => {
    setFilter(tags)
    saveHomeFilter(tags)
  }

  // 필터 버튼은 스크롤 중간에도 눌리므로, 적용하면 결과 맨 위부터 보여준다
  const applyFilter = (tags) => {
    updateFilter(tags)
    sectionRef.current?.scrollIntoView({ block: 'start' })
  }

  const selectTab = (next) => {
    setSearchParams((params) => {
      if (next === 'characters') params.delete('tab')
      else params.set('tab', next)
      return params
    }, { replace: true })
    sectionRef.current?.scrollIntoView({ block: 'start' })
    // 스토리 탭을 열면 "확인함" — 배지를 바로 지우고 서버에 기록. 이후 새로 공개되는 스토리만 다시 센다.
    if (next === 'stories' && token) {
      setUnstarted({ key: storyKey, count: 0 })
      api.post('/storylines/seen').catch(() => {})
    }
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

  // '스토리' 탭 배지 — 스토리 탭을 마지막으로 연 뒤 새로 공개됐고 아직 시작 안 한 스토리 수(한 번도 안 열었으면 시작 안 한 전체).
  // 비로그인·0 이면 숨김, 10 이상은 9+.
  // Home 은 라우트라 스토리를 보고 돌아오면 다시 마운트되며 새로 읽는다.
  // 응답을 요청 키와 함께 저장 — SAFE 를 켠 직후 첫 렌더에 OFF 기준 숫자가 남지 않게 한다.
  const token = useStore((s) => s.token)
  const followedOnly = !!token && followFilter?.userId === userId && !!followFilter?.enabled
  const selectFollowed = (enabled) => {
    if (enabled && !token) return goToLogin(navigate)
    setFollowFilter({ userId, enabled })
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
  // 캐릭터 목록과 동시에 요청해 화면이 뜬 뒤 줄이 끼어드는 일을 줄인다.
  // 배지와 같은 이유로 요청 키와 함께 저장한다 (SAFE·언어·계정·성인인증이 바뀌면 이전 응답을 쓰지 않음).
  const adultVerified = useStore((s) => !!s.user?.adultVerified)
  const shelfKey = `${storyKey}:${adultVerified ? 1 : 0}:${i18n.language}`
  const [storyShelf, setStoryShelf] = useState(null)
  useEffect(() => {
    let cancelled = false
    const safe = safetyMode ? '&safe=1' : ''
    const load = async () => {
      if (token) {
        // 팔로우 조회가 실패해도 최근 스토리는 보여준다
        const { storylines = [] } = await api.get(`/storylines?followed=1&limit=10${safe}`).catch(() => ({}))
        if (storylines.length) return { followed: true, items: storylines }
      }
      const { storylines = [] } = await api.get(`/storylines/recent?limit=10${safe}`)
      return { followed: false, items: storylines }
    }
    load().then((shelf) => { if (!cancelled) setStoryShelf({ key: shelfKey, ...shelf }) }).catch(() => {})
    return () => { cancelled = true }
  }, [token, safetyMode, shelfKey])
  const shelfFollowed = !!storyShelf?.followed
  // 서버 정렬(최신순)을 유지하되 다 본 스토리는 뒤로 보낸다.
  const shelfStories = useMemo(() => {
    const items = storyShelf?.key === shelfKey ? storyShelf.items : []
    const visible = safetyMode ? items.filter((story) => !story.adultOnly) : items
    return [...visible.filter((story) => story.progress !== 'COMPLETED'), ...visible.filter((story) => story.progress === 'COMPLETED')]
  }, [storyShelf, shelfKey, safetyMode])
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

      {(tab === 'stories' || tab === 'outfits') && (
        <HomeFollowFilter followedOnly={followedOnly} onChange={selectFollowed} panelId={`home-panel-${tab}`} />
      )}

      <div role="tabpanel" id="home-panel-characters" className="home-characters-panel" aria-labelledby="home-tab-characters" hidden={tab !== 'characters'}>
        {narrowed && (
          <div className="home-filter-applied" role="group" aria-label={t('filter.applied')}>
            {activeFacets.map((tag) => (
              <button key={tag} type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} aria-label={t('filter.remove', { label: labels.get(tag) })} onClick={() => updateFilter(activeFacets.filter((value) => value !== tag))}>
                <span>{labels.get(tag)}<HomeIcon name="close" /></span>
              </button>
            ))}
          </div>
        )}
        {filterOpen && <HomeFilterModal facets={facets} characters={characters} selected={activeFacets} onApply={applyFilter} onClose={() => setFilterOpen(false)} />}

        {search && !loading && !error && <p className="home-search-summary" role="status">{t('home.discovery.searchResults', { query: search, count: results.length })}</p>}

        {loading ? (
          <div className="home-loading" role="status"><span>{t('home.discovery.loading')}</span><div className="home-loading-tiles" aria-hidden="true"><div /><div /><div /></div></div>
        ) : error ? (
          <div className="home-discovery-empty" role="alert"><p>{t('home.discovery.loadError')}</p><button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} onClick={onRetry}>{t('home.discovery.retry')}</button></div>
        ) : characters.length === 0 ? (
          <div className="home-discovery-empty"><p>{t(search ? 'home.discovery.noResults' : 'home.emptyCharacters')}</p></div>
        ) : (
          <div id="home-character-shelves">
            {!narrowed && !search && <>
              <HomeBannerSlider />
              <StoriesShelf followed={shelfFollowed} stories={shelfStories} onSeeMore={() => { selectFollowed(shelfFollowed); selectTab('stories') }} />
              <CharacterShelf title={t(taste.unmet ? 'taste.shelfUnmet' : 'taste.shelf')} characters={taste.characters} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />
              <CharacterShelf title={t('home.recentJoined')} characters={characters.filter((character) => character.publishedAt).slice(0, 4)} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />
            </>}
            {!narrowed && !search && featured && (
              <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className="home-discovery-hero" onClick={() => updateFilter([NEIGHBOR_CONCEPT])}>
                <div className="home-hero-photo"><CharacterMedia character={featured} reducedData={reducedData} safetyMode={safetyMode} hero /></div>
                <div className="home-hero-copy"><h2>{t('home.discovery.heroTitle')}</h2><span>{t('home.discovery.heroAction')}<HomeIcon name="chevron" /></span></div>
              </button>
            )}
            {narrowed ? (
              results.length > 0 ? (
                <CharacterShelf flat title={t('filter.results')} characters={results} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />
              ) : (
                <div className="home-discovery-empty" role="status"><p>{t('filter.noMatch')}</p><button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} onClick={() => updateFilter([])}>{t('filter.reset')}</button></div>
              )
            ) : groups.map((group) => <CharacterShelf key={group.id} title={group.label || t('home.discovery.shelves.other')} characters={group.items} labels={labels} reducedData={reducedData} safetyMode={safetyMode} />)}
          </div>
        )}
        {!search && !narrowed && !loading && !error && <div className="home-secondary-content"><NewOutfitsRow hideWhenEmpty safetyMode={safetyMode} /></div>}

        {facets.length > 0 && (
          <div className="home-filter-float">
            <button type="button" style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }} className={narrowed ? 'is-active' : ''} aria-haspopup="dialog"
              aria-label={narrowed ? t('filter.openActive', { count: activeFacets.length }) : t('filter.title')} onClick={() => setFilterOpen(true)}>
              <HomeIcon name="filter" />{t('filter.title')}{narrowed && <b>{activeFacets.length}</b>}
            </button>
          </div>
        )}
      </div>

      <div role="tabpanel" id="home-panel-concepts" aria-labelledby="home-tab-concepts" hidden={tab !== 'concepts'}>{tab === 'concepts' && <GroupChatList />}</div>

      <div role="tabpanel" id="home-panel-stories" aria-labelledby="home-tab-stories" hidden={tab !== 'stories'} className="home-stories-panel">{tab === 'stories' && <HomeStoryGrid showEmpty safetyMode={safetyMode} followedOnly={followedOnly} />}</div>

      <div role="tabpanel" id="home-panel-outfits" aria-labelledby="home-tab-outfits" hidden={tab !== 'outfits'}>{tab === 'outfits' && <HomeOutfitGrid key={`${userId || 'guest'}:${followedOnly}`} safetyMode={safetyMode} followedOnly={followedOnly} />}</div>
    </div>
  )
}
