// detect_plate_orphan_msgs — RETRASĂ (06.12.2026, decizia owner-ului după auditul importului de motorină; PR „OCR = doar propunere”).
// v5 (ultima publicată sub acest slug) atașa automat poza, autorul și șantierul pe alimentare și înlocuia poza / decizia OCR manuală existentă.
// Logica nouă (v6, DOAR propunere pe mesaj) trăiește sub slug-ul `wa-ocr-propuneri`: destinație distinctă, ca ecranul nou să nu poată
// porni niciodată v5 (review Jakarinos r2). Singurul consumator (ImportWhatsAppModal.jsx) cheamă slug-ul nou.
// Stub-ul neutralizează slug-ul vechi până la ștergerea din producție (decizia lui Răzvan); se publică cu verify_jwt=true (CI verifică lipsa din NO_JWT).
// Revenire: supabase/functions_retrase/README.md (grup A, rândul detect_plate_orphan_msgs) + istoricul git al folderului wa-ocr-propuneri.
Deno.serve(() => new Response(JSON.stringify({ error: 'functie retrasa' }), { status: 410, headers: { 'Content-Type': 'application/json' } }))
