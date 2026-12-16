import { useEffect, useRef, useState, type PointerEvent } from 'react'
import KokiHuntTitle from './KokiHuntTitle'
import GameFullscreenButton from './GameFullscreenButton'
import GameShareButton from './GameShareButton'
import { scrollGameToTop } from '../lib/gameFullscreen'
import { useI18n } from '../lib/i18n'
import {
  act,
  ATTACKS,
  WEAPONS,
  type Weapon,
  cameraRelativeMove,
  createBattle,
  DUELS,
  HUNTS,
  HUNT_TITLE,
  joystickVector,
  loadRecords,
  saveRecord,
  tickBattle,
  type Action,
  type Battle,
  type Hunt,
  type Point,
  type Signal,
} from '../lib/kokiHunt'
import { PLAYER_LOOKS, RIVAL_LOOKS, loadHuntPhoto, photoUrl, type HuntLook } from '../lib/kokiHuntLooks'
import { makeHunter } from './kokiHuntCreatures'
import { makeMonster } from './kokiHuntMonster'
import { makeHuntScene, previewMonster, type HuntActors } from './kokiHuntScene'
import { GROUND_SCALE, loadLandscape, type Landscape } from './kokiHuntWorld3d'
import './kokiHunt.css'

const MOVES: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
}
const MOVE_KEYS: Record<string, string> = {
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  KeyW: 'ArrowUp',
  KeyS: 'ArrowDown',
  KeyA: 'ArrowLeft',
  KeyD: 'ArrowRight',
}
const ACTION_KEYS: Record<string, Action> = { KeyJ: 'slash', KeyK: 'heavy', KeyH: 'dodge', Space: 'dodge' }
const WEAPON_HINTS: Record<Weapon, string> = { 剣: 'バランス', 大剣: '長い間合い', 斧: '高威力', バッグ: '連打向き' }
const ACTIONS = [
  { action: 'slash', label: '斬撃', key: 'J' },
  { action: 'heavy', label: '強撃', key: 'K' },
  { action: 'dodge', label: '回避', key: 'H / Space' },
] as const
type Stick = { pointer: number; center: Point; travel: number; vector: Point }
const SIGNALS: Record<Signal, string> = {
  slash: '斬撃が命中',
  heavy: '強撃が命中',
  miss: '間合いの外',
  dodge: '回避した',
  hurt: '攻撃を受けた',
  tired: 'スタミナ不足',
}
function keyCode(event: KeyboardEvent) {
  if (event.code) return event.code
  if (event.key === ' ') return 'Space'
  return /^[a-z]$/i.test(event.key) ? 'Key' + event.key.toUpperCase() : event.key
}

function formatTime(seconds: number) {
  const tenths = Math.round(seconds * 10)
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`
}

function HuntIcon({ hunt }: { hunt: Hunt }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || hunt.duel) return
    let active = true,
      dispose: (() => void) | undefined
    makeMonster(hunt.id)
      .then((model) => {
        if (active) dispose = previewMonster(canvas, createBattle(hunt), model)
      })
      .catch(() => {
        if (active) canvas.hidden = true
      })
    return () => {
      active = false
      dispose?.()
    }
  }, [hunt])
  if (!hunt.duel) return <canvas className="fm-beast" ref={ref} aria-hidden="true" />
  const look = RIVAL_LOOKS[hunt.id]
  // Keep the full coat centered even for archive photos with transparent side margins.
  const [left, top, width, height] = look.crop
  return (
    <span className="koki-hunt-portrait" style={{ aspectRatio: `${width} / ${height}` }}>
      <img
        alt=""
        src={photoUrl(look)}
        style={{ height: `${(240 / height) * 100}%`, left: `${(-left / width) * 100}%`, top: `${(-top / height) * 100}%` }}
      />
    </span>
  )
}

function Meter({ label, value, max, kind }: { label: string; value: number; max: number; kind: string }) {
  const rounded = Math.ceil(value)
  return (
    <div className="koki-hunt-meter" data-kind={kind}>
      <span>
        {label}{' '}
        <b>
          {rounded}/{max}
        </b>
      </span>
      <progress aria-label={label} max={max} value={rounded} />
    </div>
  )
}

function Arena({
  hunt,
  look,
  actors,
  landscape,
  onExit,
  onComplete,
}: {
  hunt: Hunt
  look: HuntLook
  landscape: Landscape
  actors: HuntActors
  onExit: () => void
  onComplete: (battle: Battle) => void
}) {
  const { t } = useI18n()
  const [hud, setHud] = useState(() => createBattle(hunt, Array.isArray(actors) ? '剣' : actors.hunter.weapon))
  const [locked, setLocked] = useState(true)
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null)
  const turning = useRef(new Set<string>())
  const [paused, setPaused] = useState(false)
  const [graphicsError, setGraphicsError] = useState(false)
  const isPaused = useRef(false)
  const battle = useRef(hud)
  const canvas = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<ReturnType<typeof makeHuntScene> | null>(null)
  const keys = useRef(new Map<string, string>())
  const stick = useRef<Stick | null>(null)
  const stickZone = useRef<HTMLDivElement>(null)
  const completion = useRef(onComplete)

  useEffect(() => {
    completion.current = onComplete
  }, [onComplete])

  function movement(): Point {
    const next = stick.current?.vector ?? { x: 0, y: 0 }
    if (!stick.current) {
      for (const key of new Set(keys.current.values())) {
        next.x += MOVES[key].x
        next.y += MOVES[key].y
      }
    }
    return cameraRelativeMove(next, sceneRef.current?.yaw ?? 0)
  }

  function useAction(action: Action) {
    if (isPaused.current || document.hidden) return
    battle.current = act(battle.current, action, movement())
  }

  function toggleLock() {
    if (isPaused.current || !sceneRef.current) return
    sceneRef.current.orbit.toggle()
    setLocked(sceneRef.current.orbit.locked)
    canvas.current?.focus({ preventScroll: true })
  }

  function orbit(dx: number, dy: number) {
    sceneRef.current?.orbit.orbit(dx, dy)
    setLocked(false)
  }

  function lookAround(e: PointerEvent<HTMLCanvasElement>) {
    const origin = drag.current
    if (!origin || e.pointerId !== origin.pointer || isPaused.current) return
    const dx = e.clientX - origin.x,
      dy = e.clientY - origin.y
    if (Math.hypot(dx, dy) < 2) return
    const scale = Math.PI / Math.max(320, e.currentTarget.clientWidth * 0.58)
    orbit(dx * scale, dy * 0.005)
    origin.x = e.clientX
    origin.y = e.clientY
  }

  function clearMovement() {
    drag.current = null
    turning.current.clear()
    keys.current.clear()
    const pointer = stick.current?.pointer
    stick.current = null
    const zone = stickZone.current
    if (!zone) return
    zone.style.removeProperty('--stick-x')
    zone.style.removeProperty('--stick-y')
    delete zone.dataset.active
    if (pointer !== undefined && zone.hasPointerCapture(pointer)) zone.releasePointerCapture(pointer)
  }

  function pause(next: boolean) {
    isPaused.current = next
    clearMovement()
    setPaused(next)
    if (!next) canvas.current?.focus({ preventScroll: true })
  }

  function moveStick(e: PointerEvent<HTMLDivElement>) {
    const active = stick.current
    if (!active || e.pointerId !== active.pointer) return
    const offset = { x: e.clientX - active.center.x, y: e.clientY - active.center.y }
    active.vector = joystickVector(offset, active.travel)
    e.currentTarget.style.setProperty('--stick-x', `${active.vector.x * active.travel}px`)
    e.currentTarget.style.setProperty('--stick-y', `${active.vector.y * active.travel}px`)
  }

  function grabStick(e: PointerEvent<HTMLDivElement>) {
    if (isPaused.current || stick.current || e.button !== 0) return
    e.preventDefault()
    const zone = e.currentTarget
    const rect = zone.getBoundingClientRect()
    stick.current = {
      pointer: e.pointerId,
      center: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      travel: rect.width * 0.27,
      vector: { x: 0, y: 0 },
    }
    zone.setPointerCapture(e.pointerId)
    zone.dataset.active = 'true'
    moveStick(e)
  }

  function releaseStick(e: PointerEvent<HTMLDivElement>) {
    if (stick.current?.pointer !== e.pointerId) return
    stick.current = null
    e.currentTarget.style.removeProperty('--stick-x')
    e.currentTarget.style.removeProperty('--stick-y')
    delete e.currentTarget.dataset.active
  }

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let scene: ReturnType<typeof makeHuntScene>
    try {
      scene = makeHuntScene(element, battle.current, look, actors, landscape)
      sceneRef.current = scene
    } catch (error) {
      console.error(error)
      setGraphicsError(true)
      return
    }
    const portrait = window.matchMedia('(orientation: portrait)')
    element.focus({ preventScroll: true })

    let frame = 0
    let previous = 0
    let lastHud = 0
    let slowMotion = 0,
      finalShot = 0
    function paint(now: number) {
      const dt = previous > 0 ? Math.min((now - previous) / 1000, 0.05) : 0
      previous = now
      if (!isPaused.current && !document.hidden) {
        const turn = Number(turning.current.has('KeyE')) - Number(turning.current.has('KeyQ'))
        if (turn) orbit(turn * dt * 2.65, 0)
        const before = battle.current
        const elapsed = dt - Math.min(slowMotion, dt) * 0.68
        slowMotion = Math.max(0, slowMotion - dt)
        // フレームが落ちても高速の突進が当たり判定を飛び越えないよう分割する。
        const steps = Math.max(1, Math.ceil(elapsed / 0.017))
        const input = movement()
        for (let i = 0; i < steps; i += 1) battle.current = tickBattle(battle.current, input, elapsed / steps)
        if (battle.current.monsterHp < before.monsterHp) slowMotion = battle.current.signal === 'heavy' ? 0.09 : 0.05
      }
      const current = battle.current
      scene.render(current, dt, isPaused.current)
      if (current.result && !isPaused.current) finalShot += dt
      if (finalShot > 0.95) {
        completion.current(current)
        return
      }
      if (!isPaused.current && now - lastHud >= 80) {
        lastHud = now
        setHud(current)
      }
      frame = requestAnimationFrame(paint)
    }
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const code = keyCode(event)
      if (code === 'KeyP' && !event.repeat) pause(!isPaused.current)
      if (isPaused.current) return
      if (code === 'KeyR' && !event.repeat) toggleLock()
      if (code === 'KeyQ' || code === 'KeyE') turning.current.add(code)
      const move = MOVE_KEYS[code]
      const action = ACTION_KEYS[code]
      if ((!move && !action) || isPaused.current) return
      if (code === 'Space' && event.target instanceof HTMLButtonElement) return
      event.preventDefault()
      if (move) keys.current.set(code, move)
      if (action && !event.repeat) useAction(action)
    }
    const up = (event: KeyboardEvent) => {
      const code = keyCode(event)
      keys.current.delete(code)
      turning.current.delete(code)
    }
    const zoom = (e: WheelEvent) => {
      if (isPaused.current || e.ctrlKey) return
      e.preventDefault()
      scene.orbit.dolly(e.deltaY * 0.003)
    }
    element.addEventListener('wheel', zoom, { passive: false })
    const onVisibility = () => {
      if (document.hidden) pause(true)
    }
    const onRotate = () => pause(true)
    const contextLost = (event: Event) => {
      event.preventDefault()
      pause(true)
    }
    portrait.addEventListener('change', onRotate)
    element.addEventListener('webglcontextlost', contextLost)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clearMovement)
    document.addEventListener('visibilitychange', onVisibility)
    frame = requestAnimationFrame(paint)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      portrait.removeEventListener('change', onRotate)
      element.removeEventListener('wheel', zoom)
      element.removeEventListener('webglcontextlost', contextLost)
      window.removeEventListener('blur', clearMovement)
      document.removeEventListener('visibilitychange', onVisibility)
      sceneRef.current = null
      scene.dispose()
    }
  }, [hunt, look, actors, landscape])

  const warning = hud.phase === 'windup' || hud.phase === 'strike'
  const opening = hud.phase === 'recover'
  const range = Math.hypot(hud.monster.x - hud.player.x, hud.monster.y - hud.player.y)
  const guidance = range <= ATTACKS[hud.weapon].slash.range ? '反撃のチャンス' : '間合いを詰めよう'
  const warningText =
    hud.pattern === 'glide' ? '滑空！ 横へ回避' : hud.pattern === 'pounce' ? '跳びかかり！ 円の外へ' : '攻撃範囲から離れよう'
  const signal = hud.signal === 'slash' && hud.weapon === 'バッグ' ? '攻撃が命中' : hud.signal && SIGNALS[hud.signal]
  const notice = paused ? '一時停止中' : warning ? warningText : (signal ?? (opening ? '反撃のチャンス' : guidance))

  return (
    <section className="koki-hunt-arena" data-hunt={hunt.id}>
      <div className="koki-hunt-arena-head">
        <div>
          <p className="koki-hunt-kicker">{t(hunt.place)}</p>
          <span className="koki-hunt-time">{formatTime(hud.elapsed)}</span>
        </div>
        <div className="koki-hunt-arena-nav">
          <button disabled={graphicsError} onClick={() => pause(!isPaused.current)}>
            {t(paused ? '再開' : '一時停止')}
          </button>
          <button onClick={onExit}>{t('クエスト一覧')}</button>
          <GameFullscreenButton className="koki-hunt-arena-fullscreen" />
        </div>
      </div>
      {graphicsError ? (
        <div className="koki-hunt-webgl-error" role="alert">
          <b>WebGL 2</b>
          <p>{t('3D描画を開始できません。WebGL 2 を使えるブラウザで開いてください。')}</p>
        </div>
      ) : (
        <>
          <div className="koki-hunt-board" data-hit={hud.impact > 0 && !hud.impactedMonster}>
            <div className="fm-radar" aria-hidden="true">
              <span>N</span>
              <i />
              <small>{(range * GROUND_SCALE).toFixed(1)} m</small>
            </div>
            <div className="fm-target" aria-hidden="true">
              <span>{(range * GROUND_SCALE).toFixed(1)} m</span>
              <i />
              {hud.impact > 0 && hud.impactedMonster && <b>{hud.damage}</b>}
            </div>
            <button className="fm-lock" aria-pressed={locked} disabled={paused} onClick={toggleLock}>
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <circle cx="10" cy="10" r="6.5" />
                <circle cx="10" cy="10" r="1.4" />
                <path d="M10 0v5m0 10v5M0 10h5m10 0h5" />
              </svg>
              {t(locked ? 'ロックオン' : '自由視点')} <kbd>R</kbd>
            </button>
            <div className="koki-hunt-meters">
              <span className="fm-hud-portrait" aria-hidden="true">
                <img src={photoUrl(look)} alt="" />
              </span>
              <Meter label="koki HP" value={hud.hp} max={100} kind="player" />
              <Meter label={t('スタミナ')} value={hud.stamina} max={100} kind="stamina" />
              <Meter label={`${t(hunt.name)} HP`} value={hud.monsterHp} max={hunt.hp} kind="monster" />
            </div>
            {paused && (
              <div className="fm-pause">
                <button className="koki-hunt-primary" onClick={() => pause(false)}>
                  ▶ {t('再開')}
                </button>
              </div>
            )}
            <canvas
              className="koki-hunt-field"
              ref={canvas}
              width={880}
              height={495}
              tabIndex={0}
              aria-label={t('狩猟フィールド')}
              aria-describedby="koki-hunt-controls"
              onPointerDown={(e) => {
                if (isPaused.current || drag.current || e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY }
              }}
              onPointerMove={lookAround}
              onLostPointerCapture={(e) => {
                if (drag.current?.pointer === e.pointerId) drag.current = null
              }}
            />
            <div className="koki-hunt-controls" id="koki-hunt-controls">
              <p>
                <kbd>WASD</kbd> {t('移動')}　 <kbd>Q / E</kbd> {t('視点回転')}　 {t('ドラッグで見回す')}
              </p>
              <div
                className="koki-hunt-stick"
                ref={stickZone}
                role="group"
                aria-label={t('移動')}
                aria-disabled={paused}
                onPointerDown={grabStick}
                onPointerMove={moveStick}
                onPointerUp={releaseStick}
                onPointerCancel={releaseStick}
                onLostPointerCapture={releaseStick}
              >
                <span className="koki-hunt-stick-knob" aria-hidden="true" />
              </div>
              <div className="koki-hunt-strikes">
                {ACTIONS.map(({ action, label, key }) => (
                  <button
                    key={action}
                    type="button"
                    className={`koki-hunt-${action}`}
                    disabled={paused}
                    onPointerDown={(event) => {
                      if (event.button === 0) {
                        event.preventDefault()
                        useAction(action)
                      }
                    }}
                    onClick={(event) => {
                      // キーボード／支援技術のクリックだけ補完し、ポインターでは二重に発動させない。
                      if (event.detail === 0) useAction(action)
                    }}
                  >
                    {t(action === 'slash' && hud.weapon === 'バッグ' ? '攻撃' : label)} <kbd>{key}</kbd>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="koki-hunt-status" role="status" data-warning={!paused && warning} data-opening={!paused && opening}>
            {t(notice)}
          </div>
        </>
      )}
    </section>
  )
}

export default function KokiHuntGameView({ onBack }: { onBack: () => void }) {
  const { t } = useI18n()
  const [entered, setEntered] = useState(false)
  const questHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const original = document.title
    document.title = HUNT_TITLE
    return () => {
      document.title = original
    }
  }, [])
  useEffect(() => {
    if (entered) questHeading.current?.focus({ preventScroll: true })
  }, [entered])
  const [hunt, setHunt] = useState<Hunt | null>(null)
  const [result, setResult] = useState<Battle | null>(null)
  const [duel, setDuel] = useState(false)
  const [landscape, setLandscape] = useState<Landscape | null>(null)
  const [records, setRecords] = useState(() => loadRecords())
  const [weapon, setWeapon] = useState<Weapon>('剣')
  const [look, setLook] = useState(PLAYER_LOOKS[0])
  const [actors, setActors] = useState<HuntActors | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [photoError, setPhotoError] = useState(false)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  const [attempt, setAttempt] = useState(0)
  const resultHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (result) resultHeading.current?.focus({ preventScroll: true })
    scrollGameToTop()
  }, [hunt, result, attempt, landscape])

  function prepare(next: Hunt | null) {
    request.current++
    setLandscape(null)
    setActors(null)
    setPreparing(false)
    setPhotoError(false)
    setHunt(next)
    setResult(null)
    setAttempt((current) => current + 1)
  }

  async function start() {
    if (!hunt || preparing) return
    const version = ++request.current
    setPreparing(true)
    setPhotoError(false)
    try {
      const [environment, decoded] = await Promise.all([
        loadLandscape(hunt.id),
        hunt.duel
          ? Promise.all([loadHuntPhoto(look), loadHuntPhoto(RIVAL_LOOKS[hunt.id])])
          : Promise.all([makeHunter(look, undefined, weapon), makeMonster(hunt.id)]).then(([hunter, monster]) => ({ hunter, monster })),
      ])
      if (request.current === version) {
        setActors(decoded)
        setLandscape(environment)
      }
    } catch {
      if (request.current === version) setPhotoError(true)
    } finally {
      if (request.current === version) setPreparing(false)
    }
  }

  function finish(battle: Battle) {
    if (battle.result === 'won') setRecords(saveRecord(records, battle.hunt.id, battle.elapsed, duel))
    setResult(battle)
  }

  return (
    <main className={hunt && landscape && actors && !result ? 'koki-hunt koki-hunt--playing' : 'koki-hunt'}>
      <div className="koki-hunt-inner">
        <div className="game-nav koki-hunt-nav">
          <button className="game-back" onClick={onBack}>
            ← {t('ゲーム選択にもどる')}
          </button>
          <a className="hunt-viewer-link" href="#/koki-hunt-viewer">
            {t('3Dビューア')} ↗
          </a>
          <GameShareButton game="hunt" title={HUNT_TITLE} />
        </div>

        {!entered && <KokiHuntTitle onStart={() => setEntered(true)} />}
        {entered && !hunt && (
          <section aria-labelledby="koki-hunt-quests" className="koki-hunt-quest-section">
            <button type="button" className="fm-back" onClick={() => setEntered(false)}>
              ← TITLE
            </button>
            <h2 ref={questHeading} tabIndex={-1} id="koki-hunt-quests">
              {t('クエスト一覧')}
            </h2>
            <div className="fm-mode">
              {[false, true].map((mode) => (
                <button
                  key={String(mode)}
                  aria-pressed={mode === duel}
                  onClick={() => {
                    setDuel(mode)
                    setRecords(loadRecords(mode))
                  }}
                >
                  {t(mode ? 'ファッションバトル' : '狩猟アクション')}
                </button>
              ))}
            </div>
            <div className="koki-hunt-quests">
              {(duel ? DUELS : HUNTS).map((quest: Hunt) => {
                const time = records[quest.id]
                return (
                  <article key={quest.id} className="koki-hunt-quest" data-duel={duel} data-hunt={quest.id}>
                    <div className="koki-hunt-quest-art">
                      <HuntIcon hunt={quest} />
                    </div>
                    <div className="koki-hunt-quest-copy">
                      <p className="koki-hunt-kicker">{t(quest.place)}</p>
                      <h3>{t(quest.name)}</h3>
                      <p>{t(quest.telegraph)}</p>
                      <div className="koki-hunt-quest-actions">
                        <button
                          className="koki-hunt-primary"
                          onClick={() => prepare(quest)}
                          aria-label={t(duel ? '{name}との対戦準備' : '{name}の狩猟へ', { name: t(quest.name) })}
                        >
                          {t(duel ? '対戦準備' : '狩猟へ')} <span aria-hidden="true">↗</span>
                        </button>
                        <small>{time ? t('最速 {time}', { time: formatTime(time) }) : t(duel ? '未勝利' : '未討伐')}</small>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        )}

        {hunt && !landscape && (
          <section className="koki-hunt-fitting">
            <p className="koki-hunt-kicker">VS　{t(hunt.name)}</p>
            <h1>{t('戦うkokiの出勤服を選ぶ')}</h1>
            <div className="koki-hunt-looks" role="group" aria-label={t('出勤服')}>
              {PLAYER_LOOKS.map((fit) => (
                <button
                  key={fit.key}
                  className="koki-hunt-look"
                  disabled={preparing}
                  aria-pressed={look.key === fit.key}
                  onClick={() => setLook(fit)}
                >
                  <img src={photoUrl(fit)} alt="" draggable={false} />
                  <small>OOTD #{fit.no}</small>
                  <strong>{t(fit.label)}</strong>
                  {look.key === fit.key && <span aria-hidden="true">✓</span>}
                </button>
              ))}
            </div>
            {!duel && (
              <div className="fm-gear" role="group" aria-label={t('装備')}>
                {WEAPONS.map((item) => (
                  <button key={item} disabled={preparing} aria-pressed={weapon === item} onClick={() => setWeapon(item)}>
                    {t(item)}
                    <small>{t(WEAPON_HINTS[item])}</small>
                  </button>
                ))}
              </div>
            )}
            {!duel && (
              <p className="fm-how">
                {t('ドラッグで見回す')}　·　{t('背後からの攻撃でダメージ増加')}
              </p>
            )}
            {photoError && <p role="alert">{t('狩場を読み込めませんでした。もう一度お試しください。')}</p>}
            <div className="koki-hunt-quest-actions">
              <button className="koki-hunt-primary" disabled={preparing} onClick={start}>
                {t(preparing ? '読み込み中…' : duel ? 'このコーデで対戦' : '狩猟へ')}
              </button>
              <button className="koki-hunt-secondary" onClick={() => prepare(null)}>
                {t('クエスト一覧')}
              </button>
            </div>
          </section>
        )}
        {hunt && landscape && actors && !result && (
          <Arena
            key={attempt}
            hunt={hunt}
            look={look}
            actors={actors}
            landscape={landscape}
            onExit={() => prepare(null)}
            onComplete={finish}
          />
        )}

        {hunt && result && (
          <section className="koki-hunt-result" data-hunt={hunt.id}>
            <div className="koki-hunt-quest-art">
              <HuntIcon hunt={hunt} />
            </div>
            <div className="koki-hunt-result-copy">
              <strong className="fm-verdict" aria-hidden="true">
                {result.result === 'won' ? 'VICTORY' : 'DEFEAT'}
              </strong>
              <p className="koki-hunt-kicker">{t(hunt.name)}</p>
              <h1 tabIndex={-1} ref={resultHeading}>
                {t(result.result === 'won' ? (duel ? 'コーデ対決に勝利' : '討伐成功') : duel ? 'コーデ対決に敗北' : '力尽きた')}
              </h1>
              <p>
                {t(result.result === 'won' ? (duel ? '対戦タイム {time}' : '討伐タイム {time}') : '経過時間 {time}', {
                  time: formatTime(result.elapsed),
                })}
              </p>
              <p>
                {result.result === 'won'
                  ? t('記念アイテム　{material}', {
                      material: t(
                        duel
                          ? hunt.id === 'cinder'
                            ? '真鍮のハンガーチャーム'
                            : '赤いストールピン'
                          : hunt.id === 'cinder'
                            ? '煤角の欠片'
                            : '薄明の風切羽',
                      ),
                    })
                  : t(hunt.telegraph)}
              </p>
              <div className="koki-hunt-quest-actions">
                <button className="koki-hunt-primary" onClick={() => prepare(hunt)}>
                  {t('再挑戦')}
                </button>
                <button className="koki-hunt-secondary" onClick={() => prepare(null)}>
                  {t('クエスト一覧')}
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
