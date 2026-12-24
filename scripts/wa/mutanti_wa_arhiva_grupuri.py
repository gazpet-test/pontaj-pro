# Mutantii arhivei grupurilor WhatsApp (scripts/wa/wa_arhiva_grupuri.py): fiecare mutant e aplicat pe o COPIE a dosarului scripts/wa (sursa din repo nu se
# atinge), textul inlocuit trebuie sa apara EXACT o data, iar testele tintite din test_wa_arhiva_grupuri.py trebuie sa PICE pe ASERTIUNI
# („FAILED (failures=”) — o eroare / exceptie / test sarit NU conteaza ca prins. Martorul (copia nemutata) trebuie sa treaca pe toate testele tintite.
#   python -X utf8 scripts/wa/mutanti_wa_arhiva_grupuri.py        -> cod 0 = martorul trece si toti mutantii sunt prinsi (~1 minut)
import os, sys, shutil, subprocess, tempfile

AICI = os.path.dirname(os.path.abspath(__file__))
T = "test_wa_arhiva_grupuri."
NL, ID, ZI, RA, FL, TB, RU = (T + x for x in ("NumeSiLista", "Identitate", "ZiSiImbinare", "Randare", "Flux.", "Tab.", "Rulare."))
MUTANTI = [
    # problema 3: deduplicarea pe id si fereastra pe zi (Europe/Bucharest)
    ("dedup: cheia deja tinuta rescrisa", 'if z < de_la or k in stare["mesaje"]: continue', "if z < de_la: continue",
     [ZI, FL + "test_doua_rulari_fara_duplicate_si_ziua_fiecarui_mesaj"]),
    ("zi: fereastra de acoperire ignorata", 'if z < de_la or k in stare["mesaje"]', 'if k in stare["mesaje"]', [ZI]),
    ("zi: ziua UTC in loc de ziua Romaniei", "return J.ora_locala(m).date()", "return m.astimezone(J.UTC).date()", [ZI]),
    ("zi: fisierul zilei pe UTC", "a, b = inceput_zi(zi), inceput_zi(zi + datetime.timedelta(days=1))",
     "a, b = datetime.datetime(zi.year, zi.month, zi.day, tzinfo=J.UTC), datetime.datetime(zi.year, zi.month, zi.day, tzinfo=J.UTC) + datetime.timedelta(days=1)",
     [FL + "test_doua_rulari_fara_duplicate_si_ziua_fiecarui_mesaj"]),
    # problema 1: pozitionarea, citirea inapoi pana la marcaj, identitatea grupului
    ("marcaj: mereu atins", "    if inceput: return True\n", "    return True\n", [ZI, FL + "test_pozitionare_citire_inapoi_pana_la_marcaj"]),
    ("marcaj: egal = mai vechi", 'return any(moment(m["ora_mesaj"]) < prag', 'return any(moment(m["ora_mesaj"]) <= prag', [ZI]),
    ("marcaj: fereastra nu creste", "            n = min(N_MAX, n * 3)\n", "            break\n",
     [FL + "test_pozitionare_citire_inapoi_pana_la_marcaj", FL + "test_marcaj_neatins_la_500_e_gol_semnalat"]),
    ("marcaj: fereastra creste si pe citirea incompleta", 'if atins or c["incomplet"] or n >= N_MAX: break', "if atins or n >= N_MAX: break",
     [FL + "test_citire_incompleta_nu_creste_fereastra"]),
    ("marcaj: nu se muta", "    muta_reperul(stare)\n", "", [FL + "test_doua_rulari_fara_duplicate_si_ziua_fiecarui_mesaj"]),
    ("gol: nescris in stare", 'stare["goluri"].append({"de_la": de_la, "pana_la": pana_la, "motiv"', '[].append({"de_la": de_la, "pana_la": pana_la, "motiv"',
     [FL + "test_marcaj_neatins_la_500_e_gol_semnalat", FL + "test_citire_incompleta_nu_creste_fereastra"]),
    ("gol: fara avertisment in fisier", '            linii.append(f"-- ATENTIE: mesajele dintre', '            (f"-- ATENTIE: mesajele dintre',
     [RA, FL + "test_marcaj_neatins_la_500_e_gol_semnalat"]),
    ("identitate: doua conversatii cu acelasi nume acceptate", 'if len(cand) > 1: return None, None, f"titlul apare', 'if False: return None, None, f"titlul apare',
     [ID, FL + "test_identitate_ambigua_nimic_citit_nimic_scris"]),
    # 24.12.2026: comprima = C.titlu_comparabil (o singura regula cu deschiderea grupului din colector)
    ("identitate: comprima fara spatiile comprimate", "    return C.titlu_comparabil(s)\n", '    return C.fara_marcaje(s if isinstance(s, str) else "")\n', [ID]),
    ("identitate: comprima fara NBSP", "    return C.titlu_comparabil(s)\n", '    return " ".join(C.fara_marcaje(s if isinstance(s, str) else "").split(" "))\n', [ID]),
    # jak #1503 r1 P2-3: formele aceluiasi grup (doua surse, spatieri diferite) = o identitate, alegere determinista
    ("identitate: formele aceluiasi grup refuzate", "    return c[\"id\"], min(nume, key=", "    if len(nume) != 1: return None, None, \"grupul are mai multe forme ale numelui\"\n    return c[\"id\"], min(nume, key=", [ID]),
    ("identitate: forma aleasa dupa ordinea surselor", "    return c[\"id\"], min(nume, key=lambda x: (sum(1 for ch in x if ch != \" \" and ch.isspace()), x)), None",
     "    return c[\"id\"], max(nume, key=lambda x: (sum(1 for ch in x if ch != \" \" and ch.isspace()), x)), None", [ID]),
    ("identitate: grup schimbat acceptat", 'if stare["jid"] is not None and stare["jid"] != jid:', "if False:", [FL + "test_grup_schimbat_si_stare_stricata"]),
    ("identitate: grup neverificat acceptat", 'if getattr(cititor, "grup_verificat", False) is not True or', "if False or",
     [FL + "test_captura_altui_grup_sau_grup_neverificat"]),
    ("identitate: captura altui grup acceptata", 'if p["numar"]["straina"] or p["numar"]["antet_nepotrivit"]:', "if False:",
     [FL + "test_captura_altui_grup_sau_grup_neverificat"]),
    # starea: stricata nu se suprascrie, scrierea atomica
    ("stare: stricata = prima rulare", 'raise ValueError(f"starea ilizibila ({type(e).__name__})") from None', "return None",
     [FL + "test_grup_schimbat_si_stare_stricata"]),
    ("stare: scriere directa (neatomica)", '        with open(tmp, "wb") as f:\n            f.write(date); f.flush(); os.fsync(f.fileno())\n        os.replace(tmp, cale)\n',
     '        with open(cale, "wb") as f:\n            f.write(date); f.flush(); os.fsync(f.fileno())\n', [FL + "test_scriere_atomica"]),
    ("fisiere: grupul esuat primeste ziua de azi", 'capat = min(azi, zi_ro(moment(stare["ultima_reusita"])))', "capat = azi",
     [RU + "test_grup_esuat_nu_primeste_ziua_de_azi"]),
    ("fisiere: ultima zi fara ora citirii", "if ultima and zi_ro(moment(ultima)) == zi else", "if ultima else", [RA]),
    ("fisiere: randurile textului neindentate", '["    " + l for l in linii[1:]]', "[l for l in linii[1:]]", [RA]),
    ("fisiere: numele fara „_” final", 'for b in titlu.encode("utf-8")) + "_"', 'for b in titlu.encode("utf-8"))', [NL]),
    ("fisiere: expira si fisierele altor grupuri", "if not m or m.group(2) not in slugs: continue", "if not m: continue", [RU + "test_fisiere_expirate_doar_ale_grupurilor"]),
    # problema 2: tab-ul ocupat = reincercare, fara fortare
    ("tab: fara reincercare", "        dormi(pas_s)\n", "        return False, incercari\n", [TB + "test_reincercare_pana_se_elibereaza", TB + "test_lacatul_real_al_altei_unelte_nu_se_atinge"]),
    ("tab: alte erori inghitite", 'if not str(e).startswith("TAB_OCUPAT"): raise', "pass", [TB + "test_termenul_si_lucrul_manual"]),
    ("tab: lucrul manual ignorat", 'if manual is not None and manual(): motiv = "lucru manual"', 'if False: motiv = "lucru manual"', [TB + "test_termenul_si_lucrul_manual"]),
    ("tab: o incercare in plus", "if incercari >= maxim or ceas()", "if incercari >= maxim + 1 or ceas()", [TB + "test_termenul_si_lucrul_manual", TB + "test_main_tab_ocupat_pana_la_termen"]),
    # problema 4 + rularea: noaptea, slotul, raportul
    ("noapte: pornire permisa", 'if J.e_noapte(acum): afis({"cod": "NOAPTE"}); return 7', "pass", [RU + "test_noaptea"]),
    ("noapte: grupul urmator deschis noaptea", "oprit = (manual is not None and bool(manual())) or J.e_noapte(ceas())",
     "oprit = (manual is not None and bool(manual()))", [RU + "test_noaptea"]),
    ("slot: grupurile deja arhivate redeschise", 'if a.slot and s and s.get("ultima_reusita") and moment(s["ultima_reusita"]) >= moment(a.slot):', "if False:",
     [RU + "test_slotul_sare_grupurile_deja_arhivate"]),
    ("raport: titlul in liniile JSON", '        afis({k: v for k, v in r.items() if k != "titlu"})', "        afis(r)", [RU + "test_rulare_cu_raport_fara_texte"]),
    ("sonda: scrie dosarele", "if not a.sonda: os.makedirs(", "if True: os.makedirs(", [RU + "test_sonda_nu_scrie_nimic"]),
    # jak #1498 r1
    ("P1-1: captura discontinua = marcaj atins", '            if p["numar"]["discontinuu"]: atins = False\n', "", [FL + "test_captura_discontinua_nu_e_citire_completa"]),
    ("P1-2: necitibilele nescrise in stare", "    if lipsa_noi:\n        jos =", "    if False:\n        jos =", [FL + "test_mesaj_necitibil_semnalat_durabil_in_fisier"]),
    ("P1-2: necitibilele din zona veche re-semnalate", "start = ordine.index(reper_cheie) + 1 if reper_cheie in ordine else 0", "start = 0",
     [FL + "test_mesaj_necitibil_semnalat_durabil_in_fisier"]),
    ("P1-2: anunturile de sistem numarate ca mesaje lipsa",
     'if k and ((isinstance(r, dict) and r.get("sistem") is True) or C.clasifica_rand(r, tc, grup=True)[0] == "nemesaj"): sistem.add(k)', "pass",
     [FL + "test_mesaj_necitibil_semnalat_durabil_in_fisier"]),
    ("P1-3: fara lacatul arhivei", "    if not luat_arhiva:\n", "    if False:\n", [RU + "test_alta_arhiva_tine_dosarul"]),
    ("P2-1: regenerarea esuata ignorata", 'if err and not r.get("eroare"): r["eroare"] = err; r["ok"] = False', "pass",
     [RU + "test_reincercare_cu_fisierul_nescris_nu_e_reusita"]),
    ("P2-3: jurnalul tab-ului serializat de doua ori", 'log({"tab": "TAB_OCUPAT", "incercari": incercari, "asteptat_s": int(ceas() - t0)})',
     'log(json.dumps({"tab": "TAB_OCUPAT", "incercari": incercari, "asteptat_s": int(ceas() - t0)}))',
     [TB + "test_main_tab_ocupat_pana_la_termen"]),
    ("P2-4: sonda nu cedeaza", '                if oprita:\n                    afis({"titlu": t', '                if False:\n                    afis({"titlu": t',
     [RU + "test_sonda_cedeaza_noaptea_intre_grupuri"]),
    ("cod: golul nu schimba codul", 'if any(r.get("gol") or r.get("lipsa") or r.get("necitite") or r.get("trunchiate") for r in rezultate): return 4', "pass",
     [FL + "test_marcaj_neatins_la_500_e_gol_semnalat"]),
    ("cod (r2): trunchierile nu schimba codul", ' or r.get("trunchiate") for r in rezultate): return 4', " for r in rezultate): return 4",
     [FL + "test_mesaj_trunchiat_marcat_durabil"]),
    # jak #1498 r2
    ("r2 P1-1: golul dupa captura rupta pana la cel mai vechi pastrat", 'if p["numar"]["discontinuu"] or moment(pana_la) <= moment(de_la): pana_la = J.iso(acum)', "pass",
     [FL + "test_capat_mutat_semnaleaza_ziua_mesajelor_recente", FL + "test_captura_discontinua_nu_e_citire_completa"]),
    ("r2 P1-2: trunchierea nemarcata", '        if k in trunchiate: stare["mesaje"][k]["trunchiat"] = True\n', "", [FL + "test_mesaj_trunchiat_marcat_durabil"]),
    ("r2 P1-2: marcajul trunchierii nescris in fisier", '"[TRUNCHIAT: mesajul original e mai lung]" if m.get("trunchiat") else ""', '""',
     [FL + "test_mesaj_trunchiat_marcat_durabil"]),
]


def ruleaza(dosar, teste):
    r = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", "-q"] + teste, cwd=dosar, capture_output=True, text=True, encoding="utf-8", timeout=600)
    if r.returncode == 0 and "skipped" not in r.stderr: return "trece"
    if r.returncode == 0: return "sarit"
    return "picat" if "FAILED (failures=" in r.stderr else "eroare"


def main():
    rad = tempfile.mkdtemp(prefix="wa_mut_arh_")
    try:
        lucru = os.path.join(rad, "wa")
        shutil.copytree(AICI, lucru, ignore=shutil.ignore_patterns("__pycache__", "node_modules"))
        tinta = os.path.join(lucru, "wa_arhiva_grupuri.py")
        sursa = open(os.path.join(AICI, "wa_arhiva_grupuri.py"), encoding="utf-8", newline="").read()
        nl = "\r\n" if "\r\n" in sursa else "\n"
        toate = sorted({t for *_x, teste in MUTANTI for t in teste})
        m = ruleaza(lucru, toate)
        if m != "trece": print(f"MARTOR PICAT ({m}): testele tintite nu trec pe sursa nemutata"); return 1
        print(f"martor: {len(toate)} grupuri de teste trec pe sursa nemutata")
        neprinsi = invalizi = 0
        for nume, vechi, nou, teste in MUTANTI:
            v, n_ = vechi.replace("\n", nl), nou.replace("\n", nl)
            if sursa.count(v) != 1: print(f"  INVALID ({sursa.count(v)} aparitii): {nume}"); invalizi += 1; continue
            with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa.replace(v, n_))
            rez = ruleaza(lucru, teste)
            print(f"  {'PRINS ' if rez == 'picat' else 'NEPRINS (' + rez + ')'} {nume}", flush=True)
            neprinsi += 0 if rez == "picat" else 1
        with open(tinta, "w", encoding="utf-8", newline="") as f: f.write(sursa)
        print(f"arhiva: {len(MUTANTI)} mutanti: {len(MUTANTI) - neprinsi - invalizi} prinsi, {neprinsi} neprinsi, {invalizi} invalizi")
        return 0 if neprinsi + invalizi == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
