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
    if (!dataReala(rand.data)) return { ok: false, motiv: 'Dată inexistentă în calendar' }
    if (typeof rand.inainte !== 'string' || typeof rand.dupa !== 'string') return { ok: false, motiv: 'Valori înainte sau după invalide' }
  }
  // câmpurile afișate de ecran se validează și ele (Jak #1375 r1 P1-2): invalid = mesaj roșu, fără butoane
  if (corectura.nota != null && typeof corectura.nota !== 'string') return { ok: false, motiv: 'Notă invalidă' }
  if (corectura.generat_la != null && typeof corectura.generat_la !== 'string') return { ok: false, motiv: 'Data generării invalidă' }
  if (corectura.decizie != null) {
    const d = corectura.decizie
    if (typeof d !== 'object' || Array.isArray(d)) return { ok: false, motiv: 'Decizie invalidă' }
    if (!['aprobat', 'respins'].includes(d.valoare)) return { ok: false, motiv: 'Decizie invalidă' }
    if (typeof d.de !== 'string' || !d.de) return { ok: false, motiv: 'Decizie fără autor' }
    if (d.de_nume != null && typeof d.de_nume !== 'string') return { ok: false, motiv: 'Decizie invalidă' }
    if (typeof d.la !== 'string' || !Number.isFinite(Date.parse(d.la))) return { ok: false, motiv: 'Decizie fără dată validă' }
    if (d.motiv != null && typeof d.motiv !== 'string') return { ok: false, motiv: 'Motiv invalid' }
  }
  return { ok: true, corectura }
}

// 'YYYY-MM-DD' existent în calendar (fără new Date('YYYY-MM-DD'), L17)
function dataReala(s) {
  const [y, m, d] = s.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1) return false
  const zileLuna = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return d <= zileLuna
}

/** Amprenta previzualizării (ce a văzut ownerul): aceeași amprentă = același conținut. */
export function amprentaCorectura(corectura) {
  if (!corectura) return null
  const { generat_la = null, randuri = [], nota = null } = corectura
  return JSON.stringify({ generat_la, nota, randuri: randuri.map(r => [r.pontaj_id ?? null, r.employee_id ?? null, r.angajat, r.data, r.camp, r.inainte, r.dupa]) })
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
