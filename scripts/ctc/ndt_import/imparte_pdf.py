# Împărțirea unui PDF de dosar care conține mai multe buletine (ex. „PAUT 299 + MT 300”) în câte un PDF pe buletin.
# De ce: în ERP amprenta fișierului (SHA-256) e unică pe proiect printre buletinele neanulate (fn_sud_buletin_incarca),
# deci același PDF nu poate fi arhivat la două buletine fără o migrare (varianta A = fără migrare).
# Paginile se COPIAZĂ din original (aceleași obiecte de imagine, fără re-scanare / re-comprimare); fișierul nou e
# determinist (fără ID nou, metadatele originalului), ca o rulare repetată să dea aceeași amprentă.
import hashlib
import os
import re


def nume_parte(nume_original, metoda_document, numar):
    """„PAUT 182 si MT 183.pdf” + PAUT + 182 → „PAUT 182 si MT 183 - PAUT 182.pdf” (fără caractere interzise în Windows)."""
    baza = re.sub(r'\.pdf$', '', nume_original, flags=re.I)
    s = '%s - %s %s.pdf' % (baza, metoda_document or 'BULETIN', numar or 'fara_numar')
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', s)


def imparte(cale_pdf, parti, dir_iesire):
    """parti = [(nume_fisier, [pagini 1-based])] → [{nume, sha256, octeti, pagini}]. Necesită PyMuPDF (pymupdf)."""
    import pymupdf  # noqa: import local — modulul e opțional (fără el extractorul dă JSON-ul fără PDF-uri împărțite)
    os.makedirs(dir_iesire, exist_ok=True)
    out = []
    with pymupdf.open(cale_pdf) as src:
        meta = {k: v for k, v in (src.metadata or {}).items() if k in ('title', 'author', 'subject', 'keywords', 'creator', 'producer', 'creationDate', 'modDate')}
        for nume, pagini in parti:
            if not pagini or min(pagini) < 1 or max(pagini) > src.page_count or pagini != list(range(pagini[0], pagini[-1] + 1)):
                raise ValueError('pagini invalide pentru %s: %s (PDF-ul are %d)' % (nume, pagini, src.page_count))
            with pymupdf.open() as nou:
                nou.insert_pdf(src, from_page=pagini[0] - 1, to_page=pagini[-1] - 1)
                nou.set_metadata(meta)
                date = nou.tobytes(garbage=3, deflate=True, no_new_id=True)
            cale = os.path.join(dir_iesire, nume)
            with open(cale, 'wb') as f:
                f.write(date)
            out.append({'nume': nume, 'sha256': hashlib.sha256(date).hexdigest(), 'octeti': len(date), 'pagini': pagini})
    return out
