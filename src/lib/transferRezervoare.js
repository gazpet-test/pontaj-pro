// transferRezervoare.js — logica pură a transferului de motorină între rezervoare (A156, migrarea 20270230a; docs/logistica/TRANSFER_REZERVOARE.md).
// Fără React și fără Supabase (clientul / stocarea se dau ca parametri), ca să fie testabilă. BD-ul decide (RPC-urile fn_logistica_transfer_rezervor*);
// aici doar: validarea formularului înainte de trimitere, avertismentul de capacitate, clasificarea răspunsului (L05), registrul local al
// cererilor cu rezultat necunoscut (supraviețuiește reîncărcării paginii) și potrivirea rândului găsit pe server cu cererea trimisă.
import { inSutimi, ziUtc } from './intrariVrac.js'

export const LITRI_MAX = 200000          // = CHECK ck_ltr_cantitate și refuzul CANTITATE_INVALIDA din RPC
export const DATA_MIN = '2020-01-01'      // = CHECK ck_ltr_data și refuzul DATA_INVALIDA
export const OBS_MAX = 500
export const MOTIV_MIN = 3
export const MOTIV_MAX = 300
export const TIP_PROPRIU = 'rezervor_propriu'
export const COLOANE_TRANSFER = 'id, cheie, numar_aviz, an, secventa, rezervor_sursa_id, rezervor_destinatie_id, cantitate_litri, data_transfer, observatii, motiv_stoc, '
  + 'stoc_sursa_inainte, stoc_destinatie_inainte, creat_de, creat_de_nume, creat_la, anulat_la, anulat_de, anulat_de_nume, motiv_anulare'
export const MIGRARE_TRANSFER_LIPSA = /fn_logistica_transfer_rezervor|logistica_transferuri_rezervor|42883|42P01|PGRST20[0-9]|Could not find the (table|function)/i

// textele refuzurilor certe (codul = mesajul erorii din RPC); indiciul serverului (hint) are prioritate
export const MESAJ_COD = {
  CHEIE_LIPSA: 'Cererea nu are cheie: închide fereastra și deschide-o din nou.',
  REZERVOR_LIPSA: 'Alege rezervorul sursă și rezervorul destinație.',
  ACELASI_REZERVOR: 'Sursa și destinația trebuie să fie rezervoare diferite.',
  CANTITATE_INVALIDA: `Cantitatea: peste 0, cel mult ${LITRI_MAX.toLocaleString('ro-RO')} L, cel mult 2 zecimale.`,
  DATA_INVALIDA: 'Data transferului: între 01.01.2020 și azi.',
  OBSERVATII_INVALIDE: `Observațiile: cel mult ${OBS_MAX} de caractere.`,
  MOTIV_STOC_INVALID: `Motivul: între ${MOTIV_MIN} și ${MOTIV_MAX} de caractere.`,
  CHEIE_ALTA: 'Cheia acestei cereri a fost folosită deja pentru alt transfer: reîncarcă lista.',
  REZERVOR_INEXISTENT: 'Unul din rezervoare nu mai există.',
  REZERVOR_INACTIV: 'Transferul se face doar între rezervoare active.',
  REZERVOR_NU_E_PROPRIU: 'Transferul se face doar între rezervoarele proprii.',
  REZERVOR_OCUPAT: 'Unul din rezervoare e folosit chiar acum de altă operație: încearcă din nou peste câteva secunde.',
  STOC_INSUFICIENT: 'Stocul rezervorului sursă e mai mic decât cantitatea: scrie motivul ca să continui.',
  STOC_NECUNOSCUT: 'Stocul rezervorului sursă nu e cunoscut: scrie motivul ca să continui.',
  TRANSFER_LIPSA: 'Alege transferul.',
  TRANSFER_INEXISTENT: 'Transferul nu există.',
  MOTIV_ANULARE_INVALID: `Motivul anulării e obligatoriu: între ${MOTIV_MIN} și ${MOTIV_MAX} de caractere.`,
  DEJA_ANULAT: 'Transferul e deja anulat.',
}
// refuzurile după care formularul cere motivul de stoc
export const CODURI_CER_MOTIV = new Set(['STOC_INSUFICIENT', 'STOC_NECUNOSCUT'])

const text = v => (v == null ? '' : String(v)).trim()
// aceeași curățare ca în RPC: spațiu, tab, CR, LF la capete; gol = lipsă
const curata = v => { const s = (v == null ? '' : String(v)).replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ''); return s === '' ? null : s }

/** Stocul unui rezervor în sutimi; null = NECUNOSCUT (NULL în BD), niciodată 0 (L18). */
export function stocSutimi(rez) {
  const v = rez?.stoc_curent_litri
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}
const capSutimi = rez => { const n = Number(rez?.capacitate_litri); return rez?.capacitate_litri != null && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null }

/** Rezervoarele între care se poate face transfer (aceeași regulă ca RPC-ul: proprii și active), ordonate după nume. */
export function rezervoareEligibile(rezervoare) {
  return (rezervoare || []).filter(r => r && r.tip === TIP_PROPRIU && r.activ === true)
    .sort((a, b) => String(a.nume).localeCompare(String(b.nume), 'ro') || a.id - b.id)
}

/**
 * Validarea formularului înainte de trimitere. f = { sursa, destinatie, litri (textul câmpului type=number), data, observatii, motiv }.
 * Întoarce erorile (blochează trimiterea), avertismentele (capacitatea — doar semnalată), dacă e nevoie de motivul de stoc și stocurile estimate.
 * Serverul reverifică tot sub lock (stocul de aici poate fi vechi).
 */
export function valideazaTransfer(f, rezervoare, azi) {
  const erori = [], avertismente = []
  const src = (rezervoare || []).find(r => String(r.id) === String(f.sursa))
  const dst = (rezervoare || []).find(r => String(r.id) === String(f.destinatie))
  if (!src || !dst) erori.push(MESAJ_COD.REZERVOR_LIPSA)
  else if (src.id === dst.id) erori.push(MESAJ_COD.ACELASI_REZERVOR)
  const q = inSutimi(f.litri)   // helperul existent (L17): punct zecimal, cel mult 2 zecimale; altfel null
  if (q === null || q <= 0 || q > LITRI_MAX * 100) erori.push(MESAJ_COD.CANTITATE_INVALIDA)
  if (ziUtc(f.data) === null || f.data < DATA_MIN || !(typeof azi === 'string' && f.data <= azi)) erori.push(MESAJ_COD.DATA_INVALIDA)
  const obs = curata(f.observatii), motiv = curata(f.motiv)
  if (obs !== null && obs.length > OBS_MAX) erori.push(MESAJ_COD.OBSERVATII_INVALIDE)
  const sSrc = stocSutimi(src), sDst = stocSutimi(dst)
  const stocNecunoscut = !!src && sSrc === null
  const stocInsuficient = !!src && sSrc !== null && q !== null && sSrc < q
  const necesitaMotiv = stocNecunoscut || stocInsuficient
  if (motiv !== null && (motiv.length < MOTIV_MIN || motiv.length > MOTIV_MAX)) erori.push(MESAJ_COD.MOTIV_STOC_INVALID)
  else if (necesitaMotiv && motiv === null) erori.push(stocNecunoscut ? MESAJ_COD.STOC_NECUNOSCUT : MESAJ_COD.STOC_INSUFICIENT)
  const valid = q !== null && q > 0
  const stocSursaDupa = valid && sSrc !== null ? (sSrc - q) / 100 : null
  const stocDestDupa = valid && sDst !== null ? (sDst + q) / 100 : null
  const cap = capSutimi(dst)
  const depasesteCapacitate = valid && sDst !== null && cap !== null && sDst + q > cap
  if (depasesteCapacitate) avertismente.push(`Destinația ar ajunge la ${(stocDestDupa).toLocaleString('ro-RO', { maximumFractionDigits: 2 })} L, peste capacitatea de ${(cap / 100).toLocaleString('ro-RO')} L.`)
  if (valid && dst && sDst === null) avertismente.push('Stocul destinației nu e cunoscut: rămâne necunoscut și după transfer.')
  return { ok: erori.length === 0, erori, avertismente, necesitaMotiv, stocNecunoscut, stocInsuficient, depasesteCapacitate, stocSursaDupa, stocDestDupa }
}

/** Parametrii RPC-ului — O SINGURĂ construcție, folosită și la trimitere, și la potrivirea cu rândul de pe server (L19). */
export function payloadTransfer(cheie, f) {
  const q = inSutimi(f.litri)
  return {
    p_cheie: cheie,
    p_sursa: Number(f.sursa),
    p_destinatie: Number(f.destinatie),
    p_cantitate: q === null ? null : q / 100,
    p_data: f.data,
    p_observatii: curata(f.observatii),
    p_motiv_stoc: curata(f.motiv),
  }
}

/** Rândul din registru (citit pe cheie) e EXACT cererea trimisă de acest cont? (aceleași câmpuri ca idempotența din RPC) */
export function potrivesteRand(rand, payload, uid) {
  if (!rand || !payload) return false
  return rand.cheie === payload.p_cheie && Number(rand.rezervor_sursa_id) === payload.p_sursa && Number(rand.rezervor_destinatie_id) === payload.p_destinatie
    && inSutimi(String(rand.cantitate_litri)) !== null && payload.p_cantitate !== null && inSutimi(String(rand.cantitate_litri)) === Math.round(payload.p_cantitate * 100)
    && rand.data_transfer === payload.p_data && (rand.observatii ?? null) === payload.p_observatii && (rand.motiv_stoc ?? null) === payload.p_motiv_stoc
    && (!uid || rand.creat_de === uid)
}

/**
 * Clasificarea răspunsului unui RPC (L05). res = { data, error, status } (forma supabase-js: statusul HTTP e pe răspuns).
 *   ok        — rezultatul serverului (data.ok === true)
 *   refuz     — 4xx cert (fără 408): nimic scris de ACEST apel; cod = mesajul erorii (codurile PTxxx ale RPC-ului) sau codul PostgreSQL
 *   drept     — 401 / 403 / 42501: refuz cert al acestui apel; un apel anterior cu aceeași cheie poate totuși să fi trecut → se reconciliază
 *   necunoscut — rețea (status 0), 5xx, 408, răspuns fără forma așteptată: NU se știe dacă s-a scris → se reconciliază pe cheie, nu se regenerează cheia
 */
// r2 (Jakarinos P2): succesul = status 2xx ȘI forma completă a contractului RPC-ului (id, numărul avizului, „deja”); altfel necunoscut (cheia rămâne)
export const rezultatValid = d => !!d && typeof d === 'object' && d.ok === true && Number.isSafeInteger(d.id) && d.id > 0
  && typeof d.numar_aviz === 'string' && /^TR-\d{4}-\d{4,}$/.test(d.numar_aviz) && typeof d.deja === 'boolean'
export function clasificaRaspuns(res, valid = rezultatValid) {
  const status = res?.status
  const err = res?.error
  if (!err) {
    if (Number.isInteger(status) && status >= 200 && status < 300 && valid(res?.data)) return { tip: 'ok', rezultat: res.data }
    return { tip: 'necunoscut', motiv: Number.isInteger(status) && (status < 200 || status >= 300) ? `HTTP ${status}` : 'răspuns incomplet' }
  }
  const e4xx = Number.isInteger(status) && status >= 400 && status < 500 && status !== 408
  if (!e4xx) return { tip: 'necunoscut', motiv: err.message || `HTTP ${status}` }
  if (err.code === '42501' || status === 401 || status === 403) return { tip: 'drept', mesaj: 'Nu ai drept de scriere în Logistică pentru transferuri.' }
  const cod = /^PT\d{3}$/.test(err.code || '') ? String(err.message || '') : String(err.code || err.message || '')
  let detaliu = null
  try { detaliu = err.details ? JSON.parse(err.details) : null } catch { detaliu = null }
  return { tip: 'refuz', cod, mesaj: text(err.hint) || MESAJ_COD[cod] || text(err.message) || 'Refuzat.', detaliu }
}

// ── registrul local al cererilor de transfer cu rezultat NECUNOSCUT (L05: supraviețuiește reîncărcării; o intrare pe cheie) ──
export const PREFIX_REGISTRU = 'gazpet.transferRezervor.inZbor.'
// „ambiguu” = cererea cu această cheie a avut deja un rezultat necunoscut (sau a supraviețuit unei reîncărcări): poate fi încă în drum spre server.
// O asemenea intrare iese din registru DOAR la reconcilierea pozitivă (rândul găsit pe server) sau la „Renunță” (decizia omului) — NICIODATĂ la
// refuzul unei retrimiteri (r2, Jakarinos P1: refuzul dovedește doar că acel apel n-a scris, nu că apelul original nu va mai ajunge).
/** Scrie intrarea ÎNAINTE de RPC și o recitește; orice eșec = excepție (cererea NU se trimite). Marcajul „ambiguu” existent nu se pierde. */
export function scrieInZbor(storage, payload, uid, { ambiguu = false } = {}) {
  if (!storage || !payload?.p_cheie) throw new Error('stocarea locală nu e disponibilă')
  const k = PREFIX_REGISTRU + payload.p_cheie
  const vechi = intrare(storage, payload.p_cheie)
  const v = JSON.stringify({ v: 1, uid: uid || null, payload, la: new Date().toISOString(), ambiguu: !!(ambiguu || vechi?.ambiguu) })
  storage.setItem(k, v)
  if (storage.getItem(k) !== v) throw new Error('stocarea locală nu a păstrat cererea')
}
/** Intrarea registrului pentru o cheie (null = lipsă / stricată). */
export function intrare(storage, cheie) {
  try {
    const o = JSON.parse(storage?.getItem(PREFIX_REGISTRU + cheie) ?? 'null')
    return o?.v === 1 && o.payload?.p_cheie === cheie ? o : null
  } catch { return null }
}
/** Marchează cererea ca nelămurită (după un rezultat necunoscut); întoarce false dacă marcajul nu s-a putut păstra. */
export function marcheazaAmbiguu(storage, cheie) {
  const o = intrare(storage, cheie)
  if (!o) return false
  if (o.ambiguu) return true
  try {
    const v = JSON.stringify({ ...o, ambiguu: true })
    storage.setItem(PREFIX_REGISTRU + cheie, v)
    return storage.getItem(PREFIX_REGISTRU + cheie) === v
  } catch { return false }
}
/** Câmpurile formularului refăcute dintr-o cerere din registru (continuarea ei cu aceeași cheie). */
export const formDinPayload = p => ({ sursa: String(p.p_sursa), destinatie: String(p.p_destinatie), litri: p.p_cantitate == null ? '' : String(p.p_cantitate),
  data: p.p_data, observatii: p.p_observatii ?? '', motiv: p.p_motiv_stoc ?? '' })
export function stergeInZbor(storage, cheie) { try { storage?.removeItem(PREFIX_REGISTRU + cheie) } catch { /* rămâne: se reconciliază la deschiderea următoare */ } }
/** Intrările contului curent (cele ale altui cont rămân neatinse); intrările stricate se ignoră. */
export function citesteInZbor(storage, uid) {
  const out = []
  if (!storage) return out
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (!k || !k.startsWith(PREFIX_REGISTRU)) continue
    const o = intrare(storage, k.slice(PREFIX_REGISTRU.length))   // stricată / cheie diferită de nume = ignorată
    if (o && (o.uid || null) === (uid || null)) out.push(o)
  }
  return out.sort((a, b) => String(a.la).localeCompare(String(b.la)))
}

/** Lista afișată: cele mai noi întâi (data transferului, apoi id). */
export const ordoneazaTransferuri = l => [...(l || [])].sort((a, b) => String(b.data_transfer).localeCompare(String(a.data_transfer)) || Number(b.id) - Number(a.id))
