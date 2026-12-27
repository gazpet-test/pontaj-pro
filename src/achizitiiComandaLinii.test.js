import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { liniiFormularDinComanda, randuriLiniiDeSalvat, contextLegatura, motivDesprindere, mesajDesprindere } from './achizitiiComandaLinii.js'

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
  it('comanda mutată pe alt proiect: liniile din cerere se DESPRIND (comanda_linie_id null), cu lista lor și motivul', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    const ctx = contextLegatura(comanda, { proiect_id: '9', este_servicii: false })
    const { rows, desprinse } = randuriLiniiDeSalvat(f, 40, ctx)
    expect(rows.map(r => r.comanda_linie_id)).toEqual([null, null, null])
    expect(desprinse).toEqual([{ denumire: 'Țeavă', motiv: 'proiectul comenzii s-a schimbat' }, { denumire: 'Robinet', motiv: 'proiectul comenzii s-a schimbat' }])
    // și „fără proiect” contează ca schimbare; proiectul ca număr sau text e același proiect
    expect(randuriLiniiDeSalvat(f, 40, contextLegatura(comanda, { proiect_id: '' })).desprinse).toHaveLength(2)
    expect(randuriLiniiDeSalvat(f, 40, contextLegatura(comanda, { proiect_id: 5 })).desprinse).toEqual([])
    expect(randuriLiniiDeSalvat(f, 40, contextLegatura({ ...comanda, proiect_id: null }, { proiect_id: '' })).desprinse).toEqual([])
  })

  it('comanda devine de servicii (sau invers): legătura cu cererea de materiale se desprinde', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    const r = randuriLiniiDeSalvat(f, 40, contextLegatura(comanda, { proiect_id: '5', este_servicii: true }))
    expect(r.rows.map(x => x.comanda_linie_id)).toEqual([null, null, null])
    expect(r.desprinse.map(d => d.motiv)).toEqual(['comanda a devenit de servicii', 'comanda a devenit de servicii'])
    const r2 = randuriLiniiDeSalvat(f, 40, contextLegatura({ ...comanda, este_servicii: true }, { proiect_id: '5', este_servicii: false }))
    expect(r2.desprinse[0].motiv).toBe('comanda nu mai e de servicii')
  })

  it('țeava înlocuită cu transport pe aceeași linie: DOAR acea linie se desprinde; spațiile / majusculele nu contează', () => {
    const f = liniiFormularDinComanda(comanda.linii, cheie)
    const editate = [{ ...f[0], denumire: 'Transport țeavă', um: 'curse' }, { ...f[1], denumire: '  robinet ' }, f[2]]
    const { rows, desprinse } = randuriLiniiDeSalvat(editate, 40, contextLegatura(comanda, formNeschimbat))
    expect(rows.map(r => r.comanda_linie_id)).toEqual([null, 502, null])
    expect(desprinse).toEqual([{ denumire: 'Transport țeavă', motiv: 'materialul s-a schimbat' }])
    // UM-ul schimbat = alt material (m → buc nu e aceeași țeavă)
    expect(motivDesprindere({ ...f[0], um: 'buc' }, contextLegatura(comanda, formNeschimbat))).toBe('materialul s-a schimbat')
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
    const doua = mesajDesprindere([{ denumire: 'Țeavă', motiv: 'proiectul comenzii s-a schimbat' }, { denumire: 'Robinet', motiv: 'proiectul comenzii s-a schimbat' }])
    expect(doua).toMatch(/2 repere „Țeavă”, „Robinet” \(proiectul comenzii s-a schimbat\)/)
    expect(doua).toMatch(/reapar nerepartizate/)
  })

  it('ecranul folosește dus-întorsul (liniile formularului și rândurile de salvat), cere acordul omului la desprindere și o spune și după salvare', () => {
    const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
    const form = src.slice(src.indexOf('function ComandaFormModal'), src.indexOf('\nfunction ', src.indexOf('function ComandaFormModal') + 30))
    expect(form).toMatch(/useState\(\(\) => editMode && comanda\.linii\?\.length \? liniiFormularDinComanda\(comanda\.linii, uniq8\) : \[LINIE_GOALA\(\)\]\)/)
    // rândurile și lista desprinderilor se calculează ÎNAINTE de orice scriere, cu contextul comandă deschisă + formular
    expect(form).toMatch(/const \{ rows, desprinse \} = randuriLiniiDeSalvat\(deSalvat, comanda\?\.id \?\? null, contextLegatura\(comanda, form\)\)\n\s*const notaDesprindere = mesajDesprindere\(desprinse\)\n\s*if \(notaDesprindere && !window\.confirm\(/)
    expect(form.indexOf('const { rows, desprinse }')).toBeLessThan(form.indexOf('setSaving(true)'))
    expect(form).toMatch(/\.from\('comenzi_furnizor_linii'\)\.insert\(rows\.map\(r => \(\{ \.\.\.r, comanda_furnizor_id: comandaId \}\)\)\)/)
    expect(form).toMatch(/notaDesprindere \? ' ⚠️ ' \+ notaDesprindere : ''\), notaDesprindere \? 'warn' : 'success'\)/)
    expect(form).not.toMatch(/comanda_furnizor_id: comandaId,\n\s*denumire: l\.denumire\.trim\(\)/)
  })
})
