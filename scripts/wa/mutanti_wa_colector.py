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
    ("antet: titlu schimbat intre instantanee acceptat", "if fara_marcaje(s[\"titlu\"]) != fara_marcaje(titlu) or not fara_marcaje(titlu): return False\n    # numarul DOAR din panou",
     "if not fara_marcaje(titlu): return False\n    # numarul DOAR din panou"),
    ("antet: verificarea pe instantaneu scoasa", "if not instantaneu_confirmat(s, tc, numar, grup):", "if False:"),
    ("identitate (jak r1 P1): numele singur = identitate (numarul din panou ignorat)",
     "return s.get(\"panou\") is True and numar_din_detalii(s.get(\"numere\"), numar)", "return True"),
    ("identitate (jak r2 P1): titlul numeric = dovada numarului", "return s.get(\"panou\") is True and numar_din_detalii(s.get(\"numere\"), numar)",
     "return antet_confirma(s[\"titlu\"], numar, None) or (s.get(\"panou\") is True and numar_din_detalii(s.get(\"numere\"), numar))"),
    ("identitate: panou inchis acceptat", "return s.get(\"panou\") is True and numar_din_detalii(", "return numar_din_detalii("),
    ("identitate: cititorul nu mai verifica numarul pe instantaneu", "if (not self._grup and c.get(\"titlu\") != self._titlu) or not instantaneu_confirmat(c, self._titlu, self._numar, self._grup): raise",
     "if c.get(\"titlu\") != self._titlu: raise"),
    ("identitate: numarul la deschidere presupus verificat", "self.numar_verificat = instantaneu_confirmat(c, titlu, self._numar)", "self.numar_verificat = True"),
    ("identitate: numarul neverificat acceptat", "if not grup and (getattr(cititor, \"numar_verificat\", False) is not True or not isinstance(titlu, str)",
     "if not grup and (not isinstance(titlu, str)"),
    ("identitate: Detalii contact = orice numar care contine numarul cerut", "return can == {b}", "return b in can"),
    ("identitate (jak r1 P2): instantaneu gol cu alt antet ignorat", "if nr[\"straina\"] or nr[\"antet_nepotrivit\"]:", "if nr[\"straina\"]:"),
    ("panou (jak r2 P2): butonul de inchidere cautat global", "    SEL_INCHIDE = ('[data-testid=\"drawer-right\"]:has([data-testid=\"chat-info-drawer\"]) [aria-label=\"Închide\"], '\n",
     "    SEL_INCHIDE = ('[aria-label=\"Închide\"], '\n"),
    ("panou (jak r2 P2): panou disparut -> se apasa totusi", "        if page.locator(self.SEL_PANOU).count() == 0: return\n", ""),
    ("panou: disparitia dupa click neverificata", "        try: page.locator(self.SEL_PANOU).first.wait_for(state=\"detached\", timeout=10000)\n",
     "        try: pass\n"),
    ("panou: inchidere cu mai multe butoane vizibile", "if len(inchise) != 1: raise RuntimeError(f\"ABORT_DETALII_NEINCHISE", "if not inchise: raise RuntimeError(f\"ABORT_DETALII_NEINCHISE"),
    ("panou: colectarea nu inchide panoul", "        if callable(termina):\n", "        if False:\n"),
    ("identitate: alt expeditor acceptat", "if not grup and et and et not in ETICHETE_EU and et != titlu + \":\": return \"straina\"", "if False: return \"straina\""),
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
    ("completare: dezactivata", "            self._completeaza(inst)\n            self._extinde(inst)\n", "            self._extinde(inst)\n"),
    ("completare: si dupa o derulare discontinua", "if rez[\"motiv\"] != \"DERULARE_DISCONTINUA\":\n            self._completeaza(inst)\n", "if True:\n            self._completeaza(inst)\n"),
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
    # runda 3 (09.12.2026): „Afiseaza mai mult” — rezolvarea cheii restranse in planifica
    ("extindere: prefixul textului neverificat", "if pre != pre_k or not (intreg.startswith(p0) or intreg.startswith(p0.rstrip())) or intreg == partial",
     "if pre != pre_k or intreg == partial"),
    ("extindere: cresterea textului neverificata", " or intreg == partial or len(intreg) <= len(partial):", " or intreg == partial:"),
    ("extindere: ora (data-pre-plain-text) neverificata", "if pre != pre_k or not (intreg", "if not (intreg"),
    ("extindere: elipsa pastrata in prefix", "p0 = partial[:-len(ELIPSA)] if partial.endswith(ELIPSA) else partial", "p0 = partial"),
    ("extindere: prefixul fara toleranta la albul taieturii", "intreg.startswith(p0) or intreg.startswith(p0.rstrip())", "intreg.startswith(p0)"),
    ("extindere: nepotrivitele persistate", "    for k in nepotrivite | prea_lungi: del mesaje[k]\n", "    for k in prea_lungi: del mesaje[k]\n"),
    ("extindere: doar prima aparitie restransa verificata", "        for partial, pre in apar:\n", "        for partial, pre in apar[:1]:\n"),
    ("restrans: lipsa pe aparitii, nu pe chei", "+ nr[\"nerezolvate\"] + nr[\"ore_nededuse\"] + nr[\"extinse_esuat\"])", "+ nr[\"nerezolvate\"] + nr[\"ore_nededuse\"] + nr[\"restrans\"])"),
    ("restrans: neextinsele nu murdaresc citirea", " and nr[\"extinse_esuat\"] == 0)", ")"),
    # runda 3: pasul de extindere al cititorului
    ("extindere: pasul dezactivat", "            self._extinde(inst)\n", ""),
    ("extindere: si dupa o derulare discontinua", "            self._extinde(inst)\n            self._capat_final(inst, rez)\n", "            self._capat_final(inst, rez)\n        self._extinde(inst)\n"),
    ("extindere: fara aducerea in ecran", "if self.page.evaluate(_JS_ADUCE, arg) is not True: self.extinderi[\"negasite\"] += 1; continue",
     "if False: self.extinderi[\"negasite\"] += 1; continue"),
    ("extindere: efectele neverificate", "if self.page.evaluate(_JS_EFECTE) != r[\"efecte\"]: raise", "if False: raise"),
    ("extindere: fara recitire dupa apasare", "for _a in range(self.ASTEPTARI_EXTINDERE):", "for _a in range(0):"),
    ("extindere: acelasi mesaj apasat de mai multe ori", "tinte = [k for k in restranse_neextinse(inst) if k not in incercate and RE_ID_MESAJ.match(k)]",
     "tinte = [k for k in restranse_neextinse(inst) if RE_ID_MESAJ.match(k)]"),
    ("extindere: fara limita de mesaje", "for _ in range(self.MAX_EXTINDERI):", "for _ in range(10 ** 4):"),
    ("extindere: butonul cautat o singura data", "for _i in range(self.INCERCARI_BUTON):", "for _i in range(1):"),
    ("extindere: cautarea repetata si dupa un refuz de forma", "r.get(\"motiv\") == \"FARA_BUTON\"): break", "r.get(\"motiv\") in (\"FARA_BUTON\", \"BUTON\", \"FORMA\", \"ETICHETA\")): break"),
    ("extindere: aparitia restransa = extinsa", "cheie_rand(r) == k and r.get(\"incarcat\") is True and r.get(\"restrans\") is not True and r.get(\"sistem\") is not True",
     "cheie_rand(r) == k and r.get(\"incarcat\") is True and r.get(\"sistem\") is not True"),
    ("extindere (jak r3-r1 P1-1): textul neschimbat = extins (cititor)", "               and len(_text_rand(r)) > prag for r in s[\"randuri\"])", "               for r in s[\"randuri\"])"),
    ("extindere (jak r3-r1 P1-1): pragul fara „…” (cititor)", "if isinstance(r, dict) and cheie_rand(r) == k and r.get(\"incarcat\") is True and r.get(\"restrans\") is True), default=0)",
     "if isinstance(r, dict) and cheie_rand(r) == k and r.get(\"incarcat\") is True and r.get(\"restrans\") is True), default=0) - 1"),
    ("extindere (jak r3-r1 P1-1): textul neschimbat = extins (planifica)", " or intreg == partial or len(intreg) <= len(partial):", " or len(intreg) <= len(p0.rstrip()):"),
    ("conflict (jak r3-r1 P1-2): prima versiune persistata", "    for k in conflictuale: mesaje.pop(k, None)\n", ""),
    ("extindere (jak r3-r1 P1-3): textul extins salvat trunchiat", "        if k not in nepotrivite and semne_k[k][\"trunchiat\"]: prea_lungi.add(k)\n", ""),
    ("extindere: numaratorile nu pornesc de la zero la fiecare citire", "        self.extinderi = self._extinderi_zero()\n        inst = []\n", "        inst = []\n"),
    # runda 4 (09.12.2026): formele din trecerea pe 15 conversatii (mesaj sters, afisare unica, mesaje temporare), reperul sters
    ("forme r4: o singura dovada ajunge (fara iconita)", "if iconita in icone and t in texte: return forma",
     "if t in texte: return forma"),
    ("forme r4: textul pe subsir", "if iconita in icone and t in texte: return forma",
     "if iconita in icone and any(x in t for x in texte): return forma"),
    ("forme r4: mai multe texte in bula acceptate", "if not (isinstance(nota, list) and len(nota) == 1 and",
     "if not (isinstance(nota, list) and len(nota) >= 1 and"),
    ("forme r4: forma si pe bula cu text / media", "if not isinstance(info, dict) or info.get(\"parti\") or any(info.get(x) for x in (\"doc\", \"voice\", \"sticker\", \"video\", \"img\")): return None",
     "if not isinstance(info, dict): return None"),
    ("forme r4: mesajul sters salvat ca mesaj", "if forma == \"sters\": return \"nemesaj\", None, semne, cheie",
     "if False: return \"nemesaj\", None, semne, cheie"),
    ("forme r4: afisarea unica salvata ca text", "tip = \"altul\" if forma == \"afisare_unica\" else",
     "tip = \"text\" if forma == \"afisare_unica\" else"),
    ("forme r4: afisarea unica nerecunoscuta", "\"afisare_unica\": (\"wds-ic-view-once\",",
     "\"afisare_unica\": (\"fara-iconita\","),
    ("reper r4: mesajul-reper sters = gol", " or reper_cheie in mesaje or reper_cheie in (sterse - conflictuale)",
     " or reper_cheie in mesaje"),
    ("reper r4: cheia conflictuala (stearsa + mesaj) = reper", " or reper_cheie in (sterse - conflictuale)",
     " or reper_cheie in sterse"),
    ("conflict r4: mesaj intr-un instantaneu, sters in altul = acceptat", "        if k not in conflictuale: nr[\"conflicte\"] += 1; conflictuale.add(k)\n",
     "        pass\n"),
    ("numarare r4: sterse = 0", "    nr[\"sterse\"] = len(sterse - conflictuale)\n",
     "    nr[\"sterse\"] = 0\n"),
    ("temporare r4: notificarea nerecunoscuta", "    RE_CRIPTARE,\n    RE_TEMPORARE,\n]",
     "    RE_CRIPTARE,\n]"),
    ("temporare r4: neancorat la inceput", "RE_TEMPORARE = re.compile(r\"^.{1,120} folose",
     "RE_TEMPORARE = re.compile(r\"^.{0,120}folose"),
    ("temporare r4: fara capatul propozitiei", "iile noi\\.( .*)?$\", re.I | re.S)",
     "iile\", re.I | re.S)"),
    # runda 4 r2 (jak r4-r1 P1-2): colectorul cedeaza la lucrul manual intre conversatii
    ("manual r4: pauza ignorata", "        if not oprit and pauza is not None:\n",
     "        if False:\n"),
    ("manual r4: verificarea picata = continua", "            except Exception: oprit = True",
     "            except Exception: oprit = False"),
    ("manual r4: amanatele = esec (cod 1)", "if any((not r.get(\"ok\") and r.get(\"amanat\") is not True) or r.get(\"gol_nesemnalat\") for r in rez): return 1",
     "if any(not r.get(\"ok\") or r.get(\"gol_nesemnalat\") for r in rez): return 1"),
    ("manual r4: codul 5 pierdut", "    if any(r.get(\"amanat\") is True for r in rez): return 5\n",
     ""),
    ("manual r4: ora in viitor acceptata", "    if varsta < 0: return True, '.wa_manual cu ora in viitor'\n",
     ""),
    ("manual r4: ilizibil = inactiv", "    except OSError as e: return True, f'.wa_manual ilizibil",
     "    except OSError as e: return False, f'.wa_manual ilizibil"),
    ("manual r4: prag de 1 minut", "MANUAL_PROASPAT_S = 15 * 60 ",
     "MANUAL_PROASPAT_S = 60 "),
    # deschiderea fara reincarcare (09.12.2026): cautarea in bara laterala, rezerva = navigarea o singura data
    ("cautare: ambiguu = primul rezultat", "if len(cand) != 1: return None, (", "if not cand: return None, ("),
    ("cautare: si rezultatele din Mesaje / Contacte", "and x.get(\"sectiune\") == \"conv\" and isinstance(x.get(\"titlu\"), str)", "and isinstance(x.get(\"titlu\"), str)"),
    ("cautare: titlul rezultatului neverificat", "            and antet_confirma(x[\"titlu\"], numar, eticheta, grup)]", "            and True]"),
    ("cautare: antete nerecunoscute acceptate", "            and any(s in SECTIUNI_CAUTARE for s in r[\"sectiuni\"]))", "            )"),
    ("cautare: caseta cu alt text acceptata", "return (isinstance(r, dict) and r.get(\"caseta\") == q and", "return (isinstance(r, dict) and"),
    ("cautare: prima citire, fara stabilitate", "if r == prec: stabil = r; break", "stabil = r; break"),
    ("cautare: caseta negolita ignorata", "            if rezerva is None:\n                if not golita:\n", "            if rezerva is None:\n                if False:\n"),
    # jak r1: reparatiile P1-1, P2-3..P2-6
    ("r1 P2-6: golirea esuata dupa abandon ignorata", "            if rezerva is None:\n                if not golita:\n", "            if rezerva is None and eroare is None:\n                if not golita:\n"),
    ("r1 P2-6: termina nu mai goleste caseta ramasa", "if not self._goleste_cautarea(): raise RuntimeError(\"ABORT_CAUTARE_NEGOLITA (caseta de cautare a ramas",
     "if False: raise RuntimeError(\"ABORT_CAUTARE_NEGOLITA (caseta de cautare a ramas"),
    ("r1 P1-1: tinta deja deschisa refuzata", "                if activ and pas + 1 >= self.PASI_ACTIV: return\n", ""),
    ("r1 P1-1: acceptata fara sa fi fost deja deschisa", "if activ and pas + 1 >= self.PASI_ACTIV: return", "if pas + 1 >= self.PASI_ACTIV: return"),
    ("r1 P2-3: lista recitita la alegere necomparata", "if el is None or info != stabil or alege_rezultat(", "if el is None or alege_rezultat("),
    ("r1 P2-4: incarcarea esuata reluata la fiecare conversatie", "if self._pregatit is False: raise RuntimeError(", "if False: raise RuntimeError("),
    ("r2 P1: fara aducerea la mesajele recente", "        self._la_capat()\n        # captura cu panoul deschis", "        # captura cu panoul deschis"),
    ("r3 P1: doua citiri la capat ajung", "    CITIRI_CAPAT = 3\n", "    CITIRI_CAPAT = 2\n"),
    ("r3 P1: o singura citire la capat ajunge", "la_fel = la_fel + 1 if (jos and prec == d[\"inaltime\"]) else (1 if jos else 0)", "la_fel = 9 if jos else 0"),
    ("r4 P1: doar cheile incarcate noi (scheletul nou ignorat)", "        noi = {k for k in (cheie_rand(r) for r in s[\"randuri\"] if isinstance(r, dict)) if k and k not in cunoscute} | (",
     "        noi = set() | ("),
    ("r4 P1: scheletul incarcat abia la capat ignorat", " if k and k not in cunoscute} | (chei_incarcate([s]) - chei_incarcate(inst))", " if k and k not in cunoscute}"),
    ("r3 P1: fara verificarea capatului dupa citire", "            self._capat_final(inst, rez)\n", ""),
    ("r3 P1: verificarea fara asteptarea minima", "        if ramas > 0: self.page.wait_for_timeout(int(ramas * 1000))\n", ""),
    ("r3 P1: capatul mutat nesemnalat", "            rez[\"incomplet\"] = True; rez[\"motiv\"] = \"CAPAT_MUTAT\"", "            pass"),
    ("r3 P1: mesajele noi de la capat neadaugate", "        inst.append(s)\n        if not any(", "        if not any("),
    ("r3 P1: fara aducerea la capat dupa citire", "        self._la_capat()\n        s = self._instantaneu()\n", "        s = self._instantaneu()\n"),
    ("r2 P1: capatul neconfirmat acceptat", "        raise RuntimeError(\"ABORT_CAPAT_NECONFIRMAT", "        return\n        raise RuntimeError(\"ABORT_CAPAT_NECONFIRMAT"),
    ("r2 P1: raspuns ilizibil = totul in ecran", "if isinstance(d, dict) and d.get(\"derulabil\") is False: self._t_capat", "if not (isinstance(d, dict) and d.get(\"derulabil\") is True): self._t_capat"),
    ("r1 P2-5: rezultate instabile = rezerva", "if recunoscut: raise RuntimeError(\"ABORT_CAUTARE (rezultatele nu s-au stabilizat)\")",
     "if False: raise RuntimeError(\"ABORT_CAUTARE (rezultatele nu s-au stabilizat)\")"),
    ("cautare: caseta negolita la final", "            try: golita = self._goleste_cautarea()\n            except Exception: golita = False\n", "            golita = True\n"),
    ("cautare: fara golirea initiala", "if r[\"caseta\"] != \"\" and not self._goleste_cautarea(): return \"CAUTARE_NEGOLITA_LA_INCEPUT\"", "pass"),
    ("schimbare: titlul neverificat dupa clic", "if isinstance(s, dict) and isinstance(s.get(\"titlu\"), str) and antet_confirma(s[\"titlu\"], numar, eticheta, grup):", "if isinstance(s, dict):"),
    ("schimbare: randurile conversatiei anterioare ignorate", "if not inainte or (ids and not ids & inainte): return", "return"),
    ("schimbare: fara randuri noi acceptat", "if not inainte or (ids and not ids & inainte): return", "if not inainte or not ids & inainte: return"),
    ("rezerva: interfata lipsa = abandon", ": return \"CAUTARE_LIPSA\"", ": raise RuntimeError(\"ABORT_CAUTARE (lipsa)\")"),
    ("rezerva: navigarea de doua ori", "            page.goto(f\"https://web.whatsapp.com/send?phone={self._numar}\", wait_until=\"domcontentloaded\", timeout=120000)\n",
     "            page.goto(f\"https://web.whatsapp.com/send?phone={self._numar}\", wait_until=\"domcontentloaded\", timeout=120000)\n"
     "            page.goto(f\"https://web.whatsapp.com/send?phone={self._numar}\", wait_until=\"domcontentloaded\", timeout=120000)\n"),
    ("rezerva: numarata ca deschidere prin cautare", "self.mod_deschidere = \"rezerva: \" + motiv; self.deschideri[\"rezerva\"] += 1",
     "self.mod_deschidere = \"cautare\"; self.deschideri[\"cautare\"] += 1"),
    ("rezerva: nemarcata in rezultatul conversatiei", "\"deschidere_rezerva\": mod.startswith(\"rezerva\")", "\"deschidere_rezerva\": False"),
    ("pregatire: verificata la fiecare deschidere", "        if self._pregatit is True: return\n", ""),
    ("pregatire: incarcare chiar daca e incarcata", "if self.page.evaluate(_JS_APLICATIE) is not True:", "if True:"),
    ("pregatire: neincarcata acceptata", "            except Exception as e: raise RuntimeError(\"ABORT_WHATSAPP_NEINCARCAT\") from e", "            except Exception as e: pass"),
    ("stare: Detalii contact ramas deschis ignorat", "        self._inchide_panou()\n        motiv = self._deschide_prin_cautare", "        motiv = self._deschide_prin_cautare"),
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
    ("js: marcajele invizibile din numar pastrate", ".replace(/\\p{Cf}/gu, '').trim()\n      if (/^\\+", ".trim()\n      if (/^\\+"),
    ("js: orice text numeric din panou = numar", "pEl.querySelectorAll('[data-testid=\"contact-info-secondary-title\"] span, [data-testid=\"contact-info-secondary-title\"] div, [data-testid=\"container_with_separator\"] [data-testid=\"selectable-text\"], [data-testid=\"container_with_separator\"] [data-testid=\"selectable-text\"] span')",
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
    # runda 4: contul de afaceri, mesajul doar cu emoji, iconitele si nota bulei fara text
    ("js r4: numarul din cardul contului de afaceri necitit", "pEl.querySelectorAll('[data-testid=\"contact-info-secondary-title\"] span, [data-testid=\"contact-info-secondary-title\"] div, [data-testid=\"container_with_separator\"] [data-testid=\"selectable-text\"], [data-testid=\"container_with_separator\"] [data-testid=\"selectable-text\"] span')) {",
     "pEl.querySelectorAll('[data-testid=\"contact-info-secondary-title\"] span, [data-testid=\"contact-info-secondary-title\"] div')) {"),
    ("js r4: numerele din lista grupurilor comune incluse", "if (e.children.length || e.closest('[role=\"listitem\"], [data-testid=\"chat-subtitle\"]')) continue",
     "if (e.children.length) continue"),
    ("js r4: emoji: textul din DIV ignorat", "if (!sel.length && !media) sel = ",
     "if (false) sel = "),
    ("js r4: emoji: DIV-ul folosit si cand exista span.selectable-text", "if (!sel.length && !media) sel = ",
     "if (!media) sel = "),
    ("js r4: iconitele si din msg-meta", ".filter((t) => !t.closest('[data-testid=\"msg-meta\"]'))",
     ""),
    ("js r4: nota cu butoanele", "if (nm !== 'svg' && nm !== 'button' && n.getAttribute('role') !== 'button' &&",
     "if (nm !== 'svg' &&"),
    ("js r4: nota cu ora ascunsa", "if (t && !/^[0-9]{1,2}:[0-9]{2}$/.test(t))",
     "if (t)"),
    ("js r4: nota cu msg-meta", " && n.getAttribute('data-testid') !== 'msg-meta') umbla(n)",
     ") umbla(n)"),
    ("js r4: nota taiata la 6", "nota: nota.length > 6 ? ['<multe>'] : nota }",
     "nota: nota.slice(0, 6) }"),
]


# mutanti pe _JS_ADUCE (string JS in wa_colector.py), prinsi de sectiunea 3 a probei jsdom (jak r1 P2)
_SEL_NR_SUBTITLU = "[data-testid=\"contact-info-secondary-title\"] span, [data-testid=\"contact-info-secondary-title\"] div"
_SEL_NR = _SEL_NR_SUBTITLU + ", [data-testid=\"container_with_separator\"] [data-testid=\"selectable-text\"], [data-testid=\"container_with_separator\"] [data-testid=\"selectable-text\"] span"


def _bloc_nr(refuz, sel=_SEL_NR, filtru="!e.children.length && !e.closest('[role=\"listitem\"], [data-testid=\"chat-subtitle\"]')"):
    """Blocul numerelor din ramura persoanei a _JS_ADUCE / _JS_EXTINDE (forma de dupa 20270216a), pana la refuzul functiei."""
    return (f"    const nr = [...pEl.querySelectorAll('{sel}')]\n      .filter((e) => {filtru}).map((e) => String(e.textContent || '').replace(/\\p{{Cf}}/gu, '').trim())\n"
            f"      .filter((s) => /^\\+[0-9][0-9 ()\\-.]{{7,}}$/.test(s)).map((s) => s.replace(/[^0-9]/g, ''))\n    if (!nr.length || nr.some((x) => x !== a.cifre)) return {refuz}")


MUTANTI_ADUCE = [
    ("aduce: titlul neverificat", "if (!t || (a.grup ? titluComparabil(String(t.textContent || '')) !== titluComparabil(a.titlu) : String(t.textContent || '') !== a.titlu)) return false",
     "if (!t) return false"),
    # jak #1503 r2: persoanele raman pe antetul EXACT (doar grupurile pe titluComparabil)
    ("aduce (jak #1503 r2): persoana pe titluComparabil", ": String(t.textContent || '') !== a.titlu)) return false", ": titluComparabil(String(t.textContent || '')) !== titluComparabil(a.titlu))) return false"),
    ("aduce: numarul neverificat", "if (!nr.length || nr.some((x) => x !== a.cifre)) return false", "if (false) return false"),
    ("aduce: un numar bun ajunge", "nr.some((x) => x !== a.cifre)) return false", "!nr.includes(a.cifre)) return false"),
    ("aduce: si in afara #main", "document.querySelectorAll('#main [data-id]')].filter((x) => x.getAttribute('data-id') === a.id)\n  if (e.length !== 1) return false",
     "document.querySelectorAll('[data-id]')].filter((x) => x.getAttribute('data-id') === a.id)\n  if (e.length !== 1) return false"),
    ("aduce: primul din mai multe", "if (e.length !== 1) return false", "if (!e.length) return false"),
    ("aduce: potrivire pe prefix", "x.getAttribute('data-id') === a.id)\n  if (e.length !== 1) return false", "(x.getAttribute('data-id') || '').startsWith(a.id))\n  if (e.length !== 1) return false"),
    # runda 3: apasarea „Afiseaza mai mult” (_JS_EXTINDE / _JS_EFECTE), prinsi de sectiunea 4 a probei jsdom
    ("extinde: titlul neverificat", "if (!t || (a.grup ? titluComparabil(String(t.textContent || '')) !== titluComparabil(a.titlu) : String(t.textContent || '') !== a.titlu)) return { apasat: false, motiv: 'TITLU' }",
     "if (!t) return { apasat: false, motiv: 'TITLU' }"),
    ("extinde (jak #1503 r2): persoana pe titluComparabil", ": String(t.textContent || '') !== a.titlu)) return { apasat: false, motiv: 'TITLU' }",
     ": titluComparabil(String(t.textContent || '')) !== titluComparabil(a.titlu))) return { apasat: false, motiv: 'TITLU' }"),
    ("extinde: numarul neverificat", "if (!nr.length || nr.some((x) => x !== a.cifre)) return { apasat: false, motiv: 'NUMAR' }", "if (false) return { apasat: false, motiv: 'NUMAR' }"),
    ("extinde: un numar bun ajunge", "nr.some((x) => x !== a.cifre)) return { apasat: false, motiv: 'NUMAR' }", "!nr.includes(a.cifre)) return { apasat: false, motiv: 'NUMAR' }"),
    ("extinde: si in afara #main", "document.querySelectorAll('#main [data-id]')].filter((x) => x.getAttribute('data-id') === a.id)\n  if (e.length !== 1) return { apasat",
     "document.querySelectorAll('[data-id]')].filter((x) => x.getAttribute('data-id') === a.id)\n  if (e.length !== 1) return { apasat"),
    ("extinde: primul din mai multe randuri", "if (e.length !== 1) return { apasat: false, motiv: 'RAND' }", "if (!e.length) return { apasat: false, motiv: 'RAND' }"),
    ("extinde: potrivire pe prefix", "x.getAttribute('data-id') === a.id)\n  if (e.length !== 1) return { apasat", "(x.getAttribute('data-id') || '').startsWith(a.id))\n  if (e.length !== 1) return { apasat"),
    ("extinde: butonul cautat in toata pagina", "const b = [...e[0].querySelectorAll('[data-testid=\"caption-read-more-button\"]')]", "const b = [...document.querySelectorAll('[data-testid=\"caption-read-more-button\"]')]"),
    ("extinde: butonul in afara bulei acceptat", "if (!cont || b.length !== 1 || !cont.contains(b[0]))", "if (b.length !== 1)"),
    ("extinde: primul din mai multe butoane", "if (!cont || b.length !== 1 || !cont.contains(b[0]))", "if (!cont || !cont.contains(b[0]))"),
    ("extinde: link / text / camp editabil acceptate", " || x.closest('a, [href], span.selectable-text, [contenteditable]')) return", ") return"),
    ("extinde: doar linkul verificat", "x.closest('a, [href], span.selectable-text, [contenteditable]')", "x.closest('a')"),
    ("extinde: role neverificat", "if (x.getAttribute('role') !== 'button' || x.children.length", "if (x.children.length"),
    ("extinde: copiii butonului ignorati", "|| x.children.length || x.closest(", "|| x.closest("),
    ("extinde: orice eticheta", "if (!/^(Afi[șş]ează mai mult|Cite[șş]te mai mult|Read more)$/.test(", "if (false && /^(Afi[șş]ează mai mult|Cite[șş]te mai mult|Read more)$/.test("),
    ("extinde: eticheta pe subsir", "/^(Afi[șş]ează mai mult|Cite[șş]te mai mult|Read more)$/", "/(Afi[șş]ează mai mult|Cite[șş]te mai mult|Read more)/"),
    ("efecte: dialogurile necitite", "_JS_EFECTE = r\"\"\"() => ({ adresa: location.href, dialoguri: document.querySelectorAll('[role=\"dialog\"]').length,",
     "_JS_EFECTE = r\"\"\"() => ({ adresa: location.href, dialoguri: 0,"),
    # runda 4: numarul contului de afaceri in aducere / extindere
] + [
    # 20270216a: ramura persoanei din _JS_ADUCE / _JS_EXTINDE e acum in „else” (indentata); ancora = blocul intreg pana la refuzul LUI (unic pe functie)
    (f"{fn} r4: cardul de afaceri necitit", _bloc_nr(refuz), _bloc_nr(refuz, sel=_SEL_NR_SUBTITLU)) for fn, refuz in (("aduce", "false"), ("extinde", "{ apasat: false, motiv: 'NUMAR' }"))
] + [
    (f"{fn} r4: lista grupurilor comune inclusa", _bloc_nr(refuz), _bloc_nr(refuz, filtru="!e.children.length")) for fn, refuz in (("aduce", "false"), ("extinde", "{ apasat: false, motiv: 'NUMAR' }"))
]


# deschiderea fara reincarcare (09.12.2026): _JS_CAUTARE / _JS_MAIN / _JS_APLICATIE (stringuri JS in wa_colector.py), prinsi de sectiunea 7 a probei jsdom
MUTANTI_CAUTARE_JS = [
    ("cautare js: caseta si din #main", "const casete = [...side.querySelectorAll(", "const casete = [...document.querySelectorAll("),
    ("cautare js: prima caseta din mai multe", "if (casete.length !== 1) return null", "if (!casete.length) return null"),
    ("cautare js: Mesaje = Conversatii", "/^(Mesaje|Messages)$/i.test(t) ? 'mesaje'", "/^(Mesaje|Messages)$/i.test(t) ? 'conv'"),
    ("cautare js: Conversatii cu virgula nerecunoscut", "Conversa[țţt]ii", "Conversa[ţt]ii"),
    ("cautare js (r1 P1-2): textul necunoscut ignorat", "ev.push({ e: n, antet: t || 'necunoscuta' })", "if (t) ev.push({ e: n, antet: t })"),
    ("cautare js: textul din randurile de rezultat = antet", "|| p.closest('svg') || inRezultat(p)) continue", "|| p.closest('svg')) continue"),
    ("cautare js: antetul doar din parintele direct", "for (; a && a !== ps; a = a.parentElement) { t = sectiune(curat(a)); if (t) break }", "t = sectiune(curat(a))"),
    ("cautare js: titlurile SVG in textul antetului", "if (!(n.parentElement && n.parentElement.closest('svg'))) s += n.nodeValue", "s += n.nodeValue"),
    ("cautare js: ordinea documentului ignorata", "  ev.sort(", "  if (false) ev.sort("),
    ("cautare js: alegerea fara verificarea casetei", "const bun = caseta === a.caseta && x &&", "const bun = x &&"),
    ("cautare js: alegerea fara sectiune", " && x.sectiune === 'conv' && ", " && "),
    ("cautare js: alegerea fara titlu", " && x.titlu === a.titlu && ", " && "),
    ("cautare js: alegerea fara unicitate", "    rez.filter((y) => y.sectiune === 'conv' && y.titlu === a.titlu).length === 1\n", "    true\n"),
    ("cautare js (r1 P2-3): lista recitita lipsa la alegere", "return { rand: bun ? x.rand : null, info }", "return { rand: bun ? x.rand : null, info: null }"),
    ("capat js (r2 P1): panoul nederulat", "      e.scrollTop = e.scrollHeight\n      return { derulabil: true", "      return { derulabil: true"),
    ("capat js (r2 P1): orice panou = derulabil", "  return { derulabil: false }\n}\"\"\"", "  return { derulabil: true, sus: 0, vizibil: 0, inaltime: 0 }\n}\"\"\""),
    ("main js: id-uri si din afara #main", "[...document.querySelectorAll('#main [data-id]')].map(", "[...document.querySelectorAll('[data-id]')].map("),
    ("aplicatie js: fara #pane-side", "() => !!(document.querySelector('#side') && document.querySelector('#pane-side'))", "() => !!(document.querySelector('#side'))"),
]


# runda 3: propunerea listei de urmarire (wa_lista_propunere.py), prinsi de test_wa_lista_propunere.py
MUTANTI_LISTA = [
    ("lista: grupurile propuse ca individuale", "            tip = \"grup\"\n", "            tip = \"individuala\"\n"),
    ("lista: canalele propuse ca individuale", "tip = \"canal\" if srv == \"newsletter\" else \"alt\"", "tip = \"individuala\""),
    ("lista: contul propriu (numar) propus", "if c[\"numar\"] is not None and c[\"numar\"] == propriu: rez[\"eu\"] += 1; continue", "if False: rez[\"eu\"] += 1; continue"),
    ("lista: „(Tu)” propus", "if RE_EU.search(fara_marcaje(t)): rez[\"eu\"] += 1; continue", "if False: rez[\"eu\"] += 1; continue"),
    ("lista: nume dublat in bara acceptat", "if titluri.count(t) > 1: neclar(\"nume_dublat_in_bara\"); continue", "if False: neclar(\"nume_dublat_in_bara\"); continue"),
    ("lista: nume ambiguu = prima conversatie", "if len(cand) > 1: neclar(\"nume_ambiguu\"); continue", "if False: neclar(\"nume_ambiguu\"); continue"),
    ("lista: titlul numeric = numarul", "prop.append({\"nume_afisat\": t, \"numar\": c[\"numar\"],",
     "prop.append({\"nume_afisat\": t, \"numar\": (J.norm_numar(tn) if RE_NUMERIC.fullmatch(tn) else None) or c[\"numar\"],"),
    ("lista: titlul numeric leaga si contacte cu nume", "c[\"tip\"] == \"individuala\" and not c[\"nume\"] and c[\"numar\"]", "c[\"tip\"] == \"individuala\" and c[\"numar\"]"),
    ("lista: numarul nevalidat", "m = RE_NUMAR_CONTACT.match(pn) if isinstance(pn, str) else None\n    return J.norm_numar(m.group(1)) if m else None",
     "m = RE_NUMAR_CONTACT.match(pn) if isinstance(pn, str) else None\n    return m.group(1) if m else (pn.split(\"@\")[0] if isinstance(pn, str) else None)"),
    ("lista: contul propriu necunoscut acceptat", "if propriu is None: raise Ilizibil(", "if False: raise Ilizibil("),
    ("lista: bara: filtrul neverificat", "if st.get(\"toate\") is not True: raise Ilizibil(", "if False: raise Ilizibil("),
    ("lista: bara: cautarea neverificata", "if st.get(\"cautare_goala\") is not True: raise Ilizibil(", "if False: raise Ilizibil("),
    ("lista: bara: numitorul neverificat", "if len(vazute) != total: raise Ilizibil(", "if False: raise Ilizibil("),
    ("lista: bara: numitor lipsa acceptat", "if not (isinstance(total, int) and not isinstance(total, bool) and total >= 0): raise Ilizibil(", "if False: raise Ilizibil("),
    ("lista: bara: fara recitiri la capat", "for _r in range(RECITIRI_CAPAT):", "for _r in range(0):"),
    ("lista: bara: pozitia initiala nerefacuta", "        r = page.evaluate(_JS_BARA_DERULEAZA, st[\"pozitie\"])\n", "        r = {\"dupa\": st[\"pozitie\"]}\n"),
    ("lista: bara: lista reordonata ignorata", "if p in vazute and vazute[p] != r.get(\"titlu\"): raise Ilizibil(", "if False: raise Ilizibil("),
    ("lista: bara: fara limita de pasi", "        else:\n            raise Ilizibil(\"BARA_LIMITA", "        if False:\n            raise Ilizibil(\"BARA_LIMITA"),
    ("lista: csv: formulele neutralizate scoase", "return (\"'\" + v, True) if v[:1] in (\"=\", \"+\", \"-\", \"@\", \"\\t\", \"\\r\") else (v, False)", "return (v, False)"),
    ("lista: csv: deja_in_lista = „nu” fara dovada", "w.writerow(rand + [\"\", \";\".join(obs)])", "w.writerow(rand + [\"nu\", \";\".join(obs)])"),
    ("lista: stocare: baza creata daca lipseste", "r.onupgradeneeded = () => { r.transaction.abort(); rej(new Error('UPGRADE')) } ", ""),
    ("lista: stocare: citire cu drept de scriere", "'group-metadata'], 'readonly')", "'group-metadata'], 'readwrite')"),
    # jak r3-r1 P2-4 / P2-5
    ("lista (jak r3-r1 P2-4): stocare in tranzactii separate", "q = tx.objectStore(s).getAll()", "q = db.transaction(s, 'readonly').objectStore(s).getAll()"),
    ("lista (jak r3-r1 P2-4): starea barei nereverificata", "        if not (isinstance(st2, dict) and st2.get(\"toate\") is True and st2.get(\"cautare_goala\") is True and st2.get(\"total\") == total):\n",
     "        if False:\n"),
    ("lista (jak r3-r1 P2-4): numitorul nereverificat dupa citire", " and st2.get(\"total\") == total):", "):"),
    ("lista (jak r3-r1 P2-4): bara necitita a doua oara dupa stocare", "    t2 = citeste_bara(page, asteapta)\n", "    t2 = t1\n"),
    ("lista (jak r3-r1 P2-5): refacerea pozitiei neverificata", "    if not refacut: raise Ilizibil(", "    if False: raise Ilizibil("),
    ("lista (jak r3-r1 P2-5): refacerea = orice raspuns", "and abs(r[\"dupa\"] - st[\"pozitie\"]) <= 1)", "and True)"),
]


# runda 3: JS-ul barei laterale, prinsi de sectiunea 5 a probei jsdom
MUTANTI_LISTA_JS = [
    ("bara js: orice filtru apasat = „Toate”", ".filter((b) => /^(Toate|All)$/.test(String(b.textContent || '').trim()))", ".filter(() => true)"),
    ("bara js: cautarea ignorata", "cautare_goala: cautare.every((s) => s === '')", "cautare_goala: true"),
    ("bara js: numitorul = randurile randate", "? Number(g[0].getAttribute('aria-rowcount')) : null", "? ps.querySelectorAll('[role=\"row\"]').length : null"),
    ("bara js: numitorul fara validare", "g.length === 1 && /^[0-9]{1,5}$/.test(g[0].getAttribute('aria-rowcount') || '')", "g.length"),
    ("bara js: titlul din previzualizare", "r.querySelector('[data-testid=\"cell-frame-title\"] span[title]')", "r.querySelector('[data-testid=\"last-msg-status\"]')"),
    ("bara js: pozitia relativa la ecran", "Math.round(r.getBoundingClientRect().top - sus + ps.scrollTop)", "Math.round(r.getBoundingClientRect().top)"),
]


# 20270216a: grupurile in colector (wa_colector.py), prinsi de test_wa_grupuri.py
MUTANTI_GRUP = [
    ("grup: identitatea din stocare ignorata", "ok, motiv = grup_unic_in_stocare(page.evaluate(_JS_STOCARE_GRUP), eticheta, jid)",
     "ok, motiv = True, None; page.evaluate(_JS_STOCARE_GRUP)"),
    ("grup: stocarea cu doua conversatii cu acelasi titlu acceptata", "if len(cand) != 1: return False,", "if not cand: return False,"),
    ("grup: alt id in stocare acceptat", "if cand[0][\"tip\"] != \"grup\" or cand[0][\"id\"] != jid:", "if cand[0][\"tip\"] != \"grup\":"),
    ("grup: Info grup fara marcaj acceptat", "return t in curate and any(marcaj_grup(x) for x in brute)", "return t in curate"),
    # marcajul de grup (jak #1359 r1): regula comuna Python / browser, prinsi de tabelul comun din test_wa_grupuri.py
    # NU sunt in lista mutantii „verificarea controlului scoasa / redusa la CR-LF / fara C1 / fara U+2028-2029”: sunt ECHIVALENTI cu regula de azi (un
    # caracter de control nu e in _GRUP_SPATII si nu trece de RE_GRUP_PANOU, deci e respins oricum; verificarea e garda pentru o normalizare viitoare).
    # Clasa periculoasa (controlul „curatat” = granita de rand inghitita, jak #1359 r1) e prinsa: scos sau facut spatiu.
    ("marcaj: controlul curatat in loc de respins", "if k < 0x20 or 0x7F <= k <= 0x9F or k in (0x2028, 0x2029): return False", "if k < 0x20 or 0x7F <= k <= 0x9F or k in (0x2028, 0x2029): continue"),
    ("marcaj: controlul facut spatiu", "if k < 0x20 or 0x7F <= k <= 0x9F or k in (0x2028, 0x2029): return False", "if k < 0x20 or 0x7F <= k <= 0x9F or k in (0x2028, 0x2029): t.append(\" \"); continue"),
    ("marcaj: separatoarele Unicode de rand facute spatiu", "if k < 0x20 or 0x7F <= k <= 0x9F or k in (0x2028, 0x2029): return False",
     "if k in (0x2028, 0x2029): t.append(\" \"); continue\n        if k < 0x20 or 0x7F <= k <= 0x9F: return False"),
    ("marcaj: C1 (NEL) curatat", "if k < 0x20 or 0x7F <= k <= 0x9F or k in (0x2028, 0x2029): return False",
     "if 0x7F <= k <= 0x9F: continue\n        if k < 0x20 or k in (0x2028, 0x2029): return False"),
    ("marcaj: NFD (diacritice straine acceptate)", "_GRUP_DIACRITICE.get(k, ch))", "_GRUP_DIACRITICE.get(k, unicodedata.normalize(\"NFD\", ch)[0]))"),
    ("marcaj: orice spatiu Unicode", "t.append(\" \" if k in _GRUP_SPATII else", "t.append(\" \" if k in _GRUP_SPATII or ch.isspace() else"),
    ("marcaj: invizibilele pastrate", "if k in _GRUP_INVIZIBILE: continue", "pass"),
    ("marcaj: litere mari Unicode (lower)", "chr(k + 32) if 0x41 <= k <= 0x5A else", "ch.lower() if ch.isupper() else"),
    ("marcaj: prefix / sufix acceptat (match)", "return RE_GRUP_PANOU.fullmatch(", "return RE_GRUP_PANOU.search("),
    ("marcaj: peste 4 cifre", "|(?:membri|members|participanti|participants) ?: ?[0-9]{1,4})\")", "|(?:membri|members|participanti|participants) ?: ?[0-9]{1,5})\")"),
    ("marcaj: fara doua puncte acceptat", "|(?:membri|members|participanti|participants) ?: ?[0-9]{1,4})\")", "|(?:membri|members|participanti|participants) ?:? ?[0-9]{1,4})\")"),
    ("marcaj: Membru: acceptat", "|(?:membri|members|participanti|participants) ?: ?[0-9]{1,4})\")", "|(?:membri|membru|members|participanti|participants) ?: ?[0-9]{1,4})\")"),
    ("grup: Info grup fara titlu acceptat", "return t in curate and any(", "return any("),
    ("grup: instantaneul fara Info grup acceptat", "return s.get(\"panou\") is True and grup_din_panou(s.get(\"panou_grup\"), titlu, s.get(\"panou_grup_brut\"))", "return s.get(\"panou\") is True"),
    # jak #1359 r2: marcajul DOAR pe textele brute
    ("grup (jak r2): marcajul pe textele curatate", "return t in curate and any(marcaj_grup(x) for x in brute)", "return t in curate and any(marcaj_grup(x) for x in texte)"),
    # „marcajul pe orice lista” RETRAS (jak #1503 r3 P2: echivalent pe capturile extractorului — `texte` = frunzele brute scurte, deja in `brute`,
    # null pentru cele lungi, iar marcaj_grup(None) = False; prindea doar intrari inconsistente pe care extractorul nu le produce). Testul
    # test_marcaj_doar_din_textul_brut ramane ca verificare DEFENSIVA. „marcajul pe textele curatate” (de fapt: doar pe frunze, fara compuse) ramane
    # comportamental: forma reala a marcajului e un element COMPUS, prezent doar in `brute` (test_marcaj_compus_forma_extractorului).
    ("grup (jak r2): instantaneul cu panou_grup ca texte brute", "grup_din_panou(s.get(\"panou_grup\"), titlu, s.get(\"panou_grup_brut\"))", "grup_din_panou(s.get(\"panou_grup\"), titlu, s.get(\"panou_grup\"))"),
    # „lista bruta lipsa acceptata” si „fara limita de lungime” MUTATI in MUTANTI_GRUP_DEFENSIVI (jak #1503 r4 P2)
    ("marcaj (jak r2): textul taiat inainte (strip)", "    t = []\n    for ch in brut:", "    t = []\n    for ch in brut.strip():"),
    ("grup: alt expeditor tratat ca strain", "if not grup and et and et not in ETICHETE_EU", "if et and et not in ETICHETE_EU"),
    ("grup: expeditorul din pre ca semnal de directie", "if exp is not None and not grup:", "if exp is not None:"),
    ("grup: autorul doar din pre (eticheta ignorata)", "if src is None and isinstance(info, dict):", "if False:"),
    ("grup: numarul afisat salvat ca nume", "if RE_NUMAR_AFISAT.match(a) and J.norm_numar(a): return None, J.norm_numar(a)", "pass"),
    ("grup: autorul lung taiat in loc de necunoscut", "if len(a) > LIMITA_AUTOR: return None, None", "a = a[:LIMITA_AUTOR]"),
    ("grup: caracterele de control pastrate in autor", "if unicodedata.category(ch) not in (\"Cc\", \"Cf\")", "if True"),
    ("grup: autorul in afara amprentei", "+ ([autor[0], autor[1]] if grup else [])", ""),
    ("grup: autorul pe mesajele trimise", "autor = autor_din_rand(info) if grup and directie == \"primit\" else (None, None)", "autor = autor_din_rand(info) if grup else (None, None)"),
    ("grup: grupurile filtrate de interval", "if r.get(\"tip\") == \"grup\": grupuri.append(r); continue", "pass"),
    ("grup: persoanele mereu colectate", "if isinstance(s, int) and not isinstance(s, bool) and 0 <= s < prag: sarite.append(r)", "if False: sarite.append(r)"),
    ("grup: toleranta ignorata", "prag = intervale[\"persoane_min\"] * 60 - intervale[\"toleranta_s\"]", "prag = intervale[\"persoane_min\"] * 60"),
    ("grup: chei in plus in intervale acceptate", "set(d) - {\"descriere\"} != set(LIMITE_INTERVALE)", "not set(LIMITE_INTERVALE) <= set(d)"),
    ("grup: lista veche in trecere", "try: lista = J.lista_colectare(baza)", "try: lista = J.lista_alba(baza)"),
    ("grup: grupul neverificat citit", "if grup and (getattr(cititor, \"grup_verificat\", False) is not True or", "if grup and ("),
    ("grup: cautarea pe grup cu rezerva prin navigare", "raise RuntimeError(f\"ABORT_CAUTARE_GRUP ({motiv}; un grup nu se deschide prin navigare)\")",
     "self.page.goto(self.URL_APLICATIE)"),
    # 24.12.2026: titlul de grup comparat pe titlu_comparabil (lista cu doua spatii, title / antet / „Info grup” cu NBSP); unicitatea pe aceeasi forma
    ("titlu: NBSP nu e spatiu", "0x1F, 0x20, 0x85, 0xA0, 0x1680)", "0x1F, 0x20, 0x85, 0x1680)"),
    ("titlu: doar categoria Zs (fara tab / rand nou / U+001C..U+001F / NEL)", "_SPATII_TITLU = frozenset((0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x1C, 0x1D, 0x1E, 0x1F, 0x20, 0x85, 0xA0, 0x1680)",
     "_SPATII_TITLU = frozenset((0x20, 0xA0, 0x1680)"),
    ("titlu: spatiile multiple pastrate", "    return \" \".join(x for x in s.translate(_TAB_TITLU).split(\" \") if x)", "    return s.translate(_TAB_TITLU).strip(\" \")"),
    ("titlu: marcajele de directie pastrate", "_TAB_TITLU = dict([(ord(ch), None) for ch in _MARCAJE] + [(k, \" \") for k in _SPATII_TITLU])", "_TAB_TITLU = dict([(k, \" \") for k in _SPATII_TITLU])"),
    ("titlu: orice invizibil scos (ZWSP / ZWJ / BOM)", "_TAB_TITLU = dict([(ord(ch), None) for ch in _MARCAJE] + [(k, \" \") for k in _SPATII_TITLU])",
     "_TAB_TITLU = dict([(k, None) for k in _GRUP_INVIZIBILE] + [(k, \" \") for k in _SPATII_TITLU])"),
    ("titlu: antetul grupului comparat exact", "        return bool(e) and titlu_comparabil(titlu) == e", "        return bool(e) and fara_marcaje(titlu) == fara_marcaje(eticheta)"),
    # „eticheta goala confirma” si „grupul cade pe ramura numerica” MUTATI in MUTANTI_GRUP_DEFENSIVI (jak #1503 r5 P2)
    ("titlu: persoanele comparate pe titlul comparabil", "    if grup:\n        e = titlu_comparabil(eticheta)", "    if grup or (numar is not None and eticheta):\n        e = titlu_comparabil(eticheta)"),
    ("titlu: rezultatele cautarii comparate exact (grup ignorat)", "            and antet_confirma(x[\"titlu\"], numar, eticheta, grup)]", "            and antet_confirma(x[\"titlu\"], numar, eticheta)]"),
    ("titlu: rezultate care difera doar prin spatii = primul", "if len(cand) != 1: return None, (", "if not cand: return None, ("),
    ("titlu: stocarea comparata exact", "    cand = [c for c in conv if any(titlu_comparabil(x) == t for x in c[\"nume\"])]",
     "    cand = [c for c in conv if any(fara_marcaje(x) == fara_marcaje(titlu) for x in c[\"nume\"])]"),
    ("titlu: stocarea prefera potrivirea exacta (unicitatea slabita)", "    cand = [c for c in conv if any(titlu_comparabil(x) == t for x in c[\"nume\"])]",
     "    cand = [c for c in conv if any(fara_marcaje(x) == fara_marcaje(titlu) for x in c[\"nume\"])] or [c for c in conv if any(titlu_comparabil(x) == t for x in c[\"nume\"])]"),
    ("titlu: Info grup comparat exact", "    curate = [titlu_comparabil(x) for x in texte if isinstance(x, str) and len(x) <= LIMITA_MARCAJ]",
     "    curate = [fara_marcaje(x) for x in texte if isinstance(x, str) and len(x) <= LIMITA_MARCAJ]"),
    # jak #1503 r1 P1 / P2: frunza peste LIMITA_MARCAJ nu participa la titlu (ca in browser); Cf nescos inainte
    # jak #1503 r2 P2: antetul fiecarei capturi fata de titlul confirmat, pe grup = titlu_comparabil (in instantaneu_confirmat)
    ("titlu (jak #1503 r2): antetul grupului din captura comparat exact", "if (not self._grup and c.get(\"titlu\") != self._titlu) or not instantaneu_confirmat(",
     "if c.get(\"titlu\") != self._titlu or not instantaneu_confirmat("),
    # „frunza lunga participa la titlu” MUTAT in MUTANTI_GRUP_DEFENSIVI (jak #1503 r4 P2)
    ("titlu (jak #1503 r1): frunzele cu Cf scos inainte", "    curate = [titlu_comparabil(x) for x in texte if isinstance(x, str) and len(x) <= LIMITA_MARCAJ]",
     "    curate = [titlu_comparabil(re.sub(r\"[\\u00ad\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2064\\u2066-\\u206f\\ufeff]\", \"\", x)) for x in texte if isinstance(x, str) and len(x) <= LIMITA_MARCAJ]"),
    ("titlu: instantaneul de grup comparat exact", "        if titlu_comparabil(s[\"titlu\"]) != titlu_comparabil(titlu) or not titlu_comparabil(titlu): return False",
     "        if fara_marcaje(s[\"titlu\"]) != fara_marcaje(titlu) or not fara_marcaje(titlu): return False"),
    ("titlu: antetul de dupa deschidere comparat exact", "        if not antet_confirma(titlu, None, eticheta, grup=True): raise RuntimeError(\"ABORT_WRONG_CHAT\")",
     "        if not isinstance(titlu, str) or fara_marcaje(titlu) != fara_marcaje(eticheta): raise RuntimeError(\"ABORT_WRONG_CHAT\")"),
    ("titlu: cautarea nu stie ca e grup", "            grup = self._grup is True\n", "            grup = False\n"),
    ("titlu: lista recitita la clic comparata exact", "alege_rezultat(info.get(\"rezultate\"), numar, eticheta, grup) != (i, None)", "alege_rezultat(info.get(\"rezultate\"), numar, eticheta) != (i, None)"),
    ("titlu: grupul deja deschis nerecunoscut (activ)", "and antet_confirma(m[\"titlu\"], numar, eticheta, grup)", "and antet_confirma(m[\"titlu\"], numar, eticheta)"),
    ("titlu: asteptarea schimbarii compara exact", "self._asteapta_conversatia(numar, eticheta, inainte, activ, grup)", "self._asteapta_conversatia(numar, eticheta, inainte, activ)"),
    ("titlu: titluComparabil neinlocuit in _JS_ADUCE", ".replace(\"__JS_CANDIDATI_PANOU__\", _JS_CANDIDATI_PANOU).replace(\"__JS_TITLU_COMPARABIL__\", _JS_TITLU_COMPARABIL)\n# extinderea",
     ".replace(\"__JS_CANDIDATI_PANOU__\", _JS_CANDIDATI_PANOU)\n# extinderea"),
    ("titlu: lista spatiilor din browser diferita", "8201, 8202, 8232, 8233, 8239, 8287, 12288]", "8201, 8202, 8232, 8233, 8239, 8287]"),
]

# jak #1503 r4 P2: garzi DEFENSIVE — diferentele lor apar doar pe intrari pe care extractorul (wa_extrage_rand.js) nu le produce: frunza peste 120
# de puncte de cod vine ca null, compusele peste 120 sunt excluse / „<lung>”, iar panou_grup_brut e mereu lista (si fara panou). Pe fluxul
# extractor -> Python sunt ECHIVALENTE, deci NU intra in numaratoarea comportamentala; se ruleaza separat (prinse de testele negative din
# test_wa_grupuri.py, care apeleaza functiile direct) ca gardurile sa nu dispara neobservat.
MUTANTI_GRUP_DEFENSIVI = [
    ("grup (jak r2): lista bruta lipsa acceptata", "if not t or not isinstance(texte, list) or not isinstance(brute, list): return False", "if not t or not isinstance(texte, list): return False\n    brute = brute if isinstance(brute, list) else texte"),
    ("marcaj (jak r2): fara limita de lungime", "if not isinstance(brut, str) or len(brut) > LIMITA_MARCAJ: return False", "if not isinstance(brut, str): return False"),
    ("titlu (jak #1503 r1): frunza lunga participa la titlu", " if isinstance(x, str) and len(x) <= LIMITA_MARCAJ]", " if isinstance(x, str)]"),
    # jak #1503 r5 P2: antet_confirma pe grup — deschide_grup refuza eticheta cu forma comparabila goala inaintea cautarii si trimite numar=None,
    # deci eticheta goala si ramura numerica nu apar pe fluxul real (test_antet_grup le verifica prin apeluri directe)
    ("titlu: eticheta goala confirma", "        return bool(e) and titlu_comparabil(titlu) == e", "        return titlu_comparabil(titlu) == e"),
    ("titlu: grupul cade pe ramura numerica", "        return bool(e) and titlu_comparabil(titlu) == e", "        if bool(e) and titlu_comparabil(titlu) == e: return True"),
]
# 20270216a: „Info grup” in extractor (wa_extrage_rand.js) si ramura de grup din _JS_ADUCE / _JS_EXTINDE, prinsi de sectiunea 8 din test_wa_extrage_rand.mjs
MUTANTI_GRUP_EXTRACTOR = [
    # forma de dupa jak #1360 (candidatiPanou); pana la #1503 r1 primul mutant arata forma veche (INVALID)
    ("grup js: membrii grupului in textele panoului", "      if (e.closest(ex)) continue\n      if (!e.children.length) { if (frunze.length < 60", "      if (!e.children.length) { if (frunze.length < 60"),
    ("grup js: panoul de grup necapturat", "|| d.querySelector('[data-testid=\"group-info-drawer\"]')", ""),
    # jak #1503 r1 P1 / P2: titlul din panou trimis BRUT (fara \p{Cf} scos, fara santinele); frunza lunga = null (mutantul vechi „spatiile stranse”
    # e acum regula insasi — titlu_comparabil —, deci retras)
    ("grup js (jak #1503 r1): titlul din panou curatat de textPanou", "panouGrup.push(lung ? null : b)", "panouGrup.push(lung ? null : textPanou(b))"),
    ("grup js (jak #1503 r1): frunza lunga trimisa ca santinela", "panouGrup.push(lung ? null : b)", "panouGrup.push(lung ? '<lung>' : b)"),
    ("grup js (jak #1503 r2): frunzele alese fara textPanou", "if (frunze.length < 60 && textPanou(e.textContent)) frunze.push(e)", "if (frunze.length < 60 && String(e.textContent || '').trim()) frunze.push(e)"),
    # jak #1359 r2: textele BRUTE ale frunzelor (panou_grup_brut) trimise colectorului
    ("grup js (jak r2): textul brut = cel curatat", "panouGrupBrut.push(lung ? '<lung>' : b)", "panouGrupBrut.push(lung ? '<lung>' : textPanou(b))"),
    ("grup js (jak r2): textul brut taiat", "const b = String(e.textContent || ''), lung = ", "const b = String(e.textContent || '').trim(), lung = "),
    ("grup js (jak r2): textele brute netrimise", "panou_grup_brut: panouGrupBrut, ", ""),
    ("grup js (jak r2): textul brut lung netaiat", "panouGrupBrut.push(lung ? '<lung>' : b)", "panouGrupBrut.push(b)"),
]
# 24.12.2026 + jak #1503 r1: titlul de grup in _JS_ADUCE / _JS_EXTINDE = titluComparabil pe textul BRUT (antet si frunze), frunzele peste 120 excluse;
# aceeasi lista in MUTANTI_GRUP_JS (prinsi de sectiunea 8, jsdom, cap-coada cu Python) si in MUTANTI_MARCAJ_JS (prinsi de proba Node, sectiunea 4)
_TX_A = "    const tx = cand.frunze.map((e) => String(e.textContent || '')).filter((b) => [...b].length <= 120).map(titluComparabil)\n    if (!tc || !tx.includes(tc) || ![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false"
_TX_E = "    const tx = cand.frunze.map((e) => String(e.textContent || '')).filter((b) => [...b].length <= 120).map(titluComparabil)\n    if (!tc || !tx.includes(tc) || ![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return { apasat: false, motiv: 'GRUP' }"
_TC_A = "  if (!pEl) return false\n  if (a.grup) {\n    const tc = titluComparabil(a.titlu)\n"
_TC_E = "  if (!pEl) return { apasat: false, motiv: 'PANOU' }\n  if (a.grup) {\n    const tc = titluComparabil(a.titlu)\n"
_ANTET = "if (!t || (a.grup ? titluComparabil(String(t.textContent || '')) !== titluComparabil(a.titlu) : String(t.textContent || '') !== a.titlu)) return "
_MUTANTI_TITLU_JS = []
for _f, _tc, _tx, _rf in (("aducerea", _TC_A, _TX_A, "false"), ("extinderea", _TC_E, _TX_E, "{ apasat: false, motiv: 'TITLU' }")):
    _MUTANTI_TITLU_JS += [
        # jak #1503 r2 P2: antetul curent fata de titlul confirmat, pe grup = titluComparabil (forma spatiilor se poate schimba intre capturi)
        (f"titlu js (jak #1503 r2): {_f} cu antetul grupului comparat exact", _ANTET + _rf, "if (!t || String(t.textContent || '') !== a.titlu) return " + _rf),
        (f"titlu js (jak #1503 r2): {_f} cu antetul grupului neverificat", _ANTET + _rf, "if (!t || (!a.grup && String(t.textContent || '') !== a.titlu)) return " + _rf),
        (f"titlu js: {_f} cu titlul din antet necomparabil", _tc, _tc.replace("titluComparabil(a.titlu)", "String(a.titlu || '').replace(/\\p{Cf}/gu, '').trim()")),
        (f"titlu js (jak #1503 r1): {_f} cu Cf scos din antet", _tc, _tc.replace("titluComparabil(a.titlu)", "titluComparabil(String(a.titlu || '').replace(/\\p{Cf}/gu, ''))")),
        (f"titlu js: {_f} cu titlul din panou necomparabil", _tx, _tx.replace(".map(titluComparabil)\n", "\n")),
        (f"titlu js (jak #1503 r1): {_f} cu frunzele prin textPanou", _tx, _tx.replace("String(e.textContent || '')).filter", "textPanou(e.textContent)).filter")),
        (f"titlu js (jak #1503 r1): {_f} cu frunza lunga", _tx, _tx.replace(".filter((b) => [...b].length <= 120)", "")),
    ]
MUTANTI_GRUP_JS = [
    # forma de dupa jak #1360 (candidatii: frunze + compuse); pana la 24.12.2026 mutantii de mai jos aratau inca forma veche `fr.some(` (INVALIZI)
    ("grup js: aducerea fara marcajul de grup", "if (!tc || !tx.includes(tc) || ![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false", "if (!tc || !tx.includes(tc)) return false"),
    ("grup js: aducerea fara titlul din panou", "if (!tc || !tx.includes(tc) || ![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false",
     "if (!tc || ![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false"),
    ("grup js: extinderea fara marcajul de grup", "![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return { apasat: false, motiv: 'GRUP' }", "false) return { apasat: false, motiv: 'GRUP' }"),
    # jak #1359 r2: marcajul pe textul curatat de textPanou (Cf scos + trim) in loc de textContent brut
    ("grup js (jak r2): aducerea cu marcajul pe textul curatat", "![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false", "!tx.some((s) => marcajGrup(s))) return false"),
    ("grup js (jak r2): extinderea cu marcajul pe textul curatat", "![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return { apasat: false, motiv: 'GRUP' }",
     "!tx.some((s) => marcajGrup(s))) return { apasat: false, motiv: 'GRUP' }"),
    ("grup js (jak r2): aducerea cu marcajul pe textul taiat", "![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false",
     "![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent.trim()))) return false"),
    # 24.12.2026 + jak #1503 r1: titlul de grup comparat pe titluComparabil, pe textul BRUT (antet si frunze), prinsi de sectiunea 8 (jsdom)
    *_MUTANTI_TITLU_JS,
    # jak #1503 r2: textPanou alege frunzele (frunzele doar cu marcaje invizibile nu ocupa cele 60 de locuri), prins comportamental de sectiunea 8
    ("grup js (jak #1503 r2): frunzele alese fara textPanou", "if (frunze.length < 60 && textPanou(e.textContent)) frunze.push(e)", "if (frunze.length < 60 && String(e.textContent || '').trim()) frunze.push(e)"),
    ("grup js: aducerea pe grup accepta panoul persoanei", "const pEl = document.querySelector(a.grup ? '[data-testid=\"chat-info-drawer\"], [data-testid=\"group-info-drawer\"]' : '[data-testid=\"chat-info-drawer\"]')\n  if (!pEl) return false\n  if (a.grup) {",
     "const pEl = document.querySelector(a.grup ? '[data-testid=\"chat-info-drawer\"], [data-testid=\"group-info-drawer\"]' : '[data-testid=\"chat-info-drawer\"]')\n  if (!pEl) return false\n  if (a.grup && false) {"),
]
# jak #1359 r1: regula marcajului de grup in browser (_JS_MARCAJ_GRUP / _JS_TEXT_PANOU din wa_colector.py; textPanou din wa_extrage_rand.js), prinsi de
# proba Node fara jsdom test_wa_marcaj_grup.mjs (tabelul comun cu Python + identitatea textuala a textPanou + traseul real _JS_ADUCE / _JS_EXTINDE, jak r2)
MUTANTI_MARCAJ_JS = [
    # ca la MUTANTI_GRUP: „verificarea scoasa / redusa” e mutant ECHIVALENT (controlul pica oricum la regex); clasa periculoasa = controlul curatat / spatiu
    ("marcaj js: controlul curatat in loc de respins", "      if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) return false", "      if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) continue"),
    ("marcaj js: controlul facut spatiu", "      if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) return false",
     "      if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) { t += ' '; continue }"),
    ("marcaj js: separatoarele Unicode de rand facute spatiu", "      if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) return false",
     "      if (k === 8232 || k === 8233) { t += ' '; continue }\n      if (k < 32 || (k > 126 && k < 160)) return false"),
    ("marcaj js: C1 (NEL) curatat", "      if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) return false",
     "      if (k > 126 && k < 160) continue\n      if (k < 32 || k === 8232 || k === 8233) return false"),
    ("marcaj js: normalizarea veche (NFD + \\s)", "    t = t.replace(/ +/g, ' ').replace(/^ | $/g, '')",
     "    t = s.toLowerCase().normalize('NFD').replace(/\\p{M}/gu, '').replace(/\\s+/g, ' ').trim()"),
    ("marcaj js: diacritice straine prin NFD", "(diacr[k] || ch)", "(diacr[k] || ch.normalize('NFD')[0])"),
    ("marcaj js: litere mari Unicode (toLowerCase)", "(k >= 65 && k <= 90) ? String.fromCharCode(k + 32) :", "ch !== ch.toLowerCase() ? ch.toLowerCase() :"),
    ("marcaj js: invizibilele pastrate", "      if (inviz.includes(k)) continue\n", ""),
    ("marcaj js: spatiile la capete pastrate", ".replace(/^ | $/g, '')", ""),
    ("marcaj js: prefix / sufix acceptat", "return /^(grup|group) ?", "return /(grup|group) ?"),
    ("marcaj js: Membru: acceptat", "|(?:membri|members|participanti|participants) ?: ?[0-9]{1,4})$/.test(t)", "|(?:membri|membru|members|participanti|participants) ?: ?[0-9]{1,4})$/.test(t)"),
    # „textPanou fara verificarea controlului” RETRAS (jak #1503 r2 P2: echivalent comportamental — textPanou doar alege frunzele nevide, iar
    # '<control>' si textul brut aleg aceleasi frunze; titlul si marcajul se valideaza pe textul brut). Mutantii care schimba selectia raman.
    ("marcaj js (jak r2): fara limita de lungime", "    if ([...s].length > 120) return false\n", ""),
    # forma de dupa jak #1360 (pana la 24.12.2026 aratau forma veche `fr.some(`: INVALIZI)
    ("marcaj js (jak r2): aducerea cu marcajul pe textul curatat", "![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return false", "!tx.some((s) => marcajGrup(s))) return false"),
    ("marcaj js (jak r2): extinderea cu marcajul pe textul curatat", "![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))) return { apasat: false, motiv: 'GRUP' }",
     "!tx.some((s) => marcajGrup(s))) return { apasat: false, motiv: 'GRUP' }"),
    ("marcaj js (jak r2): textul taiat inainte (trim)", "    for (const ch of s) {\n      const k = ch.codePointAt(0)\n      if (k < 32", "    for (const ch of s.trim()) {\n      const k = ch.codePointAt(0)\n      if (k < 32"),
    ("marcaj js: o singura functie primeste regula", ".replace(\"__JS_MARCAJ_GRUP__\", _JS_MARCAJ_GRUP).replace(\"__JS_CANDIDATI_PANOU__\", _JS_CANDIDATI_PANOU).replace(\"__JS_TITLU_COMPARABIL__\", _JS_TITLU_COMPARABIL)\n# extinderea",
     ".replace(\"__JS_CANDIDATI_PANOU__\", _JS_CANDIDATI_PANOU).replace(\"__JS_TITLU_COMPARABIL__\", _JS_TITLU_COMPARABIL)\n# extinderea"),
    # 24.12.2026: titluComparabil (_JS_TITLU_COMPARABIL) pe tabelul comun cu Python (wa_titlu_cazuri.json) + traseul _JS_ADUCE / _JS_EXTINDE cu NBSP
    ("titlu js: NBSP nu e spatiu", "const spatii = [9, 10, 11, 12, 13, 28, 29, 30, 31, 32, 133, 160, 5760,", "const spatii = [9, 10, 11, 12, 13, 28, 29, 30, 31, 32, 133, 5760,"),
    ("titlu js: U+001C..U+001F si NEL nu sunt spatii (alta multime decat Python)", "const spatii = [9, 10, 11, 12, 13, 28, 29, 30, 31, 32, 133, 160, 5760,", "const spatii = [9, 10, 11, 12, 13, 32, 160, 5760,"),
    ("titlu js: spatiile multiple pastrate", "    return t.split(' ').filter((x) => x !== '').join(' ')\n", "    return t.trim()\n"),
    ("titlu js: spatiile la capete pastrate", "    return t.split(' ').filter((x) => x !== '').join(' ')\n", "    return t.replace(/ +/g, ' ')\n"),
    ("titlu js: marcajele pastrate", "      if (marcaje.includes(k)) continue\n      t += spatii", "      t += spatii"),
    ("titlu js: orice Cf scos (si ZWSP / ZWJ / BOM)", "      if (marcaje.includes(k)) continue\n      t += spatii", "      if (marcaje.includes(k) || /\\p{Cf}/u.test(ch)) continue\n      t += spatii"),
    ("titlu js: litere mici", "      t += spatii.includes(k) ? ' ' : ch\n", "      t += spatii.includes(k) ? ' ' : ch.toLowerCase()\n"),
    *_MUTANTI_TITLU_JS,
]
MUTANTI_MARCAJ_EXTRACTOR = [
    # „textPanou fara verificarea controlului” RETRAS (jak #1503 r2 P2: echivalent comportamental, vezi MUTANTI_MARCAJ_JS)
    # forma de dupa jak #1503 r1: textPanou doar alege frunzele (candidatiPanou); titlul pleaca BRUT (verificat textual de proba Node)
    ("marcaj extractor: frunzele alese fara textPanou", "if (frunze.length < 60 && textPanou(e.textContent)) frunze.push(e)", "if (frunze.length < 60 && String(e.textContent || '').trim()) frunze.push(e)"),
    ("marcaj extractor (jak #1503 r1): titlul din panou curatat", "panouGrup.push(lung ? null : b)", "panouGrup.push(lung ? null : textPanou(b))"),
]


# 20270216a: urmarirea din ERP (wa_urmarire_erp.py), prinsi de test_wa_urmarire_erp.py
MUTANTI_URMARIRE = [
    ("urmarire: fara deduplicare", "        if sid in st[\"vazute\"]: continue\n", ""),
    ("urmarire: linia de baza raporteaza", "        if baza_noua: continue\n", ""),
    ("urmarire: autorii ignorati raportati", "        if (m.get(\"autor_nume\") or \"\").strip().casefold() in cfg[\"autori_ignorati\"]: continue\n", ""),
    ("urmarire: fara fereastra suprapusa", "        din = ultima - SUPRAPUNERE", "        din = ultima"),
    ("urmarire: paginarea fara keyset", "mesaje.append(m); dupa = m[\"id\"]", "mesaje.append(m)"),
    # Jakarinos #1357 r1: P2 paginarea, P1 ordinea iesire / reper, P2 oprirea
    ("urmarire (jak r1 P2): plafon de pagini", "    while True:\n        r = J.mesaje_noi(baza, din, dupa, PAGINA)", "    for _ in range(20):\n        r = J.mesaje_noi(baza, din, dupa, PAGINA)"),
    ("urmarire (jak r1 P2): fiecare pagina de la 0", "r = J.mesaje_noi(baza, din, dupa, PAGINA)", "r = J.mesaje_noi(baza, din, 0, PAGINA)"),
    ("urmarire: pagina 200 in loc de 500", "PAGINA = 500 ", "PAGINA = 200 "),
    ("urmarire: mai_multe fara mesaje acceptat", "        if r[\"mai_multe\"] and not r[\"mesaje\"]: raise J.EroareBaza(\"raspuns invalid: mai_multe fara mesaje\")\n", ""),
    ("urmarire (jak r1 P1): reperul salvat inaintea iesirii", "    for l in linii: scrie(l)\n    goleste()", "    scrie_stare(cale_stare, st2)\n    for l in linii: scrie(l)\n    goleste()"),
    ("urmarire (jak r1 P1): MESAJ_NOU dupa reper", "    if chei: linii.append(\"MESAJ_NOU: \" + \" \".join(chei))\n", ""),
    ("urmarire (jak r1 P1): fara golirea iesirii", "    goleste()                                              # o exceptie", "    pass                                                   # o exceptie"),
    ("urmarire (jak r1 P2): termenul doar dupa runda", "        if e_noapte(acum): scrie(\"OPRIRE_NOAPTE (21:55; urmarirea din ERP se reia dimineata, dupa 07:00)\"); return 0\n        try: rez",
     "        try: rez"),
    ("urmarire (jak r1 P2): somnul nelimitat", "dormi(min(tick, ramas))", "dormi(tick)"),
    ("urmarire: termenul atins dupa runda tot doarme", "if e_noapte(acum) or ramas <= 0:", "if False:"),
    ("urmarire: oprirea la ora fixa (fara minute)", "l.replace(hour=OPRIRE[0], minute=OPRIRE[1], second=0, microsecond=0)", "l.replace(hour=OPRIRE[0], minute=0, second=0, microsecond=0)"),
    ("urmarire: dimineata fara oprire", "return hm >= OPRIRE or hm < PORNIRE", "return hm >= OPRIRE"),
    ("urmarire: erorile repetate ignorate", "if erori >= ERORI_MAX:", "if erori >= ERORI_MAX + 1000:"),
    ("urmarire: o runda reusita nu reseteaza erorile", "erori = erori + 1 if rez == \"EROARE\" else 0", "erori = erori + 1 if rez == \"EROARE\" else erori"),
    ("urmarire: raspunsul invalid acceptat", "if not (isinstance(r, dict) and r.get(\"ok\") is True and isinstance(r.get(\"mesaje\"), list) and isinstance(r.get(\"mai_multe\"), bool)):",
     "if not isinstance(r, dict):"),
    ("urmarire: reperul stricat luat de la zero", "    except (OSError, ValueError) as e: raise EroareConfigurare(f\"reperul", "    except (OSError, ValueError) as e: return None\n    if False: raise EroareConfigurare(f\"reperul"),
    ("urmarire: contactul nemapat ignorat", "or f\"contact_{m.get('contact_id')}\"", "or None"),
    ("urmarire: fara re-armare", "if monoton() - start + tick >= RE_ARMARE_S:", "if False:"),
    ("urmarire: mesajul trimis in context ca primit", "if m.get(\"directie\") == \"trimis\": autor = \"Tu\"", "if False: autor = \"Tu\""),
    ("urmarire: textul netaiat", "[:limita]", ""),
]


# Rezultatul unei rulari: "trece" | "picat" (cel putin o ASERTIUNE picata = mutant prins) | "eroare" (doar erori de infrastructura / import / exceptii:
# NU conteaza ca prins — jak r1: un cod nenul nu dovedeste ca testul relevant a prins abaterea)
def ruleaza(dosar, modul="test_wa_colector"):
    r = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", "-q", modul], cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=300)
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


def ruleaza_node(dosar, proba="test_wa_marcaj_grup.mjs"):
    """Proba Node fara jsdom: aceeasi clasificare ca ruleaza_js (cod 1 + „verificări picate” + linii „NU” + fara „INFRA:” + stderr gol = picat)."""
    r = subprocess.run(["node", os.path.join(dosar, proba)], cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=300)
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
        if ruleaza(lucru, "test_wa_lista_propunere") != "trece": print("MARTOR PICAT: suita listei nu trece pe sursa nemutata"); return 1
        for m in ("test_wa_grupuri", "test_wa_urmarire_erp"):
            if ruleaza(lucru, m) != "trece": print(f"MARTOR PICAT: suita {m} nu trece pe sursa nemutata"); return 1
        print("martor: suitele Python (colector, lista, grupuri, urmarire) trec pe sursa nemutata")
        rau = mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI, lambda: ruleaza(lucru), "colector")
        rau += mutanti(os.path.join(AICI, "wa_lista_propunere.py"), os.path.join(lucru, "wa_lista_propunere.py"), MUTANTI_LISTA,
                       lambda: ruleaza(lucru, "test_wa_lista_propunere"), "lista")
        rau += mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI_GRUP, lambda: ruleaza(lucru, "test_wa_grupuri"), "grupuri")
        rau += mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI_GRUP_DEFENSIVI, lambda: ruleaza(lucru, "test_wa_grupuri"),
                       "grupuri — garzi DEFENSIVE (intrari pe care fluxul real nu le produce; in afara numaratorii comportamentale)")
        rau += mutanti(os.path.join(AICI, "wa_urmarire_erp.py"), os.path.join(lucru, "wa_urmarire_erp.py"), MUTANTI_URMARIRE,
                       lambda: ruleaza(lucru, "test_wa_urmarire_erp"), "urmarire")
        # marcajul de grup in browser (jak #1359 r1): proba Node fara jsdom; martorul intai
        if ruleaza_node(lucru) != "trece": print("MARTOR PICAT: proba Node a marcajului de grup nu trece pe sursa nemutata"); return 1
        print("martor: proba Node a marcajului de grup trece pe sursa nemutata")
        rau += mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI_MARCAJ_JS, lambda: ruleaza_node(lucru), "marcaj js")
        rau += mutanti(os.path.join(AICI, "wa_extrage_rand.js"), os.path.join(lucru, "wa_extrage_rand.js"), MUTANTI_MARCAJ_EXTRACTOR, lambda: ruleaza_node(lucru),
                       "marcaj extractor")
        if jsdom:
            if ruleaza_js(lucru, jsdom) != "trece": print("MARTOR PICAT: proba jsdom nu trece pe sursa nemutata"); return 1
            print("martor: proba jsdom trece pe sursa nemutata")
            if not autoverificare(lucru, jsdom): print("AUTOVERIFICARE PICATA: o eroare de infrastructura ar fi numarata ca mutant prins"); return 1
            rau += mutanti(os.path.join(AICI, "wa_extrage_rand.js"), os.path.join(lucru, "wa_extrage_rand.js"), MUTANTI_JS, lambda: ruleaza_js(lucru, jsdom), "extractor")
            rau += mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI_ADUCE, lambda: ruleaza_js(lucru, jsdom), "aducere + extindere")
            rau += mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI_CAUTARE_JS, lambda: ruleaza_js(lucru, jsdom), "cautare js")
            rau += mutanti(os.path.join(AICI, "wa_lista_propunere.py"), os.path.join(lucru, "wa_lista_propunere.py"), MUTANTI_LISTA_JS, lambda: ruleaza_js(lucru, jsdom), "bara js")
            rau += mutanti(os.path.join(AICI, "wa_extrage_rand.js"), os.path.join(lucru, "wa_extrage_rand.js"), MUTANTI_GRUP_EXTRACTOR, lambda: ruleaza_js(lucru, jsdom), "grup extractor")
            rau += mutanti(os.path.join(AICI, "wa_colector.py"), os.path.join(lucru, "wa_colector.py"), MUTANTI_GRUP_JS, lambda: ruleaza_js(lucru, jsdom), "grup aducere + extindere")
        else:
            print(f"extractor + aducere + cautare + bara: {len(MUTANTI_JS) + len(MUTANTI_ADUCE) + len(MUTANTI_CAUTARE_JS) + len(MUTANTI_LISTA_JS)} mutanti SARITI (fara --jsdom); rezultatul NU acopera JS-ul")
            rau += 1
        return 0 if rau == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
