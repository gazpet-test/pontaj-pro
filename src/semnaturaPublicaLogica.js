// Logica paginii publice de semnătură (/s): verificarea desenului și citirea răspunsului funcției edge. Pură, testată în semnaturaPublica.test.js.

// același prag ca pagina veche din funcție: cel puțin 25 de puncte desenate și o lățime de cel puțin 8% din chenar
export const MIN_PUNCTE = 25
export const MIN_LATIME = 0.08
export function desenSuficient(d, latimeChenar) {
  if (!d || !Number.isFinite(d.puncte) || !Number.isFinite(d.minX) || !Number.isFinite(d.maxX) || !(latimeChenar > 0)) return false
  return d.puncte >= MIN_PUNCTE && d.maxX - d.minX >= latimeChenar * MIN_LATIME
}

// răspunsul funcției: { ok: boolean, mesaj: string }. Orice altă formă (corp ilizibil, fără mesaj) = eroare vizibilă, nu „trimis”.
export async function citesteRaspuns(raspuns) {
  let j = null
  try { j = await raspuns.json() } catch { j = null }
  const mesaj = j && typeof j.mesaj === 'string' && j.mesaj.trim() ? j.mesaj : null
  if (j && j.ok === true && raspuns.ok) return { ok: true, mesaj: mesaj || 'Semnătura a fost trimisă. Mulțumim!' }
  return { ok: false, mesaj: mesaj || 'Răspuns neașteptat. Încearcă din nou peste câteva minute.' }
}
