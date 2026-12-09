# Verificarea independentă a workerului „grafic automat” (review adversarial P2-8, 09.12.2026) — DOAR citește, nu pornește și nu oprește nimic.
#   "C:\Program Files\Python313\python.exe" -I -B -X utf8 scripts\server\grafic_worker_verifica.py [RADACINA] [--json]
# RADACINA implicită: C:\ProgramData\Gazpet\grafic-automat. Citește RADACINA\stare.json (scris de lansator la fiecare rulare) și RADACINA\OPRIT.
# Ieșire: o linie „OK …” / „OPRIT …” / „ALERTĂ …” și codul 0 (OK, OPRIT) sau 1 (ALERTĂ). Pragurile:
#   - stare.json lipsă sau ilizibil                          → ALERTĂ (lansatorul n-a rulat niciodată cu această versiune sau nu poate scrie);
#   - o oră din viitor (peste 5 minute)                      → ALERTĂ (ceas greșit sau fișier scris de altcineva: nu se ia drept OK);
#   - rulare în lucru („in_lucru”) mai veche de 50 de minute → ALERTĂ (limita lansatorului e 45; în limită = OK „în lucru”, fără alte praguri);
#   - ultima rulare mai veche de 10 minute (task la 2 min)   → ALERTĂ „task-ul nu mai rulează”;
#   - ultima rulare cu rezultat de eroare                    → ALERTĂ cu rezultatul și detaliul;
#   - ultimul „ok” mai vechi de 30 de minute                 → ALERTĂ „fără rulare reușită” (erori repetate);
#   - fișierul OPRIT prezent                                 → OPRIT (informativ, cod 0): oprirea e o decizie, nu o defecțiune.
# Progresul COZII (cereri care stau) nu se vede de aici: îl verifică interogarea din worker/grafic-automat/README.md („Supravegherea”).
import json, os, sys, time
from datetime import datetime, timezone

PRAG_RULARE_S = 10 * 60
PRAG_OK_S = 30 * 60
PRAG_IN_LUCRU_S = 50 * 60   # limita lansatorului (45 min) + 5 min
PRAG_VIITOR_S = 5 * 60
EROARE = ('refuz', 'fara_jurnal', 'eroare_worker', 'timeout', 'eroare_lansator')


def evalueaza(stare, oprit, acum):
    """(nivel, mesaj); nivel ∈ OK / OPRIT / ALERTĂ. stare = dict citit din stare.json sau None; acum = datetime cu fus."""
    if oprit:
        return 'OPRIT', 'fișierul OPRIT există: workerul nu preia și nu rezervă nimic (decizie de oprire, nu defecțiune)'
    if not isinstance(stare, dict):
        return 'ALERTĂ', 'stare.json lipsește sau e ilizibil: lansatorul nu a lăsat nicio urmă'

    def vechime(camp):
        try:
            return (acum - datetime.strptime(str(stare.get(camp)), '%Y-%m-%dT%H:%M:%S%z')).total_seconds()
        except (TypeError, ValueError):
            return None
    v = vechime('ultima_rulare')
    if v is None:
        return 'ALERTĂ', 'stare.json fără ora ultimei rulări'
    if v < -PRAG_VIITOR_S:
        return 'ALERTĂ', 'ora ultimei rulări e în viitor (ceas sau fișier greșit)'
    rez = stare.get('rezultat')
    if rez == 'in_lucru':
        if v > PRAG_IN_LUCRU_S:
            return 'ALERTĂ', f'rulare „în lucru” de {int(v // 60)} minute, peste limita lansatorului (45): procesul s-a blocat sau a murit fără urmă'
        return 'OK', f'rulare în lucru de {int(max(v, 0) // 60)} minute, commit {str(stare.get("commit") or "?")[:12]}'
    if v > PRAG_RULARE_S:
        return 'ALERTĂ', f'task-ul nu mai rulează: ultima rulare acum {int(v // 60)} minute'
    if rez in EROARE:
        return 'ALERTĂ', f'ultima rulare: {rez} — {str(stare.get("detaliu") or "")[:200]}'
    if rez != 'ok' and rez != 'oprit':
        return 'ALERTĂ', f'rezultat necunoscut în stare.json: {str(rez)[:40]}'
    o = vechime('ultimul_ok')
    if o is not None and o < -PRAG_VIITOR_S:
        return 'ALERTĂ', 'ora ultimului „ok” e în viitor (ceas sau fișier greșit)'
    if o is None or o > PRAG_OK_S:
        return 'ALERTĂ', 'fără rulare reușită de peste 30 de minute' if o is not None else 'nicio rulare reușită înregistrată'
    return 'OK', f'ultima rulare acum {int(max(v, 0))} s, commit {str(stare.get("commit") or "?")[:12]}'


def main(arg):
    radacina = next((a for a in arg if not a.startswith('--')), r'C:\ProgramData\Gazpet\grafic-automat')
    try:
        with open(os.path.join(radacina, 'stare.json'), encoding='utf-8') as f:
            stare = json.load(f)
    except (OSError, ValueError):
        stare = None
    nivel, mesaj = evalueaza(stare, os.path.exists(os.path.join(radacina, 'OPRIT')), datetime.now(timezone.utc).astimezone())
    if '--json' in arg:
        print(json.dumps({'nivel': nivel, 'mesaj': mesaj}, ensure_ascii=False))
    else:
        print(f'{nivel} grafic-automat: {mesaj}')
    return 1 if nivel == 'ALERTĂ' else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
