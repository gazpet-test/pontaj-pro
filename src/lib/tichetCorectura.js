export const CAMPURI = ['ore', 'diurna', 'supliment_hrana', 'zi_stearsa', 'zi_adaugata', 'norma']

export function citesteCorectura(metadata) {
  if (metadata?.corectura_pontaj === undefined) return { ok: false, motiv: 'lipsa' }
  const corectura = metadata.corectura_pontaj
  if (!corectura || typeof corectura !== 'object' || Array.isArray(corectura)) return { ok: false, motiv: 'Corectură invalidă' }
  if (corectura.versiune !== 1) return { ok: false, motiv: 'Versiune invalidă' }
  if (!Array.isArray(corectura.randuri) || corectura.randuri.length === 0) return { ok: false, motiv: 'Rânduri invalide sau lipsă' }
  for (const rand of corectura.randuri) {
    if (!rand || typeof rand !== 'object' || Array.isArray(rand)) return { ok: false, motiv: 'Rând invalid' }
    if (typeof rand.angajat !== 'string' || !rand.angajat.trim()) return { ok: false, motiv: 'Angajat invalid' }
    if (typeof rand.data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rand.data)) return { ok: false, motiv: 'Dată invalidă' }
    if (!CAMPURI.includes(rand.camp)) return { ok: false, motiv: 'Câmp invalid' }
    if (typeof rand.inainte !== 'string' || typeof rand.dupa !== 'string') return { ok: false, motiv: 'Valori înainte sau după invalide' }
  }
  return { ok: true, corectura }
}

export function poateDecide({ profil, tichet, corectura }) {
  return profil?.is_owner === true && tichet?.status === 'in_analiza' && corectura != null && corectura.decizie == null
}

export function construiesteDecizie({ metadataCurenta, valoare, profil, motiv, acum }) {
  const rezultat = citesteCorectura(metadataCurenta)
  if (!rezultat.ok) return rezultat
  if (rezultat.corectura.decizie != null) return { ok: false, motiv: 'Există deja o decizie' }
  if (!['aprobat', 'respins'].includes(valoare)) return { ok: false, motiv: 'Decizie invalidă' }
  if (motiv != null && typeof motiv !== 'string') return { ok: false, motiv: 'Motiv invalid' }
  const motivCurat = motiv?.trim() || null
  if (valoare === 'respins' && (!motivCurat || motivCurat.length < 3)) return { ok: false, motiv: 'Motivul respingerii trebuie să aibă cel puțin 3 caractere' }
  if (!profil?.id) return { ok: false, motiv: 'Profil invalid' }
  return {
    ok: true,
    metadata: {
      ...metadataCurenta,
      corectura_pontaj: {
        ...rezultat.corectura,
        decizie: { valoare, de: profil.id, de_nume: profil.name || profil.email || null, la: acum, motiv: motivCurat },
      },
    },
  }
}

export function statusDupaDecizie(valoare) {
  if (valoare === 'aprobat') return 'in_lucru'
  if (valoare === 'respins') return 'respins'
  throw new Error('Decizie invalidă')
}
