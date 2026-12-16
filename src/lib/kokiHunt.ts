import { RIVAL_LOOKS } from './kokiHuntLooks'

export const HUNT_TITLE = 'Fashion Monster Hunter'
export const HUNT_LEAD = '出勤服のkokiで、退勤後の狩猟へ。大型獣の予兆を読んで回避し、反撃の一撃を叩き込もう。'

const DUEL_FIELD = { width: 1020, height: 720 }
const HUNT_FIELD = { width: 4080, height: 2880 }
export const HUNTS = [
  { id: 'cinder', name: '煤角獣', place: '夕暮れの採石場', telegraph: '突進は横へ。跳びかかったら着地点の円から出よう。', hp: 185, speed: 60, damage: 23, windup: 1.05, recovery: 1.48 },
  { id: 'gale', name: '薄明翼', place: '風鳴りの高台', telegraph: '滑空は横へ。翼を振り回したら円の外へ逃げよう。', hp: 230, speed: 78, damage: 28, windup: 0.88, recovery: 1.38 },
] as const

export type HuntId = (typeof HUNTS)[number]['id']
export const DUELS = HUNTS.map(hunt => ({
  ...hunt, duel: true as const, name: RIVAL_LOOKS[hunt.id].label,
  telegraph: hunt.id === 'cinder'
    ? '50年代のジャケットを集める古着好き。木製ハンガーを引いたら、横へ回避。'
    : '赤いコートにストールを合わせる重ね着好き。布を広げたら、円の外へ。',
}))
export type Hunt = ((typeof HUNTS)[number] & { duel?: false }) | (typeof DUELS)[number]
export type Point = { x: number; y: number }
export type Field = { width: number; height: number }
export type Action = 'slash' | 'heavy' | 'dodge'
export type Signal = 'slash' | 'heavy' | 'miss' | 'dodge' | 'hurt' | 'tired'
type Phase = 'prowl' | 'windup' | 'strike' | 'recover'

export type Battle = {
  hunt: Hunt
  field: Field
  weapon: Weapon
  player: Point
  monster: Point
  aim: Point
  dodgeDir: Point
  hp: number
  monsterHp: number
  stamina: number
  attack: 'slash' | 'heavy' | null
  combo: number
  comboTimer: number
  queuedSlash: boolean
  playerTimer: number
  dodgeTimer: number
  phase: Phase
  phaseTimer: number
  pattern: 'charge' | 'sweep' | 'pounce' | 'glide'
  flight?: { origin: Point; landing: Point; apex: Point }
  engaged: boolean
  attacksMade: number
  elapsed: number
  damage: number
  impact: number
  impactedMonster: boolean
  signal: Signal | null
  signalTimer: number
  struck: boolean
  result: 'won' | 'lost' | null
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const direction = (from: Point, to: Point): Point => {
  const distance = dist(from, to)
  return distance === 0 ? { x: 1, y: 0 } : { x: (to.x - from.x) / distance, y: (to.y - from.y) / distance }
}
const step = (field: Field, p: Point, toward: Point, amount: number, margin: number): Point => ({
  x: Math.max(margin, Math.min(field.width - margin, p.x + toward.x * amount)),
  y: Math.max(margin, Math.min(field.height - margin, p.y + toward.y * amount)),
})

export function joystickVector(offset: Point, radius: number): Point {
  const distance = Math.hypot(offset.x, offset.y)
  const deadZone = radius * .16
  if (distance <= deadZone) return { x: 0, y: 0 }
  const speed = Math.min(1, (distance - deadZone) / (radius - deadZone))
  return { x: (offset.x / distance) * speed, y: (offset.y / distance) * speed }
}

export function cameraRelativeMove(move: Point, yaw: number): Point {
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  return { x: -move.x * cos - move.y * sin, y: move.x * sin - move.y * cos }
}

export const WEAPONS = ['剣', '大剣', '斧', 'バッグ'] as const
export type Weapon = (typeof WEAPONS)[number]
export const ATTACKS = {
  剣: {
    slash: { range: 103, cost: 9, damage: 13, time: 0.28 },
    heavy: { range: 123, cost: 25, damage: 29, time: 0.57 },
  },
  大剣: {
    slash: { range: 128, cost: 14, damage: 20, time: 0.42 },
    heavy: { range: 145, cost: 34, damage: 44, time: 0.84 },
  },
  斧: {
    slash: { range: 98, cost: 12, damage: 18, time: 0.35 },
    heavy: { range: 113, cost: 31, damage: 39, time: 0.68 },
  },
  バッグ: {
    slash: { range: 94, cost: 6, damage: 9, time: 0.22 },
    heavy: { range: 104, cost: 18, damage: 21, time: 0.43 },
  },
}
export const DODGE = { cost: 19, time: 0.31, speed: 475 }
export const SWEEP_TIME = .94
export const SWEEP_RADIUS = 128
export const CHARGE_WIDTH = 116
export const CHARGE_SPEED = 555
export const CHARGE_TIME = .43

const durations = { charge: CHARGE_TIME, sweep: SWEEP_TIME, pounce: 1.13, glide: 2.62 }
const strikeDuration = (battle: Battle) => battle.hunt.duel && battle.pattern === 'sweep' ? .26 : durations[battle.pattern]
export const hitRadius = { charge: CHARGE_WIDTH / 2, sweep: SWEEP_RADIUS, pounce: 108, glide: 72 }
export const strikeProgress = (battle: Battle) =>
  battle.phase === 'strike' ? Math.max(0, Math.min(1, 1 - battle.phaseTimer / strikeDuration(battle))) : 0

export function landingForce(battle: Battle) {
  if (battle.phase !== 'recover' || (battle.pattern !== 'glide' && battle.pattern !== 'pounce')) return 0
  return Math.max(0, 1 - (battle.hunt.recovery - battle.phaseTimer) / .42)
}

const glideApex = .36
export const lowPass = .79
export function flightPosition(path: NonNullable<Battle['flight']>, glide: boolean, t: number) {
  const { origin, landing, apex } = path
  const climbing = glide && t < glideApex
  const a = climbing ? origin : apex
  const b = climbing ? apex : landing
  const u = climbing ? t / glideApex : glide ? (t - glideApex) / (1 - glideApex) : t
  const f = glide ? u * u * (3 - 2 * u) : u
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }
}

// 描画側だけで浮かせると、頭上を通過する相手に地上の攻撃が当たってしまう。
export function flightHeight(battle: Battle) {
  const t = strikeProgress(battle)
  if (battle.pattern === 'pounce') return 4 * t * (1 - t)
  if (battle.pattern !== 'glide') return 0
  const u = t < glideApex ? t / glideApex : (1 - t) / (1 - glideApex)
  return u * u * (3 - 2 * u)
}

export function createBattle(hunt: Hunt, weapon: Weapon = '剣'): Battle {
  const field = hunt.duel ? DUEL_FIELD : HUNT_FIELD
  const monster = hunt.duel ? { x: 535, y: 200 } : { x: field.width / 2, y: field.height / 2 }
  return {
    hunt, field, monster, weapon: hunt.duel ? '剣' : weapon,
    player: hunt.duel ? { x: 200, y: 285 } : { x: monster.x - 400, y: monster.y + 300 },
    aim: { x: -.8, y: .6 }, dodgeDir: { x: 1, y: 0 },
    hp: 100, monsterHp: hunt.hp, stamina: 100, attack: null, combo: 0, comboTimer: 0, queuedSlash: false,
    playerTimer: 0, dodgeTimer: 0,
    phase: 'prowl', phaseTimer: 0.65, pattern: hunt.id === 'cinder' ? 'charge' : 'sweep', attacksMade: 0,
    engaged: Boolean(hunt.duel), elapsed: 0, damage: 0, impact: 0, impactedMonster: false, signal: null, signalTimer: 0, struck: false, result: null,
  }
}

export function act(battle: Battle, action: Action, move: Point): Battle {
  if (!battle.result && action === 'slash' && battle.attack === 'slash' && battle.playerTimer < .16) {
    return { ...battle, queuedSlash: true }
  }
  if (battle.result || battle.attack || battle.dodgeTimer > 0) return battle
  const cost = action === 'dodge' ? DODGE.cost : ATTACKS[battle.weapon][action].cost
  if (battle.stamina < cost) return { ...battle, signal: 'tired', signalTimer: .9 }
  const next = { ...battle, stamina: battle.stamina - cost }
  if (action === 'dodge') {
    next.combo = 0
    next.comboTimer = 0
    next.dodgeTimer = DODGE.time
    next.dodgeDir = move.x || move.y ? direction({ x: 0, y: 0 }, move) : direction(battle.monster, battle.player)
    next.signal = 'dodge'
    next.signalTimer = .65
  } else {
    next.attack = action
    next.combo = action === 'slash' ? (battle.comboTimer > 0 ? (battle.combo % 3) + 1 : 1) : 0
    next.comboTimer = 0
    next.playerTimer = ATTACKS[battle.weapon][action].time
  }
  return next
}

function damagePlayer(battle: Battle) {
  if (battle.struck || battle.dodgeTimer > 0) return
  battle.damage = battle.hunt.damage
  battle.hp = Math.max(0, battle.hp - battle.hunt.damage)
  battle.struck = true
  battle.attack = null
  battle.combo = 0
  battle.comboTimer = 0
  battle.queuedSlash = false
  battle.playerTimer = 0
  battle.impact = 0.2
  battle.impactedMonster = false
  battle.signal = 'hurt'
  battle.signalTimer = .9
  if (battle.hp === 0) battle.result = 'lost'
}

export function tickBattle(battle: Battle, movement: Point, dt: number): Battle {
  if (battle.result) return battle
  const next = { ...battle }
  const { hunt, field } = next
  next.elapsed += dt
  next.impact = Math.max(0, next.impact - dt)
  next.comboTimer = Math.max(0, next.comboTimer - dt)
  next.signalTimer = Math.max(0, next.signalTimer - dt)
  if (next.signalTimer === 0) next.signal = null
  if (next.dodgeTimer > 0) {
    next.player = step(field, next.player, next.dodgeDir, DODGE.speed * Math.min(dt, next.dodgeTimer), 20)
    next.dodgeTimer = Math.max(0, next.dodgeTimer - dt)
  } else if (next.attack) {
    next.playerTimer -= dt
    if (next.playerTimer <= 0) {
      const attack = ATTACKS[next.weapon][next.attack]
      if (flightHeight(next) < .16 && dist(next.player, next.monster) <= attack.range) {
        const towardPlayer = direction(next.monster, next.player)
        const flank = !hunt.duel && towardPlayer.x * next.aim.x + towardPlayer.y * next.aim.y < -.25
        const bonus = next.attack === 'heavy' && next.phase === 'recover' ? 12 : next.combo === 3 ? 10 : 0
        next.damage = attack.damage + bonus + (flank ? 9 : 0)
        next.monsterHp = Math.max(0, next.monsterHp - next.damage)
        next.impact = 0.24
        next.impactedMonster = true
        next.signal = next.attack
        next.signalTimer = .65
        next.comboTimer = next.attack === 'slash' ? .62 : 0
        if (next.monsterHp === 0) {
          next.result = 'won'
          return next
        }
      } else {
        next.signal = 'miss'
        next.signalTimer = .65
      }
      next.attack = null
      if (next.queuedSlash) {
        next.queuedSlash = false
        Object.assign(next, act(next, 'slash', movement))
      }
    }
  } else {
    next.stamina = Math.min(100, next.stamina + 25 * dt)
    if (movement.x || movement.y) {
      const magnitude = Math.max(1, Math.hypot(movement.x, movement.y))
      next.player = step(field, next.player, movement, 208 * dt / magnitude, 20)
    }
  }

  next.phaseTimer -= dt
  if (next.phase === 'prowl') {
    const distance = dist(next.monster, next.player)
    if (!next.engaged && distance > 265) {
      next.aim = direction(next.monster, next.player)
      return next
    }
    next.engaged = true
    next.aim = direction(next.monster, next.player)
    if (distance > (hunt.duel ? 74 : 80)) next.monster = step(field, next.monster, next.aim, hunt.speed * dt, 47)
    const alternate = next.attacksMade % 3 === 2 && next.monsterHp <= hunt.hp * .65
    const gale = hunt.id === 'gale'
    const airborne = !hunt.duel && (gale
      ? next.pattern !== 'glide' && (distance >= 152 || next.attacksMade > 0)
      : next.attacksMade % 2 === 1)
    const groundAttack = gale !== alternate ? 'sweep' : 'charge'
    const pattern = airborne ? (gale ? 'glide' : 'pounce') : groundAttack
    if (next.phaseTimer <= 0 && distance < (airborne ? 370 : pattern === 'charge' ? 248 : 152)) {
      if (airborne) {
        next.flight = {
          origin: next.monster,
          apex: pattern === 'glide' ? step(field, next.monster, next.aim, -178, 47) : next.monster,
          landing: step(field, next.player, next.aim, pattern === 'glide' ? -46 : -53, 47),
        }
      }
      next.phase = 'windup'
      next.pattern = pattern
      next.attacksMade += 1
      next.phaseTimer = hunt.windup * (next.monsterHp <= hunt.hp * .35 ? .8 : 1)
      next.struck = false
    }
  } else if (next.phase === 'windup' && next.phaseTimer <= 0) {
    next.phase = 'strike'
    next.phaseTimer = strikeDuration(next)
  } else if (next.phase === 'strike') {
    if (next.pattern === 'charge') next.monster = step(field, next.monster, next.aim, CHARGE_SPEED * Math.min(dt, next.phaseTimer + dt), 47)
    const t = strikeProgress(next)
    if (next.flight) next.monster = flightPosition(next.flight, next.pattern === 'glide', t)
    const hits = next.pattern === 'pounce' ? t === 1
      : next.pattern === 'glide' ? t >= lowPass
      : next.pattern !== 'sweep' || hunt.duel || (t >= .33 && t <= .84)
    if (hits && dist(next.monster, next.player) <= hitRadius[next.pattern]) damagePlayer(next)
    if (next.phaseTimer <= 0) {
      next.flight = undefined
      next.phase = 'recover'
      next.phaseTimer = hunt.recovery
    }
  } else if (next.phase === 'recover' && next.phaseTimer <= 0) {
    next.phase = 'prowl'
    next.phaseTimer = .55
  }
  // 突進中に押し戻すと、接触したままプレイヤーが場外まで運ばれてしまう。
  if (!hunt.duel && !next.dodgeTimer && next.phase !== 'strike') {
    const distance = dist(next.monster, next.player)
    const separation = 79
    if (distance < separation) {
      const away = direction(next.monster, next.player)
      next.player = step(field, next.player, away, separation - distance, 20)
      const remaining = separation - dist(next.monster,next.player)
      if (remaining>0) next.monster = step(field,next.monster,away,-remaining,47)
    }
  }
  return next
}

export type Records = Partial<Record<HuntId, number>>
function recordKey(duel: boolean) {
  return duel ? 'ootd-koki-hunt-records' : 'ootd-koki-hunt-3d-records'
}

export function loadRecords(duel = false): Records {
  try {
    const data = JSON.parse(window.localStorage.getItem(recordKey(duel)) ?? '{}')
    return Object.fromEntries(HUNTS.flatMap(({ id }) => {
      const time = data?.[id]
      return typeof time === 'number' && Number.isFinite(time) && time > 0 ? [[id, time]] : []
    }))
  } catch {
    return {}
  }
}

export function saveRecord(records: Records, id: HuntId, elapsed: number, duel = false): Records {
  const saved = loadRecords(duel)
  const next: Records = {}
  for (const hunt of HUNTS) {
    const time = Math.min(records[hunt.id] ?? Infinity, saved[hunt.id] ?? Infinity, hunt.id === id ? elapsed : Infinity)
    if (Number.isFinite(time)) next[hunt.id] = time
  }
  try {
    window.localStorage.setItem(recordKey(duel), JSON.stringify(next))
  } catch {
    // ゲーム画面を開いている間は、保存が無効でも記録を表示できる。
  }
  return next
}
