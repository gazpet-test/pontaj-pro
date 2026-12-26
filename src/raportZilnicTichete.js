// raportZilnicTichete.js — ce pleacă automat după salvarea raportului zilnic (/m, ecranul RaportZilnic din AppMobilManageri.jsx):
//   - utilaj bifat „✕ nefuncțional” → starea „Nefunctional” în Logistica + tichet la mecanic (Mitrache, decizie Răzvan 04.08.2026)
//     + problemă în „Probleme Parc” (19.08.2026);
//   - text la „🛒 Aprovizionare materiale” → tichet la Achiziții (Kostas, todo #982), unul pe raport (la re-editare se actualizează).
// Raportul e DEJA salvat când se ajunge aici: nimic de aici nu-l blochează. Dar FIECARE pas care dă eroare (întoarsă de Supabase în
// `error` sau aruncată) se spune pe ecran, ca omul să știe că tichetul NU a plecat (până acum eroarea ajungea doar în consolă și ecranul
// spunea „succes”). Reluarea e sigură: înaintea oricărei creări se citește de pe server ce există deja deschis (tichet pe utilaj, tichet pe
// raport, problemă de parc, nota de azi din jurnal), deci a doua încercare completează doar ce lipsește.
// Contul (autorul tichetelor) se ia O DATĂ, din sesiunea curentă — aceeași al cărei token pleacă la fiecare scriere de mai jos.

export const STARI_TICHET_DESCHIS = ['deschis', 'in_analiza', 'atribuit', 'in_lucru']
export const STARI_TICHET_INCHIS = ['rezolvat', 'confirmat', 'inchis', 'respins']
export const STARI_PROBLEMA_DESCHISA = ['deschisa', 'in_lucru', 'asteapta_piese', 'asteapta_service']

const MECANIC = 'mecanic (Mitrache)'
const ACHIZITII = 'Kostas (Achiziții)'

// un pas cu eroare: `cert` = știm sigur că scrierea NU s-a făcut (o citire eșuată sau un refuz 4xx al serverului); altfel (rețea, 5xx,
// excepție) scrierea poate să fi ajuns — reluarea o găsește prin citirea de dinainte și nu o dublează
class EsecPas extends Error {
  constructor(r) {
    super(r?.error?.message || 'eroare')
    this.cert = Number.isInteger(r?.status) && r.status >= 400 && r.status < 500
  }
}
/** așteaptă o cerere Supabase; `error` (sau lipsa răspunsului) = excepție; întoarce `data` */
async function pas(cerere) {
  const r = await cerere
  if (!r || r.error) throw new EsecPas(r)
  return r.data ?? null
}
const sigurNeplecat = e => e instanceof EsecPas && e.cert

const aziIso = () => new Date().toISOString().slice(0, 10)
const numeUtilaj = u => u.cod || u.inmatriculare || u.nume || 'utilaj fără nume'
const numarUrmator = ultim => (parseInt(String(ultim?.numar_tichet || '').replace(/\D/g, ''), 10) % 10000 || 0)
const numarTichet = nr => `TKT-${new Date().getFullYear()}-${String(nr).padStart(4, '0')}`

/**
 * Trimite tichetele / problemele de parc ale unui raport salvat. Nu aruncă niciodată.
 * ctx = { raportId, dataRaport, numeSite, autor, utilaje: [{ active_id, cod, inmatriculare, nume, stare, motiv }], aprovizionare }
 * (valorile din salvarea făcută, nu din formularul de acum)
 * → { info: [texte de succes], esecuri: [{ text, cert }] } — cert = sigur nu a plecat; altfel neconfirmat (poate să fi plecat)
 */
export async function trimiteTicheteRaport(client, ctx) {
  const info = [], esecuri = []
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
  return { info, esecuri }
}

async function utilajeDefecte(client, ctx, defecte, contId, info, esecuri) {
  const ids = defecte.map(u => u.active_id)
  const lista = defecte.map(numeUtilaj).join(', ')
  const numeSite = ctx.numeSite || ''
  // 1) starea în Logistica (Logistica e sursa de adevăr pentru stare)
  try {
    const rand = await pas(client.from('logistica_active').update({ stare: 'Nefunctional' }).in('id', ids).select('id'))
    if (!Array.isArray(rand) || rand.length !== new Set(ids.map(String)).size) throw new EsecPas({ error: { message: 'nu toate utilajele au fost actualizate' }, status: 400 })
  } catch (e) {
    esecuri.push({ text: `trecerea pe „Nefuncțional” în Logistică pentru ${lista}`, cert: sigurNeplecat(e) })
  }
  // 2) tichetele la mecanic: dedup pe tichetul DESCHIS al utilajului (citit de pe server la fiecare încercare)
  const tichetPeActiv = {}   // active_id (text) → id-ul tichetului deschis (existent sau creat acum): se leagă la problema de parc
  try {
    const deschise = await pas(client.from('tichete')
      .select('id, entitate_id').eq('departament', 'logistica').eq('entitate_tip', 'activ')
      .in('entitate_id', ids).in('status', STARI_TICHET_DESCHIS).order('id', { ascending: false }))
    for (const t of (deschise || [])) if (!(String(t.entitate_id) in tichetPeActiv)) tichetPeActiv[String(t.entitate_id)] = t.id
    const deDeschis = defecte.filter(u => !(String(u.active_id) in tichetPeActiv))
    if (deDeschis.length) {
      const mit = await pas(client.from('profiles').select('id').ilike('name', '%mitrache%').limit(1).maybeSingle())
      const ultim = await pas(client.from('tichete').select('numar_tichet').order('id', { ascending: false }).limit(1).maybeSingle())
      let nrCrt = numarUrmator(ultim)
      let create = 0
      for (const u of deDeschis) {
        nrCrt += 1
        let t
        try {
          t = await pas(client.from('tichete').insert({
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
          if (!t?.id) throw new EsecPas({ error: { message: 'tichet fără id' } })
        } catch (e) {
          esecuri.push({ text: `tichetul către ${MECANIC} pentru ${numeUtilaj(u)}`, cert: sigurNeplecat(e) })
          continue
        }
        create += 1
        tichetPeActiv[String(u.active_id)] = t.id
        if (mit?.id) {
          try { await pas(client.from('tichete_asignati').insert({ tichet_id: t.id, profile_id: mit.id })) }
          catch (e) { esecuri.push({ text: `atribuirea către ${MECANIC} a tichetului pentru ${numeUtilaj(u)} (tichetul s-a deschis, dar nu apare la el)`, cert: sigurNeplecat(e) }) }
        }
      }
      if (create) info.push(`🎫 ${create} tichet${create > 1 ? 'e' : ''} deschis${create > 1 ? 'e' : ''} la Logistică pt. utilaje defecte.`)
    }
  } catch (e) {
    // citirea de dinainte (tichete deschise / mecanic / ultimul număr) a picat: niciun tichet nou nu s-a încercat
    esecuri.push({ text: `tichetele către ${MECANIC} pentru ${lista}`, cert: true })
  }
  // 3) Probleme Parc: problemă nouă dacă utilajul nu are una nerezolvată; altfel o notă în jurnal, o singură dată pe zi
  try {
    const prDeschise = await pas(client.from('logistica_probleme')
      .select('id, activ_id').in('activ_id', ids).in('status', STARI_PROBLEMA_DESCHISA))
    const prMap = {}
    for (const p of (prDeschise || [])) if (!(String(p.activ_id) in prMap)) prMap[String(p.activ_id)] = p.id
    let prNoi = 0
    for (const u of defecte) {
      const motiv = (u.motiv || '').trim()
      const k = String(u.active_id)
      try {
        if (prMap[k]) {
          const dejaAzi = await pas(client.from('logistica_probleme_jurnal')
            .select('id').eq('problema_id', prMap[k]).eq('data', ctx.dataRaport)
            .like('text', 'Semnalat din raportul zilnic%').limit(1))
          if (!dejaAzi?.length) {
            await pas(client.from('logistica_probleme_jurnal').insert({
              problema_id: prMap[k], data: ctx.dataRaport,
              text: `Semnalat din raportul zilnic${numeSite ? ' — ' + numeSite : ''}${motiv ? ': ' + motiv : ''}`,
              created_by: contId,
            }))
          }
        } else {
          await pas(client.from('logistica_probleme').insert({
            activ_id: u.active_id,
            titlu: (motiv || `Defect raportat din șantier — ${u.cod || u.nume}`).slice(0, 120),
            descriere: `Raportat NEFUNCȚIONAL în raportul zilnic din ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''}.${motiv ? '\nMotiv: ' + motiv : ''}\nUtilaj: ${[u.cod, u.inmatriculare, u.nume].filter(Boolean).join(' · ')}`,
            status: 'deschisa', severitate: 'major',
            locatie: numeSite || null, sursa: 'raport',
            tichet_id: tichetPeActiv[k] || null,
            data_deschidere: aziIso(), created_by: contId,
          }))
          prNoi += 1
        }
      } catch (e) {
        esecuri.push({ text: `problema în „Probleme Parc” pentru ${numeUtilaj(u)}`, cert: sigurNeplecat(e) })
      }
    }
    if (prNoi) info.push(`🔧 ${prNoi} ${prNoi > 1 ? 'probleme noi' : 'problemă nouă'} în Probleme Parc.`)
  } catch (e) {
    esecuri.push({ text: `problemele în „Probleme Parc” pentru ${lista}`, cert: true })
  }
}

async function aprovizionareAchizitii(client, ctx, aprov, contId, info, esecuri) {
  const ce = `cererea de aprovizionare către ${ACHIZITII}`
  if (ctx.raportId == null) { esecuri.push({ text: ce, cert: true }); return }
  const numeSite = ctx.numeSite || ''
  const descr = `Cerere de aprovizionare din raportul zilnic ${ctx.dataRaport}${numeSite ? ' — șantier ' + numeSite : ''} (${ctx.autor || '?'}):\n\n${aprov}`
  let tExist
  try {
    // un singur tichet pe raport: cel mai nou legat de raport (dedup pe server, la fiecare încercare)
    tExist = await pas(client.from('tichete')
      .select('id, status').eq('entitate_tip', 'raport_aprovizionare').eq('entitate_id', ctx.raportId)
      .order('id', { ascending: false }).limit(1).maybeSingle())
  } catch (e) { esecuri.push({ text: ce, cert: true }); return }
  if (tExist && STARI_TICHET_INCHIS.includes(tExist.status)) return   // cererea raportului a fost deja închisă la Achiziții (ca până acum)
  if (tExist) {
    try {
      const rand = await pas(client.from('tichete').update({ descriere: descr }).eq('id', tExist.id).select('id'))
      if (!Array.isArray(rand) || rand.length !== 1) throw new EsecPas({ error: { message: 'tichetul nu a fost actualizat' }, status: 400 })
      info.push(`🛒 Cererea de aprovizionare a fost actualizată la Kostas.`)
    } catch (e) { esecuri.push({ text: `actualizarea cererii de aprovizionare la ${ACHIZITII}`, cert: sigurNeplecat(e) }) }
    return
  }
  let kos, t
  try {
    kos = await pas(client.from('profiles').select('id').ilike('name', '%kostas%').limit(1).maybeSingle())
    const ultim = await pas(client.from('tichete').select('numar_tichet').order('id', { ascending: false }).limit(1).maybeSingle())
    const nrCrt = numarUrmator(ultim) + 1
    try {
      t = await pas(client.from('tichete').insert({
        numar_tichet: numarTichet(nrCrt),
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
      if (!t?.id) throw new EsecPas({ error: { message: 'tichet fără id' } })
    } catch (e) { esecuri.push({ text: ce, cert: sigurNeplecat(e) }); return }
  } catch (e) { esecuri.push({ text: ce, cert: true }); return }
  info.push('🛒 Cererea de aprovizionare a plecat la Kostas (Achiziții).')
  if (kos?.id) {
    try { await pas(client.from('tichete_asignati').insert({ tichet_id: t.id, profile_id: kos.id })) }
    catch (e) { esecuri.push({ text: `atribuirea către ${ACHIZITII} a cererii de aprovizionare (tichetul s-a deschis, dar nu apare la el)`, cert: sigurNeplecat(e) }) }
  }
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
