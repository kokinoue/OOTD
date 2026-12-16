import * as THREE from 'three'
import type { Weapon } from '../lib/kokiHunt'
import { makeBlade } from './kokiHuntModels3d'
import { batchRig, carve } from './kokiHuntSculpt'

type Outline = [number, number][]

function material(color: number, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness })
}

function relief(group: THREE.Group, mat: THREE.MeshStandardMaterial, outline: Outline, depth: number, z = 0, bevel = 0.006) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))
  const mesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 3,
    }),
    mat,
  )
  mesh.position.z = z - depth / 2
  group.add(mesh)
}

function tote(group: THREE.Group, gold: THREE.MeshStandardMaterial) {
  const leather = material(0x2d2326, 0.44)
  const piping = material(0x523029, 0.53)
  const lining = material(0x170e11, 0.85)
  leather.userData.grain = 'canvas'
  carve(
    group,
    leather,
    [
      [0, -0.65, 0, 0.233, 0.078],
      [0, -0.63, 0, 0.26, 0.098],
      [0, -0.52, 0, 0.25, 0.097],
      [0, -0.37, 0, 0.237, 0.081],
      [0, -0.245, 0, 0.25, 0.064],
    ],
    32,
  )
  carve(
    group,
    lining,
    [
      [0, -0.246, 0, 0.241, 0.06],
      [0, -0.243, 0, 0.238, 0.06],
    ],
    26,
  )
  for (const side of [-1, 1]) {
    const z = side * 0.063
    carve(
      group,
      piping,
      [
        [-0.13, -0.286, z, 0.014, 0.008],
        [-0.094, -0.076, z * 0.45, 0.012, 0.009],
        [-0.048, -0.001, z * 0.21, 0.014, 0.01],
        [0.048, -0.001, z * 0.21, 0.014, 0.01],
        [0.094, -0.076, z * 0.45, 0.012, 0.009],
        [0.13, -0.286, z, 0.014, 0.008],
      ],
      14,
    )
    for (const x of [-0.13, 0.13]) {
      carve(
        group,
        piping,
        [
          [x, -0.611, side * 0.083, 0.014, 0.009],
          [x, -0.43, side * 0.078, 0.014, 0.009],
          [x, -0.26, z, 0.014, 0.009],
        ],
        10,
      )
      carve(
        group,
        gold,
        [
          [x, -0.295, z * 1.09, 0.008, 0.006],
          [x, -0.275, z * 1.09, 0.009, 0.008],
        ],
        12,
      )
    }
    relief(
      group,
      gold,
      [
        [0, -0.307],
        [0.032, -0.341],
        [0, -0.375],
        [-0.032, -0.341],
      ],
      0.009,
      side * 0.085,
    )
    relief(
      group,
      lining,
      [
        [0, -0.32],
        [0.019, -0.341],
        [0, -0.362],
        [-0.019, -0.341],
      ],
      0.004,
      side * 0.096,
      0.002,
    )
  }
}

export function makeGear(weapon: Weapon) {
  if (weapon === '剣') return makeBlade()
  const group = new THREE.Group()
  const gold = material(0xc4914d, 0.31, 0.54)
  gold.userData.grain = 'steel'
  if (weapon === 'バッグ') {
    tote(group, gold)
  } else {
    const axe = weapon === '斧'
    const dark = material(axe ? 0x234354 : 0x363344, 0.38, 0.45)
    const silver = material(0xd4dadd, 0.27, 0.62)
    const crystal = material(axe ? 0x3ee2e1 : 0xff813b, 0.21, 0.26)
    crystal.emissive.copy(crystal.color).multiplyScalar(0.6)
    dark.userData.grain = silver.userData.grain = 'steel'
    const end = axe ? 1.34 : 0.2
    carve(
      group,
      dark,
      [
        [0, -0.25, 0, 0.03, 0.03],
        [0, -0.19, 0, 0.043, 0.043],
        [0, 0.09, 0, 0.033, 0.033],
        [0, end, 0, 0.049, 0.049],
      ],
      14,
    )
    const wrap = material(0x713b2a, 0.74)
    for (let i = 0; i < (axe ? 17 : 5); i++) {
      const y = -0.145 + i * 0.057
      carve(
        group,
        wrap,
        [
          [0, y, 0, 0.047, 0.047],
          [0, y + 0.042, 0, 0.051, 0.051],
        ],
        12,
      )
    }
    for (const h of [-0.21, 0.125, end])
      carve(
        group,
        gold,
        [
          [0, h, 0, 0.051, 0.051],
          [0, h + 0.048, 0, 0.054, 0.054],
        ],
        12,
      )
    if (axe) {
      for (const side of [-1, 1]) {
        const outline: Outline = [
          [0, 1.25],
          [0.2, 1.32],
          [0.36, 1.51],
          [0.447, 1.28],
          [0.436, 1.07],
          [0.355, 0.89],
          [0.22, 0.77],
          [0.244, 0.998],
          [0.118, 1.084],
          [0, 1.05],
        ]
        relief(
          group,
          silver,
          outline.map(([x, y]) => [x * side, y]),
          0.038,
        )
        relief(
          group,
          dark,
          outline.map(([x, y]) => [x * side * 0.86, 1.17 + (y - 1.17) * 0.83]),
          0.077,
        )
        relief(
          group,
          gold,
          [
            [0, 0.975],
            [side * 0.124, 1.15],
            [0, 1.35],
          ],
          0.112,
        )
        relief(
          group,
          crystal,
          [
            [0, 1.041],
            [side * 0.068, 1.15],
            [0, 1.284],
          ],
          0.131,
        )
        for (const face of [-1, 1]) {
          const z = face * 0.046
          carve(
            group,
            gold,
            [
              [0.115 * side, 1.187, z, 0.01, 0.009],
              [0.26 * side, 1.225, z, 0.008, 0.007],
              [0.297 * side, 1.33, z, 0.002, 0.003],
            ],
            14,
          )
          carve(
            group,
            gold,
            [
              [0.218 * side, 0.971, z, 0.003, 0.003],
              [0.277 * side, 1.08, z, 0.009, 0.008],
              [0.271 * side, 1.178, z, 0.006, 0.006],
              [0.145 * side, 1.14, z, 0.004, 0.005],
            ],
            14,
          )
        }
      }
    } else {
      relief(
        group,
        silver,
        [
          [-0.195, 0.24],
          [0.174, 0.24],
          [0.211, 1.658],
          [0.057, 2.05],
          [-0.2, 1.85],
        ],
        0.046,
      )
      relief(
        group,
        dark,
        [
          [-0.175, 0.24],
          [0.115, 0.24],
          [0.139, 1.636],
          [0.026, 1.93],
          [-0.17, 1.81],
        ],
        0.091,
      )
      relief(
        group,
        gold,
        [
          [-0.34, 0.42],
          [-0.184, 0.26],
          [0, 0.17],
          [0.184, 0.26],
          [0.34, 0.42],
          [0.112, 0.36],
          [0, 0.51],
          [-0.112, 0.36],
        ],
        0.129,
      )
      relief(
        group,
        crystal,
        [
          [0, 0.266],
          [0.05, 0.358],
          [0, 0.45],
          [-0.05, 0.358],
        ],
        0.147,
      )
      for (const side of [-1, 1]) {
        relief(
          group,
          gold,
          [
            [-0.104, 0.374],
            [-0.087, 0.4],
            [-0.082, 1.67],
            [-0.105, 1.74],
          ],
          0.008,
          side * 0.055,
        )
        relief(
          group,
          crystal,
          [
            [-0.025, 0.54],
            [0.026, 0.65],
            [0.025, 1.66],
            [0.006, 1.58],
          ],
          0.007,
          side * 0.056,
        )
        for (let i = 0; i < 5; i++) {
          const y = 0.6 + i * 0.186
          relief(
            group,
            dark,
            [
              [-0.066, y],
              [0.067, y + 0.08],
              [0.052, y + 0.124],
              [-0.062, y + 0.045],
            ],
            0.012,
            side * 0.067,
            0.003,
          )
        }
        relief(
          group,
          dark,
          [
            [-0.29, 0.382],
            [0, 0.201],
            [0.29, 0.382],
            [0.11, 0.31],
            [0, 0.43],
            [-0.11, 0.31],
          ],
          0.01,
          side * 0.075,
          0.003,
        )
        relief(
          group,
          crystal,
          [
            [0, 0.282],
            [0.043, 0.353],
            [0, 0.414],
            [-0.043, 0.353],
          ],
          0.012,
          side * 0.087,
        )
      }
    }
  }
  batchRig(group)
  return group
}
