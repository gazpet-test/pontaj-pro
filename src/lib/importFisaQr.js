// Importul fișei gestionarului (template-ul de alimentări, Logistica → Import alimentări) — decizia owner-ului 07.12.2026 (b):
// rândurile pentru un utilaj care a fost deja alimentat PRIN QR în aceeași zi, din același rezervor, NU se mai importă (stocul rezervorului
// ar scădea de două ori: trigger-ul scade la orice rând cu rezervor). Se raportează ca „deja prin QR”.
//
// Rezervorul unui rând din fișă îl pune în BD trigger-ul fn_alimentari_auto_rezervor: rezervorul ACTIV al cărui nume, fără spațiile de la
// capete și cu litere mici, e egal cu stația scrisă în fișă (LOWER(TRIM(nume)) = LOWER(TRIM(statie_combustibil)) AND activ = true).
// Aici aceeași regulă (paritatea pe un tabel de cazuri în importFisaQr.test.js). TRIM din PostgreSQL scoate doar spațiul obișnuit.

const trimPg = s => String(s).replace(/^ +| +$/g, '')
export const cheieStatie = s => (s == null ? null : trimPg(s).toLowerCase())

/** Id-urile rezervoarelor active pe care trigger-ul le-ar potrivi cu stația din fișă ([] = niciunul: rândul nu atinge stocul). */
export function rezervoarePentruStatie(statie, rezervoare) {
  const k = cheieStatie(statie)
  if (k == null) return []
  return (rezervoare || []).filter(r => r && r.activ === true && cheieStatie(r.nume) === k).map(r => r.id)
}

export const cheieQr = (activeId, data, rezervorId) => `${activeId}|${data}|${rezervorId}`

/**
 * Împarte rândurile fișei: cele pentru care există deja o alimentare QR din rezervor (același utilaj, aceeași zi, același rezervor) ies
 * în dejaQr; restul rămân de importat. rezervoare = [{ id, nume, activ }]; qr = rândurile QR din rezervor [{ active_id, data_alimentare, rezervor_id }].
 * Dacă stația din fișă se potrivește cu mai multe rezervoare (nume care diferă doar prin litere mari), rândul iese dacă ORICARE are QR
 * (prudent: mai bine raportat decât scăzut de două ori).
 */
export function separaDejaPrinQr(randuri, rezervoare, qr) {
  const setQr = new Set((qr || []).filter(q => q && q.rezervor_id != null).map(q => cheieQr(q.active_id, String(q.data_alimentare).slice(0, 10), q.rezervor_id)))
  const deImportat = [], dejaQr = []
  for (const r of randuri || []) {
    const ids = rezervoarePentruStatie(r.statie_combustibil, rezervoare)
    if (ids.some(id => setQr.has(cheieQr(r.active_id, r.data_alimentare, id)))) dejaQr.push(r)
    else deImportat.push(r)
  }
  return { deImportat, dejaQr }
}

const listaScurta = rs => rs.slice(0, 5).map(r => `${r.data_alimentare} · ${r.activ_label} · ${r.cantitate_litri} L`).join('; ') + (rs.length > 5 ? ` … +${rs.length - 5}` : '')

/** Mesajul de la finalul importului: câte s-au importat, câte au fost sărite ca duplicate și câte „deja prin QR” (cu primele 5). */
export function mesajImportFisa({ inserate, cuSantier, sarite = [], dejaQr = [] }) {
  if (inserate === 0) {
    const motive = [sarite.length ? `${sarite.length} rânduri există deja` : null,
      dejaQr.length ? `${dejaQr.length} rânduri deja trimise prin QR din rezervor (${listaScurta(dejaQr)})` : null].filter(Boolean)
    return { tip: 'info', text: `Nimic de importat: ${motive.join(' · ') || 'niciun rând'}` }
  }
  const fara = inserate - cuSantier
  let text = fara > 0
    ? `✓ Import reușit: ${inserate} alimentări (${cuSantier} cu șantier, ${fara} fără)`
    : `✓ Import reușit: ${inserate} alimentări cu șantier asociat`
  if (sarite.length) text += ` · ${sarite.length} rânduri sărite ca duplicate (${listaScurta(sarite)})`
  if (dejaQr.length) text += ` · ${dejaQr.length} rânduri sărite: deja trimise prin QR din rezervor (${listaScurta(dejaQr)})`
  return { tip: 'success', text }
}

/** Datele (min, max) și utilajele rândurilor care ating un rezervor — ce trebuie citit din BD pentru regula de mai sus. */
export function perimetruCitireQr(randuri, rezervoare) {
  const atinse = (randuri || []).filter(r => rezervoarePentruStatie(r.statie_combustibil, rezervoare).length > 0)
  if (!atinse.length) return null
  const date = atinse.map(r => r.data_alimentare).filter(Boolean).sort()
  return { deLa: date[0], panaLa: date[date.length - 1], activeIds: [...new Set(atinse.map(r => r.active_id))].sort((a, b) => a - b) }
}

/**
 * Citește din BD alimentările QR din rezervor pentru perimetru (keyset pe id, toate paginile — L23). Eroarea se aruncă (L18: importul se
 * oprește, nu se face „orbește”). supabase = clientul; paginare = paginareKeyset din src/hrDeciziiUtil.js.
 */
export async function citesteQrRezervor(supabase, per, paginare) {
  if (!per) return []
  const tot = []
  for (let i = 0; i < per.activeIds.length; i += 200) {
    const ids = per.activeIds.slice(i, i + 200)
    const r = await paginare((ultim, pas) => {
      let q = supabase.from('logistica_alimentari').select('id, active_id, data_alimentare, rezervor_id')
        .eq('qr_sursa', 'oscar').not('rezervor_id', 'is', null).in('active_id', ids)
        .gte('data_alimentare', per.deLa).lte('data_alimentare', per.panaLa)
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id', { ascending: true }).limit(pas)
    })
    for (const x of r) tot.push(x)   // fără push(...r): la multe rânduri ar da RangeError
  }
  return tot
}
