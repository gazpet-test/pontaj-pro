# Mutantii cozii WhatsApp: fiecare garda scoasa pe rand (pe o COPIE temporara a dosarului) trebuie sa faca suita sa pice.
#   python -X utf8 scripts/wa_coada/mutanti_wa_coada.py        -> cod 0 = martorul trece si toti mutantii sunt prinsi
# Fiecare mutant = o inlocuire de text care trebuie sa apara EXACT o data (altfel mutantul e invalid si runner-ul pica).
import os, sys, shutil, tempfile, subprocess

AICI = os.path.dirname(os.path.abspath(__file__))
FISIER = "wa_coada.py"
MUTANTI = [
    ("adauga fara garda de destinatar", 'if dest != cfg.owner: raise Refuz("REFUZ_DESTINATAR"', 'if False: raise Refuz("REFUZ_DESTINATAR"'),
    ("executor fara garda de destinatar pe rand", 'if r["destinatar"] != self.cfg.owner:\n                self._upd(r["id"], {"stare": "esuat", "rezultat": "REFUZ_DESTINATAR"}',
     'if False:\n                self._upd(r["id"], {"stare": "esuat", "rezultat": "REFUZ_DESTINATAR"}'),
    ("executor fara garda de text alterat", 'if sha(r["text"]) != r["text_sha"] or', 'if False and sha(r["text"]) != r["text_sha"] or'),
    ("absent fara acoperire", 'return "absent" if acoperit else "neconcludent"', 'return "absent"'),
    ("gasit si din mesajele owner-ului (citat)", 'if exp is not None and rx.search(rest[len(exp) + 1:]): gasit = True', 'if rx.search(rest): gasit = True'),
    ("gasit fara prag de timp (cod vechi)", 'if moment < prag: acoperit = True; continue', 'if moment < prag: acoperit = True'),
    ("retrimitere nelimitata", 'if r["retrimis"] == 0 and not expirat', 'if not expirat'),
    ("retrimitere si dupa expirare", 'if r["retrimis"] == 0 and not expirat and', 'if r["retrimis"] == 0 and'),
    ("semn rosu verificat ca oricare incert", 'if r["rezultat"] and _token(r["rezultat"], "ABORT_SEND_FAILED"):', 'if False:'),
    ("revendicat abandonat devine incert", '"revendicare_abandonata", exec_mort=exec_mort)', '"revendicare_abandonata", exec_mort=exec_mort) if False else self._upd(r["id"], {"stare": "incert", "pas": None, "executie_id": None, "termen_revendicare": None}, cond, par)'),
    ("unealta vie tratata ca moarta", 'if st == "viu" or (st == "necunoscut" and not foarte_vechi):', 'if False:'),
    ("SENT_OK fara codul de iesire", 'return ("trimis", False) if (rc == 0 and not uscat) else ("incert", False)', 'return ("trimis", False)'),
    ("cod necunoscut tratat ca esec inainte de Enter", '    return ("incert", False)\n\n\nRE_LINIE_CITITA', '    return ("inainte", False)\n\n\nRE_LINIE_CITITA'),
    ("tab ocupat numarat ca incercare", 'self._upd(r["id"], {**baza, "stare": "de_trimis"}, cond, par, "tab_ocupat", cod=tok)',
     'self._upd(r["id"], {**baza, "stare": "de_trimis", "incercari": r["incercari"] + 1}, cond, par, "tab_ocupat", cod=tok)'),
    ("expirate nemarcate", "WHERE stare = 'de_trimis' AND expira_la <= ?", "WHERE stare = 'de_trimis' AND 0 AND expira_la <= ?"),
    ("regula noptii stricata", "    h = ora_locala(dt).hour\n    return h >= 22 or h < 7", "    h = ora_locala(dt).hour\n    return False"),
    ("08:15 incert trimite rezerva pe WhatsApp", 'if st in ("in_curs", "incert"):', 'if False:'),
    ("anunt de doua ori pe zi", 'if ex is not None:\n            if ex["text_baza_sha"]', 'if False:\n            if ex["text_baza_sha"]'),
    ("lacat vechi neanuntat", 'if self.acum() - la > datetime.timedelta(minutes=self.cfg.lacat_max_minute): return "LACAT_VECHI"', 'pass'),
    ("mod uscat fara --dry-run", '(["--dry-run"] if self.cfg.mod == "uscat" else [])', '[]'),
]


def ruleaza_suita(dosar):
    p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(dosar, "test_wa_coada.py")], cwd=dosar, capture_output=True, timeout=900,
                       env={k: v for k, v in os.environ.items() if not k.startswith("WA_COADA_TEST")})
    return p.returncode


def copie(tinta):
    os.makedirs(tinta)
    for n in ("wa_coada.py", "wa_coada_sonda.py", "test_wa_coada.py"):
        shutil.copyfile(os.path.join(AICI, n), os.path.join(tinta, n))
    os.makedirs(os.path.join(os.path.dirname(tinta), "wa"), exist_ok=True)   # paritatea citeste ../wa/wa_jurnal.py
    shutil.copyfile(os.path.join(os.path.dirname(AICI), "wa", "wa_jurnal.py"), os.path.join(os.path.dirname(tinta), "wa", "wa_jurnal.py"))


def main():
    rad = tempfile.mkdtemp(prefix="mutanti_wa_coada_")
    try:
        m = os.path.join(rad, "martor", "wa_coada"); copie(m)
        if ruleaza_suita(m) != 0: print("MARTOR_PICA: suita nu trece pe codul nemodificat"); return 2
        print("martor: OK")
        scapati = 0
        for i, (nume, vechi, nou) in enumerate(MUTANTI):
            d = os.path.join(rad, f"m{i:02d}", "wa_coada"); copie(d)
            cale = os.path.join(d, FISIER)
            with open(cale, "rb") as f: src = f.read().decode("utf-8")
            if src.count(vechi) != 1: print(f"MUTANT_INVALID {i:02d} {nume}: textul apare de {src.count(vechi)} ori"); return 2
            with open(cale, "wb") as f: f.write(src.replace(vechi, nou).encode("utf-8"))
            rc = ruleaza_suita(d)
            print(f"{'PRINS ' if rc != 0 else 'SCAPAT'} {i:02d} {nume}")
            scapati += rc == 0
        print(f"MUTANTI: {len(MUTANTI) - scapati}/{len(MUTANTI)} prinsi")
        return 0 if scapati == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
