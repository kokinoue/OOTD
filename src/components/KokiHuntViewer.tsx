import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { PLAYER_LOOKS, photoUrl } from '../lib/kokiHuntLooks'
import { outfits } from '../lib/useData'
import { makeHunter, type Hunter } from './kokiHuntCreatures'
import { HUNTS, WEAPONS, type Weapon, type HuntId } from '../lib/kokiHunt'
import { useI18n } from '../lib/i18n'
import cinderSheet from '../../docs/koki-hunt/cinder.webp'
import galeSheet from '../../docs/koki-hunt/gale.webp'
import { foldWing, makeMonster, type Monster } from './kokiHuntMonster'
import { clearScene } from './kokiHuntRig'
import './kokiHuntViewer.css'

const views = ['正面', '側面', '背面'] as const
type Angle = (typeof views)[number]

const studies = {
  cinder: {
    url: cinderSheet,
    width: 1672,
    height: 941,
    正面: '210 0 530 430',
    側面: '24 429 1648 507',
    背面: '984 0 525 430',
  },
  gale: {
    url: galeSheet,
    width: 1536,
    height: 1024,
    正面: '0 0 1536 334',
    側面: '172 334 1260 344',
    背面: '0 678 1536 346',
  },
}

function studio(canvas: HTMLCanvasElement, model: Monster | Hunter, manual: () => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 130)
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.35
  controls.maxZoom = 12
  controls.zoomToCursor = true
  controls.autoRotateSpeed = 1.3
  controls.addEventListener('start', manual)

  const scene = new THREE.Scene()
  const key = new THREE.DirectionalLight(0xffecd9, 3.1)
  key.position.set(14, 30, 17)
  key.castShadow = true
  Object.assign(key.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 78 })
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.normalBias = 0.018
  key.shadow.radius = 5
  const rim = new THREE.DirectionalLight(0xfff4df, 3.6)
  rim.position.set(-4, 5, -5)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(85, 85), new THREE.ShadowMaterial({ opacity: 0.24 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  const { root } = model
  const hunter = 'blade' in model ? model : null
  const equipped = hunter?.blade.visible ? hunter.weapon : null
  const extended = equipped && equipped !== 'バッグ'
  const wings = 'wings' in model ? model.wings : []
  const gale = wings.length > 0
  if ('jaw' in model) {
    root.scale.setScalar(1)
    model.jaw.rotation.x = gale ? 0.34 : 0.38
  } else {
    root.scale.setScalar(2)
    key.position.set(6, 11, 10)
    const fill = new THREE.DirectionalLight(0xd5e5ff, 0.74)
    fill.position.set(-2, 1, 9)
    scene.add(fill)
    key.shadow.normalBias = 0.003
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 5, bottom: -4 })
    key.shadow.camera.updateProjectionMatrix()
    rim.intensity = 2.1
    model.arms[0].shoulder.rotation.z = -0.017
    model.arms[1].shoulder.rotation.z = model.blade.visible ? 0.29 : 0.017
    model.legs.forEach(({ thigh }, i) => {
      thigh.rotation.y = i ? 0.1 : -0.1
    })
    if (extended) model.blade.rotation.z = -1.48
    else if (equipped) model.blade.rotation.set(0, 0.46, -0.26, 'ZYX')
  }
  scene.add(root, key, rim, floor, new THREE.HemisphereLight(0xf2f8ff, 0xcbb8aa, 1.84))

  let side = true
  let portrait = false
  let frame = 0
  const draw = () => renderer.render(scene, camera)
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const playerWidth = portrait ? 0.65 : extended ? 6.25 : equipped ? 3.35 : 1.55
    const width = hunter ? playerWidth : side ? (gale ? 20 : 13.75) : gale ? 24.9 : 4.82
    const height = Math.max((width * h) / w, portrait ? 0.87 : gale ? 5.61 : 4.23) * 0.55
    Object.assign(camera, { left: (-height * w) / h, right: (height * w) / h, top: height, bottom: -height })
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', draw)
  function preset(view: Angle, close: boolean, photoPose: boolean) {
    portrait = Boolean(hunter && close)
    if (hunter) hunter.head.rotation.y = photoPose ? 1.29 : 0
    side = view === '側面'
    wings.forEach((wing, i) => {
      wing.arm.rotation.set(0, 0, 0)
      wing.hand.rotation.set(0, 0, 0, 'YXZ')
      if (side) foldWing(wing, i ? 1 : -1, 1)
    })
    controls.autoRotate = false
    if (hunter) controls.target.set(portrait || !equipped ? 0 : extended ? 2.1 : 0.4, portrait ? 3.76 : 2.04, portrait ? 0.06 : 0)
    else controls.target.set(0, gale ? 2.63 : 2.02, side ? (gale ? -7.15 : -2.79) : 0)
    camera.position.copy(controls.target)
    if (side) camera.position.x += hunter ? -48 : 48
    else camera.position.z += view === '正面' ? 48 : -48
    camera.position.y += 0.65
    camera.zoom = 1
    controls.update()
    resize()
  }
  let last = 0
  function rotate(now: number) {
    controls.update(Math.min(0.05, (now - last) / 1000))
    last = now
    frame = requestAnimationFrame(rotate)
  }
  return {
    preset,
    spin(on: boolean) {
      controls.autoRotate = on
      cancelAnimationFrame(frame)
      if (on) frame = requestAnimationFrame(rotate)
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      clearScene(scene)
      renderer.dispose()
    },
  }
}

const paths = {
  cube: 'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  compare: 'M3 4h18v16H3z M12 2v20M6 8h3M6 12h3M6 16h3',
  reset: 'M4 9a8.5 8.5 0 1 1 1.4 9M4 3v6h6',
  spin: 'M16 8c3 .7 6 2.3 6 4.5 0 3-4.6 5.5-10 5.5S2 15.5 2 12.5C2 10 5.8 7 12 7m-3-3 3 3-3 3',
  pause: 'M9 5v14M15 5v14',
  back: 'M20 12H4m6-6-6 6 6 6',
}
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}

export default function KokiHuntViewer() {
  const { t } = useI18n()
  const initialPlayer = new URLSearchParams(window.location.hash.split('?')[1]).get('model') === 'hunter'
  const [id, select] = useState<HuntId | 'hunter'>(initialPlayer ? 'hunter' : 'cinder')
  const [angle, setAngle] = useState<Angle>(initialPlayer ? '正面' : '側面')
  const [look, setLook] = useState(PLAYER_LOOKS[2])
  const [weapon, setWeapon] = useState<Weapon | ''>('')
  const [close, setClose] = useState(false)
  const [photoPose, setPhotoPose] = useState(initialPlayer)
  const [compare, showReference] = useState(initialPlayer)
  const [spin, setSpin] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<ReturnType<typeof studio> | null>(null)
  const player = id === 'hunter'
  const sheet = player ? null : studies[id]
  const name = t(player ? look.label : HUNTS[id === 'cinder' ? 0 : 1].name)
  const [x, y, width, height] = sheet?.[angle].split(' ') ?? []
  const photo = player && compare ? outfits.find((item) => item.key === look.key)?.images[0]?.url : undefined

  useEffect(() => {
    let active = true
    setStatus('loading')
    const loading = id === 'hunter' ? makeHunter(look, undefined, weapon || '剣') : makeMonster(id)
    loading
      .then((model) => {
        if (!active) {
          clearScene(model.root)
          return
        }
        try {
          if ('blade' in model) model.blade.visible = Boolean(weapon)
          viewport.current = studio(canvas.current!, model, () => setSpin(false))
        } catch (error) {
          clearScene(model.root)
          throw error
        }
        setStatus('ready')
      })
      .catch(() => {
        if (active) setStatus('error')
      })
    return () => {
      active = false
      viewport.current?.dispose()
      viewport.current = null
    }
  }, [id, look, weapon])
  useEffect(() => {
    viewport.current?.preset(angle, close, photoPose)
  }, [status, angle, compare, close, photoPose])
  useEffect(() => {
    viewport.current?.spin(spin)
  }, [status, spin, angle, compare, close, photoPose])
  function switchView(view: Angle, pose = false) {
    setSpin(false)
    setPhotoPose(pose)
    if (view === angle) viewport.current?.preset(view, close, pose)
    setAngle(view)
  }

  return (
    <main className="hunt-studio" data-id={id}>
      <header>
        <strong>
          <Icon name="cube" />
          MODEL VIEWER
        </strong>
        <div className="hs-group">
          {[...HUNTS, { id: 'hunter' as const, name: 'ハンター' }].map((item) => (
            <button
              key={item.id}
              aria-pressed={item.id === id}
              onClick={() => {
                select(item.id)
                setClose(false)
                switchView(item.id === 'hunter' ? '正面' : '側面', item.id === 'hunter')
              }}
            >
              {t(item.name)}
            </button>
          ))}
        </div>
        <a href="#/koki-hunt">
          <Icon name="back" />
          {t('ゲームへ戻る')}
        </a>
      </header>
      <div className="hs-info">
        <div>
          <small>{player ? 'OOTD #' + look.no : id === 'cinder' ? '01　/　CINDER' : '02　/　GALE'}</small>
          <h1>{name}</h1>
        </div>
        <button
          className="hs-compare"
          aria-pressed={compare}
          onClick={() => {
            setSpin(false)
            showReference(!compare)
          }}
        >
          <Icon name="compare" />
          {t(player ? '写真と比較' : '原画と比較')}
        </button>
      </div>
      {player && (
        <div className="hs-closet">
          <div className="hs-group" role="group" aria-label={t('出勤服')}>
            {PLAYER_LOOKS.map((fit) => (
              <button key={fit.key} aria-pressed={fit.key === look.key} title={t(fit.label)} onClick={() => setLook(fit)}>
                #{fit.no}
              </button>
            ))}
          </div>
          <select
            aria-label={t('装備')}
            value={weapon}
            onChange={(e) => {
              setClose(false)
              setWeapon(e.target.value as Weapon | '')
            }}
          >
            <option value="">{t('装備なし')}</option>
            {WEAPONS.map((item) => (
              <option value={item} key={item}>
                {t(item)}
              </option>
            ))}
          </select>
          <button
            aria-pressed={close}
            onClick={() => {
              setSpin(false)
              setClose(!close)
            }}
          >
            {t(close ? '全身' : '顔を拡大')}
          </button>
        </div>
      )}
      <section className="hs-stage" data-side={!player && angle === '側面'}>
        <div>
          <canvas ref={canvas} aria-label={name + ' 3D'} />
          {status !== 'ready' && (
            <p role="status">
              {status === 'error' ? t('3D描画を開始できません。WebGL 2 を使えるブラウザで開いてください。') : t('読み込み中…')}
            </p>
          )}
          {compare && <small>3D</small>}
        </div>
        {compare && (
          <div className="hs-reference">
            <small>{t(player ? '出勤服' : '原画')}</small>
            {sheet ? (
              <svg role="img" aria-label={name + ' ' + t(angle)} viewBox={sheet[angle]}>
                <clipPath id="study-crop">
                  <rect x={x} y={y} width={width} height={height} />
                </clipPath>
                <image href={sheet.url} width={sheet.width} height={sheet.height} clipPath="url(#study-crop)" />
              </svg>
            ) : (
              <div className="hs-photo" data-look={look.no} data-close={close}>
                <img
                  key={look.key}
                  src={photo || photoUrl(look)}
                  alt={name}
                  onError={(e) => {
                    const img = e.currentTarget
                    if (!img.dataset.fallback) {
                      img.dataset.fallback = 'true'
                      img.src = photoUrl(look)
                    }
                  }}
                />
              </div>
            )}
          </div>
        )}
      </section>
      <div className="hs-tools">
        <div className="hs-group">
          {player && (
            <button aria-pressed={photoPose && !spin} onClick={() => switchView('正面', true)}>
              {t('写真ポーズ')}
            </button>
          )}
          {views.map((view) => (
            <button key={view} aria-pressed={angle === view && !spin && !photoPose} onClick={() => switchView(view)}>
              {t(view)}
            </button>
          ))}
        </div>
        <button aria-pressed={spin} onClick={() => setSpin(!spin)}>
          <Icon name={spin ? 'pause' : 'spin'} />
          {t('自動回転')}
        </button>
        <button
          onClick={() => {
            setClose(false)
            switchView(angle, photoPose)
          }}
          aria-label={t('リセット')}
          title={t('リセット')}
        >
          <Icon name="reset" />
        </button>
      </div>
      <div className="hs-hint">{t('ドラッグで回転　・　スクロール／ピンチで拡大縮小　・　右ドラッグで移動')}</div>
    </main>
  )
}
