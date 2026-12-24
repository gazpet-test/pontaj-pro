// „Am uitat parola”: importat PRIMUL în main.jsx (înaintea App.jsx și a Sentry.init).
// Prima barieră e scriptul clasic din <head>-ul index.html (data-gazpet="parola"): rulează înaintea ORICĂRUI modul — la build, Rollup pune
// clientul Supabase într-un pachet comun evaluat înaintea pachetului de intrare, deci ordinea importurilor nu ajunge singură. El mută
// fragmentul în window.__gazpetLinkParola; aici se decide (link de recuperare → memorie + /parola-noua; altceva → fragmentul înapoi).
// Fără script (de ex. testele), aceeași funcție citește direct adresa.
import { preiaRecuperareDinAdresa } from './parolaLogica.js'

if (typeof window !== 'undefined') preiaRecuperareDinAdresa(window.location, window.history, window)
