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
    ("directie: pozitia inversata", "if poz >= PRAG_POZITIE: asezare.add(\"trimis\")", "if poz >= PRAG_POZITIE: asezare.add(\"primit\")"),
    ("directie: alinierea ignorata", "if al in (\"flex-end\", \"end\"): asezare.add(\"trimis\")\n    elif al in (\"flex-start\", \"start\"): asezare.add(\"primit\")\n", "pass\n"),
    ("directie: alinierea inversata", "if al in (\"flex-end\", \"end\"): asezare.add(\"trimis\")", "if al in (\"flex-end\", \"end\"): asezare.add(\"primit\")"),
    ("directie: pozitia si alinierea = doua semnale", "if poz >= PRAG_POZITIE: asezare.add(\"trimis\")", "if poz >= PRAG_POZITIE: trimis.append(\"pozitie_bula\")"),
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
    ("ora: fara margine inferioara se presupune ziua marginii superioare", "if not prima: nededuse += 1; continue",
     "if not prima: prima = [J.ora_locala(sus).date()]"),
    ("ora: ora dedusa folosita ca margine", "mesaje[k][\"ora_mesaj\"] = J.iso(cand[0]); deduse += 1\n",
     "mesaje[k][\"ora_mesaj\"] = J.iso(cand[0]); deduse += 1; datate = sorted(datate + [(i, (cand[0], cand[0]))])\n"),
    ("ora: nededusele nu murdaresc citirea", "and nr[\"ore_nededuse\"] == 0 and", "and"),
    # runda 2 (08.12 seara): ziua din separatoarele dintre randuri, marginile din orele sigure, ziua citirii
    ("zi: separatoarele ignorate", "zj, zs = zile.get(k, (None, None))", "zj, zs = None, None"),
    ("zi: separatorul trece peste margini", "if (jos is None or jos <= m) and m <= sus]", "if zj is not None or ((jos is None or jos <= m) and m <= sus)]"),
    ("zi (jak r1 P1-1): separatorul de dinainte = ziua (fara cel de dupa)", "        if zm[i]: cur = zm[i][0] - datetime.timedelta(days=1)\n",
     "        if zm[i]: cur = zm[i][0] - datetime.timedelta(days=1)\n    sus_l = [zm_j for zm_j in jos_l]\n"),
    ("zi: separatorul de dupa ignorat", "        if zm[i]: cur = zm[i][0] - datetime.timedelta(days=1)\n", "        pass\n"),
    ("zi: marginea de sus fara „minus o zi”", "cur = zm[i][0] - datetime.timedelta(days=1)", "cur = zm[i][0]"),
    ("zi: separatorul de dinainte ignorat", "        elif l: cur = l[-1]\n", "        elif l: cur = None\n"),
    ("zi: rand fara marcaje nu rupe marginea de jos", "        if l is None: cur = None\n", "        if l is None: pass\n"),
    ("zi: rand fara marcaje nu rupe marginea de sus", "        if zm[i] is None: cur = None\n", "        if zm[i] is None: pass\n"),
    ("zi: ordinea separatoarelor neverificata", "contrazis = not ordonat", "contrazis = False"),
    ("zi: intervalele unite in loc de intersectate", "zj, zs = (max(js) if js else None), (min(ss) if ss else None)", "zj, zs = (min(js) if js else None), (max(ss) if ss else None)"),
    ("zi (jak r2 P1): data sigura din alta captura necomparata cu intervalul final",
     "        if any((zj is not None and d < zj) or (zs is not None and d > zs) for d in date_k.get(k, ())): contrazise += 1\n", ""),
    ("zi: contrazicerea ignorata", "    if contrazise: zile = {}\n", "    if False: zile = {}\n"),
    ("zi: ziua saptamanii si pentru ieri / acum 7 zile", "for d in range(2, 7) if", "for d in range(1, 8) if"),
    ("zi: data din viitor acceptata", "if z is None or (zi is not None and z > zi): return None", "if z is None: return None"),
    ("zi: forma cu „/” acceptata (zi / luna ambigue)", r'm = re.fullmatch(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", t)', r'm = re.fullmatch(r"(\d{1,2})[./](\d{1,2})[./](\d{4})", t)'),
    ("margine (jak r1 P1-3): ora dublata = prima aparitie", "return (min(ms), max(ms)) if ms else None", "return (mo, mo)"),
    ("margine: jos = cel mai tarziu moment al randului anterior", "jos, sus = (inainte[-1][0] if inainte else None), (dupa[0][1] if dupa else acum)",
     "jos, sus = (inainte[-1][1] if inainte else None), (dupa[0][0] if dupa else acum)"),
    ("fus (jak r1 P1-2): fusul browserului neverificat", "if r.get(\"fus\") != FUS_ROMANIA: raise RuntimeError(\"ABORT_FUS_BROWSER\")", "if False: raise RuntimeError(\"ABORT_FUS_BROWSER\")"),
    ("margine: mesajul restrans nu e margine", "if cat in (\"persistabile\", \"restrans\", \"directie_incerta\"):", "if cat == \"persistabile\":"),
    ("margine: directia incerta nu e margine", "if cat in (\"persistabile\", \"restrans\", \"directie_incerta\"):", "if cat in (\"persistabile\", \"restrans\"):"),
    ("margine: momentul neunic al unei chei folosit", "limite_k.items() if len(v) == 1}", "limite_k.items()}"),
    ("zi citire: data browserului neverificata", "c[\"zi\"] = zb if (self._zi0 is not None and", "c[\"zi\"] = zb if (True or"),
    ("zi citire: miezul noptii in timpul capturii ignorat", "inainte == dupa == self._zi0 and isinstance(zb, str) and zb == self._zi0.isoformat()",
     "isinstance(zb, str) and zb == self._zi0.isoformat()"),
    ("zi citire: ziua deschiderii ignorata", "inainte == dupa == self._zi0 and isinstance(zb, str) and zb == self._zi0.isoformat()",
     "inainte == dupa and isinstance(zb, str) and zb == inainte.isoformat()"),
    # completarea: scheletele ramase aduse in ecran, cu limite
    ("completare: dezactivata", "if rez[\"motiv\"] != \"DERULARE_DISCONTINUA\": self._completeaza(inst)", "if False: self._completeaza(inst)"),
    ("completare: si dupa o derulare discontinua", "if rez[\"motiv\"] != \"DERULARE_DISCONTINUA\": self._completeaza(inst)", "if True: self._completeaza(inst)"),
    ("completare: fara captura dupa aducere", "for _a in range(self.ASTEPTARI_INCARCARE):", "for _a in range(0):"),
    ("completare: capturi si dupa incarcare", "if k in chei_incarcate([s]): self.completari[\"incarcate\"] += 1; break", "if k in chei_incarcate([s]): self.completari[\"incarcate\"] += 1"),
    ("completare: aceeasi cheie adusa de mai multe ori", "lipsa = [k for k in lipsa if k not in incercate and RE_ID_MESAJ.match(k)]", "lipsa = [k for k in lipsa if RE_ID_MESAJ.match(k)]"),
    ("completare: si marginea ferestrei", "_prima, lipsa = chei_nerezolvate(ordine_imbinata(inst), chei_incarcate(inst))",
     "lipsa = [k for k in ordine_imbinata(inst) if k not in chei_incarcate(inst)]"),
    ("completare: fara limita de schelete", "for _ in range(self.MAX_COMPLETARI):", "for _ in range(10 ** 4):"),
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
    # runda 2: marcajele dintre randuri (separatoarele de zi)
    ("js: marcajele nu se golesc intre randuri", "marcaje.set(e, pana); pana = []; return", "marcaje.set(e, pana); return"),
    ("js: fara coborare in DIV-urile care contin randuri", "if (e.querySelector('[role=\"row\"]')) { for (const c of e.children) parcurge(c); return }",
     "if (e.querySelector('[role=\"row\"]')) return"),
    ("js: textul marcajului cu titlul SVG", "const t = String(vizibil(e)).replace(/\\s+/g, ' ').trim()", "const t = String(e.textContent || '').replace(/\\s+/g, ' ').trim()"),
    ("js: marcajul lung taiat", "if (t) pana.push(t.length > 60 ? '<lung>' : t)", "if (t) pana.push(t.slice(0, 60))"),
    ("js: marcajele taiate la 10", "(marcaje.get(r).length > 10 ? ['<multe>'] : marcaje.get(r))", "marcaje.get(r).slice(0, 10)"),
    ("js: rand neatins = lista goala de marcaje", "(marcaje.get(r).length > 10 ? ['<multe>'] : marcaje.get(r)) : null", "(marcaje.get(r).length > 10 ? ['<multe>'] : marcaje.get(r)) : []"),
    ("js: zi_browser lipsa", "zi_browser: ziBrowser,", ""),
    ("js: fusul browserului lipsa", "fus = Intl.DateTimeFormat().resolvedOptions().timeZone || null", "fus = null"),
    ("js: alinierea necitita", "const aliniere = vz && vz.getComputedStyle ? String(vz.getComputedStyle(pc).alignItems || '') : ''", "const aliniere = ''"),
    ("js: alinierea din msg-container, nu din parinte", "const pc = cont && cont.parentElement", "const pc = cont"),
]


# mutanti pe _JS_ADUCE (string JS in wa_colector.py), prinsi de sectiunea 3 a probei jsdom (jak r1 P2)
MUTANTI_ADUCE = [
    ("aduce: titlul neverificat", "if (!t || String(t.textContent || '') !== a.titlu) return false", "if (!t) return false"),
    ("aduce: numarul neverificat", "if (!nr.length || nr.some((x) => x !== a.cifre)) return false", "if (false) return false"),
    ("aduce: un numar bun ajunge", "nr.some((x) => x !== a.cifre)", "!nr.includes(a.cifre)"),
    ("aduce: si in afara #main", "document.querySelectorAll('#main [data-id]')", "document.querySelectorAll('[data-id]')"),
    ("aduce: primul din mai multe", "if (e.length !== 1) return false", "if (!e.length) return false"),
    ("aduce: potrivire pe prefix", "x.getAttribute('data-id') === a.id", "(x.getAttribute('data-id') || '').startsWith(a.id)"),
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
            rau += mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI_ADUCE, lambda: ruleaza_js(lucru, jsdom), "aducere")
        else:
            print(f"extractor + aducere: {len(MUTANTI_JS) + len(MUTANTI_ADUCE)} mutanti SARITI (fara --jsdom); rezultatul NU acopera extractorul")
            rau += 1
        return 0 if rau == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
