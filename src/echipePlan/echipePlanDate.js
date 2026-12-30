// echipePlanDate.js — CITIRILE filei „👥 Echipe” (doar SELECT; în PR 1 nu există nicio scriere). Clientul se dă ca parametru (testele: client fals).
// Refolosește citirile și regulile existente:
//   • toate / toateIn (instruiriApi.js): keyset pe id până la pagina goală, `.in()` pe bucăți — plafonul de 1000 de rânduri nu trunchiază tăcut (L23);
//   • activa / detalii (utilajeMpApi.js): utilajul e pe șantier într-o zi = alocare aprobată în perioadă, nefinalizată până atunci; eticheta + starea + tipul;
//   • v_declaratie_tehnica_status: ITP / revizie (aceeași sursă ca declarația tehnică din Logistică);
//   • hr_cereri_concediu: cererile de concediu (RLS: doar HR / owner le văd — alt cont = „neverificat”, nu „fără concediu”);
//   • hr_autorizatii + hr_autorizatii_tipuri (categoria „sudura”): autorizațiile de sudor, judecate cu stareAutorizatie() din CTC.
// Eroare la citirile de bază (proiect, alocări, angajați, utilaje) = EXCEPȚIE (ecranul arată eroarea, nu o listă goală, L18).
// Eroare la o citire de verificare (concedii, ITP, autorizații, dubluri pe alte proiecte) = categoria aceea „neverificat”, vizibil.
import { toate, toateIn, unice, ok } from '../instruiriZilnice/instruiriApi.js'
import { activa, detalii } from '../instruiriZilnice/utilajeMpApi.js'
import { creeazaPlan, zileSaptamana, adaugaZile, cheieOm, cheieActiv, tipResursaDinCategorie, eSudor } from './echipePlanLogica.js'

// ordinea echipelor din alocările existente (aceeași listă ca în TabSantiere), apoi alfabetic
const ORDINE_ECHIPE = ['Echipa 1', 'Echipa 2', 'Echipa 3', 'Echipa 4', 'Echipa 5', 'Echipa 6', 'Echipa 4 Izolat', 'Paza / Mecanic / Sofer', 'TESA']
const curat = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const mesaj = e => curat(e?.message || e) || 'eroare necunoscută'

// `.in()` pe o vedere fără coloană id (un rând pe valoare): bucăți de 100, sub plafonul serverului; mai multe rânduri decât valori = eroare
async function inBucatiUnRandPeValoare(qb, valori, bucata = 100) {
  const rez = []
  for (let i = 0; i < valori.length; i += bucata) {
    const lot = valori.slice(i, i + bucata)
    const rows = ok(await qb(lot))
    if (!Array.isArray(rows) || rows.length > lot.length) throw new Error('răspuns neașteptat (mai multe rânduri decât utilaje)')
    rez.push(...rows)
  }
  return rez
}
async function verificare(fn) {
  try { return { stare: 'ok', date: await fn() } } catch (e) { return { stare: 'eroare', motiv: mesaj(e) } }
}

// Planul unei săptămâni din datele proiectului + contextul avertismentelor. `esteOwner` decide doar dacă se ÎNCEARCĂ citirile HR (concedii,
// autorizații): RLS-ul le filtrează pentru alte conturi fără eroare, deci un rezultat gol nu ar dovedi nimic → „neverificat”.
export async function incarcaPlanProiect(client, { proiectId, luni, esteOwner = false, doarPlan = false }) {
  const pid = Number(proiectId)
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('proiect invalid')
  const zile = zileSaptamana(luni), dum = zile[6]
  const proiect = ok(await client.from('executie_proiecte').select('id,cod_intern,nume,site_id').eq('id', pid).maybeSingle())
  if (!proiect) throw new Error('Proiectul nu există sau contul nu îl poate vedea')

  // ── oamenii: alocările pe proiect care ating săptămâna ──
  const alocP = await toate(() => client.from('executie_alocari_personal').select('id,employee_id,echipa,meserie,data_start,data_end')
    .eq('proiect_id', pid).lte('data_start', dum).gte('data_end', luni))
  const empIds = unice(alocP.map(a => Number(a.employee_id))).sort((a, b) => a - b)
  const angRows = empIds.length ? await toateIn(l => client.from('employees').select('id,name,functie').in('id', l), empIds) : []
  const ang = new Map(angRows.map(a => [Number(a.id), a]))
  // ── utilajele / mașinile: alocate (aprobat) pe șantierul proiectului în cel puțin o zi a săptămânii ──
  const alocU = proiect.site_id ? await toate(() => client.from('logistica_alocari').select('id,active_id,site_id,data_start,data_end,data_finalizare')
    .eq('site_id', proiect.site_id).eq('status', 'aprobata').lte('data_start', dum).or(`data_end.is.null,data_end.gte.${luni}`)) : []
  const alocUZi = alocU.filter(a => zile.some(z => activa(a, z)))
  const det = await detalii(client, unice(alocUZi.map(a => Number(a.active_id))).sort((a, b) => a - b))

  const resurse = [], alocare = {}, prezenta = {}, dubluriImport = {}, echipeNume = new Set()
  for (const id of empIds) {
    const e = ang.get(id)
    const ale = alocP.filter(a => Number(a.employee_id) === id).sort((x, y) => x.id - y.id)
    const meserie = ale.map(a => a.meserie).find(Boolean) || ''
    const c = cheieOm(id)
    resurse.push({ cheie: c, eticheta: curat(e?.name) || `angajat #${id}`, functie: curat(e?.functie), meserie })
    const v = [], p = [], d = []
    for (const z of zile) {
      const act = ale.filter(a => a.data_start <= z && z <= a.data_end)
      const nume = [...new Set(act.map(a => curat(a.echipa)).filter(Boolean))]
      p.push(act.length > 0); v.push(nume[0] || null); d.push(nume.length > 1 ? nume : [])
      nume.forEach(n => echipeNume.add(n))
    }
    alocare[c] = v; prezenta[c] = p
    if (d.some(x => x.length)) dubluriImport[c] = d
  }
  const activeVazute = []
  for (const [id, a] of [...det.entries()].sort((x, y) => x[0] - y[0])) {
    if (a.vandut) continue
    const tip = tipResursaDinCategorie(a.tip)
    const c = cheieActiv(id, tip)
    resurse.push({ cheie: c, eticheta: a.eticheta, detaliu: a.tip || '' })
    alocare[c] = zile.map(() => null)
    prezenta[c] = zile.map(z => alocUZi.some(x => Number(x.active_id) === id && activa(x, z)))
    activeVazute.push({ id, cheie: c, stare: a.stare })
  }
  const nume = [...echipeNume].sort((a, b) => {
    const ia = ORDINE_ECHIPE.indexOf(a), ib = ORDINE_ECHIPE.indexOf(b)
    return (ia < 0 ? 1e3 : ia) - (ib < 0 ? 1e3 : ib) || a.localeCompare(b, 'ro')
  })
  const echipe = nume.map(n => ({ id: 'd:' + n, nume: n }))
  for (const c of Object.keys(alocare)) alocare[c] = alocare[c].map(n => (n ? 'd:' + n : null))
  const { plan, corectii } = creeazaPlan({ saptamana: luni, resurse, echipe, alocare })
  if (doarPlan) return { proiect, plan, ctx: null, corectii }

  // ── verificările (fiecare poate eșua separat → „neverificat”) ──
  const ctx = { prezenta, dubluriImport, externe: {} }
  const adaugaExtern = (c, i, text) => { const x = (ctx.externe[c] ||= zile.map(() => [])); if (!x[i].includes(text)) x[i].push(text) }

  const [rExtOm, rExtUt, rStatus, rCo, rAut] = await Promise.all([
    // același om, ALT proiect, aceeași zi (regula din v_executie_alocari_conflicte, citită direct ca să fie completă pe keyset)
    verificare(async () => {
      if (!empIds.length) return { rows: [], proiecte: new Map() }
      const rows = await toateIn(l => client.from('executie_alocari_personal').select('id,employee_id,proiect_id,data_start,data_end')
        .in('employee_id', l).neq('proiect_id', pid).lte('data_start', dum).gte('data_end', luni), empIds)
      const pids = unice(rows.map(r => Number(r.proiect_id)))
      const pr = pids.length ? await toateIn(l => client.from('executie_proiecte').select('id,cod_intern').in('id', l), pids) : []
      return { rows, proiecte: new Map(pr.map(p => [Number(p.id), curat(p.cod_intern) || 'proiect #' + p.id])) }
    }),
    // același utilaj alocat pe ALT șantier în aceeași zi
    verificare(async () => {
      const ids = activeVazute.map(a => a.id)
      if (!ids.length) return []
      return toateIn(l => client.from('logistica_alocari').select('id,active_id,site_id,data_start,data_end,data_finalizare')
        .eq('status', 'aprobata').in('active_id', l).lte('data_start', dum).or(`data_end.is.null,data_end.gte.${luni}`), ids)
    }),
    verificare(async () => {
      const ids = activeVazute.map(a => a.id)
      if (!ids.length) return []
      return inBucatiUnRandPeValoare(l => client.from('v_declaratie_tehnica_status').select('activ_id,clasa,service_ok,itp_ok,itp_exp').in('activ_id', l), ids)
    }),
    esteOwner ? verificare(async () => (empIds.length ? toateIn(l => client.from('hr_cereri_concediu').select('id,employee_id,data_start,data_sfarsit,status')
      .in('employee_id', l).lte('data_start', dum).gte('data_sfarsit', luni), empIds) : [])) : Promise.resolve(null),
    esteOwner ? verificare(async () => {
      const sudori = plan.ordine.map(c => plan.resurse[c]).filter(eSudor).map(r => Number(r.cheie.slice(2)))
      if (!sudori.length) return []
      const tipuri = await toate(() => client.from('hr_autorizatii_tipuri').select('id,categorie').eq('categorie', 'sudura'))
      if (!tipuri.length) throw new Error('tipurile de autorizație de sudură nu s-au găsit')
      return toateIn(l => client.from('hr_autorizatii').select('id,employee_id,tip_id,data_expirare,fara_expirare,inlocuita_de_id')
        .is('deleted_at', null).in('tip_id', tipuri.map(t => t.id)).in('employee_id', l), sudori)
    }) : Promise.resolve(null),
  ])

  if (rExtOm.stare === 'ok') {
    for (const r of rExtOm.date.rows) {
      const c = cheieOm(r.employee_id)
      zile.forEach((z, i) => { if (r.data_start <= z && z <= r.data_end && plan.alocare[c] && prezenta[c][i]) adaugaExtern(c, i, 'proiectul ' + rExtOm.date.proiecte.get(Number(r.proiect_id))) })
    }
  }
  if (rExtUt.stare === 'ok') {
    for (const a of rExtUt.date) {
      if (Number(a.site_id) === Number(proiect.site_id)) continue
      const v = activeVazute.find(x => x.id === Number(a.active_id))
      if (v) zile.forEach((z, i) => { if (activa(a, z) && prezenta[v.cheie][i]) adaugaExtern(v.cheie, i, 'alt șantier') })
    }
  }
  const nevExt = [rExtOm, rExtUt].find(r => r.stare !== 'ok')
  ctx.externeStare = nevExt ? { stare: 'eroare', motiv: nevExt.motiv } : { stare: 'ok' }

  const per = {}
  const stareView = new Map(rStatus.stare === 'ok' ? rStatus.date.map(s => [Number(s.activ_id), s]) : [])
  for (const a of activeVazute) {
    const s = stareView.get(a.id)
    per[a.cheie] = { stare: a.stare ?? null, vazutInStare: !!s, clasa: s?.clasa ?? null, service_ok: s?.service_ok ?? null, itp_ok: s?.itp_ok ?? null, itp_exp: s?.itp_exp ?? null }
  }
  // starea utilajului (Functional / Nefunctional / service) vine din citirea de bază; ITP-ul / revizia pot lipsi separat (→ itp_neverificat pe card)
  ctx.utilaje = { stare: 'ok', per, motivItp: rStatus.stare === 'ok' ? null : rStatus.motiv }

  const FARA_DREPT = 'contul nu are drept HR (se verifică în pasul următor, pe server)'
  if (!rCo) ctx.concedii = { stare: 'neverificat', motiv: FARA_DREPT }
  else if (rCo.stare !== 'ok') ctx.concedii = { stare: 'eroare', motiv: rCo.motiv }
  else {
    const perOm = {}
    for (const c of rCo.date) (perOm[cheieOm(c.employee_id)] ||= []).push({ de: String(c.data_start).slice(0, 10), pana: String(c.data_sfarsit).slice(0, 10), status: c.status })
    ctx.concedii = { stare: 'ok', perOm }
  }
  if (!rAut) ctx.autorizatii = { stare: 'neverificat', motiv: FARA_DREPT }
  else if (rAut.stare !== 'ok') ctx.autorizatii = { stare: 'eroare', motiv: rAut.motiv }
  else {
    const perOm = {}
    for (const a of rAut.date) (perOm[cheieOm(a.employee_id)] ||= []).push({ data_expirare: a.data_expirare, fara_expirare: !!a.fara_expirare, inlocuita: a.inlocuita_de_id != null })
    ctx.autorizatii = { stare: 'ok', perOm }
  }
  return { proiect, plan, ctx, corectii }
}

// planul săptămânii trecute (pentru „Copiază săptămâna trecută”): aceleași citiri, doar planul
export async function incarcaPlanAnterior(client, { proiectId, luni }) {
  const { plan } = await incarcaPlanProiect(client, { proiectId, luni: adaugaZile(luni, -7), doarPlan: true })
  return plan
}
