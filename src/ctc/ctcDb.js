// ════════════════════════════════════════════════════════════════
// ctcDb.js — operațiuni pe BD / Storage pentru modulul CTC (tabelele ctc_*, bucket ctc-documente).
// Fiecare funcție aruncă Error cu mesaj în română; UI-ul o prinde și afișează toast.
// ════════════════════════════════════════════════════════════════
import { supabase } from '../lib/supabase.js'
import { imageToPdf } from '../CitesteOricePanel.jsx'
import { pozitiiLipsa, pozitiiPentruUnitate, randuriPentruRpc, rezultatCompletare, imparteInLoturi, clasificaEroareCompletare, literalTextArray, paginiDinBytes, esteProba } from './ctcUtil.js'
import { incarcaPePozitie, verificaSelectie, esteImagine, numeDocumentLipit, registruLocal } from './ctcIncarcare.js'

export const BUCKET_CTC = 'ctc-documente'
export const BUCKET_COMENZI = 'comenzi-furnizor'

const ok = (res, ctx) => { if (res.error) throw new Error(`${ctx}: ${res.error.message}`); return res.data }

export const MESAJ_CHECKLIST_NEACTIV = 'Completarea checklist-ului din template nu e încă activă în baza de date (se activează odată cu migrarea 20270206a). Nu s-a scris nimic.'
// Pozițiile clonate din template se scriu DOAR prin RPC-ul fn_ctc_checklist_completeaza (migrarea 20270206a): serverul validează (poziția e a template-ului
// cărții, unitatea e a cărții), copiază conținutul din template și inserează cu ON CONFLICT DO NOTHING pe indexul unic (carte, poziție, unitate) → două
// completări simultane din sesiuni diferite nu mai pot dubla poziții (fără lacăt în client, fără inserare directă). Rândurile merg în LOTURI de cel mult
// LOT_COMPLETARE (serverul refuză peste 5000 pe apel; o carte poate cere 5200), fiecare apel idempotent: un eșec la mijloc lasă loturile dinainte scrise
// (`partial = true` pe eroare, cu `scrise`; ecranul recitește), iar reluarea cere doar lipsa. Fără migrare (PGRST202) nu se scrie nimic (nu se cade pe inserarea
// directă). Erorile de transport / 5xx / fără cod și un răspuns 200 fără forma contractului = rezultat NECUNOSCUT (L05; `necunoscut = true`): serverul poate să fi
// scris, deci ecranul recitește checklist-ul.
async function completeazaPrinRpc(carteId, randuri) {
  const total = { carteId, cerute: 0, inserate: 0, existente: null, ids: [] }
  if (!randuri.length) return total   // nimic de cerut → niciun apel
  for (const lot of imparteInLoturi(randuri)) {
    const res = await supabase.rpc('fn_ctc_checklist_completeaza', { p_carte_id: carteId, p_pozitii: randuriPentruRpc(lot) })
    // orice eroare DUPĂ un lot confirmat = rezultat PARȚIAL al operației (loturile dinainte sunt scrise): eroarea o spune (`partial`), iar ecranul recitește
    // checklist-ul (ca la „necunoscut”); mesajul deosebește lotul care a picat de ce s-a scris deja
    const prefix = total.cerute > 0 ? `S-au scris deja ${total.inserate} poziții din primele ${total.cerute} cerute; lotul următor a picat: ` : ''
    const arunca = (mesaj, necunoscut) => { const e = new Error(prefix + mesaj); e.necunoscut = necunoscut; e.scrise = total.inserate; e.partial = total.cerute > 0; throw e }
    if (res.error) {
      const fel = clasificaEroareCompletare(res.error)
      if (fel === 'neactiv') arunca(total.cerute > 0 ? MESAJ_CHECKLIST_NEACTIV.replace(' Nu s-a scris nimic.', '') : MESAJ_CHECKLIST_NEACTIV, false)
      arunca(`Completarea checklist-ului: ${res.error.message}${fel === 'necunoscut' ? ' (rezultat necunoscut: serverul poate să fi scris; se recitește checklist-ul)' : ''}`, fel === 'necunoscut')
    }
    const r = rezultatCompletare(res.data, carteId)
    if (!r) arunca('Completarea checklist-ului: răspunsul serverului nu are forma așteptată (rezultat necunoscut) — se recitește checklist-ul', true)
    total.cerute += r.cerute; total.inserate += r.inserate; total.existente = r.existente; total.ids.push(...r.ids)
  }
  return total
}

// toate rândurile unui filtru, pe pagini după id până la pagina goală (L23: plafonul serverului de 1000 nu trunchiază tăcut); ordonarea finală e a apelantului
async function toateDupaId(tabel, select, filtru, ctx) {
  const tot = []
  for (let ultim = null; ;) {
    let q = filtru(supabase.from(tabel).select(select)).order('id', { ascending: true }).limit(1000)
    if (ultim != null) q = q.gt('id', ultim)
    const data = ok(await q, ctx)
    if (!data || !data.length) return tot
    tot.push(...data)
    const u = data[data.length - 1].id
    if (u == null || (ultim != null && !(u > ultim))) throw new Error(ctx + ': paginare neordonată')
    ultim = u
  }
}
const dupaOrdine = (a, b) => (a.ordine - b.ordine) || (a.id - b.id)

export async function pozitiiTemplate(templateId) {
  return (await toateDupaId('ctc_template_pozitii', '*', q => q.eq('template_id', templateId), 'Citire template')).sort(dupaOrdine)
}
// toate pozițiile unei cărți (checklist-ul întreg, nu primele 1000), în ordinea (ordine, id)
export async function documenteCarte(carteId) {
  return (await toateDupaId('ctc_documente_carte', '*', q => q.eq('carte_id', carteId), 'Citire checklist')).sort(dupaOrdine)
}

// pozițiile deja existente ale cărții (doar cheia template + unitatea), pe pagini după id până la pagina goală (L23)
export const pozitiiExistente = (carteId) => toateDupaId('ctc_documente_carte', 'id, template_pozitie_id, tronson', q => q.eq('carte_id', carteId), 'Citire checklist')

// Populează / COMPLETEAZĂ checklist-ul unei cărți din template: idempotent — se cer DOAR pozițiile din template care lipsesc (la creare, când cartea
// a rămas fără poziții, sau când o populare s-a oprit la jumătate), iar serverul le inserează pe indexul unic (o a doua sesiune care cere același lucru
// primește 0 inserate, fără dubluri). Clonarea (care poziții, pe care unități, cu ce ordine) rămâne definită AICI, în client (ctcUtil.clonarePozitii);
// conținutul rândurilor îl ia serverul din template. Întoarce { inserate, existente, lipsaInainte, existenteDupa }.
export async function populeazaCarte(carte) {
  if (!carte?.template_id) throw new Error('Cartea nu are template.')
  const poz = await pozitiiTemplate(carte.template_id)
  if (!poz.length) throw new Error('Template-ul nu are poziții.')
  const existente = await pozitiiExistente(carte.id)
  const lipsa = pozitiiLipsa(poz, carte, existente)
  const r = await completeazaPrinRpc(carte.id, lipsa)
  return { inserate: r.inserate, existente: existente.length, lipsaInainte: lipsa.length, existenteDupa: r.existente }
}

// Crearea cărții (migrarea 20270204b): NU mai e o inserare directă din client — trece prin RPC-ul fn_ctc_carte_creeaza (CtcCarti.jsx, controlerul
// ctcCarteNouaControler.js), care aplică atomic implicitele profilului; checklist-ul din template rămâne populeazaCarte(), pasul client de după.

// Adaugă o unitate nouă (tronson sau probă) unei cărți existente și clonează pozițiile repetabile pe ea (prin același RPC: unitatea trebuie să fie întâi
// pe carte, altfel serverul refuză rândurile ei cu 22023). Lista unităților se scrie cu CAS (L01): UPDATE doar dacă `tronsoane` e EXACT lista citită de ecran
// (filtrul pe literalul text[]) + `.select('id')`; 0 rânduri = altă sesiune a schimbat unitățile între timp → eroare, lista se recitește (nu se pierde unitatea ei).
// Doi pași (UPDATE + RPC): dacă RPC-ul pică după UPDATE, unitatea RĂMÂNE pe carte fără pozițiile ei — eroarea o spune (`unitateSalvata`), iar detaliul recitește
// cartea și arată „Completează din template (N)” (lipsurile se derivează din template + unități). Un RPC atomic pentru unitate + poziții ar cere o migrare nouă.
export async function adaugaUnitate(carte, unitate) {
  const existente = carte.tronsoane || []
  if (existente.includes(unitate)) throw new Error('Există deja: ' + unitate)
  const idx = existente.filter(t => esteProba(t) === esteProba(unitate)).length
  const noi = [...existente, unitate]
  const upd = await supabase.from('ctc_carti').update({ tronsoane: noi }).eq('id', carte.id).filter('tronsoane', 'eq', literalTextArray(existente)).select('id')
  if (upd.error) throw new Error('Salvare tronsoane: ' + upd.error.message)
  if (!Array.isArray(upd.data) || upd.data.length !== 1) { const e = new Error('Unitățile cărții au fost schimbate între timp de altă sesiune: lista s-a recitit, încearcă din nou.'); e.conflict = true; throw e }
  if (carte.template_id) {
    // TOT ce urmează după UPDATE-ul confirmat (citirea template-ului, clonarea, RPC-ul) = rezultat PARȚIAL dacă pică: unitatea există deja pe carte
    try {
      const poz = await pozitiiTemplate(carte.template_id)
      const rows = pozitiiPentruUnitate(poz, unitate, idx, carte.id)
      if (rows.length) await completeazaPrinRpc(carte.id, rows)
    } catch (e) {
      const err = new Error(`Unitatea „${unitate}” s-a adăugat pe carte, dar pozițiile ei din template nu s-au clonat (${e.message}). Recitește cartea și apasă „Completează din template”.`)
      err.unitateSalvata = true; err.necunoscut = !!e.necunoscut; err.partial = true
      throw err
    }
  }
  return noi
}

export async function actualizeazaDoc(id, patch) {
  return ok(await supabase.from('ctc_documente_carte').update(patch).eq('id', id).select().single(), 'Salvare poziție')
}

export async function adaugaPozitie(carteId, baza, ordine) {
  return ok(await supabase.from('ctc_documente_carte').insert({
    carte_id: carteId, categorie: baza.categorie, denumire_document: baza.denumire_document,
    tronson: baza.tronson ?? null, obligatoriu: baza.obligatoriu ?? false, ordine, status: 'lipsa',
  }).select().single(), 'Adăugare poziție')
}

export async function stergePozitie(id) {
  ok(await supabase.from('ctc_documente_carte').delete().eq('id', id), 'Ștergere poziție')
}

const esteProprie = (d) => d.sursa === 'upload' && d.fisier_bucket === BUCKET_CTC && d.fisier_path

async function stergeObiectProprie(d) {
  if (!esteProprie(d)) return
  try { await supabase.storage.from(BUCKET_CTC).remove([d.fisier_path]) } catch (_) { /* best-effort */ }
}

// Fișierul final al unei poziții din fișierele alese de om: unul singur = el însuși (imaginea → PDF, decizia „TOTUL PDF"), paginile numărate din octeți
// (euristică; null = se completează manual); mai multe = lipite în ordine într-un singur PDF (ctcLipirePdf.js), cu numărul EXACT de pagini.
// → { fisier: File (PDF), nrPagini: number|null }
export async function pregatesteFisier(fisiere, { lipeste, onProgres, esteValid } = {}) {
  const eroare = verificaSelectie(fisiere)
  if (eroare) throw new Error(eroare)
  if (fisiere.length === 1) {
    const f = esteImagine(fisiere[0]) ? await imageToPdf(fisiere[0]) : fisiere[0]
    let nrPagini = null
    try { nrPagini = paginiDinBytes(new Uint8Array(await f.arrayBuffer())) } catch (_) { nrPagini = null }
    return { fisier: f, nrPagini }
  }
  const r = await lipeste(fisiere, { onProgres, esteValid })
  return { fisier: new File([r.blob], numeDocumentLipit(fisiere), { type: 'application/pdf' }), nrPagini: r.pagini }
}

// Încarcă un fișier pe o poziție (folosit și de „✂ Pagini”). Imaginile se convertesc în PDF în browser (decizia „TOTUL PDF").
// Încărcarea în Storage are o reîncercare automată la rețea, iar rândul poziției se scrie cu CAS (ctcIncarcare.incarcaPePozitie).
export async function incarcaFisier({ carte, doc, file, profile, esteValid }) {
  const { fisier, nrPagini } = await pregatesteFisier([file])
  const { row, avertisment } = await incarcaPePozitie(supabase, { carteId: carte.id, doc, fisier, nrPagini, profileId: profile?.id, registru: registruLocal(), esteValid })
  return { row, paginiDetectate: nrPagini, avertisment }
}

// Atașează un document din arhiva comenzilor furnizor, prin referință (fără copiere de fișier).
export async function ataseazaDinArhiva({ doc, cfd, profile }) {
  const row = await actualizeazaDoc(doc.id, {
    sursa: 'arhiva_comenzi', fisier_bucket: BUCKET_COMENZI, fisier_path: cfd.fisier_path,
    fisier_nume: cfd.fisier_nume || cfd.fisier_path.split('/').pop(), fisier_size_bytes: null, cfd_id: cfd.id,
    status: 'incarcat', verificat_de: null, verificat_la: null,
    uploadat_de: profile?.id || null, uploadat_la: new Date().toISOString(),
  })
  await stergeObiectProprie(doc)
  return row
}

// Scoate fișierul de pe poziție (poziția rămâne, cu status „lipsă"). Doar fișierele proprii se șterg din Storage.
export async function scoateFisier(doc) {
  const row = await actualizeazaDoc(doc.id, {
    fisier_path: null, fisier_nume: null, fisier_size_bytes: null, cfd_id: null, sursa: 'upload', fisier_bucket: BUCKET_CTC,
    nr_pagini: null, nr_pagina_start: null, nr_pagina_end: null, status: 'lipsa', verificat_de: null, verificat_la: null,
    uploadat_de: null, uploadat_la: null,
  })
  await stergeObiectProprie(doc)
  return row
}

export async function urlSemnat(bucket, path, nume, download = false) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 120, download ? { download: nume || true } : undefined)
  if (error || !data?.signedUrl) throw new Error('Nu pot deschide fișierul: ' + (error?.message || 'fără URL'))
  return data.signedUrl
}
