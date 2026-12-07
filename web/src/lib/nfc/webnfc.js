// 실물 NFC (Web NFC) — 안드로이드 크롬 + HTTPS 에서만 동작한다. 아이폰·삼성 인터넷은 지원하지 않는다.
//
// 1) 일반 태그(NTAG213/215 등) 읽기·쓰기: scanTag / writeBottleUrl
//    - 칩 시리얼 번호와 NDEF 레코드(병 조회 URL)를 읽는다.
//    - 일반 태그는 서명을 못 하므로 "어떤 병에 붙은 태그인지" 확인용이다. 시리얼은 복제될 수 있다.
// 2) 서명 칩 인증(tap): 아직 미구현. Arx HaLo 같은 Ethereum 서명 칩이 있어야 한다.
//    연동 시 tapDigest(bottleId, opened, challenge)에 secp256k1 서명을 받아
//    ./index.js 의 TapResponse 형식으로 돌려준다. 자세한 내용은 docs/NFC.md 참고.

export const webNfcSupported = () => typeof window !== 'undefined' && 'NDEFReader' in window

const LINK_KEY = 'whisky-nfc-links' // 시리얼 → 병 ID (이 브라우저에서 기록한 태그)
const loadLinks = () => { try { return JSON.parse(localStorage.getItem(LINK_KEY)) ?? {} } catch { return {} } }
const saveLink = (serial, bottleId) => { if (serial) localStorage.setItem(LINK_KEY, JSON.stringify({ ...loadLinks(), [serial]: bottleId })) }

export const bottleUrl = (bottleId) => `${window.location.origin}/#/verify/${bottleId}`

function decodeRecord(record) {
  if (!record.data) return ''
  try {
    return new TextDecoder(record.encoding || 'utf-8').decode(record.data)
  } catch {
    return `(${record.data.byteLength}바이트 데이터)`
  }
}

function explainNfcError(error) {
  if (error?.name === 'NotAllowedError') return 'NFC 권한이 거부되었습니다. 크롬 사이트 설정에서 NFC를 허용해 주세요.'
  if (error?.name === 'NotSupportedError') return '이 기기에서 NFC를 사용할 수 없습니다. 휴대폰 설정에서 NFC가 켜져 있는지 확인해 주세요.'
  if (error?.name === 'AbortError') return '태그 인식을 취소했습니다.'
  if (error?.name === 'NetworkError') return '태그와 통신이 끊겼습니다. 태그에 휴대폰을 조금 더 오래 대 주세요.'
  return error?.message || 'NFC 태그를 읽지 못했습니다.'
}

/** 태그 한 번 읽기. 결과: { serial, records:[{type,text}], bottleId|null, source } */
export function scanTag({ signal } = {}) {
  if (!webNfcSupported()) return Promise.reject(new Error('이 브라우저는 NFC를 지원하지 않습니다. 안드로이드 크롬에서 열어 주세요.'))
  return new Promise((resolve, reject) => {
    const ctrl = new AbortController()
    const stop = () => ctrl.abort()
    signal?.addEventListener('abort', () => { stop(); reject(new Error(explainNfcError({ name: 'AbortError' }))) }, { once: true })
    const reader = new window.NDEFReader()
    reader.onreadingerror = () => { stop(); reject(new Error('태그를 읽었지만 내용을 해석하지 못했습니다. NDEF 형식이 아닌 태그일 수 있습니다.')) }
    reader.onreading = ({ serialNumber, message }) => {
      stop()
      const serial = (serialNumber || '').toUpperCase()
      const records = message.records.map((r) => ({ type: r.recordType, text: decodeRecord(r) }))
      let bottleId = null
      let source = null
      for (const r of records) {
        const m = /#\/verify\/(\d+)/.exec(r.text)
        if (m) { bottleId = Number(m[1]); source = 'url'; break }
      }
      if (bottleId == null && loadLinks()[serial]) { bottleId = loadLinks()[serial]; source = 'local' }
      resolve({ serial, records, bottleId, source })
    }
    reader.scan({ signal: ctrl.signal }).catch((e) => { stop(); reject(new Error(explainNfcError(e))) })
  })
}

/** 태그에 병 조회 URL을 기록한다. 기록 후 아이폰에서도 태그를 대면 이 주소가 열린다. */
export async function writeBottleUrl(bottleId, { serial, signal } = {}) {
  if (!webNfcSupported()) throw new Error('이 브라우저는 NFC를 지원하지 않습니다. 안드로이드 크롬에서 열어 주세요.')
  try {
    await new window.NDEFReader().write({ records: [{ recordType: 'url', data: bottleUrl(bottleId) }] }, { signal })
  } catch (e) {
    throw new Error(e?.name === 'NotAllowedError' ? 'NFC 권한이 거부되었거나 쓰기 금지된 태그입니다.' : explainNfcError(e))
  }
  saveLink(serial, bottleId)
}

export const webNfcReader = {
  id: 'webnfc',
  label: '실물 서명 칩 (준비 중)',
  available: () => false, // 서명 칩 인증은 아직 미구현. 일반 태그 읽기는 scanTag 사용
  async tap() {
    throw new Error('서명 칩 인증은 아직 연결되지 않았습니다. docs/NFC.md 참고')
  },
}
