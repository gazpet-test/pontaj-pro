# Mutanti pe portile scripturilor telefonului: fiecare mutant e aplicat pe o COPIE (dosar temporar cu scripts/telefon + scripts/wa/wa_jurnal.py; sursa din
# repo nu se atinge). Fiecare text inlocuit trebuie sa apara EXACT o data, iar suita indicata trebuie sa PICE (mutant prins). Martorii (fara mutatie) trec.
#   python -X utf8 scripts/telefon/mutanti_telefon.py        -> cod 0 = martorii trec si toti mutantii sunt prinsi
import os, sys, shutil, tempfile, subprocess

AICI = os.path.dirname(os.path.abspath(__file__))
WA_JURNAL = os.path.join(os.path.dirname(AICI), "wa", "wa_jurnal.py")
A, B, C = "test_copiaza_media.py", "test_alarma_sms.py", "test_curata_media.py"
CM, AL, TC, CU = "copiaza_media.py", "alarma_sms.py", "telefon_comun.py", "curata_media.py"

MUTANTI = [
    # --- A: doar citire pe telefon
    ("A doar citire: Adb nu mai cheama poarta", A, TC, [("        self.verifica(args)  ", "        (args)  ")]),
    ("A doar citire: orice shell care incepe cu find/stat/sha256sum", A, CM,
     [("        if RE_CMD_FIND.fullmatch(c): return", "        if c.startswith((\"find\", \"stat\", \"sha256sum\")): return")]),
    ("A doar citire: push permis", A, CM, [("if v == \"get-state\" and len(args) == 1: return", "if v in (\"get-state\", \"push\"): return")]),
    ("A doar citire: pull din afara Media", A, CM, [("if v == \"pull\" and len(args) == 3 and args[1].startswith(MEDIA + \"/\"): return",
                                                   "if v == \"pull\" and len(args) == 3: return")]),
    ("A doar citire: stat cu argumente din afara Media", A, CM, [("if m and all(_sub_media(t) for t in RE_ARG.findall(m.group(1))): return", "if m: return")]),
    # --- A: surse, nume, manifest, copiere
    ("A surse: Sent / Private nu mai sunt sarite", A, CM, [("if any(p in SARITE for p in sub[:-1]): return None", "pass")]),
    ("A surse: ascunsele nu mai sunt sarite", A, CM, [("if any(p == \"\" or p.startswith(\".\") for p in sub): return None", "pass")]),
    ("A ziua: data UTC in loc de ora Romaniei", A, CM, [("zi = tc.zi_ro(datetime.datetime.fromtimestamp(mtime, tc.UTC))",
                                                       "zi = datetime.datetime.fromtimestamp(mtime, tc.UTC).date()")]),
    ("A citare: apostroful nescapat", A, TC, [("return \"'\" + s.replace(\"'\", \"'\\\\''\") + \"'\"", "return \"'\" + s + \"'\"")]),
    ("A nume: rezervatele permise", A, CM, [("if s.split(\".\")[0].rstrip(\" \").upper() in REZERVATE: s = \"_\" + s", "pass")]),
    ("A nume: lungimea caii ignorata", A, CM, [("    if lung_utf16(stem) > loc:", "    if False:")]),
    ("A coliziune: suprascriere", A, CM, [("        if os.path.lexists(final):", "        if False:"),
                                          ("    if os.name == \"nt\": os.rename(src, dst)", "    if os.name == \"nt\": os.replace(src, dst)")]),
    ("A manifest: dedup scos", A, CM, [("            if cheie(c, x) in chei:", "            if False:")]),
    ("A verificare: sha local necomparat", A, CM, [("if os.path.getsize(part) != f[\"marime\"] or sha_local(part) != sha_tel:",
                                                   "if os.path.getsize(part) != f[\"marime\"]:")]),
    ("A verificare: stat de dupa copiere scos", A, CM, [("if dupa != f[\"id\"]:", "if False:")]),
    # --- A, runda 2 (Jakarinos r1): identitate, destinatia reala, disparute
    ("A identitate: fara ctime / inode", A, CM, [("    return (sursa,) + tuple(x)", "    return (sursa,) + tuple(x[:3])")]),
    ("A identitate: fara inode", A, CM, [("    return (sursa,) + tuple(x)", "    return (sursa,) + tuple(x[:5])")]),
    ("A identitate: fara nanosecunde", A, CM, [("    return (sursa,) + tuple(x)", "    return (sursa,) + tuple(x[:2]) + tuple(x[3:])")]),
    ("A identitate incompleta tratata ca completa", A, CM, [("    return x[2] is not None and x[4] is not None and x[3] > 0 and x[5] > 0", "    return True")]),
    # --- A, runda 3 (Jakarinos r2): ctime cu nanosecunde
    ("A identitate: ctime fara nanosecunde", A, CM, [("    return (sursa,) + tuple(x)", "    return (sursa,) + tuple(x[:4]) + tuple(x[5:])")]),
    ("A identitate: ctime fara fractiuni tratat ca complet", A, CM, [("    return x[2] is not None and x[4] is not None and x[3] > 0", "    return x[2] is not None and x[3] > 0")]),
    ("A stat: ctime_ns citit din mtime", A, CM, [("_ns(m.group(5)), int(m.group(3)), _ns(m.group(6))", "_ns(m.group(5)), int(m.group(3)), _ns(m.group(5))")]),
    ("A reverificarea recentelor scoasa", A, CM, [("if identitate_completa(x) and mtime < prag_recent: continue", "continue")]),
    ("A reverificare: sha neschimbat necomparat", A, CM, [("if sha_tel in sha_sursa.get(f[\"sursa\"], ()):", "if False:")]),
    ("A destinatie: nivel neverificat la creare", A, CM, [("        verifica_nivel(rad_real, cur)\n", "        pass\n")]),
    ("A destinatie: fara reverificare inainte de redenumire", A, CM,
     [("        verifica_nivel(rad_real, dosar)  ", "        pass  "),
      ("if not sub_radacina(rad_real, final): raise Eroare(\"destinatie in afara radacinii: nimic scris\")", "pass")]),
    ("A destinatie: .parti legatura acceptata", A, CM, [("        if e_legatura(os.path.join(dest, x)):", "        if False:"),
                                                        ("            if e_legatura(parti): raise Eroare(", "            if False: raise Eroare(")]),
    ("A disparut la stat: doar spus, cod 0", A, CM, [("disparute += 1; erori += 1; _afis(", "disparute += 1; _afis(")]),
    ("A disparut la stat: ignorat tacit", A, CM, [("disparute += 1; erori += 1; _afis({\"eroare\": \"fisier disparut intre listare si stat (necopiat)\", \"sursa\": c}); continue",
                                                   "continue")]),
    ("A disparut in timpul copierii = reluat", A, CM, [("if dupa is None: raise Eroare(\"fisier disparut de pe telefon in timpul copierii\")", "pass")]),
    ("A limita scoasa", A, CM, [("if copiat + f[\"marime\"] > limita:", "if False:")]),
    ("A lacat scos", A, CM, [("with tc.Lacat(os.path.join(dest, LACAT)):", "with open(os.devnull):")]),
    ("A timeout scos", A, TC, [("timeout=timeout or self.timeout)", "timeout=None)")]),
    ("A prima rulare fara --de-la", A, CM, [("de_la = de_la_arg or de_la_man\n", "de_la = de_la_arg or de_la_man or datetime.date(2000, 1, 1)\n")]),
    ("A proba scrie", A, CM, [("    if not a.proba:\n        os.makedirs(dest, exist_ok=True)", "    if True:\n        os.makedirs(dest, exist_ok=True)")]),
    ("A legare: ambiguu acceptat", A, CM, [("if len(c) > 1: return None, \"necunoscuta_ambigua\"", "pass")]),
    ("A telefon absent ignorat", A, CM, [("    if not adb.prezent():\n        _afis({\"eroare\": \"telefon absent", "    if False:\n        _afis({\"eroare\": \"telefon absent")]),
    # --- B: porti
    ("B noapte scoasa", B, AL, [("if tc.e_noapte(acum): return False, \"noapte\", inceput", "if False: return False, \"noapte\", inceput")]),
    ("B noapte pe ora UTC", B, AL, [("if tc.e_noapte(acum):", "if acum.hour >= 22 or acum.hour < 7:")]),
    ("B plafon 6 ore scos", B, AL, [("if any(o > acum - PLAFON_INTERVAL for o, _ in sms):", "if False:")]),
    ("B plafon 6 ore doar pe trimise", B, AL, [("if any(o > acum - PLAFON_INTERVAL for o, _ in sms):",
                                                "if any(o > acum - PLAFON_INTERVAL for o, m in sms if m[\"stare\"] == \"trimis\"):")]),
    ("B plafon zi scos", B, AL, [(">= PLAFON_ZI: return False", ">= 99: return False")]),
    ("B plafon zi pe ziua UTC", B, AL, [("if sum(1 for o, _ in sms if tc.zi_ro(o) == tc.zi_ro(acum))", "if sum(1 for o, _ in sms if o.date() == acum.date())")]),
    ("B incident anuntat ignorat in decizie", B, AL, [("    if inc[\"anuntat\"] is not None:", "    if False:")]),
    ("B in_curs nereconciliat", B, AL, [("if m[\"stare\"] == \"in_curs\": m[\"stare\"], m[\"motiv\"]", "if False: m[\"stare\"], m[\"motiv\"]")]),
    ("B intentia scrisa dupa trimitere", B, AL, [("    tc.scrie_json_atomic(cale, s)                                     # intentia + incidentul",
                                                   "    pass                                     # intentia + incidentul")]),
    # --- B, runda 2 (Jakarinos r1): incidentul explicit, un SMS pe incident
    ("B pauza planificatorului deschide incident nou", B, AL,
     [("    if s[\"incident\"] is None:\n        s[\"incident\"] = {",
       "    if s[\"incident\"] is None or len(serie_cazuta(s[\"verificari\"])) == 1:\n        s[\"incident\"] = {")]),
    ("B trimis nu anunta incidentul", B, AL, [("    if stare == \"esuat\": s[\"incident\"][\"anuntat\"] = None",
                                               "    if stare in (\"esuat\", \"trimis\"): s[\"incident\"][\"anuntat\"] = None")]),
    ("B internetul revenit nu inchide incidentul", B, AL, [("        s[\"incident\"] = None\n        return \"inchis\"", "        return \"inchis\"")]),
    ("B curatarea sterge incidentul vechi", B, AL,
     [("    s[\"verificari\"] = s[\"verificari\"][-PASTRARE_VERIFICARI:]\n",
       "    s[\"verificari\"] = s[\"verificari\"][-PASTRARE_VERIFICARI:]\n    if s[\"incident\"] and tc.din_iso(s[\"incident\"][\"inceput\"]) < acum - PASTRARE_SMS: "
       "s[\"incident\"][\"anuntat\"] = None\n")]),
    ("B curatarea sterge randul anuntului", B, AL, [(" or m[\"cheie\"] == pastrat]", "]")]),
    # --- B, runda 2: destinatarul DOAR din antet, reverificarea inainte de apasare
    ("B destinatar dovedit oriunde pe ecran", B, AL, [("if not _dovedeste(v, tinta, eticheta): return",
                                                        "if not any(_dovedeste(_valoare(m), tinta, eticheta) for m in noduri): return")]),
    ("B grup acceptat", B, AL, [("for g in ID_GRUP): return \"conversatie_de_grup\", None", "for g in ID_GRUP): pass")]),
    ("B a doua citire neanalizata", B, AL, [("if not p2.ok: return Pregatire(False, f\"reverificare: {p2.motiv}\"), None", "pass")]),
    ("B amprenta necomparata", B, AL, [("if p2.amprenta != p.amprenta: return Pregatire(False, \"ecran_schimbat_inainte_de_apasare\"), None", "pass")]),
    ("B antet necomparat dupa apasare", B, AL, [("if motiv or antet[0] != antet_inainte: return \"necunoscut\", \"antet_schimbat_dupa_apasare\"", "pass")]),
    ("B 15 minute scos", B, AL, [("if acum - inceput < MIN_DURATA:", "if False:")]),
    ("B o singura verificare ajunge", B, AL, [("MIN_VERIFICARI = 3", "MIN_VERIFICARI = 1")]),
    ("B o tinta cazuta ajunge", B, AL, [("\"cazut\": not any(tinte)", "\"cazut\": not all(tinte)")]),
    ("B pauza dintre verificari ignorata", B, AL, [("if serie and tc.din_iso(serie[-1][\"ora\"]) - tc.din_iso(v[\"ora\"]) > PAS_MAX: break", "pass")]),
    ("B stare corupta = goala", B, AL, [("        raise StareCorupta(cale)", "        return stare_goala()")]),
    ("B config: orice numar", B, AL, [("if not isinstance(n, str) or not RE_E164.fullmatch(n): raise", "if not isinstance(n, str): raise")]),
    ("B config: chei in plus", B, AL, [("not set(o) <= {\"destinatar\", \"eticheta_ecran\"} or ", "")]),
    ("B fara --activ trimite", B, AL, [("    if not a.activ:\n        rand[\"stare\"]", "    if False:\n        rand[\"stare\"]")]),
    ("B ecran stins ignorat", B, AL, [("if st != [\"Awake\"]: return", "if False: return")]),
    ("B blocat inainte ignorat", B, AL, [("if inainte[0].get(\"package\") == PACHET_BLOCARE: return Pregatire(False, \"ecran_blocat\"), None", "pass")]),
    ("B aplicatie neverificata", B, AL, [("if pachet not in APLICATII_SMS: return Pregatire(False, \"aplicatie_neasteptata\")", "pass")]),
    ("B text din compunere neverificat", B, AL, [("if c.get(\"text\") != text: return Pregatire(False, \"text_diferit_in_compunere\")", "pass")]),
    ("B destinatar neverificat", B, AL, [("if not _dovedeste(v, tinta, eticheta): return", "if False: return")]),
    # --- B, runda 4: structura MASURATA pe telefonul real (Google Messages), cate un mutant pe fiecare poarta
    ("B r4: ConversationScreenUi necerut", B, AL, [("    ecr = _cu_id(noduri, RID_ECRAN)\n    if len(ecr) != 1: return \"ecran_neconversatie\", None\n",
                                                   "    ecr = _cu_id(noduri, RID_ECRAN) or [noduri[0]]\n")]),
    ("B r4: top_app_bar in afara ConversationScreenUi", B, AL, [("if len(bare) != 1 or not _sub(bare[0], ecr[0]):", "if len(bare) != 1:")]),
    ("B r4: id necunoscut in antet acceptat", B, AL, [("        if r: return \"antet_nod_necunoscut\", None", "        if r: continue")]),
    ("B r4: text / descriere in plus in antet acceptat", B, AL, [("        return \"antet_nod_necunoscut\", None                            # orice alt text",
                                                                 "        continue                            # orice alt text")]),
    ("B r4: numele in afara randului de titlu", B, AL, [("if t and not d and _sub(n, titlu): nume.append(n)", "if t and not d: nume.append(n)")]),
    ("B r4: descrierea numelui ignorata", B, AL, [("if t and not d and _sub(n, titlu): nume.append(n)", "if t and _sub(n, titlu): nume.append(n)")]),
    ("B r4: buton in randul de titlu", B, AL, [("if d and not t and not _sub(n, titlu) and norm_txt(d)", "if d and not t and norm_txt(d)")]),
    ("B r4: butoane dublate", B, AL, [("    if sorted(butoane) != sorted(BUTOANE_ANTET): return", "    if set(butoane) != set(BUTOANE_ANTET): return")]),
    ("B r5: buton lipsa acceptat", B, AL, [("    if sorted(butoane) != sorted(BUTOANE_ANTET): return", "    if len(butoane) != len(set(butoane)): return")]),
    ("B r5: descrierea containerului ignorata", B, AL, [("    if any(t.strip() for t in _texte(bara)): return", "    if False: return")]),
    ("B r4: monograma / titlu cu text", B, AL, [("            if t or d: return \"antet_nod_necunoscut\", None", "            pass")]),
    ("B r4: doua nume acceptate", B, AL, [("    if len(nume) != 1: return", "    if not nume: return")]),
    ("B r4: numele in afara benzii antetului", B, AL, [("if ln is None or not _cuprins(ln, la):", "if ln is None:")]),
    ("B r4: text peste antet, in afara containerului", B, AL, [("        if l is None or l[1] < la[3]: return \"antet_nod_necunoscut\", None", "        pass")]),
    ("B r4: „Catre” / conversatie noua acceptat", B, AL, [("in TEXTE_DESTINATARI for t in texte): return \"camp_destinatari\", None",
                                                         "in () for t in texte): return \"camp_destinatari\", None")]),
    ("B r4: chip / camp de destinatari acceptat", B, AL, [("for k in ID_DESTINATARI): return \"camp_destinatari\", None", "for k in ()): pass")]),
    ("B r4: compunere neunica", B, AL, [("    if len(campuri) != 1: return Pregatire(False, \"compunere_neunica\")\n", "")]),
    ("B r4: alt camp de text", B, AL, [("n is not c for n in noduri): return Pregatire(False, \"alt_camp_de_text\")", "n is not c for n in ()): pass")]),
    ("B r4: compunerea in lista / antet", B, AL, [("if lc is None or not _in_afara(c, noduri) or lc[1] < la[3]:", "if lc is None:")]),
    ("B r4: butonul vocal apasat", B, AL, [("for s in SEMNE_VOCAL):", "for s in ()):")]),
    ("B r4: vocal doar pe buton, nu pe copii", B, AL, [("for m in [b] + [n for n in noduri if _sub(n, b)]", "for m in [b]")]),
    ("B r4: butonul in lista / antet", B, AL, [("if not _in_afara(b, noduri) or lb[1] < la[3]: return", "if False: return")]),
    ("B r4: diacritice comparate brut", B, AL, [("if eticheta is not None and norm_txt(valoare) == norm_txt(eticheta)", "if eticheta is not None and valoare == eticheta")]),
    ("B r4: normalizare fara scoaterea diacriticelor", B, AL, [("if unicodedata.category(c) != \"Mn\"", "if True")]),
    ("B r4: id-uri cu prefix nerecunoscute", B, AL, [("    return r[len(P_GM) + 4:] if r.startswith(P_GM + \":id/\") else r", "    return r")]),
    ("B r4: alta aplicatie (structura nemasurata) acceptata", B, AL, [("APLICATII_SMS = (P_GM,)", "APLICATII_SMS = (P_GM, \"com.samsung.android.messaging\")")]),
    ("B alt numar pe ecran ignorat", B, AL, [("not in (None, tinta): return Pregatire(False, \"alt_numar_pe_ecran\")", "not in (None, tinta): pass")]),
    ("B buton Trimite neunic acceptat", B, AL, [("if len(butoane) != 1:", "if not butoane:")]),
    ("B dupa apasare: bula neverificata", B, AL, [("if bule != bule_inainte + 1: return \"necunoscut\", \"bula_noua_neconfirmata\"", "pass")]),
    ("B dupa apasare: semn de esec ignorat", B, AL, [("for e in TEXTE_ESEC): return \"necunoscut\"", "for e in ()): return \"necunoscut\"")]),
    ("B poarta: text liber in sms_body", B, AL, [("if m and m.group(2)[1:-1].replace(\"'\\\\''\", \"'\") in MESAJE.values(): return", "if m: return")]),
    ("B poarta: input oarecare", B, AL, [("        if RE_CMD_TAP.fullmatch(args[1]): return", "        if args[1].startswith(\"input \"): return")]),
    # --- C: curata_media.py (regula de stergere, 23.12.2026), cate un mutant pe fiecare poarta
    ("C termen: poze 31 de zile", C, CU, [("ZILE_MEDIA, ZILE_DOCUMENTE, ZILE_COS = 30, 90, 7", "ZILE_MEDIA, ZILE_DOCUMENTE, ZILE_COS = 31, 90, 7")]),
    ("C termen: documente 30 de zile", C, CU, [("ZILE_MEDIA, ZILE_DOCUMENTE, ZILE_COS = 30, 90, 7", "ZILE_MEDIA, ZILE_DOCUMENTE, ZILE_COS = 30, 30, 7")]),
    ("C termen: acelasi termen pe toate tipurile", C, CU, [("return (ZILE_DOCUMENTE if cat == \"documente\" else ZILE_MEDIA) * ZI", "return ZILE_MEDIA * ZI")]),
    ("C termen: extensie necunoscuta tratata ca poza", C, CU, [("return \"documente\"            # EXT_DOCUMENTE", "return \"poze\"            # EXT_DOCUMENTE")]),
    ("C termen: extensia cu majuscule nerecunoscuta", C, CU, [("ext = os.path.splitext(nume)[1][1:].lower()", "ext = os.path.splitext(nume)[1][1:]")]),
    ("C termen: expirat chiar la limita (>=)", C, CU, [("return acum_ts - ref_ts > termen(cat)", "return acum_ts - ref_ts >= termen(cat)")]),
    ("C varsta: data copierii din manifest ignorata", C, CU, [("        copiat = r.copiat_la.get(cheie_text(cale))", "        copiat = None")]),
    ("C varsta: restaurarea ignorata", C, CU, [("r.restaurari.get(cheie_rel(rel), st.st_mtime)", "st.st_mtime")]),
    ("C cos: 6 zile in loc de 7", C, CU, [("ZILE_MEDIA, ZILE_DOCUMENTE, ZILE_COS = 30, 90, 7", "ZILE_MEDIA, ZILE_DOCUMENTE, ZILE_COS = 30, 90, 6")]),
    ("C cos: sters in a 7-a zi (>=)", C, CU, [("return (azi - zi_intrare).days > ZILE_COS", "return (azi - zi_intrare).days >= ZILE_COS")]),
    ("C cos: stergere directa in loc de mutare", C, CU, [("            _redenumeste_handle(h, dest)\n", "            _sterge_handle(h)\n")]),
    ("C cos: zi in asteptare planificata la stergere", C, CU,
     [("if inreg is not None and not gata_de_sters(azi, zi_din_ts(inreg[0])):", "if False:"),
      ("        if not gata_de_sters(azi, x[\"zi_intrare\"]): raise Eroare(\"cos inca in asteptare\")", "        pass")]),
    ("C cos: coliziune suprascrisa", C, CU, [("        if os.path.lexists(dest): raise Eroare(\"exista deja la destinatie: nesuprascris\")", "        pass"),
                                             ("x = _Redenumire(0, None, len(b))", "x = _Redenumire(1, None, len(b))")]),
    # --- C, runda 2 (Jakarinos r1): varsta in cos = intrarea din jurnal (cale din cos + SHA-256), nu numele dosarului
    ("C r2 cos: varsta din numele dosarului (forma r1)", C, CU,
     [("if inreg is not None and not gata_de_sters(azi, zi_din_ts(inreg[0])):", "if not gata_de_sters(azi, zi):"),
      ("if inreg is None or inreg[1:] != (h, idf[:2]):", "if False:"),
      ("zi_din_ts(inreg[0])))", "zi))")]),
    ("C r2 cos: continutul din cos necomparat cu inregistrarea", C, CU, [("if inreg is None or inreg[1:] != (h, idf[:2]):", "if inreg is None or inreg[2] != idf[:2]:")]),
    ("C r2 cos: inregistrarile de intrare nescrise", C, CU, [("            for e in r.intrari_noi: _jurnal(r, dict(e, rand=\"intrare_cos\", ora=ora))\n", "")]),
    # --- C, runda 3 (Jakarinos r2): inregistrarea din cos e a UNUI fisier (volum + file id + SHA-256) si se inchide la stergere / restaurare
    ("C r3 cos: identitatea fisierului ignorata (doar cale + SHA)", C, CU,
     [("            if inreg is not None and inreg[2] != id_acum: inreg = None", "            pass"),
      ("if inreg is None or inreg[1:] != (h, idf[:2]):", "if inreg is None or inreg[1] != h:")]),
    ("C r3 cos: inregistrarea nu se inchide la stergere", C, CU,
     [("if rand in (\"stergere\", \"restaurare\") and o[\"stare\"] == \"gata\": _inchide_cos(r, o[\"cos\"])",
       "if rand == \"restaurare\" and o[\"stare\"] == \"gata\": _inchide_cos(r, o[\"cos\"])")]),
    ("C r3 cos: inregistrarea nu se inchide la restaurare", C, CU,
     [("if rand in (\"stergere\", \"restaurare\") and o[\"stare\"] == \"gata\": _inchide_cos(r, o[\"cos\"])",
       "if rand == \"stergere\" and o[\"stare\"] == \"gata\": _inchide_cos(r, o[\"cos\"])")]),    ("C radacini: argument liber pentru radacina", C, CU, [("    ap.add_argument(\"--confirma\")\n", "    ap.add_argument(\"--confirma\")\n    ap.add_argument(\"--radacina\")\n")]),
    ("C radacini: radacina legatura acceptata", C, CU, [("if e_legatura(c) or not os.path.isdir(c): raise Refuz", "if not os.path.isdir(c): raise Refuz")]),
    ("C radacini: .cos / jurnal / lacat ca legatura acceptate", C, CU, [("        if e_legatura(os.path.join(c, x)): raise Refuz(", "        if False: raise Refuz(")]),
    ("C restaurare: cale care nu e sub o zi a cosului", C, CU, [("except ValueError: raise Refuz(COD_ARGUMENTE, \"calea trebuie sa fie sub o zi a cosului (AAAA-LL-ZZ)\")",
                                                               "except ValueError: pass")]),
    ("C restaurare: suprascriere", C, CU, [("        if os.path.lexists(orig):\n            rez[\"erori\"] += 1; cm._afis({\"eroare\": \"exista deja la calea originala",
                                            "        if False:\n            rez[\"erori\"] += 1; cm._afis({\"eroare\": \"exista deja la calea originala"),
                                           ("        if os.path.lexists(dest): raise Eroare(\"exista deja la destinatie: nesuprascris\")", "        pass"),
                                           ("x = _Redenumire(0, None, len(b))", "x = _Redenumire(1, None, len(b))")]),
    ("C legaturi: parcurgerea urmeaza junction-urile", C, CU, [("            if e_legatura(e.path):\n", "            if False:\n")]),
    ("C legaturi: zi din cos ca junction urmata", C, CU, [("        if e_legatura(z.path):\n", "        if False:\n")]),
    ("C legaturi: nicio verificare a caii (nici pe cale, nici prin handle)", C, CU,
     [("        if e_legatura(cur): raise Eroare(\"legatura / junction pe cale: nimic atins\")", "        pass"),
      ("            if cheie_text(_cale_finala(h)) != cheie_text(os.path.join(r.real, rel)): raise Eroare(\"fisierul deschis nu e la calea reala din plan: nimic atins\")",
       "            pass")]),
    # --- C, runda 2 (Jakarinos r1): operatia prin handle-ul fisierului verificat (Windows)
    ("C r2 handle: identitatea necomparata", C, CU, [("            if _id_info(i) != id_asteptat: raise Schimbat()", "            pass")]),
    ("C r2 handle: identitatea fara file id", C, CU, [("        return (i.volum, (i.index_sus << 32) | i.index_jos, ", "        return (i.volum, 0, ")]),
    ("C r2 handle: calea reala a fisierului deschis necomparata", C, CU,
     [("            if cheie_text(_cale_finala(h)) != cheie_text(os.path.join(r.real, rel)): raise Eroare(\"fisierul deschis nu e la calea reala din plan: nimic atins\")",
       "            pass")]),
    ("C r2 handle: dosarele destinatiei neverificate", C, CU,
     [("                if a & FILE_ATTRIBUTE_REPARSE_POINT or not a & FILE_ATTRIBUTE_DIRECTORY: raise Eroare(\"destinatie prin legatura / junction: nimic mutat\")",
       "                pass"),
      ("                if cheie_text(_cale_finala(h)) != cheie_text(asteptat): raise Eroare(\"destinatie in afara radacinii reale: nimic mutat\")", "                pass")]),
    ("C r2 handle: stergere pe cale, nu prin handle", C, CU, [("        inainte()\n        _sterge_handle(h)", "        inainte()\n        os.unlink(cale)")]),
    ("C pastrare: marcajul PASTREAZA.txt ignorat", C, CU, [("    if marcat: return \"dosar_pastreaza\"", "    pass")]),
    ("C pastrare: marcajul cautat doar cu numele exact", C, CU, [("any(cheie_nume(e.name) == MARCAJ for e in intrari)", "any(e.name == MARCAJ for e in intrari)")]),
    ("C pastrare: marcajul din dosarul original ignorat la cos", C, CU, [("            if any(cheie_nume(n) == MARCAJ for n in os.listdir(cur)): return True",
                                                                        "            if False: return True")]),
    ("C pastrare: lista din radacina ignorata", C, CU, [("    if in_lista(r, rel): return \"lista_pastreaza\"", "    pass")]),
    ("C pastrare: lista pe prefix de text", C, CU, [("return any(k == p or k.startswith(p + os.sep) for k in chei_rel(r, rel) for p in r.lista)",
                                                    "return any(k.startswith(p) for k in chei_rel(r, rel) for p in r.lista)")]),
    # --- C, runda 3 (Jakarinos r2): pastreaza.txt / PASTREAZA.txt cu aceeasi normalizare ca folosite.txt (8.3 prin calea reala, punct final)
    ("C r3 pastrare: pastreaza.txt fara calea reala (8.3)", C, CU,
     [("    if not (os.path.isabs(rr) or rr in (\".\", \"..\") or rr.startswith(\"..\" + os.sep)): k.add(cheie_rel(rr))", "    pass")]),
    ("C r3 pastrare: numele marcajului fara punct / spatiu final scos", C, CU, [("    return _fara_final(n).casefold()", "    return n.casefold()")]),
    ("C pastrare: cale completa / .. acceptata in lista", C, CU,
     [("        if os.path.isabs(n) or os.path.splitdrive(n)[0] or n.startswith(os.sep) or n in (\".\", \"..\") or n.startswith(\"..\" + os.sep) \\",
       "        if False \\")]),
    ("C folosite: calea completa ignorata", C, CU, [("if fol is not None and any(k in fol[0] for c in cai for k in chei_cale(c)): return \"folosite\"",
                                                    "if False: return \"folosite\"")]),
    ("C folosite: SHA ignorat la mutare", C, CU, [("if fol is not None and h in fol[1]:\n            rez[\"protejate\"][\"folosite\"] += 1; continue",
                                                  "if False:\n            rez[\"protejate\"][\"folosite\"] += 1; continue")]),
    ("C folosite: SHA ignorat la stergerea din cos", C, CU, [("if fol is not None and h in fol[1]:\n                rez[\"protejate\"][\"folosite\"] += 1\n",
                                                             "if False:\n                rez[\"protejate\"][\"folosite\"] += 1\n")]),
    ("C folosite: lista ilizibila tratata ca lipsa", C, CU, [("    try: t = citeste_text(cale)\n    except FileNotFoundError: return None",
                                                             "    try: t = citeste_text(cale)\n    except (FileNotFoundError, ValueError, OSError): return None")]),
    ("C folosite: rand nevalid ignorat", C, CU, [("if f is None: raise ValueError(f\"lista de folosite: randul {i} nu e nici cale completa interpretabila, nici SHA-256\")",
                                                 "if f is None: continue")]),
    ("C r4 nume scurt cu spatii finale acceptat", C, CU, [("RE_SCURT.fullmatch(_fara_final(p))", "RE_SCURT.fullmatch(p)")]),
    ("C r4 folosite: nume scurt disparut acceptat", C, CU, [("        if scurt_nerezolvat(f): raise", "        if False: raise")]),
    ("C r4 pastreaza: nume scurt disparut acceptat", C, CU, [("        if scurt_nerezolvat(os.path.join(os.path.abspath(r.cale), n)):", "        if False:")]),
    # --- C, runda 2 (Jakarinos r1): forma completa a cailor
    ("C r2 cai: prefixul \\\\?\\ nescos", C, CU, [(r'''    elif s[:4] in ("\\\\?\\", "\\??\\"): s = s[4:]''', "    elif False: pass")]),
    ("C r2 cai: dispozitivele \\\\.\\ acceptate", C, CU, [(r'''    elif s[:4] == "\\\\.\\": return None''', "    elif False: pass")]),
    ("C r2 cai: majusculele comparate brut", C, CU, [("    return (f if f is not None else os.path.abspath(c)).casefold()", "    return f if f is not None else os.path.abspath(c)")]),
    ("C r2 cai: punctul / spatiul final pastrat", C, CU, [("    return p.rstrip(\" .\") if os.name == \"nt\" and p not in (\".\", \"..\") else p", "    return p")]),
    ("C r2 cai: fara calea reala (8.3, legaturi)", C, CU, [("    try: k.add(cheie_text(os.path.realpath(c)))", "    try: pass")]),
    ("C r2 cai: flux alternativ / caractere interzise acceptate", C, CU, [("    if RE_INTERZISE.search(rest) or \":\" in rest: return None", "    pass")]),
    # --- C, runda 2 (Jakarinos r1): data copierii nedovedita
    ("C r2 copiere: data crearii pe server ignorata", C, CU, [("ref = max(st.st_mtime, data_creare(st), ", "ref = max(st.st_mtime, ")]),
    ("C r2 copiere: randurile nevalide nu mai opresc mutarea", C, CU, [("        if copiat is None and r.manifest_nevalide:", "        if False:")]),
    # --- C, decizia 3 (owner): tot ce e sub <zi>\documente in copia telefonului = 90 de zile
    ("C r2 documente: dosarul documente al copiei ignorat", C, CU,
     [("    if r.copie and len(parti) >= 3 and _fara_final(parti[1]).casefold() == DOSAR_DOCUMENTE: return \"documente\"", "    pass")]),
    ("C r2 documente: regula aplicata in orice radacina", C, CU, [("    if r.copie and len(parti) >= 3", "    if len(parti) >= 3")]),
    ("C r2 documente: majusculele dosarului", C, CU, [("_fara_final(parti[1]).casefold() == DOSAR_DOCUMENTE", "parti[1] == DOSAR_DOCUMENTE")]),
    # --- C, runda 2 (Jakarinos r1): reluarea dupa intrerupere
    ("C r2 reluare: operatiile ramase nereconciliate", C, CU, [("        for o in r.deschise:", "        for o in ():")]),
    ("C r2 reluare: mutare terminata = neclar", C, CU, [("    if s == \"lipsa\" and d == \"acelasi\": return \"mutat\"", "    pass")]),
    ("C r2 reluare: sursa intacta = neclar", C, CU, [("    if s == \"acelasi\" and d != \"acelasi\": return \"nemutat\"", "    pass")]),
    ("C r2 reluare: stergerea neterminata = stearsa", C, CU, [("{\"lipsa\": \"sters\", \"acelasi\": \"nesters\"}", "{\"lipsa\": \"sters\", \"acelasi\": \"sters\"}")]),
    ("C r2 reluare: neclar reluat automat", C, CU, [("    if h in r.neclare.get(cheie_rel(rel_rad), ()):", "    if False:")]),
    ("C r2 reluare: fara reconciliere imediata dupa esec", C, CU, [("        if scris: inregistreaza_reconciliere(", "        if False: inregistreaza_reconciliere(")]),
    ("C r2 reluare: mutarea reconciliata fara varsta in cos", C, CU, [("    if rezultat == \"mutat\" and tip == \"mutare\": _intrare_cos(r, cos, ts, sha, idf)", "    pass")]),
    ("C plafon scos", C, CU, [("if n > PLAFON_FISIERE or o > PLAFON_OCTETI:", "if False:")]),
    ("C plafon: 500 refuzat (>=)", C, CU, [("if n > PLAFON_FISIERE or", "if n >= PLAFON_FISIERE or")]),
    ("C plafon pe octeti scos", C, CU, [("or o > PLAFON_OCTETI:", "or False:")]),
    ("C plafon doar pe treapta 1", C, CU, [("    for t in (1, 2):\n        p = [x for x in plan", "    for t in (1,):\n        p = [x for x in plan")]),
    ("C confirmare cu orice amprenta", C, CU, [("if a.confirma != amp:", "if not a.confirma:")]),
    ("C ceas in urma ignorat", C, CU, [("if ultime and acum_ts < max(ultime):", "if False:")]),
    ("C ceas sarit ignorat", C, CU, [("if ultime and acum_ts - max(ultime) > SALT_CEAS_MAX:", "if False:")]),
    ("C ceas: salt permis 60 de zile", C, CU, [("SALT_CEAS_MAX = 45 * ZI", "SALT_CEAS_MAX = 60 * ZI")]),
    ("C ceas: copiere din viitor ignorata", C, CU, [("if copieri and acum_ts < max(copieri):", "if False:")]),
    ("C ceas: zi de cos din viitor ignorata", C, CU, [("    if viitor:\n        ref.append", "    if False:\n        ref.append")]),
    ("C proba: --aplica implicit", C, CU, [("ap.add_argument(\"--aplica\", action=\"store_true\")", "ap.add_argument(\"--aplica\", action=\"store_true\", default=True)")]),
    ("C lacat scos", C, CU, [("            lacate(stiva, rads)\n", "            pass\n")]),
    ("C lacatul copierii ignorat", C, CU, [("            stiva.enter_context(tc.Lacat(os.path.join(r.cale, cm.LACAT)))", "            pass")]),
    ("C neatinse: fisierele din radacina", C, CU, [("if e_radacina and not rel: continue", "if False: continue")]),
    ("C neatinse: manifest / lacat / part in subdosare", C, CU, [("if n in NEATINSE or n.endswith(SUFIXE_NEATINSE): continue", "pass")]),
    ("C neatinse: numele ascunse", C, CU, [("            if e.name.startswith(\".\"):\n", "            if False:\n")]),
    ("C erori: eroare de operatie nenumarata", C, CU, [("rez[t][\"erori\"] += 1; rez[\"erori\"] += 1\n            cm._afis({\"eroare\": f\"{type(e).__name__}",
                                                       "pass\n            cm._afis({\"eroare\": f\"{type(e).__name__}")]),
    ("C jurnal: rand strain acceptat", C, CU, [("raise ValueError(f\"jurnalul are randul {i} nevalid\")", "continue")]),
]


def copie(tmp):
    tel = os.path.join(tmp, "scripts", "telefon")
    shutil.copytree(AICI, tel, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    os.makedirs(os.path.join(tmp, "scripts", "wa"))
    shutil.copy2(WA_JURNAL, os.path.join(tmp, "scripts", "wa", "wa_jurnal.py"))
    return tel


def suita(tel, fisier):
    p = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", "discover", "-s", tel, "-p", fisier],
                       cwd=tel, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=900)
    return p.returncode == 0, p.stdout.decode("utf-8", "replace")


def main():
    rau = 0
    with tempfile.TemporaryDirectory() as tmp:
        tel = copie(tmp)
        for f in (A, B, C):
            ok, out = suita(tel, f)
            print(f"martor {f}: {'trece' if ok else 'PICA'}", flush=True)
            if not ok: print(out[-3000:]); rau += 1
    for nume, test, fisier, inlocuiri in MUTANTI:
        with tempfile.TemporaryDirectory() as tmp:
            tel = copie(tmp)
            cale = os.path.join(tel, fisier)
            with open(cale, "rb") as h: src = h.read().decode("utf-8").replace("\r\n", "\n")   # checkout cu CRLF (autocrlf) -> aceleasi texte
            invalid = False
            for vechi, nou in inlocuiri:
                if src.count(vechi) != 1:
                    print(f"INVALID ({src.count(vechi)} aparitii): {nume} :: {vechi[:70]!r}", flush=True); invalid = True; break
                src = src.replace(vechi, nou)
            if invalid: rau += 1; continue
            with open(cale, "wb") as h: h.write(src.encode("utf-8"))
            ok, _ = suita(tel, test)
            print(f"{'SCAPAT' if ok else 'prins '}: {nume}", flush=True)
            if ok: rau += 1
    print(f"mutanti: {len(MUTANTI)}, probleme: {rau}")
    return 1 if rau else 0


if __name__ == "__main__":
    sys.exit(main())
