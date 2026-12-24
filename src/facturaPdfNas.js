// Facturi emise: legarea PDF-ului (re)generat de rândul facturii.
// Containerul de sincronizare NAS ia rândurile cu pdf_path nenul și nas_synced = false, scrie fișierul pe NAS, apoi pune
// nas_synced = true + nas_path. Un PDF refăcut (același număr sau număr nou) trebuie deci să pună înapoi nas_synced = false,
// altfel pe NAS rămâne PDF-ul vechi. nas_path NU se atinge: îl rescrie containerul.
// Rezultatul update-ului se verifică (L01/L02/L05): eroare sau 0 rânduri = PDF nelegat → fără „PDF generat”, fără email automat.

// { ok:true } | { ok:false, necunoscut:bool, mesaj } — necunoscut = rețea / server (5xx): nu știm dacă rândul s-a scris.
export async function legaPdfDeFactura(client, idFactura, pdfPath) {
  if (!idFactura) return { ok: false, necunoscut: false, mesaj: 'Factura nu are încă un număr de înregistrare: salvează întâi factura.' }
  let res
  try {
    res = await client.from('facturi_emise')
      .update({ pdf_path: pdfPath, status: 'emisa', nas_synced: false })
      .eq('id', idFactura)
      .select('id')
  } catch (e) {
    return { ok: false, necunoscut: true, mesaj: mesajNelegat(true, (e && e.message) || 'fără răspuns') }
  }
  const { data, error, status } = res || {}
  if (error) {
    const cert = Number.isInteger(status) && status >= 400 && status < 500   // doar 4xx = refuz sigur (L05)
    return { ok: false, necunoscut: !cert, mesaj: mesajNelegat(!cert, error.message || 'eroare necunoscută') }
  }
  if (!Array.isArray(data) || data.length !== 1) {
    return { ok: false, necunoscut: false, mesaj: mesajNelegat(false, 'factura nu a fost găsită sau nu ai drept s-o modifici') }
  }
  return { ok: true }
}

function mesajNelegat(necunoscut, detaliu) {
  return necunoscut
    ? `PDF-ul a fost urcat, dar nu știm dacă factura a fost actualizată (${detaliu}). Emailul NU a fost trimis. Redeschide factura și verifică PDF-ul înainte să reîncerci „Salvează + PDF”.`
    : `PDF-ul a fost urcat, dar factura NU a fost actualizată (${detaliu}). Emailul NU a fost trimis și PDF-ul nu ajunge pe NAS. Reîncearcă „Salvează + PDF”.`
}
