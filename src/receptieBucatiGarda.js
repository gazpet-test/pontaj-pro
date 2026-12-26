// Recepția de bucăți (packing list): aceeași recepție nu se mai salvează de două ori (audit 26.12, review jak r1).
// Logică testată separat; ecranul (ReceptieBucatiModal) o folosește la deschidere și la salvare.
//  - fiecare salvare = o INTENȚIE cu cheie UUID (L04), scrisă pe fiecare rând în `atribute.receptie_cheie` (coloană existentă, permisă pe
//    rândurile Gazpet) și în registrul local ÎNAINTE de trimitere (scris + recitit; eșec = nu se trimite, L05);
//  - rezultat necunoscut (rețea / 5xx) → intenția rămâne în registru și NU se retrimite; se RECONCILIAZĂ cu baza după cheie
//    (controlerReceptie, mai jos): rândurile găsite = recepția e salvată (formularul se închide); negăsite = blocat până la renunțarea
//    explicită a omului, permisă doar după o fereastră de la trimitere;
//  - cât există o intenție neconfirmată pe comandă / proiect, o recepție NOUĂ e blocată, în toate taburile (lacăt exclusiv).
//  - sub lacăt, chiar înainte de INSERT, ce e recepționat pe comandă / proiect se recompară cu ce a confirmat omul (review r3): orice
//    recepție nouă între timp (alt tab, alt coleg) = refuz, nimic scris.
// Limita (fără migrare): două calculatoare diferite care salvează în aceeași fracțiune de secundă (după recomparare, înainte de INSERT)
// nu se văd între ele; închiderea completă cere o regulă în bază, proiectată separat (necesită aprobare).
import { paginareKeyset } from './hrDeciziiUtil.js'

export const PREFIX_REGISTRU = 'gazpet.receptieBucati.'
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

/**
 * Ce e deja recepționat acolo unde se salvează (review r3): pe comandă = toate bucățile ei; fără comandă = bucățile proiectului fără
 * comandă (doar numărul și ultimul id). semn = „număr:ultimul id”: orice recepție nouă între citire și scriere îl schimbă.
 * → { semn, bucati } (bucati = lista comenzii, pentru verificarea seriilor; [] fără comandă). Eroarea se aruncă.
 */
export async function semnReceptii(supabase, comandaId, proiectId) {
  if (comandaId) {
    const bucati = await bucatiPeComanda(supabase, comandaId)
    const max = bucati.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0)
    return { semn: `${bucati.length}:${max}`, bucati }
  }
  const { data, count, error } = await supabase.from('magazie_bucati').select('id', { count: 'exact' })
    .eq('proiect_id', proiectId).is('comanda_furnizor_id', null).order('id', { ascending: false }).limit(1)
  if (error) throw error
  if (!Number.isInteger(count)) throw new Error('numărătoarea bucăților lipsește')
  return { semn: `${count}:${data?.[0]?.id ?? 0}`, bucati: [] }
}

/**
 * Verificarea rulată SUB lacăt, chiar înainte de INSERT: dacă între timp s-a recepționat ceva acolo (alt tab / alt utilizator),
 * omul n-a confirmat starea nouă → refuz, recitește și decide din nou; apoi seriile, pe lista proaspătă. → '' | mesaj
 */
export async function verificaInainteDeScriere(supabase, { comandaId, proiectId, linii, semnConfirmat }) {
  const s = await semnReceptii(supabase, comandaId, proiectId)
  if (s.semn !== semnConfirmat) {
    return `Între timp s-au recepționat alte bucăți pe ${comandaId ? 'această comandă' : 'acest proiect'} (alt tab sau alt coleg). Nu am salvat nimic: verifică lista și salvează din nou dacă recepția ta e alta.`
  }
  return verificaSerii(linii, s.bucati).eroare
}

// ─── registrul local al intențiilor + controlerul (review r2: fără retrimitere ambiguă, exclusiv între taburi) ───────────────────
// Fără o cheie unică în bază (ar cere migrare), o operație cu rezultat necunoscut NU se retrimite din ecran: se reconciliază cu baza.
//  - toate rândurile găsite → recepția e salvată: intenția iese, formularul se închide (nimic de retrimis);
//  - 0 rânduri → rămâne blocată; abia după FEREASTRA_RENUNTARE de la TRIMITERE, omul poate „renunța” explicit (apoi poate reface recepția);
//  - toate pașii (citirea registrului, reconcilierea, scrierea intenției + INSERT-ul, renunțarea) rulează sub un lacăt EXCLUSIV pe
//    comandă / proiect, comun tuturor taburilor browserului (Web Locks); fără lacăte în browser = nu se salvează (fail-closed).
export const FEREASTRA_RENUNTARE_MS = 10 * 60 * 1000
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
      if (v && v.tinta === t && typeof v.cheie === 'string' && PREFIX_REGISTRU + v.cheie === k && Number.isInteger(v.nrRanduri)) r.push(v)
    } catch { /* formă străină: nu o folosim și nu o ștergem */ }
  }
  return r
}

/** Câte rânduri cu cheia intenției există în bază (eroarea se aruncă: necunoscut ≠ 0). */
export async function randuriCuCheia(supabase, cheie) {
  const { count, error } = await supabase.from('magazie_bucati').select('id', { count: 'exact', head: true })
    .eq('atribute->>receptie_cheie', cheie)
  if (error) throw error
  if (!Number.isInteger(count)) throw new Error('numărătoarea rândurilor lipsește')
  return count
}

const ora = iso => String(iso || '').slice(0, 16).replace('T', ' ')

/**
 * Controlerul recepției pentru o comandă / un proiect (testabil: supabase, storage și locks se dau din afară).
 * locks = navigator.locks (sau un fals în teste); acum = () => ms.
 */
export function controlerReceptie({ supabase, storage, locks, comandaId, proiectId, acum = () => Date.now(), cheieNoua }) {
  const numeLacat = 'gazpet-receptie-bucati-' + tinta(comandaId, proiectId)
  const subLacat = fn => {
    if (!locks || typeof locks.request !== 'function') {
      return Promise.reject(new Error('Browserul nu permite blocarea între taburi: folosește un browser actualizat (Chrome / Edge / Firefox / Safari).'))
    }
    return locks.request(numeLacat, { mode: 'exclusive' }, fn)
  }

  // reconcilierea tuturor intențiilor deschise (sub lacăt); prima nelămurită oprește
  async function lamuresteSubLacat() {
    let salvate = 0
    for (const it of intentiiDeschise(storage, comandaId, proiectId)) {
      const n = await randuriCuCheia(supabase, it.cheie)
      if (n === it.nrRanduri) { stergeIntentie(storage, it.cheie); salvate += n; continue }
      if (n > 0) return { stare: 'partial', cheie: it.cheie, mesaj: `Recepția trimisă la ${ora(it.trimisLa)} are ${n} din ${it.nrRanduri} rânduri în bază. Nu salva nimic; cere verificarea în Magazie.` }
      const poateRenunta = acum() - Date.parse(it.trimisLa) >= FEREASTRA_RENUNTARE_MS
      return {
        stare: poateRenunta ? 'nelamurita' : 'asteapta', cheie: it.cheie,
        mesaj: poateRenunta
          ? `Recepția de ${it.nrRanduri} rânduri trimisă la ${ora(it.trimisLa)} NU apare în bază. Nu se retrimite singură. Dacă ești sigur că trebuie refăcută, apasă „Renunț la ea” și reia recepția.`
          : `Recepția de ${it.nrRanduri} rânduri trimisă la ${ora(it.trimisLa)} nu are încă răspuns. NU o reintroduce: verifică din nou peste câteva minute.`,
      }
    }
    return salvate ? { stare: 'salvata', n: salvate, mesaj: `Recepția trimisă anterior (${salvate} rânduri) S-A SALVAT. Nu o reintroduce.` } : { stare: 'liber' }
  }

  return {
    /**
     * → { stare: 'liber' | 'salvata' | 'asteapta' | 'nelamurita' | 'partial', mesaj } (eroarea de citire se aruncă)
     * cheieProprie = intenția trimisă din ACEST formular: dacă alt tab a lămurit-o între timp (a ieșit din registru), formularul
     * află tot din bază dacă e salvată (atunci se închide), nu doar „liber”.
     */
    lamureste: cheieProprie => subLacat(async () => {
      const l = await lamuresteSubLacat()
      if (l.stare !== 'liber' || !cheieProprie) return l
      const n = await randuriCuCheia(supabase, cheieProprie)
      return n > 0 ? { stare: 'salvata', n, mesaj: `Recepția trimisă din acest formular (${n} rânduri) S-A SALVAT. Nu o reintroduce.` } : l
    }),

    /**
     * Recepție NOUĂ: sub lacăt, întâi se lămuresc intențiile deschise (orice nelămurită / salvată = nu se scrie nimic nou), apoi intenția
     * (cheie pe fiecare rând + registrul scris și recitit ÎNAINTE de INSERT) și INSERT-ul.
     * verificaSubLacat = async () => '' | mesaj de refuz (ex. seriile recitite din bază), rulat SUB lacăt, după reconciliere: alt tab
     * poate fi salvat aceleași serii între verificarea din formular și lacăt.
     * → { stare: 'ok' | 'esec' | 'necunoscut' | 'refuz' | <starea reconcilierii care a oprit>, error?, mesaj? }
     */
    salveaza: (randuri, verificaSubLacat) => subLacat(async () => {
      const l = await lamuresteSubLacat()
      if (l.stare !== 'liber') return l
      const refuz = verificaSubLacat ? await verificaSubLacat() : ''
      if (refuz) return { stare: 'refuz', mesaj: refuz }
      const cheie = cheieNoua()
      const marcate = randuri.map(r => ({ ...r, atribute: { ...(r.atribute || {}), receptie_cheie: cheie } }))
      scrieIntentie(storage, { cheie, tinta: tinta(comandaId, proiectId), trimisLa: new Date(acum()).toISOString(), nrRanduri: marcate.length })
      const rez = await supabase.from('magazie_bucati').insert(marcate)
      const stare = rezultatInsert(rez)
      if (stare !== 'necunoscut') stergeIntentie(storage, cheie)
      return { stare, error: rez.error, cheie }
    }),

    /**
     * Renunțarea EXPLICITĂ la o intenție nelămurită: doar dacă, reconciliată acum, are 0 rânduri și fereastra a trecut.
     * Dacă intenția a ieșit între timp din registru (alt tab a lămurit-o), cheia se caută în bază: rânduri găsite = „salvata” (review r3).
     */
    renunta: cheie => subLacat(async () => {
      const l = await lamuresteSubLacat()
      if (l.stare === 'liber') {
        const n = await randuriCuCheia(supabase, cheie)
        return n > 0 ? { stare: 'salvata', n, mesaj: `Recepția trimisă din acest formular (${n} rânduri) S-A SALVAT. Nu o reintroduce.` } : l
      }
      if (l.stare !== 'nelamurita' || l.cheie !== cheie) return l
      stergeIntentie(storage, cheie)
      return { stare: 'liber' }
    }),
  }
}
