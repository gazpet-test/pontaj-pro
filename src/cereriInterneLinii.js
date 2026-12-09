// Bug hunt 09.12.2026, #10 — editarea unei cereri interne (draft) rescrie liniile: DELETE, apoi INSERT.
// Înainte, eroarea DELETE-ului se ignora: o ștergere refuzată lăsa INSERT-ul să adauge liniile noi PESTE cele vechi.
// Acum: liniile vechi se citesc întâi (pentru refacere); DELETE-ul întoarce id-urile șterse, iar dovada ștergerii = toate
// id-urile citite apar în răspuns (RLS poate „șterge” 0 rânduri fără eroare). Orice abatere OPREȘTE salvarea înaintea
// inserării, cu mesaj. Înlocuirea atomică antet + linii cere un RPC (migrare, alt job).
// r2 (Jakarinos): fără recitire după DELETE (o recitire eșuată după o ștergere reușită lăsa cererea fără linii); rezultatele
// necunoscute (rețea / 5xx) sunt raportate distinct de refuzuri, ca omul să nu refacă de mână ce poate exista deja (L05).

// Eșec SIGUR = răspuns 4xx (cererea a fost refuzată, nimic scris). Rețea / 5xx / fără status = rezultat necunoscut (L05).
export const esecCert = r => Number.isInteger(r?.status) && r.status >= 400 && r.status < 500

const NECUNOSCUT_VERIFICA = 'Reîncarcă cererea și verifică liniile înainte să salvezi sau să completezi ceva.'

// Pune la loc liniile vechi (după o ștergere confirmată). Întoarce { stare:'ok'|'refuz'|'necunoscut', mesaj }.
export async function refaLinii(db, vechi) {
  if (!vechi?.length) return { stare: 'ok', mesaj: '' }
  const r = await db.from('comanda_linii').insert(vechi)
  if (!r.error) return { stare: 'ok', mesaj: ' Liniile vechi au fost puse la loc.' }
  if (esecCert(r)) return { stare: 'refuz', mesaj: ` ATENȚIE: liniile vechi NU au putut fi puse la loc (${r.error.message || 'refuz'}); reîncarcă cererea și refă liniile.` }
  return { stare: 'necunoscut', mesaj: ` Punerea la loc a liniilor vechi are rezultat necunoscut (${r.error.message || 'eroare de rețea'}). ${NECUNOSCUT_VERIFICA}` }
}

// Întoarce { ok:true, vechi:[rânduri] } sau { ok:false, mesaj }. Mesajul nu presupune nimic despre antet (îl adaugă apelantul).
export async function stergeLiniiCerere(db, comandaId) {
  const r0 = await db.from('comanda_linii').select('*').eq('comanda_id', comandaId)
  if (r0.error) return { ok: false, mesaj: `Nu am putut citi liniile existente (${r0.error.message || 'eroare'}); liniile au rămas neschimbate, reîncearcă.` }
  const vechi = r0.data || []
  if (vechi.length >= 1000) return { ok: false, mesaj: 'Cererea are prea multe linii pentru editare din formular; liniile au rămas neschimbate.' }

  const r1 = await db.from('comanda_linii').delete().eq('comanda_id', comandaId).select('id')
  if (r1.error) {
    return { ok: false, mesaj: esecCert(r1)
      ? `Liniile vechi nu s-au putut șterge (${r1.error.message || 'refuz'}); liniile au rămas neschimbate, cele noi nu s-au adăugat.`
      : `Ștergerea liniilor vechi are rezultat necunoscut (${r1.error.message || 'eroare de rețea'}); liniile noi nu s-au adăugat. ${NECUNOSCUT_VERIFICA}` }
  }
  if (!Array.isArray(r1.data)) return { ok: false, mesaj: `Ștergerea liniilor vechi nu a confirmat ce a șters; liniile noi nu s-au adăugat. ${NECUNOSCUT_VERIFICA}` }
  const sterse = new Set(r1.data.map(x => String(x.id)))
  const neconfirmate = vechi.filter(l => !sterse.has(String(l.id)))
  if (neconfirmate.length) {
    // ștergere fără efect (0 rânduri) sau parțială: se pun la loc cele șterse și se oprește
    const refacere = await refaLinii(db, vechi.filter(l => sterse.has(String(l.id))))
    return { ok: false, mesaj: `${neconfirmate.length} din ${vechi.length} linii vechi nu au putut fi șterse (drepturi?); liniile noi nu s-au adăugat.${refacere.mesaj}` }
  }
  return { ok: true, vechi }
}

// Inserarea liniilor noi după o ștergere confirmată. Întoarce null la succes sau { stare:'refuz'|'necunoscut', mesaj }.
// Refuz SIGUR (4xx) → liniile vechi se pun la loc. Rezultat necunoscut → NU (inserarea poate fi reușit; refacerea ar dubla).
export async function insereazaLiniiNoi(db, rows, vechi) {
  const r = await db.from('comanda_linii').insert(rows)
  if (!r.error) return null
  if (esecCert(r)) {
    const refacere = await refaLinii(db, vechi)
    return { stare: 'refuz', mesaj: `Liniile noi au fost refuzate (${r.error.message || 'refuz'}).${refacere.mesaj}` }
  }
  return { stare: 'necunoscut', mesaj: `Salvarea liniilor noi are rezultat necunoscut (${r.error.message || 'eroare de rețea'}). ${NECUNOSCUT_VERIFICA}` }
}
