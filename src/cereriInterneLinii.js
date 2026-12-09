// Bug hunt 09.12.2026, #10 — editarea unei cereri interne (draft) rescrie liniile: DELETE, apoi INSERT.
// Înainte, eroarea DELETE-ului se ignora: o ștergere refuzată lăsa INSERT-ul să adauge liniile noi PESTE cele vechi.
// Acum: liniile vechi se citesc întâi (pentru refacere), ștergerea se verifică (eroare, iar apoi „au rămas linii?”) și orice
// abatere OPREȘTE salvarea înaintea inserării, cu mesaj. Înlocuirea atomică antet + linii cere un RPC (migrare, alt job).

// Eșec SIGUR = răspuns 4xx (cererea a fost refuzată, nimic scris). Rețea / 5xx / fără status = rezultat necunoscut (L05).
export const esecCert = r => Number.isInteger(r?.status) && r.status >= 400 && r.status < 500

// Întoarce { ok:true, vechi:[rânduri] } sau { ok:false, mesaj }.
export async function stergeLiniiCerere(db, comandaId) {
  const r0 = await db.from('comanda_linii').select('*').eq('comanda_id', comandaId)
  if (r0.error) return { ok: false, mesaj: `Antetul cererii s-a salvat, dar liniile NU: nu am putut citi liniile existente (${r0.error.message || 'eroare'}). Liniile au rămas neschimbate; reîncearcă.` }
  const vechi = r0.data || []
  if (vechi.length >= 1000) return { ok: false, mesaj: 'Cererea are prea multe linii pentru editare din formular. Liniile au rămas neschimbate.' }

  const r1 = await db.from('comanda_linii').delete().eq('comanda_id', comandaId).select('id')
  if (r1.error) {
    return { ok: false, mesaj: esecCert(r1)
      ? `Antetul cererii s-a salvat, dar liniile NU: liniile vechi nu s-au putut șterge (${r1.error.message || 'refuz'}). Liniile au rămas neschimbate.`
      : `Antetul cererii s-a salvat, dar ștergerea liniilor vechi are rezultat necunoscut (${r1.error.message || 'eroare de rețea'}). Reîncarcă cererea și verifică liniile înainte să salvezi din nou.` }
  }
  // Dovada: după ștergere nu mai rămâne nicio linie (RLS poate „șterge” 0 rânduri fără eroare).
  const r2 = await db.from('comanda_linii').select('id').eq('comanda_id', comandaId)
  if (r2.error) return { ok: false, mesaj: `Antetul cererii s-a salvat, dar nu am putut verifica ștergerea liniilor vechi (${r2.error.message || 'eroare'}). Reîncarcă cererea și verifică liniile înainte să salvezi din nou.` }
  const ramase = (r2.data || []).length
  if (ramase > 0) {
    const sterse = new Set((r1.data || []).map(x => String(x.id)))
    const deRefacut = vechi.filter(l => sterse.has(String(l.id)))
    const refacere = deRefacut.length ? await refaLinii(db, deRefacut) : ''
    return { ok: false, mesaj: `Antetul cererii s-a salvat, dar liniile NU: ${ramase} din ${vechi.length} linii vechi nu au putut fi șterse (drepturi?). Liniile noi nu s-au adăugat.${refacere}` }
  }
  return { ok: true, vechi }
}

// Pune la loc liniile vechi șterse (doar după un eșec SIGUR al inserării). Întoarce textul de adăugat la mesaj.
export async function refaLinii(db, vechi) {
  if (!vechi?.length) return ''
  const r = await db.from('comanda_linii').insert(vechi)
  if (r.error) return ` ATENȚIE: liniile vechi NU au putut fi puse la loc (${r.error.message || 'eroare'}); reîncarcă cererea și refă liniile.`
  return ' Liniile vechi au fost puse la loc.'
}

// Inserarea liniilor noi după o ștergere reușită: la eșec SIGUR se pun la loc cele vechi; la rezultat necunoscut NU
// (inserarea poate fi reușit — refacerea ar dubla), se cere verificarea. Întoarce null la succes sau mesajul de eroare.
export async function insereazaLiniiNoi(db, rows, vechi) {
  const r = await db.from('comanda_linii').insert(rows)
  if (!r.error) return null
  if (esecCert(r)) return `Liniile noi nu s-au salvat (${r.error.message || 'refuz'}).` + await refaLinii(db, vechi)
  return `Salvarea liniilor are rezultat necunoscut (${r.error.message || 'eroare de rețea'}). Reîncarcă cererea și verifică liniile înainte să salvezi din nou.`
}
