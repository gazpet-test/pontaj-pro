// Marketing — numele stărilor pe înțeles și mesajele bazei (regulile din migrarea 20270315a) traduse pentru om.
export const STARI = {
  ciorna:       { l: 'Ciornă', c: 'yellow' },
  aprobata:     { l: 'Aprobată', c: 'blue' },
  in_publicare: { l: 'Se publică…', c: 'orange' },
  in_procesare: { l: 'Facebook pregătește clipul', c: 'orange' },
  de_verificat: { l: 'De verificat pe pagină', c: 'orange' },
  publicata:    { l: 'Publicată', c: 'green' },
  eroare:       { l: 'Eroare', c: 'red' },
  anulata:      { l: 'Anulată', c: 'dim' },
}
export const STARI_LA_FACEBOOK = ['in_publicare', 'in_procesare', 'de_verificat']

const MESAJE = [
  ['MARKETING_ACCES_REFUZAT', 'Nu ai drept pentru această acțiune.'],
  ['MARKETING_POSTARE_BLOCATA', 'Postarea se publică sau e deja publicată: nu se mai poate schimba.'],
  ['MARKETING_TEXT_GOL', 'Scrie întâi textul postării.'],
  ['MARKETING_MEDIA_GOL', 'Adaugă întâi poze sau un clip.'],
  ['MARKETING_MEDIA_LIPSA', 'Un fișier al postării lipsește. Adaugă din nou pozele sau clipul.'],
  ['MARKETING_MEDIA_TIP', 'Un fișier al postării nu are tipul potrivit. Adaugă din nou pozele sau clipul.'],
  ['MARKETING_MEDIA_MARIME', 'Un fișier al postării e prea mare. Adaugă din nou pozele sau clipul.'],
  ['MARKETING_MEDIA_FORMA', 'Fișierele postării nu sunt bune. Adaugă din nou pozele sau clipul.'],
  ['MARKETING_SANTIER_NEPOSTABIL', 'Șantierul nu mai e bifat „postabil”.'],
  ['MARKETING_TRECERE_NEPERMISA', 'Acțiunea nu e permisă în starea în care e postarea.'],
  ['MARKETING_CLIP_CUNOSCUT', 'Clipul are deja codul de la Facebook: nu se poate marca „nu a apărut”. Apasă „Verifică acum”.'],
  ['MARKETING_CAMP_SERVER', 'Acțiunea nu e permisă (câmpul se completează automat).'],
]
// eroare de la baza de date (supabase-js) → text pentru om
export function mesajBaza(error) {
  const t = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`
  for (const [cod, m] of MESAJE) if (t.includes(cod)) return m
  if (/row-level security|permission denied/i.test(t)) return 'Nu ai drept pentru această acțiune.'
  return error?.message || 'Eroare necunoscută.'
}
