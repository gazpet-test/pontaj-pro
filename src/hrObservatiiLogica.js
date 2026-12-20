/* hrObservatiiLogica.js — logica pură a ecranului HR „Observații” (HrObservatiiPortal.jsx, F1b; RPC-urile 20270305a).
   Fără React și fără clientul Supabase (testată în src/concediiF1b.test.js). */

// Coloanele citite din portal_observatii (politica SELECT doar pentru HR / owner); listă explicită, fără select('*')
export const COLOANE_OBS = 'id, employee_id, data, tip, mesaj, stare, raspuns_hr, preluat_de, preluat_la, rezolvat_de, rezolvat_la, sef_santier_profile_id, motiv_copie, versiune, created_at, poza_path'
export const FILTRE_OBS = {
  deschise: { label: 'De rezolvat', stari: ['trimisa', 'preluata'] },
  inchise: { label: 'Rezolvate / respinse', stari: ['rezolvata', 'respinsa'] },
  toate: { label: 'Toate', stari: ['trimisa', 'preluata', 'rezolvata', 'respinsa'] },
}
export const RASPUNS_MAX = 1000
export const AVERTISMENT_RASPUNS = 'Răspunsul îl vede angajatul în telefon. Nu include ore, șantier sau sume.'

// Semnale (doar avertisment, nu blocare: serverul nu poate ghici sensul textului) că răspunsul conține ore, sume sau nume de șantier.
// Cuvintele de pe listă vin din regula din spec (D12): „nu include ore, șantier sau sume”.
// Granițele de cuvânt se scriu cu (?<![…]) / (?![…]) pe litere românești: \b din JS nu cunoaște ă / ș / ț (L13).
const L = 'a-zA-ZăâîșțĂÂÎȘȚşţŞŢ'
const SEMNALE = [
  { re: new RegExp(`\\d[ \\t]*(h|ore|ora|oră|min|minute)(?![${L}])`, 'i'), text: 'ore' },
  { re: new RegExp(`\\d[ \\t]*(lei|ron|eur|euro)(?![${L}])|\\d[ \\t]*€|(?<![${L}])(lei|ron|eur|euro)[ \\t]*\\d`, 'i'), text: 'sume' },
  { re: new RegExp(`(?<![${L}])diurn[${L}]*[^\\n]*\\d|\\d[^\\n]*(?<![${L}])diurn`, 'i'), text: 'sume (diurnă)' },
  { re: new RegExp(`(?<![${L}])(șantier|santier|şantier)`, 'i'), text: 'șantierul' },
]
export function semnaleRaspuns(text) {
  if (typeof text !== 'string' || !text.trim()) return []
  return [...new Set(SEMNALE.filter(s => s.re.test(text)).map(s => s.text))]
}
// Curățarea = regula serverului (fn_portal_obs_hr_raspunde): CR/LF unificate, spații de la capete; 1..1000 caractere, fără caractere de control
export function valideazaRaspuns(text) {
  const t = typeof text === 'string' ? text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^[ \t\n]+|[ \t\n]+$/g, '') : ''
  const n = [...t].length
  if (n < 1 || n > RASPUNS_MAX || !/\S/.test(t)) return 'PORTAL_OBS_RASPUNS'
  for (const ch of t) { const c = ch.codePointAt(0); if ((c < 32 && c !== 10 && c !== 9) || (c >= 127 && c <= 159)) return 'PORTAL_OBS_RASPUNS' }
  return null
}
// Ce acțiuni are HR pe o observație (aceleași tranziții ca garda din BD): trimisa -> preluata; trimisa / preluata -> rezolvata / respinsa
export const poatePrelua = o => o?.stare === 'trimisa'
export const poateRaspunde = o => o?.stare === 'trimisa' || o?.stare === 'preluata'
