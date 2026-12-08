// WhatsApp — starea conversațiilor (migrarea 20270209a): logica pură a paginii owner-only din Administrator › 💬 WhatsApp.
// Predicatele de business (termen depășit, așteaptă de peste 3 zile, trimiteri incerte / în curs / cu lacăt expirat) vin GATA CALCULATE din vederea
// public.v_wa_fire_rezumat (o singură definiție, L19); aici doar se grupează, se filtrează și se numără. Textele din fire sunt scrise de sesiunile noastre;
// mesajele primite (conținut extern) NU se încarcă pe această pagină.

export const CONTURI_WA = { owner: 'Contul owner-ului', asistent: 'Numărul asistentului' }
export const STARI_FIR = { deschis: 'Deschis', asteapta: 'Așteaptă răspuns', inchis: 'Închis' }

// coloanele citite din vedere (fără numere de telefon: vederea nu le are)
export const COLOANE_FIRE = 'id,contact_id,employee_id,eticheta_wa,contact_activ,cont,tema,acord_text,acord_referinta,intrebare_deschisa,intrebare_la,promisiuni,'
  + 'termen_revenire,stare,inchis_la,rezumat_decizii,continut_sters_la,versiune,creat_la,actualizat_la,ultimul_trimis_la,ultimul_primit_la,mesaje_neprelucrate,'
  + 'trimiteri_incerte,trimiteri_in_curs,trimiteri_lacat_expirat,termen_depasit,asteapta_de_mult,colectare_reusita_la,colectare_gol_la'
export const COLOANE_TRIMITERI = 'id,cont,contact_id,fir_id,stare,rezultat,text,lacat_de,creat_la,actualizat_la'
export const COLOANE_CONTACTE = 'id,employee_id,eticheta_wa,activ'   // fără `numar`: pagina nu afișează telefoane

const nr = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

/** Golul la colectare e „activ” dacă a fost semnalat după ultima colectare reușită (sau nu există una). */
export function golActiv(f) {
  if (!f?.colectare_gol_la) return false
  if (!f.colectare_reusita_la) return true
  return new Date(f.colectare_gol_la).getTime() >= new Date(f.colectare_reusita_la).getTime()
}

/** Ce cere atenția owner-ului pe un fir (doar steagurile vederii + golul colectării). */
export function cereAtentie(f) {
  return f?.termen_depasit === true || f?.asteapta_de_mult === true || nr(f?.trimiteri_incerte) > 0 || nr(f?.trimiteri_lacat_expirat) > 0 || golActiv(f)
}

/** Ordinea firelor într-o persoană: întâi ce cere atenție, apoi cele deschise, apoi termenul cel mai apropiat, apoi tema. */
export function ordineFire(a, b) {
  const at = Number(cereAtentie(b)) - Number(cereAtentie(a)); if (at) return at
  const de = Number(b.stare !== 'inchis') - Number(a.stare !== 'inchis'); if (de) return de
  const ta = a.termen_revenire ? new Date(a.termen_revenire).getTime() : Infinity, tb = b.termen_revenire ? new Date(b.termen_revenire).getTime() : Infinity
  if (ta !== tb) return ta < tb ? -1 : 1
  return String(a.tema || '').localeCompare(String(b.tema || ''), 'ro') || (a.id - b.id)
}

export function filtreazaFire(fire, { cont = 'all', doarAtentie = false, inchise = false, cauta = '' } = {}, nume = {}) {
  const q = cauta.trim().toLowerCase()
  return (fire || []).filter(f => (cont === 'all' || f.cont === cont) && (inchise || f.stare !== 'inchis') && (!doarAtentie || cereAtentie(f))
    && (!q || [f.tema, f.eticheta_wa, nume[f.employee_id], f.intrebare_deschisa, f.promisiuni, f.acord_referinta].some(v => (v || '').toLowerCase().includes(q))))
}

/** Grupează firele pe persoană (employee_id); persoanele cu ceva de urmărit primele, apoi alfabetic. */
export function grupeazaPePersoana(fire, nume = {}) {
  const m = new Map()
  for (const f of fire || []) {
    const k = f.employee_id ?? `c${f.contact_id}`
    if (!m.has(k)) m.set(k, { cheie: k, nume: nume[f.employee_id] || `Angajat #${f.employee_id ?? '?'}`, etichete: new Set(), fire: [] })
    const g = m.get(k); g.fire.push(f); if (f.eticheta_wa) g.etichete.add(f.eticheta_wa)
  }
  return [...m.values()].map(g => ({ ...g, etichete: [...g.etichete], fire: g.fire.sort(ordineFire), atentie: g.fire.some(cereAtentie) }))
    .sort((a, b) => Number(b.atentie) - Number(a.atentie) || a.nume.localeCompare(b.nume, 'ro'))
}

export function metrici(fire, incerte) {
  const vii = (fire || []).filter(f => f.stare !== 'inchis')
  return {
    deschise: vii.length,
    asteapta: vii.filter(f => f.stare === 'asteapta').length,
    termene: vii.filter(f => f.termen_depasit === true).length,
    incerte: (incerte || []).length,
    goluri: new Set(vii.filter(golActiv).map(f => `${f.contact_id}:${f.cont}`)).size,
  }
}

/** Rezolvarea unei trimiteri incerte: validarea intrării (aceeași regulă ca RPC-ul: starea sent / failed, nota obligatorie, max. 500). */
export function valideazaRezolvare({ stare, nota }) {
  const n = (nota || '').trim()
  if (stare !== 'sent' && stare !== 'failed') return 'Alege ce ai constatat în conversație: trimis sau netrimis.'
  if (!n) return 'Scrie ce ai verificat (nota e obligatorie).'
  if (n.length > 500) return 'Nota are cel mult 500 de caractere.'
  return null
}

/**
 * Clasifică răspunsul RPC-ului wa_owner_trimitere_rezolva (L05 / L18):
 *  ok         = rezolvată acum;
 *  deja       = nu mai era incertă (alt tab / altă sesiune a rezolvat-o): nimic schimbat acum, se reîncarcă;
 *  refuz      = BD a refuzat explicit (cod + mesaj), nimic schimbat;
 *  drept      = 42501 (nu ești owner) — certitudine: dreptul se verifică înaintea oricărei scrieri;
 *  necunoscut = eroare de rețea / server / răspuns fără formă: NU se reîncearcă orbește; starea se recitește din BD.
 * Rezolvarea e o tranziție CAS pe starea „incert” în BD: o a doua încercare după un rezultat necunoscut nu poate dubla nimic (primește „deja”).
 */
// codurile de refuz cunoscute ale RPC-ului → text controlat (nimic brut de la server în interfață, L10)
const REFUZURI = {
  CERERE_INVALIDA: 'Cererea nu are forma cerută (starea și nota sunt obligatorii).',
  INEXISTENT: 'Trimiterea nu mai există.',
  JURNAL_INCOMPATIBIL: 'Jurnalul acestei trimiteri e ocupat de un mesaj incompatibil: nimic schimbat. Verifică manual.',
}

export function clasificaRezolvare({ data, error } = {}, stareCeruta) {
  if (error) {
    if (error.code === '42501') return { tip: 'drept', mesaj: 'Doar owner-ul poate rezolva trimiterile.' }
    return { tip: 'necunoscut', mesaj: 'Rezultat necunoscut (rețea / server). Verifică starea după reîncărcarea listei înainte să încerci din nou.' }
  }
  if (!data || typeof data !== 'object' || typeof data.ok !== 'boolean') return { tip: 'necunoscut', mesaj: 'Răspuns neașteptat de la baza de date: rezultat necunoscut. Verifică starea după reîncărcarea listei.' }
  if (data.ok === true) {
    // succes DOAR cu starea cerută confirmată de server (contractul RPC-ului); altfel nu e o confirmare (L18)
    if ((data.stare === 'sent' || data.stare === 'failed') && data.stare === stareCeruta) return { tip: 'ok', mesaj: data.stare === 'sent' ? 'Marcată ca trimisă.' : 'Marcată ca netrimisă.' }
    return { tip: 'necunoscut', mesaj: 'Răspuns de succes incomplet de la baza de date: rezultat necunoscut. Verifică starea după reîncărcarea listei.' }
  }
  if (data.cod === 'STARE_INVALIDA') {
    const st = ['sent', 'failed', 'incert', 'queued', 'sending', 'dry_run_ok', 'expediere'].includes(data.stare) ? data.stare : '?'
    return { tip: 'deja', mesaj: `Nu mai era incertă (acum: ${st}). Lista se reîncarcă.` }
  }
  return { tip: 'refuz', mesaj: REFUZURI[data.cod] || 'Baza de date a refuzat rezolvarea; nimic schimbat.' }
}

/** Apelul de rezolvare (validare locală → RPC → clasificare). */
export async function rezolvaTrimitere(client, { id, stare, nota }) {
  const v = valideazaRezolvare({ stare, nota })
  if (v) return { tip: 'invalid', mesaj: v }
  let r
  try { r = await client.rpc('wa_owner_trimitere_rezolva', { p_id: id, p_stare: stare, p_nota: nota.trim() }) }
  catch (e) { r = { error: { message: e?.message || 'retea' } } }
  return clasificaRezolvare(r || {}, stare)
}

/**
 * Controlerul rezolvărilor (L24 / L05): trăiește în PĂRINTELE paginii (supraviețuiește reîncărcării listei care demontează rândurile).
 * - o singură acțiune în curs pe trimitere (al doilea click e ignorat cât prima rulează);
 * - rezultatul fiecărei acțiuni ajunge MEREU la `laRezultat` (mesaj + recitire), chiar dacă între timp lista s-a reîncărcat sau alt rând a terminat primul;
 * - după `inchide()` (ieșirea din pagină) rezultatele întârziate sunt ignorate.
 * `laSchimbare(inCurs)` anunță mulțimea id-urilor în curs (pentru butoanele blocate).
 */
export function creeazaControlerRezolvari({ client, laRezultat, laSchimbare = () => {} }) {
  const inCurs = new Set()
  let viu = true
  return {
    inCurs: () => new Set(inCurs),
    async rezolva({ id, eticheta, stare, nota }) {
      if (!viu || inCurs.has(id)) return null
      const v = valideazaRezolvare({ stare, nota })
      if (v) { const r = { id, eticheta, tip: 'invalid', mesaj: v }; laRezultat(r); return r }
      inCurs.add(id); laSchimbare(new Set(inCurs))
      let r
      try { r = await rezolvaTrimitere(client, { id, stare, nota }) }
      catch { r = { tip: 'necunoscut', mesaj: 'Rezultat necunoscut. Verifică starea după reîncărcarea listei.' } }
      inCurs.delete(id)
      if (!viu) return null
      const out = { id, eticheta, ...r }
      laSchimbare(new Set(inCurs)); laRezultat(out)
      return out
    },
    inchide() { viu = false },
  }
}

/** Tabelul / vederea lipsește (migrarea neaplicată) — mesaj distinct de „eroare de citire”. */
export function lipsaMigrare(error) {
  const m = `${error?.code || ''} ${error?.message || ''}`
  return /42P01|PGRST205|PGRST202/.test(m) || (/(wa_|v_wa_)/.test(m) && /(does not exist|schema cache|not find)/i.test(m))
}

export const fmtMoment = v => v ? new Date(v).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'short', timeStyle: 'short' }) : '—'
