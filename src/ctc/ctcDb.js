// ════════════════════════════════════════════════════════════════
// ctcDb.js — operațiuni pe BD / Storage pentru modulul CTC (tabelele ctc_*, bucket ctc-documente).
// Fiecare funcție aruncă Error cu mesaj în română; UI-ul o prinde și afișează toast.
// ════════════════════════════════════════════════════════════════
import { supabase } from '../lib/supabase.js'
import { imageToPdf } from '../CitesteOricePanel.jsx'
import { pozitiiLipsa, dubluriPozitii, pozitiiPentruUnitate, paginiDinBytes, slugFisier, MAX_BYTES, esteProba } from './ctcUtil.js'
import { lacatBrowser } from './ctcPvlaControler.js'

export const BUCKET_CTC = 'ctc-documente'
export const BUCKET_COMENZI = 'comenzi-furnizor'

const ok = (res, ctx) => { if (res.error) throw new Error(`${ctx}: ${res.error.message}`); return res.data }

async function insereazaInChunks(rows) {
  const out = []
  for (let i = 0; i < rows.length; i += 200) {
    const data = ok(await supabase.from('ctc_documente_carte').insert(rows.slice(i, i + 200)).select(), 'Inserare poziții')
    out.push(...data)
  }
  return out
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

export const MESAJ_DUBLURI = 'altă sesiune a completat checklist-ul în același timp: există poziții dublate (aceeași poziție din template pe aceeași unitate); șterge dublurile din checklist'
// Populează / COMPLETEAZĂ checklist-ul unei cărți din template: idempotent — se inserează DOAR pozițiile din template care lipsesc (la creare, când cartea
// a rămas fără poziții, sau când o populare s-a oprit la jumătate: loturi de 200). Între taburile aceluiași browser rulează sub un lacăt exclusiv pe carte
// (Web Locks; fără lacăt nu se scrie). ATENȚIE: BD-ul nu are (încă) unicitate pe (carte, poziție-template, unitate), deci două sesiuni DIFERITE pot insera
// amândouă aceeași poziție; după inserare checklist-ul se recitește și dublurile se raportează ca EROARE vizibilă (nu se ascund): garanția pe server =
// migrare separată (index unic parțial + ON CONFLICT), propusă în docs/ctc/S0_SCHELET_CARTE.md §6.1, la decizia owner-ului.
// Întoarce { inserate, existente, lipsaInainte, dubluri }.
export async function populeazaCarte(carte, { blocheaza = lacatBrowser } = {}) {
  if (!carte?.template_id) throw new Error('Cartea nu are template.')
  if (typeof blocheaza !== 'function') throw new Error('Browserul nu poate coordona completarea checklist-ului între taburi (Web Locks): nu se scrie nimic.')
  let r
  try {
    r = await blocheaza('ctc_checklist:' + carte.id, async () => {
      const poz = await pozitiiTemplate(carte.template_id)
      if (!poz.length) throw new Error('Template-ul nu are poziții.')
      const existente = await pozitiiExistente(carte.id)
      const lipsa = pozitiiLipsa(poz, carte, existente)
      const inserate = lipsa.length ? await insereazaInChunks(lipsa) : []
      const dupa = lipsa.length ? await pozitiiExistente(carte.id) : existente
      return { inserate: inserate.length, existente: existente.length, lipsaInainte: lipsa.length, dubluri: dubluriPozitii(dupa).length }
    })
  } catch (e) {
    if (e?.message === 'fara_lacat') throw new Error('Browserul nu poate coordona completarea checklist-ului între taburi (Web Locks): nu se scrie nimic.')
    throw e
  }
  if (r.dubluri) { const err = new Error(`Checklist-ul are ${r.dubluri} poziții dublate: ${MESAJ_DUBLURI}.`); err.rezultat = r; throw err }
  return r
}

// Crearea cărții (migrarea 20270204b): NU mai e o inserare directă din client — trece prin RPC-ul fn_ctc_carte_creeaza (CtcCarti.jsx, controlerul
// ctcCarteNouaControler.js), care aplică atomic implicitele profilului; checklist-ul din template rămâne populeazaCarte(), pasul client de după.

// Adaugă o unitate nouă (tronson sau probă) unei cărți existente și clonează pozițiile repetabile pe ea.
export async function adaugaUnitate(carte, unitate) {
  const existente = carte.tronsoane || []
  if (existente.includes(unitate)) throw new Error('Există deja: ' + unitate)
  const idx = existente.filter(t => esteProba(t) === esteProba(unitate)).length
  const noi = [...existente, unitate]
  ok(await supabase.from('ctc_carti').update({ tronsoane: noi }).eq('id', carte.id), 'Salvare tronsoane')
  if (carte.template_id) {
    const poz = await pozitiiTemplate(carte.template_id)
    const rows = pozitiiPentruUnitate(poz, unitate, idx, carte.id)
    if (rows.length) await insereazaInChunks(rows)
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

// Încarcă un fișier pe o poziție. Imaginile se convertesc în PDF în browser (decizia „TOTUL PDF").
export async function incarcaFisier({ carte, doc, file, profile }) {
  let f = file
  if (/^image\//.test(f.type)) {
    f = await imageToPdf(f)
  }
  if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) throw new Error('Doar PDF sau imagine (se convertește automat).')
  if (f.size > MAX_BYTES) throw new Error(`Fișierul are ${(f.size / 1048576).toFixed(1)} MB; limita e 50 MB. Împarte-l în două poziții.`)
  let pagini = null
  try { pagini = paginiDinBytes(new Uint8Array(await f.arrayBuffer())) } catch (_) { pagini = null }
  const path = `carte-${carte.id}/${doc.id}_${Date.now()}_${slugFisier(f.name)}`
  const up = await supabase.storage.from(BUCKET_CTC).upload(path, f, { contentType: 'application/pdf', upsert: false })
  if (up.error) throw new Error('Upload: ' + up.error.message)
  try {
    const row = await actualizeazaDoc(doc.id, {
      sursa: 'upload', fisier_bucket: BUCKET_CTC, fisier_path: path, fisier_nume: f.name, fisier_size_bytes: f.size,
      cfd_id: null, nr_pagini: pagini ?? doc.nr_pagini ?? null,
      status: 'incarcat', verificat_de: null, verificat_la: null,
      uploadat_de: profile?.id || null, uploadat_la: new Date().toISOString(),
    })
    await stergeObiectProprie(doc)   // fișierul vechi propriu, dacă exista
    return { row, paginiDetectate: pagini }
  } catch (e) {
    await supabase.storage.from(BUCKET_CTC).remove([path]).catch(() => {})
    throw e
  }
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
