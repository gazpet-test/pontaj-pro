import { BUCKET_NDT } from './izoBuletineNdtLogica.js'

const ORA = 60 * 60 * 1000
const nimic = () => {}
const moment = v => typeof v === 'string' ? Date.parse(v) : NaN
const numeValid = v => typeof v === 'string' && /^[^/\\]+$/.test(v) && v !== '.' && v !== '..'

function prefixTronson(proiectId, tronsonId) {
  if (!/^[0-9]{1,18}$/.test(`${proiectId}`) || !/^[0-9]{1,18}$/.test(`${tronsonId}`)) {
    throw new Error('Proiectul sau tronsonul nu este valid.')
  }
  return `${proiectId}/${tronsonId}`
}

function randuri({ data, error }, mesaj) {
  if (error || !Array.isArray(data)) throw new Error(mesaj)
  return data
}

// Selecturi minimale, keyset pe id până la pagina goală, inclusiv după pagini scurte (L23).
async function referinte(client, proiectId, tronsonId, viu) {
  // Politica SELECT sud_impartiri folosește acest drept (20270128a:316).
  // Un [] filtrat de RLS NU dovedește absența surselor: fără vizibilitate verificată, ne oprim.
  viu()
  const acces = await client.rpc('fn_sud_drept_buletine', { p_proiect: proiectId })
  viu()
  if (acces.error || acces.data !== true) throw new Error('Nu se poate confirma accesul la toate sursele de împărțire. Curățarea este blocată pentru a proteja fișierele referite.')
  const rezultat = {}
  for (const [tabel, coloane] of [
    ['sud_buletine', 'id, fisier_path'],
    ['sud_impartiri', 'id, fisier_path, stare, creat_la'],
  ]) {
    const toate = []
    let ultim = null
    for (;;) {
      viu()
      let q = client.from(tabel).select(coloane).eq('proiect_id', proiectId).eq('tronson_id', tronsonId).order('id').limit(1000)
      if (ultim !== null) q = q.gt('id', ultim)
      const pagina = randuri(await q, 'Referințele fișierelor nu s-au putut verifica. Nu s-a continuat curățarea.')
      viu()
      if (!pagina.length) break
      for (const r of pagina) {
        if (r.id == null || (ultim !== null && !(r.id > ultim))) throw new Error('Paginarea referințelor nu este validă.')
        ultim = r.id
        toate.push(r)
      }
    }
    rezultat[tabel] = toate
  }
  return rezultat
}

// Predicat comun pentru preview și reverificarea fiecărui lot. Timpul este durată exactă, independent de fus.
export function selecteazaOrfani(obiecte, refs, acum) {
  if (!Number.isFinite(acum)) throw new Error('Momentul verificării nu este valid.')
  const protejate = new Set(refs.sud_buletine.map(r => r.fisier_path))
  for (const r of refs.sud_impartiri) {
    const creat = moment(r.creat_la)
    // O dată necunoscută nu dovedește că recuperarea rezultatului a expirat.
    if (!['gata', 'esuat'].includes(r.stare) || !Number.isFinite(creat) || creat > acum - 24 * ORA) protejate.add(r.fisier_path)
  }
  return obiecte.filter(o => moment(o.created_at) < acum - 2 * ORA && !protejate.has(o.path))
}

export function sumarOrfani(fisiere) {
  return {
    numar: fisiere.length,
    octeti: fisiere.reduce((s, f) => s + f.size, 0),
    ceaMaiVeche: fisiere.reduce((v, f) => !v || moment(f.created_at) < moment(v) ? f.created_at : v, null),
  }
}

export async function previzualizeazaOrfani(client, proiectId, tronsonId, { viu = nimic, acum = Date.now } = {}) {
  const prefix = prefixTronson(proiectId, tronsonId)
  const obiecte = []
  const vazute = new Set()
  for (let offset = 0; ; ) {
    viu()
    const pagina = randuri(await client.storage.from(BUCKET_NDT).list(prefix, {
      limit: 1000, offset, sortBy: { column: 'name', order: 'asc' },
    }), 'Lista fișierelor nu s-a putut citi.')
    viu()
    if (!pagina.length) break
    for (const o of pagina) {
      if (!numeValid(o.name) || vazute.has(o.name)) throw new Error('Lista fișierelor este incompletă sau invalidă. Reia previzualizarea.')
      vazute.add(o.name)
      if (o.id == null && o.metadata == null) continue // directoare virtuale, nu fișiere
      const size = o.metadata?.size
      if (!Number.isFinite(moment(o.created_at)) || !Number.isFinite(size) || size < 0) throw new Error('Data sau dimensiunea unui fișier nu s-a putut verifica.')
      obiecte.push({ name: o.name, path: `${prefix}/${o.name}`, created_at: o.created_at, size })
    }
    offset += pagina.length // nu presupunem că serverul a livrat limita cerută
  }
  const refs = await referinte(client, proiectId, tronsonId, viu)
  viu()
  return selecteazaOrfani(obiecte, refs, acum())
}

export async function stergeOrfani(client, proiectId, tronsonId, preview, { viu = nimic, acum = Date.now } = {}) {
  const prefix = `${prefixTronson(proiectId, tronsonId)}/`
  const fisiere = [...new Map(preview.map(f => [f.path, f])).values()]
  if (fisiere.some(f => typeof f.path !== 'string' || !f.path.startsWith(prefix) || !numeValid(f.path.slice(prefix.length)))) throw new Error('Fișier în afara tronsonului ales.')
  const sterse = new Set()
  for (let i = 0; i < fisiere.length; i += 100) {
    // L01: verificare lângă acțiune, pentru FIECARE lot. RLS rămâne autoritatea pentru DELETE.
    const refs = await referinte(client, proiectId, tronsonId, viu)
    viu()
    const paths = selecteazaOrfani(fisiere.slice(i, i + 100), refs, acum()).map(f => f.path)
    if (!paths.length) continue
    viu()
    const raspuns = await client.storage.from(BUCKET_NDT).remove(paths)
    viu()
    const eliminate = randuri(raspuns, 'Curățarea nu s-a încheiat. Rezultatul ștergerii este necunoscut; verifică lista reîncărcată înainte de a reîncerca.')
    // Storage întoarce numele complet în `name`; nu numărăm cererile drept ștergeri.
    for (const r of eliminate) {
      if (typeof r.name !== 'string' || !paths.includes(r.name)) throw new Error('Răspunsul ștergerii nu s-a putut verifica. Reîncarcă lista.')
      sterse.add(r.name)
    }
  }
  return { sterse: sterse.size, ramase: fisiere.length - sterse.size }
}
