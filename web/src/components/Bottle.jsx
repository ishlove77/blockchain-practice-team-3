import { KIND, fmtDate, fmtEth, short, explorerTx } from '../lib/chain'

/** 기록을 남긴 트랜잭션: 블록 탐색기가 있으면 링크, 없으면(로컬 체인) 해시만 */
function TxLink({ hash }) {
  if (!hash) return null
  const url = explorerTx(hash)
  return (
    <div className="tl-tx">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">Etherscan에서 확인 <code>{short(hash)}</code> ↗</a>
      ) : (
        <span>트랜잭션 <code>{short(hash)}</code></span>
      )}
    </div>
  )
}

export function SealBadge({ opened }) {
  return opened ? <span className="badge danger">개봉 기록 있음</span> : <span className="badge ok">개봉 기록 없음</span>
}

// 시연용 제품 사진 (배경 제거). 병 이름으로 매칭하고 없으면 일러스트를 그린다.
const PHOTOS = [
  [/blue label|johnnie walker/i, '/bottles/johnnie-walker-blue-label.png'],
  [/wild turkey/i, '/bottles/wild-turkey-13.png'],
  [/glenfiddich/i, '/bottles/glenfiddich-15.png'],
  [/jim beam/i, '/bottles/jim-beam-white.png'],
]
export const bottlePhoto = (bottle) => PHOTOS.find(([re]) => re.test(bottle?.name ?? ''))?.[1]

/** 증류 연도·숙성 연수 문구. 연산 표기가 없는(NAS) 블렌디드는 vintage·ageYears 를 0으로 등록한다. */
export const vintageText = (b) => (b.vintage ? `${b.vintage} 증류` : '빈티지 미표기')
export const ageText = (b) => (b.ageYears ? `${b.ageYears}년 숙성` : '무연산 (NAS)')
export const bottleMetaText = (b) => (b.vintage ? `${vintageText(b)} · ${ageText(b)}` : ageText(b))

export function BottleArt({ bottle, size = 64 }) {
  const photo = bottlePhoto(bottle)
  if (photo) {
    return (
      <span className={`bottle-art bottle-photo ${bottle.opened ? 'opened' : ''}`} style={{ height: size, width: size * 0.42 }} aria-hidden="true">
        <img src={photo} alt="" loading="lazy" draggable="false" />
      </span>
    )
  }
  const hue = (bottle.id * 47) % 40
  return (
    <svg className="bottle-art" width={size * 0.55} height={size} viewBox="0 0 55 100" aria-hidden="true">
      <rect x="21" y="2" width="13" height="14" rx="2" fill={bottle.opened ? '#9b9b9b' : '#7a1f1f'} />
      <path d="M22 16h11v12c0 4 12 8 12 18v46c0 4-3 6-6 6H16c-3 0-6-2-6-6V46c0-10 12-14 12-18z" fill={`hsl(${25 + hue} 70% 32%)`} />
      <rect x="12" y="52" width="31" height="26" rx="2" fill="#f3e9d2" />
      <text x="27.5" y="66" textAnchor="middle" fontSize="8" fontWeight="700" fill="#3b2412">{bottle.ageYears || 'NAS'}</text>
      <text x="27.5" y="74" textAnchor="middle" fontSize="4.5" fill="#3b2412">{bottle.ageYears ? 'YEARS' : ''}</text>
      {bottle.opened && <path d="M18 8l19 6" stroke="#c0392b" strokeWidth="2.5" />}
    </svg>
  )
}

export function BottleSummary({ bottle, nameOf, children }) {
  return (
    <div className="bottle-summary">
      <BottleArt bottle={bottle} size={72} />
      <div className="bottle-summary-body">
        <div className="bottle-title">
          <span className="bottle-id">#{bottle.id}</span> {bottle.name}
        </div>
        <div className="bottle-meta">
          {bottle.distillery} · {bottleMetaText(bottle)} · {bottle.caskType}
        </div>
        <div className="bottle-meta">
          일련번호 <code>{bottle.serial}</code> · 소유자 <b>{nameOf(bottle.owner)}</b>
          {bottle.custodian !== '0x0000000000000000000000000000000000000000' && (
            <> · 보관 <b>{nameOf(bottle.custodian)}</b></>
          )}
        </div>
        <div className="bottle-tags">
          <SealBadge opened={bottle.opened} />
          {bottle.forSale && <span className="badge sale">판매 중 {fmtEth(bottle.price)}</span>}
          {bottle.pendingCustodian !== '0x0000000000000000000000000000000000000000' && (
            <span className="badge muted">입고 대기: {nameOf(bottle.pendingCustodian)}</span>
          )}
        </div>
        {children}
      </div>
    </div>
  )
}

function describe(r, nameOf) {
  switch (KIND[r.kind].key) {
    case 'Registered':
      return `증류소 최초 등록 · ${nameOf(r.actor)} · 일련번호 ${r.note}`
    case 'Consigned':
      return `${nameOf(r.actor)} → ${nameOf(r.counterparty)} 보관 위탁 요청`
    case 'CheckIn':
      return `${nameOf(r.actor)} 입고 · 위치: ${r.note}`
    case 'Environment':
      return `${r.temperature.toFixed(1)}°C · 습도 ${r.humidity}%${r.note ? ` · ${r.note}` : ''}`
    case 'CheckOut':
      return `${nameOf(r.counterparty)}에서 출고${r.note ? ` · ${r.note}` : ''}`
    case 'Listed':
      return `${fmtEth(r.amount)} · 판매자 ${nameOf(r.actor)}`
    case 'Unlisted':
      return `판매자 ${nameOf(r.actor)}`
    case 'Sold':
      return `${nameOf(r.actor)} → ${nameOf(r.counterparty)} · ${fmtEth(r.amount)} 결제와 동시에 소유권 이전`
    case 'Transferred':
      return `${nameOf(r.actor)} → ${nameOf(r.counterparty)} 소유권 양도`
    case 'Opened':
      return `개봉 신고가 기록됨 (가상 태그 시뮬레이션 · 제출: ${nameOf(r.actor)})`
    default:
      return ''
  }
}

export function Timeline({ history, nameOf, collapseEnv = true }) {
  // 환경 기록은 연속되면 묶어서 보여준다
  const rows = []
  for (const r of history) {
    const prev = rows[rows.length - 1]
    if (collapseEnv && KIND[r.kind].key === 'Environment' && prev?.env) {
      prev.items.push(r)
    } else if (collapseEnv && KIND[r.kind].key === 'Environment') {
      rows.push({ env: true, items: [r] })
    } else {
      rows.push({ env: false, items: [r] })
    }
  }
  return (
    <ol className="timeline">
      {rows.map((row, i) => {
        const r = row.items[0]
        const k = KIND[r.kind]
        if (row.env && row.items.length > 1) {
          const temps = row.items.map((x) => x.temperature)
          const hums = row.items.map((x) => x.humidity)
          const last = row.items[row.items.length - 1]
          return (
            <li key={i} className={`tl ${k.tone}`}>
              <div className="tl-dot" aria-hidden="true"><span className="timeline-node" /></div>
              <div className="tl-body">
                <div className="tl-head">
                  <b>보관 환경 기록 {row.items.length}건</b>
                  <span className="tl-date">
                    {fmtDate(r.timestamp)} ~ {fmtDate(last.timestamp)}
                  </span>
                </div>
                <div className="tl-text">
                  온도 {Math.min(...temps).toFixed(1)}–{Math.max(...temps).toFixed(1)}°C · 습도 {Math.min(...hums)}–{Math.max(...hums)}% · 기록자 {nameOf(r.actor)}
                </div>
                <TxLink hash={last.txHash} />
              </div>
            </li>
          )
        }
        return (
          <li key={i} className={`tl ${k.tone}`}>
            <div className="tl-dot" aria-hidden="true"><span className="timeline-node" /></div>
            <div className="tl-body">
              <div className="tl-head">
                <b>{k.label}</b>
                <span className="tl-date">{fmtDate(r.timestamp, true)}</span>
              </div>
              <div className="tl-text">{describe(r, nameOf)}</div>
              <TxLink hash={r.txHash} />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export function EnvChart({ history }) {
  const env = history.filter((r) => KIND[r.kind].key === 'Environment')
  if (env.length === 0) return <p className="empty">아직 보관 환경 기록이 없습니다.</p>
  if (env.length === 1) return <div className="environment-single"><strong>{env[0].temperature.toFixed(1)}°C <span>· 습도 {env[0].humidity}%</span></strong><p>{fmtDate(env[0].timestamp, true)}에 기록된 측정값입니다. 추이는 기록이 더 쌓이면 표시됩니다.</p></div>
  const W = 520
  const H = 140
  const P = { l: 34, r: 34, t: 12, b: 22 }
  const t0 = env[0].timestamp
  const t1 = env[env.length - 1].timestamp
  const x = (t) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r)
  const yT = (v) => P.t + (1 - (v - 5) / 20) * (H - P.t - P.b) // 5–25°C
  const yH = (v) => P.t + (1 - (v - 40) / 40) * (H - P.t - P.b) // 40–80%
  const line = (f, key) => env.map((r, i) => `${i ? 'L' : 'M'}${x(r.timestamp).toFixed(1)},${f(r[key]).toFixed(1)}`).join(' ')
  return (
    <figure className="env-chart">
      <figcaption>
        보관 환경 추이 <span className="legend t">온도 (°C)</span> <span className="legend h">습도 (%)</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="보관 온도와 습도 추이">
        {[10, 15, 20].map((v) => (
          <g key={v}>
            <line x1={P.l} x2={W - P.r} y1={yT(v)} y2={yT(v)} className="grid" />
            <text x={P.l - 6} y={yT(v) + 3} textAnchor="end" className="axis t">{v}°</text>
          </g>
        ))}
        {[50, 60, 70].map((v) => (
          <text key={v} x={W - P.r + 6} y={yH(v) + 3} className="axis h">{v}%</text>
        ))}
        <path d={line(yT, 'temperature')} className="ln t" />
        <path d={line(yH, 'humidity')} className="ln h" />
        {env.map((r, i) => (
          <circle key={i} cx={x(r.timestamp)} cy={yT(r.temperature)} r="2.5" className="pt t">
            <title>{`${fmtDate(r.timestamp)} · ${r.temperature}°C · ${r.humidity}%`}</title>
          </circle>
        ))}
        <text x={P.l} y={H - 4} className="axis">{fmtDate(t0)}</text>
        <text x={W - P.r} y={H - 4} textAnchor="end" className="axis">{fmtDate(t1)}</text>
      </svg>
      <div className="hint">창고 계정이 입력한 값입니다. 기록 사이의 보관 상태를 보증하지 않습니다.</div>
    </figure>
  )
}

export function Addr({ a }) {
  return <code title={a}>{short(a)}</code>
}
