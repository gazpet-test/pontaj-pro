// echipePlanDate.js — CITIRILE filei „👥 Echipe” (doar SELECT; nu există nicio scriere până la pasul 2). Clientul se dă ca parametru (testele: client fals).
// Refolosește citirile și regulile existente:
//   • toate / toateIn (instruiriApi.js): keyset pe id până la pagina goală, `.in()` pe bucăți — plafonul de 1000 de rânduri nu trunchiază tăcut (L23);
//     pe tabelele mari (pontaj_records, logistica_alimentari): citesteToate (lib/citireCompleta.js), ajutorul recunoscut de garda src/citiriFaraPaginare.test.js;
//   • pontajul: `pontaj_records` pe șantierul proiectului, norma goală = prezent, codul de absență = absent (ca în instruiriApi.js);
//   • echipa din ziua de referință: `instruiri_prezenta.echipa` (litera A–Z), când nu există încă o zi planificată;
//   • activa / detalii (utilajeMpApi.js): alocarea de utilaj valabilă într-o zi; eticheta utilajului; `logistica_active.non_motor` = nu se alimentează;
//   • alimentările: `logistica_alimentari` (site_id NULL = alimentare fără șantier = „în altă parte”);
//   • v_declaratie_tehnica_status: ITP / revizie; hr_cereri_concediu și hr_autorizatii: concedii / autorizații (doar owner; altfel „neverificat”).
// Eroare la citirile de BAZĂ (proiect, angajați, utilaje) = EXCEPȚIE (ecranul arată eroarea, nu o listă goală, L18).
// Pontajul, instruirile, alimentările și verificările pot eșua SEPARAT: categoria aceea apare „nu am putut citi …”, iar planul preluat rămâne vizibil.
import { toate, toateIn, unice, ok } from '../instruiriZilnice/instruiriApi.js'
import { activa } from '../instruiriZilnice/utilajeMpApi.js'
import { citesteToate } from '../lib/citireCompleta.js'
import { creeazaPlan, preiaPlan, zileSaptamana, adaugaZile, cheieOm, cheieActiv, tipResursaDinCategorie, eSudor } from './echipePlanLogica.js'
import { pontajPeZile, ziReferinta, samantaDinPontaj, ordineUtilaje, literePeOm, ultimaZiCuEchipe } from './echipePlanListe.js'
import { planDinServer, resurseDinStare } from './echipePlanServer.js'

const curat = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const mesaj = e => curat(e?.message || e) || 'eroare necunoscută'
export const FEREASTRA_PONTAJ_ZILE = 45        // „ultima zi cu prezenți” se caută în ultimele 45 de zile dinaintea săptămânii (acoperă sărbătorile de iarnă)
export const FEREASTRA_ALT_SANTIER_ZILE = 60   // alimentările de pe ALTE șantiere se citesc pe ultimele 60 de zile (pentru „ultima alimentare pe alt șantier”)
const eticheta = a => [a.nr_inmatriculare, a.nr_inventar && `inv. ${a.nr_inventar}`, [a.marca, a.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || `utilaj #${a.id}`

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

// Planul unei săptămâni + contextul avertismentelor + datele listelor (pontaj, alimentări).
//   planificate: { luni: plan } — săptămânile deja planificate (în pasul 2 vin din BD; în simulare, din memoria simulării). Săptămâna fără plan propriu
//   pornește din ULTIMA zi planificată dinaintea ei; dacă nu există niciuna, din ultima zi anterioară cu oameni prezenți (grupați după instruiri).
//   ziPreluare: { zi, echipe, baza } — ziua din care se preia (calculată de apelant cu ultimaZiPlanificata), sau null.
//   azi: ziua de azi (ora României) — doar pentru ordinea utilajelor și etichetele „alimentat ieri”.
//   stareServer: `stare` din fn_executie_plan_citeste (PR 3) sau null (funcția lipsește / simulare cu memorie). Cu plan în server (salvat sau
//   preluat de server) planul vine EXACT de acolo (planDinServer); fără plan în server, săptămâna pornește ca înainte din pontaj (propunere nesalvată).
export async function incarcaPlanProiect(client, { proiectId, luni, esteOwner = false, ziPreluare = null, azi = null, stareServer = null }) {
  const pid = Number(proiectId)
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('proiect invalid')
  const zile = zileSaptamana(luni), dum = zile[6]
  const proiect = ok(await client.from('executie_proiecte').select('id,cod_intern,nume,site_id').eq('id', pid).maybeSingle())
  if (!proiect) throw new Error('Proiectul nu există sau contul nu îl poate vedea')
  const site = proiect.site_id ?? null

  // ── citirile de bază (eroare = excepție) ──
  const [angActivi, alocP, acts, cats, alocU] = await Promise.all([
    toate(() => client.from('employees').select('id,name,functie').eq('active', true)),
    toate(() => client.from('executie_alocari_personal').select('id,employee_id,meserie,data_start,data_end').eq('proiect_id', pid).lte('data_start', dum).gte('data_end', luni)),
    toate(() => client.from('logistica_active').select('id,nr_inmatriculare,nr_inventar,marca,model,categorie_id,stare,vandut,data_vanzare,non_motor')),
    toate(() => client.from('logistica_categorii').select('id,tip')),
    site ? toate(() => client.from('logistica_alocari').select('id,active_id,site_id,data_start,data_end,data_finalizare')
      .eq('site_id', site).eq('status', 'aprobata').lte('data_start', dum).or(`data_end.is.null,data_end.gte.${luni}`)) : Promise.resolve([]),
  ])
  // ── pontajul și alimentările (pot eșua separat) ──
  const [rPontaj, rAlim] = await Promise.all([
    verificare(async () => {
      if (!site) throw new Error('proiectul nu are șantier')
      return citesteToate(() => client.from('pontaj_records').select('id,employee_id,site_id,date,norma,created_at').eq('site_id', site)
        .gte('date', adaugaZile(luni, -FEREASTRA_PONTAJ_ZILE)).lte('date', dum))
    }),
    verificare(async () => {
      if (!site) throw new Error('proiectul nu are șantier')
      // pe șantierul proiectului: tot istoricul până la duminică (ordinea „alimentate cândva pe șantier”); în altă parte (alt șantier sau fără șantier): ultimele 60 de zile
      const [local, alte] = await Promise.all([
        citesteToate(() => client.from('logistica_alimentari').select('id,active_id,site_id,data_alimentare').eq('site_id', site).lte('data_alimentare', dum)),
        citesteToate(() => client.from('logistica_alimentari').select('id,active_id,site_id,data_alimentare').or(`site_id.is.null,site_id.neq.${site}`)
          .gte('data_alimentare', adaugaZile(dum, -FEREASTRA_ALT_SANTIER_ZILE)).lte('data_alimentare', dum)),
      ])
      return [...local, ...alte]
    }),
  ])
  const pz = rPontaj.stare === 'ok' ? pontajPeZile(rPontaj.date, site) : null

  // ── de unde pornește săptămâna: ultima zi planificată, altfel ultima zi cu prezenți (echipele din instruiri) ──
  const arePlanServer = !!stareServer && (stareServer.versiune > 0 || stareServer.sursa !== null)
  const dinServer = stareServer ? resurseDinStare(stareServer) : { employeeIds: [], activeIds: [] }
  let sursa = arePlanServer ? null : ziPreluare, sursaPreluare = sursa ? 'plan' : null, instruiri = { stare: 'ok' }, faraEchipa = []
  let ordineSursa = []
  if (!sursa && pz && !arePlanServer) {
    const R = ziReferinta(pz, luni)
    if (R) {
      const ri = await verificare(() => toate(() => client.from('instruiri_prezenta').select('id,employee_id,echipa,prezent').eq('proiect_id', pid).eq('data', R)))
      instruiri = ri.stare === 'ok' ? { stare: 'ok', ziEchipe: R } : { stare: 'eroare', motiv: ri.motiv }
      let litere = literePeOm(ri.stare === 'ok' ? ri.date : [])
      // ziua de referință are oameni pontați, dar nicio echipă în instruiri (decizia owner-ului, runda 2, varianta B): echipele vin din ULTIMA zi
      // anterioară cu echipe în instruiri, în aceeași fereastră ca pontajul; oamenii rămân cei pontați în ziua de referință. Nici acolo = toți la Nealocați.
      if (ri.stare === 'ok' && !litere.size) {
        const rv = await verificare(() => toate(() => client.from('instruiri_prezenta').select('id,employee_id,echipa,prezent,data').eq('proiect_id', pid)
          .gte('data', adaugaZile(luni, -FEREASTRA_PONTAJ_ZILE)).lt('data', R).not('echipa', 'is', null)))
        if (rv.stare !== 'ok') instruiri = { stare: 'eroare', motiv: rv.motiv }
        else {
          const D = ultimaZiCuEchipe(rv.date)
          litere = D ? literePeOm(rv.date.filter(r => r.data === D)) : litere
          instruiri = { stare: 'ok', ziEchipe: D, cautatInapoi: true }
        }
      }
      const s = samantaDinPontaj({ pz, luni, echipaInstruiri: litere })
      sursa = { zi: s.zi, echipe: s.echipe, baza: s.baza }; sursaPreluare = 'pontaj'; faraEchipa = s.faraEchipa; ordineSursa = s.ordineOameni
    }
  }

  // ── oamenii: angajații activi + cei din pontajul ferestrei + alocații pe proiect + cei din ziua preluată (nimeni nu dispare singur din echipă) ──
  const ang = new Map(angActivi.map(a => [Number(a.id), a]))
  const idsSursa = unice([...Object.keys(sursa?.baza || {}).filter(c => c.startsWith('o:')).map(c => Number(c.slice(2))), ...dinServer.employeeIds])
  const idsPontaj = pz ? unice([...pz.zile.values()].flatMap(z => [...z.prezenti, ...z.absenti])) : []
  const lipsa = unice([...idsSursa, ...idsPontaj, ...alocP.map(a => Number(a.employee_id))]).filter(id => !ang.has(id)).sort((a, b) => a - b)
  if (lipsa.length) for (const a of await toateIn(l => client.from('employees').select('id,name,functie').in('id', l), lipsa)) ang.set(Number(a.id), a)
  const meserie = new Map()
  for (const a of [...alocP].sort((x, y) => x.id - y.id)) if (a.meserie && !meserie.has(Number(a.employee_id))) meserie.set(Number(a.employee_id), a.meserie)

  // ── utilajele / mașinile: toate cele nevândute înaintea săptămânii (+ cele din ziua preluată) ──
  const tipCat = new Map(cats.map(c => [c.id, c.tip]))
  const idsActiveSursa = new Set([...Object.keys(sursa?.baza || {}).filter(c => !c.startsWith('o:')).map(c => Number(c.slice(2))), ...dinServer.activeIds])
  const activeAlese = acts.filter(a => !(a.vandut === true && (!a.data_vanzare || a.data_vanzare < luni)) || idsActiveSursa.has(Number(a.id)))
  const activeMeta = activeAlese.map(a => ({ id: Number(a.id), vandut: a.vandut === true, data_vanzare: a.data_vanzare || null, faraAlimentare: a.non_motor === true }))
  const alimentari = rAlim.stare === 'ok' ? rAlim.date : null
  const alocUZi = alocU.filter(a => zile.some(z => activa(a, z)))
  const ziOrdine = azi && azi < dum ? (azi < luni ? luni : azi) : dum
  const ordU = alimentari ? ordineUtilaje({ zi: ziOrdine, siteId: site, alimentari, active: activeMeta, alocateLogistica: alocUZi.filter(a => activa(a, ziOrdine)).map(a => Number(a.active_id)), ziEticheta: ziOrdine }) : null

  // ── resursele, în ordinea listelor: oamenii din ziua de referință (fără echipă întâi, apoi pe echipe, în ordinea pontării), apoi restul alfabetic;
  //    utilajele după alimentări, apoi restul alfabetic ──
  const resurse = [], vazut = new Set()
  const om = id => {
    const c = cheieOm(id)
    if (vazut.has(c)) return
    vazut.add(c)
    const e = ang.get(id)
    resurse.push({ cheie: c, eticheta: curat(e?.name) || `angajat #${id}`, functie: curat(e?.functie), meserie: meserie.get(id) || '', inactiv: !angActivi.some(a => Number(a.id) === id) })
  }
  const ordRef = ordineSursa.length ? ordineSursa : (() => {
    const R = pz ? ziReferinta(pz, luni) : null
    if (!R) return []
    const p = pz.zile.get(R).prezenti, b = sursa?.baza || {}, ech = (sursa?.echipe || []).map(e => e.id)
    const rang = e => { const t = b[cheieOm(e)]; return t == null ? -1 : ech.indexOf(t) }
    return [...p].sort((x, y) => rang(x) - rang(y) || p.indexOf(x) - p.indexOf(y))
  })()
  ordRef.forEach(om)
  idsSursa.forEach(om)
  ;[...ang.values()].sort((a, b) => curat(a.name).localeCompare(curat(b.name), 'ro') || a.id - b.id).forEach(a => om(Number(a.id)))
  const activPeId = new Map(activeAlese.map(a => [Number(a.id), a]))
  const activ = id => {
    const a = activPeId.get(id)
    if (!a) return
    const tip = tipResursaDinCategorie(tipCat.get(a.categorie_id) || '')
    const c = cheieActiv(id, tip)
    if (vazut.has(c)) return
    vazut.add(c)
    resurse.push({ cheie: c, eticheta: eticheta(a), detaliu: tipCat.get(a.categorie_id) || '', faraAlimentare: a.non_motor === true, vandut: a.vandut === true })
  }
  if (ordU) [...ordU.recente, ...ordU.faraRecenta, ...ordU.faraAlimentare].forEach(a => activ(Number(a.id)))
  ;[...activeAlese].sort((a, b) => eticheta(a).localeCompare(eticheta(b), 'ro') || a.id - b.id).forEach(a => activ(Number(a.id)))

  // cheile din ziua preluată pot avea tipul greșit (mașină ↔ utilaj, după categoria de azi): se potrivesc pe id
  if (sursa) {
    const cheiePeId = new Map(resurse.filter(r => !r.cheie.startsWith('o:')).map(r => [r.cheie.slice(2), r.cheie]))
    const b = {}
    for (const [c, e] of Object.entries(sursa.baza || {})) b[c.startsWith('o:') ? c : cheiePeId.get(c.slice(2)) || c] = e
    sursa = { ...sursa, baza: b }
  }
  const { plan, corectii } = arePlanServer
    ? planDinServer({ stare: stareServer, resurse })
    : sursa?.zi
      ? preiaPlan({ sursa, saptamana: luni, resurse, sursaPreluare })
      : creeazaPlan({ saptamana: luni, resurse, echipe: [], alocare: {} })

  // ── verificările (fiecare poate eșua separat → „neverificat”) ──
  const empIds = resurse.filter(r => r.cheie.startsWith('o:')).map(r => Number(r.cheie.slice(2)))
  const activeIds = resurse.filter(r => !r.cheie.startsWith('o:')).map(r => Number(r.cheie.slice(2)))
  const prezenta = {}
  for (const r of resurse) {
    const id = Number(r.cheie.slice(2))
    prezenta[r.cheie] = r.cheie.startsWith('o:')
      ? zile.map(z => alocP.some(a => Number(a.employee_id) === id && a.data_start <= z && z <= a.data_end))
      : zile.map(z => alocUZi.some(x => Number(x.active_id) === id && activa(x, z)))
  }
  const ctx = { prezenta, dubluriImport: {}, externe: {} }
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
      if (!activeIds.length) return []
      return toateIn(l => client.from('logistica_alocari').select('id,active_id,site_id,data_start,data_end,data_finalizare')
        .eq('status', 'aprobata').in('active_id', l).lte('data_start', dum).or(`data_end.is.null,data_end.gte.${luni}`), activeIds)
    }),
    verificare(async () => {
      if (!activeIds.length) return []
      return inBucatiUnRandPeValoare(l => client.from('v_declaratie_tehnica_status').select('activ_id,clasa,service_ok,itp_ok,itp_exp').in('activ_id', l), activeIds)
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
      zile.forEach((z, i) => { if (r.data_start <= z && z <= r.data_end && plan.alocare[c]) adaugaExtern(c, i, 'proiectul ' + rExtOm.date.proiecte.get(Number(r.proiect_id))) })
    }
  }
  if (rExtUt.stare === 'ok') {
    const cheiePeId = new Map(activeIds.map(id => [id, plan.ordine.find(c => c === 'u:' + id || c === 'm:' + id)]))
    for (const a of rExtUt.date) {
      if (Number(a.site_id) === Number(site)) continue
      const c = cheiePeId.get(Number(a.active_id))
      if (c) zile.forEach((z, i) => { if (activa(a, z)) adaugaExtern(c, i, 'alt șantier') })
    }
  }
  // starea pe tip (oameni / utilaje+mașini), ca eșecul unei citiri să ajungă ca „neverificat” pe cartonașele afectate, nu doar în rezumat
  const stareCitire = r => (r.stare === 'ok' ? { stare: 'ok' } : { stare: 'eroare', motiv: r.motiv })
  const nevExt = [rExtOm, rExtUt].find(r => r.stare !== 'ok')
  ctx.externeStare = { ...stareCitire(nevExt || rExtOm), peTip: { om: stareCitire(rExtOm), utilaj: stareCitire(rExtUt) } }

  const per = {}
  const stareView = new Map(rStatus.stare === 'ok' ? rStatus.date.map(s => [Number(s.activ_id), s]) : [])
  for (const c of plan.ordine) {
    if (c.startsWith('o:')) continue
    const id = Number(c.slice(2)), a = activPeId.get(id), s = stareView.get(id)
    per[c] = { stare: a?.stare ?? null, vazutInStare: !!s, clasa: s?.clasa ?? null, service_ok: s?.service_ok ?? null, itp_ok: s?.itp_ok ?? null, itp_exp: s?.itp_exp ?? null }
  }
  // starea utilajului (Functional / Nefunctional / service) vine din citirea de bază; ITP-ul / revizia pot lipsi separat (→ itp_neverificat pe card)
  // un răspuns fără eroare dar INCOMPLET (vederea omite un utilaj) = rezumatul spune câte lipsesc, nu „✓”
  const faraItp = Object.values(per).filter(u => !u.vazutInStare).length
  ctx.utilaje = { stare: 'ok', per, faraItp, motivItp: rStatus.stare === 'ok' ? null : rStatus.motiv }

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

  const liste = {
    siteId: site, pz, activeMeta, alimentari, alocariUtilaje: alocUZi, faraEchipa,
    pontaj: rPontaj.stare === 'ok' ? { stare: 'ok', ziReferinta: pz ? ziReferinta(pz, luni) : null } : { stare: 'eroare', motiv: rPontaj.motiv },
    alimentare: rAlim.stare === 'ok' ? { stare: 'ok' } : { stare: 'eroare', motiv: rAlim.motiv },
    instruiri,
  }
  return { proiect, plan, ctx, corectii, liste }
}
