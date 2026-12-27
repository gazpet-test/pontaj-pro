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
        { id: 1, nume: 'Țeavă test', categorie: 'teava', um_implicit: 'buc', are_serie: true, are_lungime: true, activ: true },
        { id: 2, nume: 'Flanșă test', categorie: 'flansa', um_implicit: 'buc', are_serie: false, are_lungime: false, activ: true },
        { id: 3, nume: 'Curbă test', categorie: 'fiting', um_implicit: 'buc', are_serie: true, are_lungime: false, activ: true },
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
