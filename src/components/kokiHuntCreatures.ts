import * as THREE from 'three'
import { ATTACKS, DODGE, type Battle, type Weapon } from '../lib/kokiHunt'
import type { HuntLook } from '../lib/kokiHuntLooks'
import { makeGear } from './kokiHuntGear'
import { loadRig, poseBlend, textureSurface, type Tile } from './kokiHuntRig'
import fabrics from '../assets/hunt/fabrics.webp'
import jacket from '../assets/hunt/look-115.glb?url'
import striped from '../assets/hunt/look-162.glb?url'
import shirt from '../assets/hunt/look-339.glb?url'
import denim from '../assets/hunt/look-500.glb?url'

const outfits: Record<number, string> = { 115: jacket, 162: striped, 339: shirt, 500: denim }

const swatches: Record<string, Tile> = {
  denim: { origin: '0.,.5', density: '3.73', gain: '2.98', bump: 1.04 },
  leather: { origin: '.5,.5', density: '3.5', gain: '3.61', bump: 1.08 },
  wool: { origin: '.5,0.', density: '2.34', gain: '2.77', bump: 1.06 },
  cotton: { origin: '0.,0.', density: '4.73', gain: '1.56', bump: 0.52 },
}

export async function makeHunter(look: HuntLook, url = outfits[look.no], weapon: Weapon = '剣') {
  const { root, joint, joints } = await loadRig(url, fabrics, (mat, atlas) => {
    const patch = swatches[mat.name]
    if (atlas && patch) textureSurface(mat, atlas, patch, true)
  })
  const body = joint('body')
  const chest = joint('chest')
  const head = joint('head')
  const hem = joint('hem')
  const legs = ['L', 'R'].map((side) => {
    const thigh = joint('hip' + side)
    return { thigh, knee: joint('knee' + side), foot: joint('foot' + side), rest: thigh.position.y }
  })
  const arms = ['L', 'R'].map((side) => ({ shoulder: joint('arm' + side), elbow: joint('elbow' + side) }))
  const blade = makeGear(weapon)
  blade.position.set(-0.017, look.no === 115 ? -0.42 : -0.397, 0.034)
  blade.scale.set(1.12, 1.09, 1.14)
  arms[1].elbow.add(blade)
  return { root, weapon, body, chest, head, hem, legs, arms, blade, blend: poseBlend([...joints, blade]) }
}

export type Hunter = Awaited<ReturnType<typeof makeHunter>>

const ease = THREE.MathUtils.smoothstep

export function poseHunter(model: Hunter, battle: Battle, gait: number, motion: number) {
  const { body, legs, arms, blade, head, chest, hem } = model
  const time = battle.elapsed
  const running = Math.min(1, motion)
  const walking = Math.sin(gait) * running
  const breath = Math.sin(time * 2.32)
  const lean = 0.092 + 0.138 * running
  const hurt = battle.impactedMonster ? 0 : battle.impact
  const shift = Math.sin(gait - 0.35) * running
  body.position.set(0.023 * shift + 0.014 * breath, 0.987 - 0.045 * running * Math.cos(gait * 2) + 0.006 * breath, 0)
  body.rotation.set(lean - hurt * 1.05, 0.123 * walking - 0.184 * (1 - running), 0.032 * shift + 0.014 * breath)
  head.rotation.set(-lean * 0.78 + 0.023 * breath, -body.rotation.y + 0.035 * Math.sin(time * 1.4), -0.034 * shift)
  chest.rotation.set(0.009 * breath + 0.038 * running, -0.155 * walking + 0.043 * Math.sin(time * 1.18), -0.035 * shift)
  head.rotation.y -= chest.rotation.y
  hem.rotation.set(0.012 * breath + 0.067 * running, -0.047 * running * Math.sin(gait - 0.88), -0.036 * shift)

  legs.forEach(({ thigh, knee, foot, rest }, i) => {
    const sign = i === 0 ? 1 : -1
    const lift = Math.max(0, sign * Math.cos(gait)) * running
    thigh.position.y = rest
    thigh.rotation.set(
      -lean - 0.163 + sign * (0.19 * (1 - running) - 0.78 * walking) - 0.46 * lift,
      -body.rotation.y,
      -sign * (0.123 - 0.077 * running),
    )
    knee.rotation.set(0.307 + 1.08 * lift + 0.09 * running, 0, 0)
    foot.rotation.set(-lean - thigh.rotation.x - knee.rotation.x + 0.54 * lift, -sign * 0.11, -thigh.rotation.z)
  })
  arms[0].shoulder.rotation.set(-0.09 + 0.67 * walking - 0.034 * breath, 0.05, -0.105)
  arms[1].shoulder.rotation.set(-0.36 - 0.34 * walking + 0.025 * breath, -0.14, 0.162)
  arms[0].elbow.rotation.set(-0.32 - 0.68 * running + 0.07 * walking, 0, 0)
  arms[1].elbow.rotation.set(-1.07 + 0.16 * running - 0.13 * walking, 0, 0)
  blade.rotation.set(1.14 + 0.15 * running, -0.14, -0.89 + 0.042 * walking, 'YXZ')
  if (model.weapon === 'バッグ') {
    arms[1].shoulder.rotation.set(-0.12 - 0.4 * walking, 0, 0.32)
    arms[1].elbow.rotation.x = -0.25
    blade.rotation.set(0.26 + 0.52 * walking, 1.24, -0.12 - shift * 0.15, 'XYZ')
  } else if (model.weapon === '大剣') {
    blade.rotation.z = -0.56 + 0.046 * walking
    arms[1].shoulder.rotation.x = -0.58 - 0.22 * walking
  }
  if (battle.attack) {
    const heavy = battle.attack === 'heavy'
    const swing = 1 - battle.playerTimer / ATTACKS[battle.weapon][battle.attack].time
    const coil = ease(swing, 0, heavy ? 0.43 : 0.29)
    const release = ease(swing, heavy ? 0.57 : 0.42, 0.98)
    const direction = battle.combo === 2 ? -1 : 1
    body.rotation.y += direction * (coil * 0.63 - release * 1.44)
    body.rotation.x += -0.18 * coil + 0.39 * release
    body.position.y -= 0.075 * coil
    head.rotation.y = -body.rotation.y * 0.65
    for (const { thigh, knee } of legs) {
      thigh.rotation.y = -body.rotation.y
      thigh.rotation.x -= 0.27 * coil
      knee.rotation.x += 0.5 * coil
    }
    blade.rotation.set(1.14 - 0.09 * coil + release * 0.73, direction * (-0.14 + 1.31 * coil - 2.45 * release), -0.89 + 0.57 * coil, 'YXZ')
    arms[1].shoulder.rotation.set(-0.41 - 1.05 * coil + release * 1.55, direction * (-0.68 * coil + release * 1.56), 0.28 + 0.42 * coil)
    arms[1].elbow.rotation.x = -1.07 - (heavy ? 0.84 : 0.28) * coil + release * (heavy ? 1.57 : 0.91)
    if (model.weapon === 'バッグ') {
      blade.rotation.set(0.87 - 1.9 * release, 1.1 - 2.2 * release, 0.33 + 1.32 * release, 'YXZ')
    } else if (model.weapon === '斧') {
      blade.rotation.set(1.2 - 0.9 * coil + 1.88 * release, 0.32, -0.38, 'YXZ')
    } else if (model.weapon === '大剣') {
      body.rotation.x += 0.21 * release
      chest.rotation.y += 0.23 * direction * (coil - 2 * release)
    }
    arms[0].shoulder.rotation.x -= 0.48 * coil - 0.86 * release
    chest.rotation.y += direction * 0.26 * (coil - 2 * release)
    hem.rotation.y -= direction * 0.11 * (coil - 2 * release)
  } else if (battle.dodgeTimer > 0) {
    const roll = 1 - battle.dodgeTimer / DODGE.time
    const tuck = Math.sin(Math.PI * roll)
    body.position.y = 0.977 - 0.19 * tuck
    body.rotation.set(2 * Math.PI * (0.43 * roll + 0.57 * ease(roll, 0, 1)), 0, 0.16 * tuck)
    blade.rotation.set(1.2, 1.36, -0.28, 'YXZ')
    arms[0].shoulder.rotation.x = -1.75 * tuck
    head.rotation.x = 0.54 * tuck
    legs.forEach(({ thigh, knee }) => {
      thigh.rotation.x = -1.45 * tuck
      knee.rotation.x = 1.62 * tuck
    })
  }
  model.blend(time, battle.dodgeTimer ? 54 : battle.attack ? 38 : 24)
}
