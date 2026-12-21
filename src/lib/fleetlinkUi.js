// FleetLink (Atlas Copco) — textele și clasificările din ecran (butonul „Sincronizează FleetLink” + jurnalul). Fără React, testabil.
// Decizia despre citiri (validă / suspectă / nelegată) o ia BD-ul (fn_fleetlink_rulare_inchide); aici doar se afișează.

// codurile de eroare ale rulării (lista albă din 20270302a) → text pentru om
export const TEXT_EROARE = {
  configurare_lipsa: 'Integrarea FleetLink nu e configurată încă.',
  configurare_invalida: 'Integrarea FleetLink e configurată greșit.',
  token_refuzat: 'FleetLink a refuzat contul (utilizator / parolă).',
  token_indisponibil: 'FleetLink nu răspunde acum.',
  token_invalid: 'Răspuns neașteptat de la FleetLink la autentificare.',
  flota_refuzata: 'FleetLink a refuzat accesul la lista de utilaje.',
  flota_indisponibila: 'FleetLink nu răspunde acum.',
  raspuns_invalid: 'Răspuns neașteptat de la FleetLink.',
  paginare_invalida: 'Răspuns neașteptat de la FleetLink (pagini).',
  paginare_prea_lunga: 'Răspunsul FleetLink are prea multe pagini.',
  prea_multe_utilaje: 'Răspunsul FleetLink are prea multe utilaje.',
  timp_depasit: 'FleetLink a răspuns prea încet.',
  eroare_interna: 'Eroare neașteptată la sincronizare.',
  rezultat_invalid: 'Eroare la salvarea în ERP (date neașteptate).',
  scriere_bd: 'Eroare la salvarea în ERP; nu s-a salvat nimic din această rulare.',
}
export const textEroare = cod => TEXT_EROARE[cod] || (cod ? `Eroare (${cod}).` : 'Eroare.')

// de ce o citire NU a intrat în ore (stare + motiv din logistica_fleetlink_citiri)
export const TEXT_MOTIV = {
  scade: 'orele sunt mai mici decât ultima citire bună (contor înlocuit?)',
  ritm: 'creștere imposibilă în timpul scurs (peste 24 h pe zi)',
  plafon: 'peste 50.000 h — valoare imposibilă',
  viitor: 'citire cu dată din viitor',
  veche: 'citire mai veche decât ultima citire bună',
}
export function textCitire(c) {
  if (!c) return ''
  if (c.stare === 'nelegata') return 'seria nu e trecută pe niciun utilaj din ERP (Serie șasiu)'
  if (c.stare === 'ambigua') return 'aceeași serie e trecută pe mai multe utilaje'
  if (c.stare === 'suspecta') return TEXT_MOTIV[c.motiv] || 'citire de verificat'
  return 'intrată în ore'
}

// Rezumatul unei rulări (rândul din logistica_fleetlink_rulari) într-o linie.
export function rezumatRulare(r) {
  if (!r) return 'Nicio sincronizare încă.'
  if (r.stare === 'in_curs') return 'Sincronizare în curs…'
  if (r.stare === 'abandonata') return 'Sincronizarea s-a întrerupt (fără rezultat).'
  if (r.stare === 'eroare') return textEroare(r.eroare)
  const p = [`${r.utilaje_citite ?? 0} utilaje citite`, `${r.noi_valide ?? 0} citiri noi intrate în ore`]
  if (r.suspecte) p.push(`${r.suspecte} de verificat`)
  if (r.nelegate || r.ambigue) p.push(`${(r.nelegate || 0) + (r.ambigue || 0)} serii nelegate`)
  if (r.fara_ore) p.push(`${r.fara_ore} fără ore`)
  if (r.invalide) p.push(`${r.invalide} necitibile`)
  return p.join(' · ')
}
// rularea are ceva care cere atenția omului?
export const areProbleme = r => !!r && (r.stare === 'eroare' || r.stare === 'abandonata' || (r.suspecte || 0) + (r.nelegate || 0) + (r.ambigue || 0) + (r.invalide || 0) + (r.conflicte || 0) > 0)

// Răspunsul funcției edge (supabase.functions.invoke) → { tip: 'ok' | 'avertisment' | 'eroare' | 'necunoscut', text }.
// status = codul HTTP (din error.context la non-2xx), corp = JSON-ul răspunsului (sau null dacă nu s-a putut citi).
// L05: 500 „rezultat_necunoscut” și orice eroare de rețea = NECUNOSCUT (poate s-a salvat) — se recitește jurnalul, nu se reapasă orbește.
export function clasificaRaspuns(status, corp) {
  if (status === 200 && corp && corp.ok === true) {
    const c = corp.contoare || {}
    const dev = (c.suspecte || 0) + (c.nelegate || 0) + (c.ambigue || 0) + (c.invalide || 0)
    return { tip: dev ? 'avertisment' : 'ok', text: 'Sincronizare reușită: ' + rezumatRulare({ stare: 'ok', ...c }) }
  }
  if (status === 200 && corp && corp.deja) return { tip: 'necunoscut', text: 'Rularea fusese deja închisă; vezi jurnalul.' }
  if (status === 200 && corp) return { tip: 'eroare', text: textEroare(corp.eroare) }
  if (status === 409 && corp?.error === 'prea_des') return { tip: 'avertisment', text: 'Ultima sincronizare a pornit acum mai puțin de 2 minute. Încearcă puțin mai târziu.' }
  if (status === 409) return { tip: 'avertisment', text: 'O sincronizare e deja în curs. Așteaptă să se termine.' }
  if (status === 401 || status === 403) return { tip: 'eroare', text: 'Nu ai drept să pornești sincronizarea FleetLink.' }
  return { tip: 'necunoscut', text: 'Nu știm dacă sincronizarea s-a terminat (răspuns pierdut). Verifică jurnalul peste un minut, nu reapăsa imediat.' }
}

// Momentul FleetLink afișat în ora României.
export const fmtMoment = iso => {
  const d = iso ? new Date(iso) : null
  if (!d || Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d)
}
