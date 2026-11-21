import { createContext, useContext } from 'react'
import idle from '../assets/kanshan/idle.webp'
import magic from '../assets/props/magic.svg'
import book from '../assets/props/book.svg'
import sparkle from '../assets/props/sparkle.svg'

// 未取得配置时只展示官方原图；道具始终是独立图层。
export const KanshanPropsContext = createContext(false)
export default function KanshanPortrait({ variant }: { variant: 'magic' | 'ask' }) {
  const enabled = useContext(KanshanPropsContext)
  return <span className={'kanshan-portrait kanshan-' + variant} data-props={enabled}>
    <img className="kanshan-original" src={idle} alt="刘看山" width="320" height="320" />
    {enabled && <>
      <img className="kanshan-prop" src={variant === 'magic' ? magic : book} alt="" aria-hidden="true" />
      {variant === 'ask' && <img className="kanshan-prop prop-hat" src={magic} alt="" aria-hidden="true" />}
      {variant === 'magic' && <img className="kanshan-prop prop-sparkle" src={sparkle} alt="" aria-hidden="true" />}
    </>}
  </span>
}
