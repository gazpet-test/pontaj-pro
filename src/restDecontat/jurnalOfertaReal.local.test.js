// Test LOCAL (nu în CI): cititoarele pe fișiere REALE, din căi date prin variabile de mediu. Fără variabile suita e SĂRITĂ vizibil.
// Nicio valoare din fișiere nu ajunge în ieșire sau în repo: se afișează doar numărători. Așteptările vin din surse INDEPENDENTE (L25),
// date tot prin variabile (ex. totalul general al ofertei din nota chat-ului, numărul de rânduri legate din calculul lui în Python).
//   JO_OFERTA_DIR            folderul cu .xls-urile ofertei (un fișier pe deviz)
//   JO_TOTAL_GENERAL         (opțional) suma „TOTAL GENERAL DEVIZ” așteptată, în lei, cu punct zecimal
//   JO_JURNAL                (opțional) fișierul .xlsx al jurnalului
//   JO_AZI                   (opțional) ziua de azi AAAA-LL-ZZ (implicit data raportului din fișier)
//   JO_MIN_LEGATE            (opțional) numărul minim de rânduri de jurnal legate (poziție + cod / cantitate)
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { parseOfertaDoclib } from './ofertaDoclib.js'
import { parseJurnalSantier } from './jurnalSantier.js'
import { legaJurnalOferta, comparaLaData } from './jurnalOferta.js'

const DIR = process.env.JO_OFERTA_DIR
const activ = Boolean(DIR && fs.existsSync(DIR))
const MOTIV = 'SĂRIT: JO_OFERTA_DIR lipsește sau nu există (test local pe fișiere reale, nu în CI)'
if (!activ) console.warn(`[jurnalOfertaReal.local.test] ${MOTIV}`)
const local = activ ? describe : describe.skip
const fisier = cale => { const b = fs.readFileSync(cale); return { name: path.basename(cale), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) } }

local(activ ? 'ofertă + jurnal reale (local)' : `ofertă + jurnal reale (local) — ${MOTIV}`, () => {
  it('oferta: fiecare deviz citit complet (reconciliat); totalul general = sursa independentă', async () => {
    const oferte = []
    for (const f of fs.readdirSync(DIR).filter(x => /\.xls$/i.test(x)).sort()) oferte.push(await parseOfertaDoclib(fisier(path.join(DIR, f))))
    const necomplete = oferte.filter(o => !o.complet)
    console.log(JSON.stringify({ devize: oferte.length, articole: oferte.reduce((s, o) => s + o.articole.length, 0), necomplete: necomplete.map(o => [o.deviz_cod, o.probleme.length]) }))
    expect(oferte.length).toBeGreaterThan(0)
    expect(necomplete.map(o => o.deviz_cod)).toEqual([])
    if (process.env.JO_TOTAL_GENERAL) expect(Math.round(oferte.reduce((s, o) => s + o.control.total_general, 0) * 100) / 100).toBe(Number(process.env.JO_TOTAL_GENERAL))
    if (!process.env.JO_JURNAL) return
    const j = await parseJurnalSantier(fisier(process.env.JO_JURNAL), { azi: process.env.JO_AZI || null })
    const l = legaJurnalOferta(j, oferte)
    const c = comparaLaData({ oferte, legare: l, situatii: [], data: j.numaratori.ultima_zi_cu_cantitate || j.antet.data_raportului })
    console.log(JSON.stringify({ jurnal: { ...j.numaratori, complet: j.complet, ms: j.durata_totala_ms }, legare: l.rezumat, stadii_de_verificat: l.stadii.filter(s => s.motiv).length, liste: Object.fromEntries(Object.entries(c.liste).map(([k, v]) => [k, v.length])) }))
    expect(j.numaratori.reconciliere).toBe(true)
    if (process.env.JO_MIN_LEGATE) expect(l.rezumat.pozitie + l.rezumat.cod_cantitate).toBeGreaterThanOrEqual(Number(process.env.JO_MIN_LEGATE))
  }, 120000)
})
