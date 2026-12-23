# Mutanti pe portile scripturilor telefonului: fiecare mutant e aplicat pe o COPIE (dosar temporar cu scripts/telefon + scripts/wa/wa_jurnal.py; sursa din
# repo nu se atinge). Fiecare text inlocuit trebuie sa apara EXACT o data, iar suita indicata trebuie sa PICE (mutant prins). Martorii (fara mutatie) trec.
#   python -X utf8 scripts/telefon/mutanti_telefon.py        -> cod 0 = martorii trec si toti mutantii sunt prinsi
import os, sys, shutil, tempfile, subprocess

AICI = os.path.dirname(os.path.abspath(__file__))
WA_JURNAL = os.path.join(os.path.dirname(AICI), "wa", "wa_jurnal.py")
A, B = "test_copiaza_media.py", "test_alarma_sms.py"
CM, AL, TC = "copiaza_media.py", "alarma_sms.py", "telefon_comun.py"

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
    ("B r4: orice buton in antet", B, AL, [(" and norm_txt(d) in BUTOANE_ANTET: butoane.append", ": butoane.append")]),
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
        for f in (A, B):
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
