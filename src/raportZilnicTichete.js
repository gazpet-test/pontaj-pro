// Mesajul de pe ecranul „Raport zilnic” (/m) din răspunsul funcției de server fn_raport_zilnic_tichete (migrarea 20270323a).
// Funcție pură (fără React, fără rețea): primește răspunsul RPC-ului și întoarce { text, avert }. `avert` = ceva cere atenția omului
// (tichet fără responsabil, cerere închisă / golită, utilaj fără fișă, avarie închisă de mecanic între timp): ecranul rămâne deschis și
// colorează mesajul ca avertisment.
// Regulile R1–R11 sunt pe server (supabase/migrations/20270323a_raport_zilnic_tichete_rpc.sql); aici doar se povestește ce a făcut.

const plural = (n, unu, multe) => `${n} ${n === 1 ? unu : multe}`
const nr = a => (a.numar_tichet ? ` (${a.numar_tichet})` : '')

// `neasteptat` = răspunsul nu are forma funcției de server (lipsă, ok ≠ true, zi necunoscută, liste / aprovizionare lipsă): NU e succes și
// NU e „nimic de spus” — ecranul îl tratează ca pe un apel neconfirmat (L18; r63 P2: { ok: true, zi: 'azi' } fără liste închidea ecranul)
const NEASTEPTAT = () => ({ text: '⚠️ Răspuns neașteptat de la server pentru tichetele automate.', avert: true, neasteptat: true })

export function mesajTichete(rez) {
  if (!rez || rez.ok !== true) return NEASTEPTAT()
  if (rez.zi === 'trecuta') return { text: 'ℹ️ Zi anterioară: tichetele automate (utilaje, aprovizionare) se trimit doar din raportul de azi.', avert: false }
  if (rez.zi !== 'azi' || !Array.isArray(rez.avarii) || !Array.isArray(rez.manuale) || typeof rez.aprovizionare?.stare !== 'string') return NEASTEPTAT()
  const avarii = rez.avarii
  const parti = [], avert = []
  const noi = avarii.filter(a => a.tichet === 'nou' && !a.deja)
  if (noi.length) parti.push(`🎫 ${plural(noi.length, 'tichet deschis', 'tichete deschise')} la Logistică pt. utilaje defecte (${noi.map(a => a.numar_tichet || a.eticheta).join(', ')}).`)
  // R5: tichet de avarie deja deschis pe utilaj (de funcție dintr-un alt raport sau scris de mână). Fără responsabil NU e „la mecanic”:
  // nimeni nu-l vede, deci e avertisment, nu confirmare (verificarea 6.3 r6, P2)
  const existente = avarii.filter(a => a.tichet === 'exista' && !a.deja && a.responsabil !== false)
  if (existente.length) parti.push(`🎫 ${existente.map(a => a.eticheta).join(', ')}: avaria era deja la mecanic (tichet deschis), nu s-a dublat.`)
  // R11b: reparat între timp (tichetul de avarie al utilajului a fost închis DUPĂ apăsarea ✕): nu s-a redeschis nimic; dacă e tot defect, ✕ din nou.
  // Și la reluare (deja): atunci NU s-a deschis niciun tichet, deci avertismentul se repetă, nu „era deja trimis” (review r7 P2)
  const reparate = avarii.filter(a => a.tichet === 'reparat_intre_timp')
  for (const a of reparate) avert.push(`${a.eticheta}: tichetul de avarie${nr(a)} a fost închis de mecanic DUPĂ ce ai apăsat ✕ — nu s-a redeschis nimic și starea din Logistica a rămas. Dacă utilajul e tot defect, apasă ✕ din nou și actualizează raportul.`)
  const probNoi = avarii.filter(a => a.problema === 'noua' && !a.deja).length
  if (probNoi) parti.push(`🔧 ${plural(probNoi, 'problemă nouă', 'probleme noi')} în Probleme Parc.`)
  const note = avarii.filter(a => a.problema === 'nota' && !a.deja)
  if (note.length) parti.push(`🔧 Notă adăugată la problema deja deschisă (${note.map(a => a.eticheta).join(', ')}).`)
  const deja = avarii.filter(a => a.deja && a.tichet !== 'reparat_intre_timp').length
  if (deja) parti.push(`↩️ ${plural(deja, 'utilaj era deja trimis', 'utilaje erau deja trimise')} din acest raport (nimic nou).`)
  // R11: la reeditare, avaria trimisă din acest raport a fost între timp închisă de mecanic: aceeași avarie resalvată nu deschide alta (informativ);
  // o defecțiune NOUĂ se declară apăsând ✕ din nou. (La `reparat_intre_timp` nu există tichet al acestui raport care să fi fost închis.)
  const inchise = avarii.filter(a => a.deja && a.tichet_inchis === true && a.tichet !== 'reparat_intre_timp')
  if (inchise.length) parti.push(`ℹ️ ${inchise.map(a => `${a.eticheta}${nr(a)}`).join(', ')}: avaria raportată din acest raport a fost închisă de mecanic între timp; nu s-a redeschis. Altă defecțiune? Apasă ✕ din nou.`)
  for (const a of avarii) {
    // lipsa responsabilului se spune și la reluare (deja): tichetul deschis atunci de funcție e tot fără cineva care să-l vadă (review r1 P2-5).
    // Nu și când tichetul de atunci e deja ÎNCHIS (R11, `tichet_inchis`): un tichet închis n-are nevoie de responsabil, iar „e deschis FĂRĂ
    // responsabil” lângă „a fost închisă de mecanic” s-ar contrazice (verificarea r63, P2)
    if (a.tichet_inchis === true) continue
    if (a.tichet === 'nou' && a.responsabil === false) avert.push(`tichetul pentru ${a.eticheta} e deschis FĂRĂ responsabil (nu e setat responsabilul implicit pentru Logistică în Tichete): sună la mecanic.`)
    if (a.tichet === 'exista' && a.responsabil === false) avert.push(`${a.eticheta}: există deja un tichet de avarie deschis${nr(a)}, dar FĂRĂ responsabil — nu e la mecanic: sună-l.`)
    if (a.deja) continue
    if (a.stare_schimbata === false && a.stare && a.stare !== 'Nefunctional' && a.tichet !== 'reparat_intre_timp') avert.push(`${a.eticheta} rămâne „${a.stare}” în Logistica (starea o ține mecanicul).`)
  }
  const manuale = rez.manuale
  if (manuale.length) avert.push(`${manuale.map(m => `„${m}”`).join(', ')}: utilaj fără fișă în Logistica, nu primește tichet automat — deschide-l din 🎫 Raportare problemă.`)
  const ap = rez.aprovizionare
  if (ap.stare === 'noua') parti.push(`🛒 Cererea de aprovizionare a plecat la Achiziții${ap.numar_tichet ? ' (' + ap.numar_tichet + ')' : ''}.`)
  else if (ap.stare === 'actualizata') parti.push('🛒 Cererea de aprovizionare a fost actualizată la Achiziții.')
  else if (ap.stare === 'inchisa') avert.push('cererea de aprovizionare a acestui raport e deja ÎNCHISĂ la Achiziții, nu se redeschide: pentru materiale noi sună la Achiziții.')
  else if (ap.stare === 'stearsa') avert.push('cererea de aprovizionare a acestui raport a fost ștearsă la Achiziții și nu se reface automat: sună la Achiziții.')
  // R12: necesarul șters din raport după ce cererea plecase: cererea RĂMÂNE deschisă (nu se închide singură), cu o notă vizibilă la Achiziții
  else if (ap.stare === 'golita') avert.push(`ai șters necesarul din raport, dar cererea de aprovizionare${ap.numar_tichet ? ' ' + ap.numar_tichet : ''} rămâne DESCHISĂ la Achiziții (are acum o notă că necesarul a fost șters). Dacă materialele nu mai trebuie, sună la Achiziții să o închidă.`)
  // și „neschimbata” / „golita” (reluare / reeditare fără text nou): cererea deschisă e tot fără cineva care s-o vadă
  if ((ap.stare === 'noua' || ap.stare === 'actualizata' || ap.stare === 'neschimbata' || ap.stare === 'golita') && ap.responsabil === false) avert.push('cererea de aprovizionare e deschisă FĂRĂ responsabil (nu e setat responsabilul implicit pentru Comercial în Tichete): sună la Achiziții.')
  return { text: [parti.join(' '), avert.length ? '⚠️ ' + avert.join(' ') : ''].filter(Boolean).join(' '), avert: avert.length > 0 }
}
