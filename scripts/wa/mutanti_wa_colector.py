# Mutanti pentru legarea pe DOM-ul real (wa_colector.py): fiecare mutant e aplicat pe o COPIE a lui scripts/wa intr-un dosar temporar (sursa din repo nu se
# atinge), textul inlocuit trebuie sa apara EXACT o data, iar suita test_wa_colector.py trebuie sa PICE pe mutant (prins). Martorul (fara mutatie) trebuie sa treaca.
#   python -X utf8 scripts/wa/mutanti_wa_colector.py --jsdom <dosar cu node_modules/jsdom>   -> cod 0 = martorii trec si toti mutantii sunt prinsi
#   (fara --jsdom, mutantii extractorului sunt SARITI si codul e 1: rezultatul nu acopera extractorul)
import os, sys, shutil, tempfile, subprocess

AICI = os.path.dirname(os.path.abspath(__file__))
MUTANTI = [
    # identitatea: antetul verificat la FIECARE instantaneu (planifica) si la citire (cititorul)
    ("antet: instantaneu fara antet verificat acceptat", "if tc is None or s.get(\"titlu\") is None or fara_marcaje(s[\"titlu\"]) != tc:",
     "if tc is None or (s.get(\"titlu\") is not None and fara_marcaje(s[\"titlu\"]) != tc):"),
    ("antet: titlu schimbat intre instantanee acceptat", "if tc is None or s.get(\"titlu\") is None or fara_marcaje(s[\"titlu\"]) != tc:",
     "if tc is None or s.get(\"titlu\") is None:"),
    ("antet: verificarea pe instantaneu scoasa", "if tc is None or s.get(\"titlu\") is None or fara_marcaje(s[\"titlu\"]) != tc:", "if False:"),
    ("antet: cititorul nu mai compara titlul", "if c.get(\"titlu\") != self._titlu or not antet_confirma(c.get(\"titlu\"), self._numar, self._eticheta): raise",
     "if not antet_confirma(c.get(\"titlu\"), self._numar, self._eticheta): raise"),
    ("antet: titlul dupa verificarea numarului necomparat", "if c.get(\"titlu\") != titlu: raise RuntimeError(\"ABORT_CONVERSATIA_SCHIMBATA\")", "pass"),
    ("identitate: numarul neverificat acceptat", "if getattr(cititor, \"numar_verificat\", False) is not True or not isinstance(titlu, str)",
     "if not isinstance(titlu, str)"),
    ("identitate: Detalii contact = orice numar care contine numarul cerut", "return can == {b}", "return b in can"),
    ("identitate: Detalii contact fara titlu comparat", "and fara_marcaje(d[\"titlu\"]) == fara_marcaje(titlu)", ""),
    ("identitate: alt expeditor acceptat", "if et and et not in ETICHETE_EU and et != titlu + \":\": return \"straina\"", "if False: return \"straina\""),
    ("identitate: titlu neconfirmat acceptat", "if titlu is None: return \"straina\", None, semne, cheie", "if titlu is None: titlu = \"\""),
    # cheia
    ("cheie: forma veche / orice text acceptat", "RE_ID_MESAJ = re.compile(r\"^[0-9A-F]{16,64}$\")", "RE_ID_MESAJ = re.compile(r\"^[0-9A-Za-z_@.:-]{6,200}$\")"),
    ("cheie: conv-msg-<id> diferit acceptat", "if id_test is not None and id_test != cheie: return \"cheie_invalida\"", "if False: return \"cheie_invalida\""),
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
    ("ora: zi ambigua acceptata", "moment = J.moment_local_spre_aware(cand[0]) if len(cand) == 1 else None", "moment = J.moment_local_spre_aware(cand[0]) if cand else None"),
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
    ("js: conv-msg-<id> necitit", "const idTest = tid.startsWith('conv-msg-') ? tid.slice(9) : null", "const idTest = null"),
]


def ruleaza(dosar):
    r = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", "-q", "test_wa_colector"], cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=300)
    return r.returncode


def ruleaza_js(dosar, jsdom):
    r = subprocess.run(["node", os.path.join(dosar, "test_wa_extrage_rand.mjs")], cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=300,
                       env=dict(os.environ, REDARI_JSDOM_DIR=jsdom))
    return r.returncode


def mutanti(sursa_cale, tinta, lista, rulare, eticheta):
    sursa = open(sursa_cale, encoding="utf-8", newline="").read()
    nl = "\r\n" if "\r\n" in sursa else "\n"
    neprinsi = invalizi = 0
    try:
        for nume, vechi, nou in lista:
            v, n_ = vechi.replace("\n", nl), nou.replace("\n", nl)
            if sursa.count(v) != 1: print(f"  INVALID ({sursa.count(v)} aparitii): {nume}"); invalizi += 1; continue
            with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa.replace(v, n_))
            prins = rulare() != 0
            print(f"  {'PRINS ' if prins else 'NEPRINS'} {nume}")
            neprinsi += 0 if prins else 1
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
        if ruleaza(lucru) != 0: print("MARTOR PICAT: suita Python nu trece pe sursa nemutata"); return 1
        print("martor: suita Python trece pe sursa nemutata")
        rau = mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI, lambda: ruleaza(lucru), "colector")
        if jsdom:
            if ruleaza_js(lucru, jsdom) != 0: print("MARTOR PICAT: proba jsdom nu trece pe sursa nemutata"); return 1
            print("martor: proba jsdom trece pe sursa nemutata")
            rau += mutanti(os.path.join(AICI, "wa_extrage_rand.js"), os.path.join(lucru, "wa_extrage_rand.js"), MUTANTI_JS, lambda: ruleaza_js(lucru, jsdom), "extractor")
        else:
            print(f"extractor: {len(MUTANTI_JS)} mutanti SARITI (fara --jsdom); rezultatul NU acopera extractorul")
            rau += 1
        return 0 if rau == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
