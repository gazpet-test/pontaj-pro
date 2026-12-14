// Trierea unui mail fără AI (spec §9.1). Unitatea = (proiect, mesaj), nu fișierul.
import { normalizeazaNume } from './normalizare.js'
import { tipDinNume, TIPURI } from './reguli.js'

const MINUTE_COMPLET = 20
const MAX_CANDIDATI_FARA_CHEIE = 5
const MIME_PDF = 'application/pdf'
const MIME_WORD = ['application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
const MIME_NECUNOSCUT = ['application/octet-stream', '', null, undefined]

function fel(f) {
  const mime = (f.mime_type || '').toLowerCase()
  const ext = String(f.nume_fisier || '').split('.').pop().toLowerCase()
  if (mime === MIME_PDF) return 'pdf'
  if (MIME_WORD.includes(mime)) return 'word'
  if (MIME_NECUNOSCUT.includes(f.mime_type) || MIME_NECUNOSCUT.includes(mime)) {
    if (ext === 'pdf') return 'pdf'
    if (ext === 'doc' || ext === 'docx') return 'word'
  }
  return null
}

const eAnexa = f => /^anexa/.test(normalizeazaNume(f.nume_fisier))
// Redirecționare: FW: / Fwd:, eventual după unul sau mai multe RE:
const eRedirectionat = subiect => /^\s*(?:re\s*:\s*)*(?:fw|fwd)\s*:/i.test(String(subiect || ''))

/**
 * @param {{id:number, nume_fisier:string, mime_type?:string, expeditor?:string, subiect?:string, created_at:string}[]} fisiere
 * @param {{acum:string|number|Date, domeniuPropriu:string}} optiuni
 * @returns {{stare:'asteapta'|'exclus'|'neclar'|'de_citit', motiv:string|null, principal:object|null, celelalte:object[]}}
 */
export function triazaMail(fisiere, optiuni) {
  const gol = (stare, motiv) => ({ stare, motiv, principal: null, celelalte: [...(fisiere || [])] })
  if (!Array.isArray(fisiere) || !fisiere.length) return gol('exclus', 'fara_fisiere')

  const acum = new Date(optiuni.acum).getTime()
  const ultim = Math.max(...fisiere.map(f => new Date(f.created_at).getTime()))
  if (!Number.isFinite(acum) || !Number.isFinite(ultim)) return gol('neclar', 'timp_invalid')
  if (acum - ultim < MINUTE_COMPLET * 60000) return gol('asteapta', 'mail_incomplet')

  const primul = fisiere[0]
  const domeniu = String(optiuni.domeniuPropriu || '').toLowerCase().replace(/^@/, '')
  // adresa din expeditor: ultima pereche <...> sau tot șirul
  const adresa = (/<([^<>]+)>\s*$/.exec(primul.expeditor || '') || [null, primul.expeditor || ''])[1].trim().toLowerCase()
  if (domeniu && adresa.endsWith('@' + domeniu) && !eRedirectionat(primul.subiect)) return gol('exclus', 'trimis_de_noi')

  const candidati = fisiere.filter(f => fel(f))
  if (!candidati.length) return gol('exclus', 'fara_document_text')

  const cuCheie = candidati.map(f => ({ f, tip: tipDinNume(f.nume_fisier) }))
  if (candidati.length > MAX_CANDIDATI_FARA_CHEIE && !cuCheie.some(c => c.tip)) return gol('neclar', 'prea_multe_documente')

  const rang = c => [
    c.tip ? TIPURI.indexOf(c.tip) : TIPURI.length, // (1) cuvânt-cheie de tip, în ordinea priorității
    eAnexa(c.f) ? 1 : 0,                           // anexele sunt ultimele la orice egalitate
    fel(c.f) === 'pdf' ? 0 : 1,                    // (2) PDF înaintea Word
    c.f.id,                                        // (3) cel mai mic id
  ]
  cuCheie.sort((a, b) => {
    const ra = rang(a), rb = rang(b)
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i]
    return 0
  })
  const principal = cuCheie[0].f
  return { stare: 'de_citit', motiv: null, principal, celelalte: fisiere.filter(f => f !== principal) }
}
