import { fmtDate } from '../lib/useData'
import type { Outfit } from '../types'
import LinkShareButton from './LinkShareButton'

export default function OutfitShareButton({ outfit }: { outfit: Outfit }) {
  return (
    <LinkShareButton
      title={fmtDate(outfit.date)}
      text={outfit.title}
      label="このコーデのリンクを共有"
    />
  )
}
