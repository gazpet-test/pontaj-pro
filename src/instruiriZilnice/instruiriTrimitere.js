// instruiriTrimitere.js — reguli de afișare pentru trimiterea pe mail (E4). Regulile REALE (5 minute, 09:00, ziua dosarului) le aplică BD-ul (20270226a); aici doar anunțul pentru MP
// și decizia „trebuie confirmare explicită” (aceeași definiție ca în BD: altă zi SAU de la 09:00 ora României), ca butonul să știe când să întrebe.
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export function oraRomaniei(acum = new Date()) {
  const p = Object.fromEntries(FMT.formatToParts(acum).map(x => [x.type, x.value]))
  return { data: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) }
}
export const esteTarziu = (data, acum = new Date()) => { const o = oraRomaniei(acum); return !(o.data === data && o.minute < 9 * 60) }
// la confirmare: se trimite singur dacă confirmarea e în ziua dosarului și înainte de 08:59:00 (≥ 5 minute după confirmare până la 08:54; de la 08:54 la prima rulare, planul beneficiarului; cronul rulează la minute întregi,
// deci o confirmare de la 08:59:00 încolo ar avea prima rulare la 09:00 — prea târziu)
export const seTrimiteAutomat = (data, acum = new Date()) => { const o = oraRomaniei(acum); return o.data === data && o.minute < 9 * 60 - 1 }
// mesajul de după confirmare: trimiterea AUTOMATĂ pleacă doar dacă dosarul e confirmat de MP / șef de șantier / owner (verifică BD-ul după confirmat_de) — clientul nu știe rolul, deci nu promite necondiționat;
// fără E4 în BD (migrarea neaplicată: `e4 = false`) nu se promite nimic despre trimitere
export const mesajTrimitere = (data, acum = new Date(), e4 = true) => !e4 ? '' : (seTrimiteAutomat(data, acum)
  ? ` Dacă ai confirmat ca MP, șef de șantier sau administrator, PDF-ul se trimite automat pe mail ${oraRomaniei(acum).minute >= 8 * 60 + 54 ? 'imediat (confirmare târzie, la prima rulare)' : 'în ~5 minute'}; în alt caz folosește „Trimite acum”.`
  : ' Nu se mai trimite automat (după 08:58 sau altă zi): folosește „Trimite acum”.')
export const TEXT_STARE = {
  netrimis: 'netrimis', in_curs: 'se trimite…', trimis: 'trimis', esuat: 'eșuat', necunoscut: 'rezultat necunoscut',
}
