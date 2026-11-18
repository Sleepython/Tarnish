import { useEffect, useState } from 'react'
import ForgePage from './pages/ForgePage'
import VaultPage from './pages/VaultPage'
import BarPage from './pages/BarPage'

export default function App() {
  const [route, setRoute] = useState(location.hash || '#/')
  useEffect(() => {
    const navigate = () => { setRoute(location.hash || '#/'); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const detail = route.match(/^#\/bars\/([a-zA-Z0-9-]+)$/)
  return <>
    <nav className="site-nav" aria-label="主导航">
      <a href="#/" aria-current={route === '#/' ? 'page' : undefined}>刻银台</a>
      <a href="#/vault" aria-current={route === '#/vault' ? 'page' : undefined}>银库</a>
    </nav>
    {route === '#/' ? <ForgePage /> : route === '#/vault' ? <VaultPage />
      : detail ? <BarPage key={detail[1]} id={detail[1]} /> : <main><h1>页面不存在</h1><a href="#/">返回刻银台</a></main>}
  </>
}
