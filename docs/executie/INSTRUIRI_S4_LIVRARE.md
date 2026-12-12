# Instruiri zilnice — S4: ordinea de livrare (migrarea 20270225a + clientul)

Clientul din acest PR (și din #1401, preluat aici) cheamă `fn_instruiri_confirma_zi(p_zi, p_pdf_path, p_amprenta)` — varianta cu TREI argumente, care există DOAR după aplicarea migrării `20270225a_instruiri_extern_amprenta`.
Pe o bază rămasă la 20270223a / 20270224a, „Confirmă prezența și generează PDF” NU poate confirma un dosar: UI-ul arată „Confirmarea cere migrarea 20270225a … Nu s-a confirmat nimic” (test în `instruiriFlux.test.js`), iar nimic nu se confirmă și nu se consumă numere în plus (rezervarea e idempotentă).
Invers, migrarea aplicată înaintea clientului strică clientul VECHI (varianta cu 2 argumente dispare): de aceea ordinea e obligatorie.

1. Aplicarea migrării 20270225a (runner L15, cu „da” de la Răzvan; probă pe clonă: apply → rollback → reapply, manifest 18 obiecte).
2. Îmbinarea PR-ului cu clientul (Vercel deployează în ~3 min; până atunci confirmarea cere migrarea și o spune).
3. Redeploy al funcțiilor edge `instruiri-semnatura-primeste` și `instruiri-semnaturi-zi` (modulul comun s-a schimbat în S3).
4. Închiderea #1401 (preluat).

Revenire: `supabase/revenire/20270225a_instruiri_extern_amprenta_ROLLBACK.sql` (refuză dacă un rol extern e setat) readuce varianta cu 2 argumente — doar împreună cu revenirea clientului.
