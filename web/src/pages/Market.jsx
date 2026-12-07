import { useEffect, useRef, useState } from 'react'
import { ethers } from 'ethers'
import { IS_DEMO_ACCOUNTS, explainError, fmtEth, readContract } from '../lib/chain'
import { BottleSummary } from '../components/Bottle'

const ZERO = ethers.ZeroAddress
const same = (a, b) => a?.toLowerCase() === b?.toLowerCase()

export default function Market({ account, bottles, participants, people, nameOf, send, busy, arg, loading = false }) {
  const [purchase, setPurchase] = useState(null)
  const [purchaseError, setPurchaseError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [completed, setCompleted] = useState(null)
  const dialog = useRef(null)
  const inFlight = useRef(false)
  const success = useRef(null)
  const requestedId = /^\d+$/.test(arg ?? '') ? Number(arg) : null
  const mine = bottles.filter((b) => same(b.owner, account.address))
  const forSale = bottles.filter((b) => b.forSale && !same(b.owner, account.address))
  const warehouses = Object.entries(participants)
    .filter(([, p]) => p.role === 2)
    .map(([address]) => ({ address: ethers.getAddress(address) }))
  const requestedBottle = bottles.find((b) => b.id === requestedId)
  const selectedIsMine = requestedBottle && same(requestedBottle.owner, account.address)
  const sortedForSale = [...forSale].sort((a, b) => Number(b.id === requestedId) - Number(a.id === requestedId))

  useEffect(() => {
    if (purchase && !dialog.current?.open) dialog.current?.showModal()
    if (!purchase && dialog.current?.open) dialog.current.close()
  }, [purchase])

  useEffect(() => {
    if (completed) success.current?.focus()
  }, [completed])

  useEffect(() => {
    if (!requestedId || !bottles.length) return
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    document.getElementById(`market-bottle-${requestedId}`)?.scrollIntoView({ behavior, block: 'center' })
  }, [requestedId, bottles.length])

  function openPurchase(bottle) {
    if (busy || inFlight.current) return
    setPurchaseError('')
    setPurchase({ bottle: { ...bottle }, buyer: { ...account } })
  }

  function closePurchase() {
    if (!inFlight.current) setPurchase(null)
  }

  async function confirmPurchase(event) {
    event.preventDefault()
    if (!purchase || busy || inFlight.current) return
    if (!same(purchase.buyer.address, account.address)) {
      setPurchaseError('현재 계정이 바뀌었습니다. 창을 닫고 구매할 계정으로 다시 확인해 주세요.')
      return
    }
    inFlight.current = true
    setSubmitting(true)
    setPurchaseError('')
    const { bottle, buyer } = purchase
    try {
      const current = await readContract.getBottle(bottle.id)
      if (!current.forSale || !same(current.owner, bottle.owner) || current.price !== bottle.price || current.opened !== bottle.opened) {
        setPurchaseError('판매 정보가 변경되었습니다. 창을 닫고 최신 가격과 봉인 기록을 다시 확인해 주세요.')
        return
      }
      const receipt = await send(`#${bottle.id} 구매`, (contract) => contract.buy(bottle.id, { value: bottle.price }))
      if (!receipt) {
        setPurchaseError('구매를 완료하지 못했습니다. 화면의 오류 안내와 계정 잔액을 확인하고 다시 시도해 주세요.')
        return
      }
      setCompleted({ bottle, buyer, hash: receipt.hash })
      setPurchase(null)
    } catch (error) {
      setPurchaseError(explainError(error))
    } finally {
      inFlight.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="page market-page">
      <header className="market-heading">
        <div>
          <p className="market-kicker">WHISKY EXCHANGE</p>
          <h1>이력을 확인하고,<br />다음 소유자가 되세요.</h1>
          <p className="lead">출고와 보관 기록을 살펴본 뒤 구매하세요. 결제가 완료되면 새 소유자와 거래 금액이 블록체인에 함께 기록됩니다.</p>
        </div>
        <div className="market-stats" aria-label="현재 거래 현황">
          <div><strong>{forSale.length}</strong><span>구매 가능한 병</span></div>
          <div><strong>{mine.length}</strong><span>내가 소유한 병</span></div>
        </div>
      </header>

      {completed && (
        <section className="market-success" role="status" tabIndex={-1} ref={success}>
          <div>
            <span className="badge ok">구매 완료</span>
            <h2>{completed.bottle.name}</h2>
            <p><strong>{completed.buyer.label}</strong> 계정이 새 소유자로 기록되었습니다. 결제 금액은 {fmtEth(completed.bottle.price)}입니다.</p>
          </div>
          <a className="btn primary" href={`#/verify/${completed.bottle.id}`}>구매 기록 확인</a>
        </section>
      )}

      <div className="market-section-heading">
        <h2>판매 중인 위스키 <span>{forSale.length}</span></h2>
        <span className="hint">현재 계정 · {account.label}</span>
      </div>
      {requestedId && requestedBottle && (selectedIsMine || !requestedBottle.forSale) && (
        <div className="market-notice" role="status">
          <strong>{requestedBottle.name}</strong>은 {selectedIsMine ? '현재 계정이 소유한 병입니다. 아래 내 컬렉션에서 관리할 수 있습니다.' : '현재 판매 중이 아닙니다.'}
          <a href={`#/verify/${requestedId}`}>이력 다시 보기</a>
        </div>
      )}
      {requestedId && !requestedBottle && !loading && (
        <div className="market-notice" role="status">병 #{requestedId}의 판매 정보를 찾을 수 없습니다. 아래 매물을 확인해 주세요.</div>
      )}
      {loading ? (
        <div className="market-empty" role="status">판매 중인 병을 불러오고 있습니다.</div>
      ) : forSale.length === 0 ? (
        <div className="market-empty">
          <h3>지금 구매할 수 있는 병이 없습니다.</h3>
          <p>현재 계정의 병은 내 컬렉션에 표시됩니다. 병의 출고·보관 이력은 언제든 확인할 수 있습니다.</p>
          <a className="btn" href="#/verify">병 이력 확인하기</a>
        </div>
      ) : (
        <div className="market-grid">
          {sortedForSale.map((b) => (
            <article className={`card market-card${b.id === requestedId ? ' market-card-selected' : ''}`} id={`market-bottle-${b.id}`} key={b.id}>
              <div className="market-card-top">
                <span className={`badge ${b.opened ? 'danger' : 'ok'}`}>{b.opened ? '개봉 기록 있음' : '개봉 기록 없음'}</span>
                <span className="hint">BOTTLE #{String(b.id).padStart(3, '0')}</span>
              </div>
              <BottleSummary bottle={b} nameOf={nameOf} />
              <div className="market-card-footer">
                <div className="market-price"><span>판매 가격</span><strong>{fmtEth(b.price)}</strong></div>
                <span className="hint">판매자 · {nameOf(b.owner)}</span>
              </div>
              {b.opened && <p className="warn-text">개봉 기록이 있는 병입니다. 이력을 확인한 후 구매를 결정하세요.</p>}
              <div className="actions market-card-actions">
                <a className="btn" href={`#/verify/${b.id}`}>이력 확인</a>
                <button className="primary" disabled={busy || submitting} onClick={() => openPurchase(b)}>구매 내용 확인</button>
              </div>
            </article>
          ))}
        </div>
      )}

      <section className="collection-section" aria-labelledby="collection-title">
        <div className="collection-heading">
          <div><p className="market-kicker">MY COLLECTION</p><h2 id="collection-title">내 컬렉션 <span>{mine.length}</span></h2></div>
          <span className="hint">{account.label}</span>
        </div>
        {!loading && mine.length === 0 && (
          <div className="market-empty"><p>아직 이 계정이 소유한 병이 없습니다. 구매한 병은 이곳에서 확인하고 관리할 수 있습니다.</p></div>
        )}
        <div className="collection-grid">
          {mine.map((b) => (
            <MyBottle key={b.id} b={b} nameOf={nameOf} send={send} busy={busy} warehouses={warehouses} account={account} people={people} selected={b.id === requestedId} />
          ))}
        </div>
      </section>

      <dialog className="purchase-dialog" ref={dialog} aria-labelledby="purchase-title" aria-describedby="purchase-description" onCancel={(event) => { event.preventDefault(); closePurchase() }}>
        {purchase && (
          <form onSubmit={confirmPurchase}>
            <header className="purchase-dialog-head">
              <div><p className="purchase-eyebrow">구매 전 최종 확인</p><h2 id="purchase-title">이 병의 다음 소유자가 될까요?</h2></div>
              <button className="purchase-close ghost" type="button" disabled={submitting} onClick={closePurchase} aria-label="구매 확인 창 닫기">닫기</button>
            </header>
            <p id="purchase-description">아래 내용을 확인하고 결제를 확정해 주세요.</p>
            <BottleSummary bottle={purchase.bottle} nameOf={nameOf} />
            <dl className="purchase-details">
              <div><dt>결제 금액</dt><dd className="purchase-total">{fmtEth(purchase.bottle.price)}</dd></div>
              <div><dt>구매 계정</dt><dd>{purchase.buyer.label}</dd></div>
              <div><dt>판매자</dt><dd>{nameOf(purchase.bottle.owner)}</dd></div>
              <div><dt>봉인 관련 기록</dt><dd>{purchase.bottle.opened ? '개봉 기록 있음' : '개봉 기록 없음 · 실물 봉인 확인 필요'}</dd></div>
            </dl>
            <p className="purchase-note">{IS_DEMO_ACCOUNTS ? '로컬 데모의 테스트 ETH로 결제합니다.' : '테스트넷 ETH로 결제합니다(지갑에서 서명).'} 네트워크 수수료가 별도로 사용됩니다. 결제가 성공하면 대금 지급과 소유자 변경이 함께 기록되며, 실물 인도 확인은 별도입니다.</p>
            {purchaseError && <p className="purchase-error" role="alert">{purchaseError}</p>}
            <div className="purchase-actions">
              <button type="button" disabled={submitting} onClick={closePurchase}>돌아가기</button>
              <button className="primary" type="submit" disabled={busy || submitting || !same(purchase.buyer.address, account.address)}>{submitting ? '구매 기록을 남기는 중…' : `${fmtEth(purchase.bottle.price)} 결제 확정`}</button>
            </div>
            {submitting && <p className="hint" role="status">거래가 완료될 때까지 잠시 기다려 주세요.</p>}
          </form>
        )}
      </dialog>
    </div>
  )
}

function MyBottle({ b, nameOf, send, busy, warehouses, account, people, selected }) {
  const [price, setPrice] = useState('')
  const [wh, setWh] = useState(warehouses[0]?.address ?? '')
  const [to, setTo] = useState('')
  const others = people.filter((a) => !same(a.address, account.address))
  const toValid = ethers.isAddress(to) && !same(to, account.address)
  const inStorage = b.custodian !== ZERO
  const chosenWarehouse = wh || warehouses[0]?.address || ''
  const priceWei = (() => { try { return ethers.parseEther(price) } catch { return 0n } })()

  return (
    <article className={`card collection-card${selected ? ' market-card-selected' : ''}`} id={`market-bottle-${b.id}`}>
      <BottleSummary bottle={b} nameOf={nameOf} />
      <div className="actions collection-controls"><a className="btn" href={`#/verify/${b.id}`}>이력 확인</a></div>
      <details className="collection-manage">
        <summary>판매·보관 관리</summary>
        <div className="actions-grid">
          <div className="action">
            <label htmlFor={`sale-price-${b.id}`}>판매 가격 (ETH)</label>
            {b.forSale ? (
              <button disabled={busy} onClick={() => send(`#${b.id} 판매 취소`, (c) => c.unlist(b.id))}>{fmtEth(b.price)} 판매 취소</button>
            ) : (
              <div className="row">
                <input id={`sale-price-${b.id}`} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="예: 1.5" inputMode="decimal" />
                <button disabled={busy || priceWei <= 0n} onClick={() => send(`#${b.id} 판매 등록`, (c) => c.list(b.id, priceWei))}>판매 등록</button>
              </div>
            )}
            {b.opened && <small className="warn-text">개봉 기록은 판매 화면에도 표시됩니다.</small>}
          </div>
          <div className="action">
            <label htmlFor={`warehouse-${b.id}`}>창고 보관</label>
            {inStorage ? (
              <button disabled={busy} onClick={() => send(`#${b.id} 출고 요청`, (c) => c.checkOut(b.id, '소유자 반출 요청'))}>{nameOf(b.custodian)}에서 출고 요청</button>
            ) : (
              <div className="row">
                <select id={`warehouse-${b.id}`} value={chosenWarehouse} onChange={(e) => setWh(e.target.value)}>
                  {!warehouses.length && <option value="">등록된 창고 없음</option>}
                  {warehouses.map((w) => <option key={w.address} value={w.address}>{nameOf(w.address)}</option>)}
                </select>
                <button disabled={busy || !chosenWarehouse} onClick={() => send(`#${b.id} 보관 위탁`, (c) => c.consign(b.id, chosenWarehouse))}>보관 위탁</button>
              </div>
            )}
          </div>
        </div>
        <details className="collection-transfer">
          <summary>무상 양도</summary>
          <p className="hint">대금 결제 없이 다른 계정으로 소유권을 이전합니다. 구매 기록과는 구분됩니다.</p>
          <div className="row">
            <input list={`people-${b.id}`} value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="받는 계정 주소 0x… (목록에서 선택 가능)" aria-label={`${b.name} 무상 양도받을 계정`} />
            <datalist id={`people-${b.id}`}>
              {others.map((a) => <option key={a.address} value={a.address}>{a.label}</option>)}
            </datalist>
            <button disabled={busy || !toValid} onClick={() => send(`#${b.id} 무상 양도`, (c) => c.transfer(b.id, to))}>무상 양도</button>
          </div>
        </details>
      </details>
    </article>
  )
}
