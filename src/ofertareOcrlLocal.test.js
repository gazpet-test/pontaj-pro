// Citirea locală a scanatelor (20270310a, Faza 2) — logica ecranului. Așteptările vin din regulile BD (fn_ofertare_ocrl_porneste: plafon
// 0–50 USD, ≤ 2 zecimale; preluari < 5; termen 2 h) și din brief (implicit 25 USD, ~0,013 USD/diferență), nu din codul testat.
import { describe, it, expect, vi } from 'vitest'
import { eroarePlafonOcrl, valoarePlafonOcrl, plafonPropus, textDialogPlafon, rezumatPlafon, esteLipsa, cerereBlocata, ultimaPeDocument,
  eticheteCerere, incarcaCereri, pornesteCitireLocala, PLAFON_IMPLICIT_USD, PLAFON_MAX_USD } from './ofertareOcrlLocal.js'
import { etichetaProvenienta } from './ofertareProvenienta.js'

describe('plafonul verificării automate (regula din fn_ofertare_ocrl_porneste)', () => {
  it('acceptă 0–50 cu cel mult 2 zecimale, virgulă sau punct', () => {
    for (const [t, v] of [['0', 0], ['25', 25], ['50', 50], ['12,5', 12.5], ['12.50', 12.5], [' 7,05 ', 7.05], ['0,01', 0.01]]) {
      expect(eroarePlafonOcrl(t)).toBe(null); expect(valoarePlafonOcrl(t)).toBe(v)
    }
  })
  it('refuză peste 50, negative, 3 zecimale, separatori de mii, text, gol', () => {
    for (const t of ['50,01', '51', '100', '-1', '1,234', '1.234', '1.000', '25 USD', 'abc', '', '  ', null, undefined, '1e1', '0x10', '25,', ',5']) {
      expect(eroarePlafonOcrl(t)).not.toBe(null); expect(valoarePlafonOcrl(t)).toBe(null)
    }
  })
  it('valoarea propusă: implicit 25; altfel plafonul existent, niciodată sub cheltuit + rezervat', () => {
    expect(PLAFON_IMPLICIT_USD).toBe(25); expect(PLAFON_MAX_USD).toBe(50)
    expect(plafonPropus(null)).toBe('25')
    expect(plafonPropus({ plafon_usd: 10, rezervat_usd: 0, consumat_usd: 3 })).toBe('10')
    expect(plafonPropus({ plafon_usd: 0, rezervat_usd: 0.5, consumat_usd: 1.234 })).toBe('1,74')
    expect(eroarePlafonOcrl(plafonPropus({ plafon_usd: 0, rezervat_usd: 0.5, consumat_usd: 1.234 }))).toBe(null)
  })
  it('dialogul arată costul pe diferență, estimarea Drobeta și ce s-a cheltuit deja', () => {
    const t0 = textDialogPlafon(null)
    expect(t0).toMatch(/0,013 USD pe diferență/); expect(t0).toMatch(/Drobeta ~25 USD/); expect(t0).toMatch(/nu s-a aprobat încă niciun plafon/)
    expect(t0).toMatch(/0 = fără verificare automată/)
    const t1 = textDialogPlafon({ plafon_usd: 25, rezervat_usd: 0.26, consumat_usd: 3.5, activ: true })
    expect(t1).toMatch(/plafon 25,00 USD · rezervat 0,26 · consumat 3,50 · verificarea automată e activă/)
    expect(t0 + t1).not.toMatch(/Claude|\bAI\b/)
    expect(rezumatPlafon({ plafon_usd: 5, rezervat_usd: 0, consumat_usd: 0, activ: false })).toMatch(/OPRITĂ/)
    expect(rezumatPlafon(null)).toBe(null)
  })
})

describe('lipsa migrării = doar codurile care o dovedesc (L18)', () => {
  it('PGRST202 / 42883 / PGRST205 / 42P01 = lipsă; restul = eroare', () => {
    for (const code of ['PGRST202', '42883', 'PGRST205', '42P01']) expect(esteLipsa({ code })).toBe(true)
    for (const e of [{ code: '42501' }, { code: '22023' }, { code: '' }, { message: 'fetch failed' }, null, undefined]) expect(esteLipsa(e)).toBe(false)
  })
})

describe('cererile de citire locală', () => {
  const acum = Date.parse('2026-12-21T20:00:00Z')
  it('blocată = vie și (5 preluări sau preluată cu termenul expirat); cererile încheiate nu sunt blocate', () => {
    expect(cerereBlocata({ stare: 'preluata', preluari: 1, lease_pana: '2026-12-21T19:59:00Z' }, acum)).toBe(true)
    expect(cerereBlocata({ stare: 'preluata', preluari: 1, lease_pana: '2026-12-21T21:00:00Z' }, acum)).toBe(false)
    expect(cerereBlocata({ stare: 'ceruta', preluari: 5 }, acum)).toBe(true)
    expect(cerereBlocata({ stare: 'ceruta', preluari: 4 }, acum)).toBe(false)
    for (const s of ['scrisa', 'esuata', 'anulata', 'depasita']) expect(cerereBlocata({ stare: s, preluari: 5, lease_pana: '2020-01-01T00:00:00Z' }, acum)).toBe(false)
    expect(cerereBlocata({ stare: 'preluata', preluari: 1, lease_pana: null }, acum)).toBe(false)
    // (#1486 r9) a cincea preluare lucrează legitim până la termen; blocată doar după expirare
    expect(cerereBlocata({ stare: 'preluata', preluari: 5, lease_pana: '2026-12-21T21:00:00Z' }, acum)).toBe(false)
    expect(cerereBlocata({ stare: 'preluata', preluari: 5, lease_pana: '2026-12-21T19:59:00Z' }, acum)).toBe(true)
  })
  it('ultima cerere pe document = id-ul cel mai mare', () => {
    const m = ultimaPeDocument([{ id: 3, document_id: 10, stare: 'depasita' }, { id: 7, document_id: 10, stare: 'ceruta' }, { id: 5, document_id: 11, stare: 'scrisa' }, { id: 9, document_id: null }])
    expect(m.get(10).id).toBe(7); expect(m.get(11).id).toBe(5); expect(m.size).toBe(2)
  })
  it('etichete: faza, semnul de viață, blocată, pagini necitite, motiv', () => {
    expect(eticheteCerere({ stare: 'preluata', faza: 'arbitraj', heartbeat_la: '2026-12-21T19:50:00Z', lease_pana: '2026-12-21T21:00:00Z', preluari: 1 }, acum))
      .toBe('🖨️ se citește · verificarea diferențelor · ultimul semn acum 10 min')
    expect(eticheteCerere({ stare: 'preluata', faza: 'citire', heartbeat_la: '2026-12-21T17:00:00Z', lease_pana: '2026-12-21T19:00:00Z', preluari: 2 }, acum)).toMatch(/BLOCATĂ/)
    expect(eticheteCerere({ stare: 'scrisa', pagini_necitite: [3, 4] }, acum)).toBe('✅ text scris în document · 2 pagini necitite')
    expect(eticheteCerere({ stare: 'depasita', motiv: 'documentul s-a schimbat' }, acum)).toMatch(/documentul s-a schimbat/)
    expect(eticheteCerere({ stare: 'ciudata' }, acum)).toMatch(/stare necunoscută: ciudata/)
  })
})

// client fals: interogarea PostgREST cu .eq / .gt / .order / .limit, plafon de server 1000 de rânduri (ca max-rows)
function clientFals(randuri, { eroare = null, plafon = 1000 } = {}) {
  const apeluri = []
  return {
    apeluri,
    from: (t) => {
      const q = { t, eq: {}, gt: null, lim: null }
      const b = {
        select: () => b, order: () => b,
        eq: (c, v) => { q.eq[c] = v; return b },
        gt: (c, v) => { q.gt = [c, v]; return b },
        limit: (n) => { q.lim = n; return b },
        then: (ok, ko) => {
          apeluri.push(q)
          if (eroare) return Promise.resolve({ data: null, error: eroare }).then(ok, ko)
          const r = randuri.filter(x => x.licitatie_id === q.eq.licitatie_id && x.id > q.gt[1]).sort((a, z) => a.id - z.id).slice(0, Math.min(q.lim, plafon))
          return Promise.resolve({ data: r, error: null }).then(ok, ko)
        },
      }
      return b
    },
  }
}

describe('încărcarea cererilor: keyset pe id până la pagina goală (L23)', () => {
  it('2.345 de cereri pe licitație = toate, nu primele 1000; alte licitații nu intră', async () => {
    const rows = Array.from({ length: 2345 }, (_, i) => ({ id: i + 1, licitatie_id: 7, document_id: i + 1, stare: 'scrisa' }))
      .concat([{ id: 99999, licitatie_id: 8, document_id: 1, stare: 'ceruta' }])
    const sb = clientFals(rows)
    const r = await incarcaCereri(sb, 7)
    expect(r.ok).toBe(true); expect(r.cereri.length).toBe(2345)
    expect(sb.apeluri.at(-1).gt[1]).toBe(2345)   // ultima pagină (goală) cerută după ultimul id
  })
  it('plafonul serverului sub pagina cerută (rânduri tăiate) tot ajunge la toate, pe pagina goală', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, licitatie_id: 7 }))
    const r = await incarcaCereri(clientFals(rows, { plafon: 300 }), 7)
    expect(r.cereri.length).toBe(1200)
  })
  it('tabel lipsă = lipsă (secțiunea nu apare); altă eroare = eroare, NU listă goală (L18)', async () => {
    expect(await incarcaCereri(clientFals([], { eroare: { code: '42P01', message: 'nu există' } }), 7)).toEqual({ ok: false, lipsa: true })
    expect(await incarcaCereri(clientFals([], { eroare: { code: 'PGRST205', message: 'nu există' } }), 7)).toEqual({ ok: false, lipsa: true })
    expect(await incarcaCereri(clientFals([], { eroare: { code: '42501', message: 'permission denied' } }), 7)).toEqual({ ok: false, eroare: 'permission denied' })
    expect(await incarcaCereri(clientFals([]), 7)).toEqual({ ok: true, cereri: [] })
  })
})

describe('pornirea citirii pe server (dialog → validare → fn_ofertare_ocrl_porneste)', () => {
  const client = ({ plafon = null, eroarePlafon = null, eroareRpc = null } = {}) => {
    const apeluri = []
    return { apeluri,
      from: () => { const b = { select: () => b, eq: () => b, maybeSingle: () => Promise.resolve({ data: eroarePlafon ? null : plafon, error: eroarePlafon }) }; return b },
      rpc: (n, a) => { apeluri.push([n, a]); return Promise.resolve(eroareRpc ? { data: null, error: eroareRpc } : { data: { ok: true }, error: null }) } }
  }
  it('omul aprobă 12,50 → RPC-ul cu licitația și 12.5; dialogul primește textul și propunerea 25', async () => {
    const sb = client(); let vazut = null
    const r = await pornesteCitireLocala(sb, 103, (t, p) => { vazut = [t, p]; return '12,50' })
    expect(r).toEqual({ rezultat: 'ok', plafon: 12.5 })
    expect(sb.apeluri).toEqual([['fn_ofertare_ocrl_porneste', { p_licitatie_id: 103, p_plafon_usd: 12.5 }]])
    expect(vazut[1]).toBe('25'); expect(vazut[0]).toMatch(/0,013 USD pe diferență/)
  })
  it('renunțare / plafon invalid = NICIUN apel RPC', async () => {
    for (const raspuns of [null, '60', '1,234', 'abc']) {
      const sb = client()
      const r = await pornesteCitireLocala(sb, 103, () => raspuns)
      expect(r.rezultat).toBe('anulat'); expect(sb.apeluri).toEqual([])
    }
  })
  it('migrarea neaplicată (tabel / funcție lipsă) = „lipsa”, fără alt efect', async () => {
    const intreaba = vi.fn(() => '25')
    expect(await pornesteCitireLocala(client({ eroarePlafon: { code: '42P01', message: 'x' } }), 103, intreaba)).toEqual({ rezultat: 'lipsa' })
    expect(intreaba).not.toHaveBeenCalled()
    expect(await pornesteCitireLocala(client({ eroareRpc: { code: 'PGRST202', message: 'x' } }), 103, intreaba)).toEqual({ rezultat: 'lipsa' })
  })
  it('refuzul serverului (poarta pe cheltuială) / eroarea la citirea plafonului = „eroare” cu mesajul, NU „lipsa” (fără drum vechi plătit)', async () => {
    const r = await pornesteCitireLocala(client({ eroareRpc: { code: '42501', message: 'Citirea costa: o porneste doar ownerul' } }), 103, () => '25')
    expect(r.rezultat).toBe('eroare'); expect(r.mesaj).toMatch(/o porneste doar ownerul/)
    const r2 = await pornesteCitireLocala(client({ eroarePlafon: { code: '57014', message: 'timeout' } }), 103, () => '25')
    expect(r2.rezultat).toBe('eroare'); expect(r2.mesaj).toMatch(/nu pornesc nimic/)
  })
  it('plafonul existent e arătat și propus (nu sub ce s-a cheltuit)', async () => {
    let vazut = null
    await pornesteCitireLocala(client({ plafon: { plafon_usd: 5, rezervat_usd: 1, consumat_usd: 4.5, activ: true } }), 103, (t, p) => { vazut = [t, p]; return null })
    expect(vazut[0]).toMatch(/plafon 5,00 USD · rezervat 1,00 · consumat 4,50/); expect(vazut[1]).toBe('5,5')
  })
})

describe('proveniența: OCR local cu diferențele verificate automat', () => {
  it('producătorul ocr-local-…-claude = „diferențe verificate automat”, tot „neverificat de om” (atenție)', () => {
    const e = etichetaProvenienta({ prov_id: 1, origine: 'ocr_local_neverificat', producator: 'ocr-local-lighton-mineru-claude', completitudine: 'integral', curent: true, are_text: true })
    expect(e.nivel).toBe('atentie')
    expect(e.text).toBe('OCR local, diferențe verificate automat — neverificat de om')
    expect(e.titlu).toMatch(/verificate automat pe imagine/); expect(e.titlu).toMatch(/confirmarea omului/)
  })
  it('fără verificare automată (alt producător) = eticheta de până acum; „claude” în mijloc nu contează', () => {
    for (const producator of ['ocr-local-lighton-mineru', 'laborator-ocr-lighton', 'ocr-local-claude-x', 'CLAUDE'.toLowerCase()]) { // producătorul „claude” simplu (scris așa ca să nu-l ia garda modelelor drept ID construit)
      expect(etichetaProvenienta({ prov_id: 1, origine: 'ocr_local_neverificat', producator, curent: true, are_text: true }).text).toBe('OCR local neverificat')
    }
    // altă origine cu producător „-claude” nu primește eticheta OCR local
    expect(etichetaProvenienta({ prov_id: 1, origine: 'transcriere', producator: 'ocr-local-x-claude', curent: true, are_text: true }).text).toBe('transcriere AI')
  })
  it('(#1486 r9) doar transcriere, zero diferențe arbitrate = NU „diferențe verificate”; parțial și fără benzi se spun ca atare', () => {
    const et = producator => etichetaProvenienta({ prov_id: 1, origine: 'ocr_local_neverificat', producator, curent: true, are_text: true })
    const t1 = et('ocr-local-lighton-mineru-transcriere')
    expect(t1.text).toBe('OCR local, pagini transcrise automat — neverificat de om')
    expect(t1.text).not.toMatch(/diferențe verificate/); expect(t1.titlu).toMatch(/NU au fost verificate automat/); expect(t1.titlu).toMatch(/un singur cititor/)
    const t2 = et('ocr-local-lighton-mineru-claude-partial')
    expect(t2.text).toBe('OCR local, diferențe verificate automat parțial — neverificat de om'); expect(t2.titlu).toMatch(/doar o parte/)
    const t3 = et('ocr-local-fara-benzi-transcriere')
    expect(t3.text).toBe('OCR local, pagini transcrise automat, fără citire locală pe benzi — neverificat de om')
    expect(t3.titlu).not.toMatch(/doi cititori/)
    expect(et('ocr-local-fara-benzi').text).toBe('OCR local, fără citire locală pe benzi — neverificat de om')
    for (const t of [t1, t2, t3]) expect(t.text + t.titlu).not.toMatch(/Claude/)
  })
})
