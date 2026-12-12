// Teste pentru citirea țevilor tronsonului, pagina PDF și ciorna „PV verificare izolație” (ctcGenerareIzolatieDb.js / ctcGenerareIzolatiePdf.js), cu un client
// Supabase FALS (fără rețea): citirea paginată doar din pachetele tronsonului; pagina are textele fixe, nicio dată, semnăturile goale, fără nume;
// atașarea ciornei urmează EXACT regulile generatoarelor existente (poziție goală / ciornă proprie = scriere; document pus de om = refuz).
import { describe, it, expect } from 'vitest'
import { citesteTeviTronson } from './ctcGenerareIzolatieDb.js'
import { paginaPvHtml, ROLURI_SEMNATURA_IZOLATIE, depasestePagina, numeSemnatari } from './ctcGenerareIzolatiePdf.js'
import { CONFIG_IZOLATIE, imparteInPv } from './ctcGenerareIzolatie.js'
import { ataseazaCiorna } from './ctcGenerareSuduraDb.js'
import { caleCiorna, decizieCiorna } from './ctcGenerareSudura.js'

function clientFals({ rpc = {}, tabele = {}, update = null, upload = null } = {}) {
  const jurnal = { rpc: [], citiri: [], update: [], upload: [], remove: [] }
  const from = (tabel) => {
    const f = []
    let lim = null, patch = null
    const q = {
      select: () => q, order: () => q,
      eq: (c, v) => { f.push([c, 'eq', v]); return q },
      gt: (c, v) => { f.push([c, 'gt', v]); return q },
      in: (c, v) => { f.push([c, 'in', v]); return q },
      is: (c, v) => { f.push([c, 'is', v]); return q },
      limit: (n) => { lim = n; return q },
      update: (p) => { patch = p; return q },
      then: (a, b) => {
        // forma reală a răspunsului supabase-js: { data, error, status } — status-ul HTTP e pe răspuns, NU în eroare
        if (patch) { jurnal.update.push({ tabel, patch, filtre: f }); return Promise.resolve(update ? update(patch, f) : { data: [{ id: 1, ...patch }], error: null, status: 200 }).then(a, b) }
        jurnal.citiri.push({ tabel, filtre: f })
        const potriveste = (r) => f.every(([c, op, v]) => (op === 'eq' ? r[c] === v : op === 'gt' ? r[c] > v : op === 'in' ? v.includes(r[c]) : r[c] === v))
        let d = (tabele[tabel] || []).filter(potriveste).sort((x, y) => x.id - y.id)
        if (lim != null) d = d.slice(0, lim)
        return Promise.resolve({ data: d, error: null }).then(a, b)
      },
    }
    return q
  }
  return {
    jurnal,
    from,
    rpc: async (nume, args) => { jurnal.rpc.push([nume, args]); const h = rpc[nume]; return h ? h(args) : { data: null, error: { message: 'necunoscut: ' + nume } } },
    storage: { from: () => ({
      upload: async (cale) => { jurnal.upload.push(cale); return upload ? upload(cale) : { data: { path: cale }, error: null } },
      remove: async (l) => { jurnal.remove.push(...l); return { data: l, error: null } },
    }) },
  }
}

const CARTE = { id: 2, proiect_id: 5 }
const TR = { id: 7, cod: 'T3', proiect_id: 5 }

describe('citesteTeviTronson', () => {
  it('citește doar pachetele tronsonului, toate paginile, și ordonează după km + poziție', async () => {
    const pachete = [
      { id: 1, proiect_id: 5, tronson_id: 7, km_start_m: 4000, status: 'aprobat' },
      { id: 2, proiect_id: 5, tronson_id: 7, km_start_m: 1000, status: 'draft' },
      { id: 3, proiect_id: 5, tronson_id: 8, km_start_m: 0, status: 'aprobat' },
    ]
    const tevi = [
      ...Array.from({ length: 1500 }, (_, k) => ({ id: 10 + k, pachet_id: 1, poz_in_pachet: k, tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: '12.000' })),
      { id: 5000, pachet_id: 2, poz_in_pachet: 2, tip_rand: 'curba', tip: 'CIC', dimensiune: '610X8 15 grade', lungime_m: null },
      { id: 5001, pachet_id: 2, poz_in_pachet: 1, tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: '6.500' },
      { id: 6000, pachet_id: 3, poz_in_pachet: 1, tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: '99' },
    ]
    const sb = clientFals({ tabele: { executie_pachete_lansare: pachete, executie_tevi: tevi } })
    const f = await citesteTeviTronson(sb, { carte: CARTE, tronson: TR, acum: 1 })
    expect(f.pachete.map(p => p.id)).toEqual([1, 2])
    expect(f.randuri).toHaveLength(1502)
    expect(f.randuri.slice(0, 2).map(r => r.id)).toEqual([5001, 5000])   // pachetul 2 (km 1000) înaintea pachetului 1, apoi poziția în pachet
    expect(f.randuri.some(r => r.pachet_id === 3)).toBe(false)
    expect(sb.jurnal.citiri.filter(c => c.tabel === 'executie_tevi').length).toBeGreaterThan(1)   // paginare (L23)
  })
  it('tronsonul altui proiect = eroare, nimic citit', async () => {
    const sb = clientFals()
    await expect(citesteTeviTronson(sb, { carte: CARTE, tronson: { id: 7, proiect_id: 9 } })).rejects.toThrow(/nu e al proiectului/)
    expect(sb.jurnal.citiri).toHaveLength(0)
  })
})

describe('pagina PDF', () => {
  const imp = imparteInPv([{ tip_rand: 'teava', dimensiune: '610X7.1', lungime_m: '12' }, { tip_rand: 'curba', tip: 'CIC', dimensiune: '610X8 15 grade', lungime_m: null }])
  const html = paginaPvHtml(imp.pv[0], { tronsonNr: '3', aparat: { denumire: 'Aparat test', serie: 'SER-T' }, obiectiv: 'Conductă de test' })
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  it('are textele fixe ale modelului', () => {
    for (const s of ['PROCES VERBAL DE VERIFICARE A IZOLAȚIEI', 'LA ȚEAVA Dn600 ( 610 x 7,1mm) -TRONSON 3', 'Valori efective ale principalilor parametri:',
      'Lungime traseu verificat : 12m', CONFIG_IZOLATIE.tipIzolatie, 'F.BUNĂ', 'CORESPUNDE', 'Aparat test , seria : SER-T', '25', CONFIG_IZOLATIE.norme,
      'În concluzie :', 'OBIECTIVUL:', 'Conductă de test', CONFIG_IZOLATIE.codFormular]) expect(text).toContain(s)
  })
  it('fără dată, semnăturile goale, fără nume și fără mențiuni despre cum a fost produs', () => {
    expect(text).not.toMatch(/\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2}/)
    const semn = html.slice(html.indexOf('<div data-semnaturi'))
    expect(semn.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).toBe(ROLURI_SEMNATURA_IZOLATIE.join(' '))
    expect(text).not.toMatch(/ERP|generat|automat|Claude|AI\b/i)
  })
  it('numele șefului de șantier și al controlorului (din fereastră) apar sub rubrici; fără nume = rubrici goale; nimic implicit', () => {
    const cu = paginaPvHtml(imp.pv[0], { tronsonNr: '3', aparat: null, semnatari: { sefSantier: '  Nume  Sef ', controlor: 'Nume Controlor' } })
    const semn = cu.slice(cu.indexOf('<div data-semnaturi')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    expect(semn).toBe(`${ROLURI_SEMNATURA_IZOLATIE[0]} Nume Sef ${ROLURI_SEMNATURA_IZOLATIE[1]} Nume Controlor`)
    expect(numeSemnatari({})).toEqual(['', ''])
    expect(numeSemnatari({ semnatari: { controlor: 'X' } })).toEqual(['', 'X'])
    // geometria: blocul de sub rubrică are aceeași înălțime fixă cu sau fără nume (pagina nu se schimbă)
    const fara = paginaPvHtml(imp.pv[0], { tronsonNr: '3', aparat: null })
    const bloc = (h) => h.slice(h.indexOf('<div data-semnaturi')).replace(/<div data-nume="1"([^>]*)>[^<]*<\/div>/g, '<div data-nume="1"$1></div>')
    expect(bloc(cu)).toBe(bloc(fara))
    expect(fara).toMatch(/data-nume="1" style="height:60px;overflow:hidden/)
    const esc = paginaPvHtml(imp.pv[0], { semnatari: { sefSantier: '<b>x</b>' } })
    expect(esc).not.toContain('<b>x</b>')
  })
  it('depășirea paginii: înălțime / lățime peste pagină sau un bloc tăiat = depășit', () => {
    const el = (o, copii = []) => ({ scrollHeight: 100, clientHeight: 100, scrollWidth: 50, clientWidth: 50, querySelectorAll: () => copii, ...o })
    globalThis.getComputedStyle = (c) => ({ overflow: c.overflow || 'visible' })
    expect(depasestePagina(el({}))).toBe(false)
    expect(depasestePagina(el({ scrollHeight: 140 }))).toBe(true)
    expect(depasestePagina(el({ scrollWidth: 90 }))).toBe(true)
    expect(depasestePagina(el({}, [{ scrollWidth: 90, clientWidth: 50, scrollHeight: 10, clientHeight: 10, overflow: 'hidden' }]))).toBe(true)
    expect(depasestePagina(el({}, [{ scrollWidth: 90, clientWidth: 50, scrollHeight: 10, clientHeight: 10, overflow: 'visible' }]))).toBe(false)
    expect(depasestePagina(el({}, [{ scrollWidth: 50, clientWidth: 50, scrollHeight: 90, clientHeight: 60, overflow: 'hidden' }]))).toBe(true)
    delete globalThis.getComputedStyle
  })
  it('PV-ul de curbe arată numărul de bucăți', () => {
    const c = paginaPvHtml(imp.pv[1], { tronsonNr: '3', aparat: null }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    expect(c).toContain('Lungime traseu verificat : 2 buc')
  })
})

describe('ciorna pe poziția de izolație (aceleași reguli ca generatoarele existente)', () => {
  const POZ = { id: 40, carte_id: 2, sursa: 'upload', referinta_id: null, status: 'lipsa', fisier_path: null, fisier_bucket: null,
    denumire_document: 'PV verificare izolatie (defectoscop cu scanteie)', tronson: 'T3' }
  const blob = { size: 10 }
  it('poziție goală: se încarcă și se scrie cu CAS', async () => {
    const sb = clientFals()
    const r = await ataseazaCiorna(sb, { carteId: 2, doc: POZ, tip: 'pv_izolatie', tronsonCod: 'T3', blob, nrPagini: 11, profileId: 'p', unic: 'u1' })
    expect(sb.jurnal.upload).toEqual([caleCiorna(2, 40, 'pv_izolatie', 'u1')])
    expect(sb.jurnal.update[0].patch.fisier_nume).toBe('CIORNA_PV_verificare_izolatie_T3.pdf')
    expect(sb.jurnal.update[0].patch.status).toBe('incarcat')
    expect(r.inlocuit).toBe(false)
    const f = sb.jurnal.update[0].filtre
    expect(f).toContainEqual(['referinta_id', 'is', null])
    expect(f).toContainEqual(['fisier_bucket', 'is', null])
    expect(f).toContainEqual(['fisier_path', 'is', null])
  })
  it('poziția schimbată concurent (legată de registru / alt bucket): 0 rânduri = conflict, fișierul nou scos', async () => {
    const sb = clientFals({ update: () => ({ data: [], error: null, status: 200 }) })
    await expect(ataseazaCiorna(sb, { carteId: 2, doc: POZ, tip: 'pv_izolatie', tronsonCod: 'T3', blob, unic: 'u5' })).rejects.toMatchObject({ conflict: true })
    expect(sb.jurnal.remove).toEqual(sb.jurnal.upload)
  })
  it('peste propria ciornă: înlocuiește și scoate fișierul vechi după rând', async () => {
    const veche = { ...POZ, status: 'incarcat', fisier_bucket: 'ctc-documente', fisier_path: caleCiorna(2, 40, 'pv_izolatie', 'u0') }
    const sb = clientFals()
    const r = await ataseazaCiorna(sb, { carteId: 2, doc: veche, tip: 'pv_izolatie', tronsonCod: 'T3', blob, nrPagini: 11, unic: 'u2' })
    expect(r.inlocuit).toBe(true)
    expect(sb.jurnal.update[0].filtre).toContainEqual(['fisier_bucket', 'eq', 'ctc-documente'])
    expect(sb.jurnal.remove).toEqual([veche.fisier_path])
  })
  it('document pus de om = refuz, nimic încărcat', async () => {
    const om = { ...POZ, status: 'incarcat', fisier_bucket: 'ctc-documente', fisier_path: 'carte-2/pv_semnat.pdf' }
    expect(decizieCiorna(om, 2).permis).toBe(false)
    const sb = clientFals()
    await expect(ataseazaCiorna(sb, { carteId: 2, doc: om, tip: 'pv_izolatie', tronsonCod: 'T3', blob, unic: 'u3' })).rejects.toThrow(/document încărcat/)
    expect(sb.jurnal.upload).toHaveLength(0)
  })
  it('poziție generală (PVRC pe lot, tronson NULL): CAS-ul compară tronsonul cu IS NULL, nu cu eq', async () => {
    const sb = clientFals()
    const gen = { ...POZ, id: 41, tronson: null, denumire_document: 'PVRC materiale — Curbe' }
    await ataseazaCiorna(sb, { carteId: 2, doc: gen, tip: 'pvrc_materiale', tronsonCod: 'Curbe', blob, unic: 'u6' })
    const f = sb.jurnal.update[0].filtre
    expect(f).toContainEqual(['tronson', 'is', null])
    expect(f.some(([c, op]) => c === 'tronson' && op === 'eq')).toBe(false)
    const tr = clientFals()
    await ataseazaCiorna(tr, { carteId: 2, doc: POZ, tip: 'pv_izolatie', tronsonCod: 'T3', blob, unic: 'u7' })
    expect(tr.jurnal.update[0].filtre).toContainEqual(['tronson', 'eq', 'T3'])
  })
  it('tipul cerut diferit de poziție = refuz înainte de încărcare', async () => {
    const sb = clientFals()
    await expect(ataseazaCiorna(sb, { carteId: 2, doc: POZ, tip: 'tabel_sudura', tronsonCod: 'T3', blob, unic: 'u4' })).rejects.toThrow(/nu corespunde/)
    expect(sb.jurnal.upload).toHaveLength(0)
  })
})
