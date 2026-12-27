// raportZilnicTichete.js — ce pleacă automat după salvarea raportului zilnic (/m, ecranul RaportZilnic din AppMobilManageri.jsx):
//   - utilaj bifat „✕ nefuncțional” → starea „Nefunctional” în Logistica + tichet la mecanic (Mitrache, decizie Răzvan 04.08.2026)
//     + problemă în „Probleme Parc” (19.08.2026), legată de tichet;
//   - text la „🛒 Aprovizionare materiale” → tichet la Achiziții (Kostas, todo #982), unul pe raport (la re-editare se actualizează).
// Raportul e DEJA salvat când se ajunge aici: nimic de aici nu-l blochează. Dar FIECARE pas care nu reușește (eroare întoarsă de Supabase în
// `error`, excepție, rând neconfirmat) se spune pe ecran, ca omul să știe că tichetul NU a plecat (până acum eroarea ajungea doar în consolă
// și ecranul spunea „succes”). Reluarea e o RECONCILIERE cu serverul: înaintea oricărei scrieri se citește ce există (tichet deschis pe
// utilaj, tichet pe raport, atribuirea tichet–responsabil, problemă de parc și legătura ei cu tichetul, nota de azi din jurnal), deci a doua
// încercare completează doar ce lipsește și nu dublează nimic.
// Contul (autorul tichetelor) se ia O DATĂ, din sesiunea curentă — aceeași al cărei token pleacă la fiecare scriere de mai jos.
//
// Fiecare avarie poartă în snapshot-ul salvat MOMENTUL declarării ei (`declarat_la`, pus de ecran când omul a apăsat ✕). Re-editarea unui
// raport vechi RETRIMITE snapshot-ul cu utilajul tot nefuncțional: dacă între timp a fost reparat (Logistica nu-l mai are „Nefunctional”
// și tichetul de avarie a fost închis DUPĂ declarare), nu se mai trece pe Nefuncțional și nu se mai deschide tichet (audit teren
// 26.12.2026). La fel la „Reîncearcă tichetele”. Un tichet închis ÎNAINTEA declarării nu ascunde avaria (e alta). Fără rezolvare
// ulterioară, avaria se trimite ca de obicei (dedup pe server), iar starea din Logistica se scrie doar peste „Functional”.
import { aziBucuresti } from './lib/service.js'

// ca în Tichete.jsx (STATUS_INFO / STATUS_ARHIVA): „programat la service” și „în service” sunt tichete ÎN LUCRU, nu închise
export const STARI_TICHET_DESCHIS = ['deschis', 'in_analiza', 'atribuit', 'in_lucru', 'programat_service', 'in_service']
export const STARI_TICHET_INCHIS = ['rezolvat', 'reparat', 'confirmat', 'inchis', 'respins']
export const STARI_PROBLEMA_DESCHISA = ['deschisa', 'in_lucru', 'asteapta_piese', 'asteapta_service']
// descrierea tichetelor create de acest flux începe așa: doar ele primesc atribuirea reconciliată / legătura cu problema de parc;
// un tichet de avarie scris de mână pe utilaj oprește dublura, dar nu e modificat
export const MARCAJ_FLUX = 'Raportat NEFUNCȚIONAL în raportul zilnic'

const MECANIC = 'mecanic (Mitrache)'
const ACHIZITII = 'Kostas (Achiziții)'

// un pas eșuat. `cert` = știm sigur că scrierea NU s-a făcut: o CITIRE eșuată la PRIMA încercare (nimic nu s-a încercat după ea) sau un
// refuz 4xx al serverului. Altfel (scriere cu rețea căzută, 5xx, excepție; sau citire eșuată la RELUARE, când încercarea dinainte poate
// să fi scris) scrierea poate să fi ajuns: e „neconfirmată”, iar reluarea o găsește prin citirea de dinainte.
class EsecPas extends Error {
  constructor(r, cert) {
    super(r?.error?.message || 'eroare')
    this.cert = cert ?? (Number.isInteger(r?.status) && r.status >= 400 && r.status < 500)
  }
}
const cert = e => (e instanceof EsecPas ? e.cert : false)

/** uneltele unei încercări: `pas` așteaptă o scriere; `citeste` o citire (eșec = cert doar dacă nu e reluare) */
function unelte(ctx) {
  const certCitire = !ctx.reluare
  async function pas(cerere, citire = false) {
    let r
    try { r = await cerere } catch (e) { throw new EsecPas({ error: { message: e?.message } }, citire ? certCitire : false) }
    if (!r || r.error) throw new EsecPas(r, citire ? certCitire : undefined)
    return r.data ?? null
  }
  return { pas, citeste: cerere => pas(cerere, true), certCitire }
}

const numeUtilaj = u => u.cod || u.inmatriculare || u.nume || 'utilaj fără nume'
const numarUrmator = ultim => (parseInt(String(ultim?.numar_tichet || '').replace(/\D/g, ''), 10) % 10000 || 0)
const numarTichet = nr => `TKT-${new Date().getFullYear()}-${String(nr).padStart(4, '0')}`
const k = v => String(v)
const text = v => String(v ?? '').trim()
const eFlux = t => t.subcategorie === 'avarie_utilaj' && text(t.descriere).startsWith(MARCAJ_FLUX)
/** avariile (utilaj + motiv) dintr-un snapshot, canonic, pentru comparația „raportul salvat e tot cel al acestei salvări?” */
const avariiDin = utilaje => (Array.isArray(utilaje) ? utilaje : [])
  .filter(u => u && u.active_id != null && u.stare === 'nefunctional').map(u => `${k(u.active_id)}|${text(u.motiv)}`).sort().join('\n')
/** ultimul moment al unui tichet închis (rezolvare / închidere / deschidere), în ms; null = necunoscut */
const momentInchidere = t => {
  const ms = [t.data_rezolvare, t.data_inchidere, t.data_deschidere, t.created_at].map(d => (d ? Date.parse(d) : NaN)).filter(Number.isFinite)
  return ms.length ? Math.max(...ms) : null
}

/**
 * Trimite tichetele / problemele de parc ale unui raport salvat. Nu aruncă niciodată.
 * ctx = { raportId, dataRaport, numeSite, autor, utilaje: snapshot-ul salvat [{ active_id, cod, inmatriculare, nume, stare, motiv, declarat_la }],
 *         aprovizionare, reluare (true la „Reîncearcă tichetele”) }
 * (valorile din salvarea făcută, nu din formularul de acum)
 * → { info: [texte de succes], esecuri: [{ text, cert }] } — cert = sigur nu a plecat; altfel neconfirmat (poate să fi plecat)
 */
export async function trimiteTicheteRaport(client, ctx) {
  const info = [], esecuri = []
  try {
    const op = { client, ctx, info, esecuri, ...unelte(ctx) }
    const toate = (ctx.utilaje || []).filter(u => u && u.stare === 'nefunctional')
    let defecte = toate.filter(u => u.active_id != null)
    // utilaj scris de mână (fără fișă în Logistică): nu are unde să primească tichet automat — se spune, nu se tace
    let manuale = toate.filter(u => u.active_id == null)
    const spuneManuale = () => { if (manuale.length) info.push(`ℹ️ ${manuale.map(numeUtilaj).join(', ')}: introdus manual, fără fișă în Logistică — tichetul la mecanic nu se deschide automat (anunță-l).`) }
    let aprov = text(ctx.aprovizionare)
    if (!defecte.length && !aprov) { spuneManuale(); return { info, esecuri } }
    // contul: o singură dată, din sesiunea curentă (fără el nu se scrie nimic: tichetul ar fi fără autor, iar serverul l-ar refuza oricum)
    let contId = null
    try {
      const { data, error } = await client.auth.getSession()
      if (!error) contId = data?.session?.user?.id || null
    } catch { contId = null }
    if (!contId) {
      // la reluare nu știm ce a apucat să plece data trecută: neconfirmat, nu „NU au plecat” (review r2 P2)
      if (defecte.length) esecuri.push({ text: `tichetele către ${MECANIC} pentru ${defecte.map(numeUtilaj).join(', ')} (nu ești conectat)`, cert: op.certCitire })
      if (aprov) esecuri.push({ text: `cererea de aprovizionare către ${ACHIZITII} (nu ești conectat)`, cert: op.certCitire })
      return { info, esecuri }
    }
    // Tichetele urmează raportul SALVAT ACUM pe server, nu intenția acestui telefon: o salvare mai nouă (alt telefon, sau același după o
    // re-editare) poate avea altă aprovizionare / alte avarii (Astra 26.12: aprovizionarea de 80 kg suprascrisă cu cea de 50 kg la
    // reîncercare), iar dacă tichetele ei n-au apucat să plece, le completează reluarea de aici (review r2 P2: „Gata” fără tichetele lui B).
    // Momentul declarării fiecărei avarii (`declarat_la`) e în snapshot-ul salvat, deci vine și el de pe server.
    if (ctx.raportId != null) {
      let rand
      try {
        rand = await op.citeste(client.from('rapoarte_zilnice').select('id, aprovizionare, utilaje_snapshot, sef_santier').eq('id', ctx.raportId).maybeSingle())
      } catch (e) {
        if (defecte.length) esecuri.push({ text: `tichetele către ${MECANIC} pentru ${defecte.map(numeUtilaj).join(', ')} (raportul salvat nu s-a putut reciti)`, cert: cert(e) })
        if (aprov) esecuri.push({ text: `cererea de aprovizionare către ${ACHIZITII} (raportul salvat nu s-a putut reciti)`, cert: cert(e) })
        return { info, esecuri }
      }
      if (!rand) {
        if (defecte.length) esecuri.push({ text: `tichetele către ${MECANIC} pentru ${defecte.map(numeUtilaj).join(', ')} (raportul salvat nu mai e găsit)`, cert: op.certCitire })
        if (aprov) esecuri.push({ text: `cererea de aprovizionare către ${ACHIZITII} (raportul salvat nu mai e găsit)`, cert: op.certCitire })
        return { info, esecuri }
      }
      const aprovServer = text(rand.aprovizionare)
      const toateServer = (Array.isArray(rand.utilaje_snapshot) ? rand.utilaje_snapshot : []).filter(u => u && u.stare === 'nefunctional')
      const defecteServer = toateServer.filter(u => u.active_id != null)
        .map(u => ({ active_id: u.active_id, cod: u.cod || '', inmatriculare: u.inmatriculare || '', nume: u.nume || '', stare: 'nefunctional', motiv: u.motiv || null, declarat_la: u.declarat_la || null }))
      if (aprovServer !== aprov || avariiDin(defecteServer) !== avariiDin(defecte)) {
        info.push('ℹ️ Raportul a fost salvat din nou între timp (alt telefon sau altă salvare): tichetele urmează ultima salvare.')
      }
      aprov = aprovServer; defecte = defecteServer; manuale = toateServer.filter(u => u.active_id == null)
      op.autor = rand.sef_santier || ctx.autor || null
    }
    spuneManuale()
    if (defecte.length) await utilajeDefecte(op, defecte, contId)
    if (aprov) await aprovizionareAchizitii(op, aprov, contId)
  } catch (e) {
    // plasă de siguranță: o eroare neprevăzută în cod nu devine „succes” tăcut
    esecuri.push({ text: 'tichetele raportului (eroare neașteptată)', cert: false })
  }
  return { info, esecuri }
}

/**
 * Atribuirea tichet–responsabil (tichete_asignati) pentru tichetele date: citește ce există și inserează DOAR ce lipsește (reluarea
 * completează o atribuire eșuată data trecută). tichete = [{ id, resp, eticheta }]; resp = persoana_responsabila a tichetului.
 * Responsabilul vede tichetul și fără rândul din tichete_asignati (Tichete.jsx îl listează pe persoana_responsabila): lipsa lui e spusă
 * ca atare, nu ca „nu apare la el”.
 */
async function reconciliazaAtribuiri(op, tichete, catre) {
  const { client, esecuri } = op
  const deVazut = tichete.filter(t => t.id != null && t.resp)
  if (!deVazut.length) return
  let exista
  try {
    exista = await op.citeste(client.from('tichete_asignati').select('tichet_id, profile_id').in('tichet_id', deVazut.map(t => t.id)))
  } catch (e) {
    esecuri.push({ text: `înregistrarea atribuirii către ${catre} pentru ${deVazut.map(t => t.eticheta).join(', ')} (nu s-a putut verifica)`, cert: cert(e) })
    return
  }
  const are = new Set((exista || []).map(a => `${k(a.tichet_id)}|${k(a.profile_id)}`))
  for (const t of deVazut) {
    if (are.has(`${k(t.id)}|${k(t.resp)}`)) continue
    try { await op.pas(client.from('tichete_asignati').insert({ tichet_id: t.id, profile_id: t.resp })) }
    catch (e) { esecuri.push({ text: `înregistrarea atribuirii către ${catre} a tichetului pentru ${t.eticheta} (tichetul e la el, dar lipsește din lista de atribuiți)`, cert: cert(e) }) }
  }
}

/**
 * Responsabilul tichetelor acestui flux, apoi atribuirea. Un tichet fără responsabil (profilul lui nu a fost găsit la creare) NU e „plecat la
 * el”: se raportează, iar reluarea caută din nou responsabilul și îl completează DOAR dacă tichetul e tot „deschis” și fără responsabil
 * (actualizare condiționată; altfel l-a preluat cineva între timp și nu se atinge). tichete = [{ id, resp, status, eticheta }];
 * cautaDest() = id-ul profilului responsabil (null = negăsit; excepție = citire eșuată).
 */
async function asiguraResponsabili(op, tichete, cautaDest, catre, contId) {
  const { client, esecuri } = op
  for (const t of tichete) {
    if (t.id == null || t.resp || t.status !== 'deschis') continue
    let dest
    try { dest = await cautaDest() } catch (e) {
      esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta} (responsabilul nu s-a putut citi; e deschis fără responsabil)`, cert: cert(e) })
      continue
    }
    if (!dest) {
      esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta} (contul lui nu a fost găsit; e deschis fără responsabil)`, cert: true })
      continue
    }
    try {
      const acum = new Date().toISOString()
      const rand = await op.pas(client.from('tichete')
        .update({ persoana_responsabila: dest, status: 'atribuit', atribuit_de: contId, data_atribuire: acum })
        .eq('id', t.id).eq('status', 'deschis').is('persoana_responsabila', null).select('id'))
      if (Array.isArray(rand) && rand.length === 1) { t.resp = dest; t.status = 'atribuit'; continue }
      // 0 rânduri: preluat de altcineva între timp (bine, nu se suprascrie) sau nu e voie — se recitește ca să știm
      const r = await op.citeste(client.from('tichete').select('persoana_responsabila, status').eq('id', t.id).maybeSingle())
      if (r && (r.persoana_responsabila || r.status !== 'deschis')) { t.resp = r.persoana_responsabila || null; t.status = r.status; continue }
      esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta} (e deschis fără responsabil)`, cert: true })
    } catch (e) { esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta}`, cert: cert(e) }) }
  }
  await reconciliazaAtribuiri(op, tichete, catre)
}

/** începutul zilei raportului (text YYYY-MM-DD) în Europe/Bucharest, în ms (ora de vară / iarnă aleasă prin verificare) */
function inceputZiBucuresti(zi) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  for (const decalaj of ['+02:00', '+03:00']) {
    const t = Date.parse(`${zi}T00:00:00${decalaj}`)
    if (!Number.isFinite(t)) continue
    const s = fmt.format(new Date(t))            // ex. „2026-12-27, 00:00” dacă decalajul e cel al zilei
    if (s.startsWith(zi) && /00:00$/.test(s)) return t
  }
  return Date.parse(`${zi}T00:00:00Z`)
}

/**
 * Triajul avariilor înaintea oricărei scrieri (review r2: tichetul vechi nu ascunde avaria; eșecul primei trimiteri nu e „reparat”;
 * starea mecanicului nu e rescrisă). Aceeași regulă la prima trimitere, la reluare și la re-editare; reperul fiecărei avarii e MOMENTUL
 * DECLARĂRII ei (`declarat_la`, pus de ecran în snapshot-ul salvat când omul a bifat ✕; lipsă la rapoartele vechi → începutul zilei
 * raportului, Europe/Bucharest):
 *  - Logistica „Nefunctional” → avaria STĂ → COMPLETEAZĂ (tichet / problemă dacă lipsesc, fără scrierea stării);
 *  - altfel, după tichetele de avarie ale utilajului: unul deschis → COMPLETEAZĂ (mecanicul o are); unul REZOLVAT / închis DUPĂ declarare →
 *    rezolvată între timp (nu se atinge, se spune); doar RESPINS după declarare → mecanicul a refuzat-o: nu se redeschide automat, se spune
 *    (respingerea nu e reparație; review r3 P2-2); niciunul de la declarare încoace → avaria nu e înregistrată (prima trimitere a picat sau e
 *    nouă) → TRIMITE: tichet + problemă, iar starea se scrie DOAR peste „Functional” (o stare pusă de mecanic — „In service” — nu se rescrie).
 * Citirea de triaj picată → utilajele nu se ating și se spune.
 * → { trimite: [u], completeaza: [u], rezolvate: [u], respinse: [u], neverificate: [u], stare: { active_id: stare din Logistica } }
 */
const STARI_TICHET_REZOLVAT = STARI_TICHET_INCHIS.filter(s => s !== 'respins')
async function triajUtilaje(op, defecte) {
  const { client, ctx } = op
  const pragZi = inceputZiBucuresti(ctx.dataRaport)
  const r = { trimite: [], completeaza: [], rezolvate: [], respinse: [], neverificate: [], stare: {} }
  if (!defecte.length) return r
  const ids = defecte.map(u => u.active_id)
  try {
    const st = await op.citeste(client.from('logistica_active').select('id, stare').in('id', ids))
    for (const x of (st || [])) r.stare[k(x.id)] = x.stare
    const tichete = await op.citeste(client.from('tichete')
      .select('entitate_id, status, data_rezolvare, data_inchidere, data_deschidere, created_at')
      .eq('departament', 'logistica').eq('entitate_tip', 'activ').eq('subcategorie', 'avarie_utilaj').in('entitate_id', ids))
    for (const u of defecte) {
      const reper = (u.declarat_la && Number.isFinite(Date.parse(u.declarat_la))) ? Date.parse(u.declarat_la) : pragZi
      const ale = (tichete || []).filter(t => k(t.entitate_id) === k(u.active_id))
      if (r.stare[k(u.active_id)] === 'Nefunctional') { r.completeaza.push(u); continue }
      if (ale.some(t => STARI_TICHET_DESCHIS.includes(t.status))) { r.completeaza.push(u); continue }
      const dupa = stari => ale.some(t => stari.includes(t.status) && (momentInchidere(t) ?? -Infinity) >= reper)
      ;(dupa(STARI_TICHET_REZOLVAT) ? r.rezolvate : dupa(['respins']) ? r.respinse : r.trimite).push(u)
    }
    return r
  } catch (e) {
    // fără verificare nu redeclarăm nimic: utilajele rămân neatinse și se spune (la prima încercare = sigur nu s-a încercat nimic)
    op.esecuri.push({ text: `tichetele către ${MECANIC} pentru ${defecte.map(numeUtilaj).join(', ')} (starea lor nu s-a putut verifica)`, cert: cert(e) })
    r.neverificate = defecte
    return r
  }
}

async function utilajeDefecte(op, defecteToate, contId) {
  const { client, ctx, info, esecuri } = op
  const numeSite = ctx.numeSite || ''
  // 0) triajul: ce se trimite, ce se completează doar, ce e rezolvat între timp (se spune), ce nu s-a putut verifica (nu se atinge)
  const triaj = await triajUtilaje(op, defecteToate)
  if (triaj.rezolvate.length) info.push(`🔧 ${triaj.rezolvate.map(numeUtilaj).join(', ')}: reparat sau în service între timp (tichetul de avarie a fost închis după declarare) — nu se redeschide tichet. Altă defecțiune? Apasă ✕ din nou.`)
  if (triaj.respinse.length) info.push(`⚠️ ${triaj.respinse.map(numeUtilaj).join(', ')}: tichetul de avarie a fost RESPINS de mecanic după declarare — nu se redeschide automat; vorbește cu el sau apasă ✕ din nou dacă e altă defecțiune.`)
  const defecte = defecteToate.filter(u => triaj.trimite.includes(u) || triaj.completeaza.includes(u))
  if (!defecte.length) return
  const ids = defecte.map(u => u.active_id)
  const lista = defecte.map(numeUtilaj).join(', ')
  // 1) starea în Logistica (Logistica e sursa de adevăr pentru stare): fiecare utilaj trebuie confirmat de rândul întors; doar pentru
  //    avariile TRIMISE acum și doar peste „Functional” (sau utilaj fără rând citit: încercarea spune dacă există); o stare pusă de mecanic
  //    („In service”) nu se rescrie — avaria ajunge la el prin tichet
  const deScris = triaj.trimite.filter(u => triaj.stare[k(u.active_id)] == null || triaj.stare[k(u.active_id)] === 'Functional')
  const laMecanic = triaj.trimite.filter(u => !deScris.includes(u))
  if (laMecanic.length) info.push(`ℹ️ ${laMecanic.map(u => `${numeUtilaj(u)} („${triaj.stare[k(u.active_id)]}”)`).join(', ')}: starea din Logistica rămâne a mecanicului; primește tichetul.`)
  if (deScris.length) {
    try {
      // CAS și la scriere (L01, review r3 P1-2): doar rândurile încă „Functional”; o stare pusă de mecanic între citire și scriere nu e suprascrisă
      const rand = await op.pas(client.from('logistica_active').update({ stare: 'Nefunctional' }).in('id', deScris.map(u => u.active_id)).eq('stare', 'Functional').select('id'))
      const confirmate = new Set((Array.isArray(rand) ? rand : []).map(r => k(r.id)))
      let lipsa = deScris.filter(u => !confirmate.has(k(u.active_id)))
      if (lipsa.length) {
        // 0 rânduri pentru un utilaj: starea s-a schimbat între timp (recitim: „Nefunctional” = deja scrisă; altă stare = a mecanicului, rămâne)
        // sau utilajul nu există / nu e voie (fără rând nici acum: sigur neactualizat)
        const acum = await op.citeste(client.from('logistica_active').select('id, stare').in('id', lipsa.map(u => u.active_id)))
        const stareAcum = {}
        for (const x of (acum || [])) stareAcum[k(x.id)] = x.stare
        const aMecanicului = lipsa.filter(u => stareAcum[k(u.active_id)] != null && stareAcum[k(u.active_id)] !== 'Functional' && stareAcum[k(u.active_id)] !== 'Nefunctional')
        if (aMecanicului.length) info.push(`ℹ️ ${aMecanicului.map(u => `${numeUtilaj(u)} („${stareAcum[k(u.active_id)]}”)`).join(', ')}: starea din Logistica a fost schimbată de mecanic între timp și rămâne a lui; primește tichetul.`)
        lipsa = lipsa.filter(u => stareAcum[k(u.active_id)] !== 'Nefunctional' && !aMecanicului.includes(u))
        if (lipsa.length) esecuri.push({ text: `trecerea pe „Nefuncțional” în Logistică pentru ${lipsa.map(numeUtilaj).join(', ')}`, cert: true })
      }
    } catch (e) {
      esecuri.push({ text: `trecerea pe „Nefuncțional” în Logistică pentru ${deScris.map(numeUtilaj).join(', ')}`, cert: cert(e) })
    }
  }
  // 2) tichetele la mecanic: dedup pe tichetul de AVARIE deschis al utilajului (citit de pe server la fiecare încercare); un tichet de alt
  //    fel (documente lipsă etc.) nu oprește avaria. active_id (text) → { id, resp, status, avarie } al tichetului deschis (existent sau creat
  //    acum). Doar tichetele acestui flux (`avarie`, după marcajul din descriere) primesc atribuirea reconciliată și legătura cu problema de
  //    parc; un tichet de avarie scris de mână doar oprește dublura, nu e modificat
  const tichetPeActiv = {}
  // mecanicul: căutat o singură dată pe încercare, doar dacă trebuie (tichet nou sau tichet al fluxului rămas fără responsabil)
  let mitP = null
  const cautaMit = () => (mitP ||= op.citeste(client.from('profiles').select('id').ilike('name', '%mitrache%').limit(1).maybeSingle()).then(r => r?.id || null))
  try {
    const deschise = await op.citeste(client.from('tichete')
      .select('id, entitate_id, subcategorie, descriere, status, persoana_responsabila').eq('departament', 'logistica').eq('entitate_tip', 'activ')
      .eq('subcategorie', 'avarie_utilaj').in('entitate_id', ids).in('status', STARI_TICHET_DESCHIS).order('id', { ascending: false }))
    for (const t of (deschise || [])) {
      if (!(k(t.entitate_id) in tichetPeActiv)) tichetPeActiv[k(t.entitate_id)] = { id: t.id, resp: t.persoana_responsabila || null, status: t.status, avarie: eFlux(t) }
    }
    const deDeschis = defecte.filter(u => !(k(u.active_id) in tichetPeActiv))
    let create = 0
    if (deDeschis.length) {
      const mitId = await cautaMit()
      const mit = mitId ? { id: mitId } : null
      const ultim = await op.citeste(client.from('tichete').select('numar_tichet').order('id', { ascending: false }).limit(1).maybeSingle())
      let nrCrt = numarUrmator(ultim)
      for (const u of deDeschis) {
        nrCrt += 1
        try {
          const t = await op.pas(client.from('tichete').insert({
            numar_tichet: numarTichet(nrCrt),
            departament: 'logistica', subcategorie: 'avarie_utilaj',
            titlu: `Utilaj defect: ${numeUtilaj(u)}`.slice(0, 90),
            descriere: `${MARCAJ_FLUX} din ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''}.${u.motiv ? '\n\nMotiv: ' + u.motiv : ''}\n\nUtilaj: ${[u.cod, u.inmatriculare, u.nume].filter(Boolean).join(' · ')}`,
            urgenta: 'normal',
            entitate_tip: 'activ', entitate_id: u.active_id,
            entitate_descriere: [u.cod, u.nume].filter(Boolean).join(' '),
            status: mit?.id ? 'atribuit' : 'deschis',
            deschis_de: contId, data_deschidere: new Date().toISOString(),
            persoana_responsabila: mit?.id || null,
            atribuit_de: mit?.id ? contId : null,
            data_atribuire: mit?.id ? new Date().toISOString() : null,
          }).select('id').single())
          if (t?.id == null) throw new EsecPas({ error: { message: 'tichet fără id' } }, false)
          create += 1
          tichetPeActiv[k(u.active_id)] = { id: t.id, resp: mit?.id || null, status: mit?.id ? 'atribuit' : 'deschis', avarie: true }
        } catch (e) {
          esecuri.push({ text: `tichetul către ${MECANIC} pentru ${numeUtilaj(u)}`, cert: cert(e) })
        }
      }
      if (create) info.push(`🎫 ${create} tichet${create > 1 ? 'e' : ''} deschis${create > 1 ? 'e' : ''} la Logistică pt. utilaje defecte.`)
    }
    // responsabilul + atribuirea la mecanic, DOAR pe tichetele de avarie ale fluxului (și pentru cele create data trecută, rămase fără
    // responsabil sau fără atribuire); obiectele din tichetPeActiv se actualizează pe loc (problema de parc folosește apoi același tichet)
    await asiguraResponsabili(op, defecte.map(u => {
      const t = tichetPeActiv[k(u.active_id)]
      if (!t?.avarie) return null
      t.eticheta = `tichetul pentru ${numeUtilaj(u)}`
      return t
    }).filter(Boolean), cautaMit, MECANIC, contId)
  } catch (e) {
    // o citire de dinainte (tichete deschise / mecanic / ultimul număr) a picat: niciun tichet nou nu s-a încercat (la reluare: neconfirmat)
    esecuri.push({ text: `tichetele către ${MECANIC} pentru ${lista}`, cert: cert(e) })
  }
  // 3) Probleme Parc: problemă nouă dacă utilajul nu are una nerezolvată; altfel legătura cu tichetul (dacă lipsește) + o notă pe zi în jurnal
  let prDeschise
  try {
    prDeschise = await op.citeste(client.from('logistica_probleme')
      .select('id, activ_id, tichet_id').in('activ_id', ids).in('status', STARI_PROBLEMA_DESCHISA).order('id', { ascending: false }))
  } catch (e) {
    esecuri.push({ text: `problemele în „Probleme Parc” pentru ${lista}`, cert: cert(e) })
    return
  }
  const prMap = {}
  for (const p of (prDeschise || [])) if (!(k(p.activ_id) in prMap)) prMap[k(p.activ_id)] = p
  let prNoi = 0
  for (const u of defecte) {
    const motiv = text(u.motiv)
    const tk = tichetPeActiv[k(u.active_id)]?.avarie ? tichetPeActiv[k(u.active_id)] : null
    const pr = prMap[k(u.active_id)]
    if (pr) {
      // legătura problemă → tichet: doar dacă lipsește (nu se suprascrie o legătură existentă), cu actualizare condiționată
      if (pr.tichet_id == null && tk?.id != null) {
        try {
          const rand = await op.pas(client.from('logistica_probleme').update({ tichet_id: tk.id }).eq('id', pr.id).is('tichet_id', null).select('id'))
          if (!Array.isArray(rand) || !rand.length) {
            // 0 rânduri: fie a legat-o altcineva între timp (bine), fie nu e voie — se recitește ca să știm
            const acum = await op.citeste(client.from('logistica_probleme').select('tichet_id').eq('id', pr.id).maybeSingle())
            if (acum?.tichet_id == null) esecuri.push({ text: `legătura problemei din „Probleme Parc” cu tichetul pentru ${numeUtilaj(u)}`, cert: true })
          }
        } catch (e) { esecuri.push({ text: `legătura problemei din „Probleme Parc” cu tichetul pentru ${numeUtilaj(u)}`, cert: cert(e) }) }
      }
      try {
        const dejaAzi = await op.citeste(client.from('logistica_probleme_jurnal')
          .select('id').eq('problema_id', pr.id).eq('data', ctx.dataRaport)
          .like('text', 'Semnalat din raportul zilnic%').limit(1))
        if (!dejaAzi?.length) {
          await op.pas(client.from('logistica_probleme_jurnal').insert({
            problema_id: pr.id, data: ctx.dataRaport,
            text: `Semnalat din raportul zilnic${numeSite ? ' — ' + numeSite : ''}${motiv ? ': ' + motiv : ''}`,
            created_by: contId,
          }))
        }
      } catch (e) { esecuri.push({ text: `nota din „Probleme Parc” pentru ${numeUtilaj(u)}`, cert: cert(e) }) }
    } else {
      try {
        await op.pas(client.from('logistica_probleme').insert({
          activ_id: u.active_id,
          titlu: (motiv || `Defect raportat din șantier — ${u.cod || u.nume}`).slice(0, 120),
          descriere: `${MARCAJ_FLUX} din ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''}.${motiv ? '\nMotiv: ' + motiv : ''}\nUtilaj: ${[u.cod, u.inmatriculare, u.nume].filter(Boolean).join(' · ')}`,
          status: 'deschisa', severitate: 'major',
          locatie: numeSite || null, sursa: 'raport',
          tichet_id: tk?.id ?? null,
          data_deschidere: aziBucuresti(), created_by: contId,
        }))
        prNoi += 1
      } catch (e) { esecuri.push({ text: `problema în „Probleme Parc” pentru ${numeUtilaj(u)}`, cert: cert(e) }) }
    }
  }
  if (prNoi) info.push(`🔧 ${prNoi} ${prNoi > 1 ? 'probleme noi' : 'problemă nouă'} în Probleme Parc.`)
}

async function aprovizionareAchizitii(op, aprov, contId) {
  const { client, ctx, info, esecuri } = op
  const ce = `cererea de aprovizionare către ${ACHIZITII}`
  if (ctx.raportId == null) { esecuri.push({ text: ce, cert: true }); return }
  const numeSite = ctx.numeSite || ''
  const descr = `Cerere de aprovizionare din raportul zilnic ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''} (${op.autor ?? ctx.autor ?? '?'}):\n\n${aprov}`
  // ce s-a cerut = textul de după antet; antetul (autorul, șantierul) nu face parte din necesar (review r2 P1-4: alt manager, același necesar ≠ cerere nouă)
  const necesarDin = d => { const s = String(d ?? ''); const i = s.indexOf('\n\n'); return text(i >= 0 ? s.slice(i + 2) : s) }
  const acelasiNecesar = t => necesarDin(t?.descriere) === aprov
  let kosP = null
  const cautaKos = () => (kosP ||= op.citeste(client.from('profiles').select('id').ilike('name', '%kostas%').limit(1).maybeSingle()).then(r => r?.id || null))
  // aprovizionarea pe care o trimitem e tot cea SALVATĂ acum în raport? (altă salvare între timp → cererea o trimite salvarea aceea, nu noi;
  // review r3 P1-3: A citea cererea deja scrisă de B cu 80 și o „actualiza” la 50). Raport negăsit = nu știm (L05): eșec, cert doar la prima încercare.
  const raportTotAlNostru = async () => {
    const rap = await op.citeste(client.from('rapoarte_zilnice').select('aprovizionare').eq('id', ctx.raportId).maybeSingle())
    if (!rap) { esecuri.push({ text: `actualizarea cererii de aprovizionare la ${ACHIZITII} (raportul salvat nu mai e găsit)`, cert: op.certCitire }); return false }
    if (text(rap.aprovizionare) !== aprov) { info.push('ℹ️ Cererea de aprovizionare a fost schimbată între timp de altă salvare a raportului: urmează ultima salvare.'); return false }
    return true
  }
  let tExist
  try {
    // un singur tichet pe raport: cel mai nou legat de raport (dedup pe server, la fiecare încercare)
    tExist = await op.citeste(client.from('tichete')
      .select('id, status, descriere, persoana_responsabila').eq('entitate_tip', 'raport_aprovizionare').eq('entitate_id', ctx.raportId)
      .order('id', { ascending: false }).limit(1).maybeSingle())
  } catch (e) { esecuri.push({ text: ce, cert: cert(e) }); return }
  // cererea raportului e deja închisă la Achiziții: cu același text nu mai e nimic de făcut; cu alt text (re-editare după închidere) nevoia
  // nouă nu e acoperită → cerere nouă (o cerere închisă nu se modifică)
  const inchisa = t => t && STARI_TICHET_INCHIS.includes(t.status)
  if (inchisa(tExist)) {
    if (acelasiNecesar(tExist)) { info.push('🛒 Cererea de aprovizionare a raportului e deja închisă la Achiziții (același necesar).'); return }
    info.push('🛒 Cererea anterioară a raportului era închisă la Achiziții: se deschide una nouă cu textul actual.')
    tExist = null
  }
  let tichet = null
  if (tExist) {
    if (acelasiNecesar(tExist)) {
      info.push('🛒 Cererea de aprovizionare e deja la Achiziții, neschimbată.')
      tichet = { id: tExist.id, resp: tExist.persoana_responsabila || null, status: tExist.status }
    } else {
      try {
        // cererea are alt necesar decât al nostru: înainte să scriem peste el, raportul salvat trebuie să fie tot al nostru (altfel necesarul
        // din cerere e al salvării mai noi)
        if (!(await raportTotAlNostru())) return
        // CAS pe stare ȘI pe descrierea citită (L01): o închidere sau o altă actualizare (alt telefon, review r2 P1-3) dintre citire și
        // scriere nu e suprascrisă — 0 rânduri = recitim și decidem
        let q = client.from('tichete').update({ descriere: descr }).eq('id', tExist.id).in('status', STARI_TICHET_DESCHIS)
        q = tExist.descriere == null ? q.is('descriere', null) : q.eq('descriere', tExist.descriere)
        const rand = await op.pas(q.select('id'))
        if (Array.isArray(rand) && rand.length === 1) {
          info.push('🛒 Cererea de aprovizionare a fost actualizată la Achiziții.')
          tichet = { id: tExist.id, resp: tExist.persoana_responsabila || null, status: tExist.status }
        } else {
          const acum = await op.citeste(client.from('tichete').select('status, descriere').eq('id', tExist.id).maybeSingle())
          if (inchisa(acum)) {
            // închisă între timp: ca mai sus (cerere nouă doar dacă necesarul diferă)
            if (acelasiNecesar(acum)) { info.push('🛒 Cererea de aprovizionare a raportului a fost închisă la Achiziții între timp (același necesar).'); return }
            info.push('🛒 Cererea anterioară a raportului a fost închisă la Achiziții între timp: se deschide una nouă cu textul actual.')
          } else if (acum && acelasiNecesar(acum)) {
            info.push('🛒 Cererea de aprovizionare e deja la Achiziții, neschimbată.')          // scrisă între timp cu același necesar
            tichet = { id: tExist.id, resp: tExist.persoana_responsabila || null, status: acum.status }
          } else if (acum) {
            // descrierea s-a schimbat între timp cu ALT necesar: urmează ultima salvare a raportului — dacă aprovizionarea salvată nu mai e a
            // noastră, o trimite salvarea aceea (nu scriem peste); dacă e tot a noastră, scrierea n-a trecut (sigur) → la reîncercare
            if (!(await raportTotAlNostru())) return
            esecuri.push({ text: `actualizarea cererii de aprovizionare la ${ACHIZITII}`, cert: true }); return
          } else { esecuri.push({ text: `actualizarea cererii de aprovizionare la ${ACHIZITII} (cererea nu mai e găsită)`, cert: true }); return }
        }
      } catch (e) { esecuri.push({ text: `actualizarea cererii de aprovizionare la ${ACHIZITII}`, cert: cert(e) }); return }
    }
  }
  if (!tichet) {
    let kos, ultim
    try {
      kos = { id: await cautaKos() }
      ultim = await op.citeste(client.from('tichete').select('numar_tichet').order('id', { ascending: false }).limit(1).maybeSingle())
    } catch (e) { esecuri.push({ text: ce, cert: cert(e) }); return }
    try {
      const t = await op.pas(client.from('tichete').insert({
        numar_tichet: numarTichet(numarUrmator(ultim) + 1),
        departament: 'comercial', subcategorie: 'aprovizionare_santier',
        titlu: `Aprovizionare materiale${numeSite ? ' — ' + numeSite : ''} (${ctx.dataRaport})`.slice(0, 90),
        descriere: descr, urgenta: 'normal',
        entitate_tip: 'raport_aprovizionare', entitate_id: ctx.raportId,
        entitate_descriere: numeSite || null,
        status: kos?.id ? 'atribuit' : 'deschis',
        deschis_de: contId, data_deschidere: new Date().toISOString(),
        persoana_responsabila: kos?.id || null,
        atribuit_de: kos?.id ? contId : null,
        data_atribuire: kos?.id ? new Date().toISOString() : null,
      }).select('id').single())
      if (t?.id == null) throw new EsecPas({ error: { message: 'tichet fără id' } }, false)
      // „a plecat la Kostas” doar dacă tichetul e chiar al lui; fără responsabil e doar deschis la Comercial (și se raportează mai jos)
      info.push(kos?.id ? '🛒 Cererea de aprovizionare a plecat la Kostas (Achiziții).' : '🛒 Cererea de aprovizionare a fost deschisă la Comercial.')
      tichet = { id: t.id, resp: kos?.id || null, status: kos?.id ? 'atribuit' : 'deschis' }
    } catch (e) { esecuri.push({ text: ce, cert: cert(e) }); return }
  }
  // responsabilul + atribuirea la Achiziții: și pentru cererea creată data trecută, rămasă fără responsabil sau fără atribuire
  await asiguraResponsabili(op, [{ ...tichet, eticheta: 'cererea de aprovizionare' }], cautaKos, ACHIZITII, contId)
}

/**
 * Mesajul de pe ecran după salvare. avert = ceva NU a plecat (sau nu e confirmat): mesajul rămâne pe ecran până îl închide omul.
 * → { ok, avert, text }
 */
export function mesajDupaSalvare({ actualizat, reluare = false, info = [], esecuri = [], butonReluare = 'Reîncearcă tichetele' }) {
  const cap = reluare ? '✅ Gata: tichetele raportului sunt trimise.' : actualizat ? '✅ Raport actualizat!' : '✅ Raport trimis cu succes!'
  if (!esecuri.length) return { ok: true, avert: false, text: [cap, ...info].join(' ') }
  const sigure = esecuri.filter(e => e.cert).map(e => e.text)
  const neconf = esecuri.filter(e => !e.cert).map(e => e.text)
  const randuri = [actualizat ? '✅ Raportul e salvat (actualizat).' : '✅ Raportul e salvat.', ...info]
  if (sigure.length) randuri.push(`⚠️ NU au plecat: ${sigure.join('; ')}.`)
  if (neconf.length) randuri.push(`⚠️ Neconfirmate (poate au plecat, poate nu): ${neconf.join('; ')}.`)
  // butonul care reia tichetele: „Reîncearcă tichetele” (doar tichetele) sau, când ecranul rămâne cu modificări netrimise, „Actualizează raportul”
  randuri.push(`Apasă „${butonReluare}” (nu se dublează nimic) sau anunță telefonic.`)
  return { ok: false, avert: true, text: randuri.join('\n') }
}
