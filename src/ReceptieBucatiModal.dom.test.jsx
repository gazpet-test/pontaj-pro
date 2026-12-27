// Recepția de bucăți: ecranul REAL în jsdom, cu un client Supabase FALS (date inventate, fără rețea). Fără jsdom suita PICĂ explicit
// (REDARI_JSDOM_DIR=<folder cu jsdom>). Review 26.12 r2 (P1, regresie): după salvare, închiderea amânată (900 ms / 4 s la eroarea
// packing list-ului) rămânea programată și după demontare → închidea URMĂTOAREA recepție deschisă între timp, cu datele introduse pierdute.
import { afterEach, describe, it, expect, vi } from 'vitest'
vi.mock('./lib/supabase.js', () => ({ supabase: {} }))
import { domObligatoriu, monteaza, curataTot, amana } from './restDecontat/restDecontat.testutil.jsx'
import { supabase } from './lib/supabase.js'
import ReceptieBucatiModal from './ReceptieBucatiModal.jsx'

// ── clientul fals: profilul, proiectele, tipurile de material; INSERT-ul recepției și UPDATE-ul packing list-ului configurabile ──
let B
/** ocrLinii = bucățile pe care le „citește” funcția edge din packing list; eroareTipuri = citirea nomenclatorului pică cu acest mesaj */
function pregateste({ updatePl = () => ({ data: [{ id: 7 }], error: null }), ocrLinii = [{ tip_material: 'teava', cantitate: 1 }], eroareTipuri = null } = {}) {
  B = {
    tabele: {
      profiles: [{ id: 'u1', role: 'mp', is_owner: false, can_process_achizitii: true }],
      executie_proiecte: [{ id: 3, nume: 'Proiect test', cod_intern: 'TST', site_id: 9 }],
      magazie_tipuri_material: [
        // `cheie` ca pe server (fn_izo_tip_cod: teava / curba / alt)
        { id: 1, nume: 'Țeavă test', cheie: 'teava', categorie: 'teava', um_implicit: 'buc', are_serie: true, are_lungime: true, activ: true },
        { id: 2, nume: 'Flanșă test', cheie: 'flansa', categorie: 'fiting', um_implicit: 'buc', are_serie: false, are_lungime: false, activ: true },
        { id: 3, nume: 'Curbă test', cheie: 'curba', categorie: 'fiting', um_implicit: 'buc', are_serie: true, are_lungime: false, activ: true },
        { id: 12, nume: 'Fitinguri test', cheie: 'fitinguri', categorie: 'fiting', um_implicit: 'buc', are_serie: true, are_lungime: false, activ: true },
      ],
    },
    scrieri: [],
  }
  const from = tabel => {
    const q = { op: 'select', f: [], payload: null, unic: false }
    const b = {
      select() { return b }, eq(c, v) { q.f.push([c, v]); return b }, is() { return b }, order() { return b }, limit() { return b },
      maybeSingle() { q.unic = true; return b }, single() { q.unic = true; return b },
      insert(p) { q.op = 'insert'; q.payload = p; return b }, update(p) { q.op = 'update'; q.payload = p; return b },
      then(ok, ko) { return Promise.resolve().then(() => executa(tabel, q)).then(ok, ko) },
    }
    return b
  }
  const executa = (tabel, q) => {
    if (q.op === 'select') {
      if (tabel === 'magazie_tipuri_material' && eroareTipuri) return { data: null, error: { message: eroareTipuri } }
      const r = (B.tabele[tabel] || []).filter(x => q.f.every(([c, v]) => String(x[c]) === String(v)))
      return { data: q.unic ? (r[0] ?? null) : r, error: null }
    }
    B.scrieri.push({ tabel, op: q.op, payload: q.payload, f: q.f })
    if (tabel === 'magazie_bucati' && q.op === 'insert') return { data: null, error: null }
    if (tabel === 'comenzi_furnizor' && q.op === 'update') return updatePl(q)
    throw new Error(`scriere neașteptată: ${tabel} ${q.op}`)
  }
  Object.assign(supabase, {
    from, auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    // OCR-ul packing list-ului: urcarea în Storage și funcția edge, simulate (dau mtcPath + o bucată „teava” cu cantitatea 1)
    storage: { from: () => ({ upload: async () => ({ error: null }) }) },
    functions: { invoke: async () => ({ data: { header: { furnizor: 'Furnizor test' }, linii: ocrLinii, confidence: 90 }, error: null }) },
  })
}

const dormi = ms => new Promise(r => setTimeout(r, ms))

/** deschide modalul pe comanda 7, adaugă o bucată manual, alege tipul și apasă „Recepționează”; → { m, onClose } */
async function receptioneaza(m, { mtc = false } = {}) {
  await m.pana(() => m.text().includes('Adaugă bucată manual'))
  await m.apasa(m.buton('Adaugă bucată manual'))
  const selTip = [...m.d.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent === 'Țeavă test'))
  await m.scrie(selTip, '1')
  await m.apasa(m.buton('Recepționează 1 rânduri'))
  expect(B.scrieri.filter(s => s.tabel === 'magazie_bucati')).toHaveLength(1)
  return m
}

domObligatoriu('ReceptieBucatiModal: închiderea amânată de după salvare', () => {
  afterEach(() => { curataTot(); vi.restoreAllMocks() })

  it('demontat imediat după salvare (omul a închis singur): temporizatorul NU mai apelează onClose al părintelui după 900 ms', async () => {
    pregateste()
    const onClose = vi.fn(), onSuccess = vi.fn()
    const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={onClose} onSuccess={onSuccess} />)
    await receptioneaza(m)
    expect(m.text()).toContain('1 bucăți recepționate')
    expect(onSuccess).toHaveBeenCalledWith(1)
    expect(onClose).not.toHaveBeenCalled()
    // omul închide (părintele demontează modalul) înainte să treacă cele 900 ms; în producție deschide altă recepție în acest timp
    await m.demonteaza()
    await dormi(1300)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('lăsat deschis: temporizatorul închide modalul (comportamentul normal rămâne)', async () => {
    pregateste()
    const onClose = vi.fn()
    const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={onClose} onSuccess={() => {}} />)
    await receptioneaza(m)
    await m.pana(() => onClose.mock.calls.length === 1, 2500)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  /** deschide cu packing list urcat prin OCR (Storage + funcția edge, simulate → mtcPath) și apasă „Recepționează” */
  async function receptioneazaCuPackingList(m) {
    await m.pana(() => m.text().includes('OCR packing list'))
    await m.alegeFisier(m.d.querySelector('input[type=file]'), new m.j.window.File([new Uint8Array(16)], 'pl.pdf', { type: 'application/pdf' }))
    await m.pana(() => m.text().includes('OCR: 1 bucăți extrase'))
    await m.apasa(m.buton('Recepționează 1 rânduri'))
    expect(B.scrieri.filter(s => s.tabel === 'magazie_bucati')).toHaveLength(1)
    expect(B.scrieri.filter(s => s.tabel === 'comenzi_furnizor' && s.op === 'update')).toHaveLength(1)
  }

  // r2 (P2): UPDATE-ul packing list-ului fără rând întors raporta succes; o excepție la atașare raporta recepția ca eșuată deși INSERT-ul reușise
  for (const [nume, updatePl] of [['0 rânduri la UPDATE', () => ({ data: [], error: null })], ['excepție la UPDATE', () => { throw new Error('rețea picată') }]]) {
    it(`packing list urcat, ${nume}: recepția e salvată, mesajul spune că legarea a picat (nu „Salvare eșuată”); temporizatorul de 4 s e anulat la demontare`, async () => {
      pregateste({ updatePl })
      const onClose = vi.fn(), onSuccess = vi.fn()
      const spyTimer = vi.spyOn(globalThis, 'setTimeout'), spyClear = vi.spyOn(globalThis, 'clearTimeout')
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={onClose} onSuccess={onSuccess} />)
      await receptioneazaCuPackingList(m)
      expect(m.text()).toContain('1 bucăți recepționate')
      expect(m.text()).toContain('packing list-ul NU s-a putut lega de comandă')
      expect(m.text()).not.toContain('Salvare eșuată')
      expect(onSuccess).toHaveBeenCalledWith(1)
      expect(m.buton('✓ Salvat')).toBeTruthy()
      // temporizatorul de 4 s (nota de eroare) a fost programat; demontarea îl anulează exact pe el (nu așteptăm 4 s în test)
      const apel4s = spyTimer.mock.calls.findIndex(c => c[1] === 4000)
      expect(apel4s).toBeGreaterThanOrEqual(0)
      const id4s = spyTimer.mock.results[apel4s].value
      await m.demonteaza()
      expect(spyClear.mock.calls.some(c => c[0] === id4s)).toBe(true)
      expect(onClose).not.toHaveBeenCalled()
    })
  }

  // review r3 (P1, preexistent): cantitatea manuală „1 250” pleca drept 1, „1.234,56” drept 1,234 (parseFloat după înlocuirea virgulei)
  describe('cantitatea scrisă românește trece prin cititorul comun', () => {
    /** adaugă o bucată manual, alege tipul și scrie cantitatea; → câmpul de cantitate al rândului */
    async function randCuCantitate(m, text) {
      await m.pana(() => m.text().includes('Adaugă bucată manual'))
      await m.apasa(m.buton('Adaugă bucată manual'))
      const selTip = [...m.d.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent === 'Țeavă test'))
      await m.scrie(selTip, '1')
      const rand = selTip.parentElement
      const inputs = [...rand.querySelectorAll('input')]
      const cant = inputs[inputs.length - 1]   // ultimul câmp al rândului: cantitatea
      expect(cant.value).toBe('1')
      await m.scrie(cant, text)
      return cant
    }
    for (const [text, asteptat] of [['1 250', 1250], ['1.234,56', 1234.56], ['1,5', 1.5]]) {
      it(`„${text}” → INSERT cu cantitatea ${asteptat} (nu tăiată), totalul din subsol la fel`, async () => {
        pregateste()
        const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
        await randCuCantitate(m, text)
        expect(m.text()).toContain(`${asteptat} bucăți total`)
        await m.apasa(m.buton('Recepționează 1 rânduri'))
        const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
        expect(ins).toHaveLength(1)
        expect(ins[0].payload).toHaveLength(1)
        expect(ins[0].payload[0].cantitate).toBe(asteptat)
        expect(m.text()).toContain('1 bucăți recepționate')
      })
    }
    for (const [text, mesaj] of [['1.250', '„1.250” poate însemna 1250 sau 1,25'], ['abc', '„abc” nu e o cantitate validă'], ['1 25', '„1 25” nu e o cantitate validă']]) {
      it(`„${text}” → refuz cu rândul și mesajul, niciun INSERT`, async () => {
        pregateste()
        const onSuccess = vi.fn()
        const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={onSuccess} />)
        await randCuCantitate(m, text)
        await m.apasa(m.buton('Recepționează 1 rânduri'))
        expect(B.scrieri.filter(s => s.tabel === 'magazie_bucati')).toHaveLength(0)
        expect(onSuccess).not.toHaveBeenCalled()
        expect(m.text()).toContain(`Rândul 1, cantitatea: ${mesaj}`)
      })
    }
    it('lungimea „12.500” (ambiguă) e refuzată la fel, cu numele câmpului', async () => {
      pregateste()
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
      const cant = await randCuCantitate(m, '2')
      const inputs = [...cant.parentElement.querySelectorAll('input')]
      const lung = inputs.find(i => i.placeholder === 'm')
      await m.scrie(lung, '12.500')
      await m.apasa(m.buton('Recepționează 1 rânduri'))
      expect(B.scrieri.filter(s => s.tabel === 'magazie_bucati')).toHaveLength(0)
      expect(m.text()).toContain('Rândul 1, lungimea: „12.500” poate însemna 12500 sau 12,5')
      await m.scrie(lung, '12,5')
      await m.apasa(m.buton('Recepționează 1 rânduri'))
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins).toHaveLength(1)
      expect(ins[0].payload[0]).toMatchObject({ cantitate: 2, lungime_m: 12.5, lungime_originala_m: 12.5 })
    })
    // jak r9 (P2): lungimea „12.500” scrisă pe țeavă, apoi tipul schimbat într-unul fără lungime → câmpul e dezactivat, valoarea rămâne în rând;
    // validarea o respingea deși salvarea ar fi pus lungime_m null
    it('tipul schimbat într-unul fără lungime: lungimea rămasă în câmpul dezactivat nu mai blochează, se salvează cu lungime null', async () => {
      pregateste()
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
      const cant = await randCuCantitate(m, '2')
      const rand = cant.parentElement
      const lung = [...rand.querySelectorAll('input')].find(i => i.placeholder === 'm')
      await m.scrie(lung, '12.500')
      const selTip = rand.querySelector('select')
      await m.scrie(selTip, '2')                       // Flanșă test: fără lungime
      expect(lung.disabled).toBe(true)
      expect(lung.value).toBe('12.500')                // valoarea a rămas în rând (nu e curățată)
      await m.apasa(m.buton('Recepționează 1 rânduri'))
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins).toHaveLength(1)
      expect(ins[0].payload[0]).toMatchObject({ tip_material_id: 2, cantitate: 2, lungime_m: null, lungime_originala_m: null, unghi_curba: null })
      expect(m.text()).toContain('1 bucăți recepționate')
      expect(m.text()).not.toContain('lungimea')
    })
  })

  // review r4 (P1, regresie 4): nomenclatorul nu s-a putut citi, OCR-ul dă o curbă (tip 3) cu unghiul 45° → areUnghi(undefined) scotea unghiul
  // și recepția se salva cu unghi NULL (main păstra 45). Acum: tipul lipsă din nomenclatorul încărcat = refuz, nimic scris.
  describe('curba din packing list și nomenclatorul', () => {
    const CURBA = [{ tip_material: 'curba', cantitate: 1, unghi_curba: 45, serie: 'C-1' }]
    /** urcă packing list-ul (OCR simulat) și apasă „Recepționează” */
    async function receptioneazaOcr(m) {
      await m.alegeFisier(m.d.querySelector('input[type=file]'), new m.j.window.File([new Uint8Array(16)], 'pl.pdf', { type: 'application/pdf' }))
      await m.pana(() => m.text().includes('OCR: 1 bucăți extrase'))
      await m.apasa(m.buton('Recepționează 1 rânduri'))
    }
    it('nomenclatorul necitit: salvarea e refuzată cu rândul și motivul — niciun INSERT (pe 241a509d pleca un INSERT cu unghi_curba NULL)', async () => {
      pregateste({ eroareTipuri: 'timeout', ocrLinii: CURBA })
      const onSuccess = vi.fn()
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={onSuccess} />)
      await m.pana(() => m.text().includes('OCR packing list'))
      await receptioneazaOcr(m)
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins.map(s => s.payload.map(r => r.unghi_curba))).toEqual([])   // la picare arată exact ce ar fi plecat (ex. [[null]])
      expect(onSuccess).not.toHaveBeenCalled()
      expect(m.text()).toContain('Rândul 1: tipul de material (id 3) nu e în nomenclatorul încărcat')
    })
    it('nomenclatorul necitit: eroarea de citire se vede la deschidere (nu listă goală tăcută)', async () => {
      pregateste({ eroareTipuri: 'timeout', ocrLinii: CURBA })
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
      await m.pana(() => m.text().includes('OCR packing list'))
      expect(m.text()).toContain('Nu s-au putut citi nomenclatorul de materiale: timeout')
    })
    it('nomenclatorul citit: curba pleacă cu unghiul 45 (comportamentul de pe main rămâne)', async () => {
      pregateste({ ocrLinii: CURBA })
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
      await m.pana(() => m.text().includes('OCR packing list'))
      await receptioneazaOcr(m)
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins).toHaveLength(1)
      expect(ins[0].payload[0]).toMatchObject({ tip_material_id: 3, cantitate: 1, unghi_curba: 45, serie: 'C-1', lungime_m: null })
      expect(m.text()).toContain('1 bucăți recepționate')
    })
  })

  // review r2 #1537 (P1): dublura din formular = cheia registrului (curbă = serie + șarjă + unghi; țeava = seria canonică), nu „seria unică”
  describe('dublurile din formular pe regulile registrului', () => {
    /** urcă packing list-ul (OCR simulat cu `n` bucăți) și apasă „Recepționează” */
    async function receptioneazaOcr(m, n) {
      await m.pana(() => m.text().includes('OCR packing list'))
      await m.alegeFisier(m.d.querySelector('input[type=file]'), new m.j.window.File([new Uint8Array(16)], 'pl.pdf', { type: 'application/pdf' }))
      await m.pana(() => m.text().includes(`OCR: ${n} bucăți extrase`))
      await m.apasa(m.buton(`Recepționează ${n} rânduri`))
    }
    // exemplul din supabase/tests/izometrie_e3.test.sql (E11d–f)
    it('două curbe cu seria 870 / șarja 2520914 la 22,5° și 30° → INSERT cu ambele (pe fb743146 recepția era refuzată „seria apare de două ori”)', async () => {
      pregateste({ ocrLinii: [{ tip_material: 'curba', serie: '870', sarja: '2520914', unghi_curba: 22.5, cantitate: 1 }, { tip_material: 'curba', serie: '870', sarja: '2520914', unghi_curba: 30, cantitate: 1 }] })
      const onSuccess = vi.fn()
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={onSuccess} />)
      await receptioneazaOcr(m, 2)
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins).toHaveLength(1)
      expect(ins[0].payload.map(r => [r.tip_material_id, r.serie, r.sarja, r.unghi_curba, r.cantitate])).toEqual([[3, '870', '2520914', 22.5, 1], [3, '870', '2520914', 30, 1]])
      expect(onSuccess).toHaveBeenCalledWith(2)
      expect(m.text()).toContain('2 bucăți recepționate')
    })
    it('două curbe cu seria 870 / șarja 2520914 la același unghi → refuz cu șarja și unghiul, niciun INSERT', async () => {
      pregateste({ ocrLinii: [{ tip_material: 'curba', serie: '870', sarja: '2520914', unghi_curba: 30 }, { tip_material: 'curba', serie: '870', sarja: '2520914', unghi_curba: 30 }] })
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
      await receptioneazaOcr(m, 2)
      expect(B.scrieri.filter(s => s.tabel === 'magazie_bucati')).toHaveLength(0)
      expect(m.text()).toContain('Curba „870” / șarja „2520914” la 30° apare de două ori în formular (rândurile 1 și 2)')
    })
    it('țeava „999TS00101” și „999 TS 00101” = aceeași serie (seria canonică) → refuz, niciun INSERT (pe fb743146 plecau două bucăți)', async () => {
      pregateste({ ocrLinii: [{ tip_material: 'teava', serie: '999TS00101', lungime_m: 12, cantitate: 1 }, { tip_material: 'teava', serie: '999 TS 00101', lungime_m: 12, cantitate: 1 }] })
      const onSuccess = vi.fn()
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={onSuccess} />)
      await receptioneazaOcr(m, 2)
      expect(B.scrieri.filter(s => s.tabel === 'magazie_bucati')).toHaveLength(0)
      expect(onSuccess).not.toHaveBeenCalled()
      expect(m.text()).toContain('Seria „999TS00101” apare de două ori în formular (rândurile 1 și 2 („999 TS 00101” e aceeași serie scrisă altfel))')
    })
  })

  // review r2 #1537 (P1): OCR-ul pune un cot de 45° la „fitinguri” (tip fără unghi) → pe fb743146 unghiul pleca NULL tăcut (main trimitea 45)
  describe('unghi citit din packing list pe un tip fără unghi', () => {
    const COT = [{ tip_material: 'fitinguri', serie: 'F-1', unghi_curba: 45, cantitate: 1 }]
    async function deschideCuCot() {
      pregateste({ ocrLinii: COT })
      const onSuccess = vi.fn()
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={onSuccess} />)
      await m.pana(() => m.text().includes('OCR packing list'))
      await m.alegeFisier(m.d.querySelector('input[type=file]'), new m.j.window.File([new Uint8Array(16)], 'pl.pdf', { type: 'application/pdf' }))
      await m.pana(() => m.text().includes('OCR: 1 bucăți extrase'))
      const selTip = [...m.d.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent === 'Fitinguri test'))
      expect(selTip.value).toBe('12')
      const unghi = [...selTip.parentElement.querySelectorAll('input')].find(i => i.value === '45')
      return { m, onSuccess, selTip, unghi }
    }
    it('salvarea e refuzată cu rândul, unghiul și tipul; câmpul unghiului e editabil (nu dezactivat cu valoarea captivă); niciun INSERT', async () => {
      const { m, onSuccess, unghi } = await deschideCuCot()
      expect(unghi).toBeTruthy()
      expect(unghi.disabled).toBe(false)
      await m.apasa(m.buton('Recepționează 1 rânduri'))
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins.map(s => s.payload.map(r => r.unghi_curba))).toEqual([])   // la picare arată ce ar fi plecat (fb743146: [[null]])
      expect(onSuccess).not.toHaveBeenCalled()
      expect(m.text()).toContain('Rândul 1: unghiul „45” citit din packing list nu se poate salva pe tipul „Fitinguri test” (nu e curbă)')
    })
    it('omul corectează tipul în curbă → INSERT cu unghiul 45 păstrat', async () => {
      const { m, selTip } = await deschideCuCot()
      await m.scrie(selTip, '3')
      await m.apasa(m.buton('Recepționează 1 rânduri'))
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins).toHaveLength(1)
      expect(ins[0].payload[0]).toMatchObject({ tip_material_id: 3, serie: 'F-1', unghi_curba: 45 })
      expect(m.text()).toContain('1 bucăți recepționate')
    })
    it('omul șterge unghiul (renunțare explicită) → INSERT pe fitinguri cu unghi null', async () => {
      const { m, unghi } = await deschideCuCot()
      await m.scrie(unghi, '')
      expect(unghi.disabled).toBe(true)   // fără valoare de rezolvat, câmpul redevine inactiv pe tipul fără unghi
      await m.apasa(m.buton('Recepționează 1 rânduri'))
      const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
      expect(ins).toHaveLength(1)
      expect(ins[0].payload[0]).toMatchObject({ tip_material_id: 12, serie: 'F-1', unghi_curba: null })
    })
  })

  // review r3 #1537 (P1): unghiul scris de om pe o curbă, apoi tipul schimbat în fitinguri → pe ead38bec pleca NULL tăcut
  describe('unghi completat de om, apoi tipul schimbat', () => {
    async function curbaApoiFiting(ocr) {
      pregateste(ocr ? { ocrLinii: [{ tip_material: 'curba', serie: 'C-1', cantitate: 1 }] } : {})
      const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
      if (ocr) {
        await m.pana(() => m.text().includes('OCR packing list'))
        await m.alegeFisier(m.d.querySelector('input[type=file]'), new m.j.window.File([new Uint8Array(16)], 'pl.pdf', { type: 'application/pdf' }))
        await m.pana(() => m.text().includes('OCR: 1 bucăți extrase'))
      } else {
        await m.pana(() => m.text().includes('Adaugă bucată manual'))
        await m.apasa(m.buton('Adaugă bucată manual'))
      }
      const selTip = [...m.d.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent === 'Fitinguri test'))
      await m.scrie(selTip, '3')
      const unghi = [...selTip.parentElement.querySelectorAll('input')].find(i => i.placeholder === '45')
      await m.scrie(unghi, '45')
      await m.scrie(selTip, '12')
      await m.apasa(m.buton('Recepționează 1 rânduri'))
      return { m, unghi }
    }
    for (const ocr of [false, true]) it(`${ocr ? 'curbă din document fără unghi' : 'rând manual'}: refuz, unghiul rămâne editabil, niciun INSERT`, async () => {
      const { m, unghi } = await curbaApoiFiting(ocr)
      expect(B.scrieri.filter(s => s.tabel === 'magazie_bucati').map(s => s.payload.map(r => r.unghi_curba))).toEqual([])
      expect(unghi.disabled).toBe(false)
      expect(m.text()).toContain('nu se poate salva pe tipul „Fitinguri test” (nu e curbă)')
    })
  })

  // review r2 #1537 (P2): greutatea citită e negativă → pe fb743146 recepția era refuzată („greutatea: „-5” nu e o cantitate validă”) fără câmp editabil
  it('greutate negativă din packing list: câmp gol + notă pe rând (salvată în observații), recepția merge (pe fb743146: refuz fără ieșire)', async () => {
    pregateste({ ocrLinii: [{ tip_material: 'teava', serie: 'T-1', lungime_m: 12, greutate_kg: -5, cantitate: 1 }] })
    const onSuccess = vi.fn()
    const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={onSuccess} />)
    await m.pana(() => m.text().includes('OCR packing list'))
    await m.alegeFisier(m.d.querySelector('input[type=file]'), new m.j.window.File([new Uint8Array(16)], 'pl.pdf', { type: 'application/pdf' }))
    await m.pana(() => m.text().includes('OCR: 1 bucăți extrase'))
    expect(m.text()).toContain('1 cu greutatea necitită (vezi nota de pe rând)')
    expect(m.text()).toContain('Greutatea citită din packing list („-5” kg) nu e validă')
    await m.apasa(m.buton('Recepționează 1 rânduri'))
    const ins = B.scrieri.filter(s => s.tabel === 'magazie_bucati')
    expect(ins).toHaveLength(1)
    expect(ins[0].payload[0]).toMatchObject({ serie: 'T-1', lungime_m: 12, greutate_kg: null })
    expect(ins[0].payload[0].observatii).toContain('„-5” kg')
    expect(onSuccess).toHaveBeenCalledWith(1)
    expect(m.text()).not.toContain('greutatea: ')
  })

  // review r2 #1537 (P2): temporizatorul mesajului OCR (4,2 s) ștergea avertizarea de atașare dacă omul salva chiar înainte să expire
  it('un mesaj nou anulează temporizatorul mesajului vechi: avertizarea de atașare nu mai e ștearsă de temporizatorul mesajului OCR', async () => {
    pregateste({ updatePl: () => ({ data: [], error: null }) })
    const spyTimer = vi.spyOn(globalThis, 'setTimeout'), spyClear = vi.spyOn(globalThis, 'clearTimeout')
    const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={() => {}} onSuccess={() => {}} />)
    await receptioneazaCuPackingList(m)
    expect(m.text()).toContain('packing list-ul NU s-a putut lega de comandă')
    const mesaje = spyTimer.mock.calls.map((c, i) => [c[1], spyTimer.mock.results[i].value]).filter(([ms]) => ms === 4200)
    expect(mesaje.length).toBeGreaterThanOrEqual(2)      // mesajul OCR, apoi mesajul salvării
    const idOcr = mesaje[0][1]
    expect(spyClear.mock.calls.some(c => c[0] === idOcr)).toBe(true)   // pe fb743146 temporizatorul mesajului OCR rămânea și ștergea avertizarea
  })

  // r7 (P1): răspunsul legării packing list-ului sosește DUPĂ ce omul a închis A și a deschis B → temporizatorul se crea după demontare și închidea B
  it('închis cât legarea packing list-ului aștepta răspunsul: la sosirea lui nu se mai programează nicio închidere (B rămâne deschis), părintele e anunțat', async () => {
    const raspuns = amana()
    pregateste({ updatePl: () => raspuns.p })
    const onClose = vi.fn(), onSuccess = vi.fn()
    const spyTimer = vi.spyOn(globalThis, 'setTimeout')
    const m = await monteaza(<ReceptieBucatiModal open proiectId={3} comandaFurnizorId={7} onClose={onClose} onSuccess={onSuccess} />)
    await receptioneazaCuPackingList(m)
    expect(m.text()).toContain('Se salvează…')         // INSERT făcut, legarea încă așteaptă
    expect(onSuccess).not.toHaveBeenCalled()
    await m.demonteaza()                                // omul a închis A (părintele a demontat modalul) și deschide B
    const inainte = spyTimer.mock.calls.length
    raspuns.res({ data: [], error: null })              // acum sosește răspunsul pentru A
    await dormi(50)
    expect(onSuccess).toHaveBeenCalledWith(1)           // recepția A există în bază: părintele reîncarcă
    expect(spyTimer.mock.calls.slice(inainte).filter(c => c[1] === 4000 || c[1] === 900)).toEqual([])   // niciun temporizator de închidere
    await dormi(1200)
    expect(onClose).not.toHaveBeenCalled()
  })
})
