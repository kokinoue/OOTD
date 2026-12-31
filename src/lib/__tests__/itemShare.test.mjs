import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { decodeHash } from '../router'
import { itemShare } from '../share'

const base = new URL('../../../public/', import.meta.url)

describe.each([
  ['pants|26ssgeorgia', 'georgia-denim'],
  ['bag|patagonia', 'patagonia-linked-pack-16l'],
  ['shoes|leyuccas#black', 'le-yuccas-black'],
  ['pants|currentage', 'currentage-cutwork-shorts'],
])('アイテムの共有ページ %s', (id, slug) => {
  const path = 'item/' + slug + '/'
  const url = 'https://kokinoue.github.io/OOTD/' + path
  const page = readFileSync(new URL(path + 'index.html', base), 'utf8')

  it('共有ボタンとOGP・XのカードでURLとタイトルが一致する', () => {
    const share = itemShare(id)
    expect(share.path).toBe(path)
    const title = share.title + ' — 出勤服アーカイブ'
    expect(page).toContain(`property="og:url" content="${url}"`)
    expect(page).toContain(`property="og:title" content="${title}"`)
    expect(page).toContain(`name="twitter:title" content="${title}"`)
  })

  it('色の指定も含めて同じアイテムの着用一覧に遷移する', () => {
    const target = page.match(/location\.replace\('([^']+)'\)/)?.[1]
    const route = new URL(target, url)
    expect(route.pathname).toBe('/OOTD/')
    expect(decodeHash(route.hash)).toMatchObject({ view: 'fits', filters: { itemId: id } })
    expect(page).toContain(`href="${target}"`)
    expect(page).toContain(`content="0;url=${target}"`)
  })

  it('OGPとXのカードに同じ1200×630の画像を使う', async () => {
    expect(page).toContain('name="twitter:card" content="summary_large_image"')
    expect(page).toContain(`property="og:image" content="${url}og.png"`)
    expect(page).toContain(`name="twitter:image" content="${url}og.png"`)
    const image = readFileSync(new URL(path + 'og.png', base))
    expect(await sharp(image).metadata()).toMatchObject({ width: 1200, height: 630 })
  })
})

it.each(['pants|other', 'shirt|26ssgeorgia', 'shoes|leyuccas', 'shoes|leyuccas#burgundy', 'shirt|currentage'])(
  '対象外のアイテム %s に共有ページを割り当てない',
  (id) => expect(itemShare(id)).toBeNull(),
)
