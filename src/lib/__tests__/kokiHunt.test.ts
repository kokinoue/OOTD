import { describe, expect, it } from 'vitest'
import { act, cameraRelativeMove, createBattle, direction, DUELS, flightHeight, HUNTS, joystickVector, tickBattle, type Battle, type Hunt } from '../kokiHunt'
import { decodeHash, encodeHash } from '../router'

const STILL = { x: 0, y: 0 }

function encounter(hunt: Hunt, offsetX: number, offsetY = 0) {
  const battle = createBattle(hunt)
  return { ...battle, player: { x: battle.monster.x + offsetX, y: battle.monster.y + offsetY } }
}

function advance(battle: Battle, seconds: number, move = STILL) {
  for (let i = 0; i < Math.ceil(seconds * 60); i += 1) battle = tickBattle(battle, move, 1 / 60)
  return battle
}

describe('退勤ハント', () => {
  it('ゲームの直接リンクを復元できる', () => {
    expect(encodeHash(decodeHash('#/koki-hunt-viewer'))).toBe('/koki-hunt-viewer')
    expect(encodeHash(decodeHash('#/koki-hunt'))).toBe('/koki-hunt')
  })

  it.each(HUNTS)('$nameは広い狩場の中央から開始し、四辺まで逃げたハンターを旧狩場の外まで追う', (hunt) => {
    const start = createBattle(hunt)
    expect(start.field).toEqual({ width: 4080, height: 2880 })
    expect(start.monster).toEqual({ x: 2040, y: 1440 })
    for (const side of [-1, 1]) {
      const edge = advance(start, 13, { x: side, y: 0 })
      const corner = advance(edge, 10, { x: 0, y: side })
      expect(corner.player.x).toBe(side < 0 ? 20 : start.field.width - 20)
      expect(corner.player.y).toBe(side < 0 ? 20 : start.field.height - 20)
      const chase = advance({ ...corner, engaged: true }, 20)
      expect(Math.abs(chase.monster.x - start.monster.x)).toBeGreaterThan(510)
      expect(Math.abs(chase.monster.y - start.monster.y)).toBeGreaterThan(360)
    }
  })

  it.each(DUELS)('写真対戦の $name は従来の広さと開始位置を維持する', (hunt) => {
    expect(createBattle(hunt, 'バッグ')).toMatchObject({
      weapon: '剣',
      field: { width: 1020, height: 720 }, player: { x: 200, y: 285 }, monster: { x: 535, y: 200 },
    })
  })

  it.each([
    ['剣', 103, 9, 13, .28],
    ['大剣', 128, 14, 20, .42],
    ['斧', 98, 12, 18, .35],
    ['バッグ', 94, 6, 9, .22],
  ] as const)('%s の間合い・消費・威力・発生時間を通常攻撃に反映する', (weapon, range, cost, damage, time) => {
    const start = createBattle(HUNTS[0], weapon)
    const hit = (distance: number) => act({
      ...start, phase: 'recover', phaseTimer: 1,
      player: { x: start.monster.x - distance, y: start.monster.y },
    }, 'slash', STILL)
    const swing = hit(range)
    expect(swing.stamina).toBe(100 - cost)
    expect(swing.playerTimer).toBe(time)
    expect(advance(swing, time + .02).monsterHp).toBe(start.monsterHp - damage)
    expect(advance(hit(range + 1), time + .02).signal).toBe('miss')
  })

  it('間合いの外では斬撃が届かず、攻撃にはスタミナを使う', () => {
    const battle = createBattle(HUNTS[0])
    const swing = act(battle, 'slash', STILL)
    expect(swing.stamina).toBeLessThan(battle.stamina)
    expect(advance(swing, 0.3).monsterHp).toBe(battle.monsterHp)
    expect(act({ ...battle, stamina: 0 }, 'heavy', STILL).attack).toBeNull()
  })

  it('煤角獣が突進の予兆に入ると、kokiが動いても向きを固定する', () => {
    const near = encounter(HUNTS[0], -155)
    const warning = advance(near, 0.7)
    expect(warning.phase).toBe('windup')
    const sidestep = tickBattle(warning, { x: 0, y: 1 }, 0.04)
    expect(sidestep.aim).toEqual(warning.aim)
    expect(sidestep.player.y).toBeGreaterThan(warning.player.y)
  })

  it.each(HUNTS)('$nameは攻撃が一度だけ当たり、回避中のkokiはダメージを受けない', (hunt) => {
    const battle = createBattle(hunt)
    const threat: Battle = {
      ...battle,
      monster: { x: 250, y: 210 },
      player: { x: 280, y: 210 },
      aim: { x: 1, y: 0 },
      phase: 'strike',
      phaseTimer: 0.22,
    }
    expect(advance(threat, 0.25).hp).toBe(100 - hunt.damage)
    expect(advance(act(threat, 'dodge', { x: 0, y: 1 }), 0.25).hp).toBe(100)
  })

  it.each(HUNTS)('$nameの回復中は強撃の威力が上がり、HPが尽きるとクエストが終了する', (hunt) => {
    const close: Battle = { ...encounter(hunt, -5, 80), phase: 'recover', phaseTimer: 1.3, monsterHp: 35 }
    expect(advance(act(close, 'heavy', STILL), 0.6).result).toBe('won')
    const danger: Battle = { ...close, monster: { ...close.player }, hp: 10, phase: 'strike', phaseTimer: 0.2 }
    expect(advance(danger, 0.25).result).toBe('lost')
  })

  it.each(HUNTS)('$name は飛び上がる前に狙いを定め、空中では攻撃が届かず、着地を回避できる', (hunt) => {
    const start = { ...encounter(hunt, -205), attacksMade: 1, phaseTimer: 0 }
    const warning = advance(start, .1)
    const glide = hunt.id === 'gale'
    expect(warning.pattern).toBe(glide ? 'glide' : 'pounce')
    expect(warning.phase).toBe('windup')
    const dodged = act(warning, 'dodge', { x: 0, y: 1 })
    const airborne = advance(warning, hunt.windup + (glide ? 1 : .51))
    expect(flightHeight(airborne)).toBeGreaterThan(.9)
    expect(airborne.hp).toBe(100)
    expect(airborne.monster.x).toBeGreaterThan(glide ? start.monster.x : start.player.x)
    const swing = act({ ...airborne, player: airborne.monster, playerTimer: 0 }, 'slash', STILL)
    expect(advance(swing, .3).signal).toBe('miss')
    const duration = hunt.windup + (glide ? 2.7 : 1.2)
    const landed = advance(warning, duration)
    expect(landed.phase).toBe('recover')
    expect(flightHeight(landed)).toBe(0)
    expect(landed.hp).toBe(100 - hunt.damage)
    const safe = advance(dodged, duration)
    expect(safe.monster).toEqual(warning.flight?.landing)
    expect(safe.hp).toBe(100)
  })

  it('跳びかかりは着地するまで当たらず、直前の回避も間に合う', () => {
    const start = { ...encounter(HUNTS[0], -90), attacksMade: 1, phaseTimer: 0 }
    const falling = advance(start, start.hunt.windup + 1)
    expect(falling.phase).toBe('strike')
    expect(falling.hp).toBe(100)
    expect(advance(falling, .2).hp).toBe(77)
    expect(advance(act(falling, 'dodge', STILL), .2).hp).toBe(100)
  })

  it.each(DUELS)('写真対戦の $name は飛び上がらない', (hunt) => {
    const warning = advance({ ...encounter(hunt, -120), attacksMade: 1, phaseTimer: 0 }, .1)
    expect(warning.pattern).toBe(hunt.id === 'gale' ? 'sweep' : 'charge')
    expect(warning.flight).toBeUndefined()
  })

  it('モンスターから離れる方向を求める', () => {
    expect(direction({ x: 1, y: 1 }, { x: 4, y: 5 })).toEqual({ x: 0.6, y: 0.8 })
  })

  it('スティックは中心の遊びを無視し、斜めに倒しても最大速度を超えない', () => {
    expect(joystickVector({ x: 2, y: 1 }, 30)).toEqual(STILL)
    const diagonal = joystickVector({ x: 120, y: -160 }, 30)
    expect(diagonal).toEqual({ x: 0.6, y: -0.8 })
    const partial = joystickVector({ x: 16, y: 0 }, 30)
    const start = createBattle(HUNTS[0])
    const moving = tickBattle(start, partial, 0.1)
    expect(moving.player.x - start.player.x).toBeCloseTo(208 * partial.x * 0.1)
  })

  it('カメラが回ってもスティックの上と右が画面上の進行方向に対応する', () => {
    expect(cameraRelativeMove({ x: 0, y: -1 }, 0).y).toBeCloseTo(1)
    const turned = cameraRelativeMove({ x: 0.5, y: 0 }, Math.PI / 2)
    expect(turned.x).toBeCloseTo(0)
    expect(turned.y).toBeCloseTo(0.5)
  })

  it('命中後に斬撃をつなぐと三段目のダメージが増える', () => {
    const close: Battle = { ...encounter(HUNTS[0], -5, 80), phase: 'recover', phaseTimer: 2 }
    const first = advance(act(close, 'slash', STILL), 0.3)
    const second = advance(act(first, 'slash', STILL), 0.3)
    const third = advance(act(second, 'slash', STILL), 0.3)
    expect(third.combo).toBe(3)
    expect(second.monsterHp - third.monsterHp).toBeGreaterThan(first.monsterHp - second.monsterHp)
  })

  it('接近するまでは狩場を見渡せ、一度発見されると距離を取っても追われる', () => {
    const start = createBattle(HUNTS[0])
    const idle = advance(start, 8)
    expect(idle.monster).toEqual(start.monster)
    const seen = advance({ ...idle, player: { x: idle.monster.x - 260, y: idle.monster.y } }, 0.04)
    expect(seen.engaged).toBe(true)
    const chased = advance({ ...seen, player: start.player }, 0.1)
    expect(chased.monster.x).toBeLessThan(seen.monster.x)
  })

  it('背後からの強撃は正面より大きなダメージを与える', () => {
    const exposed: Battle = { ...createBattle(HUNTS[0]), phase: 'recover', phaseTimer: 2, aim: { x: 1, y: 0 } }
    const from = (x: number) => advance(act({ ...exposed, player: { x: exposed.monster.x + x, y: exposed.monster.y } }, 'heavy', STILL), 0.6)
    expect(from(-85).damage).toBeGreaterThan(from(85).damage)
  })

  it('突進を受けてもハンターが獣と一緒に端まで運ばれない', () => {
    const start: Battle = { ...encounter(HUNTS[0], 85), phase: 'strike', phaseTimer: 0.43, aim: { x: 1, y: 0 } }
    const after = advance(start, 0.5)
    expect(after.hp).toBe(77)
    expect(after.player).toEqual(start.player)
    expect(after.monster.x).toBeGreaterThan(after.player.x)
  })
})
