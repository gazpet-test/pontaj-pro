import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { liniiFormularDinComanda, randuriLiniiDeSalvat, contextLegatura, motivDesprindere, mesajDesprindere, refuzSalvareLegatura } from './achizitiiComandaLinii.js'

// Modelul potrivirii automate din bază (fn_cfl_automatch, BEFORE INSERT pe comenzi_furnizor_linii, schelet 20270110a): pe un rând cu
// comanda_linie_id NULL caută rândurile cererilor din proiectul COMENZII, cu LOWER(TRIM(denumire)) egală și aceeași cantitate; exact o potrivire → o leagă.
// E un model JS al predicatului SQL (nu PostgreSQL): arată dacă o legătură desprinsă din ecran poate fi refăcută de bază.
const automatch = (rand, proiectComanda, randuriCereri) => {
  if (rand.comanda_linie_id != null) return rand.comanda_linie_id
  if (proiectComanda == null) return null
  const c = randuriCereri.filter(x => x.proiect_id === proiectComanda && !['anulata', 'respinsa'].includes(x.status) && x.denumire.trim().toLowerCase() === rand.denumire.trim().toLowerCase() && x.cantitate === rand.cantitate)
  return c.length === 1 ? c[0].id : null
}
// rândurile cererilor din bază: 501 / 502 în proiectul 5 (cele legate de comanda de mai jos), 601 în proiectul 9 (aceeași țeavă, aceeași cantitate)
const randuriCereri = [
  { id: 501, proiect_id: 5, status: 'in_lucru', denumire: 'Țeavă', cantitate: 100 }, { id: 502, proiect_id: 5, status: 'in_lucru', denumire: 'Robinet', cantitate: 2 },
  { id: 601, proiect_id: 9, status: 'in_lucru', denumire: 'Țeavă', cantitate: 100 },
]

// review 26.12 r2 (P1, preexistent): un draft generat din cererea internă are comanda_linie_id pe linii; editarea prețului în formular
// rescria liniile FĂRĂ el → reperul reapărea „nerepartizat” în cerere și putea fi comandat a doua oară.
let n = 0
const cheie = () => 'k' + (++n)

const comanda = {
  id: 40, proiect_id: 5, este_servicii: false, linii: [
    { id: 2, comanda_furnizor_id: 40, comanda_linie_id: 502, denumire: 'Robinet', um: 'buc', cantitate: 2, pret_unitar: null, termen_livrare: null, observatii: null, display_order: 1 },
    { id: 1, comanda_furnizor_id: 40, comanda_linie_id: 501, denumire: 'Țeavă', um: 'm', cantitate: 100, pret_unitar: 12.5, termen_livrare: '2026-12-30', observatii: 'PE100', display_order: 0 },
    { id: 3, comanda_furnizor_id: 40, comanda_linie_id: null, denumire: 'Adaos manual', um: 'buc', cantitate: 1, pret_unitar: 5, termen_livrare: null, observatii: null, display_order: 2 },
  ],
}
// formularul neschimbat la antet (același proiect, aceleași materiale)
const formNeschimbat = { proiect_id: '5', este_servicii: false }

describe('liniile comenzii furnizor prin formular: legătura cu cererea internă se păstrează', () => {
  it('dus-întors: editez prețul reperului din cerere → rândul scris are același comanda_linie_id; rândul fără legătură rămâne null', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    expect(f.map(l => l.denumire)).toEqual(['Țeavă', 'Robinet', 'Adaos manual'])   // ordinea de afișare
    expect(f.map(l => l.comanda_linie_id)).toEqual([501, 502, null])
    expect(f[0]).toEqual({ _k: 'k1', comanda_linie_id: 501, _cerere: { denumire: 'Țeavă', um: 'm' }, denumire: 'Țeavă', um: 'm', cantitate: 100, pret_unitar: 12.5, termen_livrare: '2026-12-30', observatii: 'PE100' })
    expect(f[1].pret_unitar).toBe('')   // null din bază → câmp gol
    expect(f[2]._cerere).toBeNull()     // fără legătură → nimic de comparat
    // omul schimbă prețul primului reper și adaugă un rând nou (ca LINIE_GOALA / import Excel: fără comanda_linie_id)
    const editate = [{ ...f[0], pret_unitar: '13' }, f[1], f[2], { _k: 'k9', denumire: 'Nou', um: 'buc', cantitate: '4', pret_unitar: '', termen_livrare: '', observatii: '' }]
    const { rows, desprinse } = randuriLiniiDeSalvat(editate, 40, contextLegatura(comanda, formNeschimbat))
    expect(desprinse).toEqual([])
    expect(rows.map(r => r.comanda_linie_id)).toEqual([501, 502, null, null])
    expect(rows[0]).toEqual({ comanda_furnizor_id: 40, comanda_linie_id: 501, denumire: 'Țeavă', um: 'm', cantitate: 100, pret_unitar: 13, termen_livrare: '2026-12-30', observatii: 'PE100', display_order: 0 })
    expect(rows[3]).toEqual({ comanda_furnizor_id: 40, comanda_linie_id: null, denumire: 'Nou', um: 'buc', cantitate: 4, pret_unitar: null, termen_livrare: null, observatii: null, display_order: 3 })
    // nimic altceva din rândul bazei (id, comanda_furnizor_id vechi) nu trece prin formular
    expect(Object.keys(f[0]).sort()).toEqual(['_cerere', '_k', 'cantitate', 'comanda_linie_id', 'denumire', 'observatii', 'pret_unitar', 'termen_livrare', 'um'])
  })

  // review r3 (P1, regresie): mut draftul din proiectul A în B / înlocuiesc țeava cu un serviciu → PR-ul păstra legătura cu cererea lui A,
  // care apărea „repartizată” și putea ajunge „finalizată” fără materialul cerut. Main recalcula asocierea (automatch pe proiect + denumire).
  it('comanda mutată pe alt proiect: liniile din cerere se DESPRIND (comanda_linie_id null), cu lista lor și motivul; baza nu le mai poate lega de cererea veche', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    const ctx = contextLegatura(comanda, { proiect_id: '9', este_servicii: false })
    const { rows, desprinse } = randuriLiniiDeSalvat(f, 40, ctx)
    expect(rows.map(r => r.comanda_linie_id)).toEqual([null, null, null])
    expect(desprinse).toEqual([{ denumire: 'Țeavă', motiv: 'proiectul comenzii s-a schimbat' }, { denumire: 'Robinet', motiv: 'proiectul comenzii s-a schimbat' }])
    // după INSERT, potrivirea automată din bază caută DOAR în proiectul nou (9): țeava se leagă de cererea lui 9 (601, legitim — comanda o satisface pe ea),
    // robinetul rămâne nelegat; niciun rând nu se mai întoarce la 501 / 502 (cererea proiectului 5)
    expect(rows.map(r => automatch(r, 9, randuriCereri))).toEqual([601, null, null])
    // și „fără proiect” contează ca schimbare (baza nu potrivește nimic fără proiect); proiectul ca număr sau text e același proiect
    const faraProiect = randuriLiniiDeSalvat(f, 40, contextLegatura(comanda, { proiect_id: '' }))
    expect(faraProiect.desprinse).toHaveLength(2)
    expect(faraProiect.rows.map(r => automatch(r, null, randuriCereri))).toEqual([null, null, null])
    expect(randuriLiniiDeSalvat(f, 40, contextLegatura(comanda, { proiect_id: 5 })).desprinse).toEqual([])
    expect(randuriLiniiDeSalvat(f, 40, contextLegatura({ ...comanda, proiect_id: null }, { proiect_id: '' })).desprinse).toEqual([])
  })

  // jak r9 (P1): desprinderea din ecran la schimbarea felului comenzii ar fi refăcută imediat de potrivirea automată (același proiect, aceeași denumire,
  // aceeași cantitate) → salvarea se REFUZĂ cât timp comanda are linii legate; fără linii legate, felul se poate schimba liber
  it('comanda devine de servicii (sau invers) cu linii din cerere: salvarea e refuzată înainte de orice scriere; fără linii legate trece', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    const refuz = refuzSalvareLegatura(f, contextLegatura(comanda, { proiect_id: '5', este_servicii: true }))
    expect(refuz).toMatch(/repere din cererea internă \(„Țeavă”, „Robinet”\) și nu poate deveni de servicii/)
    expect(refuz).toMatch(/comandă nouă\. Nimic salvat\./)
    expect(refuzSalvareLegatura(f, contextLegatura({ ...comanda, este_servicii: true }, { proiect_id: '5', este_servicii: false }))).toMatch(/trece de la servicii la materiale/)
    // dovada că desprinderea n-ar fi ținut: rândul desprins (null) ar fi legat la loc de bază, de ACELAȘI rând de cerere
    const desprins = { ...randuriLiniiDeSalvat(f, 40, contextLegatura(comanda, formNeschimbat)).rows[0], comanda_linie_id: null }
    expect(automatch(desprins, 5, randuriCereri)).toBe(501)
    // felul neschimbat → fără refuz; felul schimbat, dar nicio linie legată (comandă manuală) → fără refuz
    expect(refuzSalvareLegatura(f, contextLegatura(comanda, formNeschimbat))).toBe('')
    expect(refuzSalvareLegatura([f[2]], contextLegatura(comanda, { proiect_id: '5', este_servicii: true }))).toBe('')
    expect(refuzSalvareLegatura([], contextLegatura(null, { este_servicii: true }))).toBe('')
  })

  it('țeava înlocuită cu transport pe aceeași linie: DOAR acea linie se desprinde (și baza nu o mai leagă); spațiile / majusculele nu contează', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    const editate = [{ ...f[0], denumire: 'Transport țeavă', um: 'curse' }, { ...f[1], denumire: '  robinet ' }, f[2]]
    const { rows, desprinse } = randuriLiniiDeSalvat(editate, 40, contextLegatura(comanda, formNeschimbat))
    expect(rows.map(r => r.comanda_linie_id)).toEqual([null, 502, null])
    expect(desprinse).toEqual([{ denumire: 'Transport țeavă', motiv: 'materialul s-a schimbat' }])
    expect(automatch(rows[0], 5, randuriCereri)).toBeNull()   // altă denumire → baza nu găsește rândul vechi
    // identitatea materialului (pentru desprindere) e denumirea, ca în potrivirea automată din bază: UM-ul schimbat singur nu desprinde…
    expect(motivDesprindere({ ...f[0], um: 'buc' }, contextLegatura(comanda, formNeschimbat))).toBe('')
    // …ci REFUZĂ salvarea (jak r10, P1): cererea cere 100 m, comanda ar livra 100 buc, baza ar reface legătura și cererea ar ajunge „finalizată” cu bucăți
    const refuzUm = refuzSalvareLegatura([{ ...f[0], um: 'buc' }, f[1], f[2]], contextLegatura(comanda, formNeschimbat))
    expect(refuzUm).toMatch(/UM-ul reperelor din cererea internă nu se schimbă în comandă: „Țeavă” \(cererea: m, scris: buc\)/)
    expect(refuzUm).toMatch(/comandă nouă pentru alt UM\. Nimic salvat\./)
    // UM-ul doar reformatat (spații / majuscule) e același UM; pe rândul fără legătură UM-ul se schimbă liber; o linie legată fără instantaneu = refuz
    expect(refuzSalvareLegatura([{ ...f[0], um: ' M ' }, f[1], { ...f[2], um: 'kg' }], contextLegatura(comanda, formNeschimbat))).toBe('')
    expect(refuzSalvareLegatura([{ comanda_linie_id: 7, denumire: 'X', um: 'buc' }], contextLegatura(comanda, formNeschimbat))).toMatch(/cererea: —, scris: buc/)
    // cantitatea / prețul / observațiile / termenul NU desprind
    expect(motivDesprindere({ ...f[0], cantitate: '50', pret_unitar: '99', observatii: 'alt STAS', termen_livrare: '2027-01-05' }, contextLegatura(comanda, formNeschimbat))).toBe('')
    // o linie cu legătură dar fără instantaneul materialului (nu vine din liniiFormularDinComanda) nu poate fi verificată → se desprinde
    expect(motivDesprindere({ comanda_linie_id: 7, denumire: 'X', um: 'buc' }, contextLegatura(comanda, formNeschimbat))).toBe('materialul s-a schimbat')
    // linie fără legătură: niciun motiv, oricare ar fi contextul
    expect(motivDesprindere(f[2], contextLegatura(comanda, { proiect_id: '9', este_servicii: true }))).toBe('')
  })

  it('comandă nouă (fără comanda deschisă): rândurile nu au legătură, nimic de desprins', () => {
    const linii = [{ _k: 'a', denumire: 'Nou', um: 'buc', cantitate: '4', pret_unitar: '', termen_livrare: '', observatii: '' }]
    const r = randuriLiniiDeSalvat(linii, null, contextLegatura(null, { proiect_id: '5', este_servicii: false }))
    expect(r).toEqual({ rows: [{ comanda_furnizor_id: null, comanda_linie_id: null, denumire: 'Nou', um: 'buc', cantitate: 4, pret_unitar: null, termen_livrare: null, observatii: null, display_order: 0 }], desprinse: [] })
  })

  it('mesajul pentru om: reperele și motivele, o dată fiecare motiv; gol când nu se desprinde nimic', () => {
    expect(mesajDesprindere([])).toBe('')
    expect(mesajDesprindere(undefined)).toBe('')
    const unu = mesajDesprindere([{ denumire: 'Țeavă', motiv: 'proiectul comenzii s-a schimbat' }])
    expect(unu).toMatch(/reperul „Țeavă” \(proiectul comenzii s-a schimbat\)/)
    expect(unu).toMatch(/reapare nerepartizat/)
    expect(unu).toMatch(/dacă proiectul nou are o cerere cu același reper și aceeași cantitate, comanda se leagă de ea/)   // ce face baza, spus omului
    const doua = mesajDesprindere([{ denumire: 'Țeavă', motiv: 'proiectul comenzii s-a schimbat' }, { denumire: 'Robinet', motiv: 'proiectul comenzii s-a schimbat' }])
    expect(doua).toMatch(/2 repere „Țeavă”, „Robinet” \(proiectul comenzii s-a schimbat\)/)
    expect(doua).toMatch(/reapar nerepartizate/)
  })

  it('ecranul folosește dus-întorsul (liniile formularului și rândurile de salvat), refuză schimbarea felului cu linii legate, cere acordul omului la desprindere și o spune și după salvare', () => {
    const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
    const form = src.slice(src.indexOf('function ComandaFormModal'), src.indexOf('\nfunction ', src.indexOf('function ComandaFormModal') + 30))
    expect(form).toMatch(/useState\(\(\) => editMode && comanda\.linii\?\.length \? liniiFormularDinComanda\(comanda\.linii, uniq8\) : \[LINIE_GOALA\(\)\]\)/)
    // refuzul (felul comenzii), rândurile și lista desprinderilor se calculează ÎNAINTE de orice scriere, cu contextul comandă deschisă + formular
    expect(form).toMatch(/const ctxLegatura = contextLegatura\(comanda, form\)\n\s*const refuz = refuzSalvareLegatura\(deSalvat, ctxLegatura\)\n\s*if \(refuz\) \{ showToast\(refuz, 'error'\); return \}\n\s*const \{ rows, desprinse \} = randuriLiniiDeSalvat\(deSalvat, comanda\?\.id \?\? null, ctxLegatura\)\n\s*const notaDesprindere = mesajDesprindere\(desprinse\)\n\s*if \(notaDesprindere && !window\.confirm\(/)
    expect(form.indexOf('const { rows, desprinse }')).toBeLessThan(form.indexOf('setSaving(true)'))
    expect(form).toMatch(/\.from\('comenzi_furnizor_linii'\)\.insert\(rows\.map\(r => \(\{ \.\.\.r, comanda_furnizor_id: comandaId \}\)\)\)/)
    expect(form).toMatch(/notaDesprindere \? ' ⚠️ ' \+ notaDesprindere : ''\), notaDesprindere \? 'warn' : 'success'\)/)
    expect(form).not.toMatch(/comanda_furnizor_id: comandaId,\n\s*denumire: l\.denumire\.trim\(\)/)
  })
})
