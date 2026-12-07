import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ethers } from 'ethers'
import {
  deployment,
  IS_DEMO_ACCOUNTS,
  NETWORK,
  loadAll,
  provider,
  contractFor,
  connectWallet,
  explainError,
  explorerTx,
  explorerAddr,
  ROLE,
  short,
} from './lib/chain'
import Verify from './pages/Verify'
import Distillery from './pages/Distillery'
import Warehouse from './pages/Warehouse'
import Market from './pages/Market'
import TagLab from './pages/TagLab'
import Admin from './pages/Admin'

const TABS = [
  { id: 'verify', label: '병 이력 확인', needsWallet: false },
  { id: 'market', label: '위스키 거래', needsWallet: true },
]
const OPERATIONS = [
  { id: 'distillery', label: '증류소 출고', hint: '병 등록', needsWallet: true },
  { id: 'warehouse', label: '보관창고', hint: '입출고 · 환경', needsWallet: true },
  { id: 'tags', label: 'NFC 태그 시뮬레이터', hint: '개봉 · 복제', needsWallet: false },
  { id: 'admin', label: '참여자', hint: '역할 관리', needsWallet: false },
]
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

function parseHash() {
  const [, tab, arg] = window.location.hash.split('/')
  return { tab: [...TABS, ...OPERATIONS].some((t) => t.id === tab) ? tab : 'verify', arg }
}

const store = {
  get: (k, d) => {
    try {
      return localStorage.getItem(k) ?? d
    } catch {
      return d
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      /* ignore */
    }
  },
}

export default function App() {
  const [route, setRoute] = useState(parseHash)
  // 로컬 데모: 공개 테스트 계정 중 선택 / 공개 네트워크: 연결한 지갑
  const [accountIdx, setAccountIdx] = useState(() => Number(store.get('whisky.account', 5)))
  const [wallet, setWallet] = useState(null)
  const [state, setState] = useState({ bottles: [], participants: {}, admin: null })
  const [loaded, setLoaded] = useState(false)
  const [balance, setBalance] = useState(null)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const transactionPending = useRef(false)
  const operationsMenu = useRef(null)
  const accountMenu = useRef(null)

  const account = IS_DEMO_ACCOUNTS ? (deployment.accounts[accountIdx] ?? deployment.accounts[0]) : wallet

  const refresh = useCallback(async () => {
    try {
      const [s, bal] = await Promise.all([loadAll(), account ? provider.getBalance(account.address) : null])
      setState(s)
      setBalance(bal)
      setError(null)
      setLoaded(true)
    } catch (e) {
      setError(explainError(e))
    } finally {
      setLoading(false)
    }
  }, [account])

  useEffect(() => {
    refresh()
    const t = setInterval(refresh, IS_DEMO_ACCOUNTS ? 5000 : 15000)
    return () => clearInterval(t)
  }, [refresh])

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (operationsMenu.current) operationsMenu.current.open = false
    const label = [...TABS, ...OPERATIONS].find((tab) => tab.id === route.tab)?.label
    document.title = `${label} · Sealed Provenance`
    window.scrollTo(0, 0)
  }, [route.tab])

  // 공개 네트워크: 지갑 계정 변경 감지
  useEffect(() => {
    if (IS_DEMO_ACCOUNTS || !window.ethereum?.on) return
    const onAccounts = (accs) => setWallet(accs?.[0] ? { address: ethers.getAddress(accs[0]), label: '내 지갑' } : null)
    window.ethereum.on('accountsChanged', onAccounts)
    // 이미 연결 허용된 지갑이면 조용히 복원
    window.ethereum.request({ method: 'eth_accounts' }).then(onAccounts).catch(() => {})
    return () => window.ethereum.removeListener?.('accountsChanged', onAccounts)
  }, [])

  const doConnect = async () => {
    try {
      setWallet(await connectWallet())
    } catch (e) {
      setToast({ ok: false, text: `지갑 연결 실패: ${explainError(e)}` })
    }
  }

  const selectAccount = (i) => {
    setAccountIdx(i)
    if (accountMenu.current) accountMenu.current.open = false
    store.set('whisky.account', String(i))
  }

  const nameOf = useCallback(
    (addr) => {
      if (!addr || addr === ethers.ZeroAddress) return '—'
      const p = state.participants[addr.toLowerCase()]
      if (p?.name) return p.name
      const a = [...deployment.accounts, ...(deployment.directory ?? [])].find(
        (x) => x.address.toLowerCase() === addr.toLowerCase(),
      )
      if (a) return a.label
      if (account && addr.toLowerCase() === account.address.toLowerCase()) return `나 (${short(addr)})`
      return short(addr)
    },
    [state.participants, account],
  )

  /** 이름을 아는 주소 목록 (양도 대상, 역할 지정 등에 사용) */
  const people = useMemo(() => {
    const m = new Map()
    for (const a of [...deployment.accounts, ...(deployment.directory ?? [])]) m.set(a.address.toLowerCase(), a.address)
    for (const a of Object.keys(state.participants)) if (!m.has(a)) m.set(a, ethers.getAddress(a))
    for (const b of state.bottles) if (!m.has(b.owner.toLowerCase())) m.set(b.owner.toLowerCase(), b.owner)
    return [...m.values()].map((address) => ({ address, label: nameOf(address) }))
  }, [state.participants, state.bottles, nameOf])

  /** 트랜잭션 실행 공통 처리 */
  const send = useCallback(
    async (label, fn) => {
      if (!account) {
        setToast({ ok: false, text: '먼저 지갑을 연결하세요.' })
        return null
      }
      if (transactionPending.current) return null
      transactionPending.current = true
      setBusy(true)
      try {
        const c = await contractFor(account)
        const tx = await fn(c)
        setToast({ ok: true, pending: true, text: `${label} 전송됨 · 블록 포함 대기 중…`, hash: tx.hash })
        const receipt = await tx.wait()
        setToast({ ok: true, text: `${label} 완료 · 블록 #${receipt.blockNumber}`, hash: receipt.hash })
        await refresh()
        return receipt
      } catch (e) {
        setToast({ ok: false, text: `${label} 실패: ${explainError(e)}` })
        return null
      } finally {
        transactionPending.current = false
        setBusy(false)
      }
    },
    [account, refresh],
  )

  useEffect(() => {
    if (!toast?.ok || toast.pending) return
    const t = setTimeout(() => setToast(null), 8000)
    return () => clearTimeout(t)
  }, [toast])

  const me = useMemo(
    () => (account && state.participants[account.address.toLowerCase()]) || { role: 0, name: '' },
    [state.participants, account],
  )
  const ctx = useMemo(
    () => ({ account, me, ...state, people, nameOf, send, busy, refresh, loading, loaded, arg: route.arg }),
    [account, me, state, people, nameOf, send, busy, refresh, loading, loaded, route.arg],
  )
  const tab = [...TABS, ...OPERATIONS].find((t) => t.id === route.tab)
  const isOperations = OPERATIONS.some((t) => t.id === route.tab)
  // NFC 스티커 URL(#/verify/<병 ID>)로 열렸을 때: 소개 영역 없이 바로 그 병의 이력
  const nfcLanding = route.tab === 'verify' && /^\d+$/.test(route.arg ?? '')
  const accountRole = account && same(account.address, state.admin) ? '관리자' : ROLE[me.role]
  const networkLabel = IS_DEMO_ACCOUNTS ? '로컬 데모' : (deployment.networkName ?? NETWORK)

  return (
    <div className="app">
      <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); document.getElementById('main-content')?.scrollIntoView() }}>본문으로 건너뛰기</a>
      <header className="top">
        <a className="brand" href="#/verify" aria-label="Sealed Provenance 홈" onClick={() => window.scrollTo(0, 0)}>
          <span className="brand-mark" aria-hidden="true">S<span>P</span></span>
          <div>
            <div className="brand-name">Sealed Provenance</div>
            <div className="brand-sub">한 병에 담긴 모든 기록</div>
          </div>
        </a>
        <nav className="primary-nav" aria-label="주요 기능">
          {TABS.map((t) => (
            <a key={t.id} href={`#/${t.id}`} onClick={() => window.scrollTo(0, 0)} className={route.tab === t.id ? 'active' : ''} aria-current={route.tab === t.id ? 'page' : undefined}>
              {t.label}
            </a>
          ))}
          <details className="operations-menu" ref={operationsMenu}>
            <summary className={isOperations ? 'active' : ''}>운영·시연 <span className="chevron" aria-hidden="true" /></summary>
            <div className="operations-popover">
              <p>기록을 남기는 공간</p>
              {OPERATIONS.map((t) => (
                <a key={t.id} href={`#/${t.id}`} aria-current={route.tab === t.id ? 'page' : undefined}>
                  <span>{t.label}</span><small>{t.hint}</small>
                </a>
              ))}
            </div>
          </details>
        </nav>
      </header>

      <div className="demo-toolbar">
        <div className="demo-environment"><span className="environment-dot" aria-hidden="true" />{networkLabel}<span className="toolbar-divider" />일반 NFC · 이력 조회</div>
        {!IS_DEMO_ACCOUNTS ? (
          account ? (
            <div className="account-switcher wallet-connected">
              <span className="account-avatar" aria-hidden="true">{(me.name || '내').slice(0, 1)}</span>
              <span>{me.name || '내 지갑'}</span>
              <code>{short(account.address)}</code>
              {balance != null && <span className="account-role">{Number(ethers.formatEther(balance)).toLocaleString('ko-KR', { maximumFractionDigits: 4 })} ETH</span>}
            </div>
          ) : (
            <button className="primary" onClick={doConnect}>지갑 연결</button>
          )
        ) : (
        <details className="account-switcher" ref={accountMenu}>
          <summary><span className="account-avatar" aria-hidden="true">{account.label.slice(0, 1)}</span><span>{account.label}</span><span className="account-role">{accountRole}</span><span className="chevron" aria-hidden="true" /></summary>
          <div className="account-popover">
            <label htmlFor="acct">시연 계정 바꾸기</label>
            <select id="acct" value={accountIdx} disabled={busy} onChange={(e) => selectAccount(Number(e.target.value))}>
              {deployment.accounts.map((a, i) => (
                <option key={a.address} value={i}>
                  {a.label} ({i === 0 ? '관리자' : ROLE[state.participants[a.address.toLowerCase()]?.role ?? 0]})
                </option>
              ))}
            </select>
            <div className="account-meta"><code>{short(account.address)}</code>{balance != null && <span>{Number(ethers.formatEther(balance)).toLocaleString('ko-KR', { maximumFractionDigits: 3 })} 테스트 ETH</span>}</div>
            <p>구매·기록을 시연할 계정입니다. 실제 자산을 사용하지 않습니다.</p>
          </div>
        </details>
        )}
      </div>

      {error && (
        <div className="banner danger" role="alert">
          <div><b>기록을 불러오지 못했습니다.</b><p>{error}</p></div>
          {IS_DEMO_ACCOUNTS && <p><code>./run.sh</code>로 로컬 체인과 배포를 먼저 실행하세요.</p>}
          <button onClick={refresh}>다시 연결하기</button>
        </div>
      )}

      <main id="main-content" tabIndex={-1}>
        {isOperations && <div className="workspace-nav"><span>운영 공간</span><nav aria-label="운영 기능">{OPERATIONS.map((tab) => <a key={tab.id} href={`#/${tab.id}`} className={route.tab === tab.id ? 'active' : ''} aria-current={route.tab === tab.id ? 'page' : undefined}>{tab.label}</a>)}</nav></div>}
        {tab.needsWallet && !account ? (
          <div className="page">
            <div className="banner">
              <span>
                이 화면은 블록체인에 기록을 남기므로 지갑 서명이 필요합니다. 이력 조회는 지갑 없이{' '}
                <a href="#/verify">병 이력 확인</a>에서 가능합니다.
              </span>
              <button className="primary" onClick={doConnect}>지갑 연결</button>
            </div>
          </div>
        ) : (
          <>
            {route.tab === 'verify' && <Verify {...ctx} nfcLanding={nfcLanding} />}
            {route.tab === 'market' && <Market {...ctx} />}
            {route.tab === 'distillery' && <Distillery {...ctx} />}
            {route.tab === 'warehouse' && <Warehouse {...ctx} />}
            {route.tab === 'tags' && <TagLab {...ctx} />}
            {route.tab === 'admin' && <Admin {...ctx} />}
          </>
        )}
      </main>

      <footer className="foot">
        <div><b>Sealed Provenance</b><span>검수는 이력으로, 이력은 블록체인에.</span></div>
        <details><summary>기록 네트워크 정보</summary><p>{IS_DEMO_ACCOUNTS ? '로컬 테스트 체인' : (deployment.networkName ?? NETWORK)} · {deployment.chainId}</p>{explorerAddr(deployment.address) ? <a href={explorerAddr(deployment.address)} target="_blank" rel="noreferrer"><code>{deployment.address}</code></a> : <code>{deployment.address}</code>}</details>
        <details><summary>사진 출처</summary><p className="photo-credits">병 이력은 시연용 가상 데이터입니다. 제품 사진은 위키미디어 커먼즈에서 가져와 배경을 지웠습니다:{' '}
          <a href="https://commons.wikimedia.org/wiki/File:JW_Blue_Label.jpg" target="_blank" rel="noreferrer">JW Blue Label</a> (Iceman7840, <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>) ·{' '}
          <a href="https://commons.wikimedia.org/wiki/File:Wild_Turkey_Rare_Breed.jpg" target="_blank" rel="noreferrer">Wild Turkey Rare Breed</a> (Craiglduncan, CC0) ·{' '}
          <a href="https://commons.wikimedia.org/wiki/File:Bottle_of_Glenfiddich_12yo.jpg" target="_blank" rel="noreferrer">Bottle of Glenfiddich 12yo</a> (Blueye, <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>).
          {' '}배경 제거본도 같은 라이선스를 따릅니다. 상표는 각 소유자의 것입니다.</p></details>
      </footer>

      {toast && (
        <div className={`toast ${toast.ok ? 'ok' : 'bad'}`} role={toast.ok ? 'status' : 'alert'}>
          <div>{toast.text}{toast.hash && (explorerTx(toast.hash) ? <a href={explorerTx(toast.hash)} target="_blank" rel="noreferrer"><code>{short(toast.hash)} ↗</code></a> : <code>{short(toast.hash)}</code>)}</div>
          <button onClick={() => setToast(null)} aria-label="알림 닫기">×</button>
        </div>
      )}
    </div>
  )
}
