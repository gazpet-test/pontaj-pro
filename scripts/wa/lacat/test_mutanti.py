# Mutantii reparatiilor r2: fiecare scoate O reparatie din wa_lacat.py (copie temporara) si ruleaza testul care trebuie sa o prinda.
#   python -X utf8 test_mutanti.py      -> iesire = numarul de mutanti NEprinsi (0 = toti prinsi)
import os, sys, shutil, subprocess, tempfile

MOD = os.path.dirname(os.path.abspath(__file__))
MUTANTI = [
    ("M1 ajutorul elibereaza fara sa opreasca driverul ramas (P1-1)", "        ok, cate = _opreste_descendenti(pid, creat)\n", "        ok, cate = True, 0\n", "F", "F2 "),
    ("M17 eliberare normala fara bariera (P1 r4)", "        if (_st[\"folosit\"] or cate) and not bariera(", "        if False and not bariera(", "F", "F13"),
    ("M19 ajutorul de la termen fara bariera (P1 r4)", "        if not bariera(cont_din_cale(cale), \"ajutor\"):", "        if False:", "F", "F14"),
    ("M20 spargerea unui titular mort fara bariera (P1 r4)", "    confirmat = bariera(cont_din_cale(cale), \"spargere\")\n", "    confirmat = True\n", "F", "F15"),
    ("M21 bariera neconfirmata tratata ca reusita (P1 r4)", "    if r == tok: return True\n", "    return True\n", "F", "F16a"),
    ("M22 bariera doar cand exista un driver viu (P1 r3/r4)", "        if (_st[\"folosit\"] or cate) and not bariera(", "        if (cate) and not bariera(", "F", "F13"),
    ("M23 modulul barierei luat din mediu fara restrictie (P1 r4)", "        if not os.path.normcase(os.path.realpath(v)).startswith(teste):", "        if False:", "F", "F17"),
    ("M18 fara a doua verificare a parintelui (pid refolosit, P2 r3)", "            if (c, p) not in perechi:", "            if False:", "G", "G19"),
    ("M2 gardianul nu anuleaza firul principal (P1-1)", "            if not deja_final: _st[\"anulat\"] = True\n", "            pass\n", "F", "F5 "),
    ("M3 spargere = citire + unlink (fara CAS) (P1-2 r2)", "    r = sterge_daca_identic(cale, o)\n    if r == \"lipsa\": return \"liber\"\n",
     "    os.unlink(cale); r = \"scos\"\n", "G", "G14b"),
    ("M4 CAS fara compararea octetilor (P1-2 r2)", "        if got != asteptat:\n", "        if False:\n", "G", "G15b"),
    ("M12 gardianul elibereaza din proces, inainte de iesire (P1-1 r2)", "        ok = _porneste_ajutor()\n", "        ok = elibereaza()\n", "F", "F10"),
    ("M13 unealta trece peste marcajul de mentenanta (r2)", "        if os.path.exists(marcaj_mentenanta()):", "        if False:", "G", "G18"),
    ("M5 eliberare care ignora esecul (P2-5)", "        _jurnal_erori(\"eliberare_esuata\", lacat=os.path.basename(cale), rezultat=r)\n",
     "        _st[\"eliberat\"] = True; return True\n", "A", "A6 "),
    ("M6 curatarea inregistrata dupa luare (P2-5)", "            atexit.register(_la_iesire); _semnale(); _st[\"inregistrat\"] = True\n",
     "            _st[\"inregistrat\"] = True\n", "A", "A4 Ctrl+C in fereastra 'dupa_rename'"),
    ("M7 copil viu ignorat la „mort” (P1-2 / B->A)", "    if copii is None or copii: return \"necunoscut\"\n", "    pass\n", "G", "G8 "),
    # instalarea / revenirea (wa_mentenanta.py, test_wa_mentenanta.py)
    ("M8 enumerare esuata tratata ca „nimic gasit” (P1-3)", "        if r.returncode != 0: raise Refuz(", "        if False: raise Refuz(", "-", "I1 "),
    ("M9 fara enumerare DUPA mutarea vechilor (P1-3)", "refuz\n        gasite, nevazute = procese_wa(", "refuz\n        gasite, nevazute = [], []; _nu = (", "-", "N3 "),
    ("M10 revenire fara sha256 pe backup (P2-4)", "            if sha(b) != e[\"original\"]: raise Refuz(", "            if False: raise Refuz(", "-", "R3 "),
    ("M14 revenirea republica versiunea instalata fara enumerare (P1-3 r2)", "            if puse:\n", "            if False:\n", "-", "R10"),
    ("M15 manifest verificat doar intern (P2-4 r2)", "    if sorted(F) != sorted(cfg[\"fisiere\"]):", "    if False:", "-", "R12"),
    ("M16 linie de comanda goala acceptata (P2-5 r2)", "        if not isinstance(cl, str) or not cl.strip():", "        if cl is None:", "-", "I6 "),
    ("M24 recuperare fara verificarea manifestului fata de inventar (P2 r4)", "            raise Refuz(f\"manifestul nu corespunde inventarului aprobat", "            pass  # (f\"manifestul nu corespunde inventarului aprobat", "-", "N15"),
    ("M25 recuperare care accepta un titular viu / necunoscut (P2 r4)", "    if s != \"mort\": raise Refuz(f\"titularul garzii", "    if False: raise Refuz(f\"titularul garzii", "-", "N18"),
    ("M26 recuperare fara enumerarea proceselor (P2 r4)", "comanda_enum)\n        if gasite or nevazute:\n            raise Refuz(\"ruleaza procese WhatsApp / neverificabile: \" + json.dumps({\"gasite\": gasite, \"nevazute\": nevazute}, ensure_ascii=False)[:1500])\n        src = ", "comanda_enum)\n        src = ", "-", "N17"),
    ("M31 lacatul de recuperare luat DUPA citiri (cursa r5)", "    _punct(\"recupereaza_lacat_luat\")\n", "    WL.sterge_daca_identic(gr, gc); _punct(\"recupereaza_lacat_luat\")\n", "-", "N20"),
    ("M32 marcajul eliberat inaintea lacatelor de tab (r5)", "        for cale, o in reversed(garda):", "        for cale, o in garda:", "-", "N21a"),
    ("M27 recuperare care suprascrie un fisier live necunoscut (P2 r4)", "            raise Refuz(f\"{f} live are un continut necunoscut", "            pass  # (f\"{f} live are un continut necunoscut", "-", "N16"),
    ("M28 identitate filtrata dupa prefixe volatile (P2 r4)", "    return t or None", "    return None if re.match(r'(?i)^(online|typing|last seen|scrie)', t) else (t or None)", "Q", "Q3 "),
    ("M29 doua identitati lipsa considerate aceeasi conversatie (P2 r4)", "return id1 is not None and id2 is not None and id1 == id2", "return id1 == id2", "Q", "Q5b"),
    ("M30 numar potrivit pe sufix (P2 r4)", "doar_cifre(n) == tel for n", "doar_cifre(n)[-9:] == tel[-9:] for n", "Q", "Q6d"),
    ("M33 unealta nu reverifica marcajul dupa crearea lacatului de tab (r6)", "                if not os.path.exists(marcaj_mentenanta()): break", "                break", "L-", "N23a"),
    ("M34 eliberarea blocata de un copil de sistem mai vechi (incident 13.12)", "if _mai_vechi_decat(c, p, pc, sist):", "if False:", "G", "G21"),
    ("M35 titular mort necunoscut din cauza unui copil de sistem mai vechi (incident 13.12)", "if _mai_vechi_decat(c, p, creat_minim, sist):", "if False:", "G", "G22"),
    ("M36 orice copil inaccesibil sarit, fara dovada varstei (Jakarinos #1408)", "    return pp == int(parinte) and isinstance(cr, int) and cr < creat_parinte", "    return True", "G", "G23"),
    ("M49 ora egala acceptata ca mai veche (#1408 r2)", "and cr < creat_parinte", "and cr <= creat_parinte", "G", "G24 egal"),
    ("M50 parintele din fotografie neverificat (#1408 r2)", "    return pp == int(parinte) and isinstance(cr, int)", "    return isinstance(cr, int)", "G", "G24 alt_ppid"),
    ("M51 descendent indirect inaccesibil omis (#1408 r4)", "            if s == \"necunoscut\" or creat is None: return None", "            if s == \"necunoscut\" or creat is None: continue", "G", "G27"),
    ("M37 cautarea prin tastatura in loc de fill (incident ciorna 13.12)", "    try: s.fill(tinta, timeout=10000); page.wait_for_timeout(300)", "    try: s.click(); page.keyboard.insert_text(tinta); page.wait_for_timeout(300)", "Q", "Q8 "),
    ("M38 fara verificarea conversatiei / ciornei deschise (incident ciorna 13.12)", "    if stare_deschisa(page) != inainte: raise CautareNesigura(\"conversatia deschisa / ciorna ei s-a schimbat in timpul cautarii\")", "    pass", "Q", "Q11"),
    ("M39 fara verificarea valorii cautarii (incident ciorna 13.12)", "    if \" \".join(v.split()) != tinta: raise", "    if False: raise", "Q", "Q10"),
    ("M40 are_focus mereu adevarat (incident ciorna 13.12)", "        return bool(loc.evaluate(", "        return True or bool(loc.evaluate(", "Q", "Q13"),
    ("M41 cautarea si in afara #side (Jakarinos r1 P1)", "SEL_CAUTARE = '#side input", "SEL_CAUTARE = 'input[aria-label*=\"earch\"], #side input", "Q", "Q14"),
    ("M42 fara verificarea unicitatii (Jakarinos r1 P1)", "    if len(v) != 1: raise CautareNesigura(", "    if not v: raise CautareNesigura(", "Q", "Q15"),
    ("M44 tastare fara verificarea conversatiei (Jakarinos r1 P1)", "    if citeste_identitate(page) != titlu: raise", "    if False: raise", "Q", "Q19"),
    ("M45 conversatie fara titlu acceptata (Jakarinos r2 P1)", "    if titlu is None: raise CautareNesigura(\"conversatie deschisa fara titlu", "    if False: raise CautareNesigura(\"conversatie deschisa fara titlu", "Q", "Q20"),
    ("M46 tasta fara verificarea textului asteptat (Jakarinos r2 P1)", "        if v not in (asteptat, asteptat + NL): raise", "        if False: raise", "Q", "Q21"),
    ("M47 tasta cu titlul None acceptata (Jakarinos r2 P1)", "    if titlu is None: raise CautareNesigura(f\"titlul conversatiei tinta lipseste", "    if False: raise CautareNesigura(f\"titlul conversatiei tinta lipseste", "Q", "Q22"),
    ("M48 golire acceptata cu spatii (Jakarinos r2 P2)", "    if v not in (\"\", NL): raise", "    if v.strip(): raise", "Q", "Q23"),
    ("M11 revenire automata: vechile puse inapoi INAINTEA scoaterii noilor (versiuni amestecate)",
     "    _punct(\"revenire_partiala\")\n",
     "    _punct(\"revenire_partiala\")\n    for f in reversed(mutate):\n        if not os.path.exists(os.path.join(L, f)): _muta(os.path.join(bak, f), os.path.join(L, f))\n    mutate = [f for f in mutate if os.path.exists(os.path.join(bak, f))]\n", "-", "N11 "),
]
MUTANTI = [m + (("wa_mentenanta.py", "test_wa_mentenanta.py") if m[3] == "-" else ("wa_lacat.py", "test_wa_mentenanta.py") if m[3] == "L-"
                else ("wa_antet.py", "test_wa_antet.py") if m[3] == "Q"
                else ("wa_lacat.py", "test_wa_lacat.py")) for m in MUTANTI]
neprinsi = 0
if len(sys.argv) > 1: MUTANTI = [m for m in MUTANTI if m[0].split()[0] in sys.argv[1:]]
for nume, vechi, nou, sec, test, modul, suita in MUTANTI:
    T = tempfile.mkdtemp(prefix="wa_mut_"); D = os.path.join(T, "lacat")
    shutil.copytree(MOD, D, ignore=shutil.ignore_patterns("__pycache__"))
    f = os.path.join(D, modul); s = open(f, encoding="utf-8", newline="").read()
    if "\r\n" in s: vechi, nou = vechi.replace("\n", "\r\n"), nou.replace("\n", "\r\n")   # checkout cu CRLF (autocrlf)
    if s.count(vechi) != 1: print("EROARE_MUTANT", nume, "(textul nu apare exact o data)"); neprinsi += 1; continue
    open(f, "w", encoding="utf-8", newline="").write(s.replace(vechi, nou))
    r = subprocess.run([sys.executable, "-X", "utf8", os.path.join(D, suita)] + (["--doar", sec] if sec not in ("-", "Q", "L-") else []), capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    prins = any(l.startswith("FAIL " + test) for l in r.stdout.splitlines())
    print(("PRINS   " if prins else "NEPRINS ") + nume + f"  (testul {test.strip()})", flush=True)
    if not prins: neprinsi += 1; print(r.stdout[-2500:], r.stderr[-1500:])
    shutil.rmtree(T, ignore_errors=True)
print(f"== MUTANTI: {len(MUTANTI) - neprinsi}/{len(MUTANTI)} prinsi")
sys.exit(neprinsi)
