# Mutantii lansatorului colectorului WhatsApp (scripts/server/wa_colector_lansator.py): fiecare mutant e aplicat pe o COPIE a lansatorului (sursa din repo nu se
# atinge), textul inlocuit trebuie sa apara EXACT o data, iar testele tintite din test_wa_colector_lansator.py (WA_LANSATOR_SURSA = copia) trebuie sa PICE pe
# ASERTIUNI („FAILED (failures=”) — o eroare / exceptie / test sarit NU conteaza ca prins. Martorul (copia nemutata) trebuie sa treaca pe toate testele tintite.
#   python -X utf8 scripts/server/mutanti_wa_colector_lansator.py        -> cod 0 = martorul trece si toti mutantii sunt prinsi (dureaza ~20 de minute)
import os, sys, shutil, subprocess, tempfile

AICI = os.path.dirname(os.path.abspath(__file__))
T = "test_wa_colector_lansator."
F, M, I = T + "Fereastra", T + "LucruManualSiLacat", T + "Integrare."
FI = T + "Filtru"
OA = T + "OreleArhivei"
MUTANTI = [
    # fereastra 07:00-22:00 (ora Romaniei, fara tzdata)
    ("fereastra: de la 06:00", "return 7 <= local.hour < 22", "return 6 <= local.hour < 22", [F]),
    ("fereastra: pana la 22:59", "return 7 <= local.hour < 22", "return 7 <= local.hour <= 22", [F]),
    ("fereastra: fara ora de vara", "return 3 if start <= u < sfarsit else 2", "return 2", [F]),
    ("fereastra: ignorata la pornire", "if not fereastra and not proba: return", "if False: return", [I + "test_oprit_si_fereastra"]),
    ("oprit: ignorat", "    if (RADACINA / 'OPRIT').exists():\n        spune(", "    if False:\n        spune(", [I + "test_oprit_si_fereastra"]),
    # lucrul manual
    ("manual: prag de 1 minut", "MANUAL_PROASPAT_S = 15 * 60", "MANUAL_PROASPAT_S = 60", [M]),
    ("manual: ora in viitor acceptata", "if varsta < 0: return True, '.wa_manual cu ora in viitor'", "if False: return True, '.wa_manual cu ora in viitor'", [M]),
    ("manual: ilizibil = inactiv", "except OSError as e: return True, f'.wa_manual ilizibil", "except OSError as e: return False, f'.wa_manual ilizibil", [M]),
    ("manual: ignorat la pornire", "if activ and not proba:", "if False:", [I + "test_lucru_manual"]),
    # o singura instanta, lacatul tab-ului, uneltele in lucru
    ("instanta: fara lacat propriu", "msvcrt.locking(lacat.fileno(), msvcrt.LK_NBLCK, 1)", "pass", [I + "test_o_singura_instanta"]),
    ("tab: lacatul tab-ului ignorat la pornire", "ocupat, motiv_tab = lacat_tab_ocupat(lacat_dir)", "ocupat, motiv_tab = False, None", [I + "test_lacatul_tab_ului_si_uneltele_in_lucru"]),
    ("tab: lacat ilizibil = liber", "return True, f'lacatul tab-ului ilizibil", "return False, f'lacatul tab-ului ilizibil", [M]),
    ("unelte: uneltele in lucru ignorate", "elif n: ocupat, motiv_tab = True,", "elif False: ocupat, motiv_tab = True,", [I + "test_lacatul_tab_ului_si_uneltele_in_lucru"]),
    ("unelte: enumerarea esuata = liber", "if n is None: ocupat, motiv_tab = True, 'enumerarea proceselor a esuat'", "if False: ocupat, motiv_tab = True, 'enumerarea proceselor a esuat'",
     [I + "test_lacatul_tab_ului_si_uneltele_in_lucru"]),
    ("unelte: pid-ul exclus numarat", "$_.ProcessId -ne \" + str(int(exclus)) + \" -and", "$_.ProcessId -ne -1 -and", [T + "EnumerareaUneltelor"]),
    # jurnalul: doar numaratori
    ("jurnal: textele trec prin filtru", "elif k in ('progres', 'eroare', 'eroare_recitire', 'cod', 'lista_alba', 'lacate_expirate', 'inchidere_detalii', 'tab', 'motiv') and _cod_din(v): out[k] = _cod_din(v)",
     "elif isinstance(v, str): out[k] = v", [FI, I + "test_rulare_normala_mediu_argumente_si_jurnal_filtrat"]),
    ("jurnal: apasari nefiltrate", "            out[k] = {a: b for a, b in v.items() if", "            out[k] = v or {a: b for a, b in v.items() if", [FI]),
    ("jurnal: linia bruta", "        f = filtreaza_linie(l)\n", "        f = {'linie': l}\n", [I + "test_rulare_normala_mediu_argumente_si_jurnal_filtrat"]),
    # mediul si comanda colectorului
    ("mediu: mostenit", "m = {k: sursa[k] for k in pastrate if k in sursa}", "m = dict(sursa)", [FI, I + "test_rulare_normala_mediu_argumente_si_jurnal_filtrat"]),
    ("mediu: PATH mostenit", "m['PATH'] = sist + ';' + sursa.get('SystemRoot', r'C:\\Windows')", "m['PATH'] = sursa.get('PATH', '')", [FI]),
    ("comanda: fara -I", "return [PYTHON, '-I', '-B', '-X', 'utf8', os.path.join(str(cod), *COLECTOR.split('/'))]",
     "return [PYTHON, '-B', '-X', 'utf8', os.path.join(str(cod), *COLECTOR.split('/'))]", [FI, I + "test_rulare_normala_mediu_argumente_si_jurnal_filtrat"]),
    ("comanda: ambele conturi", "ARGUMENTE = ['--o-data', '--n', '40', '--doar-cont', CONT]", "ARGUMENTE = ['--o-data', '--n', '40']", [FI]),
    # codul executat si perimetrul
    ("cod: neverificat", "        commit = cod_verificat()\n", "        commit = 'neverificat'\n", [I + "test_deriva_codului"]),
    ("cod: fisiere in plus acceptate", "        if in_plus: raise ValueError(", "        if False: raise ValueError(", [I + "test_deriva_codului"]),
    ("cod: dosare in plus acceptate", "if not any(c.startswith(rel) for c in asteptat): raise", "if False: raise", [I + "test_deriva_codului"]),
    ("cod: commit-ul in afara main acceptat", "if rc != 0: raise ValueError(f'commit-ul {head[:12]} nu e continut in origin/main", "if False: raise ValueError(f'commit-ul {head[:12]} nu e continut in origin/main",
     [I + "test_deriva_codului"]),
    ("perimetru: neverificat", "        perimetru()\n", "", [I + "test_acl_largit_refuza"]),
    ("proba: porneste colectorul", "colectorul NU a fost pornit (--proba)')\n        return\n", "colectorul NU a fost pornit (--proba)')\n", [I + "test_proba_nu_porneste_colectorul"]),
    # limita de timp si lacatul tab-ului lasat in urma
    ("limita: ignorata", "iesire, erori = p.communicate(timeout=limita_s)", "iesire, erori = p.communicate()", [I + "test_limita_de_timp_opreste_tot_si_elibereaza_lacatul_copilului"]),
    ("limita: doar copilul direct oprit", "        opreste_restul_jobului(job)\n        ramase =", "        p.kill(); p.wait()\n        ramase =", [I + "test_limita_de_timp_opreste_tot_si_elibereaza_lacatul_copilului"]),
    ("lacat: eliberat fara verificarea pid-ului", "if not lacat_al_copilului(buf.raw[:citit.value].decode('utf-8', 'replace'), pid, unealta): return", "if False: return",
     [I + "test_lacatul_altui_proces_ramane", T + "EliberareAtomica"]),
    ("lacat: unealta neverificata", " and o.get('unealta') == unealta", "", [M]),
    ("lacat: neeliberat dupa oprire / cadere", "    r = elibereaza_lacat_atomic(os.path.join(lacat_dir, f'wa_tab_{CONT}.lock'), p.pid, unealta)\n", "    r = None\n",
     [I + "test_limita_de_timp_opreste_tot_si_elibereaza_lacatul_copilului", I + "test_lacatul_lasat_de_colectorul_cazut", I + "test_lacatul_lasat_de_arhiva_cazuta"]),
    # jak r4-r1: enumerarea, reverificarea inainte de pornire, eliberarea atomica, --proba cu lucru manual
    ("enumerare (P1-1): stderr ignorat", "if cod != 0 or (erori or '').strip(): return None", "if cod != 0: return None", [T + "EnumerareInterpretata"]),
    ("enumerare: iesirea pe subsir", "m = re.fullmatch(r'NUMAR=([0-9]+)', (iesire or '').strip())", "m = re.search(r'NUMAR=([0-9]+)', (iesire or '').strip())", [T + "EnumerareInterpretata"]),
    ("enumerare: clasa nevalidata", "if not re.fullmatch(r'[A-Za-z0-9_]{1,64}', clasa): return None", "pass", [T + "EnumerareInterpretata"]),
    ("reverificare (P1-2): scoasa", "    motiv = motiv_de_oprire()\n", "    motiv = None\n", [I + "test_reverificare_imediat_inainte_de_pornire"]),
    ("reverificare: fara OPRIT", "if (RADACINA / 'OPRIT').exists(): return 'OPRIT aparut", "if False: return 'OPRIT aparut", [I + "test_reverificare_imediat_inainte_de_pornire"]),
    ("reverificare: fara fereastra", "if not in_fereastra(t): return 'fereastra", "if False: return 'fereastra", [I + "test_reverificare_imediat_inainte_de_pornire"]),
    ("reverificare: fara lucrul manual", "        if a: return m\n", "", [I + "test_reverificare_imediat_inainte_de_pornire"]),
    ("reverificare: ora veche (fara ceas nou)", "        t = ceas()\n        if not in_fereastra(t)", "        t = acum\n        if not in_fereastra(t)", [I + "test_reverificare_imediat_inainte_de_pornire"]),
    ("atomic (P2-3): deschidere partajata", "0x80000000 | 0x00010000, 0, None, 3", "0x80000000 | 0x00010000, 7, None, 3", [T + "EliberareAtomica"]),
    ("atomic: stergerea nemarcata", "if not k32.SetFileInformationByHandle(h, 4, ctypes.byref(d), ctypes.sizeof(d)):", "if False:", [T + "EliberareAtomica"]),
    ("proba (P2-4): motivul manual = motivul tab-ului", "\"DA (\" + str(motiv_manual) + \")\"", "\"DA (\" + str(motiv_tab) + \")\"", [I + "test_proba_cu_lucru_manual_si_tab_liber"]),
    ("mediu: fara WA_MANUAL_FISIER", "'WA_LACAT_TAB_DIR': lacat_dir,\n             'WA_MANUAL_FISIER': manual})", "'WA_LACAT_TAB_DIR': lacat_dir})",
     [FI, I + "test_rulare_normala_mediu_argumente_si_jurnal_filtrat"]),
    ("manual: prag diferit de colector", "MANUAL_PROASPAT_S = 15 * 60", "MANUAL_PROASPAT_S = 15 * 60 + 1", [T + "ParitateManual"]),
    ("job: lansatorul in afara jobului", "        job = intra_in_job()  # INAINTEA", "        job = None  # INAINTEA", [I + "test_limita_de_timp_opreste_tot_si_elibereaza_lacatul_copilului"]),
    # arhiva grupurilor (punctul 13, 22.12.2026)
    ("arhiva: slotul de ieri uitat", "    for zile in (0, 1):\n", "    for zile in (0,):\n", [OA]),
    ("arhiva: slotul fara ora de vara", "        if offset_romania(m) == off: return m\n", "", [OA]),
    ("arhiva: slotul vechi in stare acceptat", "if not isinstance(s, dict) or s.get('slot') != slot: return True, slot, 0", "if not isinstance(s, dict): return True, slot, 0",
     [OA, I + "test_arhiva_la_ora_ei_in_locul_colectorului"]),
    ("arhiva: fara limita de incercari", "return inc < incercari_max, slot, inc", "return True, slot, inc", [OA, I + "test_arhiva_esuata_se_reia_de_cel_mult_3_ori"]),
    ("arhiva: reusita ignorata", "if s.get('reusita') is True: return False, slot, inc", "pass", [OA, I + "test_arhiva_la_ora_ei_in_locul_colectorului"]),
    ("arhiva: incercari ciudate reluate orbeste", "inc >= 0): inc = incercari_max", "inc >= 0): inc = 0", [OA]),
    ("arhiva: mediul cu BD", "    for k in ('WA_DB_DSN', 'WA_PSQL'): m.pop(k, None)\n", "", [OA, I + "test_arhiva_la_ora_ei_in_locul_colectorului"]),
    ("arhiva: pornita si din codul neverificat", "    are_arhiva = (COD / ARHIVA).is_file()\n", "    are_arhiva = True\n", [I + "test_arhiva_la_ora_ei_in_locul_colectorului"]),
    ("arhiva: fara pretinderea incercarii inainte de pornire", "                scrie_stare_arhiva(STARE_ARHIVA, slot, inc + 1, False)      # incercarea pretinsa INAINTE de pornire\n", "",
     [I + "test_arhiva_amanata_nu_consuma_incercari_si_starea_nescriibila"]),
    ("arhiva: reusita pe orice cod", "reusita = not depasit and p.returncode in (0, 4)", "reusita = True",
     [I + "test_arhiva_esuata_se_reia_de_cel_mult_3_ori", I + "test_lacatul_lasat_de_arhiva_cazuta"]),
    ("arhiva: lacatul copilului pe numele colectorului", "mediu_arhiva(os.environ, lacat_dir, manual), 'wa_arhiva', 'arhiva', 'arhiva'",
     "mediu_arhiva(os.environ, lacat_dir, manual), 'wa_colector', 'arhiva', 'arhiva'", [I + "test_lacatul_lasat_de_arhiva_cazuta"]),
    ("arhiva (jak r1 P2-2): UTF-8 invalid blocheaza", "except (OSError, ValueError): return ''", "except OSError: return ''",
     [I + "test_arhiva_amanata_nu_consuma_incercari_si_starea_nescriibila"]),
    ("arhiva: temporarul starii ramas", "        if os.path.exists(tmp):\n            try: os.unlink(tmp)\n            except OSError: pass\n", "        pass\n",
     [OA, I + "test_arhiva_amanata_nu_consuma_incercari_si_starea_nescriibila"]),
]


def ruleaza(dosar, sursa, teste):
    r = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", "-q"] + teste, cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=1800,
                       env=dict(os.environ, WA_LANSATOR_SURSA=sursa))
    if r.returncode == 0 and "skipped" not in r.stderr: return "trece"
    if r.returncode == 0: return "sarit"
    return "picat" if "FAILED (failures=" in r.stderr else "eroare"


def main():
    rad = tempfile.mkdtemp(prefix="wa_mut_lans_")
    try:
        lucru = os.path.join(rad, "scripts", "server"); os.makedirs(lucru)
        shutil.copytree(os.path.join(AICI, "..", "wa"), os.path.join(rad, "scripts", "wa"), ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copyfile(os.path.join(AICI, "test_wa_colector_lansator.py"), os.path.join(lucru, "test_wa_colector_lansator.py"))
        tinta = os.path.join(lucru, "wa_colector_lansator.py")
        sursa = open(os.path.join(AICI, "wa_colector_lansator.py"), encoding="utf-8", newline="").read()
        nl = "\r\n" if "\r\n" in sursa else "\n"
        with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa)
        toate = sorted({t for *_x, teste in MUTANTI for t in teste})
        m = ruleaza(lucru, tinta, toate)
        if m != "trece": print(f"MARTOR PICAT ({m}): testele tintite nu trec pe sursa nemutata"); return 1
        print(f"martor: {len(toate)} grupuri de teste trec pe sursa nemutata")
        neprinsi = invalizi = 0
        for nume, vechi, nou, teste in MUTANTI:
            v, n_ = vechi.replace("\n", nl), nou.replace("\n", nl)
            if sursa.count(v) != 1: print(f"  INVALID ({sursa.count(v)} aparitii): {nume}"); invalizi += 1; continue
            with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa.replace(v, n_))
            rez = ruleaza(lucru, tinta, teste)
            print(f"  {'PRINS ' if rez == 'picat' else 'NEPRINS (' + rez + ')'} {nume}", flush=True)
            neprinsi += 0 if rez == "picat" else 1
        with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa)
        print(f"lansator: {len(MUTANTI)} mutanti: {len(MUTANTI) - neprinsi - invalizi} prinsi, {neprinsi} neprinsi, {invalizi} invalizi")
        return 0 if neprinsi + invalizi == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
