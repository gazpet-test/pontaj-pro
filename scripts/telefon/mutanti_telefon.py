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
    ("A coliziune: suprascriere", A, CM, [("        if os.path.exists(final):\n", "        if False:\n"),
                                          ("    if os.name == \"nt\": os.rename(src, dst)", "    if os.name == \"nt\": os.replace(src, dst)")]),
    ("A manifest: dedup scos", A, CM, [("if (c, marime, mtime) in chei: continue", "pass")]),
    ("A verificare: sha local necomparat", A, CM, [("if os.path.getsize(part) != f[\"marime\"] or sha_local(part) != sha_tel:",
                                                   "if os.path.getsize(part) != f[\"marime\"]:")]),
    ("A verificare: stat de dupa copiere scos", A, CM, [("if dupa != (f[\"marime\"], f[\"mtime\"]):", "if False:")]),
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
    ("B necunoscut retrimis", B, AL, [("if any(m[\"stare\"] in (\"necunoscut\", \"in_curs\") and o >= inceput for o, m in sms):", "if False:")]),
    ("B in_curs nereconciliat", B, AL, [("if m[\"stare\"] == \"in_curs\": m[\"stare\"], m[\"motiv\"]", "if False: m[\"stare\"], m[\"motiv\"]")]),
    ("B intentia scrisa dupa trimitere", B, AL, [("s[\"sms\"].append(rand); tc.scrie_json_atomic(cale, s)              # intentia",
                                                   "s[\"sms\"].append(rand)              # intentia")]),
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
    ("B text din compunere neverificat", B, AL, [("if [n.get(\"text\") for n in campuri].count(text) != 1: return Pregatire(False, \"text_diferit_in_compunere\")", "pass")]),
    ("B destinatar neverificat", B, AL, [("if not vazut: return Pregatire(False, \"destinatar_neconfirmat\")", "pass")]),
    ("B alt numar pe ecran ignorat", B, AL, [("if strain: return Pregatire(False, \"alt_numar_pe_ecran\")", "pass")]),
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
