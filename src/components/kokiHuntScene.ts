import * as THREE from 'three'
import {
  ATTACKS,
  CHARGE_SPEED,
  CHARGE_TIME,
  flightPosition,
  flightHeight,
  landingForce,
  hitRadius,
  lowPass,
  strikeProgress,
  type Battle,
} from '../lib/kokiHunt'
import { makeBlade, makeHanger, makeScarf, photoActor, posePlayer, poseRival } from './kokiHuntModels3d'
import { RIVAL_LOOKS, type HuntLook } from '../lib/kokiHuntLooks'
import { poseHunter, type Hunter } from './kokiHuntCreatures'
import { clearScene } from './kokiHuntRig'
import { poseMonster, type Monster } from './kokiHuntMonster'
import { huntCamera, turnToward } from '../lib/kokiHuntCamera'
import { GROUND_SCALE, groundHeight, groundPosition, makeWorld, type Landscape } from './kokiHuntWorld3d'

const yawOf = (x: number, z: number) => Math.atan2(x, z)

function makeWarning() {
  const geometry = new THREE.PlaneGeometry(1, 1, 18, 10)
  geometry.rotateX(-Math.PI / 2)
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      extent: { value: new THREE.Vector2() },
      inset: { value: new THREE.Vector2() },
      clock: { value: 0 },
      danger: { value: 0 },
    },
    vertexShader: `
      varying vec2 mark;
      varying vec2 point;
      void main() {
        mark=uv-0.5;
        vec4 world=modelMatrix*vec4(position,1.0);
        point=world.xz;
        world.y=.19*sin(world.x*.28)*cos(world.z*.38)+.07*sin(world.z*.82+world.x*.37)+.075;
        gl_Position=projectionMatrix*viewMatrix*world;
      }
    `,
    fragmentShader: `
      uniform vec2 extent, inset;
      uniform float clock, danger;
      varying vec2 mark;
      varying vec2 point;
      void main() {
        vec2 xy=mark*extent;
        float radius=extent.y*.5;
        float shaft=extent.x*.5-radius;
        float distance=length(vec2(max(0.0,abs(xy.x)-shaft),xy.y))/radius;
        if(distance>=1.0 || abs(point.x)>inset.x || abs(point.y)>inset.y) discard;
        float border=smoothstep(.89,.95,distance);
        float hatch=sin((xy.x+xy.y)*9.5+clock*4.0);
        float front=1.0-smoothstep(.025,.095,abs(distance-danger));
        float stitch=step(.45,fract((xy.x+xy.y)*1.85));
        vec3 tint=mix(vec3(.61,.074,.02),vec3(1.0,.49,.105),border);
        tint=mix(tint,vec3(1.,.84,.64),front*.85+border*stitch*.12);
        float alpha=.245+smoothstep(.65,1.0,hatch)*.11+border*.52+front*.29+danger*.12;
        gl_FragColor=vec4(tint,alpha);
        #include <colorspace_fragment>
      }
    `,
  })
  const mark = new THREE.Mesh(geometry, material)
  mark.renderOrder = 2
  mark.visible = false
  return mark
}

function updateWarning(warning: ReturnType<typeof makeWarning>, battle: Battle, x: number, z: number) {
  const { uniforms } = warning.material
  const charging = battle.pattern === 'charge'
  const strike = battle.phase === 'strike'
  warning.visible = battle.phase === 'windup' || strike
  if (!warning.visible) return
  let reach = charging ? CHARGE_SPEED * (strike ? battle.phaseTimer : CHARGE_TIME) * GROUND_SCALE : 0
  const diameter = hitRadius[battle.pattern] * 2 * GROUND_SCALE
  let angle = -Math.atan2(battle.aim.y, battle.aim.x)
  if (battle.flight) {
    const end = groundPosition(battle.flight.landing, battle.field)
    const start =
      battle.pattern === 'glide'
        ? groundPosition(flightPosition(battle.flight, true, Math.max(lowPass, strikeProgress(battle))), battle.field)
        : end
    x = start.x
    z = start.z
    reach = Math.hypot(end.x - x, end.z - z)
    angle = -Math.atan2(end.z - z, end.x - x)
  }
  warning.scale.set(reach + diameter, 1, diameter)
  warning.rotation.y = angle
  warning.position.set(x + Math.cos(angle) * reach * 0.5, 0, z - Math.sin(angle) * reach * 0.5)
  uniforms.extent.value.set(reach + diameter, diameter)
  uniforms.inset.value.set(battle.field.width * GROUND_SCALE * 0.5, battle.field.height * GROUND_SCALE * 0.5)
  uniforms.clock.value = battle.elapsed
  uniforms.danger.value = strike
    ? 1
    : THREE.MathUtils.clamp(1 - battle.phaseTimer / (battle.hunt.windup * (battle.monsterHp <= battle.hunt.hp * 0.35 ? 0.8 : 1)), 0, 1)
}

function makeSparks() {
  const geometry = new THREE.BufferGeometry()
  const position = new THREE.BufferAttribute(new Float32Array(24 * 3), 3)
  position.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  const material = new THREE.PointsMaterial({
    color: 0xffc160,
    size: 0.125,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const group = new THREE.Points(geometry, material)
  group.frustumCulled = false
  group.renderOrder = 4
  return group
}

function updateSparks(sparks: ReturnType<typeof makeSparks>, battle: Battle, x: number, z: number) {
  sparks.visible = battle.impact > 0
  if (!sparks.visible) return
  const age = 1 - battle.impact / 0.24
  sparks.position.y = groundHeight(x, z) + 0.6
  const points = sparks.geometry.getAttribute('position')
  for (let i = 0; i < points.count; i += 1) {
    const angle = i * 2.4
    const range = age * (0.78 + (i % 5) * 0.29)
    points.setXYZ(i, x + Math.cos(angle) * range, 1.11 + age * (1.4 + (i % 7) * 0.2) - age ** 2 * 1.6, z + Math.sin(angle) * range)
  }
  points.needsUpdate = true
  sparks.material.opacity = Math.max(0, 1 - age)
  sparks.material.color.setHex(battle.impactedMonster ? 0xffbd57 : 0xff7b57)
}

function makeSlash() {
  const geometry = new THREE.PlaneGeometry(1, 1, 48, 1)
  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i)
    const angle = (u - 0.5) * 2.7
    const radius = 1 - 0.33 * (1 - uv.getY(i)) * Math.sin(u * Math.PI)
    pos.setXYZ(i, Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
  }
  const slash = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { tint: { value: new THREE.Color() }, strength: { value: 0 } },
      vertexShader: `
      varying vec2 mark;
      void main(){mark=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
      fragmentShader: `
      varying vec2 mark;
      uniform float strength;
      uniform vec3 tint;
      void main(){
        float f=pow(mark.y,3.)+.44*smoothstep(.48,.53,mark.y)*(1.-smoothstep(.54,.59,mark.y));
        gl_FragColor=vec4(mix(tint,vec3(1.),pow(mark.y,8.)),strength*f*sin(mark.x*3.14159));
        #include <colorspace_fragment>
      }
    `,
    }),
  )
  slash.renderOrder = 3
  return slash
}

function makeFootfalls(scene: THREE.Scene, warm: boolean) {
  const geometry = new THREE.BufferGeometry()
  const positions = new THREE.BufferAttribute(new Float32Array(48 * 3), 3)
  positions.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positions)
  const dust = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      transparent: true,
      depthWrite: false,
      opacity: 0.4,
      color: warm ? 0xffdaa5 : 0xdee9cd,
      size: 0.36,
    }),
  )
  dust.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      diffuseColor.a*=1.-smoothstep(.02,.5,length(gl_PointCoord-.5));
    `,
    )
  }
  dust.frustumCulled = false
  scene.add(dust)
  let cursor = 0,
    lastEmission = 0
  const particles = Array.from({ length: positions.count }, () => ({ birth: -1, x: 0, z: 0 }))
  return (time: number, player: THREE.Vector3, monster: THREE.Vector3, running: boolean, charging: boolean) => {
    if ((running || charging) && time - lastEmission > 0.034) {
      lastEmission = time
      const { x, z } = charging ? monster : player
      const spread = charging ? 2 : 0.44
      for (let i = 0; i < (charging ? 6 : 3); i++) {
        const particle = particles[cursor++ % particles.length]
        particle.x = x + spread * (Math.random() - 0.5)
        particle.z = z + spread * (Math.random() - 0.5)
        particle.birth = time
      }
    }
    particles.forEach(({ birth, x, z }, i) => {
      const age = time - birth
      positions.setXYZ(i, x + Math.sin(i) * age, age > 0.35 ? -5 : groundHeight(x, z) + 0.1 + age * (1.5 + Math.cos(i)) - 6 * age * age, z)
    })
    positions.needsUpdate = true
  }
}

function contact(radius: number) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2, 12, 12),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec2 v;
        void main(){
          v=uv*2.-1.;
          vec4 world=modelMatrix*vec4(position,1.);
          world.y=.19*sin(world.x*.28)*cos(world.z*.38)+.07*sin(world.z*.82+world.x*.37)+.03;
          gl_Position=projectionMatrix*viewMatrix*world;
        }
      `,
      fragmentShader: `
        varying vec2 v;
        void main(){gl_FragColor=vec4(.045,.015,.01,.6*pow(max(0.,1.-dot(v,v)),2.));}
      `,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  return shadow
}

export type HuntActors = [HTMLImageElement, HTMLImageElement] | { hunter: Hunter; monster: Monster }

export function makeHuntScene(canvas: HTMLCanvasElement, initial: Battle, look: HuntLook, actors: HuntActors, landscape: Landscape) {
  const mobile = window.matchMedia('(pointer: coarse), (max-width: 700px)').matches
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: !mobile,
    powerPreference: mobile ? 'default' : 'high-performance',
  })
  renderer.setClearColor(0x364844)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  const updateWorld = makeWorld(scene, initial.hunt.id, mobile, landscape, initial.field)
  const photos = Array.isArray(actors)
  const gale = !photos && initial.hunt.id === 'gale'
  const player = photos ? photoActor(look, actors[0], 2.1, makeBlade()) : actors.hunter
  const monster = photos
    ? photoActor(RIVAL_LOOKS[initial.hunt.id], actors[1], 2.7, initial.hunt.id === 'cinder' ? makeHanger() : makeScarf())
    : actors.monster
  // 背後へ回り込む間だけ手前の表面を抜き、ハンターの位置を見失わないようにする。
  const playerView = { value: new THREE.Vector3() }
  const restoreShaders = new Map<THREE.Material, () => void>()
  if (!photos) {
    for (const actor of [monster, player]) {
      actor.root.traverse((mesh) => {
        if (!(mesh instanceof THREE.Mesh)) return
        const material = mesh.material as THREE.MeshStandardMaterial
        if (restoreShaders.has(material)) return
        const prepare = material.onBeforeCompile
        const key = material.customProgramCacheKey
        restoreShaders.set(material, () => {
          material.onBeforeCompile = prepare
          material.customProgramCacheKey = key
        })
        const baseKey = material.customProgramCacheKey()
        material.customProgramCacheKey = () => (actor === monster ? 'beast' : 'hunter') + baseKey
        material.onBeforeCompile = (shader, renderer) => {
          prepare.call(material, shader, renderer)
          shader.uniforms.playerView = playerView
          shader.fragmentShader =
            'uniform vec3 playerView;\n' +
            shader.fragmentShader.replace(
              '#include <opaque_fragment>',
              `
            float edge=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),3.);
            outgoingLight+=vec3(.16,.13,.085)*edge*smoothstep(-.7,.7,normal.y);
            ${
              actor === monster
                ? `
              vec2 delta=vViewPosition.xy*(playerView.z/vViewPosition.z)-playerView.xy;
              delta.y=max(0.,abs(delta.y)-.62);
              float occlusion=(1.-smoothstep(.48,.86,length(delta)))*smoothstep(.14,.57,playerView.z-vViewPosition.z);
              float fade=min(1.-occlusion,smoothstep(.75,1.7,vViewPosition.z));
              if (fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837)))) > fade) discard;
            `
                : ''
            }
            #include <opaque_fragment>
          `,
            )
        }
      })
    }
  }
  const feet = contact(0.96),
    shade = contact(photos ? 1.2 : 7.38)
  scene.add(feet, shade)
  const pawShadows =
    'legs' in monster
      ? monster.legs.map((leg) => {
          const shadow = contact(leg.front ? 2.44 : 1.58)
          scene.add(shadow)
          return shadow
        })
      : []
  const warning = makeWarning()
  const sparks = makeSparks()
  const footfalls = makeFootfalls(scene, initial.hunt.id === 'cinder')
  const flash = new THREE.PointLight(0xffab53, 0, 5)
  scene.add(flash)
  const slash = makeSlash()
  scene.add(player.root, monster.root, warning, sparks, slash)

  const camera = new THREE.PerspectiveCamera(56, 1, 0.08, 350)
  const foot = new THREE.Vector3()
  function plantFoot(leg: THREE.Object3D, lower: THREE.Object3D, y: number, z: number, stance: number) {
    foot.set(0, y, z)
    lower.localToWorld(foot)
    const height = groundHeight(foot.x, foot.z) - foot.y
    const vertical = leg.parent!.matrixWorld.elements[5]
    leg.position.y += THREE.MathUtils.clamp(height / vertical, -0.16, 0.28) * stance
  }
  const projected = new THREE.Vector3()
  const focus = new THREE.Vector3()
  const target = new THREE.Vector3()
  const orbit = huntCamera(yawOf(initial.monster.x - initial.player.x, initial.monster.y - initial.player.y))
  player.root.rotation.y = orbit.yaw
  monster.root.rotation.y = yawOf(initial.aim.x, initial.aim.y)
  const marker = canvas.parentElement?.querySelector<HTMLElement>('.fm-target')
  const radar = canvas.parentElement?.querySelector<HTMLElement>('.fm-radar')
  let endTime = 0
  let preceding = groundPosition(initial.player, initial.field)
  let gait = 0
  let stride = 0
  let setback = 1
  let monsterGait = 0
  let monsterStride = 0
  let lastMonster = groundPosition(initial.monster, initial.field)
  let close = 0
  let fitted = false
  let dirty = true
  let width = 0
  let height = 0
  let ratio = mobile ? 1.55 : 1.45
  let smoothFrameMs = 16
  let slowFrames = 0
  let lastBattle: Battle | null = null

  function frameSize() {
    const nextWidth = canvas.clientWidth
    const nextHeight = canvas.clientHeight
    if (nextWidth === 0 || nextHeight === 0) return
    if (!dirty && nextWidth === width && nextHeight === height) return
    width = nextWidth
    height = nextHeight
    const cap = Math.sqrt((mobile ? 720000 : 1400000) / (width * height))
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratio, cap))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.fov = photos ? (camera.aspect < 0.8 ? 66 : 52) : camera.aspect < 0.8 ? 74 : gale ? 66 : 58
    camera.updateProjectionMatrix()
    dirty = false
  }

  function render(battle: Battle, dt: number, paused: boolean) {
    if (dt > 0 && !paused) {
      smoothFrameMs += (dt * 1000 - smoothFrameMs) * 0.05
      slowFrames = smoothFrameMs > 26 ? slowFrames + 1 : 0
      if (slowFrames >= 55 && ratio > 0.7) {
        ratio = Math.max(0.7, ratio - 0.15)
        slowFrames = 0
        dirty = true
      }
    }
    const resized = dirty || width !== canvas.clientWidth || height !== canvas.clientHeight
    if (paused && lastBattle === battle && !resized) return
    frameSize()
    if (paused) dt = 0
    lastBattle = battle
    const p = groundPosition(battle.player, battle.field)
    const m = groundPosition(battle.monster, battle.field)
    const dx = m.x - p.x
    const dz = m.z - p.z
    const distance = Math.hypot(dx, dz)
    const driftX = p.x - preceding.x
    const driftZ = p.z - preceding.z
    const speed = dt > 0 ? Math.min(1, Math.hypot(driftX, driftZ) / dt / 8.7) : 0
    const travelled = Math.hypot(m.x - lastMonster.x, m.z - lastMonster.z)
    const air = flightHeight(battle)
    const landing = landingForce(battle)
    const cadence = 1 - Math.exp(-dt * 15)
    stride += ((battle.dodgeTimer ? 0 : speed) - stride) * cadence
    gait += stride * dt * 16
    monsterStride += ((!battle.flight && dt > 0 ? Math.min(1, travelled / dt / 3.5) : 0) - monsterStride) * cadence
    monsterGait += Math.min(12 * dt, travelled * 1.02)
    lastMonster = m
    preceding = p
    const bearing = yawOf(dx, dz)
    orbit.update(bearing, distance, dt)
    const { yaw, pitch, zoom, locked } = orbit
    const blend = 1 - Math.exp(-dt * 17)
    if (battle.result) {
      endTime = Math.min(1, endTime + dt * 1.65)
      battle = { ...battle, attack: null, elapsed: battle.elapsed + endTime, impact: Math.max(0, battle.impact - endTime) }
    }

    player.root.position.set(p.x, groundHeight(p.x, p.z), p.z)
    monster.root.position.set(m.x, groundHeight(m.x, m.z), m.z)
    feet.position.copy(player.root.position)
    shade.position.copy(monster.root.position)
    if ('body' in player && 'body' in monster) {
      const heading = battle.dodgeTimer
        ? yawOf(battle.dodgeDir.x, battle.dodgeDir.y)
        : speed > 0.02 && !battle.attack
          ? yawOf(driftX, driftZ)
          : battle.attack || locked
            ? bearing
            : player.root.rotation.y
      player.root.rotation.y = turnToward(player.root.rotation.y, heading, 1 - Math.exp(-(battle.dodgeTimer ? 36 : 19) * dt))
      monster.root.rotation.y = turnToward(monster.root.rotation.y, yawOf(battle.aim.x, battle.aim.y), blend)
      // 突進ですれ違った後も頭を基準にするとカメラが胴体に入ってしまう。
      const facing = -Math.cos(monster.root.rotation.y - bearing)
      setback += (THREE.MathUtils.smoothstep(facing, -0.75, 0.45) - setback) * (1 - Math.exp(-dt * 9))
      monster.root.translateZ(-(gale ? 5.94 : 7.94) * setback)
      monster.root.position.y = groundHeight(monster.root.position.x, monster.root.position.z)
      shade.position.copy(monster.root.position)
      poseHunter(player, battle, gait, stride)
      poseMonster(monster, battle, monsterGait, monsterStride)
      if (!battle.result && !battle.dodgeTimer && player.body.rotation.x < 0.6) {
        for (const { thigh, foot } of player.legs) plantFoot(thigh, foot, -0.103, 0.076, 1 - stride)
      }
      if (!battle.result && battle.phase !== 'strike') {
        for (const leg of monster.legs) plantFoot(leg.hip, leg.foot, -leg.height, 0.09, 1 - monsterStride)
      }
      monster.legs.forEach(({ foot }, i) => {
        const shadow = pawShadows[i]
        shadow.visible = !battle.result && battle.phase !== 'strike'
        foot.getWorldPosition(shadow.position)
      })
      if (battle.result) {
        const fallen = battle.result === 'won' ? monster : player
        fallen.body.rotation.z = endTime * 1.45
        fallen.body.position.y *= 1 - 0.48 * endTime
      }
    } else if ('photo' in player && 'photo' in monster) {
      posePlayer(player, battle, gait, speed)
      poseRival(monster, battle)
    }

    updateWarning(warning, battle, m.x, m.z)
    const impactX = p.x + (battle.impactedMonster ? dx * 0.54 : 0)
    const impactZ = p.z + (battle.impactedMonster ? dz * 0.54 : 0)
    updateSparks(sparks, battle, impactX, impactZ)
    flash.position.set(impactX, 1.72, impactZ)
    flash.intensity = battle.impact ** 2 * 560
    footfalls(
      battle.elapsed,
      player.root.position,
      monster.root.position,
      speed > 0.5,
      (battle.phase === 'strike' && battle.pattern === 'charge') || landing > 0.42,
    )
    const attack = battle.attack && ATTACKS[battle.weapon][battle.attack]
    slash.visible = Boolean(attack && battle.playerTimer <= attack.time * 0.4)
    if (attack && slash.visible) {
      const heavy = battle.attack === 'heavy'
      slash.material.uniforms.tint.value.setHex(heavy ? 0xffbd59 : 0xffe9d0)
      const sweep = 1 - battle.playerTimer / (attack.time * 0.4)
      const side = battle.combo === 2 ? -1 : 1
      slash.material.uniforms.strength.value = Math.sin(sweep * Math.PI) ** 0.5
      slash.position.set(p.x, player.root.position.y + 1.25, p.z)
      slash.rotation.set(-1.1, bearing - Math.PI * 0.5 + side * (0.5 - sweep) * 1.8, 0.15, 'YXZ')
      slash.scale.setScalar(((heavy ? 3.36 : 2.71) * attack.range) / ATTACKS.剣[heavy ? 'heavy' : 'slash'].range)
    }

    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const narrow = camera.aspect < 0.8
    const desired = locked ? 1 - THREE.MathUtils.smoothstep(distance, 3.4, 8) : 0
    close += (desired - close) * (fitted ? 1 - Math.exp(-dt * 9) : 1)
    const flight = locked ? air * (battle.pattern === 'glide' ? 1 : 0.86) : 0
    const follow = (narrow ? 6.35 : 5.15) + zoom + (photos ? close * 1.65 : (gale ? 4.5 : 2.04) + close * 3.12 + flight * 5.3)
    const shoulder = narrow ? 0.54 : 1.06
    const shake = (battle.impact * (battle.impactedMonster ? 0.12 : 0.21) + landing * 0.13) * Math.sin(battle.elapsed * 49)
    target.set(p.x, player.root.position.y + 1.22 + close * (photos ? 0.52 : 0.36), p.z)
    if (!fitted) focus.copy(target)
    else focus.lerp(target, blend)
    fitted = true
    const angle = pitch + (photos ? 0.13 : 0.035) * close
    const back = Math.cos(angle) * follow
    camera.position.set(
      focus.x - sin * back - cos * shoulder,
      Math.max(1.22, focus.y + Math.sin(angle) * follow + shake),
      focus.z - cos * back + sin * shoulder,
    )
    camera.lookAt(
      focus.x + sin * 2.8 - cos * shoulder * 0.43,
      focus.y + (photos ? 0.27 : (gale ? 2.88 : 1.86) + 0.48 * close + flight * 2.81),
      focus.z + cos * 2.8 + sin * shoulder * 0.43,
    )
    camera.updateMatrixWorld()
    playerView.value.copy(player.root.position)
    playerView.value.y += 1.03
    playerView.value.applyMatrix4(camera.matrixWorldInverse).negate()
    if (photos) {
      for (const actor of [player, monster]) {
        actor.root.rotation.y = yawOf(camera.position.x - actor.root.position.x, camera.position.z - actor.root.position.z)
      }
    }
    if (marker) {
      projected.set(m.x, monster.root.position.y + (photos ? 3.05 : 13.8 + air * 9), m.z).project(camera)
      const visible = Math.abs(projected.x) < 0.94 && projected.y < 0.82 && projected.y > -0.88 && projected.z < 1
      marker.hidden = !visible
      marker.style.left = 50 + projected.x * 50 + '%'
      marker.style.top = 50 - projected.y * 50 + '%'
    }
    if (radar) {
      const r = Math.min(0.41, distance / 48)
      radar.style.setProperty('--rx', 50 + 100 * r * Math.sin(yaw - bearing) + '%')
      radar.style.setProperty('--ry', 50 - 100 * r * Math.cos(yaw - bearing) + '%')
      radar.style.setProperty('--north', yaw - Math.PI + 'rad')
    }
    updateWorld(battle.elapsed, camera, player.root.position)
    renderer.render(scene, camera)
  }

  return {
    render,
    orbit,
    get yaw() {
      return orbit.yaw
    },
    dispose() {
      restoreShaders.forEach((restore) => restore())
      clearScene(scene)
      renderer.dispose()
      if (!canvas.isConnected) renderer.forceContextLoss()
    },
  }
}

// 一覧では戦闘用の大きな地形やシャドウマップをクエストごとに保持しない。
export function previewMonster(canvas: HTMLCanvasElement, battle: Battle, model: Monster) {
  const scene = new THREE.Scene()
  const winged = model.wings.length > 0
  const span = winged ? 10.54 : 7.3
  const camera = new THREE.OrthographicCamera(-span, span, span / 2, -span / 2, 0.1, 80)
  model.root.scale.setScalar(1)
  camera.position.set(32, 4.6, 5.5)
  camera.lookAt(0, winged ? 2.57 : 2.06, winged ? -6.52 : -2.57)
  const key = new THREE.DirectionalLight(0xffe6c3, 3.5)
  key.position.set(6, 7, 5)
  const rim = new THREE.DirectionalLight(winged ? 0x85ffff : 0xff9232, 5)
  rim.position.set(-4, 4, -3)
  scene.add(model.root, key, rim, new THREE.HemisphereLight(0xfffaff, 0xaabba3, 1.95))
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.setSize(800, 400, false)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0,
    last = performance.now()
  function draw(now: number) {
    if (!document.hidden) {
      battle.elapsed += Math.min(0.05, (now - last) * 0.001)
      last = now
      poseMonster(model, battle, 0, 0, true)
      model.root.rotation.y = Math.sin(battle.elapsed * 0.41) * 0.194
      renderer.render(scene, camera)
    }
    if (!reduced.matches) frame = requestAnimationFrame(draw)
  }
  draw(last)
  return () => {
    cancelAnimationFrame(frame)
    clearScene(scene)
    renderer.dispose()
    if (!canvas.isConnected) renderer.forceContextLoss()
  }
}
