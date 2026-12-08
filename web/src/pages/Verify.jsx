import { useEffect, useRef, useState } from 'react'
import { loadHistory, loadMetadata, ipfsToHttp, explorerAddr, readContract, normalizeBottle, explainError, fmtDate, fmtEth, short } from '../lib/chain'
import { listTags } from '../lib/tags'
import { READERS, tapWith, webNfcSupported, scanTag, writeBottleUrl } from '../lib/nfc'
import { BottleArt, BottleSummary, Timeline, EnvChart, bottleMetaText } from '../components/Bottle'

const ZERO = '0x0000000000000000000000000000000000000000'

function useTags() {
  const [tags, setTags] = useState(listTags)
  useEffect(() => {
    const on = () => setTags(listTags())
    window.addEventListener('tags-changed', on)
    return () => window.removeEventListener('tags-changed', on)
  }, [])
  return tags
}

export default function Verify({ nameOf, send, busy, bottles, arg, nfcLanding }) {
  const tags = useTags()
  const [selected, setSelected] = useState(() => (arg?.startsWith('0x') ? arg : tags[0]?.address ?? ''))
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [lookupId, setLookupId] = useState('')
  const [readerId, setReaderId] = useState('simulator')
  const [demoOpen, setDemoOpen] = useState(() => Boolean(arg?.startsWith('0x')))
  const requestId = useRef(0)
  const resultHeading = useRef(null)
  const featured = bottles[0]

  useEffect(() => {
    if (arg?.startsWith('0x')) {
      setSelected(arg)
      setDemoOpen(true)
    } else if (/^\d+$/.test(arg ?? '')) {
      setLookupId(arg)
      doLookup(Number(arg))
    }
    // Route arguments come from NFC URLs or another page's history link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arg])

  useEffect(() => {
    if (!result || loading) return
    resultHeading.current?.focus({ preventScroll: true })
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    resultHeading.current?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' })
  }, [result, loading])

  useEffect(() => () => { requestId.current += 1 }, [])

  async function doLookup(id) {
    const request = ++requestId.current
    setLookupId(String(id))
    setLoading(true)
    setResult(null)
    try {
      if (!Number.isSafeInteger(id) || id < 1) throw new Error('병 ID는 1 이상의 숫자로 입력해 주세요.')
      const [rawBottle, history] = await Promise.all([readContract.getBottle(id), loadHistory(id)])
      if (request === requestId.current) setResult({ mode: 'lookup', bottle: normalizeBottle(rawBottle), history })
    } catch (error) {
      if (request === requestId.current) setResult({ mode: 'error', message: explainError(error) })
    } finally {
      if (request === requestId.current) setLoading(false)
    }
  }

  async function doTap() {
    const tag = tags.find((t) => t.address === selected)
    if (readerId === 'simulator' && !tag) return
    const request = ++requestId.current
    setLoading(true)
    setResult(null)
    try {
      const reader = READERS.find((r) => r.id === readerId)
      const resp = await tapWith(reader, { target: tag?.address })
      let authentic = false
      let bottle = null
      let history = []
      try {
        authentic = await readContract.verifyTagSignature(resp.bottleId, resp.digest, resp.signature)
        bottle = normalizeBottle(await readContract.getBottle(resp.bottleId))
        history = await loadHistory(resp.bottleId)
      } catch (error) {
        if (!/UnknownBottle/.test(String(error?.revert?.name ?? error))) throw error
      }
      if (request === requestId.current) setResult({ mode: 'tap', resp, authentic, bottle, history })
    } catch (error) {
      if (request === requestId.current) setResult({ mode: 'error', message: explainError(error) })
    } finally {
      if (request === requestId.current) setLoading(false)
    }
  }

  async function submitOpened() {
    const previous = result
    const request = requestId.current
    const { resp } = previous
    const receipt = await send('개봉 기록 제출', (c) => c.reportOpened(resp.bottleId, resp.openedSignature))
    if (!receipt) return
    try {
      const [rawBottle, history] = await Promise.all([readContract.getBottle(resp.bottleId), loadHistory(resp.bottleId)])
      if (request === requestId.current) setResult({ ...previous, bottle: normalizeBottle(rawBottle), history })
    } catch (error) {
      if (request === requestId.current) setResult({ mode: 'error', message: explainError(error) })
    }
  }

  return (
    <div className="page verify-page">
      {nfcLanding && (
        <section className="nfc-landing">
          <div className="nfc-landing-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 8a8 8 0 0 1 0 8M10 6a12 12 0 0 1 0 12M14 4a16 16 0 0 1 0 16" /></svg></div>
          <div>
            <b>NFC 태그에서 열린 병 #{arg}</b>
            <div className="hint">출고부터 지금까지 블록체인에 기록된 이력입니다.</div>
          </div>
          <a className="btn" href="#/verify">다른 병 확인</a>
        </section>
      )}
      {!nfcLanding && (
      <>
      <section className="bar-stage" aria-labelledby="verify-title">
        <div className="bar-intro">
          <h1 id="verify-title">진열장의 그 병,<br />어디서 왔는지 물어보세요.</h1>
          <p>병목 태그에 휴대폰을 대면 출고부터 창고 보관, 거래, 개봉 여부까지 블록체인에 남은 기록이 열립니다.</p>
          <div className="bar-actions">
            <a className="btn primary bar-scan" href="#nfc-scan-title" onClick={(event) => { event.preventDefault(); document.getElementById('nfc-scan-title')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 8a8 8 0 0 1 0 8M10 6a12 12 0 0 1 0 12M14 4a16 16 0 0 1 0 16" /></svg>
              NFC 태그 스캔
            </a>
            <a className="bar-alt" href="#lookup-title" onClick={(event) => { event.preventDefault(); document.getElementById('bottle-lookup-id')?.focus() }}>병 번호로 찾기</a>
          </div>
        </div>
        {featured ? (
          <div className="bar-spotlight">
            <BottleArt bottle={featured} size={520} />
            <button className="bar-proof" onClick={() => doLookup(featured.id)} disabled={loading} aria-label={`${featured.name} 이력 열기`}>
              <strong>{featured.name}</strong>
              <span className={`bar-seal ${featured.opened ? 'opened' : ''}`}>
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{featured.opened ? <path d="M8 3v6M8 12.5v.5" /> : <path d="M3 8.5l3 3 7-7" />}</svg>
                {featured.opened ? '개봉 기록 있음' : '봉인 유지'}
              </span>
              <dl>
                <div><dt>병 번호</dt><dd>{featured.serial}</dd></div>
                <div><dt>최초 등록</dt><dd>{fmtDate(featured.registeredAt)}</dd></div>
                <div><dt>현재 소유자</dt><dd>{nameOf(featured.owner)}</dd></div>
              </dl>
              <span className="bar-proof-link">{loading ? '이력을 불러오는 중…' : '이 병의 기록 열기'}</span>
            </button>
          </div>
        ) : <div className="bar-spotlight bar-spotlight-empty"><p>등록된 병을 불러오고 있습니다…</p></div>}
      </section>

      <section className="back-bar" aria-labelledby="registered-title">
        <div className="back-bar-head"><h2 id="registered-title">기록이 있는 병들</h2><span className="hint">{bottles.length}병 · 병을 누르면 이력이 열립니다</span></div>
        {bottles.length ? <ul className="rack">
          {bottles.map((bottle) => <li key={bottle.id}>
            <button className={`rack-bottle ${result?.bottle?.id === bottle.id ? 'selected' : ''}`} onClick={() => doLookup(bottle.id)} disabled={loading} aria-label={`${bottle.name} 이력 보기`}>
              <span className="rack-art"><BottleArt bottle={bottle} size={200} /></span>
              <strong>{bottle.name}</strong>
              <span className="rack-meta">{bottleMetaText(bottle)}</span>
              <span className={`rack-status ${bottle.opened ? 'opened' : ''}`}>{bottle.opened ? '개봉 기록 있음' : bottle.forSale ? `${fmtEth(bottle.price)}에 판매 중` : '봉인 유지'}</span>
            </button>
          </li>)}
        </ul> : <p className="empty">아직 표시할 병이 없습니다. 체인에 연결되면 등록된 병이 나타납니다.</p>}
      </section>

      <div className="bar-tools">
        <NfcScanPanel bottles={bottles} onFound={doLookup} />
        <section className="lookup-panel" aria-labelledby="lookup-title">
          <div><h2 id="lookup-title">병 번호로 찾기</h2><p>병 ID를 입력하면 그 병의 기록을 엽니다.</p></div>
          <form className="lookup-form" onSubmit={(event) => { event.preventDefault(); doLookup(Number(lookupId)) }}>
            <div className="lookup-field"><label htmlFor="bottle-lookup-id">병 ID</label><input id="bottle-lookup-id" value={lookupId} onChange={(event) => setLookupId(event.target.value)} placeholder="예: 1" inputMode="numeric" autoComplete="off" required pattern="[1-9][0-9]*" /></div>
            <button className="primary" disabled={loading}>이력 조회</button>
          </form>
        </section>
      </div>
      </>
      )}

      {loading && <div className="lookup-loading" role="status">블록체인에서 병 정보와 이력을 불러오고 있습니다…</div>}
      {result && <section className="result" aria-labelledby="result-title" aria-busy={loading}>
        <div className="result-header"><div><span className="eyebrow">BOTTLE PROVENANCE</span><h2 id="result-title" ref={resultHeading} tabIndex={-1} className="result-heading">{result.mode === 'error' ? '조회 결과를 확인해 주세요' : result.bottle ? `병 #${result.bottle.id}의 이력` : '태그 확인 결과'}</h2></div><span className="result-context">{result.mode === 'tap' ? '가상 태그 인증 시연' : '블록체인 등록 정보 조회'}</span></div>
        {result.mode === 'error' ? <div className="banner danger" role="alert">{result.message}</div> : <Result result={result} nameOf={nameOf} onSubmitOpened={submitOpened} busy={busy} />}
      </section>}

      {!nfcLanding && <details className="demo-panel" open={demoOpen} onToggle={(event) => setDemoOpen(event.currentTarget.open)}>
        <summary><span>추가 기능 시뮬레이션</span><span className="hint">가상 태그로 정상·복제·개봉 상황 확인</span></summary>
        <div className="demo-content">
          <p className="demo-note">서명 인증과 개봉 감지는 가상 태그로만 시연합니다. 실제 사용하는 일반 NFC 태그는 병의 이력 조회 주소를 엽니다.</p>
          <div className="demo-controls">
            <div className="field"><label htmlFor="tag-reader">인식 방식</label><select id="tag-reader" value={readerId} onChange={(event) => setReaderId(event.target.value)}>{READERS.map((reader) => <option key={reader.id} value={reader.id} disabled={!reader.available()}>{reader.label}</option>)}</select></div>
            <div className="field"><label htmlFor="demo-tag">시연할 태그</label><select id="demo-tag" value={selected} onChange={(event) => setSelected(event.target.value)} disabled={readerId !== 'simulator'}>{tags.map((tag) => <option key={tag.address} value={tag.address}>{tag.label} (#{tag.bottleId})</option>)}</select></div>
            <button className="primary" onClick={doTap} disabled={loading || (readerId === 'simulator' && !selected)}>{loading ? '확인 중…' : '가상 태그 확인하기'}</button>
          </div>
          <a className="text-link" href="#/tags">개봉·복제 시나리오 설정</a>
        </div>
      </details>}
    </div>
  )
}

function Verdict({ result }) {
  const { mode, resp, authentic, bottle } = result
  if (mode === 'lookup') return <div className={`verdict ${bottle.opened ? 'warn' : 'neutral'}`}><div className="verdict-title">{bottle.opened ? '체인에 개봉 기록이 있습니다' : '등록 이력을 확인했습니다'}</div><p>{bottle.opened ? `${fmtDate(bottle.openedAt, true)}에 개봉 기록이 남아 있습니다.` : '현재 체인에 개봉 기록이 없습니다.'} 일반 NFC 조회로는 실물의 진품 여부나 미개봉 상태를 판정하지 않습니다.</p></div>
  if (!bottle) return <div className="verdict bad"><div className="verdict-title">등록되지 않은 병입니다</div><p>가상 태그가 전달한 병 ID #{resp.bottleId}의 등록 이력이 없습니다.</p></div>
  if (!authentic) return <div className="verdict bad"><div className="verdict-title">등록된 태그와 일치하지 않습니다</div><p>가상 태그의 서명이 병 #{bottle.id}에 등록된 태그와 다릅니다. 이 태그로는 병의 이력을 인증할 수 없습니다.</p></div>
  if (resp.opened || bottle.opened) return <div className="verdict warn"><div className="verdict-title">태그는 일치하지만, 개봉 상태입니다</div><p>{bottle.opened ? `${fmtDate(bottle.openedAt, true)}에 체인에 개봉 기록이 등록되었습니다.` : '이번 가상 태그 응답은 개봉 상태입니다. 체인에는 아직 개봉 기록이 없습니다.'} 이 결과는 가상 태그를 이용한 시연입니다.</p></div>
  return <div className="verdict good"><div className="verdict-title">등록된 태그와 일치합니다</div><p>가상 태그의 봉인 값은 ‘유지’이며 체인에 개봉 기록이 없습니다. 실물 병이나 내용물의 진위를 검증한 결과는 아닙니다.</p></div>
}

function Result({ result, nameOf, onSubmitOpened, busy }) {
  const { bottle, history, resp } = result
  const needsReport = result.mode === 'tap' && result.authentic && resp.opened && bottle && !bottle.opened
  const canShowHistory = bottle && (result.mode !== 'tap' || result.authentic)
  const sales = history.filter((record) => record.kind === 7)
  const environment = history.filter((record) => record.kind === 3)
  const latestEnvironment = environment[environment.length - 1]
  let storageSeconds = 0
  let enteredAt = null
  for (const record of history) {
    if (record.kind === 2) enteredAt = record.timestamp
    if (record.kind === 4 && enteredAt !== null) {
      storageSeconds += Math.max(0, record.timestamp - enteredAt)
      enteredAt = null
    }
  }
  if (enteredAt !== null) storageSeconds += Math.max(0, Date.now() / 1000 - enteredAt)
  const storageDays = Math.floor(storageSeconds / 86400)

  return <>
    <Verdict result={result} />
    {needsReport && <div className="banner warn"><span>개봉 응답을 온체인 이력에도 남길 수 있습니다. 제출 후에는 이 병의 개봉 기록이 유지됩니다.</span><button className="primary" disabled={busy} onClick={onSubmitOpened}>{busy ? '기록 중…' : '개봉 기록 제출'}</button></div>}
    {canShowHistory && <>
      <div className="card result-summary"><BottleSummary bottle={bottle} nameOf={nameOf} /><div className="stats"><div><b>{history.length}건</b><span>온체인 이력</span></div><div><b>{sales.length}회</b><span>결제 완료 거래</span></div><div><b>{storageDays.toLocaleString('ko-KR')}일</b><span>창고 보관 이력</span></div><div><b>{nameOf(bottle.owner)}</b><span>현재 소유자</span></div></div></div>
      <div className="result-grid">
        <section className="card result-panel" aria-labelledby="timeline-title"><div className="section-heading"><div><span className="eyebrow">PROVENANCE</span><h3 id="timeline-title">출고부터 지금까지</h3></div><span className="hint">시간순 기록</span></div><Timeline history={history} nameOf={nameOf} /></section>
        <div className="result-aside">
          <section className="card result-panel" aria-labelledby="storage-title"><span className="eyebrow">STORAGE</span><h3 id="storage-title">어떻게 보관되었나요?</h3><p className="storage-location">{bottle.custodian !== ZERO ? nameOf(bottle.custodian) : '현재 지정된 보관창고 없음'}</p>{latestEnvironment ? <><div className="environment-reading"><div><strong>{latestEnvironment.temperature.toFixed(1)}<small>°C</small></strong><span>최근 기록 온도</span></div><div><strong>{latestEnvironment.humidity}<small>%</small></strong><span>최근 기록 습도</span></div></div><p className="hint">{fmtDate(latestEnvironment.timestamp)} · {nameOf(latestEnvironment.actor)} 입력</p>{environment.length >= 2 ? <EnvChart history={history} /> : <p className="empty">환경 기록이 2건 이상 쌓이면 변화 추이를 볼 수 있습니다.</p>}<p className="hint">창고가 입력한 기록이며 실시간 센서 측정값은 아닙니다.</p></> : <p className="empty">아직 등록된 온도·습도 기록이 없습니다.</p>}</section>
          <section className="card result-purchase" aria-labelledby="purchase-next-title"><span className="eyebrow">NEXT STEP</span><h3 id="purchase-next-title">이력을 확인했다면</h3><p>{bottle.forSale ? '판매 조건과 현재 소유자를 확인한 뒤 구매할 수 있습니다.' : '이 병의 현재 소유자와 거래 상태를 거래 화면에서 확인하세요.'}</p>{bottle.forSale && <div className="result-price">{fmtEth(bottle.price)}</div>}<a className="btn primary" href={`#/market/${bottle.id}`}>{bottle.forSale ? '판매 조건 확인하기' : '거래 상태 보기'}</a></section>
          <NftPanel key={`nft-${bottle.id}-${bottle.owner}`} bottleId={bottle.id} nameOf={nameOf} />
          <NfcLookupLink key={bottle.id} bottleId={bottle.id} />
        </div>
      </div>
    </>}
    {result.mode === 'tap' && !result.authentic && bottle && <p className="hint">태그 인증과 별개로 병 #{bottle.id}의 <a href={`#/verify/${bottle.id}`}>등록 이력을 조회</a>할 수 있습니다.</p>}
    {result.mode === 'tap' && <details className="proof"><summary>검증 상세와 가상 태그 응답 보기</summary><p className="hint">등록된 태그 주소 {bottle ? short(bottle.tag) : '없음'} · 아래는 시연용 소프트웨어가 생성한 응답입니다.</p><pre>{JSON.stringify(resp, null, 2)}</pre></details>}
  </>
}

function NfcLookupLink({ bottleId }) {
  const [copyStatus, setCopyStatus] = useState('')
  const addressInput = useRef(null)
  const lookupUrl = `${window.location.origin}/#/verify/${bottleId}`
  const hostname = window.location.hostname
  const isLoopback = hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.startsWith('127.') || hostname === '[::1]' || hostname === '::1'

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(lookupUrl)
      setCopyStatus('조회 주소를 복사했습니다. NFC 쓰기 앱의 URL 항목에 붙여넣으세요.')
    } catch {
      addressInput.current?.focus()
      addressInput.current?.select()
      addressInput.current?.setSelectionRange(0, lookupUrl.length)
      setCopyStatus('주소를 선택했습니다. 선택된 주소를 직접 복사해 주세요.')
    }
  }

  return <details className="card proof">
    <summary>일반 NFC에 저장할 조회 주소</summary>
    <p className="hint">이 주소를 태그에 저장하면 휴대폰으로 탭했을 때 병 #{bottleId}의 이력 페이지가 열립니다.</p>
    {isLoopback && <p className="banner warn">휴대폰에서 열 수 있는 주소로 접속한 뒤 복사하세요. localhost는 이 컴퓨터에서만 열립니다.</p>}
    <div className="field">
      <label htmlFor={`nfc-lookup-address-${bottleId}`}>병 #{bottleId} 조회 주소</label>
      <input id={`nfc-lookup-address-${bottleId}`} ref={addressInput} type="url" value={lookupUrl} readOnly onClick={(event) => event.currentTarget.select()} />
    </div>
    <div className="actions"><button type="button" onClick={copyAddress}>주소 복사</button></div>
    {copyStatus && <p className="hint" role="status">{copyStatus}</p>}
  </details>
}

function NfcScanPanel({ bottles, onFound }) {
  const supported = webNfcSupported()
  const [status, setStatus] = useState('idle') // idle | scanning | writing
  const [tag, setTag] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [writeId, setWriteId] = useState('')
  const abort = useRef(null)

  useEffect(() => () => abort.current?.abort(), [])

  async function run(kind, task) {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setStatus(kind)
    setError('')
    setNotice('')
    try {
      await task(ctrl.signal)
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e.message)
    } finally {
      if (abort.current === ctrl) { abort.current = null; setStatus('idle') }
    }
  }

  const scan = () => run('scanning', async (signal) => {
    const found = await scanTag({ signal })
    setTag(found)
    if (found.bottleId) onFound(found.bottleId)
    else setWriteId(String(bottles[0]?.id ?? ''))
  })

  const write = () => run('writing', async (signal) => {
    const id = Number(writeId)
    await writeBottleUrl(id, { serial: tag?.serial, signal })
    setTag((t) => ({ ...t, bottleId: id, source: 'url', records: [{ type: 'url', text: `${window.location.origin}/#/verify/${id}` }] }))
    setNotice(`태그에 병 #${id} 조회 주소를 기록했습니다. 이제 아이폰으로 태그를 대도 이 병의 이력이 열립니다.`)
    onFound(id)
  })

  const cancel = () => { abort.current?.abort(); abort.current = null; setStatus('idle') }

  return <section className="lookup-panel nfc-scan-panel" aria-labelledby="nfc-scan-title">
    <div>
      <h2 id="nfc-scan-title">NFC 태그로 찾기</h2>
      <p>{supported ? '버튼을 누른 뒤 휴대폰 뒷면을 병의 NFC 태그에 대세요.' : '안드로이드 크롬에서 이 페이지를 열면 태그를 바로 스캔할 수 있습니다. 아이폰은 태그에 기록된 주소로 이력 페이지가 열립니다.'}</p>
    </div>
    {supported && <div className="actions">
      {status === 'idle'
        ? <button className="primary" onClick={scan}>NFC 태그 스캔</button>
        : <><span className="hint" role="status">{status === 'scanning' ? '태그를 기다리는 중… 휴대폰을 태그에 대세요' : '태그에 기록 중… 휴대폰을 태그에 대고 기다리세요'}</span><button onClick={cancel}>취소</button></>}
    </div>}
    {error && <div className="banner danger" role="alert">{error}</div>}
    {notice && <div className="banner ok" role="status">{notice}</div>}
    {tag && <div className="card proof">
      <dl className="kv">
        <dt>태그 시리얼</dt><dd><code>{tag.serial || '읽을 수 없음'}</code></dd>
        <dt>기록된 내용</dt><dd>{tag.records.length ? tag.records.map((r, i) => <div key={i}><span className="hint">{r.type}</span> <code>{r.text}</code></div>) : '비어 있음'}</dd>
        <dt>연결된 병</dt><dd>{tag.bottleId ? <>병 #{tag.bottleId} {tag.source === 'local' && <span className="hint">(이 기기에 저장된 연결)</span>}</> : '연결된 병이 없습니다'}</dd>
      </dl>
      {!tag.bottleId && bottles.length > 0 && <div className="lookup-form">
        <div className="lookup-field"><label htmlFor="nfc-write-bottle">이 태그에 연결할 병</label>
          <select id="nfc-write-bottle" value={writeId} onChange={(e) => setWriteId(e.target.value)}>{bottles.map((b) => <option key={b.id} value={b.id}>#{b.id} {b.name}</option>)}</select></div>
        <button className="primary" onClick={write} disabled={status !== 'idle' || !writeId}>태그에 병 주소 기록</button>
      </div>}
      {tag.bottleId && <p className="hint">시리얼은 일반 태그에서 복제될 수 있어 위조 방지 증명은 아닙니다. 서명 칩을 쓰면 진품 인증까지 할 수 있습니다.</p>}
    </div>}
  </section>
}

/** ERC-721 토큰 정보 + IPFS 메타데이터 무결성 (온체인 해시 대조) */
function NftPanel({ bottleId, nameOf }) {
  const [meta, setMeta] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    loadMetadata(bottleId).then((m) => alive && setMeta(m)).catch(() => alive && setFailed(true))
    return () => { alive = false }
  }, [bottleId])

  const contractUrl = meta && explorerAddr(meta.contract)
  const tokenUrl = contractUrl && contractUrl.replace('/address/', '/nft/') + `/${bottleId}`
  return <section className="card result-panel nft-panel" aria-labelledby="nft-title">
    <h3 id="nft-title">디지털 보증서 (NFT)</h3>
    {failed && <p className="empty">NFT 정보를 불러오지 못했습니다.</p>}
    {!meta && !failed && <p className="hint">불러오는 중…</p>}
    {meta && <>
      <dl className="kv nft-kv">
        <dt>표준</dt><dd>ERC-721 · 토큰 #{bottleId}</dd>
        <dt>보유자</dt><dd>{nameOf(meta.owner)}</dd>
        <dt>메타데이터</dt><dd>{meta.uri ? <a href={ipfsToHttp(meta.uri)} target="_blank" rel="noreferrer"><code>{meta.cid ? `ipfs://${meta.cid.slice(0, 10)}…` : meta.uri}</code> ↗</a> : '없음'}</dd>
      </dl>
      {meta.uri && (meta.error
        ? <p className="badge muted">{meta.error}</p>
        : meta.verified
          ? <p className="integrity ok">✓ 무결성 확인 — 받은 메타데이터가 온체인 해시와 일치{meta.via === 'mirror' ? ' (IPFS 응답 지연으로 사본 사용)' : ''}</p>
          : <p className="integrity bad">✗ 메타데이터가 온체인 해시와 다릅니다 (위·변조 의심)</p>)}
      {tokenUrl && <p className="hint"><a href={tokenUrl} target="_blank" rel="noreferrer">Etherscan에서 NFT 보기 ↗</a></p>}
    </>}
  </section>
}
