import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { shareUrl } from '../lib/share'

type Props = {
  title: string
  label: string
  text?: string
  /** 公開ディレクトリからの相対パス。省略時は現在のコーデ詳細を共有する。 */
  path?: string
}

export default function LinkShareButton({ title, label, text, path }: Props) {
  const { t } = useI18n()
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle')
  const timer = useRef<number>()

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const flash = (next: 'copied' | 'error') => {
    setState(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), 2500)
  }

  const onShare = async () => {
    const result = await shareUrl({
      title: `${title} — ${t('出勤服アーカイブ')}`,
      text,
      url: path ? `${window.location.origin}${import.meta.env.BASE_URL}${path}` : window.location.href,
    })
    if (result === 'copied') flash('copied')
    if (result === 'error') flash('error')
  }

  return (
    <span className="outfit-share">
      <button
        type="button"
        className="chip outfit-share-btn jp"
        onClick={onShare}
        title={t(label)}
        aria-label={t(label)}
      >
        <span aria-hidden="true">↗</span> {t('共有')}
      </button>
      <span
        className={state === 'error' ? 'outfit-share-msg error jp' : 'outfit-share-msg jp'}
        aria-live="polite"
      >
        {state === 'copied'
          ? t('リンクをコピーしました')
          : state === 'error'
            ? t('コピーできませんでした')
            : ''}
      </span>
    </span>
  )
}
