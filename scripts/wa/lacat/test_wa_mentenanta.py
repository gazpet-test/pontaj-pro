# Testele instalarii / revenirii sub garda de mentenanta (P1-3, P2-4), pe dosare TEMPORARE cu unelte false (nume unice, ca enumerarea reala a
# proceselor serverului sa nu se ciocneasca de uneltele adevarate). Fara WhatsApp, fara Edge.
#   python -X utf8 test_wa_mentenanta.py      -> iesire = numarul de esecuri
import os, sys, json, time, shutil, subprocess, tempfile, hashlib, uuid, glob

MOD = os.path.dirname(os.path.abspath(__file__)); PY = sys.executable
sys.path.insert(0, MOD); import wa_mentenanta as M, wa_lacat as WL
REZ = {"PASS": 0, "FAIL": 0}; ESUATE = []
N = "t" + uuid.uuid4().hex[:6]                                     # prefix unic al uneltelor false


def ok(nume, cond, detalii=""):
    if cond: REZ["PASS"] += 1; print("PASS", nume, flush=True)
    else: REZ["FAIL"] += 1; ESUATE.append(nume); print("FAIL", nume, ("   [" + str(detalii)[:800] + "]") if detalii else "", flush=True)


def h(b): return hashlib.sha256(b).hexdigest()


VECHI = {f"{N}_wa_send.py": b"import sys, time\ntime.sleep(float(sys.argv[1]) if len(sys.argv) > 1 else 0)\nprint('VECHI')\n",
         f"{N}_wa_comun.py": b"# vechi\nX = 1\n", f"{N}_poll_fire.sh": b"#!/bin/bash\necho vechi\n"}
NOI = {f"{N}_wa_send.py": b"import sys, time\ntime.sleep(float(sys.argv[1]) if len(sys.argv) > 1 else 0)\nprint('NOU')\n",
       f"{N}_wa_comun.py": b"# nou\nX = 2\n", f"{N}_poll_fire.sh": b"#!/bin/bash\necho nou\n", f"{N}_wa_lacat.py": b"# modul nou\nY = 1\n",
       f"{N}_wa_lacat_dosar.txt": b"C:\\x\n"}
ORDINE = [f"{N}_wa_lacat.py", f"{N}_wa_lacat_dosar.txt", f"{N}_wa_comun.py", f"{N}_wa_send.py", f"{N}_poll_fire.sh"]


class Caz:
    def __init__(self):
        self.T = tempfile.mkdtemp(prefix="wa_mnt_t_"); self.L = os.path.join(self.T, "live"); self.Nd = os.path.join(self.T, "nou")
        self.K = os.path.join(self.T, "lacat"); os.makedirs(self.L); os.makedirs(self.Nd); os.makedirs(self.K)
        for f, b in VECHI.items(): open(os.path.join(self.L, f), "wb").write(b)
        open(os.path.join(self.L, f"{N}_alta_unealta.py"), "wb").write(b"# neatinsa\n")
        for f, b in NOI.items(): open(os.path.join(self.Nd, f), "wb").write(b)
        open(os.path.join(self.T, "baza.sha256"), "w").write("".join(f"{h(b)}  {f}\n" for f, b in VECHI.items()))
        open(os.path.join(self.T, "nou.sha256"), "w").write("".join(f"{h(b)}  {f}\n" for f, b in NOI.items()))
        self.cfg = {"live": self.L, "nou": self.Nd, "lacat": self.K, "fisiere": ORDINE, "baza_sha256": os.path.join(self.T, "baza.sha256"),
                    "nou_sha256": os.path.join(self.T, "nou.sha256"), "nume_extra": []}
        os.environ["WA_LACAT_TAB_DIR"] = self.K

    def live(self):
        return {f: (h(open(os.path.join(self.L, f), "rb").read()) if os.path.exists(os.path.join(self.L, f)) else None) for f in ORDINE}

    def e_baza(self):
        v = self.live(); return all(v[f] == (h(VECHI[f]) if f in VECHI else None) for f in ORDINE)

    def e_nou(self):
        v = self.live(); return all(v[f] == h(NOI[f]) for f in ORDINE)

    def garda_libera(self):
        return not any(os.path.exists(os.path.join(self.K, x)) for x in ("wa_mentenanta.lock", "wa_tab_owner.lock", "wa_tab_asistent.lock"))

    def sterge(self): shutil.rmtree(self.T, ignore_errors=True)


def acceptate():
    """interpretoarele fara linie de comanda vizibila ale serverului (alt utilizator): in test le „accepta omul”, ca in pasul din raport"""
    g, nev = M.procese_wa(["nimic_de_cautat_" + uuid.uuid4().hex], ())
    return tuple(x["pid"] for x in nev)


def incearca(fn, *a, **kw):
    try: return "OK", fn(*a, **kw)
    except M.Refuz as e: return "REFUZ", str(e)
    except M.Blocat as e: return "BLOCAT", str(e)


ACC = acceptate()
print(f"(interpretoare nevazute pe server, acceptate in teste: {len(ACC)})", flush=True)

print("== I: enumerarea proceselor (verificata)", flush=True)
lst, canar = M.enumera()
ok("I0 enumerarea reala vede canarul si procesul curent (JSON UTF-8 valid)", any(x["ProcessId"] == os.getpid() for x in lst) and len(lst) > 20)
r = incearca(M.enumera, [PY, "-c", "import sys; sys.exit(1)"])
ok("I1 enumerare esuata (cod != 0) = REFUZ, nu „nimic gasit”", r[0] == "REFUZ" and "esuat" in r[1], r)
r = incearca(M.enumera, [PY, "-c", "print('[{\"ProcessId\": 4, \"Name\": \"System\", \"CommandLine\": null}]')"])
ok("I2 enumerare fara canar (iesire falsa / partiala) = REFUZ", r[0] == "REFUZ" and "canar" in r[1], r)
r = incearca(M.enumera, [PY, "-c", "import sys; sys.stdout.buffer.write(b'[{\"ProcessId\": 1, \"Name\": \"x\", \"CommandLine\": \"a\\x84b\"}]')"])
ok("I3 iesire in alta codare (ca PowerShell 5.1 implicit) = REFUZ", r[0] == "REFUZ" and ("codare" in r[1] or "JSON" in r[1]), r)
falsa = os.path.join(tempfile.mkdtemp(), "enum_nevazut.py")
open(falsa, "w").write("import subprocess, json, sys\nr = subprocess.run(['powershell','-NoProfile','-NonInteractive','-Command', sys.argv[1]], capture_output=True)\n"
                       "l = json.loads(r.stdout.decode('utf-8')); l.append({'ProcessId': 999998, 'ParentProcessId': 1, 'Name': 'python.exe', 'CommandLine': None})\n"
                       "sys.stdout.buffer.write(json.dumps(l).encode('utf-8'))\n")
g, nev = M.procese_wa(["x_" + N], ACC, [PY, falsa, M.PS_ENUM])
ok("I4 interpretor fara linie de comanda (nevazut) = raportat, nu ignorat", any(x["pid"] == 999998 for x in nev), nev)
g, nev = M.procese_wa(["x_" + N], ACC + (999998,), [PY, falsa, M.PS_ENUM])
ok("I5 acelasi interpretor acceptat explicit de om = nu mai blocheaza", not any(x["pid"] == 999998 for x in nev), nev)

goala = os.path.join(os.path.dirname(falsa), "enum_goala.py")
open(goala, "w").write("import subprocess, json, sys\nr = subprocess.run(['powershell','-NoProfile','-NonInteractive','-Command', sys.argv[1]], capture_output=True)\n"
                       "l = json.loads(r.stdout.decode('utf-8')); l += [{'ProcessId': 999997, 'ParentProcessId': 1, 'Name': 'python.exe', 'CommandLine': ''},"
                       " {'ProcessId': 999996, 'ParentProcessId': 1, 'Name': 'bash.exe', 'CommandLine': '   '}]\nsys.stdout.buffer.write(json.dumps(l).encode('utf-8'))\n")
g, nev = M.procese_wa(["x_" + N], ACC, [PY, goala, M.PS_ENUM])
ok("I6 interpretor cu linie de comanda GOALA / doar spatii = nevazut (nu „nimic de cautat”)", {999997, 999996} <= {x["pid"] for x in nev}, nev)

print("== N: instalarea sub garda (P1-3)", flush=True)
c = Caz()
r = incearca(M.instaleaza, c.cfg, ACC)
bak = r[1] if r[0] == "OK" else None
man = json.load(open(os.path.join(bak, "manifest.json"))) if bak else {}
ok("N1 instalare normala: live = copiile noi, manifest complet, garda eliberata", r[0] == "OK" and c.e_nou() and c.garda_libera()
   and sorted(man.get("fisiere", {})) == sorted(ORDINE) and all(man["fisiere"][f]["original"] == (h(VECHI[f]) if f in VECHI else None) for f in ORDINE), r)
ok("N1b unealta neinclusa ramane neatinsa", open(os.path.join(c.L, f"{N}_alta_unealta.py"), "rb").read() == b"# neatinsa\n")
r2 = incearca(M.instaleaza, c.cfg, ACC)
ok("N2 a doua instalare: REFUZ (live nu mai e baza), nimic atins", r2[0] == "REFUZ" and c.e_nou() and c.garda_libera(), r2)
c.sterge()

c = Caz()
p = subprocess.Popen([PY, os.path.join(c.L, f"{N}_wa_send.py"), "60"]); time.sleep(1.0)
r = incearca(M.instaleaza, c.cfg, ACC); p.kill(); p.wait()
ok("N3 unealta veche pornita INAINTE de instalare (inca ruleaza): REFUZ, live revenit exact la baza, garda eliberata", r[0] == "REFUZ" and "gasite" in r[1] and c.e_baza() and c.garda_libera(), r)
c.sterge()

c = Caz()
lansari = []
def lanseaza():   # o lansare a versiunii vechi DUPA mutare: nu mai gaseste fisierul -> nu poate rula fara lacat langa una noua
    q = subprocess.run([PY, os.path.join(c.L, f"{N}_wa_send.py"), "0"], capture_output=True, text=True); lansari.append((q.returncode, q.stdout))
M._HOOKS["dupa_mutari"] = lanseaza
r = incearca(M.instaleaza, c.cfg, ACC); M._HOOKS.clear()
ok("N4 lansare a versiunii vechi in timpul inlocuirii: esueaza (fisier lipsa), nu ruleaza cod vechi; instalarea continua corect", r[0] == "OK" and lansari and lansari[0][0] != 0 and "VECHI" not in lansari[0][1] and c.e_nou(), (r, lansari))
c.sterge()

c = Caz()
r = incearca(M.instaleaza, c.cfg, ACC, [PY, "-c", "import sys; sys.exit(3)"])
ok("N5 enumerarea esueaza: REFUZ, live revenit la baza, garda eliberata", r[0] == "REFUZ" and "enumerarea" in r[1] and c.e_baza() and c.garda_libera(), r)
r = incearca(M.instaleaza, c.cfg, (), [PY, falsa, M.PS_ENUM])
ok("N6 interpretor nevazut neacceptat: REFUZ cu lista pentru om, live la baza", r[0] == "REFUZ" and "999998" in r[1] and c.e_baza() and c.garda_libera(), r[1][:300])
c.sterge()

c = Caz()
pa = subprocess.Popen([PY, "-X", "utf8", "-c", "import os,sys,time; sys.path.insert(0, sys.argv[1]); import wa_lacat; wa_lacat.ia('unealta', cont='asistent'); print('L', flush=True); time.sleep(30)", MOD],
                      env=dict(os.environ, WA_LACAT_TAB_DIR=c.K, WA_TERMEN_INTERN="0"), stdout=subprocess.PIPE, text=True)
pa.stdout.readline()
r = incearca(M.instaleaza, c.cfg, ACC); pa.kill(); pa.wait()
ok("N7 tab-ul ocupat de o unealta noua / colector: REFUZ inainte de orice mutare, live la baza", r[0] == "REFUZ" and "ocupat" in r[1] and c.e_baza(), r)
for x in glob.glob(os.path.join(c.K, "*.lock")): os.unlink(x)
open(os.path.join(c.K, "wa_mentenanta.lock"), "w").write("{}")
r = incearca(M.instaleaza, c.cfg, ACC)
ok("N8 alta mentenanta in curs / ramasa (marcaj): REFUZ, nimic atins", r[0] == "REFUZ" and "wa_mentenanta.lock" in r[1] and c.e_baza(), r)
os.unlink(os.path.join(c.K, "wa_mentenanta.lock"))
open(os.path.join(c.L, f"{N}_wa_comun.py"), "ab").write(b"# schimbat\n")
r = incearca(M.instaleaza, c.cfg, ACC)
ok("N9 live schimbat fata de baza: REFUZ inainte de garda", r[0] == "REFUZ" and "baza" in r[1] and c.garda_libera(), r)
c.sterge()

c = Caz()
def pica(): raise OSError("disc plin (simulat)")
M._HOOKS[f"dupa_punere_{N}_wa_comun.py"] = pica
r = incearca(M.instaleaza, c.cfg, ACC); M._HOOKS.clear()
st = json.load(open(glob.glob(os.path.join(c.L, ".bak_lacat_*", "stare.json"))[0]))
ok("N10 esec la jumatatea punerii: revenire automata, live EXACT la baza, garda eliberata, stare.json = revenit_automat",
   r[0] == "REFUZ" and c.e_baza() and c.garda_libera() and st.get("faza") == "revenit_automat", (r, st))
c.sterge()

c = Caz()
amestec = []
def pica2(): raise OSError("rename blocat (simulat)")
def verifica_amestec():   # invariant: in nicio clipa vechi SI noi impreuna
    v = c.live(); vechi = any(v[f] == h(VECHI[f]) for f in VECHI if v[f]); noi = any(v[f] == h(NOI[f]) for f in ORDINE if v[f])
    amestec.append(vechi and noi)
M._HOOKS[f"dupa_punere_{N}_wa_send.py"] = pica; M._HOOKS["revenire_dupa_scoatere_noi"] = lambda: (verifica_amestec(), pica2())
r = incearca(M.instaleaza, c.cfg, ACC); M._HOOKS.clear()
st = json.load(open(glob.glob(os.path.join(c.L, ".bak_lacat_*", "stare.json"))[0]))
v = c.live()
ok("N11 esec si al revenirii: STARE_BLOCATA, garda RAMANE (marcaj + ambele lacate), niciun fisier live vechi langa unul nou",
   r[0] == "BLOCAT" and not c.garda_libera() and os.path.exists(os.path.join(c.K, "wa_tab_owner.lock")) and os.path.exists(os.path.join(c.K, "wa_tab_asistent.lock"))
   and st.get("faza") == "STARE_BLOCATA" and not any(amestec) and all(x is None for x in v.values()), (r, st, v, amestec))
pu = subprocess.run([PY, "-X", "utf8", "-c", "import os,sys; sys.path.insert(0, sys.argv[1]); import wa_lacat; wa_lacat.ia('unealta', cont='asistent'); print('LUAT')", MOD],
                    env=dict(os.environ, WA_LACAT_TAB_DIR=c.K, WA_TERMEN_INTERN="0", WA_LACAT_ASTEPTARE="1"), capture_output=True, text=True)
ok("N12 in STARE_BLOCATA o unealta noua NU ia tab-ul (garda tinuta)", pu.returncode == 4 and "ABORT_TAB_OCUPAT" in pu.stdout and "mentenanta" in pu.stdout, pu.stdout)
c.sterge()

# N14-N19 (Jakarinos r4 P2): calea manuala dupa STARE_BLOCATA — `recupereaza`. Starea N11 e produsa de un PROCES separat care iese (instalatorul
# mort lasa garda), apoi omul ruleaza comanda.
BLOCHEAZA = """import os, sys, json; sys.path.insert(0, sys.argv[1]); import wa_mentenanta as M
cfg = json.load(open(sys.argv[2])); acc = tuple(json.load(open(sys.argv[3]))); N = sys.argv[4]
def pica(): raise OSError("disc plin (simulat)")
def pica2(): raise OSError("rename blocat (simulat)")
M._HOOKS["dupa_punere_" + N + "_wa_send.py"] = pica; M._HOOKS["revenire_dupa_scoatere_noi"] = pica2
try: M.instaleaza(cfg, acc); print("INSTALAT")
except M.Blocat as e: print("BLOCAT", str(e)[:200])
except M.Refuz as e: print("REFUZ", str(e)[:200])
"""
def blocata():
    c = Caz(); fc = os.path.join(c.T, "cfg.json"); fa = os.path.join(c.T, "acc.json"); fb = os.path.join(c.T, "blocheaza.py")
    json.dump(c.cfg, open(fc, "w")); json.dump(list(ACC), open(fa, "w")); open(fb, "w", encoding="utf-8").write(BLOCHEAZA)
    r = subprocess.run([PY, "-X", "utf8", fb, MOD, fc, fa, N], capture_output=True, text=True, encoding="utf-8", env=dict(os.environ, WA_LACAT_TAB_DIR=c.K))
    bak = glob.glob(os.path.join(c.L, ".bak_lacat_*"))[0]
    return c, bak, r.stdout
def garda_octeti(c): return {x: WL.citeste_octeti(os.path.join(c.K, x)) for x in ("wa_mentenanta.lock", "wa_tab_owner.lock", "wa_tab_asistent.lock")}

c, bak, o = blocata(); g0 = garda_octeti(c)
ok("N14a instalator mort in STARE_BLOCATA: garda ramasa (3 fisiere), live gol", o.startswith("BLOCAT") and all(g0.values()) and all(x is None for x in c.live().values()), (o, g0))
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
jr = glob.glob(os.path.join(bak, "recuperare_*.json")); st = json.load(open(os.path.join(bak, "stare.json")))
ok("N14 recupereaza: live EXACT la baza, garda eliberata, jurnal recuperare_*.json, stare = recuperat_original",
   rr[0] == "OK" and rr[1][0] == "original" and c.e_baza() and c.garda_libera() and jr and st.get("faza") == "recuperat_original"
   and not os.path.exists(os.path.join(c.K, "wa_mentenanta_recuperare.lock")), (rr, c.live(), st))
pu = subprocess.run([PY, "-X", "utf8", "-c", "import os,sys; sys.path.insert(0, sys.argv[1]); import wa_lacat; wa_lacat.ia('unealta', cont='asistent'); print('LUAT')", MOD],
                    env=dict(os.environ, WA_LACAT_TAB_DIR=c.K, WA_TERMEN_INTERN="0", WA_LACAT_ASTEPTARE="1"), capture_output=True, text=True)
ok("N14b dupa recuperare o unealta ia din nou tab-ul", pu.returncode == 0 and "LUAT" in pu.stdout, (pu.returncode, pu.stdout))
rr = incearca(M.instaleaza, c.cfg, ACC)
ok("N14c dupa recuperare instalarea se poate relua (baza verificata)", rr[0] == "OK" and c.e_nou() and c.garda_libera(), rr)
c.sterge()

c, bak, o = blocata(); g0 = garda_octeti(c); inainte = c.live()
mp = os.path.join(bak, "manifest.json"); man = json.load(open(mp)); man["fisiere"][f"{N}_wa_comun.py"]["original"] = "0" * 64; json.dump(man, open(mp, "w"))
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
ok("N15 manifest modificat (sha256 al unui original): REFUZ inainte de orice scriere, garda si live neatinse",
   rr[0] == "REFUZ" and "manifest" in rr[1] and garda_octeti(c) == g0 and c.live() == inainte, rr)
c.sterge()

c, bak, o = blocata(); g0 = garda_octeti(c)
open(os.path.join(c.L, f"{N}_wa_comun.py"), "wb").write(b"# strain\n")
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
ok("N16 fisier live cu continut necunoscut: REFUZ, garda neatinsa, fisierul strain neatins",
   rr[0] == "REFUZ" and "necunoscut" in rr[1] and garda_octeti(c) == g0 and open(os.path.join(c.L, f"{N}_wa_comun.py"), "rb").read() == b"# strain\n", rr)
c.sterge()

c, bak, o = blocata(); g0 = garda_octeti(c); inainte = c.live()
open(os.path.join(c.L, f"{N}_wa_send.py"), "wb").write(VECHI[f"{N}_wa_send.py"])
p = subprocess.Popen([PY, os.path.join(c.L, f"{N}_wa_send.py"), "60"]); time.sleep(1.0); os.unlink(os.path.join(c.L, f"{N}_wa_send.py"))
rr = incearca(M.recupereaza, c.cfg, bak, ACC); p.kill(); p.wait()
ok("N17 proces WhatsApp in curs: REFUZ, garda neatinsa, live neschimbat", rr[0] == "REFUZ" and "gasite" in rr[1] and garda_octeti(c) == g0 and c.live() == inainte, rr)
c.sterge()

c = Caz()
M._HOOKS[f"dupa_punere_{N}_wa_send.py"] = pica; M._HOOKS["revenire_dupa_scoatere_noi"] = pica2
r = incearca(M.instaleaza, c.cfg, ACC); M._HOOKS.clear(); bak = glob.glob(os.path.join(c.L, ".bak_lacat_*"))[0]; g0 = garda_octeti(c)
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
ok("N18 titularul garzii inca VIU (acest proces; mentenanta posibil in curs): REFUZ, garda neatinsa", r[0] == "BLOCAT" and rr[0] == "REFUZ" and ("e viu" in rr[1] or "e necunoscut" in rr[1]) and "nu se recupereaza" in rr[1] and garda_octeti(c) == g0, (r, rr))
c.sterge()

c, bak, o = blocata(); g0 = garda_octeti(c)
gx = os.path.join(c.K, "wa_tab_owner.lock"); WL.sterge_daca_identic(gx, g0["wa_tab_owner.lock"])
open(gx, "wb").write(json.dumps({"pid": 999999, "la": WL._iso_acum(), "unealta": "mentenanta:alta", "token": "x" * 32}).encode())
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
ok("N19 garda amestecata (un lacat al altei mentenante): REFUZ, nimic eliberat", rr[0] == "REFUZ" and "alte" in rr[1] and WL.citeste_octeti(os.path.join(c.K, "wa_mentenanta.lock")) == g0["wa_mentenanta.lock"], rr)
c.sterge()

# N20-N22 (Jakarinos r5): lacatul de recuperare luat INAINTEA citirilor; eliberarea garzii intrerupta se poate relua; lacatul unei recuperari moarte
c, bak, o = blocata(); rez_b = []
def b_concurent():
    r = subprocess.run([PY, "-X", "utf8", os.path.join(MOD, "wa_mentenanta.py"), "recupereaza", "--config", os.path.join(c.T, "cfg.json"), "--backup", bak, "--da",
                        "--accepta-nevazute", ",".join(str(x) for x in ACC)], capture_output=True, text=True, encoding="utf-8", env=dict(os.environ, WA_LACAT_TAB_DIR=c.K))
    rez_b.append((r.returncode, r.stdout)); rez_b.append(c.live()); rez_b.append(garda_octeti(c))
g0 = garda_octeti(c); inainte = c.live()
M._HOOKS["recupereaza_lacat_luat"] = b_concurent
rr = incearca(M.recupereaza, c.cfg, bak, ACC); M._HOOKS.clear()
ok("N20 a doua recuperare cat prima tine lacatul (inaintea citirilor): REFUZ, nimic schimbat de ea; prima termina corect",
   rez_b and rez_b[0][0] == M.COD_REFUZ and "alta recuperare" in rez_b[0][1] and rez_b[1] == inainte and rez_b[2] == g0
   and rr[0] == "OK" and c.e_baza() and c.garda_libera(), (rez_b, rr))
c.sterge()

c, bak, o = blocata()
def crash(): raise KeyboardInterrupt
M._HOOKS["recupereaza_garda_wa_tab_owner.lock"] = crash
rr = incearca(M.recupereaza, c.cfg, bak, ACC); M._HOOKS.clear()
partial = (os.path.exists(os.path.join(c.K, "wa_mentenanta.lock")), os.path.exists(os.path.join(c.K, "wa_tab_owner.lock")), os.path.exists(os.path.join(c.K, "wa_tab_asistent.lock")))
ok("N21a intrerupere intre eliberarile garzii: BLOCAT, marcajul RAMANE (lacatele de tab deja scoase), live la baza",
   rr[0] == "BLOCAT" and partial == (True, False, False) and c.e_baza(), (rr, partial))
pu = subprocess.run([PY, "-X", "utf8", "-c", "import os,sys; sys.path.insert(0, sys.argv[1]); import wa_lacat; wa_lacat.ia('unealta', cont='asistent'); print('LUAT')", MOD],
                    env=dict(os.environ, WA_LACAT_TAB_DIR=c.K, WA_TERMEN_INTERN="0", WA_LACAT_ASTEPTARE="1"), capture_output=True, text=True)
ok("N21b cu marcajul ramas, nicio unealta nu ia tab-ul (desi lacatul de tab lipseste)", pu.returncode == 4 and "LUAT" not in pu.stdout, pu.stdout)
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
ok("N21 reluarea recuperarii: OK, garda eliberata, live la baza", rr[0] == "OK" and c.garda_libera() and c.e_baza(), rr)
c.sterge()

c, bak, o = blocata()
mort = subprocess.Popen([PY, "-c", "pass"]); mort.wait()
open(os.path.join(c.K, "wa_mentenanta_recuperare.lock"), "wb").write(json.dumps({"pid": mort.pid, "la": WL._iso_acum(), "unealta": "mentenanta:recuperare", "token": "y" * 32}).encode())
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
ok("N22 lacatul unei recuperari moarte (titular dovedit mort): spart prin CAS, recuperarea merge", rr[0] == "OK" and c.e_baza() and c.garda_libera()
   and not os.path.exists(os.path.join(c.K, "wa_mentenanta_recuperare.lock")), rr)
c.sterge()

c, bak, o = blocata(); g0 = garda_octeti(c); inainte = c.live()
viu = subprocess.Popen([PY, "-c", "import time; time.sleep(60)"]); time.sleep(0.5)
open(os.path.join(c.K, "wa_mentenanta_recuperare.lock"), "wb").write(json.dumps({"pid": viu.pid, "la": WL._iso_acum(), "unealta": "mentenanta:recuperare", "token": "z" * 32,
                                                                                 "proc_creat": WL._proces(viu.pid)[1]}).encode())
rr = incearca(M.recupereaza, c.cfg, bak, ACC); viu.kill(); viu.wait()
ok("N22b lacatul unei recuperari VII: REFUZ, nimic schimbat", rr[0] == "REFUZ" and "alta recuperare" in rr[1] and garda_octeti(c) == g0 and c.live() == inainte, rr)
c.sterge()

# N23 (Jakarinos r6): unealta a verificat marcajul (lipsa) si e oprita INAINTE sa-si creeze lacatul de tab; intre timp o mentenanta isi pune
# marcajul si moare inainte sa ia acel lacat de tab (simulat: instalarea blocata, apoi lacatul owner scos = nu apucase sa-l ia). Unealta isi
# reia executia: creeaza lacatul, reverifica marcajul, se RETRAGE (tab-ul neatins). Recuperarea apoi reuseste.
UNEALTA_PAUZA = """import os, sys, time; sys.path.insert(0, sys.argv[1]); import wa_lacat
semnal = sys.argv[2]; st = {"o_data": True}
def pauza():
    if not st["o_data"]: return
    st["o_data"] = False; print("PAUZA", flush=True)
    while not os.path.exists(semnal): time.sleep(0.05)
wa_lacat._HOOKS["inainte_de_creare"] = pauza
wa_lacat.ia("unealta", cont="owner"); print("LUAT", flush=True)
"""
c = Caz(); fu = os.path.join(c.T, "unealta_pauza.py"); open(fu, "w", encoding="utf-8").write(UNEALTA_PAUZA); semnal = os.path.join(c.T, "continua")
pu = subprocess.Popen([PY, "-X", "utf8", fu, MOD, semnal], env=dict(os.environ, WA_LACAT_TAB_DIR=c.K, WA_TERMEN_INTERN="0", WA_LACAT_ASTEPTARE="3"),
                      stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
prima = pu.stdout.readline().strip()
fc = os.path.join(c.T, "cfg.json"); fa = os.path.join(c.T, "acc.json"); fb = os.path.join(c.T, "blocheaza.py")
json.dump(c.cfg, open(fc, "w")); json.dump(list(ACC) + [pu.pid], open(fa, "w")); open(fb, "w", encoding="utf-8").write(BLOCHEAZA)
r = subprocess.run([PY, "-X", "utf8", fb, MOD, fc, fa, N], capture_output=True, text=True, encoding="utf-8", env=dict(os.environ, WA_LACAT_TAB_DIR=c.K))
bak = glob.glob(os.path.join(c.L, ".bak_lacat_*"))[0]
lo = os.path.join(c.K, "wa_tab_owner.lock"); WL.sterge_daca_identic(lo, WL.citeste_octeti(lo))   # mentenanta moarta INAINTE de lacatul owner
open(semnal, "w").close(); out, err = pu.communicate(timeout=60)
ok("N23a unealta oprita intre verificarea marcajului si creare: dupa reluare se retrage (cod 4, fara LUAT), lacatul owner NU ramane al ei",
   prima == "PAUZA" and r.stdout.startswith("BLOCAT") and pu.returncode == 4 and "LUAT" not in out and WL.citeste_octeti(lo) is None, (prima, r.stdout[:200], pu.returncode, out, err[-300:]))
rr = incearca(M.recupereaza, c.cfg, bak, ACC)
ok("N23 recuperarea dupa aceasta intercalare: OK, live la baza, garda eliberata", rr[0] == "OK" and c.e_baza() and c.garda_libera(), rr)
c.sterge()

c = Caz()
def ctrlc(): raise KeyboardInterrupt
M._HOOKS[f"dupa_mutare_{N}_wa_send.py"] = ctrlc
r = incearca(M.instaleaza, c.cfg, ACC); M._HOOKS.clear()
ok("N13 Ctrl+C in timpul mutarii: revenire automata, live la baza, garda eliberata", r[0] == "REFUZ" and c.e_baza() and c.garda_libera(), r)
c.sterge()

print("== R: revenirea cu manifest (P2-4)", flush=True)
c = Caz()
r = incearca(M.instaleaza, c.cfg, ACC); bak = r[1]
rr = incearca(M.revino, c.cfg, bak, ACC)
ok("R1 revenire dupa instalare: live EXACT la baza (fisierele noi scoase), garda eliberata", rr[0] == "OK" and c.e_baza() and c.garda_libera(), rr)
rr = incearca(M.revino, c.cfg, bak, ACC)
ok("R2 a doua revenire: REFUZ (live nu mai e versiunea instalata), nimic atins", rr[0] == "REFUZ" and c.e_baza(), rr)
c.sterge()

for nume, strica, astept in (("R3 backup corupt (sha256)", lambda c, b: open(os.path.join(b, f"{N}_wa_send.py"), "ab").write(b"#x"), "corupt"),
                             ("R4 backup incomplet (lipseste un original)", lambda c, b: os.unlink(os.path.join(b, f"{N}_wa_comun.py")), "incomplet"),
                             ("R5 live modificat dupa instalare", lambda c, b: open(os.path.join(c.L, f"{N}_wa_send.py"), "ab").write(b"#y"), "modificat"),
                             ("R6 manifest lipsa", lambda c, b: os.unlink(os.path.join(b, "manifest.json")), "manifest"),
                             ("R7 instalare necompleta (stare.json)", lambda c, b: M._stare(b, faza="punere_noi", complet=False), "complete")):
    c = Caz(); r = incearca(M.instaleaza, c.cfg, ACC); bak = r[1]; strica(c, bak)
    inainte = c.live(); rr = incearca(M.revino, c.cfg, bak, ACC)
    ok(f"{nume}: REFUZ inainte de orice scriere, live neschimbat", rr[0] == "REFUZ" and astept in rr[1] and c.live() == inainte and c.garda_libera(), rr)
    c.sterge()

c = Caz(); r = incearca(M.instaleaza, c.cfg, ACC); bak = r[1]
p = subprocess.Popen([PY, os.path.join(c.L, f"{N}_wa_send.py"), "60"]); time.sleep(1.0)
rr = incearca(M.revino, c.cfg, bak, ACC); p.kill(); p.wait()
ok("R8 unealta pornita in timpul revenirii: REFUZ, live ramas EXACT la versiunea instalata, garda eliberata", rr[0] == "REFUZ" and "gasite" in rr[1] and c.e_nou() and c.garda_libera(), rr)
rr = incearca(M.revino, c.cfg, bak, ACC, [PY, "-c", "import sys; sys.exit(1)"])
ok("R9 enumerare esuata la revenire: REFUZ, live la versiunea instalata", rr[0] == "REFUZ" and c.e_nou() and c.garda_libera(), rr)
c.sterge()

# R10 (Jakarinos r2 P1-3): revenirea a republicat originalele, o unealta VECHE porneste, apoi revenirea pica -> NU se republica versiunea
# instalata langa ea: STARE_BLOCATA, garda ramane, fisierele lipsesc
c = Caz(); r = incearca(M.instaleaza, c.cfg, ACC); bak = r[1]; vechi = []
def porneste_vechi(): vechi.append(subprocess.Popen([PY, os.path.join(c.L, f"{N}_wa_send.py"), "60"])); time.sleep(1.0)
M._HOOKS[f"revino_dupa_punere_{N}_wa_send.py"] = lambda: (porneste_vechi(), pica())
rr = incearca(M.revino, c.cfg, bak, ACC); M._HOOKS.clear()
v = c.live()
ok("R10 unealta veche pornita cat originalele erau publicate + revenire esuata: STARE_BLOCATA, versiunea instalata NU e republicata, garda ramane",
   rr[0] == "BLOCAT" and all(v[f] is None or v[f] != h(NOI[f]) for f in ORDINE) and not c.garda_libera() and "gasite" in rr[1], (rr, v))
for p in vechi: p.kill(); p.wait()
c.sterge()
c = Caz(); r = incearca(M.instaleaza, c.cfg, ACC); bak = r[1]
M._HOOKS[f"revino_dupa_punere_{N}_wa_send.py"] = pica
rr = incearca(M.revino, c.cfg, bak, ACC); M._HOOKS.clear()
ok("R11 revenire esuata dupa publicarea originalelor, niciun proces pornit: enumerare verificata, apoi live inapoi la versiunea instalata, garda eliberata",
   rr[0] == "REFUZ" and c.e_nou() and c.garda_libera(), rr)
c.sterge()
c = Caz(); r = incearca(M.instaleaza, c.cfg, ACC); bak = r[1]
mp = os.path.join(bak, "manifest.json"); man = json.load(open(mp)); man["ordine"].remove(f"{N}_wa_send.py"); del man["fisiere"][f"{N}_wa_send.py"]
json.dump(man, open(mp, "w")); inainte = c.live()
rr = incearca(M.revino, c.cfg, bak, ACC)
ok("R12 manifest coerent intern dar fara o intrare din inventarul aprobat: REFUZ inainte de orice scriere", rr[0] == "REFUZ" and "inventarul aprobat" in rr[1] and c.live() == inainte and c.garda_libera(), rr)
c.sterge()

print(f"== REZULTAT: {REZ['PASS']} PASS, {REZ['FAIL']} FAIL" + (f"  esuate: {ESUATE}" if ESUATE else ""), flush=True)
sys.exit(REZ["FAIL"])
