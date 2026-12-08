import { ethers } from 'ethers'
import { useState } from 'react'
import { iface, short, IS_DEMO_ACCOUNTS } from '../lib/chain'
import { addTag, newChip } from '../lib/tags'
import { BottleSummary } from '../components/Bottle'

export default function Distillery({ account, me, bottles, nameOf, send, busy }) {
  const [form, setForm] = useState({
    name: '',
    vintage: '2001',
    ageYears: '25',
    caskType: 'Oloroso Sherry Butt',
    serial: '',
  })
  const [issued, setIssued] = useState(null)
  const mine = bottles.filter((b) => b.distillery === me.name || b.owner.toLowerCase() === account.address.toLowerCase())
  const registered = bottles.filter((b) => b.distillery === me.name)

  if (me.role !== 1) {
    return (
      <div className="page">
        <h2>증류소 출고</h2>
        <div className="banner">
          현재 계정({account.label})은 증류소로 등록되어 있지 않습니다.{' '}
          {IS_DEMO_ACCOUNTS ? (
            <>
              상단에서 <b>증류소</b> 계정으로 바꾸세요.
            </>
          ) : (
            <>관리자가 [참여자] 탭에서 이 주소를 증류소로 지정해야 합니다.</>
          )}
        </div>
        <Registered list={mine} nameOf={nameOf} />
      </div>
    )
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function register(e) {
    e.preventDefault()
    const chip = newChip() // 새 NFC 칩: 서명키는 칩 안에만, 공개키 주소만 체인에 등록
    const receipt = await send('병 등록', (c) =>
      c.registerBottle({
        name: form.name,
        distillery: me.name,
        vintage: Number(form.vintage),
        ageYears: Number(form.ageYears),
        caskType: form.caskType,
        serial: form.serial,
        tag: chip.address,
        // 화면에서 새로 출고하는 병은 IPFS 메타데이터 없이 등록한다 (업로드 키는 배포 스크립트에만 있음)
        metadataURI: '',
        metadataHash: ethers.ZeroHash,
      }),
    )
    if (!receipt) return
    const ev = receipt.logs.map((l) => {
      try {
        return iface.parseLog(l)
      } catch {
        return null
      }
    }).find((l) => l?.name === 'BottleRegistered')
    const bottleId = Number(ev.args.id)
    addTag({ label: `진품 · ${form.name}`, bottleId, ...chip, opened: false })
    setIssued({ bottleId, tag: chip.address })
    setForm({ ...form, name: '', serial: '' })
  }

  return (
    <div className="page">
      <h2>증류소 출고 · {me.name}</h2>
      <p className="lead">
        병 정보와 최초 소유자를 블록체인에 등록합니다. 현재 등록 절차는 가상 태그를 생성합니다. 일반 NFC에는 등록이 끝난
        병의 조회 주소를 저장해 연결합니다.
      </p>
      <form className="card form" onSubmit={register}>
        <div className="field wide">
          <label>제품명</label>
          <input required value={form.name} onChange={set('name')} placeholder="예: Glenfiddich 18 Year Old" />
        </div>
        <div className="field">
          <label>증류 연도</label>
          <input required type="number" min="1800" max="2100" value={form.vintage} onChange={set('vintage')} />
        </div>
        <div className="field">
          <label>숙성 연수</label>
          <input required type="number" min="0" max="200" value={form.ageYears} onChange={set('ageYears')} />
        </div>
        <div className="field wide">
          <label>캐스크</label>
          <input required value={form.caskType} onChange={set('caskType')} />
        </div>
        <div className="field wide">
          <label>병 일련번호</label>
          <input required value={form.serial} onChange={set('serial')} placeholder="예: HC25-2001-0001" />
        </div>
        <div className="field wide">
          <button className="primary" disabled={busy}>
            가상 태그로 병 등록
          </button>
        </div>
      </form>

      {issued && (
        <div className="banner ok">
          병 #{issued.bottleId} 등록 완료. 태그 공개키 <code>{short(issued.tag)}</code>가 체인에 기록되었고, 칩은{' '}
          <a href="#/tags">NFC 태그 시뮬레이터</a>에 추가되었습니다. <a href={`#/verify/${issued.tag}`}>바로 탭해 보기 →</a>
        </div>
      )}

      <Registered list={registered} nameOf={nameOf} />
    </div>
  )
}

function Registered({ list, nameOf }) {
  if (!list.length) return null
  return (
    <>
      <h3>출고한 병</h3>
      <div className="list">
        {list.map((b) => (
          <div className="card" key={b.id}>
            <BottleSummary bottle={b} nameOf={nameOf}>
              <div className="actions">
                <a className="btn" href={`#/verify/${b.id}`}>
                  이력 보기
                </a>
                <a className="btn" href="#/market">
                  판매·보관 관리
                </a>
              </div>
            </BottleSummary>
          </div>
        ))}
      </div>
    </>
  )
}
