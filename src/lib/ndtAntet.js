// ════════════════════════════════════════════════════════════════════════
// Antetul buletinelor NDT — forma numărului și metoda, pentru garda „metodă ↔ număr” din ecranul de încărcare.
// Copie a funcțiilor din supabase/functions/izo-ndt-citeste/antet.ts (edge-ul le folosește la granițe, ecranul la gardă);
// paritatea e testată pe același tabel de cazuri (supabase/functions/izo-ndt-citeste/cazuri_antet.json), din ambele părți (L19).
// Funcții pure, fără importuri.
// ════════════════════════════════════════════════════════════════════════

/** Forma canonică a numărului de buletin, pentru COMPARAȚII: fără spații, majuscule, fără zerourile din față ale unui număr („0331” = „331”). */
export function canonNumar(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const s = String(v).toUpperCase().replace(/\s+/g, '')
  if (!s) return null
  return s.replace(/^0+(?=\d)/, '')
}

/**
 * Metoda tipărită într-un câmp scurt (sau aleasă de om) → metoda ERP (PM, PA-UT, UT, PT, RT, VT); necunoscut / ambiguu → null.
 * PA-UT înaintea lui UT (alternativa lungă întâi); MT (particule magnetice) = PM în ERP.
 */
export function metodaDinCamp(v) {
  if (typeof v !== 'string') return null
  const s = v.toUpperCase().replace(/[\s_.]+/g, ' ').trim()
  if (!s || s.length > 80) return null
  const are = re => re.test(s)
  const familii = new Set()
  if (are(/PHASED ?ARRAY|(?:^|[^A-Z])PA ?-? ?UT(?![A-Z])|(?:^|[^A-Z])PAUT(?![A-Z])/)) familii.add('PA-UT')
  else if (are(/ULTRASUNET|ULTRASONIC|ULTRASON|(?:^|[^A-Z])UT(?![A-Z])/)) familii.add('UT')
  if (are(/PARTICULE ?MAGNETICE|MAGNETIC ?PARTICLE|PULBERI ?MAGNETICE|(?:^|[^A-Z])MT(?![A-Z])|(?:^|[^A-Z])PM(?![A-Z])/)) familii.add('PM')
  if (are(/RADIOGRAF|(?:^|[^A-Z])RT(?![A-Z])/)) familii.add('RT')
  if (are(/PENETRANT|(?:^|[^A-Z])PT(?![A-Z])/)) familii.add('PT')
  if (are(/VIZUAL|VISUAL|(?:^|[^A-Z])VT(?![A-Z])/)) familii.add('VT')
  return familii.size === 1 ? [...familii][0] : null
}
