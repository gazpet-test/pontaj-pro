// Server FALS pentru fn_executie_plan_citeste / fn_executie_plan_salveaza_lot (contractul: docs/executie/ECHIPE_BD.md), doar pentru teste.
// Scris INDEPENDENT de echipePlanLogica.js (nu folosește aplicaDiferente / diferente): ține săptămânile salvate ca rânduri (echipe cu id numeric,
// alocări pe zi cu echipa_id / echipa_baza_id) și aplică diferențele direct, cu refuzurile din contract (nimic scris la refuz).
// `comportament` = o coadă, câte un element pe apelul de salvare: { refuz: 'PLAN_OCUPAT' } | { inainte: s => … } (altcineva salvează înainte) |
//   { pierdut: true } (COMMIT făcut, răspunsul se pierde pe drum) | { timp: true } (nu răspunde deloc; nimic scris) | { timpDupaCommit: true }.
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v)
const clona = v => JSON.parse(JSON.stringify(v))
const adauga = (z, n) => { const d = new Date(z + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const canonic = n => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const STATUS = { PT400: 400, PT409: 409, PT422: 422, 42501: 403 }
const SQLSTATE = {
  PLAN_FARA_DREPT: '42501', PLAN_VERSIUNE: 'PT409', PLAN_OCUPAT: 'PT409', PLAN_CHEIE_ALT_CONTINUT: 'PT409', PLAN_DIFERENTA_INVALIDA: 'PT409',
  PLAN_ZI_TRECUTA: 'PT422', PLAN_SAPTAMANA_TRECUTA: 'PT422', PLAN_NUME_DUBLU: 'PT422', PLAN_DIZOLVARE_INCOMPLETA: 'PT422', PLAN_CERERE_INVALIDA: 'PT400',
}
class Refuz extends Error { constructor(hint, details = null) { super('refuz ' + hint); this.hint = hint; this.details = details } }
const eroare = (hint, details = null) => ({ data: null, status: STATUS[SQLSTATE[hint]] || 400,
  error: { code: SQLSTATE[hint] || 'PT400', hint, message: 'Mesaj sintetic de refuz (' + hint + ').', details: details == null ? null : JSON.stringify(details) } })

export function serverFals({ azi = '2027-03-24', proiectId = 7, poateScrie = true, saptamani = {}, autor = 'uid-sintetic' } = {}) {
  const s = { azi, poateScrie, saptamani: clona(saptamani), apeluriCitire: [], apeluriSalvare: [], comportament: [], ops: new Map(), idEchipa: 1000, idSapt: 500, citireEroare: null, ceas: 0 }
  for (const w of Object.values(s.saptamani)) { w.saptamana_id ??= ++s.idSapt; w.modificat_la ??= '2027-03-20T08:00:00Z'; w.modificat_de ??= autor }
  const sursaPentru = luni => { const l = Object.keys(s.saptamani).filter(x => x < luni).sort().pop(); return l ? { luni: l, w: s.saptamani[l] } : null }
  // starea pentru ecran: săptămâna salvată sau preluată din duminica ultimei săptămâni salvate (componenta de bază, aceeași în cele 7 zile)
  const stare = luni => {
    const w = s.saptamani[luni]
    if (w) {
      // `zile` = sarcinile fixate pe zilele trecute (§4.1), `prima_zi` = prima zi a echipei (echipele create la mijlocul săptămânii încep atunci)
      return { proiect_id: proiectId, luni, saptamana_id: w.saptamana_id, versiune: w.versiune, modificat_la: w.modificat_la, preluat_din: w.preluat_din ?? null, sursa: null,
        echipe: w.echipe.map((e, i) => ({ id: e.id, nume: e.nume, sarcina: e.sarcina ?? null, ordine: i, prima_zi: e.prima_zi ?? luni, completa: !!e.completa, completa_de: null, completa_de_nume: null, completa_la: null,
          zile: clona(e.zile || []).sort((a, b) => (a.data < b.data ? -1 : 1)) })),
        alocari: clona(w.alocari).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.ordine - b.ordine)) }
    }
    const src = sursaPentru(luni)
    if (!src) return { proiect_id: proiectId, luni, saptamana_id: null, versiune: 0, modificat_la: null, preluat_din: null, sursa: null, echipe: [], alocari: [] }
    const dum = adauga(src.luni, 6)
    const baza = src.w.alocari.filter(a => a.data === dum && a.echipa_baza_id != null)
    const alocari = []
    for (let k = 0; k < 7; k++) for (const a of baza) alocari.push({ data: adauga(luni, k), ...(a.employee_id != null ? { employee_id: a.employee_id } : { active_id: a.active_id }), ordine: a.ordine, echipa_id: a.echipa_baza_id, echipa_baza_id: a.echipa_baza_id })
    return { proiect_id: proiectId, luni, saptamana_id: null, versiune: 0, modificat_la: null, preluat_din: dum, sursa: { zi: dum, versiune: src.w.versiune },
      echipe: src.w.echipe.map((e, i) => ({ id: e.id, nume: e.nume, sarcina: e.sarcina ?? null, ordine: i, prima_zi: luni, completa: false, completa_de: null, completa_de_nume: null, completa_la: null, zile: [] })),
      alocari: alocari.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.ordine - b.ordine)) }
  }
  const raspuns = luni => ({ ok: true, azi: s.azi, poate_scrie: s.poateScrie, stare: stare(luni), disponibilitate: [], pontaj: { stare: 'fara_santier' }, alimentari: { stare: 'fara_santier' } })
  const cheieRes = a => (a.employee_id != null ? 'o:' + a.employee_id : 'a:' + a.active_id)
  const cheieMut = c => (c.startsWith('o:') ? c : 'a:' + c.slice(2))

  // aplicarea (pe o copie; un refuz = nimic scris)
  function aplica(c) {
    const luni = c.luni
    if (adauga(luni, 6) < s.azi) throw new Refuz('PLAN_SAPTAMANA_TRECUTA', { azi: s.azi })
    const exista = s.saptamani[luni]
    const cur = exista ? exista.versiune : 0
    if (cur !== c.versiune) throw new Refuz('PLAN_VERSIUNE', { versiune_curenta: cur, versiune_trimisa: c.versiune })
    let w, harta = {}, preluate = {}, mat = false
    if (exista) { w = clona(exista); for (const e of w.echipe) harta[String(e.id)] = e.id }
    else {
      mat = true
      const st = stare(luni)
      if (JSON.stringify(canon(st.sursa)) !== JSON.stringify(canon(c.sursa))) throw new Refuz('PLAN_VERSIUNE', { sursa_curenta: st.sursa, sursa_trimisa: c.sursa })
      w = { saptamana_id: ++s.idSapt, versiune: 0, preluat_din: st.preluat_din, echipe: [], alocari: [] }
      for (const e of st.echipe) { const id = ++s.idEchipa; harta[String(e.id)] = id; preluate[String(e.id)] = id; w.echipe.push({ id, nume: e.nume, sarcina: e.sarcina, completa: false }) }
      w.alocari = st.alocari.map(a => ({ ...a, echipa_id: a.echipa_id == null ? null : harta[String(a.echipa_id)], echipa_baza_id: a.echipa_baza_id == null ? null : harta[String(a.echipa_baza_id)] }))
    }
    const d = c.diferente
    const echipa = id => { const n = harta[id]; const e = n == null ? null : w.echipe.find(x => x.id === n); if (!e) throw new Refuz('PLAN_DIFERENTA_INVALIDA'); return e }
    const initialBifa = new Map(w.echipe.map(e => [e.id, !!e.completa]))
    const dizolvate = new Set(d.echipeDizolvate.map(x => echipa(x.id).id))
    for (const r of d.redenumite) { const e = echipa(r.id); if (e.nume !== r.de) throw new Refuz('PLAN_DIFERENTA_INVALIDA'); e.nume = r.la }
    for (const r of d.sarcini) {
      const e = echipa(r.id)
      if (JSON.stringify(e.sarcina ?? null) !== JSON.stringify(r.de)) throw new Refuz('PLAN_DIFERENTA_INVALIDA')
      // §4.3: sarcina veche se fixează pe zilele TRECUTE ale echipei (de la prima ei zi, fără sarcină fixată deja), apoi sarcina săptămânii
      e.zile ||= []
      for (let k = 0; k < 7; k++) { const z = adauga(luni, k); if (z < s.azi && z >= (e.prima_zi ?? luni) && !e.zile.some(x => x.data === z)) e.zile.push({ data: z, sarcina: e.sarcina ?? null }) }
      e.sarcina = r.la
    }
    const noi = {}
    const primaNoua = luni > s.azi ? luni : s.azi   // echipa nouă începe azi (sau luni, într-o săptămână viitoare)
    for (const n of d.echipeNoi) { const id = ++s.idEchipa; harta[n.id] = id; noi[n.id] = id; initialBifa.set(id, false); w.echipe.push({ id, nume: n.nume, sarcina: n.sarcina, completa: false, prima_zi: primaNoua, zile: [] }) }
    const schimbate = new Set([...d.redenumite.map(r => r.id), ...d.sarcini.map(r => r.id)])
    for (const m of d.mutari) if (m.de !== m.la) { if (m.de !== null) schimbate.add(m.de); if (m.la !== null) schimbate.add(m.la) }
    for (const id of schimbate) { const n = harta[id]; const e = w.echipe.find(x => x.id === n); if (e) e.completa = false }
    for (const b of d.complete) { const e = echipa(b.id); if (initialBifa.get(e.id) !== b.de) throw new Refuz('PLAN_DIFERENTA_INVALIDA'); e.completa = b.la }
    const ordineRes = new Map(w.alocari.map(a => [cheieRes(a), a.ordine]))
    let maxOrd = Math.max(-1, ...w.alocari.map(a => a.ordine))
    const tinta = v => { if (v === null) return null; const n = harta[v]; if (n == null || dizolvate.has(n)) throw new Refuz('PLAN_DIFERENTA_INVALIDA'); return n }
    let nMut = 0
    for (const m of d.mutari) {
      if (m.zi < s.azi) throw new Refuz('PLAN_ZI_TRECUTA', { azi: s.azi })
      const k = cheieMut(m.cheie)
      const i = w.alocari.findIndex(a => a.data === m.zi && cheieRes(a) === k)
      const a = i >= 0 ? w.alocari[i] : null
      const vede = a?.echipa_id == null ? null : String(a.echipa_id), baza = a?.echipa_baza_id == null ? null : String(a.echipa_baza_id)
      const deV = m.de === null ? null : String(harta[m.de] ?? 'x' + m.de), deB = m.deBaza === null ? null : String(harta[m.deBaza] ?? 'x' + m.deBaza)
      if (vede !== deV || baza !== deB) throw new Refuz('PLAN_DIFERENTA_INVALIDA')
      const la = tinta(m.la), laB = tinta(m.laBaza)
      if (la === null && laB === null) { if (i >= 0) w.alocari.splice(i, 1) }
      else if (a) { a.echipa_id = la; a.echipa_baza_id = laB }
      else {
        if (!ordineRes.has(k)) ordineRes.set(k, ++maxOrd)
        const id = Number(m.cheie.slice(2))
        w.alocari.push({ data: m.zi, ...(m.cheie.startsWith('o:') ? { employee_id: id } : { active_id: id }), ordine: ordineRes.get(k), echipa_id: la, echipa_baza_id: laB })
      }
      nMut++
    }
    for (const n of dizolvate) if (w.alocari.some(a => a.echipa_id === n || a.echipa_baza_id === n)) throw new Refuz('PLAN_DIZOLVARE_INCOMPLETA')
    w.echipe = w.echipe.filter(e => !dizolvate.has(e.id))
    const vazute = new Set()
    for (const e of w.echipe) { const k = canonic(e.nume); if (vazute.has(k)) throw new Refuz('PLAN_NUME_DUBLU', { nume: e.nume }); vazute.add(k) }
    const schimbat = mat || nMut || d.echipeNoi.length || d.echipeDizolvate.length || d.redenumite.length || d.sarcini.length || d.complete.length
    if (schimbat) { w.versiune += 1; w.modificat_la = `2027-03-24T09:${String(10 + (++s.ceas)).padStart(2, '0')}:00Z`; w.modificat_de = autor }
    s.saptamani[luni] = w
    return { ok: true, deja: false, proiect_id: proiectId, luni, saptamana_id: w.saptamana_id, versiune: w.versiune, echipe_noi: noi, echipe_preluate: preluate,
      preluat_din: mat ? w.preluat_din : null, modificari: { materializata: mat, mutari: nMut } }
  }

  s.citeste = args => {
    s.apeluriCitire.push(clona(args))
    if (s.citireEroare) return Promise.resolve(s.citireEroare)
    if (!s.poateCiti && s.poateCiti !== undefined) return Promise.resolve(eroare('PLAN_FARA_DREPT'))
    return Promise.resolve({ data: raspuns(args.p_luni), error: null, status: 200 })
  }
  s.salveaza = args => {
    const c = clona(args.p_cerere)
    s.apeluriSalvare.push(c)
    const h = s.comportament.shift() || {}
    if (h.inainte) h.inainte(s)
    if (h.refuz) return Promise.resolve(eroare(h.refuz))
    if (h.timp) return new Promise(() => {})   // nu răspunde niciodată; nimic scris
    if (!s.poateScrie) return Promise.resolve(eroare('PLAN_FARA_DREPT'))
    const am = JSON.stringify(canon(c))
    const op = s.ops.get(c.cheie)
    if (op) return Promise.resolve(op.am !== am ? eroare('PLAN_CHEIE_ALT_CONTINUT') : { data: { ...op.rez, deja: true, ...raspuns(c.luni) }, error: null, status: 200 })
    let rez
    try { rez = aplica(c) } catch (e) { if (e instanceof Refuz) return Promise.resolve(eroare(e.hint, e.details)); throw e }
    s.ops.set(c.cheie, { am, rez })
    if (h.pierdut) return Promise.resolve({ data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }, status: 0 })
    if (h.timpDupaCommit) return new Promise(() => {})
    return Promise.resolve({ data: { ...rez, ...raspuns(c.luni) }, error: null, status: 200 })
  }
  s.salveazaAltcineva = (luni, fn) => {   // altcineva salvează săptămâna (direct în „baza de date” falsă): versiunea crește
    const w = s.saptamani[luni]; fn(w); w.versiune += 1; w.modificat_la = '2027-03-24T08:55:00Z'; w.modificat_de = 'uid-alt'
  }
  return s
}
