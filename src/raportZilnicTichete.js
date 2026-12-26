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
import { aziBucuresti } from './lib/service.js'

export const STARI_TICHET_DESCHIS = ['deschis', 'in_analiza', 'atribuit', 'in_lucru']
export const STARI_TICHET_INCHIS = ['rezolvat', 'confirmat', 'inchis', 'respins']
export const STARI_PROBLEMA_DESCHISA = ['deschisa', 'in_lucru', 'asteapta_piese', 'asteapta_service']

const MECANIC = 'mecanic (Mitrache)'
const ACHIZITII = 'Kostas (Achiziții)'

// un pas eșuat. `cert` = știm sigur că scrierea NU s-a făcut: o CITIRE eșuată (nimic nu s-a încercat după ea) sau un refuz 4xx al serverului.
// Altfel (scriere cu rețea căzută, 5xx, excepție) scrierea poate să fi ajuns: e „neconfirmată”, iar reluarea o găsește prin citirea de dinainte.
class EsecPas extends Error {
  constructor(r, citire) {
    super(r?.error?.message || 'eroare')
    this.cert = citire || (Number.isInteger(r?.status) && r.status >= 400 && r.status < 500)
  }
}
/** așteaptă o cerere Supabase; `error` (sau lipsa răspunsului) = excepție; întoarce `data`. O excepție aruncată de client (rețea) = necunoscut */
async function pas(cerere, { citire = false } = {}) {
  let r
  try { r = await cerere } catch (e) { const x = new EsecPas({ error: { message: e?.message } }, citire); throw x }
  if (!r || r.error) throw new EsecPas(r, citire)
  return r.data ?? null
}
const citeste = cerere => pas(cerere, { citire: true })
const cert = e => (e instanceof EsecPas ? e.cert : false)

const numeUtilaj = u => u.cod || u.inmatriculare || u.nume || 'utilaj fără nume'
const numarUrmator = ultim => (parseInt(String(ultim?.numar_tichet || '').replace(/\D/g, ''), 10) % 10000 || 0)
const numarTichet = nr => `TKT-${new Date().getFullYear()}-${String(nr).padStart(4, '0')}`
const k = v => String(v)

/**
 * Trimite tichetele / problemele de parc ale unui raport salvat. Nu aruncă niciodată.
 * ctx = { raportId, dataRaport, numeSite, autor, utilaje: [{ active_id, cod, inmatriculare, nume, stare, motiv }], aprovizionare }
 * (valorile din salvarea făcută, nu din formularul de acum)
 * → { info: [texte de succes], esecuri: [{ text, cert }] } — cert = sigur nu a plecat; altfel neconfirmat (poate să fi plecat)
 */
export async function trimiteTicheteRaport(client, ctx) {
  const info = [], esecuri = []
  try {
    const defecte = (ctx.utilaje || []).filter(u => u && u.active_id != null && u.stare === 'nefunctional')
    const aprov = String(ctx.aprovizionare || '').trim()
    if (!defecte.length && !aprov) return { info, esecuri }
    // contul: o singură dată, din sesiunea curentă (fără el nu se scrie nimic: tichetul ar fi fără autor, iar serverul l-ar refuza oricum)
    let contId = null
    try {
      const { data, error } = await client.auth.getSession()
      if (!error) contId = data?.session?.user?.id || null
    } catch { contId = null }
    if (!contId) {
      if (defecte.length) esecuri.push({ text: `tichetele către ${MECANIC} pentru ${defecte.map(numeUtilaj).join(', ')} (nu ești conectat)`, cert: true })
      if (aprov) esecuri.push({ text: `cererea de aprovizionare către ${ACHIZITII} (nu ești conectat)`, cert: true })
      return { info, esecuri }
    }
    if (defecte.length) await utilajeDefecte(client, ctx, defecte, contId, info, esecuri)
    if (aprov) await aprovizionareAchizitii(client, ctx, aprov, contId, info, esecuri)
  } catch (e) {
    // plasă de siguranță: o eroare neprevăzută în cod nu devine „succes” tăcut
    esecuri.push({ text: 'tichetele raportului (eroare neașteptată)', cert: false })
  }
  return { info, esecuri }
}

/**
 * Atribuirea tichet–responsabil (tichete_asignati) pentru tichetele date: citește ce există și inserează DOAR ce lipsește (reluarea
 * completează o atribuire eșuată data trecută). tichete = [{ id, resp, eticheta }]; resp = persoana_responsabila a tichetului.
 */
async function reconciliazaAtribuiri(client, tichete, catre, esecuri) {
  const deVazut = tichete.filter(t => t.id != null && t.resp)
  if (!deVazut.length) return
  let exista
  try {
    exista = await citeste(client.from('tichete_asignati').select('tichet_id, profile_id').in('tichet_id', deVazut.map(t => t.id)))
  } catch (e) {
    esecuri.push({ text: `atribuirea către ${catre} pentru ${deVazut.map(t => t.eticheta).join(', ')} (nu s-a putut verifica)`, cert: true })
    return
  }
  const are = new Set((exista || []).map(a => `${k(a.tichet_id)}|${k(a.profile_id)}`))
  for (const t of deVazut) {
    if (are.has(`${k(t.id)}|${k(t.resp)}`)) continue
    try { await pas(client.from('tichete_asignati').insert({ tichet_id: t.id, profile_id: t.resp })) }
    catch (e) { esecuri.push({ text: `atribuirea către ${catre} a tichetului pentru ${t.eticheta} (tichetul e deschis, dar nu apare la el)`, cert: cert(e) }) }
  }
}

/**
 * Responsabilul tichetelor acestui flux, apoi atribuirea. Un tichet fără responsabil (profilul lui nu a fost găsit la creare) NU e „plecat la
 * el”: se raportează, iar reluarea caută din nou responsabilul și îl completează DOAR dacă tichetul e tot „deschis” și fără responsabil
 * (actualizare condiționată; altfel l-a preluat cineva între timp și nu se atinge). tichete = [{ id, resp, status, eticheta }];
 * cautaDest() = id-ul profilului responsabil (null = negăsit; excepție = citire eșuată).
 */
async function asiguraResponsabili(client, tichete, cautaDest, catre, contId, esecuri) {
  for (const t of tichete) {
    if (t.id == null || t.resp || t.status !== 'deschis') continue
    let dest
    try { dest = await cautaDest() } catch (e) {
      esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta} (responsabilul nu s-a putut citi; e deschis fără responsabil)`, cert: true })
      continue
    }
    if (!dest) {
      esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta} (contul lui nu a fost găsit; e deschis fără responsabil)`, cert: true })
      continue
    }
    try {
      const acum = new Date().toISOString()
      const rand = await pas(client.from('tichete')
        .update({ persoana_responsabila: dest, status: 'atribuit', atribuit_de: contId, data_atribuire: acum })
        .eq('id', t.id).eq('status', 'deschis').is('persoana_responsabila', null).select('id'))
      if (Array.isArray(rand) && rand.length === 1) { t.resp = dest; t.status = 'atribuit'; continue }
      // 0 rânduri: preluat de altcineva între timp (bine, nu se suprascrie) sau nu e voie — se recitește ca să știm
      const r = await citeste(client.from('tichete').select('persoana_responsabila, status').eq('id', t.id).maybeSingle())
      if (r && (r.persoana_responsabila || r.status !== 'deschis')) { t.resp = r.persoana_responsabila || null; t.status = r.status; continue }
      esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta} (e deschis fără responsabil)`, cert: true })
    } catch (e) { esecuri.push({ text: `atribuirea către ${catre} pentru ${t.eticheta}`, cert: cert(e) }) }
  }
  await reconciliazaAtribuiri(client, tichete, catre, esecuri)
}

async function utilajeDefecte(client, ctx, defecte, contId, info, esecuri) {
  const ids = defecte.map(u => u.active_id)
  const lista = defecte.map(numeUtilaj).join(', ')
  const numeSite = ctx.numeSite || ''
  // 1) starea în Logistica (Logistica e sursa de adevăr pentru stare): fiecare utilaj trebuie confirmat de rândul întors
  try {
    const rand = await pas(client.from('logistica_active').update({ stare: 'Nefunctional' }).in('id', ids).select('id'))
    const confirmate = new Set((Array.isArray(rand) ? rand : []).map(r => k(r.id)))
    const lipsa = defecte.filter(u => !confirmate.has(k(u.active_id)))
    // scrierea a răspuns, dar fără rândul utilajului = utilajul nu a fost actualizat (nu există / nu e voie): sigur
    if (lipsa.length) esecuri.push({ text: `trecerea pe „Nefuncțional” în Logistică pentru ${lipsa.map(numeUtilaj).join(', ')}`, cert: true })
  } catch (e) {
    esecuri.push({ text: `trecerea pe „Nefuncțional” în Logistică pentru ${lista}`, cert: cert(e) })
  }
  // 2) tichetele la mecanic: dedup pe tichetul DESCHIS al utilajului (citit de pe server la fiecare încercare)
  // active_id (text) → { id, resp, avarie } al tichetului deschis (existent sau creat acum). Doar tichetele de avarie (create de acest flux)
  // primesc atribuirea reconciliată și legătura cu problema de parc; un alt tichet deschis pe utilaj doar oprește dublura, nu e modificat
  const tichetPeActiv = {}
  // mecanicul: căutat o singură dată pe încercare, doar dacă trebuie (tichet nou sau tichet al fluxului rămas fără responsabil)
  let mitP = null
  const cautaMit = () => (mitP ||= citeste(client.from('profiles').select('id').ilike('name', '%mitrache%').limit(1).maybeSingle()).then(r => r?.id || null))
  try {
    const deschise = await citeste(client.from('tichete')
      .select('id, entitate_id, subcategorie, status, persoana_responsabila').eq('departament', 'logistica').eq('entitate_tip', 'activ')
      .in('entitate_id', ids).in('status', STARI_TICHET_DESCHIS).order('id', { ascending: false }))
    for (const t of (deschise || [])) {
      const avarie = t.subcategorie === 'avarie_utilaj'
      if (!(k(t.entitate_id) in tichetPeActiv)) tichetPeActiv[k(t.entitate_id)] = { id: t.id, resp: t.persoana_responsabila || null, status: t.status, avarie }
    }
    const deDeschis = defecte.filter(u => !(k(u.active_id) in tichetPeActiv))
    let create = 0
    if (deDeschis.length) {
      const mitId = await cautaMit()
      const mit = mitId ? { id: mitId } : null
      const ultim = await citeste(client.from('tichete').select('numar_tichet').order('id', { ascending: false }).limit(1).maybeSingle())
      let nrCrt = numarUrmator(ultim)
      for (const u of deDeschis) {
        nrCrt += 1
        try {
          const t = await pas(client.from('tichete').insert({
            numar_tichet: numarTichet(nrCrt),
            departament: 'logistica', subcategorie: 'avarie_utilaj',
            titlu: `Utilaj defect: ${numeUtilaj(u)}`.slice(0, 90),
            descriere: `Raportat NEFUNCȚIONAL în raportul zilnic din ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''}.${u.motiv ? '\n\nMotiv: ' + u.motiv : ''}\n\nUtilaj: ${[u.cod, u.inmatriculare, u.nume].filter(Boolean).join(' · ')}`,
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
    // responsabilul + atribuirea la mecanic, DOAR pe tichetele de avarie ale utilajelor (și pentru cele create data trecută, rămase fără
    // responsabil sau fără atribuire); obiectele din tichetPeActiv se actualizează pe loc (problema de parc folosește apoi același tichet)
    await asiguraResponsabili(client, defecte.map(u => {
      const t = tichetPeActiv[k(u.active_id)]
      if (!t?.avarie) return null
      t.eticheta = `tichetul pentru ${numeUtilaj(u)}`
      return t
    }).filter(Boolean), cautaMit, MECANIC, contId, esecuri)
  } catch (e) {
    // o citire de dinainte (tichete deschise / mecanic / ultimul număr) a picat: niciun tichet nou nu s-a încercat
    esecuri.push({ text: `tichetele către ${MECANIC} pentru ${lista}`, cert: true })
  }
  // 3) Probleme Parc: problemă nouă dacă utilajul nu are una nerezolvată; altfel legătura cu tichetul (dacă lipsește) + o notă pe zi în jurnal
  let prDeschise
  try {
    prDeschise = await citeste(client.from('logistica_probleme')
      .select('id, activ_id, tichet_id').in('activ_id', ids).in('status', STARI_PROBLEMA_DESCHISA).order('id', { ascending: false }))
  } catch (e) {
    esecuri.push({ text: `problemele în „Probleme Parc” pentru ${lista}`, cert: true })
    return
  }
  const prMap = {}
  for (const p of (prDeschise || [])) if (!(k(p.activ_id) in prMap)) prMap[k(p.activ_id)] = p
  let prNoi = 0
  for (const u of defecte) {
    const motiv = (u.motiv || '').trim()
    const tk = tichetPeActiv[k(u.active_id)]?.avarie ? tichetPeActiv[k(u.active_id)] : null
    const pr = prMap[k(u.active_id)]
    if (pr) {
      // legătura problemă → tichet: doar dacă lipsește (nu se suprascrie o legătură existentă), cu actualizare condiționată
      if (pr.tichet_id == null && tk?.id != null) {
        try {
          const rand = await pas(client.from('logistica_probleme').update({ tichet_id: tk.id }).eq('id', pr.id).is('tichet_id', null).select('id'))
          if (!Array.isArray(rand) || !rand.length) {
            // 0 rânduri: fie a legat-o altcineva între timp (bine), fie nu e voie — se recitește ca să știm
            const acum = await citeste(client.from('logistica_probleme').select('tichet_id').eq('id', pr.id).maybeSingle())
            if (acum?.tichet_id == null) esecuri.push({ text: `legătura problemei din „Probleme Parc” cu tichetul pentru ${numeUtilaj(u)}`, cert: true })
          }
        } catch (e) { esecuri.push({ text: `legătura problemei din „Probleme Parc” cu tichetul pentru ${numeUtilaj(u)}`, cert: cert(e) }) }
      }
      try {
        const dejaAzi = await citeste(client.from('logistica_probleme_jurnal')
          .select('id').eq('problema_id', pr.id).eq('data', ctx.dataRaport)
          .like('text', 'Semnalat din raportul zilnic%').limit(1))
        if (!dejaAzi?.length) {
          await pas(client.from('logistica_probleme_jurnal').insert({
            problema_id: pr.id, data: ctx.dataRaport,
            text: `Semnalat din raportul zilnic${numeSite ? ' — ' + numeSite : ''}${motiv ? ': ' + motiv : ''}`,
            created_by: contId,
          }))
        }
      } catch (e) { esecuri.push({ text: `nota din „Probleme Parc” pentru ${numeUtilaj(u)}`, cert: cert(e) }) }
    } else {
      try {
        await pas(client.from('logistica_probleme').insert({
          activ_id: u.active_id,
          titlu: (motiv || `Defect raportat din șantier — ${u.cod || u.nume}`).slice(0, 120),
          descriere: `Raportat NEFUNCȚIONAL în raportul zilnic din ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''}.${motiv ? '\nMotiv: ' + motiv : ''}\nUtilaj: ${[u.cod, u.inmatriculare, u.nume].filter(Boolean).join(' · ')}`,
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

async function aprovizionareAchizitii(client, ctx, aprov, contId, info, esecuri) {
  const ce = `cererea de aprovizionare către ${ACHIZITII}`
  if (ctx.raportId == null) { esecuri.push({ text: ce, cert: true }); return }
  const numeSite = ctx.numeSite || ''
  const descr = `Cerere de aprovizionare din raportul zilnic ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''} (${ctx.autor || '?'}):\n\n${aprov}`
  let kosP = null
  const cautaKos = () => (kosP ||= citeste(client.from('profiles').select('id').ilike('name', '%kostas%').limit(1).maybeSingle()).then(r => r?.id || null))
  let tExist
  try {
    // un singur tichet pe raport: cel mai nou legat de raport (dedup pe server, la fiecare încercare)
    tExist = await citeste(client.from('tichete')
      .select('id, status, persoana_responsabila').eq('entitate_tip', 'raport_aprovizionare').eq('entitate_id', ctx.raportId)
      .order('id', { ascending: false }).limit(1).maybeSingle())
  } catch (e) { esecuri.push({ text: ce, cert: true }); return }
  if (tExist && STARI_TICHET_INCHIS.includes(tExist.status)) return   // cererea raportului a fost deja închisă la Achiziții (ca până acum)
  let tichet = null
  if (tExist) {
    try {
      const rand = await pas(client.from('tichete').update({ descriere: descr }).eq('id', tExist.id).select('id'))
      if (Array.isArray(rand) && rand.length === 1) info.push(`🛒 Cererea de aprovizionare a fost actualizată${tExist.persoana_responsabila ? ' la Kostas' : ''}.`)
      else esecuri.push({ text: `actualizarea cererii de aprovizionare la ${ACHIZITII}`, cert: true })   // răspuns fără rând = neactualizat
    } catch (e) { esecuri.push({ text: `actualizarea cererii de aprovizionare la ${ACHIZITII}`, cert: cert(e) }) }
    tichet = { id: tExist.id, resp: tExist.persoana_responsabila || null, status: tExist.status }
  } else {
    let kos, ultim
    try {
      kos = { id: await cautaKos() }
      ultim = await citeste(client.from('tichete').select('numar_tichet').order('id', { ascending: false }).limit(1).maybeSingle())
    } catch (e) { esecuri.push({ text: ce, cert: true }); return }
    try {
      const t = await pas(client.from('tichete').insert({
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
  await asiguraResponsabili(client, [{ ...tichet, eticheta: 'cererea de aprovizionare' }], cautaKos, ACHIZITII, contId, esecuri)
}

/**
 * Mesajul de pe ecran după salvare. avert = ceva NU a plecat (sau nu e confirmat): mesajul rămâne pe ecran până îl închide omul.
 * → { ok, avert, text }
 */
export function mesajDupaSalvare({ actualizat, reluare = false, info = [], esecuri = [] }) {
  const cap = reluare ? '✅ Gata: tichetele raportului sunt trimise.' : actualizat ? '✅ Raport actualizat!' : '✅ Raport trimis cu succes!'
  if (!esecuri.length) return { ok: true, avert: false, text: [cap, ...info].join(' ') }
  const sigure = esecuri.filter(e => e.cert).map(e => e.text)
  const neconf = esecuri.filter(e => !e.cert).map(e => e.text)
  const randuri = [actualizat ? '✅ Raportul e salvat (actualizat).' : '✅ Raportul e salvat.', ...info]
  if (sigure.length) randuri.push(`⚠️ NU au plecat: ${sigure.join('; ')}.`)
  if (neconf.length) randuri.push(`⚠️ Neconfirmate (poate au plecat, poate nu): ${neconf.join('; ')}.`)
  randuri.push('Apasă „Reîncearcă tichetele” (nu se dublează nimic) sau anunță telefonic.')
  return { ok: false, avert: true, text: randuri.join('\n') }
}
