# Mutanti pentru legarea pe DOM-ul real (wa_colector.py): fiecare mutant e aplicat pe o COPIE a lui scripts/wa intr-un dosar temporar (sursa din repo nu se
# atinge), textul inlocuit trebuie sa apara EXACT o data, iar suita test_wa_colector.py trebuie sa PICE pe mutant (prins). Martorul (fara mutatie) trebuie sa treaca.
#   python -X utf8 scripts/wa/mutanti_wa_colector.py --jsdom <dosar cu node_modules/jsdom>   -> cod 0 = martorii trec si toti mutantii sunt prinsi
#   (fara --jsdom, mutantii extractorului sunt SARITI si codul e 1: rezultatul nu acopera extractorul)
import os, sys, shutil, tempfile, subprocess

AICI = os.path.dirname(os.path.abspath(__file__))
MUTANTI = [
    # identitatea: titlul + numarul verificate la FIECARE instantaneu (planifica) si la citire (cititorul)
    ("antet: instantaneu fara titlu acceptat", "or not isinstance(s, dict) or s.get(\"titlu\") is None: return False\n    if fara_marcaje(s[\"titlu\"]) != fara_marcaje(titlu)",
     "or not isinstance(s, dict): return False\n    if s.get(\"titlu\") is not None and fara_marcaje(s[\"titlu\"]) != fara_marcaje(titlu)"),
    ("antet: titlu schimbat intre instantanee acceptat", "if fara_marcaje(s[\"titlu\"]) != fara_marcaje(titlu) or not fara_marcaje(titlu): return False",
     "if not fara_marcaje(titlu): return False"),
    ("antet: verificarea pe instantaneu scoasa", "if not instantaneu_confirmat(s, tc, numar):", "if False:"),
    ("identitate (jak r1 P1): numele singur = identitate (numarul din panou ignorat)",
     "return s.get(\"panou\") is True and numar_din_detalii(s.get(\"numere\"), numar)", "return True"),
    ("identitate (jak r2 P1): titlul numeric = dovada numarului", "return s.get(\"panou\") is True and numar_din_detalii(s.get(\"numere\"), numar)",
     "return antet_confirma(s[\"titlu\"], numar, None) or (s.get(\"panou\") is True and numar_din_detalii(s.get(\"numere\"), numar))"),
    ("identitate: panou inchis acceptat", "return s.get(\"panou\") is True and numar_din_detalii(", "return numar_din_detalii("),
    ("identitate: cititorul nu mai verifica numarul pe instantaneu", "if c.get(\"titlu\") != self._titlu or not instantaneu_confirmat(c, self._titlu, self._numar): raise",
     "if c.get(\"titlu\") != self._titlu: raise"),
    ("identitate: numarul la deschidere presupus verificat", "self.numar_verificat = instantaneu_confirmat(c, titlu, self._numar)", "self.numar_verificat = True"),
    ("identitate: numarul neverificat acceptat", "if getattr(cititor, \"numar_verificat\", False) is not True or not isinstance(titlu, str)",
     "if not isinstance(titlu, str)"),
    ("identitate: Detalii contact = orice numar care contine numarul cerut", "return can == {b}", "return b in can"),
    ("identitate (jak r1 P2): instantaneu gol cu alt antet ignorat", "if nr[\"straina\"] or nr[\"antet_nepotrivit\"]:", "if nr[\"straina\"]:"),
    ("panou (jak r2 P2): butonul de inchidere cautat global", "    SEL_INCHIDE = ('[data-testid=\"drawer-right\"]:has([data-testid=\"chat-info-drawer\"]) [aria-label=\"Închide\"], '\n",
     "    SEL_INCHIDE = ('[aria-label=\"Închide\"], '\n"),
    ("panou (jak r2 P2): panou disparut -> se apasa totusi", "        if page.locator(self.SEL_PANOU).count() == 0: return\n", ""),
    ("panou: disparitia dupa click neverificata", "        try: page.locator(self.SEL_PANOU).first.wait_for(state=\"detached\", timeout=10000)\n",
     "        try: pass\n"),
    ("panou: inchidere cu mai multe butoane vizibile", "if len(inchise) != 1: raise RuntimeError(f\"ABORT_DETALII_NEINCHISE", "if not inchise: raise RuntimeError(f\"ABORT_DETALII_NEINCHISE"),
    ("panou: colectarea nu inchide panoul", "        if callable(termina):\n", "        if False:\n"),
    ("identitate: alt expeditor acceptat", "if et and et not in ETICHETE_EU and et != titlu + \":\": return \"straina\"", "if False: return \"straina\""),
    ("identitate: titlu neconfirmat acceptat", "if titlu is None: return \"straina\", None, semne, cheie", "if titlu is None: titlu = \"\""),
    # cheia
    ("cheie: forma veche / orice text acceptat", "RE_ID_MESAJ = re.compile(r\"^[0-9A-F]{16,64}$\")", "RE_ID_MESAJ = re.compile(r\"^[0-9A-Za-z_@.:-]{6,200}$\")"),
    ("cheie: conv-msg-<id> diferit acceptat", "if info.get(\"idTest\") != cheie: return \"cheie_invalida\"", "if False: return \"cheie_invalida\""),
    ("cheie (jak r1 P2): conv-msg-<id> absent acceptat", "if info.get(\"idTest\") != cheie: return \"cheie_invalida\"",
     "if info.get(\"idTest\") not in (None, cheie): return \"cheie_invalida\""),
    # directia
    ("directie: semnale contrare ignorate", "if trimis and primit: return None", "if False: return None"),
    ("directie: un singur semnal ajunge", "if len(trimis) >= 2: return \"trimis\"\n    if len(primit) >= 2: return \"primit\"",
     "if len(trimis) >= 1 and not primit: return \"trimis\"\n    if len(primit) >= 1: return \"primit\""),
    ("directie: coada inversata", "if \"out\" in coada: trimis.append(\"coada\")", "if \"out\" in coada: primit.append(\"coada\")"),
    ("directie: starea (bifele) inversata", "if any(s in STARI_TRIMIS for s in stare): trimis.append(\"stare\")", "if any(s in STARI_TRIMIS for s in stare): primit.append(\"stare\")"),
    ("directie: pozitia inversata", "if poz >= PRAG_POZITIE: trimis.append(\"pozitie\")", "if poz >= PRAG_POZITIE: primit.append(\"pozitie\")"),
    ("directie: expeditorul inversat", "(primit if fara_marcaje(exp) == titlu else trimis).append(\"expeditor\")", "(trimis if fara_marcaje(exp) == titlu else primit).append(\"expeditor\")"),
    ("directie: eticheta Tu: = primit", "if et in ETICHETE_EU: trimis.append(\"eticheta\")", "if et in ETICHETE_EU: primit.append(\"eticheta\")"),
    ("directie: eticheta de stare necunoscuta = trimis", "if any(s in STARI_TRIMIS for s in stare):", "if stare:"),
    # scheletele, textul restrans, orele deduse
    ("schelet: forma fara „incarcat” acceptata", "if info.get(\"incarcat\") is not True: return \"neincarcat\"", "if info.get(\"incarcat\") is False: return \"neincarcat\""),
    ("schelet: nerezolvatele nu murdaresc citirea", "and nr[\"nerezolvate\"] == 0\n", "\n"),
    ("schelet: tot ce e nerezolvat = margine", "prima = next((i for i, k in enumerate(ordine) if k in incarcate), len(ordine))",
     "prima = max((i for i, k in enumerate(ordine) if k not in incarcate), default=-1) + 1 if any(k in incarcate for k in ordine) else len(ordine)"),
    ("restrans: textul incomplet persistat", "if info.get(\"restrans\") is True: return \"restrans\"", "if False: return \"restrans\""),
    ("ora: moment ambiguu acceptat (zi neunica / ora dublata, jak r1 P2)", "if len(cand) != 1: nededuse += 1; continue", "if not cand: nededuse += 1; continue"),
    ("ora: doar prima aparitie a orei dublate", "        if J.offset_bucuresti(m) == off: out.append(m)\n", "        if J.offset_bucuresti(m) == off: out.append(m); break\n"),
    ("ora: fara margine inferioara se presupune ziua marginii superioare", "if not inainte: nededuse += 1; continue",
     "if not inainte: inainte = [(dupa[0] if dupa else acum) - datetime.timedelta(hours=12)]"),
    ("ora: ora dedusa folosita ca margine", "datate = [(i, semne_k[k][\"moment\"]) for i, k in enumerate(ordine) if k in mesaje and semne_k[k][\"moment\"] is not None]",
     "datate = [(i, semne_k[k][\"moment\"] or acum) for i, k in enumerate(ordine) if k in mesaje]"),
    ("ora: nededusele nu murdaresc citirea", "and nr[\"ore_nededuse\"] == 0 and", "and"),
    ("sistem: anuntul de criptare doar cu „ș” (virgula)", "mesajele (și|şi|si) apelurile", "mesajele (și|si) apelurile"),
    ("inceput: orice rand cu id = sistem", "if isinstance(r, dict) and (r.get(\"sistem\") is True or not cheie_rand(r)):", "if isinstance(r, dict):"),
    ("citire: fara chei noi = sus de tot (pozitia ignorata)", "if mutat or noi: continue", "if noi: continue"),
    ("citire: sus de tot fara asteptare", "    ASTEPTARI_SUS = 3\n", "    ASTEPTARI_SUS = 0\n"),
    ("citire: panou nederulabil tratat ca sus", "if mutat is None: return incomplet(\"DERULARE_IMPOSIBILA\")", "if mutat is None: mutat = False"),
    ("citire: scheletele numarate la n", "return len(chei_incarcate(inst)) >= n or", "return len({cheie_rand(r) for s in inst for r in s[\"randuri\"] if cheie_rand(r)}) >= n or"),
]


# mutanti pe extractorul din browser (wa_extrage_rand.js), prinsi de proba jsdom test_wa_extrage_rand.mjs (ruleaza doar cu --jsdom <dosar cu node_modules/jsdom>)
MUTANTI_JS = [
    ("js: titlul din primul span[dir=auto] al antetului", "d.querySelector('#main header [data-testid=\"conversation-info-header-chat-title\"]')",
     "d.querySelector('#main header span[dir=\"auto\"]')"),
    ("js: data-pre-plain-text = primul gasit (si „* ” din liste)", ".find((e) => !e.closest('span.selectable-text'))", ".find(() => true)"),
    ("js: prefixul „* ” al elementelor de lista pierdut", "s += (n.getAttribute('data-pre-plain-text') || '') + text(n)", "s += text(n)"),
    ("js: textul de sistem = tot randul", "String(smEl ? text(smEl) : vizibil(r))", "String(vizibil(r))"),
    ("js: „Citeste mai mult” ignorat", "const restrans = !!q(", "const restrans = false && !!q("),
    ("js: video-content nerecunoscut", "q('[data-testid=\"video-content\"], ", "q('"),
    ("js: scheletul = incarcat", "const incarcat = !!(cont || sistem || q('[data-testid=\"msg-notification-container\"]'))", "const incarcat = true"),
    ("js: pozitia inversata", "poz = Math.round((b.left + b.right) / 2 - (dp.left + dp.right) / 2)", "poz = Math.round((dp.left + dp.right) / 2 - (b.left + b.right) / 2)"),
    ("js: starea (bifele) necitita", "const stare = meta ? [...meta.querySelectorAll('[aria-label]')]", "const stare = false ? [...meta.querySelectorAll('[aria-label]')]"),
    ("js: numerele din „Detalii contact” necitite", "const pEl = d.querySelector('[data-testid=\"chat-info-drawer\"]')", "const pEl = null"),
    ("js: marcajele invizibile din numar pastrate", ".replace(/\\p{Cf}/gu, '').trim()", ".trim()"),
    ("js: orice text numeric din panou = numar", "pEl.querySelectorAll('[data-testid=\"contact-info-secondary-title\"] span, [data-testid=\"contact-info-secondary-title\"] div')",
     "pEl.querySelectorAll('span, div')"),
    ("js: conv-msg-<id> necitit","const idTest = tid.startsWith('conv-msg-') ? tid.slice(9) : null", "const idTest = null"),
]


# Rezultatul unei rulari: "trece" | "picat" (cel putin o ASERTIUNE picata = mutant prins) | "eroare" (doar erori de infrastructura / import / exceptii:
# NU conteaza ca prins — jak r1: un cod nenul nu dovedeste ca testul relevant a prins abaterea)
def ruleaza(dosar):
    r = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", "-q", "test_wa_colector"], cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=300)
    if r.returncode == 0: return "trece"
    return "picat" if "FAILED (failures=" in r.stderr else "eroare"


def ruleaza_js(dosar, jsdom, **env):
    """Proba jsdom: cod 0 = trece; cod 1 + rezumatul „verificări picate” + linii „NU” + fara „INFRA:” + stderr gol = picat; ORICE altceva (cod 2 = INFRA:
    jsdom / Python / bash nu pornesc; exceptie necapturata; alt cod) = eroare (jak r2 P2: o eroare de infrastructura nu e mutant prins)."""
    r = subprocess.run(["node", os.path.join(dosar, "test_wa_extrage_rand.mjs")], cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=300,
                       env=dict(os.environ, REDARI_JSDOM_DIR=jsdom, **env))
    if r.returncode == 0: return "trece"
    if r.returncode == 1 and "verificări picate" in r.stdout and "\n  NU  " in r.stdout and "INFRA:" not in r.stdout and not r.stderr.strip(): return "picat"
    return "eroare"


def autoverificare(lucru, jsdom):
    """Clasificarea insasi: o lansare esuata a procesului Python / jsdom de negasit TREBUIE sa iasa „eroare”, nu „picat”."""
    cazuri = [("Python care nu porneste", ruleaza_js(lucru, jsdom, WA_PROBA_PYTHON="python_inexistent_wa_9f3")),
              ("jsdom de negasit", ruleaza_js(lucru, os.path.join(lucru, "nu_exista_jsdom")))]
    # Python porneste, dar importul colectorului pica (jak r3 P2): wa_jurnal.py lipseste temporar din copie
    jurnal = os.path.join(lucru, "wa_jurnal.py")
    os.rename(jurnal, jurnal + ".ascuns")
    try: cazuri.append(("importul Python picat", ruleaza_js(lucru, jsdom)))
    finally: os.rename(jurnal + ".ascuns", jurnal)
    for nume, rez in cazuri: print(f"  autoverificare {nume}: {rez}")
    return all(rez == "eroare" for _, rez in cazuri)


def mutanti(sursa_cale, tinta, lista, rulare, eticheta):
    sursa = open(sursa_cale, encoding="utf-8", newline="").read()
    nl = "\r\n" if "\r\n" in sursa else "\n"
    neprinsi = invalizi = 0
    try:
        for nume, vechi, nou in lista:
            v, n_ = vechi.replace("\n", nl), nou.replace("\n", nl)
            if sursa.count(v) != 1: print(f"  INVALID ({sursa.count(v)} aparitii): {nume}"); invalizi += 1; continue
            with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa.replace(v, n_))
            rez = rulare()
            print(f"  {'PRINS ' if rez == 'picat' else 'NEPRINS (doar erori, nu asertiuni)' if rez == 'eroare' else 'NEPRINS'} {nume}")
            neprinsi += 0 if rez == "picat" else 1
    finally:
        with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa)
    print(f"{eticheta}: {len(lista)} mutanti: {len(lista) - neprinsi - invalizi} prinsi, {neprinsi} neprinsi, {invalizi} invalizi\n")
    return neprinsi + invalizi


def main():
    jsdom = sys.argv[sys.argv.index("--jsdom") + 1] if "--jsdom" in sys.argv else None
    rad = tempfile.mkdtemp(prefix="wa_mutanti_")
    try:
        lucru = os.path.join(rad, "scripts", "wa")                 # aceeasi adancime ca in repo: proba jsdom gaseste extractorul si colectorul in copie
        shutil.copytree(AICI, lucru, ignore=shutil.ignore_patterns("__pycache__"))
        if ruleaza(lucru) != "trece": print("MARTOR PICAT: suita Python nu trece pe sursa nemutata"); return 1
        print("martor: suita Python trece pe sursa nemutata")
        rau = mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI, lambda: ruleaza(lucru), "colector")
        if jsdom:
            if ruleaza_js(lucru, jsdom) != "trece": print("MARTOR PICAT: proba jsdom nu trece pe sursa nemutata"); return 1
            print("martor: proba jsdom trece pe sursa nemutata")
            if not autoverificare(lucru, jsdom): print("AUTOVERIFICARE PICATA: o eroare de infrastructura ar fi numarata ca mutant prins"); return 1
            rau += mutanti(os.path.join(AICI, "wa_extrage_rand.js"), os.path.join(lucru, "wa_extrage_rand.js"), MUTANTI_JS, lambda: ruleaza_js(lucru, jsdom), "extractor")
        else:
            print(f"extractor: {len(MUTANTI_JS)} mutanti SARITI (fara --jsdom); rezultatul NU acopera extractorul")
            rau += 1
        return 0 if rau == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
