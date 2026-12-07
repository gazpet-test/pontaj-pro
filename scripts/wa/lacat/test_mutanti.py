# Mutantii reparatiilor r2: fiecare scoate O reparatie din wa_lacat.py (copie temporara) si ruleaza testul care trebuie sa o prinda.
#   python -X utf8 test_mutanti.py      -> iesire = numarul de mutanti NEprinsi (0 = toti prinsi)
import os, sys, shutil, subprocess, tempfile

MOD = os.path.dirname(os.path.abspath(__file__))
MUTANTI = [
    ("M1 eliberare fara oprirea driverului (P1-1)", "        ok, cate = _opreste_descendenti()\n", "        ok, cate = True, 0\n", "F", "F2 "),
    ("M2 gardianul nu anuleaza firul principal (P1-1)", "            if not deja_final: _st[\"anulat\"] = True\n", "            pass\n", "F", "F5 "),
    ("M3 mutex de spargere furat dupa vechime (P1-2)",
     "    if info and stare_titular(info) == \"mort\":\n",
     "    if True:\n        o = citeste_octeti(cale_m)\n", "G", "G14b"),
    ("M4 stergere fara verificarea identitatii (P1-2)", "    if got == asteptat:\n", "    if True:\n", "G", "G14c"),
    ("M5 eliberare care ignora esecul (P2-5)", "        _jurnal_erori(\"eliberare_esuata\", lacat=os.path.basename(cale), rezultat=r)\n",
     "        _st[\"eliberat\"] = True; return True\n", "A", "A6 "),
    ("M6 curatarea inregistrata dupa luare (P2-5)", "            atexit.register(_la_iesire); _semnale(); _st[\"inregistrat\"] = True\n",
     "            _st[\"inregistrat\"] = True\n", "A", "A4 Ctrl+C in fereastra 'dupa_rename'"),
    ("M7 copil viu ignorat la „mort” (P1-2 / B->A)", "    if copii is None or copii: return \"necunoscut\"\n", "    pass\n", "G", "G8 "),
    # instalarea / revenirea (wa_mentenanta.py, test_wa_mentenanta.py)
    ("M8 enumerare esuata tratata ca „nimic gasit” (P1-3)", "        if r.returncode != 0: raise Refuz(", "        if False: raise Refuz(", "-", "I1 "),
    ("M9 fara enumerare DUPA mutarea vechilor (P1-3)", "refuz\n        gasite, nevazute = procese_wa(", "refuz\n        gasite, nevazute = [], []; _nu = (", "-", "N3 "),
    ("M10 revenire fara sha256 pe backup (P2-4)", "            if sha(b) != e[\"original\"]: raise Refuz(", "            if False: raise Refuz(", "-", "R3 "),
    ("M11 revenire automata: vechile puse inapoi INAINTEA scoaterii noilor (versiuni amestecate)",
     "    _punct(\"revenire_partiala\")\n",
     "    _punct(\"revenire_partiala\")\n    for f in reversed(mutate):\n        if not os.path.exists(os.path.join(L, f)): _muta(os.path.join(bak, f), os.path.join(L, f))\n    mutate = [f for f in mutate if os.path.exists(os.path.join(bak, f))]\n", "-", "N11 "),
]
MUTANTI = [m + (("wa_mentenanta.py", "test_wa_mentenanta.py") if m[3] == "-" else ("wa_lacat.py", "test_wa_lacat.py")) for m in MUTANTI]
neprinsi = 0
if len(sys.argv) > 1: MUTANTI = [m for m in MUTANTI if m[0].split()[0] in sys.argv[1:]]
for nume, vechi, nou, sec, test, modul, suita in MUTANTI:
    T = tempfile.mkdtemp(prefix="wa_mut_"); D = os.path.join(T, "lacat")
    shutil.copytree(MOD, D, ignore=shutil.ignore_patterns("__pycache__"))
    f = os.path.join(D, modul); s = open(f, encoding="utf-8", newline="").read()
    if "\r\n" in s: vechi, nou = vechi.replace("\n", "\r\n"), nou.replace("\n", "\r\n")   # checkout cu CRLF (autocrlf)
    if s.count(vechi) != 1: print("EROARE_MUTANT", nume, "(textul nu apare exact o data)"); neprinsi += 1; continue
    open(f, "w", encoding="utf-8", newline="").write(s.replace(vechi, nou))
    r = subprocess.run([sys.executable, "-X", "utf8", os.path.join(D, suita)] + (["--doar", sec] if sec != "-" else []), capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    prins = any(l.startswith("FAIL " + test) for l in r.stdout.splitlines())
    print(("PRINS   " if prins else "NEPRINS ") + nume + f"  (testul {test.strip()})", flush=True)
    if not prins: neprinsi += 1; print(r.stdout[-2500:], r.stderr[-1500:])
    shutil.rmtree(T, ignore_errors=True)
print(f"== MUTANTI: {len(MUTANTI) - neprinsi}/{len(MUTANTI)} prinsi")
sys.exit(neprinsi)
