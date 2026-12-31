import { useEffect, useMemo, useRef, useState } from 'react'
import type { Filters } from '../App'
import { defaultFilters } from '../App'
import type { Data } from '../lib/useData'
import { fmtDate, outfits, thumb } from '../lib/useData'
import { buildHairFacets, effectiveHair, HAIR_FIELDS } from '../lib/hair'
import { findSimilarOutfits } from '../lib/similar'
import { useI18n } from '../lib/i18n'
import { itemShare } from '../lib/share'
import { closeWithHero, findOutfitThumb, openWithHero } from '../lib/viewTransition'
import type { HairFile, HairTag, SplitsFile } from '../types'
import FitsCalendar from './FitsCalendar'
import LinkShareButton from './LinkShareButton'
import OutfitModal from './OutfitModal'
import TimelapsePlayer, { type TimelapseFrame } from './TimelapsePlayer'

const PAGE = 60
type Layout = 'grid' | 'calendar'
const LAYOUT_KEY = 'fits-layout'
// 「今日この頃」(anniv) で今日の前後何日まで含めるか。±3日 = 7日幅
const ANNIV_WINDOW = 3

const norm = (s: string) => s.normalize('NFKC').toLowerCase()
const pad2 = (n: number) => String(n).padStart(2, '0')

// 各月1日までの累積日数（非閏年基準）。月日→「年内通算日」変換に使う
const CUM_DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
const dayOfYear = (month: number, day: number) => CUM_DAYS[month - 1] + day
// 年をまたぐ最短日数差（12/31 と 1/1 を1日差として扱う）
const circularDayDist = (a: number, b: number) => {
  const d = Math.abs(a - b)
  return Math.min(d, 365 - d)
}

type Props = {
  data: Data
  filters: Filters
  setFilters: (f: Filters) => void
  openOutfitKey: string | null
  setOpenOutfitKey: (key: string | null) => void
  splits: SplitsFile
  hair: HairFile
  onAssign: (baseId: string, outfitKey: string, subKey: string | null) => void
  onCreateSub: (baseId: string, label: string, outfitKey: string) => void
  onMoveOutfit: (baseId: string, outfitKey: string, targetId: string | null) => void
  onSetHair: (outfitKey: string, tag: HairTag) => void
  onOpenOrbit: () => void
}

const preloadOrbitView = () => void import('./OrbitView')

// 髪フィルタ各軸を Filters のキーへ対応づける
const HAIR_FILTER_KEY = {
  color: 'hairColor',
  style: 'hairStyle',
  hat: 'hat',
} as const

export default function FitsView({
  data,
  filters,
  setFilters,
  openOutfitKey,
  setOpenOutfitKey,
  splits,
  hair,
  onAssign,
  onCreateSub,
  onMoveOutfit,
  onSetHair,
  onOpenOrbit,
}: Props) {
  const { t } = useI18n()
  const years = useMemo(() => {
    const ys = new Set<number>()
    for (const o of outfits) ys.add(Number(o.date.slice(0, 4)))
    return [...ys].sort((a, b) => b - a)
  }, [])

  const monthsForYear = useMemo(() => {
    if (filters.year == null) return []
    const ms = new Set<number>()
    for (const o of outfits) {
      if (o.date.startsWith(String(filters.year))) ms.add(Number(o.date.slice(5, 7)))
    }
    return [...ms].sort((a, b) => a - b)
  }, [filters.year])

  const hairFacets = useMemo(
    () => buildHairFacets(hair, outfits.map((o) => o.key)),
    [hair],
  )

  // 「今日この頃」用に、ページを開いた日の年内通算日を基準にする
  const todayDoy = useMemo(() => {
    const now = new Date()
    return dayOfYear(now.getMonth() + 1, now.getDate())
  }, [])

  const filtered = useMemo(() => {
    const q = norm(filters.q.trim())
    const list = outfits.filter((o) => {
      if (filters.anniv) {
        const m = Number(o.date.slice(5, 7))
        const d = Number(o.date.slice(8, 10))
        if (circularDayDist(dayOfYear(m, d), todayDoy) > ANNIV_WINDOW) return false
      }
      if (filters.from && o.date < filters.from) return false
      if (filters.to && o.date > filters.to) return false
      if (filters.year != null) {
        const prefix =
          filters.month != null
            ? `${filters.year}-${pad2(filters.month)}`
            : String(filters.year)
        if (!o.date.startsWith(prefix)) return false
      }
      if (filters.itemId != null) {
        if (!data.outfitItemIds.get(o.key)?.has(filters.itemId)) return false
      }
      if (filters.itemIds.length > 0) {
        const ids = data.outfitItemIds.get(o.key)
        if (!ids || !filters.itemIds.every((id) => ids.has(id))) return false
      }
      if (filters.hairColor || filters.hairStyle || filters.hat) {
        const tag = effectiveHair(hair, o.key)
        if (filters.hairColor && tag.color !== filters.hairColor) return false
        if (filters.hairStyle && tag.style !== filters.hairStyle) return false
        if (filters.hat && tag.hat !== filters.hat) return false
      }
      if (q) {
        const labels = [...(data.outfitItemIds.get(o.key) ?? [])]
          .map((id) => data.itemMap.get(id)?.label ?? '')
          .join(' ')
        const hay = norm(
          `${o.title} ${o.comment} ${o.images.map((i) => i.caption).join(' ')} ${labels}`,
        )
        if (!hay.includes(q)) return false
      }
      return true
    })
    // outfits は新しい順が基準。古い順は反転、スキ順はスキ数降順（同数は新しい順）
    if (filters.sort === 'old') list.reverse()
    else if (filters.sort === 'like')
      list.sort((a, b) => b.like - a.like || (a.date < b.date ? 1 : -1))
    return list
  }, [data, filters, hair, todayDoy])

  const [shown, setShown] = useState(PAGE)
  const [timelapseFrames, setTimelapseFrames] = useState<TimelapseFrame[] | null>(null)
  // スマホでは絞り込み操作群を畳んで、写真グリッドをすぐ見られるようにする（PC では常に展開）
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [layout, setLayout] = useState<Layout>(() => {
    try {
      return localStorage.getItem(LAYOUT_KEY) === 'calendar' ? 'calendar' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const sentinelRef = useRef<HTMLDivElement>(null)

  const outfitMap = useMemo(() => new Map(outfits.map((o) => [o.key, o])), [])
  const openOutfit = openOutfitKey ? outfitMap.get(openOutfitKey) : null
  const openFilteredIndex = openOutfitKey
    ? filtered.findIndex((o) => o.key === openOutfitKey)
    : -1
  const similarOutfits = useMemo(
    () => (openOutfit ? findSimilarOutfits(openOutfit, data, hair, 6) : []),
    [openOutfit, data, hair],
  )

  const startTimelapse = () => {
    // 絞り込み結果を時系列昇順で再生（画像のないコーデは除外）
    const frames = [...filtered]
      .sort((a, b) => (a.publishAt < b.publishAt ? -1 : 1))
      .filter((o) => o.images[0])
      .map((o) => ({
        key: o.key,
        no: o.no,
        date: o.date,
        url: o.images[0].url,
        items: [...(data.outfitItemIds.get(o.key) ?? [])]
          .map((id) => data.itemMap.get(id)?.label ?? '')
          .filter(Boolean)
          .join('  /  '),
        like: o.like,
      }))
    if (frames.length >= 2) setTimelapseFrames(frames)
  }

  const openRandom = () => {
    // 絞り込み結果から1枚をランダムに開く（鑑賞中の1枚は避けて確実に切り替える）
    const pool =
      openOutfitKey && filtered.length > 1
        ? filtered.filter((o) => o.key !== openOutfitKey)
        : filtered
    if (pool.length === 0) return
    const pick = pool[Math.floor(Math.random() * pool.length)]
    setOpenOutfitKey(pick.key)
  }

  useEffect(() => {
    setShown(PAGE)
  }, [filters])

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, layout)
    } catch {
      // 保存できなくても、このタブ内では切り替えが効く
    }
  }, [layout])

  const openOutfitFrom = (key: string, from: HTMLElement | null) =>
    openWithHero(from, () => setOpenOutfitKey(key))
  const closeOutfit = () =>
    closeWithHero(openOutfitKey ? findOutfitThumb(openOutfitKey) : null, () =>
      setOpenOutfitKey(null),
    )

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setShown((s) => s + PAGE)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [layout])

  const activeItem = filters.itemId ? data.itemMap.get(filters.itemId) : null
  const share = activeItem && !filters.itemIds.length ? itemShare(activeItem.id) : null
  const activeItems = filters.itemIds
    .map((id) => data.itemMap.get(id))
    .filter((item): item is NonNullable<typeof item> => item != null)
  const hasFilter =
    filters.from ||
    filters.to ||
    filters.year != null ||
    filters.itemId ||
    filters.itemIds.length > 0 ||
    filters.hairColor ||
    filters.hairStyle ||
    filters.hat ||
    filters.q ||
    filters.anniv

  // スマホの「絞り込み」ボタンに出すバッジ用。期間・髪・検索など畳んだ操作群の中で有効な数
  const collapsedFilterCount =
    (filters.year != null || filters.from || filters.to || filters.anniv ? 1 : 0) +
    (filters.q ? 1 : 0) +
    (filters.hairColor ? 1 : 0) +
    (filters.hairStyle ? 1 : 0) +
    (filters.hat ? 1 : 0)

  return (
    <main>
      <div className="filterbar">
        <button
          className="filter-toggle"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((o) => !o)}
        >
          <span className="jp">{t('絞り込み・検索')}</span>
          {collapsedFilterCount > 0 && (
            <span className="filter-toggle-count mono">{collapsedFilterCount}</span>
          )}
          <span className="filter-toggle-caret" aria-hidden="true">
            {filtersOpen ? '▲' : '▼'}
          </span>
        </button>

        <div className={filtersOpen ? 'filter-collapsible open' : 'filter-collapsible'}>
        <div className="filter-row">
          <button
            className={
              filters.year == null && !filters.from && !filters.to && !filters.anniv
                ? 'chip active'
                : 'chip'
            }
            onClick={() =>
              setFilters({ ...filters, year: null, month: null, from: '', to: '', anniv: false })
            }
          >
            ALL
          </button>
          {years.map((y) => (
            <button
              key={y}
              className={filters.year === y ? 'chip active' : 'chip'}
              onClick={() =>
                setFilters({
                  ...filters,
                  year: filters.year === y ? null : y,
                  month: null,
                  from: '',
                  to: '',
                  anniv: false,
                })
              }
            >
              <span className="mono">{y}</span>
            </button>
          ))}
          <button
            className={filters.anniv ? 'chip active' : 'chip'}
            onClick={() =>
              setFilters({
                ...filters,
                anniv: !filters.anniv,
                year: null,
                month: null,
                from: '',
                to: '',
              })
            }
            title={t('過去の同じ時期（今日の前後3日）に着ていた服を横断')}
          >
            <span className="jp">{t('今日この頃')}</span>
          </button>
          {filters.year != null && (
            <span className="month-chips">
              {monthsForYear.map((m) => (
                <button
                  key={m}
                  className={filters.month === m ? 'chip sm active' : 'chip sm'}
                  onClick={() =>
                    setFilters({ ...filters, month: filters.month === m ? null : m })
                  }
                >
                  <span className="mono">{m}</span>
                  <span className="jp">{t('月')}</span>
                </button>
              ))}
            </span>
          )}
        </div>

        <div className="filter-row">
          <label className="range jp">
            <input
              type="date"
              value={filters.from}
              onChange={(e) =>
                setFilters({ ...filters, from: e.target.value, year: null, month: null, anniv: false })
              }
            />
            <span className="range-sep">→</span>
            <input
              type="date"
              value={filters.to}
              onChange={(e) =>
                setFilters({ ...filters, to: e.target.value, year: null, month: null, anniv: false })
              }
            />
          </label>
          <input
            className="search jp"
            type="search"
            placeholder={t('ブランド・アイテム・メモで検索')}
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
          <select
            className="select"
            value={filters.sort}
            onChange={(e) => setFilters({ ...filters, sort: e.target.value as Filters['sort'] })}
            title={t('並び替え')}
          >
            <option value="new">{t('新しい順')}</option>
            <option value="old">{t('古い順')}</option>
            <option value="like">{t('スキ順')}</option>
          </select>
        </div>

        {hairFacets.length > 0 && (
          <div className="filter-row hair-row">
            {hairFacets.map((facet) => {
              const filterKey = HAIR_FILTER_KEY[facet.field]
              const active = filters[filterKey]
              const label = HAIR_FIELDS.find((f) => f.key === facet.field)!.label
              return (
                <span key={facet.field} className="hair-group">
                  <span className="hair-group-label jp">{t(label)}</span>
                  {facet.values.map(({ value, count }) => (
                    <button
                      key={value}
                      className={active === value ? 'chip sm active' : 'chip sm'}
                      onClick={() =>
                        setFilters({
                          ...filters,
                          [filterKey]: active === value ? null : value,
                        })
                      }
                    >
                      <span className="jp">{t(value)}</span>
                      <span className="chip-count mono">{count}</span>
                    </button>
                  ))}
                </span>
              )
            })}
          </div>
        )}

        </div>

        <div className="filter-row status-row">
          {activeItem && (
            <button
              className="chip item-chip active"
              onClick={() => setFilters({ ...filters, itemId: null, itemIds: [] })}
              title={t('アイテム絞り込みを解除')}
            >
              <span className="chip-cat mono">{activeItem.category}</span>
              {activeItem.label} ✕
            </button>
          )}
          {share && (
            <LinkShareButton
              title={share.title}
              label="このアイテムの着用一覧を共有"
              path={share.path}
            />
          )}
          {activeItems.length > 0 && (
            <button
              className="chip item-chip active"
              onClick={() => setFilters({ ...filters, itemId: null, itemIds: [] })}
              title={t('ペア絞り込みを解除')}
            >
              {activeItems.map((item, index) => (
                <span key={item.id} className="pair-chip-part">
                  <span className="chip-cat mono">{item.category}</span>
                  {item.label}
                  {index < activeItems.length - 1 ? ' + ' : ''}
                </span>
              ))}
              ✕
            </button>
          )}
          <span className="result-count">
            <span className="mono">{filtered.length}</span>
            <span className="jp">{t('件')}</span>
            {hasFilter && (
              <button className="link jp" onClick={() => setFilters(defaultFilters)}>
                {t('すべて解除')}
              </button>
            )}
          </span>
          <button
            className="chip"
            onClick={openRandom}
            disabled={filtered.length === 0}
            title={t('絞り込んだ中からランダムに1枚開く')}
          >
            🎲 <span className="jp">{t('ランダム')}</span>
          </button>
          <button
            className="chip"
            onClick={startTimelapse}
            disabled={filtered.length < 2}
            title={t('絞り込んだコーデを時系列で連続再生')}
          >
            ▶ <span className="jp">{t('タイムラプス')}</span>
          </button>
          <div className="view-toggle fits-view-toggle" role="group" aria-label={t('表示の切り替え')}>
            <button
              type="button"
              className={layout === 'grid' ? 'view-toggle-btn active' : 'view-toggle-btn'}
              onClick={() => setLayout('grid')}
              aria-pressed={layout === 'grid'}
              title={t('グリッド表示')}
            >
              <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true">
                <rect x="1" y="1" width="5.5" height="5.5" rx="1" />
                <rect x="8.5" y="1" width="5.5" height="5.5" rx="1" />
                <rect x="1" y="8.5" width="5.5" height="5.5" rx="1" />
                <rect x="8.5" y="8.5" width="5.5" height="5.5" rx="1" />
              </svg>
            </button>
            <button
              type="button"
              className={layout === 'calendar' ? 'view-toggle-btn active' : 'view-toggle-btn'}
              onClick={() => setLayout('calendar')}
              aria-pressed={layout === 'calendar'}
              title={t('カレンダー表示')}
            >
              <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true">
                <path d="M3 1.5h1.5V3h6V1.5H12V3h.5A1.5 1.5 0 0 1 14 4.5v8a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 1 12.5v-8A1.5 1.5 0 0 1 2.5 3H3V1.5ZM2.5 6.5v6h10v-6h-10Z" />
                <rect x="4" y="8" width="2" height="2" rx="0.4" />
                <rect x="7" y="8" width="2" height="2" rx="0.4" />
              </svg>
            </button>
          </div>
          <button
            className="chip orbit-entry"
            onClick={onOpenOrbit}
            onMouseEnter={preloadOrbitView}
            onFocus={preloadOrbitView}
            title={t('出勤服を3Dタイムラインで辿る')}
          >
            <span className="orbit-entry-dot" aria-hidden="true" />
            <span className="mono">OOTD ORBIT</span>
            <span className="orbit-entry-mode mono">3D</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="empty jp">{t('条件に合うコーデがありません')}</p>
      ) : layout === 'calendar' ? (
        <FitsCalendar
          outfits={filtered}
          focusDate={openOutfit?.date ?? null}
          onOpen={openOutfitFrom}
        />
      ) : (
        <div className="grid">
          {filtered.slice(0, shown).map((o, i) => {
            const byLike = filters.sort === 'like'
            return (
              <button
                key={o.key}
                className={byLike ? 'card rank-card' : 'card'}
                data-outfit-key={o.key}
                onClick={(e) => openOutfitFrom(o.key, e.currentTarget.querySelector('img'))}
              >
                {byLike && (
                  <span className={'rank-badge mono' + (i < 3 ? ' rank-top' : '')}>{i + 1}</span>
                )}
                {o.images[0] ? (
                  <img
                    src={thumb(o.images[0].url, 480)}
                    alt={o.title}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <span className="card-placeholder jp">no image</span>
                )}
                <span className="card-meta mono">
                  {byLike ? (
                    <>
                      <span className="rank-like">♡ {o.like}</span>
                      <span className="card-no">{fmtDate(o.date)}</span>
                    </>
                  ) : (
                    <>
                      <span>{fmtDate(o.date)}</span>
                      {o.no != null && <span className="card-no">#{o.no}</span>}
                    </>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      )}
      {layout === 'grid' && shown < filtered.length && (
        <div ref={sentinelRef} className="sentinel" />
      )}

      {timelapseFrames && (
        <TimelapsePlayer frames={timelapseFrames} onClose={() => setTimelapseFrames(null)} />
      )}

      {openOutfit && (
        <OutfitModal
          outfit={openOutfit}
          data={data}
          splits={splits}
          hair={hair}
          similarOutfits={similarOutfits}
          onOpenSimilar={(key) => setOpenOutfitKey(key)}
          onAssign={onAssign}
          onCreateSub={onCreateSub}
          onMoveOutfit={onMoveOutfit}
          onSetHair={onSetHair}
          onClose={closeOutfit}
          onPrev={
            openFilteredIndex > 0
              ? () => setOpenOutfitKey(filtered[openFilteredIndex - 1].key)
              : undefined
          }
          onNext={
            openFilteredIndex >= 0 && openFilteredIndex < filtered.length - 1
              ? () => setOpenOutfitKey(filtered[openFilteredIndex + 1].key)
              : undefined
          }
          onItemClick={(id) => {
            // setFilters はモーダルも閉じる。別の遷移を重ねると古い filters で上書きされる。
            setFilters({ ...filters, itemId: id, itemIds: [] })
            window.scrollTo({ top: 0 })
          }}
        />
      )}
    </main>
  )
}
