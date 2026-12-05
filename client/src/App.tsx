import { useEffect, useState } from 'react'
import ForgePage from './pages/ForgePage'
import VaultPage from './pages/VaultPage'
import BarPage from './pages/BarPage'
import { KanshanPropsContext } from './components/KanshanPortrait'
import { getConfig } from './api'
import { AuthProvider } from './lib/auth'
import LoginButton from './components/LoginButton'

export default function App() {
  const [route, setRoute] = useState(location.hash || '#/')
  const [propsEnabled, setPropsEnabled] = useState(false)
  const [loginEnabled, setLoginEnabled] = useState(false)
  useEffect(() => {
    let active = true
    getConfig().then(config => { if (active) { setPropsEnabled(config.kanshanProps === true); setLoginEnabled(config.loginEnabled === true) } }).catch(() => {})
    return () => { active = false }
  }, [])
  useEffect(() => {
    const navigate = () => { setRoute(location.hash || '#/'); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const detail = route.match(/^#\/bars\/([a-zA-Z0-9-]+)$/)
  return <AuthProvider enabled={loginEnabled}><KanshanPropsContext.Provider value={propsEnabled}>
    <nav className={'site-nav' + (loginEnabled ? ' has-login' : '')} aria-label="主导航"><a className="wordmark" href="#/"><span className="wordmark-zh">失译之银</span><span className="wordmark-dot" aria-hidden="true">·</span><span className="wordmark-en" lang="en">Tarnish</span></a><div className="nav-pages">
      <a href="#/" aria-current={route === '#/' ? 'page' : undefined}>刻银台</a>
      <a href="#/vault" aria-current={(route === '#/vault' || !!detail) ? 'page' : undefined}>银库</a>
    </div><LoginButton /></nav>
    {route === '#/' ? <ForgePage /> : route === '#/vault' ? <VaultPage />
      : detail ? <BarPage key={detail[1]} id={detail[1]} /> : <main><h1>页面不存在</h1><a href="#/">返回刻银台</a></main>}
  </KanshanPropsContext.Provider></AuthProvider>
}
