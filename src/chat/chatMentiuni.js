// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: MENȚIUNILE „@nume” (funcții pure, fără React și fără rețea).
// CONTRACTUL (îl refolosește și citirea din baza de date, etapa 2 — notificarea pe telefon):
//   - mențiunea stă în textul mesajului ca „@” + profiles.name exact, cu spațiile multiple comprimate într-unul; nicio coloană nouă;
//   - se recunoaște doar pe lista de nume a membrilor conversației, fără diferență de majuscule (diacriticele contează, ca la ILIKE);
//   - înaintea lui „@” e începutul textului sau un caracter care nu e literă / cifră (deci nu un mail: ana@firma.ro nu e mențiune);
//   - după nume NU urmează literă / cifră („@Ion Pop” nu e mențiune în „@Ion Popescu”);
//   - la nume care se suprapun câștigă cel mai lung („@Ion Pop” = Ion Pop, nu Ion).
// ════════════════════════════════════════════════════════════════════════════

/** literă, cifră sau semn diacritic combinat (un nume scris descompus continuă cuvântul) */
const RE_CUVANT = /[\p{L}\p{N}\p{M}]/u
const eCuvant = ch => !!ch && RE_CUVANT.test(ch)

/** forma numelui din contract: spațiile (orice fel) comprimate, fără spații la capete */
export const normalizeazaNume = n => String(n ?? '').replace(/\s+/g, ' ').trim()
/** pentru căutarea din listă: fără diacritice, fără majuscule */
export const pliaza = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** lista de nume recunoscute: [{ user_id, nume }] cu nume nevid în forma contractului; cele mai lungi întâi (câștigă la suprapunere) */
export function numeMentionabile(membri) {
  const vazute = new Set()
  const r = []
  for (const m of membri || []) {
    const nume = normalizeazaNume(m?.nume)
    if (!nume || m?.user_id == null) continue
    const k = `${m.user_id}|${nume.toLowerCase()}`
    if (vazute.has(k)) continue
    vazute.add(k)
    r.push({ user_id: m.user_id, nume, mic: nume.toLowerCase() })
  }
  return r.sort((a, b) => b.nume.length - a.nume.length)
}

/** mențiunile din text: [{ start, end, user_id, nume }] (start = poziția lui „@”, end = după nume) */
export function gasesteMentiuni(text, membri) {
  const t = String(text ?? '')
  const lista = numeMentionabile(membri)
  const r = []
  if (!lista.length || !t.includes('@')) return r
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== '@' || eCuvant(t[i - 1])) continue
    for (const c of lista) {
      const end = i + 1 + c.nume.length
      if (end > t.length || t.slice(i + 1, end).toLowerCase() !== c.mic || eCuvant(t[end])) continue
      r.push({ start: i, end, user_id: c.user_id, nume: c.nume })
      i = end - 1
      break
    }
  }
  return r
}

/** textul pe bucăți: [{ text }] și [{ text, user_id }] pentru mențiuni (afișate ca noduri React, fără HTML) */
export function impartePeMentiuni(text, membri) {
  const t = String(text ?? '')
  const ms = gasesteMentiuni(t, membri)
  if (!ms.length) return t ? [{ text: t }] : []
  const r = []
  let p = 0
  for (const m of ms) {
    if (m.start > p) r.push({ text: t.slice(p, m.start) })
    r.push({ text: t.slice(m.start, m.end), user_id: m.user_id })
    p = m.end
  }
  if (p < t.length) r.push({ text: t.slice(p) })
  return r
}

/** textul îl menționează pe uid (după lista de nume dată); doi membri cu același nume sunt menționați amândoi */
export function mentioneaza(text, uid, membri) {
  if (uid == null) return false
  const mele = new Set(numeMentionabile(membri).filter(m => String(m.user_id) === String(uid)).map(m => m.mic))
  return mele.size > 0 && gasesteMentiuni(text, membri).some(m => mele.has(m.nume.toLowerCase()))
}

/** prenumele pentru notificare: profiles.name e „NUME PRENUME” → ce urmează după primul cuvânt (un singur cuvânt = el însuși) */
export function prenume(nume) {
  const p = normalizeazaNume(nume).split(' ').filter(Boolean)
  return p.length > 1 ? p.slice(1).join(' ') : p[0] || 'Cineva'
}

// ─── compozitorul: „@” scris, lista, înlocuirea ─────────────────────────────
export const MAX_INTEROGARE = 40
/**
 * Mențiunea în curs de scriere la cursor: { start (poziția lui „@”), interogare } sau null.
 * „@” la început sau după ceva care nu e literă / cifră; între „@” și cursor fără rând nou, fără alt „@”, fără spațiu la capete / dublu.
 */
export function interogareActiva(text, cursor) {
  const t = String(text ?? '')
  const c = Number.isInteger(cursor) ? Math.max(0, Math.min(cursor, t.length)) : t.length
  for (let i = c - 1; i >= 0 && c - i - 1 <= MAX_INTEROGARE; i--) {
    const ch = t[i]
    if (ch === '\n' || ch === '\r') return null
    if (ch !== '@') continue
    if (eCuvant(t[i - 1])) return null
    const q = t.slice(i + 1, c)
    // spațiul la capăt închide lista (și după alegere, „@Nume ” nu o redeschide); „ion p” o deschide din nou
    if (/^\s|\s$|\s{2}/.test(q)) return null
    return { start: i, interogare: q }
  }
  return null
}

/** activ = nu e marcat explicit inactiv în datele deja citite */
const eActiv = m => m?.activ !== false && m?.is_active !== false && m?.dezactivat !== true

/**
 * Membrii propuși pentru interogare (fără tine, fără conturile inactive, fără nume): orice cuvânt din nume care începe cu ce s-a scris,
 * fără diacritice și fără majuscule (și peste spații: „ion p” → „Ion Pop”). Ordinea: alfabetică.
 */
export function filtreazaMembri(membri, interogare, uid) {
  const q = pliaza(normalizeazaNume(interogare))
  const vazute = new Set()
  return (membri || [])
    .filter(m => m && m.user_id != null && String(m.user_id) !== String(uid) && eActiv(m))
    .map(m => ({ ...m, nume: normalizeazaNume(m.nume) }))
    .filter(m => {
      if (!m.nume || vazute.has(m.user_id)) return false
      const p = pliaza(m.nume)
      const ok = !q || p.startsWith(q) || [...p.matchAll(/ /g)].some(x => p.startsWith(q, x.index + 1))
      if (ok) vazute.add(m.user_id)
      return ok
    })
    .sort((a, b) => a.nume.localeCompare(b.nume, 'ro'))
}

/** alegerea din listă: „@Nume Complet ” în locul textului scris (de la „@” la cursor); cursorul după spațiu */
export function inlocuiesteMentiune(text, start, cursor, nume) {
  const t = String(text ?? '')
  const dupa = t.slice(cursor).replace(/^ /, '')
  const ins = '@' + normalizeazaNume(nume) + ' '
  return { text: t.slice(0, start) + ins + dupa, cursor: start + ins.length }
}

// ─── citirea „ai mențiuni necitite” (prin politicile existente) ─────────────
/**
 * Tiparul ILIKE pentru „@<nume>” oriunde în text: caracterele speciale LIKE (\ % _) se scapă cu „\”; „*” (pe care PostgREST îl
 * transformă în „%”) devine „_” (un caracter oarecare). Tiparul poate prinde mai mult, niciodată mai puțin: rezultatul se verifică
 * apoi exact, cu gasesteMentiuni.
 */
export function tiparLike(nume) {
  const n = normalizeazaNume(nume)
  if (!n) return null
  return '%@' + n.replace(/[\\%_]/g, x => '\\' + x).replace(/\*/g, '_') + '%'
}

/** Tiparul ILIKE pentru numele care ÎNCEP cu numele dat (suprapunerile: „Ion” / „Ion Pop”); spațiile = „%” (în profil pot fi mai multe, și la început).
 * Prinde și altele; începutul se verifică apoi exact, pe numele normalizat. */
export function tiparNumeMaiLungi(nume) {
  const n = normalizeazaNume(nume)
  return n ? '%' + n.replace(/[\\%_]/g, x => '\\' + x).replace(/\*/g, '_').replace(/ /g, '%') + '%' : null
}
