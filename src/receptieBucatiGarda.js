// Recepția de bucăți (packing list): aceeași recepție nu se mai salvează de două ori (audit 26.12, review jak r1).
// Logică testată separat; ecranul (ReceptieBucatiModal) o folosește la deschidere și la salvare.
//  - fiecare salvare = o INTENȚIE cu cheie UUID (L04), scrisă pe fiecare rând în `atribute.receptie_cheie` (coloană existentă, permisă pe
//    rândurile Gazpet) și în registrul local ÎNAINTE de trimitere (scris + recitit; eșec = nu se trimite, L05);
//  - rezultat necunoscut (rețea / 5xx) → intenția rămâne în registru; la redeschidere se RECONCILIAZĂ cu baza după cheie:
//    rândurile găsite = recepția e salvată (nimic de retrimis); negăsite = se poate retrimite DOAR aceeași cerere (aceeași cheie, aceleași
//    rânduri), și doar după ce a trecut fereastra în care cererea veche mai putea ajunge la server;
//  - cât există o intenție neconfirmată pe comandă / proiect, o recepție NOUĂ e blocată.
import { paginareKeyset } from './hrDeciziiUtil.js'

export const PREFIX_REGISTRU = 'gazpet.receptieBucati.'
export const FEREASTRA_MS = 2 * 60 * 1000   // după 2 min o cerere veche nu mai poate ajunge la server (timeout-urile client / server sunt mai mici)
const STARI_IGNORATE = new Set(['anulata'])   // o bucată anulată nu blochează recepția corectă a aceleiași bucăți

/** Forma de comparație a unei serii, ca `serie_canon` din bază: fără spații . _ / -, majuscule. Gol → null. */
export const cheieSerie = s => {
  const t = String(s ?? '').replace(/[\s._/-]+/g, '').toUpperCase()
  return t || null
}
const cheieSarja = s => String(s ?? '').trim().toUpperCase()
/** Identitatea unei bucăți pe comandă: tip material + serie + șarjă (aceeași serie pe alt tip / altă șarjă = altă bucată). */
const cheieBucata = r => {
  const s = cheieSerie(r.serie)
  return s ? `${r.tip_material_id ?? '?'}|${s}|${cheieSarja(r.sarja)}` : null
}

/**
 * Bucățile din formular repetate între ele sau deja recepționate (nu anulate) pe aceeași comandă.
 * existente = rândurile magazie_bucati ale comenzii ([{ tip_material_id, serie, sarja, stare }]) → { eroare: '' | mesaj }
 */
export function verificaSerii(linii, existente) {
  const deja = new Set((existente || []).filter(r => !STARI_IGNORATE.has(r.stare)).map(cheieBucata).filter(Boolean))
  const vazute = new Set()
  const repetate = [], existenteGasite = []
  for (const l of linii || []) {
    const k = cheieBucata(l)
    if (!k) continue
    if (vazute.has(k)) repetate.push(cheieSerie(l.serie))
    vazute.add(k)
    if (deja.has(k)) existenteGasite.push(cheieSerie(l.serie))
  }
  const lista = a => { const u = [...new Set(a)]; return u.slice(0, 5).join(', ') + (u.length > 5 ? ` și încă ${u.length - 5}` : '') }
  if (repetate.length) return { eroare: `Aceeași bucată (tip + serie + șarjă) apare de două ori în formular: ${lista(repetate)}.` }
  if (existenteGasite.length) return { eroare: `Bucățile cu seria ${lista(existenteGasite)} sunt deja recepționate pe această comandă. Scoate-le din listă.` }
  return { eroare: '' }
}

/** Rezultatul unui INSERT: 'ok' | 'esec' (4xx = sigur nescris) | 'necunoscut' (rețea / 5xx / fără status: poate s-a scris) — L05. */
export function rezultatInsert({ error, status } = {}) {
  if (!error) return 'ok'
  return Number.isInteger(status) && status >= 400 && status < 500 ? 'esec' : 'necunoscut'
}

/** Toate bucățile deja legate de comandă (keyset pe id, fără plafonul de 1.000 rânduri). */
export async function bucatiPeComanda(supabase, comandaId) {
  return paginareKeyset((dupa, pas) => {
    let q = supabase.from('magazie_bucati').select('id, tip_material_id, serie, sarja, stare, created_at')
      .eq('comanda_furnizor_id', comandaId).order('id', { ascending: true }).limit(pas)
    if (dupa != null) q = q.gt('id', dupa)
    return q
  })
}

// ─── registrul local al intențiilor (o intrare pe cheie UUID, nu o listă comună) ─────────────────────────────────────────────
const tinta = (comandaId, proiectId) => (comandaId ? `c${comandaId}` : `p${proiectId}`)

/** Scrie intenția și o recitește; aruncă dacă registrul nu poate fi scris (atunci NU se trimite nimic). */
export function scrieIntentie(storage, intentie) {
  const k = PREFIX_REGISTRU + intentie.cheie
  const text = JSON.stringify(intentie)
  storage.setItem(k, text)
  if (storage.getItem(k) !== text) throw new Error('registrul local nu poate fi scris')
}
export const stergeIntentie = (storage, cheie) => storage.removeItem(PREFIX_REGISTRU + cheie)

/** Intențiile neconfirmate pentru aceeași comandă (sau, fără comandă, același proiect). Intrările stricate se ignoră, nu se șterg. */
export function intentiiDeschise(storage, comandaId, proiectId) {
  const t = tinta(comandaId, proiectId), r = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (!k || !k.startsWith(PREFIX_REGISTRU)) continue
    try {
      const v = JSON.parse(storage.getItem(k))
      if (v && v.tinta === t && typeof v.cheie === 'string' && PREFIX_REGISTRU + v.cheie === k && Array.isArray(v.randuri)) r.push(v)
    } catch { /* formă străină: nu o folosim și nu o ștergem */ }
  }
  return r
}

/** Intenția unei salvări: cheia se pune pe fiecare rând (atribute.receptie_cheie), rândurile se păstrează pentru retrimiterea identică. */
export function intentieNoua({ cheie, comandaId, proiectId, randuri, acum }) {
  const marcate = randuri.map(r => ({ ...r, atribute: { ...(r.atribute || {}), receptie_cheie: cheie } }))
  return { cheie, tinta: tinta(comandaId, proiectId), creatLa: acum, randuri: marcate }
}

/** Câte rânduri cu cheia intenției există în bază (eroarea se aruncă: necunoscut ≠ 0). */
export async function randuriCuCheia(supabase, cheie) {
  const { count, error } = await supabase.from('magazie_bucati').select('id', { count: 'exact', head: true })
    .eq('atribute->>receptie_cheie', cheie)
  if (error) throw error
  if (!Number.isInteger(count)) throw new Error('numărătoarea rândurilor lipsește')
  return count
}

/**
 * Reconcilierea unei intenții neconfirmate → { stare, mesaj }:
 *  'salvata'   toate rândurile există → intenția iese din registru, nimic de retrimis
 *  'retrimite' niciun rând și fereastra a trecut → se poate retrimite ACEEAȘI cerere
 *  'asteapta'  niciun rând, dar cererea veche mai poate ajunge → nimic de făcut încă
 *  'partial'   alt număr de rânduri decât intenția → oprire, verifică un om (un INSERT e atomic: nu ar trebui să apară)
 */
export async function reconciliaza(supabase, storage, intentie, acum) {
  const n = await randuriCuCheia(supabase, intentie.cheie)
  if (n === intentie.randuri.length) {
    stergeIntentie(storage, intentie.cheie)
    return { stare: 'salvata', mesaj: `Recepția de ${n} rânduri din ${String(intentie.creatLa).slice(0, 16).replace('T', ' ')} S-A SALVAT. Nu o reintroduce.` }
  }
  if (n > 0) return { stare: 'partial', mesaj: `Recepția neconfirmată are ${n} din ${intentie.randuri.length} rânduri în bază. Nu salva nimic; cere verificarea în Magazie.` }
  if (acum - Date.parse(intentie.creatLa) < FEREASTRA_MS) {
    return { stare: 'asteapta', mesaj: 'O recepție trimisă adineauri nu are încă răspuns. Redeschide recepția peste două minute.' }
  }
  return { stare: 'retrimite', mesaj: `Recepția de ${intentie.randuri.length} rânduri NU a ajuns în bază. O poți retrimite (aceeași cerere).` }
}

/**
 * Trimiterea unei intenții (prima dată sau retrimiterea identică): registrul se scrie ÎNAINTE (eșec = nu se trimite);
 * 'ok' → intenția iese; 'esec' (4xx) → intenția iese, nimic scris; 'necunoscut' → intenția rămâne pentru reconciliere.
 */
export async function trimiteIntentie(supabase, storage, intentie) {
  scrieIntentie(storage, intentie)
  const rez = await supabase.from('magazie_bucati').insert(intentie.randuri)
  const stare = rezultatInsert(rez)
  if (stare !== 'necunoscut') stergeIntentie(storage, intentie.cheie)
  return { stare, error: rez.error }
}
