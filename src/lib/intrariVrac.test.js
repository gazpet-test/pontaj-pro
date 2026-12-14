import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import {
  ziUtc, zileIntre, adunaZile, dataRo, inSutimi, lipsesteFactura, avizDinObservatii, dataFacturiiDinObservatii,
  observatiiCuAviz, observatiiLibere, gasesteDubluri, fereastraDubluri, textAvertizareDubluri, valideazaFactura,
  notaFactura, construiesteCompletare, aplicaCas, ordoneazaIntrari,
  CAMPURI_COMPLETARE, MESAJ_RAND_SCHIMBAT, intervalCantitateDubluri, filtruDubluriServer, cautaDubluri,
} from './intrariVrac.js'

// Așteptările sunt scrise de mână din cererea lui Răzvan (10.12.2026), nu calculate cu codul testat (L25).

describe('date pe zile (fără fus orar)', () => {
  it('validează zilele reale', () => {
    assert.equal(ziUtc('2026-02-30'), null)
    assert.equal(ziUtc('2026-13-01'), null)
    assert.equal(ziUtc('10.12.2026'), null)
    assert.notEqual(ziUtc('2028-02-29'), null)
  })
  it('numără zilele peste lună și an', () => {
    assert.equal(zileIntre('2026-12-30', '2027-01-02'), 3)
    assert.equal(zileIntre('2026-03-01', '2026-02-27'), -2)
    assert.equal(zileIntre('2026-03-29', '2026-03-30'), 1)   // schimbarea orei de vară nu contează
    assert.equal(zileIntre('x', '2026-01-01'), null)
    assert.equal(adunaZile('2026-12-30', 3), '2027-01-02')
    assert.equal(adunaZile('2026-03-02', -3), '2026-02-27')
    assert.equal(dataRo('2026-12-07'), '07.12.2026')
  })
})

describe('cantități în sutimi', () => {
  it('acceptă cel mult 2 zecimale, refuză restul', () => {
    assert.equal(inSutimi('8000'), 800000)
    assert.equal(inSutimi('7980.5'), 798050)
    assert.equal(inSutimi('0.01'), 1)
    assert.equal(inSutimi(8000), 800000)
    assert.equal(inSutimi('8000.005'), null)
    assert.equal(inSutimi('8.000,5'), null)
    assert.equal(inSutimi('-5'), null)
    assert.equal(inSutimi(''), null)
    assert.equal(inSutimi('1e3'), null)
  })
})

describe('factura lipsă și avizul din observații', () => {
  it('gol, null și spații = lipsește factura', () => {
    assert.equal(lipsesteFactura({ numar_factura: null }), true)
    assert.equal(lipsesteFactura({ numar_factura: '' }), true)
    assert.equal(lipsesteFactura({ numar_factura: '   ' }), true)
    assert.equal(lipsesteFactura({ numar_factura: 'OSC 1234' }), false)
  })
  it('rândul avizului se scrie primul și se citește înapoi', () => {
    assert.equal(observatiiCuAviz('  AV-778 ', ''), 'Aviz nr. AV-778')
    assert.equal(observatiiCuAviz('AV-778', 'livrat seara'), 'Aviz nr. AV-778\nlivrat seara')
    assert.equal(observatiiCuAviz('', '  '), null)
    assert.equal(observatiiCuAviz('', 'doar text'), 'doar text')
    assert.equal(observatiiCuAviz('A\nB', ''), 'Aviz nr. A B')
    assert.equal(avizDinObservatii('Aviz nr. AV-778\nlivrat seara'), 'AV-778')
    assert.equal(avizDinObservatii('livrat seara\r\nAviz nr. 12 / 2026'), '12 / 2026')
    assert.equal(avizDinObservatii('am pus aviz nr. 55 în dosar'), null)   // doar rândul marcat, nu un subșir
    assert.equal(avizDinObservatii(null), null)
  })
  it('data facturii și textul liber', () => {
    const obs = 'Aviz nr. AV-1\nlivrat seara\nFactură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 7.980 L (diferență −20 L)'
    assert.equal(dataFacturiiDinObservatii(obs), '2026-12-09')
    assert.equal(dataFacturiiDinObservatii('Factură completată: data 2026-12-09'), '2026-12-09')
    assert.equal(dataFacturiiDinObservatii('Factură completată: data 2026-02-30'), null)
    assert.equal(dataFacturiiDinObservatii('Factură completată: data 2026-12-091'), null)
    assert.equal(observatiiLibere(obs), 'livrat seara')
  })
})

describe('dublurile la „Înregistrează achiziția”', () => {
  const intrari = [
    { id: 1, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000 },
    { id: 2, rezervor_id: 2, data_achizitie: '2026-12-07', cantitate_litri: 8000 },   // alt rezervor
    { id: 3, rezervor_id: 1, data_achizitie: '2026-12-03', cantitate_litri: 8000 },   // 7 zile
    { id: 4, rezervor_id: 1, data_achizitie: '2026-12-09', cantitate_litri: 7900 },   // 1,25% față de 8000
    { id: 5, rezervor_id: 1, data_achizitie: '2026-12-13', cantitate_litri: 8080 },   // exact +1%, +3 zile
  ]
  it('același rezervor, ±3 zile, ±1%', () => {
    const d = gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 8000 })
    assert.deepEqual(d.map(x => x.id), [5, 1])   // 3 zile fiecare; la egalitate cea mai nouă întâi (id 4: −1,25% nu intră)
  })
  it('limitele: 4 zile și 1,01% nu mai sunt dubluri', () => {
    const d = gasesteDubluri([
      { id: 7, rezervor_id: 1, data_achizitie: '2026-12-06', cantitate_litri: 8000 },
      { id: 8, rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 8080.8 },
      { id: 9, rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 7920 },
    ], { rezervor_id: '1', data_achizitie: '2026-12-10', cantitate_litri: '8000' })
    assert.deepEqual(d.map(x => x.id), [9])
  })
  it('date sau cantități invalide nu dau nimic', () => {
    assert.deepEqual(gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '', cantitate_litri: 8000 }), [])
    assert.deepEqual(gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 0 }), [])
    assert.deepEqual(gasesteDubluri(intrari, { rezervor_id: 1, data_achizitie: '2026-12-06', cantitate_litri: 8000 }, { exceptId: 1 }).map(x => x.id), [3])
  })
  it('fereastra pe server și mesajul', () => {
    assert.deepEqual(fereastraDubluri('2027-01-01'), { de: '2026-12-29', pana: '2027-01-04' })
    assert.equal(fereastraDubluri('2027-02-30'), null)
    assert.equal(
      textAvertizareDubluri([{ data_achizitie: '2026-12-07', cantitate_litri: 8000 }]),
      'Pare aceeași livrare cu intrarea din 07.12.2026 (8.000 L). Dacă ai primit factura pentru ea, folosește „Completează factura” pe acel rând.')
    assert.match(textAvertizareDubluri([{ data_achizitie: '2026-12-07', cantitate_litri: 8000 }, { data_achizitie: '2026-12-08', cantitate_litri: 8000 }]), /Mai sunt 1 intrări/)
    assert.equal(textAvertizareDubluri([]), '')
  })
})

describe('„Completează factura”', () => {
  const intrare = { id: 41, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000, furnizor: null, numar_factura: null, observatii: 'Aviz nr. AV-1', cost_total: null, pret_per_litru: null }
  it('cantitate egală: fără diferență, fără avertizări', () => {
    const v = valideazaFactura({ numar: ' OSC 991 ', data: '2026-12-09', cantitate: '8000', cost: '' }, intrare, '2026-12-10')
    assert.deepEqual(v.erori, [])
    assert.deepEqual(v.avertizari, [])
    assert.equal(v.diferentaSutimi, 0)
    assert.deepEqual(v.valori, { numar: 'OSC 991', data: '2026-12-09', cantitate: 8000, cost: null })
  })
  it('cantitate diferită: diferența exactă, în sutimi', () => {
    const v = valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '7980.35', cost: '' }, { ...intrare, cantitate_litri: 8000.1 }, '2026-12-10')
    assert.equal(v.diferentaSutimi, -1975)   // 7980,35 − 8000,10 = −19,75 L
  })
  it('erori: număr gol, dată viitoare / invalidă, cantitate cu 3 zecimale, peste plafon, cost invalid', () => {
    assert.equal(valideazaFactura({ numar: '  ', data: '2026-12-09', cantitate: '8000' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-11', cantitate: '8000' }, intrare, '2026-12-10').erori[0], 'Data facturii nu poate fi în viitor.')
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-11-31', cantitate: '8000' }, intrare, '2026-12-10').erori[0], 'Alege data facturii.')
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '8000.123' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '50000.01' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '0' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X', data: '2026-12-09', cantitate: '8000', cost: '-1' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'A\nB', data: '2026-12-09', cantitate: '8000' }, intrare, '2026-12-10').erori.length, 1)
    assert.equal(valideazaFactura({ numar: 'X'.repeat(101), data: '2026-12-09', cantitate: '8000' }, intrare, '2026-12-10').erori.length, 1)
  })
  it('factura datată înaintea avizului = avertizare, nu eroare', () => {
    const v = valideazaFactura({ numar: 'X', data: '2026-12-05', cantitate: '8000' }, intrare, '2026-12-10')
    assert.deepEqual(v.erori, [])
    assert.deepEqual(v.avertizari, ['Data facturii (05.12.2026) e înaintea datei intrării (07.12.2026).'])
  })
  it('nota din observații păstrează cantitatea avizului când diferă', () => {
    assert.equal(notaFactura('2026-12-09', 8000, 8000), 'Factură completată: data 2026-12-09')
    assert.equal(notaFactura('2026-12-09', 8000, 7980), 'Factură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 7.980 L (diferență −20 L)')
    assert.equal(notaFactura('2026-12-09', 8000, 8012.5), 'Factură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 8.012,5 L (diferență +12,5 L)')
  })
  it('UPDATE pe același rând, cu CAS pe tot ce a citit', () => {
    const { patch, cas } = construiesteCompletare(intrare, { numar: 'OSC 991', data: '2026-12-09', cantitate: 7980, cost: 59850 }, 1)
    assert.deepEqual(patch, {
      numar_factura: 'OSC 991',
      cantitate_litri: 7980,
      observatii: 'Aviz nr. AV-1\nFactură completată: data 2026-12-09, cantitate aviz 8.000 L, facturată 7.980 L (diferență −20 L)',
      cost_total: 59850,
      pret_per_litru: 7.5,
    })
    assert.deepEqual(cas, {
      id: 41, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000, furnizor: null,
      numar_factura: null, cost_total: null, pret_per_litru: null, observatii: 'Aviz nr. AV-1',
    })
    assert.equal(dataFacturiiDinObservatii(patch.observatii), '2026-12-09')
    assert.equal(avizDinObservatii(patch.observatii), 'AV-1')
  })
  it('fără cost nou: costul existent rămâne, prețul pe litru se recalculează pe cantitatea nouă', () => {
    const { patch } = construiesteCompletare({ ...intrare, observatii: null, cost_total: 60000, numar_factura: '' }, { numar: 'F1', data: '2026-12-09', cantitate: 8000, cost: null })
    assert.deepEqual(patch, { numar_factura: 'F1', cantitate_litri: 8000, observatii: 'Factură completată: data 2026-12-09', pret_per_litru: 7.5 })
  })
  it('fără niciun cost: prețul pe litru nu se atinge', () => {
    const { patch, cas } = construiesteCompletare({ ...intrare, numar_factura: '' }, { numar: 'F1', data: '2026-12-09', cantitate: 8000, cost: null })
    assert.equal('pret_per_litru' in patch, false)
    assert.equal('cost_total' in patch, false)
    assert.equal(cas.numar_factura, '')
  })
  it('aplicaCas: null → is, restul → eq', () => {
    const apeluri = []
    const q = { is: (k, v) => (apeluri.push(['is', k, v]), q), eq: (k, v) => (apeluri.push(['eq', k, v]), q) }
    aplicaCas(q, { id: 41, numar_factura: null, observatii: 'a' })
    assert.deepEqual(apeluri, [['eq', 'id', 41], ['is', 'numar_factura', null], ['eq', 'observatii', 'a']])
  })
})

// ─── Runda 2 (NO-GO Jakarinos r1): CAS complet, rezervorul nu se mută, dublurile filtrate și paginate pe server ───

// Tabel fals în memorie: UPDATE … WHERE (eq / is) … RETURNING id, plus trigger-ul real de stoc
// (update_stoc_achizitie la UPDATE: stoc[NEW.rezervor_id] += NEW.cantitate − OLD.cantitate).
function tabelFals(randuri, stoc) {
  return {
    randuri, stoc,
    from(t) {
      assert.equal(t, 'logistica_achizitii_vrac')
      const tab = this
      return {
        update(patch) {
          const filtre = []
          const q = {
            eq: (k, v) => (filtre.push(r => r[k] != null && String(r[k]) === String(v)), q),
            is: (k, v) => (assert.equal(v, null), filtre.push(r => r[k] == null), q),
            select: () => {
              const atinse = tab.randuri.filter(r => filtre.every(f => f(r)))
              for (const r of atinse) {
                const vechi = { ...r }
                Object.assign(r, patch)
                tab.stoc[r.rezervor_id] = (tab.stoc[r.rezervor_id] || 0) - Number(vechi.cantitate_litri) + Number(r.cantitate_litri)
              }
              return Promise.resolve({ data: atinse.map(r => ({ id: r.id })), error: null, status: 200 })
            },
          }
          return q
        },
      }
    },
  }
}

async function completeaza(tab, intrareCitita, valori, rezervorId) {
  const { patch, cas } = construiesteCompletare(intrareCitita, valori, rezervorId)
  return aplicaCas(tab.from('logistica_achizitii_vrac').update(patch), cas).select('id')
}

describe('„Completează factura”: CAS pe toate câmpurile citite', () => {
  const citit = {
    id: 41, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000, furnizor: 'Petrom',
    numar_factura: null, cost_total: 60000, pret_per_litru: 7.5, observatii: 'Aviz nr. AV-1',
  }
  const valori = { numar: 'OSC 991', data: '2026-12-09', cantitate: 7980, cost: null }

  it('nicio schimbare concurentă: 1 rând, stocul corectat o singură dată cu −20 L', async () => {
    const tab = tabelFals([{ ...citit }], { 1: 10000, 2: 5000 })
    const r = await completeaza(tab, citit, valori, 1)
    assert.deepEqual(r.data, [{ id: 41 }])
    assert.deepEqual(tab.stoc, { 1: 9980, 2: 5000 })
    assert.equal(tab.randuri[0].pret_per_litru, 7.5188)   // 60000 / 7980, din costul citit
  })

  // Fiecare câmp citit, schimbat de altcineva între citire și salvare → 0 rânduri, nimic scris, stoc neatins
  const schimbari = {
    cost_total: 61000, pret_per_litru: 7.6, cantitate_litri: 8100, rezervor_id: 2, observatii: 'Aviz nr. AV-1\nalt text',
    numar_factura: 'F-ALTCINEVA', data_achizitie: '2026-12-08', furnizor: 'Lukoil',
  }
  for (const [camp, valoare] of Object.entries(schimbari)) {
    it(`${camp} schimbat între timp → 0 rânduri, rândul și stocul neatinse`, async () => {
      const peServer = { ...citit, [camp]: valoare }
      const tab = tabelFals([peServer], { 1: 10000, 2: 5000 })
      const r = await completeaza(tab, citit, valori, 1)
      assert.deepEqual(r.data, [])
      assert.deepEqual(tab.randuri[0], peServer)
      assert.deepEqual(tab.stoc, { 1: 10000, 2: 5000 })
    })
  }

  it('cost_total null citit: CAS cere IS NULL (un cost pus între timp oprește salvarea)', async () => {
    const cititFaraCost = { ...citit, cost_total: null, pret_per_litru: null }
    const tab = tabelFals([{ ...cititFaraCost, cost_total: 59000 }], { 1: 10000 })
    const r = await completeaza(tab, cititFaraCost, valori, 1)
    assert.deepEqual(r.data, [])
    assert.equal(tab.stoc[1], 10000)
  })

  it('coloană necitită = refuz (nu presupun NULL)', () => {
    const { cost_total, ...faraCost } = citit
    assert.throws(() => construiesteCompletare(faraCost, valori, 1), /Lipsește coloana cost_total/)
  })

  it('mesajul la 0 rânduri cere reîncărcarea', () => {
    assert.match(MESAJ_RAND_SCHIMBAT, /^Rândul s-a schimbat între timp, reîncarcă/)
  })
})

describe('„Completează factura”: rezervorul nu se mută', () => {
  const citit = {
    id: 41, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000, furnizor: null,
    numar_factura: null, cost_total: null, pret_per_litru: null, observatii: null,
  }
  it('patch-ul conține doar câmpurile permise, niciodată rezervor_id sau data_achizitie', () => {
    const { patch } = construiesteCompletare(citit, { numar: 'F', data: '2026-12-09', cantitate: 7990, cost: 60000, rezervor_id: 2, data_achizitie: '2026-12-01' }, 1)
    assert.deepEqual(Object.keys(patch).sort(), ['cantitate_litri', 'cost_total', 'numar_factura', 'observatii', 'pret_per_litru'])
    assert.equal('rezervor_id' in patch, false)
    assert.equal('data_achizitie' in patch, false)
    for (const k of Object.keys(patch)) assert.ok(CAMPURI_COMPLETARE.includes(k))
    assert.equal(CAMPURI_COMPLETARE.includes('rezervor_id'), false)
    assert.equal(Object.isFrozen(CAMPURI_COMPLETARE), true)
  })
  it('intrare a altui rezervor decât fereastra = refuz, nimic trimis', () => {
    assert.throws(() => construiesteCompletare(citit, { numar: 'F', data: '2026-12-09', cantitate: 8000, cost: null }, 2), /nu aparține acestui rezervor/)
    assert.doesNotThrow(() => construiesteCompletare(citit, { numar: 'F', data: '2026-12-09', cantitate: 8000, cost: null }, '1'))
  })
  it('după salvare: rândul rămâne pe rezervorul 1, doar stocul lui se corectează (rezervorul 2 neatins)', async () => {
    const tab = tabelFals([{ ...citit }], { 1: 10000, 2: 5000 })
    const r = await completeaza(tab, citit, { numar: 'F', data: '2026-12-09', cantitate: 8012.5, cost: null }, 1)
    assert.deepEqual(r.data, [{ id: 41 }])
    assert.equal(tab.randuri[0].rezervor_id, 1)
    assert.deepEqual(tab.stoc, { 1: 10012.5, 2: 5000 })
  })
})

// Client fals pentru citirea dublurilor: aplică filtrele pe server și plafonul max-rows (ca PostgREST),
// înregistrează filtrele primite.
function clientCitire(randuri, { maxRows = 1000, eroareLaPagina = null } = {}) {
  const jurnal = []
  let pagina = 0
  return {
    jurnal,
    from(t) {
      assert.equal(t, 'logistica_achizitii_vrac')
      const filtre = [], cerere = { filtre: [] }
      let lim = Infinity
      const q = {
        select: () => q,
        eq: (k, v) => (cerere.filtre.push(['eq', k, v]), filtre.push(r => String(r[k]) === String(v)), q),
        gte: (k, v) => (cerere.filtre.push(['gte', k, v]), filtre.push(r => k === 'cantitate_litri' ? Number(r[k]) >= Number(v) : r[k] >= v), q),
        lte: (k, v) => (cerere.filtre.push(['lte', k, v]), filtre.push(r => k === 'cantitate_litri' ? Number(r[k]) <= Number(v) : r[k] <= v), q),
        gt: (k, v) => (cerere.filtre.push(['gt', k, v]), filtre.push(r => r[k] > v), q),
        order: () => q,
        limit: n => (lim = n, q),
        then: (ok, ko) => {
          jurnal.push(cerere)
          pagina++
          if (eroareLaPagina === pagina) return Promise.resolve({ data: null, error: { message: 'timeout' } }).then(ok, ko)
          const data = randuri.filter(r => filtre.every(f => f(r))).sort((a, b) => a.id - b.id).slice(0, Math.min(lim, maxRows))
          return Promise.resolve({ data, error: null }).then(ok, ko)
        },
      }
      return q
    },
  }
}

describe('dublurile: filtrate pe server (rezervor, perioadă, cantitate) și paginate complet', () => {
  it('intervalul de cantitate ±1% în text zecimal, lărgit spre exterior la sutimi', () => {
    assert.deepEqual(intervalCantitateDubluri('8000'), { min: '7920.00', max: '8080.00' })
    assert.deepEqual(intervalCantitateDubluri('7980.35'), { min: '7900.54', max: '8060.16' })   // 7900,5465 ↓ · 8060,1535 ↑
    assert.deepEqual(intervalCantitateDubluri(0.5), { min: '0.49', max: '0.51' })   // 0,495 ↓ · 0,505 ↑
    assert.equal(intervalCantitateDubluri('0'), null)
    assert.equal(intervalCantitateDubluri('8000.123'), null)
    assert.equal(intervalCantitateDubluri(''), null)
  })

  it('filtrul de server are rezervorul, perioada și cantitatea', () => {
    assert.deepEqual(filtruDubluriServer({ rezervor_id: 3, data_achizitie: '2027-01-01', cantitate_litri: '8000' }),
      { rezervor_id: 3, de: '2026-12-29', pana: '2027-01-04', min: '7920.00', max: '8080.00' })
    assert.equal(filtruDubluriServer({ rezervor_id: 3, data_achizitie: '2027-02-30', cantitate_litri: '8000' }), null)
    assert.equal(filtruDubluriServer({ rezervor_id: null, data_achizitie: '2027-01-01', cantitate_litri: '8000' }), null)
  })

  it('o dublură aflată după plafonul de 1000 de rânduri e găsită (paginare keyset până la pagina goală)', async () => {
    // 2500 de rânduri care trec de toate filtrele de server + încă unul, cel mai apropiat ca dată, la final (id 2501);
    // o citire unică cu plafonul de 1000 l-ar rata.
    const randuri = []
    for (let id = 1; id <= 2500; id++) randuri.push({ id, rezervor_id: 1, data_achizitie: '2026-12-07', cantitate_litri: 8000, numar_factura: null })
    randuri.push({ id: 2501, rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 8000, numar_factura: null })
    const c = clientCitire(randuri)
    const d = await cautaDubluri(c, { rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: '8000' })
    assert.equal(d.length, 2501)
    assert.equal(d[0].id, 2501)
    assert.equal(c.jurnal.length, 4)   // 1000 + 1000 + 501 + pagina goală
    assert.deepEqual(c.jurnal[1].filtre.find(f => f[0] === 'gt'), ['gt', 'id', 1000])
  })

  it('fiecare pagină poartă toate filtrele de server; rândurile din afara lor nu se citesc', async () => {
    const randuri = [
      { id: 1, rezervor_id: 1, data_achizitie: '2026-12-09', cantitate_litri: 8000 },   // dublură
      { id: 2, rezervor_id: 2, data_achizitie: '2026-12-09', cantitate_litri: 8000 },   // alt rezervor
      { id: 3, rezervor_id: 1, data_achizitie: '2026-12-01', cantitate_litri: 8000 },   // în afara perioadei
      { id: 4, rezervor_id: 1, data_achizitie: '2026-12-09', cantitate_litri: 7919.99 },  // sub −1%
      { id: 5, rezervor_id: 1, data_achizitie: '2026-12-09', cantitate_litri: 8080.01 },  // peste +1%
      { id: 6, rezervor_id: 1, data_achizitie: '2026-12-13', cantitate_litri: 7920 },     // exact −1%, +3 zile
    ]
    const c = clientCitire(randuri)
    const d = await cautaDubluri(c, { rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 8000 }, { pas: 2 })
    assert.deepEqual(d.map(x => x.id), [1, 6])
    for (const cerere of c.jurnal) {
      for (const f of [['eq', 'rezervor_id', 1], ['gte', 'data_achizitie', '2026-12-07'], ['lte', 'data_achizitie', '2026-12-13'],
        ['gte', 'cantitate_litri', '7920.00'], ['lte', 'cantitate_litri', '8080.00']]) {
        assert.ok(cerere.filtre.some(x => x[0] === f[0] && x[1] === f[1] && x[2] === f[2]), `lipsește filtrul ${f.join(' ')}`)
      }
    }
  })

  it('eroarea de citire pe o pagină se aruncă (nu „nicio dublură”); datele invalide = eroare', async () => {
    const randuri = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, rezervor_id: 1, data_achizitie: '2026-12-09', cantitate_litri: 8000 }))
    await assert.rejects(cautaDubluri(clientCitire(randuri, { eroareLaPagina: 2 }), { rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: 8000 }, { pas: 2 }), { message: 'timeout' })
    await assert.rejects(cautaDubluri(clientCitire(randuri), { rezervor_id: 1, data_achizitie: '2026-12-10', cantitate_litri: '8000.001' }), /nu sunt valide/)
  })
})

describe('ordinea listei', () => {
  it('cele mai noi primele, apoi id desc', () => {
    const r = ordoneazaIntrari([
      { id: 1, data_achizitie: '2026-12-01' }, { id: 3, data_achizitie: '2026-12-07' }, { id: 2, data_achizitie: '2026-12-07' },
    ])
    assert.deepEqual(r.map(x => x.id), [3, 2, 1])
  })
})
