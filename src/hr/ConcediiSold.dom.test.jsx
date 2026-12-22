// Test de ecran (jsdom + react-dom) pentru HR > Concedii > „Sold zile CO” (20270310b, L24 review jak r3): componenta REALĂ, clientul
// Supabase FALS (rpc fn_hr_concediu_sold cu order / limit / gt / abortSignal; fiecare pagină răspunde abia când o eliberează testul).
// Se verifică faptul că o încărcare veche se OPREȘTE (nu mai cere pagini, cererea în zbor primește semnalul anulat) la demontare,
// la schimbarea anului și la „Reîncarcă”, nu doar că rezultatul ei e ignorat. Fără jsdom suita PICĂ explicit (domObligatoriu).
import React from 'react'
import { afterEach, it, expect, vi } from 'vitest'

const st = vi.hoisted(() => ({ cereri: [] }))
vi.mock('../lib/supabase.js', () => ({ supabase: {
  rpc: (f, args) => {
    if (f !== 'fn_hr_concediu_sold') throw new Error('RPC neașteptat ' + f)
    const c = { an: args.p_an, dupa: null, pas: null, signal: null, raspunde: null }
    const q = {
      order: () => q, limit: p => { c.pas = p; return q }, gt: (_k, v) => { c.dupa = v; return q },
      abortSignal: s => { c.signal = s; return q },
      then: (res, rej) => {
        st.cereri.push(c)
        return new Promise(r => { c.raspunde = r }).then(res, rej)
      },
    }
    return q
  },
} }))
import ConcediiSold from './ConcediiSold.jsx'
import { anCurentRo, PAS_SOLD } from './concediiSold.js'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'

const rand = (id, an) => ({ angajat_id: id, an, drept_zile: 21, zile_aprobate: 1, zile_in_curs: 0, zile_co_pontaj: 1, zile_co_fara_cerere: 0, zile_ramase: 20 })
// o pagină plină (PAS_SOLD rânduri) după `dupa`: bucla cere sigur pagina următoare
const pagina = (dupa, an) => Array.from({ length: PAS_SOLD }, (_, i) => rand((dupa || 0) + i + 1, an))
const ok = data => ({ data, error: null })

afterEach(() => { curataTot(); st.cereri = [] })

domObligatoriu('HR > Concedii > Sold zile CO: încărcarea veche se oprește (L24, jsdom + react-dom)', () => {
  it('demontare cu o pagină în zbor: semnalul e anulat, răspunsul sosit după nu duce la nicio cerere nouă', async () => {
    const an = anCurentRo()
    const u = await monteaza(<ConcediiSold employees={[]} />)
    await u.pana(() => st.cereri.length === 1)
    const c1 = st.cereri[0]
    expect([c1.an, c1.dupa, c1.pas, c1.signal?.aborted]).toEqual([an, null, PAS_SOLD, false])
    await u.demonteaza()
    expect(c1.signal.aborted).toBe(true)
    c1.raspunde(ok(pagina(null, an)))   // pagină plină: fără anulare, bucla ar cere a doua pagină
    await new Promise(r => setTimeout(r, 20))
    expect(st.cereri.length).toBe(1)
  })

  it('schimbarea anului în timpul încărcării: bucla anului vechi se oprește, se încarcă doar anul nou', async () => {
    const an = anCurentRo()
    const u = await monteaza(<ConcediiSold employees={[]} />)
    await u.pana(() => st.cereri.length === 1)
    const vechi = st.cereri[0]
    await u.scrie(u.camp('Anul'), String(an - 1))
    await u.pana(() => st.cereri.some(c => c.an === an - 1))
    expect(vechi.signal.aborted).toBe(true)
    vechi.raspunde(ok(pagina(null, an)))   // răspunsul vechi sosește după: nu mai pleacă nicio pagină pentru anul vechi
    const nou = st.cereri.find(c => c.an === an - 1)
    expect(nou.signal.aborted).toBe(false)
    nou.raspunde(ok([rand(7, an - 1)]))
    await u.pana(() => st.cereri.filter(c => c.an === an - 1).length === 2)
    st.cereri.filter(c => c.an === an - 1)[1].raspunde(ok([]))
    await u.pana(() => u.text().includes('1 angajați'))
    expect(st.cereri.filter(c => c.an === an).length).toBe(1)   // anul vechi: doar prima pagină, niciodată a doua
    expect(u.text()).toContain('#7')
  })

  it('„Reîncarcă” în timpul încărcării: cea veche se anulează și nu mai cere pagini; rămâne rezultatul celei noi', async () => {
    const an = anCurentRo()
    const u = await monteaza(<ConcediiSold employees={[{ id: 3, name: 'POPESCU ION' }]} />)
    await u.pana(() => st.cereri.length === 1)
    const vechi = st.cereri[0]
    vechi.raspunde(ok(pagina(null, an)))   // prima pagină a celei vechi sosește: bucla cere a doua
    await u.pana(() => st.cereri.length === 2)
    const vechi2 = st.cereri[1]
    expect(vechi2.dupa).toBe(PAS_SOLD)
    // butonul e dezactivat cât se încarcă; reîncărcarea vine din panou (reloadKey) ca după o schimbare de cereri
    await u.rerandeaza(<ConcediiSold employees={[{ id: 3, name: 'POPESCU ION' }]} reloadKey={1} />)
    await u.pana(() => st.cereri.length === 3)
    expect(vechi2.signal.aborted).toBe(true)
    vechi2.raspunde(ok(pagina(PAS_SOLD, an)))
    const nou = st.cereri[2]
    expect([nou.dupa, nou.signal.aborted]).toEqual([null, false])
    nou.raspunde(ok([rand(3, an)]))
    await u.pana(() => st.cereri.length === 4)
    st.cereri[3].raspunde(ok([]))
    await u.pana(() => u.text().includes('POPESCU ION'))
    expect(st.cereri.length).toBe(4)   // încărcarea veche nu a mai cerut pagina a treia
    expect(u.text()).toContain('1 angajați')
  })
})
