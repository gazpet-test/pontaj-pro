// Mesajul de pe ecranul „Raport zilnic” (/m) din răspunsul funcției de server fn_raport_zilnic_tichete (migrarea 20270323a).
// Funcție pură (fără React, fără rețea): primește răspunsul RPC-ului și întoarce { text, avert }. `avert` = ceva cere atenția omului
// (tichet fără responsabil, cerere închisă, utilaj fără fișă): ecranul rămâne deschis și colorează mesajul ca avertisment.
// Regulile R1–R10 sunt pe server (supabase/migrations/20270323a_raport_zilnic_tichete_rpc.sql); aici doar se povestește ce a făcut.

const plural = (n, unu, multe) => `${n} ${n === 1 ? unu : multe}`

export function mesajTichete(rez) {
  if (!rez || rez.ok !== true) return { text: '⚠️ Răspuns neașteptat de la server pentru tichetele automate.', avert: true }
  if (rez.zi === 'trecuta') return { text: 'ℹ️ Zi anterioară: tichetele automate (utilaje, aprovizionare) se trimit doar din raportul de azi.', avert: false }
  const avarii = Array.isArray(rez.avarii) ? rez.avarii : []
  const parti = [], avert = []
  const noi = avarii.filter(a => a.tichet === 'nou' && !a.deja)
  if (noi.length) parti.push(`🎫 ${plural(noi.length, 'tichet deschis', 'tichete deschise')} la Logistică pt. utilaje defecte (${noi.map(a => a.numar_tichet || a.eticheta).join(', ')}).`)
  const existente = avarii.filter(a => a.tichet === 'exista' && !a.deja)
  if (existente.length) parti.push(`🎫 ${existente.map(a => a.eticheta).join(', ')}: avaria era deja la mecanic (tichet deschis), nu s-a dublat.`)
  const probNoi = avarii.filter(a => a.problema === 'noua' && !a.deja).length
  if (probNoi) parti.push(`🔧 ${plural(probNoi, 'problemă nouă', 'probleme noi')} în Probleme Parc.`)
  const note = avarii.filter(a => a.problema === 'nota' && !a.deja)
  if (note.length) parti.push(`🔧 Notă adăugată la problema deja deschisă (${note.map(a => a.eticheta).join(', ')}).`)
  const deja = avarii.filter(a => a.deja).length
  if (deja) parti.push(`↩️ ${plural(deja, 'utilaj era deja trimis', 'utilaje erau deja trimise')} din acest raport (nimic nou).`)
  for (const a of avarii) {
    // lipsa responsabilului se spune și la reluare (deja): tichetul deschis atunci de funcție e tot fără cineva care să-l vadă (review r1 P2-5)
    if (a.tichet === 'nou' && a.responsabil === false) avert.push(`tichetul pentru ${a.eticheta} e deschis FĂRĂ responsabil (nu e setat responsabilul implicit pentru Logistică în Tichete): sună la mecanic.`)
    if (a.deja) continue
    if (a.stare_schimbata === false && a.stare && a.stare !== 'Nefunctional') avert.push(`${a.eticheta} rămâne „${a.stare}” în Logistica (starea o ține mecanicul).`)
  }
  const manuale = Array.isArray(rez.manuale) ? rez.manuale : []
  if (manuale.length) avert.push(`${manuale.map(m => `„${m}”`).join(', ')}: utilaj fără fișă în Logistica, nu primește tichet automat — deschide-l din 🎫 Raportare problemă.`)
  const ap = rez.aprovizionare || {}
  if (ap.stare === 'noua') parti.push(`🛒 Cererea de aprovizionare a plecat la Achiziții${ap.numar_tichet ? ' (' + ap.numar_tichet + ')' : ''}.`)
  else if (ap.stare === 'actualizata') parti.push('🛒 Cererea de aprovizionare a fost actualizată la Achiziții.')
  else if (ap.stare === 'inchisa') avert.push('cererea de aprovizionare a acestui raport e deja ÎNCHISĂ la Achiziții, nu se redeschide: pentru materiale noi sună la Achiziții.')
  else if (ap.stare === 'stearsa') avert.push('cererea de aprovizionare a acestui raport a fost ștearsă la Achiziții și nu se reface automat: sună la Achiziții.')
  // și „neschimbata” (reluare / reeditare fără text nou): cererea deschisă e tot fără cineva care s-o vadă
  if ((ap.stare === 'noua' || ap.stare === 'actualizata' || ap.stare === 'neschimbata') && ap.responsabil === false) avert.push('cererea de aprovizionare e deschisă FĂRĂ responsabil (nu e setat responsabilul implicit pentru Comercial în Tichete): sună la Achiziții.')
  return { text: [parti.join(' '), avert.length ? '⚠️ ' + avert.join(' ') : ''].filter(Boolean).join(' '), avert: avert.length > 0 }
}
