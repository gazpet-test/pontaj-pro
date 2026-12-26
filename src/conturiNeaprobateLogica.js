// Logica pură a ecranului owner „Conturi de aprobat” (Administrare). Fără React, fără rețea: testată în src/conturiNeaprobateLogica.test.js.
// Ecranul: src/AdminConturiNeaprobate.jsx. Citirea: fn_conturi_neaprobate (migrarea 20270316a, doar owner). Aprobarea: fn_cont_aproba_erp
// (20261119a, doar owner, atomică; pune rolul ales peste rolul de azi). Un cont ERP neaprobat NU se poate loga (hook-ul îl refuză).

// Lista EXACTĂ de roluri acceptate de fn_cont_aproba_erp (20261119a; testul o compară cu migrarea).
export const ROLURI_APROBARE = [
  ['superadmin', 'Super Admin'],
  ['admin_logistica', 'Admin Logistică'],
  ['manager_santier', 'Manager Șantier'],
  ['sef_echipa', 'Șef Echipă'],
  ['contabilitate', 'Contabilitate'],
  ['hr', 'HR'],
  ['gestionar', 'Gestionar'],
  ['magazioner', 'Magazioner']
]
const ETICHETE = Object.fromEntries(ROLURI_APROBARE)
export const etichetaRol = r => ETICHETE[r] || (r === 'in_asteptare' ? 'în așteptare (fără rol)' : r ? r : 'fără rol')
// Rolul propus în confirmare = rolul de azi, doar dacă e în lista RPC-ului; altfel nimic (owner-ul alege).
export const rolImplicit = r => (ETICHETE[r?.rol] ? r.rol : '')

// Mesajul arătat owner-ului oriunde se face un cont ERP nou (un cont nou e „neaprobat” până la aprobare).
export const ETICHETA_TAB = '✅ Conturi de aprobat'
export const MESAJ_DE_APROBAT = `Contul mai trebuie aprobat: Administrare → „${ETICHETA_TAB}”. Până atunci nu se poate loga.`

// PostgREST are plafon de 1000 de rânduri: o listă care atinge plafonul poate fi tăiată → eroare vizibilă (L23).
export const PLAFON = 1000

// Rezultatul citirii: { stare: 'ok', randuri } | { stare: 'eroare', motiv }. Eroare ≠ listă goală (L18).
export function citireLista(res) {
  if (!res) return { stare: 'eroare', motiv: 'necunoscut' }
  if (res.error) {
    const cod = res.error.code
    if (cod === 'PGRST202' || cod === '42883') return { stare: 'eroare', motiv: 'lipsa' }       // funcția nu e încă în baza de date
    if (cod === '42501' || res.error.message === 'PORTAL_ACCESS_DENIED') return { stare: 'eroare', motiv: 'drept' }
    return { stare: 'eroare', motiv: 'necunoscut' }
  }
  if (!Array.isArray(res.data)) return { stare: 'eroare', motiv: 'necunoscut' }
  if (res.data.length >= PLAFON) return { stare: 'eroare', motiv: 'plafon' }
  for (const r of res.data) if (typeof r?.auth_user_id !== 'string' || !r.auth_user_id) return { stare: 'eroare', motiv: 'necunoscut' }
  return { stare: 'ok', randuri: res.data }
}
export const MOTIVE_LISTA = {
  lipsa: 'Lista nu e disponibilă încă: baza de date nu are actualizarea pentru această pagină.',
  drept: 'Doar patronul vede această listă.',
  plafon: 'Lista e prea lungă pentru afișare; anunță administratorul.',
  necunoscut: 'Lista nu s-a putut încărca (rețea sau server). Apasă „Reîncarcă”.'
}

// Numărul de pe tab: doar când lista e cunoscută; altfel „?” (necunoscut ≠ 0, L18).
export function textNumar(lista) {
  if (!lista || lista.stare === 'incarcare') return ''
  if (lista.stare !== 'ok') return ' (?)'
  return lista.randuri.length > 0 ? ` (${lista.randuri.length})` : ''
}

export const suspendat = r => r?.suspendat === true || r?.inchis === true
// De ce nu se poate aproba (aceleași condiții ca RPC-ul, calculate de server în coloana aprobabil; serverul decide oricum).
export function motivBlocat(r) {
  if (!r) return 'Cont necunoscut.'
  if (r.are_profil !== true) return 'Contul nu are fișă de utilizator în ERP: deschide-l din „Manageri” înainte de aprobare.'
  if (r.aprobabil !== true) return 'Contul nu poate fi aprobat de aici (rolul lui nu e „în așteptare” și nu e marcat de aprobat). Anunță administratorul.'
  return null
}

// Textul ferestrei de confirmare: numele, mailul, rolul ales și ce se întâmplă cu rolul de azi.
export function textConfirmare(r, rol) {
  const nume = r?.nume || r?.email || 'contul ales'
  const linii = [`Aprobi contul lui ${nume}${r?.email && r?.nume ? ` (${r.email})` : ''} cu rolul „${etichetaRol(rol)}”?`]
  if (r?.rol && r.rol !== rol) linii.push(`Rolul de azi („${etichetaRol(r.rol)}”) va fi înlocuit cu „${etichetaRol(rol)}”.`)
  else linii.push('Rolul rămâne cel de azi.')
  // Aprobarea pune doar clasificarea și rolul; NU ridică suspendarea (Jakarinos r1 P2): promisiunea de logare doar pentru contul nesuspendat.
  if (suspendat(r)) linii.push('Atenție: contul e suspendat. Aprobarea NU îl deblochează: nici după aprobare nu se poate loga până nu e deblocat.')
  else linii.push('După aprobare omul se poate loga în ERP.')
  return linii.join('\n')
}
// Mesajul de după aprobare (aceeași regulă: contul suspendat rămâne fără logare).
export function textAprobat(r, rol) {
  const nume = r?.nume || r?.email || 'contul ales'
  return suspendat(r)
    ? `Contul lui ${nume} a fost aprobat cu rolul „${etichetaRol(rol)}”, dar e suspendat: nu se poate loga până nu e deblocat.`
    : `Contul lui ${nume} a fost aprobat cu rolul „${etichetaRol(rol)}”. Se poate loga acum.`
}

// Codurile întoarse de fn_cont_aproba_erp (mesaj pentru om).
const TEXTE = {
  PORTAL_ACCESS_DENIED: 'Doar patronul poate aproba conturi.',
  PORTAL_ROLE_INVALID: 'Rolul ales nu e acceptat.',
  PORTAL_TARGET_INVALID: 'Contul nu mai există sau nu mai așteaptă aprobarea.',
  PORTAL_TARGET_CLASSIFIED: 'Contul a fost deja aprobat (sau e cont de teren).',
  PORTAL_APPROVAL_CONFLICT: 'Între timp contul s-a schimbat.'
}
export const mesajAprobare = e => (e ? TEXTE[e.message] || 'Aprobarea nu s-a făcut. Reîncearcă; dacă se repetă, anunță administratorul.' : '')

// ok | refuz (4xx cert) | necunoscut (rețea / 5xx / timeout / fără status) — L05: necunoscutul NU se retrimite orb, se recitește lista.
export function rezultatAprobare(res) {
  if (!res) return 'necunoscut'
  if (!res.error) return 'ok'
  const st = Number(res.status)
  if (!Number.isInteger(st) || st < 400 || st >= 500 || st === 408 || st === 429) return 'necunoscut'
  return 'refuz'
}
// După un rezultat necunoscut: starea recitită spune ce s-a întâmplat (contul nu mai e în listă = aprobat; încă e = neaprobat).
export function dupaNecunoscut(lista, id) {
  if (!lista || lista.stare !== 'ok') return 'necunoscut'
  return lista.randuri.some(r => r.auth_user_id === id) ? 'neaprobat' : 'aprobat'
}
