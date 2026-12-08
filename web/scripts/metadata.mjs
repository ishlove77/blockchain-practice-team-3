// 병 메타데이터(ERC-721 tokenURI) 만들기 + IPFS 업로드 (배포 스크립트 전용)
//
// - 메타데이터 JSON 원본 바이트의 keccak256을 컨트랙트에 함께 저장한다 → 웹이 받은 파일과 대조해 위·변조 확인.
// - PINATA_JWT 가 있으면 사진과 JSON을 Pinata(IPFS)에 올리고 tokenURI = ipfs://<CID>.
//   없으면(로컬 데모) tokenURI = /metadata/<network>/<id>.json (웹 서버가 직접 제공).
// - 어느 쪽이든 web/public/metadata/<network>/<id>.json 에 같은 바이트를 남긴다.
//   Sepolia에서는 IPFS 게이트웨이가 느리거나 막힐 때 웹이 쓰는 사본이다 (해시로 검증하므로 안전).
// - 업로드 키(PINATA_JWT)는 여기서만 쓴다. 웹 번들·커밋에는 절대 넣지 않는다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ethers } from 'ethers'

const here = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = resolve(here, '../public')
const SITE = 'https://whisky-provenance-ten.vercel.app'

async function pinFile(bytes, name, jwt) {
  const form = new FormData()
  form.append('file', new Blob([bytes]), name)
  form.append('pinataMetadata', JSON.stringify({ name }))
  form.append('pinataOptions', JSON.stringify({ cidVersion: 1 }))
  const res = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  })
  if (!res.ok) throw new Error(`Pinata 업로드 실패 (${res.status}): ${(await res.text()).slice(0, 200)}`)
  return (await res.json()).IpfsHash
}

/** 네트워크 하나의 메타데이터 발행기. publish(id, bottle) → { uri, hash } (registerBottle 입력에 그대로 넣는다) */
export function metadataPublisher(network, { jwt = process.env.PINATA_JWT } = {}) {
  const outDir = resolve(PUBLIC_DIR, 'metadata', network)
  mkdirSync(outDir, { recursive: true })
  const imageCids = new Map()
  const mirror = {} // CID → 사본 경로 (deployment json 에 기록)
  if (jwt) console.log('  (IPFS: Pinata에 사진·메타데이터 업로드)')
  else console.log('  (IPFS: PINATA_JWT 없음 → 웹 서버 경로로 대체)')

  async function imageUri(image) {
    if (!image) return undefined
    if (!jwt) return image
    if (!imageCids.has(image)) {
      const bytes = readFileSync(resolve(PUBLIC_DIR, `.${image}`))
      imageCids.set(image, await pinFile(bytes, basename(image), jwt))
    }
    return `ipfs://${imageCids.get(image)}`
  }

  async function publish(id, b) {
    const meta = {
      name: b.name,
      description: `${b.distillery} · 일련번호 ${b.serial}. NFC 봉인 태그로 진품을 확인하고 출고·보관·거래 이력은 이더리움에 기록됩니다.`,
      image: await imageUri(b.image),
      external_url: `${SITE}/#/verify/${id}`,
      attributes: [
        { trait_type: '증류소', value: b.distillery },
        { trait_type: '증류 연도', value: b.vintage || '미표기' },
        { trait_type: '숙성 연수', value: b.ageYears || 'NAS' },
        { trait_type: '캐스크', value: b.caskType },
        { trait_type: '일련번호', value: b.serial },
      ],
    }
    const bytes = new TextEncoder().encode(JSON.stringify(meta, null, 2))
    const hash = ethers.keccak256(bytes)
    const file = `${id}.json`
    writeFileSync(resolve(outDir, file), bytes)
    const local = `/metadata/${network}/${file}`
    if (!jwt) return { uri: local, hash }
    const cid = await pinFile(bytes, `whisky-${network}-${file}`, jwt)
    mirror[cid] = local
    return { uri: `ipfs://${cid}`, hash }
  }

  return { publish, mirror }
}
