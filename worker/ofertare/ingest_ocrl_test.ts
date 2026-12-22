// deno test -A --no-check --no-lock --node-modules-dir=none worker/ofertare/ingest_ocrl_test.ts
// 20270310a (OCR local implicit, Faza 2): un PDF SCANAT nu mai pleacă la edge-ul plătit — workerul NAS creează cererea de citire locală
// (fn_ofertare_ocrl_cere, care închide încercarea gărzii „predat” atomic). Cazurile (așteptările scrise din brief, nu din cod):
//   scan → cererea (token = încercarea activă, sha256 + octeți + pagini), FĂRĂ edge / AI și FĂRĂ un al doilea rezultat pe token;
//   funcția lipsă (migrarea neaplicată: PGRST202 / 42883) → drumul de azi (predat + edge);
//   refuz cert (42501 / 55000 / 22023) → EXACT un „esec” cu motivul, documentul „eroare”, fără AI;
//   ambiguu (rețea / 5xx / răspuns fără ok) → fără AI, fără nicio închidere (lease-ul expiră), „necunoscut”;
//   PDF cu text → citire locală gratuită ca azi (fără cerere);
//   candidații: cerere vie = nu se ia; tabelul lipsă = niciun filtru; altă eroare = documentele 'in_lucru' sar tura (fail-closed);
//   nota finală a cozii nu numără scanatele în citire locală drept „cu eroare”.
// BD și Storage simulate, fără rețea; pdfinfo / pdftotext SIMULATE (Deno.Command), ca testul să nu depindă de poppler pe mașină.
import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1'

const URL_SB = 'https://sb.test'
Deno.env.set('SUPABASE_URL', URL_SB)
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-test')
Deno.env.set('ANTHROPIC_API_KEY', 'k-test')
Deno.env.set('OFERTARE_INGEST_SECRET', 's'.repeat(40))

const retea = { edge: 0, anthropic: 0 }
globalThis.fetch = ((input: any) => {
  const u = String(input?.url ?? input)
  if (u === `${URL_SB}/functions/v1/ofertare-ingest-doc`) {
    retea.edge++
    return Promise.resolve(new Response(JSON.stringify({ ok: true, pagini: 2, pagini_procesate: 2, status: 'procesat', continua: false }), { status: 200 }))
  }
  if (u.startsWith('https://api.anthropic.com/')) { retea.anthropic++; return Promise.resolve(new Response(JSON.stringify({ error: { message: 'fără AI în test' } }), { status: 500 })) }
  return Promise.reject(new Error(`rețea interzisă în test: ${u}`))
}) as typeof fetch

// pdfinfo / pdftotext simulate: conținutul „PDF-ului” = paginile separate prin \f (ASCII); pdfinfo dă numărul lor. Fișierul temporar al
// workerului (/tmp/ingest_<id>.pdf) stă în memorie (testul rulează și pe Windows, unde /tmp nu există).
const dec = new TextDecoder(), enc = new TextEncoder()
const disc = new Map<string, Uint8Array>()
Object.defineProperty(Deno, 'writeFile', { configurable: true, value: (cale: string, b: Uint8Array) => { disc.set(String(cale), b); return Promise.resolve() } })
Object.defineProperty(Deno, 'remove', { configurable: true, value: (cale: string) => { disc.delete(String(cale)); return Promise.resolve() } })
Object.defineProperty(Deno, 'Command', { configurable: true, value: class {
  cmd: string; args: string[]
  constructor(cmd: string, o: { args: string[] }) { this.cmd = cmd; this.args = o.args }
  output() {
    const cale = this.cmd === 'pdfinfo' ? this.args[0] : this.args[this.args.length - 2]
    const continut = dec.decode(disc.get(cale)!)
    // „PDF-uri” care fac uneltele să eșueze: NOPAG = pdfinfo fără „Pages:”; NOTXT = pdftotext cu cod 1 (paginile se știu)
    if (continut.startsWith('NOPAG')) return Promise.resolve({ code: 1, stdout: new Uint8Array(), stderr: enc.encode('Syntax Error') })
    if (continut.startsWith('NOTXT') && this.cmd !== 'pdfinfo') return Promise.resolve({ code: 1, stdout: new Uint8Array(), stderr: enc.encode('err') })
    const pagini = continut.split('\f')
    const out = this.cmd === 'pdfinfo' ? `Title: x\nPages:          ${pagini.length}\n` : pagini.join('\f') + '\f'
    return Promise.resolve({ code: 0, stdout: enc.encode(out), stderr: new Uint8Array() })
  }
} })

const { citesteDocument, proceseazaIngest, clasificaCere, PAUZE, ceas, _mare } = await import(new URL('./ingest.ts', import.meta.url).href)
PAUZE.edgeMs = 0; PAUZE.edgeNeclarMs = 0
// pauza după o poartă pe loturi căzută e ținută în memoria modulului, pe licitație: fără 0 aici, un test care o lasă căzută (#7)
// face ca testul următor pe aceeași licitație să fie sărit în tăcere (ordinea testelor, nu codul)
PAUZE.poartaLoturiMs = 0
ceas.dormi = () => Promise.resolve()

const PAG_TEXT = 'Caiet de sarcini: conducta PE100 SDR11 Dn110 montata in sant deschis la adancimea minima de 0.9 m, pe pat de nisip de 10 cm, cu banda avertizoare'
const TEXT = enc.encode([PAG_TEXT + ' ' + PAG_TEXT, PAG_TEXT + ' ' + PAG_TEXT].join('\f'))
const SCAN = enc.encode(['a', 'b'].join('\f'))   // sub pragul de text pe pagină → scan
const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('')

type RaspCere = { data?: any; error?: any; status?: number } | 'arunca'
type Opt = { cere?: RaspCere | ((a: any) => RaspCere); cereriVii?: number[]; cereriEroare?: { code?: string; message: string }; garziEroare?: { code?: string; message: string } }
function mediu(docs: any[], fisiere: Record<string, Uint8Array>, opt: Opt = {}) {
  const tabele: Record<string, any[]> = { ofertare_documente_atribuire: docs, ofertare_ingest_garda: [], ofertare_ingest_lansari: [], ofertare_ingest_coada: [],
    notifications: [], ofertare_licitatii: [], ai_usage_log: [], ofertare_ocrl_cereri: (opt.cereriVii ?? []).map(id => ({ document_id: id, stare: 'preluata' })) }
  const g = { emise: new Map<string, number>(), rezultate: [] as any[], marcaje: [] as any[], cereri: [] as any[], incercari: [] as number[], descarcari: [] as string[], scrieriDirecte: [] as any[] }
  const from = (t: string) => {
    tabele[t] ||= []
    const filtre: ((r: any) => boolean)[] = []
    let op: { tip: 'sel' | 'upd' | 'ins'; patch?: any } = { tip: 'sel' }
    // limit respectat (plafonul PostgREST max-rows = 1000 simulat), ordinea pe id: paginarea keyset e probată real (#1486 r3)
    let lim = 1000
    const pot = () => tabele[t].filter(r => filtre.every(f => f(r))).sort((x, y) => Number(x.id ?? 0) - Number(y.id ?? 0)).slice(0, op.tip === 'sel' ? lim : undefined)
    const b: any = {
      select: () => b, order: () => b, limit: (n: number) => { lim = Math.min(n, 1000); return b }, is: () => b, or: () => b,
      like: () => b, not: (c: string, _o: string, p: string) => { filtre.push(r => !String(r[c] ?? '').includes(p.replaceAll('%', ''))); return b },
      eq: (c: string, v: unknown) => { filtre.push(r => String(r[c]) === String(v)); return b },
      neq: (c: string, v: unknown) => { filtre.push(r => String(r[c]) !== String(v)); return b },
      gt: (c: string, v: unknown) => { filtre.push(r => Number(r[c]) > Number(v)); return b },   // paginarea keyset (#1486 r3)
      in: (c: string, v: unknown[]) => { filtre.push(r => v.map(String).includes(String(r[c]))); return b },
      update: (p: any) => { op = { tip: 'upd', patch: p }; return b },
      insert: (p: any) => { op = { tip: 'ins', patch: p }; return b },
      maybeSingle: () => Promise.resolve({ data: structuredClone(pot()[0] ?? null), error: null }),
      then: (ok: any, ko: any) => new Promise(res => {
        if (t === 'ofertare_ocrl_cereri' && opt.cereriEroare) return res({ data: null, error: opt.cereriEroare })
        if (t === 'ofertare_ingest_garda' && op.tip === 'sel' && opt.garziEroare) return res({ data: null, error: opt.garziEroare })
        if (op.tip === 'ins') { tabele[t].push(structuredClone(op.patch)); return res({ data: null, error: null }) }
        if (op.tip === 'upd' && t === 'ofertare_documente_atribuire') g.scrieriDirecte.push(structuredClone(op.patch))
        const rows = pot()
        if (op.tip === 'upd') for (const r of rows) Object.assign(r, structuredClone(op.patch))
        res({ data: structuredClone(rows), error: null })
      }).then(ok, ko),
    }
    return b
  }
  const rpc = (nume: string, a: any) => {
    if (nume === 'ofertare_doc_de_citit') return Promise.resolve({ data: true, error: null })
    if (nume === 'fn_ofertare_eligibilitate')
      return Promise.resolve({ data: tabele.ofertare_documente_atribuire.map(r => ({ document_id: r.id, eligibil: true, motiv: 'fara_loturi' })), error: null })
    if (nume === 'ofertare_ingest_garda_incearca') {
      g.incercari.push(a.p_doc_id)
      const token = crypto.randomUUID(); g.emise.set(token, a.p_doc_id)
      return Promise.resolve({ data: { actiune: 'continua', token, descarcari: 1, incercari_esuate: 0 }, error: null })
    }
    if (nume === 'ofertare_ingest_garda_rezultat') {
      ;(a.p_rezultat === 'marcaj' ? g.marcaje : g.rezultate).push(structuredClone(a))
      const ok = g.emise.get(a.p_token) === a.p_doc_id
      if (ok && a.p_doc) Object.assign(tabele.ofertare_documente_atribuire.find(r => r.id === a.p_doc_id) ?? {}, structuredClone(a.p_doc))
      if (ok && a.p_rezultat !== 'marcaj') g.emise.set(a.p_token, -1)
      return Promise.resolve({ data: { acceptat: ok }, error: null })
    }
    if (nume === 'fn_ofertare_ocrl_cere') {
      g.cereri.push(structuredClone(a))
      const r = typeof opt.cere === 'function' ? opt.cere(a) : (opt.cere ?? { data: { ok: true, cerere_id: 41 }, error: null, status: 200 })
      if (r === 'arunca') return Promise.reject(new Error('fetch failed'))
      // serverul (când creează cererea) închide încercarea gărzii „predat” și pune documentul 'in_lucru' — în aceeași tranzacție
      if (r.data?.ok === true && g.emise.get(a.p_garda_token) === a.p_doc_id) {
        g.emise.set(a.p_garda_token, -1)
        Object.assign(tabele.ofertare_documente_atribuire.find(x => x.id === a.p_doc_id)!, { status_procesare: 'in_lucru' })
        tabele.ofertare_ocrl_cereri.push({ document_id: a.p_doc_id, stare: 'ceruta' })
      }
      return Promise.resolve(r)
    }
    return Promise.resolve({ data: null, error: null })
  }
  const storage = { from: () => ({
    list: (_d: string, o: any) => Promise.resolve({ data: [{ name: o.search, metadata: { size: 1234, eTag: '"e1"' } }], error: null }),
    download: (p: string) => { g.descarcari.push(p); const f = fisiere[p]; return Promise.resolve(f ? { data: new Blob([f as BlobPart]), error: null } : { data: null, error: { message: 'Object not found' } }) },
  }) }
  return { supa: { from, rpc, storage } as any, tabele, g }
}
const doc = (id: number, o: any = {}) => ({ id, licitatie_id: 7, fisier_path: `7/atribuire/${id}.pdf`, nume_original: `Doc ${id}.pdf`, tip: 'cs_volum',
  status_procesare: 'neprocesat', eroare: null, size_bytes: 1000, pagini_procesate: 0, pagina_offset: 0, analiza: null, text_extras: null, ...o })
const Z = { sanitizeOps: false, sanitizeResources: false }
// deno-lint-ignore no-explicit-any
const gardaTest = (supa: any, lic: number) => Object.assign(async () => true, { cerere: { cerut_la: 'g', cerut_de: null }, scrie: async (p: Record<string, unknown>) => { await supa.from('ofertare_ingest_coada').update(p).eq('licitatie_id', lic); return 'ok' as const } })

Deno.test({ ...Z, name: 'scan → cererea de citire locală (token activ, sha256, octeți, pagini); fără edge / AI; niciun al doilea rezultat pe token', fn: async () => {
  const m = mediu([doc(1)], { '7/atribuire/1.pdf': SCAN })
  const e0 = retea.edge, a0 = retea.anthropic
  assertMatch(await citesteDocument(m.supa, doc(1), 'u-1'), /^gestionat: citire locală: cererea 41 \(2 pagini/)
  assertEquals(m.g.cereri.length, 1)
  const c = m.g.cereri[0]
  assertEquals([c.p_doc_id, c.p_pdf_octeti, c.p_pagini, c.p_pdf_sha256], [1, SCAN.length, 2, await sha(SCAN)])
  assertEquals(m.g.emise.get(c.p_garda_token), -1, 'tokenul trimis = încercarea acordată de gardă (închisă de server)')
  assertEquals([retea.edge - e0, retea.anthropic - a0], [0, 0])
  assertEquals(m.g.rezultate.length, 0, 'plasa cuIncercare nu mai trimite „esec” pe tokenul închis de server')
  assertEquals(m.g.scrieriDirecte.length, 0)
} })

Deno.test({ ...Z, name: 'funcția lipsă (PGRST202 / 42883: migrarea neaplicată) → drumul de azi: „predat” + edge', fn: async () => {
  for (const code of ['PGRST202', '42883']) {
    const m = mediu([doc(2)], { '7/atribuire/2.pdf': SCAN }, { cere: { data: null, error: { code, message: 'nu există' }, status: 404 } })
    const e0 = retea.edge
    assertMatch(await citesteDocument(m.supa, doc(2), null), /^gestionat: procesat \(2\/2 pagini, AI\)/)
    assertEquals(m.g.rezultate.map(r => r.p_rezultat), ['predat']); assertEquals(retea.edge - e0, 1)
  }
} })

Deno.test({ ...Z, name: 'refuz cert (42501 / 55000 / 22023) → EXACT un „esec” cu motivul, documentul „eroare”, fără edge / AI', fn: async () => {
  for (const code of ['42501', '55000', '22023']) {
    const m = mediu([doc(3)], { '7/atribuire/3.pdf': SCAN }, { cere: { data: null, error: { code, message: 'Coada de citire a licitatiei nu e pornita' }, status: 400 } })
    const e0 = retea.edge, a0 = retea.anthropic
    assertMatch(await citesteDocument(m.supa, doc(3), null), new RegExp(`^eroare\\(salvat\\): citire locală refuzată \\(${code}\\)`))
    assertEquals(m.g.rezultate.map(r => r.p_rezultat), ['esec'])
    assertMatch(m.g.rezultate[0].p_eroare, /Coada de citire a licitatiei nu e pornita/)
    assertEquals(m.tabele.ofertare_documente_atribuire[0].status_procesare, 'eroare')
    assertEquals([retea.edge - e0, retea.anthropic - a0], [0, 0])
  }
} })

Deno.test({ ...Z, name: 'ambiguu (rețea / 5xx / 40001 / răspuns fără ok) → fără edge / AI, nicio închidere, „necunoscut”', fn: async () => {
  const cazuri: RaspCere[] = ['arunca', { data: null, error: { message: 'fetch failed' }, status: 0 }, { data: null, error: { code: '40001', message: 'serializare' }, status: 500 },
    { data: null, error: null, status: 200 }, { data: { ok: true }, error: null, status: 200 }]
  for (const r of cazuri) {
    const m = mediu([doc(4)], { '7/atribuire/4.pdf': SCAN }, { cere: r })
    const e0 = retea.edge, a0 = retea.anthropic
    assertMatch(await citesteDocument(m.supa, doc(4), null), /^gestionat: necunoscut: cererea de citire locală fără răspuns sigur/)
    assertEquals([retea.edge - e0, retea.anthropic - a0], [0, 0])
    assertEquals(m.g.rezultate.length, 0, 'nimic închis: lease-ul expiră, iar RPC-ul e idempotent pe sha256 la reluare')
    // workerul nu scrie nimic pe document (ce a scris serverul, dacă a scris, rămâne al serverului)
    if (!(r !== 'arunca' && r.data?.ok === true)) assertEquals(m.tabele.ofertare_documente_atribuire[0].status_procesare, 'neprocesat')
    assertEquals(m.g.scrieriDirecte.length, 0)
  }
} })

Deno.test({ ...Z, name: 'PDF cu text → citit local ca azi (fără cerere de citire locală, fără edge)', fn: async () => {
  const m = mediu([doc(5)], { '7/atribuire/5.pdf': TEXT })
  const e0 = retea.edge
  assertMatch(await citesteDocument(m.supa, doc(5), null), /^procesat \(2 pagini, text local/)
  assertEquals(m.g.cereri.length, 0); assertEquals(retea.edge - e0, 0)
  assertEquals(m.g.rezultate.map(r => r.p_rezultat), ['succes'])
} })

// Jakarinos r1 P1: drumul plătit doar când citirea locală lipsește SIGUR
const instalata = (a: any): RaspCere => (a.p_pagini == null ? { data: null, error: { code: '22023', message: 'Parametri invalizi' }, status: 400 }
  : { data: { ok: true, cerere_id: 41 }, error: null, status: 200 })
Deno.test({ ...Z, name: 'pdftotext eșuat, paginile cunoscute → citire locală (fără edge / AI)', fn: async () => {
  const pdf = enc.encode(['NOTXT', 'x', 'y'].join('\f'))
  const m = mediu([doc(6)], { '7/atribuire/6.pdf': pdf }, { cere: instalata })
  const e0 = retea.edge, a0 = retea.anthropic
  assertMatch(await citesteDocument(m.supa, doc(6), null), /^gestionat: citire locală: cererea 41 \(3 pagini/)
  assertEquals(m.g.cereri.map(c => c.p_pagini), [3])
  assertEquals([retea.edge - e0, retea.anthropic - a0], [0, 0])
} })
Deno.test({ ...Z, name: 'pdfinfo fără pagini: citirea locală instalată (sonda = 22023, nimic scris) → eroare explicită, FĂRĂ edge / AI; funcția lipsă → drumul de azi', fn: async () => {
  const pdf = enc.encode('NOPAG')
  const m = mediu([doc(7)], { '7/atribuire/7.pdf': pdf }, { cere: instalata })
  const e0 = retea.edge, a0 = retea.anthropic
  assertMatch(await citesteDocument(m.supa, doc(7), null), /^eroare\(salvat\): PDF ilizibil local: pdfinfo nu dă numărul de pagini/)
  assertEquals([retea.edge - e0, retea.anthropic - a0], [0, 0])
  assertEquals(m.g.cereri.map(c => c.p_pagini), [null], 'doar sonda (p_pagini NULL), refuzată înaintea oricărei scrieri')
  assertEquals(m.g.rezultate.map(r => r.p_rezultat), ['esec']); assertEquals(m.tabele.ofertare_documente_atribuire[0].status_procesare, 'eroare')
  const m2 = mediu([doc(8)], { '7/atribuire/8.pdf': pdf }, { cere: { data: null, error: { code: 'PGRST202', message: 'nu există' }, status: 404 } })
  const e1 = retea.edge
  assertMatch(await citesteDocument(m2.supa, doc(8), null), /^gestionat: procesat/)
  assertEquals(retea.edge - e1, 1)
  const m3 = mediu([doc(9)], { '7/atribuire/9.pdf': pdf }, { cere: 'arunca' })
  const e2 = retea.edge, a2 = retea.anthropic
  assertMatch(await citesteDocument(m3.supa, doc(9), null), /^eroare\(salvat\): pdfinfo fără pagini; sonda citirii locale fără răspuns sigur/)
  assertEquals([retea.edge - e2, retea.anthropic - a2], [0, 0], 'sonda fără răspuns: nimic plătit')
} })
Deno.test({ ...Z, name: 'scan întreg peste 60 MB (citire pe felii) → cererea de citire locală cu amprenta fișierului; niciun al doilea rezultat pe token', fn: async () => {
  const vechi = _mare.citesteMare
  try {
    _mare.citesteMare = async (_s: any, _id: number, deps: any) => (await deps.predaLocal({ sha256: 'c'.repeat(64), marime: 70_000_000, nPag: 300 })) ?? 'eroare: lipsa'
    const d = doc(31, { size_bytes: 70_000_000 })
    const m = mediu([d], {})
    const e0 = retea.edge, a0 = retea.anthropic
    assertMatch(await citesteDocument(m.supa, d, null), /^gestionat: citire locală: cererea 41 \(300 pagini, scan întreg/)
    assertEquals(m.g.cereri.map(c => [c.p_doc_id, c.p_pdf_sha256, c.p_pdf_octeti, c.p_pagini]), [[31, 'c'.repeat(64), 70_000_000, 300]])
    assertEquals(m.g.rezultate.length, 0, 'încercarea e închisă de server: nimic trimis pe token după predare')
    assertEquals([retea.edge - e0, retea.anthropic - a0], [0, 0])
    // funcția lipsă: citire_mare primește null și închide cu eșecul explicit (un singur „esec” pe token)
    _mare.citesteMare = async (_s: any, _id: number, deps: any) => (await deps.predaLocal({ sha256: 'c'.repeat(64), marime: 70_000_000, nPag: 300 })) ?? 'eroare: scan întreg; citirea locală nu e instalată'
    const m2 = mediu([d], {}, { cere: { data: null, error: { code: 'PGRST202', message: 'nu există' }, status: 404 } })
    assertMatch(await citesteDocument(m2.supa, d, null), /^gestionat: eroare: scan întreg/)
    assertEquals(m2.g.rezultate.map(r => r.p_rezultat), ['esec'])
  } finally { _mare.citesteMare = vechi }
} })

Deno.test({ ...Z, name: 'clasificaCere: tabelul de cazuri (lipsă / refuz / ok / necunoscut)', fn: () => {
  assertEquals(clasificaCere({ error: { code: 'PGRST202' } }).tip, 'lipsa')
  assertEquals(clasificaCere({ error: { code: '42883' } }).tip, 'lipsa')
  for (const c of ['42501', '55000', '22023']) assertEquals(clasificaCere({ error: { code: c, message: 'x' } }).tip, 'refuz')
  for (const c of ['40001', '40P01', '57014', 'PGRST301', '']) assertEquals(clasificaCere({ error: { code: c, message: 'x' }, status: 500 }).tip, 'necunoscut')
  assertEquals(clasificaCere({ data: { ok: true, cerere_id: 7 } }), { tip: 'ok', cerereId: 7 })
  for (const d of [null, {}, { ok: true }, { ok: true, cerere_id: 0 }, { ok: true, cerere_id: '7x' }, { ok: 'true', cerere_id: 7 }]) assertEquals(clasificaCere({ data: d }).tip, 'necunoscut')
  assertEquals(clasificaCere(null).tip, 'necunoscut')
} })

Deno.test({ ...Z, name: 'proceseazaIngest: cerere vie = nu se ia; scanul nou → cererea; nota finală numără scanatele în citire locală separat', fn: async () => {
  const docs = [doc(11, { status_procesare: 'in_lucru' }), doc(12), doc(13)]
  const m = mediu(docs, { '7/atribuire/11.pdf': SCAN, '7/atribuire/12.pdf': SCAN, '7/atribuire/13.pdf': TEXT }, { cereriVii: [11] })
  m.tabele.ofertare_ingest_coada.push({ licitatie_id: 7, activ: true, cerut_de: null, lansari: 0 })
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.g.incercari.sort(), [12, 13], 'documentul 11 are cerere vie: nicio încercare / descărcare')
  assertEquals(m.g.cereri.map(c => c.p_doc_id), [12])
  const c = m.tabele.ofertare_ingest_coada[0]
  assertEquals(c.activ, false)
  assertMatch(c.nota, /1 procesate, 0 parțiale, 0 cu eroare\/epuizate; 2 scanate în citire locală/)
  assertMatch(c.nota, /1 predate la citirea locală/)
} })

Deno.test({ ...Z, name: '(r3 P1, L23) primele 1.000 de documente cu cereri locale vii: documentele de după ele tot ajung la citirea locală (paginare keyset)', fn: async () => {
  const vii = Array.from({ length: 1000 }, (_, i) => doc(2000 + i, { status_procesare: 'in_lucru' }))
  const noi = Array.from({ length: 5 }, (_, i) => doc(4000 + i))
  const fis: Record<string, Uint8Array> = Object.fromEntries(noi.map(d => [d.fisier_path, SCAN]))
  const m = mediu([...vii, ...noi], fis, { cereriVii: vii.map(d => d.id) })
  m.tabele.ofertare_ingest_coada.push({ licitatie_id: 7, activ: true, cerut_de: null, lansari: 0 })
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.g.cereri.map(c => c.p_doc_id).sort(), noi.map(d => d.id), 'cele 5 scanuri de după primele 1.000 au cererea de citire locală')
  assertEquals(m.g.incercari.filter(id => id < 4000).length, 0, 'documentele cu cerere vie nu se ating')
  // (r4 P2) sumarul final pe TOATE cele 1.005 documente (keyset), nu pe primele 1.000
  const c = m.tabele.ofertare_ingest_coada[0]
  assertEquals(c.activ, false)
  assertMatch(c.nota, /0 cu eroare\/epuizate; 1005 scanate în citire locală/)
} })

Deno.test({ ...Z, name: '(r4 P1) rezultat necunoscut / încercare în curs: coada RĂMÂNE activă; tura următoare (lease expirat) lămurește și abia atunci închide', fn: async () => {
  let r: RaspCere = { data: null, error: { message: 'fetch failed' }, status: 0 }
  const m = mediu([doc(51)], { '7/atribuire/51.pdf': SCAN }, { cere: () => r })
  m.tabele.ofertare_ingest_coada.push({ licitatie_id: 7, activ: true, cerut_de: null, lansari: 0 })
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.tabele.ofertare_ingest_coada[0].activ, true, 'necunoscut: coada nu se închide')
  assertEquals(m.g.rezultate.length, 0, 'nicio închidere a încercării, nimic plătit')
  // o încercare în curs (lease neexpirat) pe document: tura nu-l ia, dar nici nu închide coada
  m.tabele.ofertare_ingest_garda.push({ doc_id: 51, blocat: false, urmatoarea_dupa: null, incercare_token: 't', in_curs_pana: new Date(Date.now() + 600_000).toISOString() })
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.tabele.ofertare_ingest_coada[0].activ, true, 'încercare în curs: coada nu se închide')
  // (r5 P1) lease expirat -> _incearca închide încercarea ca ABANDONATĂ + pauză (backoff): documentul încă nu se ia, coada rămâne activă
  Object.assign(m.tabele.ofertare_ingest_garda[0], { incercare_token: null, in_curs_pana: null, incercari_esuate: 1, urmatoarea_dupa: new Date(Date.now() + 60_000).toISOString() })
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.tabele.ofertare_ingest_coada[0].activ, true, 'backoff după abandon: coada nu se închide')
  assertEquals(m.g.cereri.length, 1, 'în backoff documentul nu se reia')
  // pauza trecută: tura următoare reia documentul; RPC-ul (idempotent pe sha256) răspunde acum sigur -> predat, coada se închide
  m.tabele.ofertare_ingest_garda[0].urmatoarea_dupa = new Date(Date.now() - 1_000).toISOString()
  r = { data: { ok: true, cerere_id: 41 }, error: null, status: 200 }
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.g.cereri.length, 2)
  assertEquals(m.g.cereri[0].p_pdf_sha256, m.g.cereri[1].p_pdf_sha256, 'aceeași amprentă la reluare (cererea idempotentă)')
  const c = m.tabele.ofertare_ingest_coada[0]
  assertEquals(c.activ, false)
  assertMatch(c.nota, /1 scanate în citire locală/)
} })

Deno.test({ ...Z, name: '(r5 P2) gărzile nu se pot citi: tura amânată, nimic procesat, coada activă', fn: async () => {
  const m = mediu([doc(61)], { '7/atribuire/61.pdf': SCAN }, { garziEroare: { code: '57014', message: 'timeout' } })
  m.tabele.ofertare_ingest_coada.push({ licitatie_id: 7, activ: true, cerut_de: null, lansari: 0 })
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.g.incercari, [])
  assertEquals(m.tabele.ofertare_ingest_coada[0].activ, true)
} })

Deno.test({ ...Z, name: 'candidații: tabelul cererilor lipsă (migrarea neaplicată) = niciun filtru; altă eroare = tura AMÂNATĂ, coada activă (fail-closed, r4 P1)', fn: async () => {
  const docs = () => [doc(21, { status_procesare: 'in_lucru' }), doc(22)]
  const fis = { '7/atribuire/21.pdf': TEXT, '7/atribuire/22.pdf': TEXT }
  const m = mediu(docs(), fis, { cereriEroare: { code: '42P01', message: 'relation does not exist' } })
  m.tabele.ofertare_ingest_coada.push({ licitatie_id: 7, activ: true, cerut_de: null, lansari: 0 })
  await proceseazaIngest(m.supa, 7, () => false, () => {}, gardaTest(m.supa, 7))
  assertEquals(m.g.incercari.sort(), [21, 22])
  const m2 = mediu(docs(), fis, { cereriEroare: { code: '57014', message: 'timeout' } })
  m2.tabele.ofertare_ingest_coada.push({ licitatie_id: 7, activ: true, cerut_de: null, lansari: 0 })
  await proceseazaIngest(m2.supa, 7, () => false, () => {}, gardaTest(m2.supa, 7))
  assertEquals(m2.g.incercari, [], 'cererile vii nu se pot citi: nimic procesat în tura asta')
  assertEquals(m2.tabele.ofertare_ingest_coada[0].activ, true, 'coada nu se închide pe o citire eșuată')
} })
