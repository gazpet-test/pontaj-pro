// Bug hunt 09.12.2026, #13 — finalizarea lotului de producție folosea cantitatea din FORMULAR (posibil nesalvată):
// lotul avea 10 buc în BD, omul scria 12 și apăsa direct „Finalizează” → 12 bucăți / serii / mișcare de 12, dar lotul rămânea cu 10.
// Acum finalizarea recitește lotul și folosește DOAR cantitatea salvată; o diferență față de formular = refuz (salvează întâi).
// UPDATE-ul de status e condiționat (CAS) pe starea și cantitatea recitite, deci două finalizări (dublu-click, două taburi) nu
// mai creează de două ori bucățile. Finalizarea atomică (status + bucăți + serii + mișcare într-o tranzacție) rămâne propunere
// separată (RPC / migrare, constatarea #1).

// L05: eșec SIGUR = răspuns 4xx (cererea refuzată, nimic scris); rețea / 5xx / fără status = rezultat NECUNOSCUT.
export const esecSigur = r => Number.isInteger(r?.status) && r.status >= 400 && r.status < 500

// lotBD = rândul recitit { id, cantitate, status }; cantitateFormular = valoarea din câmpul „Cantitate (buc)”.
// Întoarce { ok:true, cant } sau { ok:false, eroare }.
export function verificaFinalizare(lotBD, cantitateFormular) {
  if (!lotBD) return { ok: false, eroare: 'Lotul nu mai există sau nu îl poți vedea. Reîncarcă lista.' }
  if (lotBD.status === 'finalizat') return { ok: false, eroare: 'Lotul e deja finalizat (din alt ecran sau dintr-o încercare anterioară). Reîncarcă lista; nu se finalizează a doua oară.' }
  const cant = typeof lotBD.cantitate === 'number' ? lotBD.cantitate : Number(String(lotBD.cantitate ?? '').trim() || NaN)
  if (!Number.isInteger(cant) || cant <= 0) return { ok: false, eroare: `Cantitatea salvată a lotului (${lotBD.cantitate ?? '—'}) nu e un număr întreg de bucăți mai mare ca 0. Corectează și salvează lotul înainte de finalizare.` }
  const f = String(cantitateFormular ?? '').trim()
  if (f === '' || Number(f) !== cant) return { ok: false, eroare: `Cantitatea din formular (${f || 'goală'}) diferă de cea salvată (${cant} buc). Apasă întâi „Salvează”, apoi finalizează: se finalizează doar cantitatea salvată.` }
  return { ok: true, cant }
}

// ─── 20270322a (auditul de noapte 26.12.2026, N1): finalizarea într-o singură tranzacție, prin RPC ──────────────────────────────
// Ecranul nu mai scrie direct bucățile / seriile / mișcarea: cheamă fn_productie_lot_finalizeaza(p_cheie, p_lot_id, p_cantitate, p_cost_total).
// Cheia intenției (uuid) se alege ÎNAINTE de prima trimitere și se păstrează în browser (registrul de mai jos) ÎMPREUNĂ cu cantitatea și
// costul trimise, până la un rezultat DOVEDIT: ok / „deja” (aceeași cheie + același conținut pe lotul finalizat = răspunsul deja scris) /
// refuz 4xx (nimic scris). Rețea / 5xx = necunoscut → cheia rămâne, iar următoarea apăsare retrimite ACEEAȘI încercare, cu ACELAȘI conținut
// (L04: serverul leagă cheia de cantitate + cost și refuză alt conținut cu CHEIE_ALT_CONTINUT). Lotul deja finalizat cu o încercare în
// așteptare se „lămurește” din ecran cu aceeași cheie (butonul rămâne și după reîncărcare). Fără migrare (RPC-ul lipsește: PGRST202 / 42883)
// ecranul spune clar că baza trebuie actualizată — nu cade pe calea veche.
// Două file (r3, Jakarinos P1): registrul din localStorage e comun filelor, dar citirea + scrierea nu sunt atomice între ele. De aceea
// trimiterea se face DOAR sub lacătul între file al lotului (Web Locks, `navigator.locks`, exclusiv pe numele intrării): sub lacăt registrul
// se recitește, o încercare a altei file nu se suprascrie niciodată (se adoptă sau se refuză trimiterea), iar ștergerea e condiționată de
// cheia proprie. Fără Web Locks (browser vechi) nu se trimite nimic — mesaj clar.
// r6 (P1-1, auditul de noapte): UN singur rezultat rotunjit pentru afișare, confirmare și RPC. Rotunjirea se face PE CIFRELE ZECIMALE ale
// numărului (reprezentarea zecimală cea mai scurtă, cea pe care o vede omul), nu pe float: 1,3 × 10,45 = 13.584999999999999 în float, pe care
// ecranul îl arăta „13,58” (toLocaleString rotunjește pe zecimale), dar Math.round(x * 100) / 100 trimitea 13,59 → serverul refuza
// (COST_SCHIMBAT) un lot corect, la fiecare încercare. Aceeași regulă ca afișarea (jumătatea se rotunjește în sus, pe modul), deci ce se
// afișează = ce se trimite. Serverul, la rândul lui, refuză doar o diferență de cel puțin un ban (0,01) între costul confirmat și suma
// componentelor: rotunjirea (≤ 0,005) trece, o schimbare reală a componentelor nu.
export function rotunjesteLei(n) {
  const x = Number(n)
  if (!Number.isFinite(x)) return NaN
  if (x === 0) return 0
  const [mant, exp] = x.toExponential().split('e')      // cifrele semnificative (cele mai puține care dau înapoi același număr) + exponentul
  const cifre = mant.replace(/[-.]/g, '')
  const pastrate = Number(exp) + 3                        // câte cifre rămân până la a doua zecimală inclusiv
  let bani
  if (pastrate < 0) bani = 0n
  else if (pastrate === 0) bani = cifre[0] >= '5' ? 1n : 0n
  else bani = BigInt(cifre.slice(0, pastrate).padEnd(pastrate, '0')) + ((cifre[pastrate] || '0') >= '5' ? 1n : 0n)
  const v = Number(bani) / 100
  return x < 0 ? -v : v
}
// suma componentelor de cost ale lotului, ca în ecran (valoare_lei lipsă = 0), rotunjită la bani: ce se afișează, se confirmă și se trimite
export const costTotalLot = componente => rotunjesteLei((componente || []).reduce((s, c) => s + Number(c?.valoare_lei || 0), 0))

export const MIGRARE_FINALIZARE = '20270322a'
export const migrareLipsa = err => !!err && (err.code === 'PGRST202' || err.code === '42883'
  || /could not find the function|fn_productie_lot_finalizeaza.*does not exist|schema cache/i.test(err.message || ''))
// view-ul loturilor incomplete lipsește (migrarea neaplicată): 42P01 / PGRST205 / „does not exist”
export const vedereLipsa = err => !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message || ''))

const TEXTE_REFUZ = {
  LOT_FINALIZAT: 'Lotul e deja finalizat (din alt ecran sau dintr-o altă încercare). Reîncarcă lista; nu se finalizează a doua oară.',
  LOT_STARE: 'Lotul nu mai e „în lucru” (anulat). Reîncarcă lista.',
  LOT_INEXISTENT: 'Lotul nu mai există sau nu îl poți vedea. Reîncarcă lista.',
  PRODUS_INEXISTENT: 'Produsul lotului nu mai există sau nu îl poți vedea. Reîncarcă lista.',
  CANTITATE_INVALIDA: 'Cantitatea salvată a lotului nu e un număr întreg de bucăți mai mare ca 0. Corectează și salvează lotul.',
  CANTITATE_SCHIMBATA: 'Cantitatea lotului s-a schimbat între timp (alt ecran). Reîncarcă și confirmă din nou.',
  COST_SCHIMBAT: 'Componentele de cost s-au schimbat între timp (alt ecran). Reîncarcă și confirmă din nou.',
  COD_SERIE_LIPSA: 'Produsul nu are cod de serie și nici denumire / dimensiune din care să iasă unul. Completează codul de serie pe produs.',
  CHEIE_FOLOSITA: 'Încercarea asta a fost deja folosită pentru alt lot. Reîncarcă lista și reia finalizarea.',
  CHEIE_ALT_CONTINUT: 'Lotul e finalizat de încercarea anterioară, dar cu altă cantitate / alt cost decât ce s-a retrimis acum; nimic nu s-a dublat. Reîncarcă lista și verifică lotul.',
  LOT_INCHIS: 'Lotul e finalizat: componentele lui de cost nu se mai schimbă (costul a intrat în valoarea de inventar).',
  LOT_SCHIMBAT: 'Lotul s-a schimbat în timpul finalizării; nimic nu a fost scris. Reîncarcă și reia.',
  NEAUTENTIFICAT: 'Sesiunea a expirat. Autentifică-te din nou; nimic nu a fost scris.',
  PARAMETRI: 'Cerere incompletă (cheie / lot / cantitate / cost); nimic nu a fost scris.',
  COST_PRECIZIE: 'Costul confirmat nu e în lei și bani (cel mult 2 zecimale, nenegativ); nimic nu a fost scris. Reîncarcă și confirmă din nou.',
}
// r = răspunsul supabase.rpc (data, error, status) → { fel: 'ok' | 'deja' | 'lipsa_migrare' | 'refuz' | 'necunoscut', text }
export function clasificaFinalizare(r) {
  const err = r?.error
  if (!err) {
    if (r?.data?.ok === true) return { fel: r.data.deja === true ? 'deja' : 'ok', text: '' }
    return { fel: 'necunoscut', text: 'Răspuns neașteptat de la server. Reîncarcă lista și verifică lotul înainte de orice altă acțiune.' }
  }
  if (migrareLipsa(err)) return { fel: 'lipsa_migrare', text: `Finalizarea cere actualizarea bazei (migrarea ${MIGRARE_FINALIZARE} nu e aplicată); nimic nu a fost scris. Anunță administratorul.` }
  if (esecSigur(r)) {
    const cod = String(err.message || '').trim()
    return { fel: 'refuz', cod, text: TEXTE_REFUZ[cod] || `Finalizarea a fost refuzată (${cod || err.code || 'eroare'}${err.details ? ' — ' + err.details : ''}); nimic nu a fost scris.` }
  }
  return { fel: 'necunoscut', text: `Finalizarea are rezultat necunoscut (${err.message || err.code || 'rețea'}). Reîncarcă lista: dacă lotul apare finalizat, e gata; dacă nu, apasă din nou „Finalizează” — se retrimite aceeași încercare, nimic nu se dublează.` }
}

// registrul intenției în browser (L05): o intrare pe lot, scrisă și RECITITĂ înainte de trimitere (eșec = nu se trimite);
// ștergerea DOAR cu cheia proprie (altă filă poate să fi notat între timp altă încercare — nu i se șterge dovada).
// r6 (P2): chiar ACCESUL la window.localStorage poate arunca SecurityError (cookie-uri / stocare blocate, iframe fără drepturi) — nu doar
// setItem. De aceea stocarea se ia LENEȘ, în interiorul try-urilor: citește() = null, scrie() = false („fara_registru”, nimic trimis),
// sterge() = false; nimic nu mai iese ca excepție din registru spre ecran (care altfel rămânea cu starea „busy” blocată).
const CHEIE_REG = lotId => `productie_lot_finalizare:${lotId}`
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function registruIntentie(...args) {
  const stocare = () => (args.length ? args[0] : globalThis.localStorage)   // evaluat doar sub try (accesul poate arunca)
  const reg = {
    citeste(lotId) {
      try {
        const v = stocare()?.getItem(CHEIE_REG(lotId)); const o = v ? JSON.parse(v) : null
        return o && typeof o.cheie === 'string' && UUID_RE.test(o.cheie) ? o : null
      } catch { return null }
    },
    scrie(lotId, cheie, cantitate, cost) {
      const text = JSON.stringify({ cheie, cantitate, cost, la: new Date().toISOString() })
      try { const st = stocare(); st.setItem(CHEIE_REG(lotId), text); return st.getItem(CHEIE_REG(lotId)) === text } catch { return false }
    },
    sterge(lotId, cheie) {
      if (typeof cheie !== 'string') return false
      try {
        if (reg.citeste(lotId)?.cheie !== cheie) return false
        stocare().removeItem(CHEIE_REG(lotId)); return reg.citeste(lotId) === null
      } catch { return false }
    },
  }
  return reg
}
// Ce refuzuri DOVEDESC că intenția (cheia) nu a fost scrisă pe lot nici de o încercare anterioară cu răspuns pierdut (r4, Jakarinos P1):
// serverul le ridică DUPĂ ce a citit lotul sub lock și a văzut că NU e finalizat cu cheia noastră — dacă încercarea anterioară ar fi scris,
// lotul ar fi „finalizat” cu cheia noastră și răspunsul ar fi fost „deja” (sau CHEIE_ALT_CONTINUT). LOT_FINALIZAT = finalizat cu ALTĂ cheie;
// LOT_STARE / CANTITATE_* / COST_SCHIMBAT / COD_SERIE_LIPSA / LOT_SCHIMBAT = lotul nu e finalizat; CHEIE_FOLOSITA = cheia e pe alt lot.
// CHEIE_ALT_CONTINUT = cheia noastră E scrisă pe lot (intenția s-a comis atunci) → lămurit. Orice alt refuz (sesiune expirată 401 / 42501,
// parametri, COST_PRECIZIE, lot nevăzut, RPC indisponibil, 4xx necunoscut) spune ceva doar despre APELUL curent → intenția rămâne notată.
export const REFUZ_LAMURESTE_INTENTIA = new Set(['LOT_FINALIZAT', 'LOT_STARE', 'CANTITATE_INVALIDA', 'CANTITATE_SCHIMBATA', 'COST_SCHIMBAT',
  'COD_SERIE_LIPSA', 'LOT_SCHIMBAT', 'CHEIE_FOLOSITA', 'CHEIE_ALT_CONTINUT'])
export const TEXT_INTENTIA_RAMANE = ' Încercarea anterioară (fără răspuns) rămâne notată în browser: după ce rezolvi cauza, apasă din nou — se retrimite identic și serverul spune ce s-a scris.'
// Trimiterea sub lacătul între file (Web Locks). pending = încercarea citită de ecran la deschidere / la apăsare (sau null); cant / cost =
// conținutul de trimis (la pending: cel notat; altfel: cel confirmat acum); trimite(params) = apelul RPC (întoarce răspunsul supabase).
// Întoarce { fel, text, r, cheie, cantitate, cost }: fel ∈ ok / deja / refuz / lipsa_migrare / necunoscut (din clasificaFinalizare) sau
// fara_lacat / alta_fila / lamurita / fara_registru (nimic trimis). Cheia se șterge DOAR la o dovadă despre intenția ei: ok / deja; la prima
// trimitere (cheie nouă, un singur apel făcut vreodată cu ea) orice refuz 4xx / RPC lipsă; la reîncercare doar refuzurile din
// REFUZ_LAMURESTE_INTENTIA. Altfel rămâne (și butonul de lămurire cu ea).
export async function finalizeazaCuIntentie({ lotId, pending, cant, cost, reg, trimite, locks = globalThis.navigator?.locks }) {
  if (typeof locks?.request !== 'function') {
    return { fel: 'fara_lacat', text: 'Browserul nu permite coordonarea între file (Web Locks lipsește); nimic nu a fost trimis. Folosește un browser actual (Chrome / Edge / Firefox / Safari recente).' }
  }
  return locks.request(CHEIE_REG(lotId), { mode: 'exclusive' }, async () => {
    const acum = reg.citeste(lotId)   // sub lacăt: ce e în registru ACUM, nu ce a văzut ecranul înainte de confirmare
    if (acum && acum.cheie !== pending?.cheie) {
      return { fel: 'alta_fila', pending: acum, text: 'Altă filă a pornit între timp o încercare de finalizare pentru acest lot; nimic nu a fost trimis de aici. Reîncarcă lista: dacă lotul nu apare finalizat, apasă din nou — se retrimite încercarea aceea.' }
    }
    if (pending && !acum) {
      return { fel: 'lamurita', text: 'Încercarea anterioară a fost lămurită între timp din altă filă; nimic nu a fost trimis. Reîncarcă lista.' }
    }
    const cheie = pending?.cheie || cheieNoua()
    if (!pending && !reg.scrie(lotId, cheie, cant, cost)) {
      return { fel: 'fara_registru', text: 'Nu pot nota încercarea în browser (stocarea e blocată); nimic nu a fost trimis. Încearcă din alt browser sau fără modul privat.' }
    }
    const r = await trimite({ p_cheie: cheie, p_lot_id: lotId, p_cantitate: cant, p_cost_total: cost })
    const c = clasificaFinalizare(r)
    const dovedit = c.fel === 'ok' || c.fel === 'deja'
      || (!pending && (c.fel === 'refuz' || c.fel === 'lipsa_migrare'))
      || (c.fel === 'refuz' && REFUZ_LAMURESTE_INTENTIA.has(c.cod))
    if (dovedit) reg.sterge(lotId, cheie)   // doar cheia proprie; altfel rămâne pentru retrimitere identică (lămurire)
    const text = !dovedit && (c.fel === 'refuz' || c.fel === 'lipsa_migrare') ? c.text + TEXT_INTENTIA_RAMANE : c.text
    return { ...c, text, dovedit, r, cheie, cantitate: cant, cost }
  })
}
export function cheieNoua() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const b = new Uint8Array(16); (globalThis.crypto?.getRandomValues || (x => { for (let i = 0; i < x.length; i++) x[i] = Math.floor(Math.random() * 256); return x }))(b)
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
