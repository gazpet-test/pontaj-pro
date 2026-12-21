# Mutantii cozii WhatsApp: fiecare garda scoasa pe rand (pe o COPIE temporara a dosarului) trebuie sa faca suita sa pice.
#   python -X utf8 scripts/wa_coada/mutanti_wa_coada.py        -> cod 0 = martorul trece si toti mutantii sunt prinsi
# Un mutant = una sau mai multe inlocuiri de text (o garda dublata se scoate de peste tot); fiecare text trebuie sa apara EXACT o data, altfel mutantul
# e invalid si runner-ul pica.
import os, sys, shutil, tempfile, subprocess

AICI = os.path.dirname(os.path.abspath(__file__))
FISIER = "wa_coada.py"
MUTANTI = [
    ("adauga fara garda de destinatar", [('if dest != cfg.owner: raise Refuz("REFUZ_DESTINATAR"', 'if False: raise Refuz("REFUZ_DESTINATAR"')]),
    ("executor fara garda de destinatar pe rand", [('if r["destinatar"] != self.cfg.owner:\n                self._upd(r["id"], {"stare": "esuat", "rezultat": "REFUZ_DESTINATAR"}',
                                                   'if False:\n                self._upd(r["id"], {"stare": "esuat", "rezultat": "REFUZ_DESTINATAR"}')]),
    ("executor fara garda de text alterat", [('if sha(r["text"]) != r["text_sha"] or', 'if False and sha(r["text"]) != r["text_sha"] or')]),
    ("absent fara acoperire", [('return "absent" if acoperit else "neconcludent"', 'return "absent"')]),
    ("gasit fara textul exact (mesaj propriu care doar citeaza codul)", [('if _corp_potrivit(m["rest"][len(exp) + 1:], variante): gasit = True',
                                                                          'if True: gasit = True')]),
    ("codul vazut la owner / fara data ignorat (absent fals)", [('if exp is None or m["moment"] is None: ambiguu = True; continue',
                                                                 'if exp is None or m["moment"] is None: continue')]),
    ("gasit fara prag de timp (cod vechi)", [('if m["moment"] is not None and m["moment"] < prag: acoperit = True; continue',
                                              'if m["moment"] is not None and m["moment"] < prag: acoperit = True')]),
    ("retrimitere fara optiunea owner-ului", [('if self.cfg.retrimitere_automata and r["retrimis"] == 0', 'if True and r["retrimis"] == 0')]),
    ("retrimitere dupa o singura absenta", [('if n_abs < ABSENTE_PENTRU_RETRIMITERE:', 'if False:')]),
    ("retrimitere nelimitata", [('if self.cfg.retrimitere_automata and r["retrimis"] == 0 and not expirat', 'if self.cfg.retrimitere_automata and not expirat')]),
    ("retrimitere si dupa expirare", [('r["retrimis"] == 0 and not expirat and r["destinatar"]', 'r["retrimis"] == 0 and r["destinatar"]')]),
    ("semn rosu verificat ca oricare incert", [('if r["rezultat"] and _token(r["rezultat"], "ABORT_SEND_FAILED"):', 'if False:')]),
    ("revendicat abandonat devine incert", [('"revendicare_abandonata", exec_mort=exec_mort)',
                                             '"revendicare_abandonata", exec_mort=exec_mort) if False else self._upd(r["id"], {"stare": "incert", "pas": None, "executie_id": None, "termen_revendicare": None}, cond, par)')]),
    ("unealta vie oprita inainte de termen", [('if st != "mort" and a < limita:', 'if False:')]),
    ("unealta vie peste termen neoprita", [('oprit = opreste_proces(r["copil_pid"], r["copil_creat"])', 'oprit = True')]),
    ("stare necunoscuta tratata ca oprita", [('if st != "mort":\n                    # Jakarinos r3 P0', 'if False:\n                    # Jakarinos r3 P0')]),
    ("fereastra nereverificata dupa creare", [('if self._oprit() or not self._fereastra_ok(a2, r["expira_la"]) or not self._upd(', 'if not self._upd(')]),
    ("arhiva cat ruleaza o trecere", [('if not liber: return _iesire({"ok": False, "cod": "ARHIVA_EXECUTOR_OCUPAT"',
                                       'if False: return _iesire({"ok": False, "cod": "ARHIVA_EXECUTOR_OCUPAT"')]),
    ("lansat fara pid tratat ca rulat", [('if not r["copil_pid"]:\n', 'if False:\n')]),
    ("unealta nesuspendata la creare", [('self.cfg.termen_trimitere_s, suspendat=True)', 'self.cfg.termen_trimitere_s, suspendat=False)')]),
    ("rand incert nemarcat in istorie", [('if campuri.get("stare") == "incert": campuri["incert_vreodata"] = 1', 'pass')]),
    ("08:15 ignora o lansare incerta anterioara", [(' or (r is not None and r["incert_vreodata"] == 1)', '')]),
    ("arhiva fara OPRIT", [('if not os.path.exists(os.path.join(a.dosar, "OPRIT")): return', 'if False: return')]),
    ("felul cozii neverificat in baza", [('if r is not None and r["valoare"] != fel:', 'if False:')]),
    ("07:30 lacat + tab ocupat = doua anunturi", [('if problema_lacat is not None and rez in ("ok", "tab"):', 'if problema_lacat is not None and rez == "ok":')]),
    ("SENT_OK fara codul de iesire", [('return ("trimis", False) if (rc == 0 and not uscat) else ("incert", False)', 'return ("trimis", False)')]),
    ("cod necunoscut tratat ca esec inainte de Enter", [('    return ("incert", False)\n\n\n# Formele reale', '    return ("inainte", False)\n\n\n# Formele reale')]),
    ("tab ocupat numarat ca incercare", [('self._upd(r["id"], {**baza, "stare": "de_trimis"}, cond, par, "tab_ocupat", cod=tok)',
                                          'self._upd(r["id"], {**baza, "stare": "de_trimis", "incercari": r["incercari"] + 1}, cond, par, "tab_ocupat", cod=tok)')]),
    ("REFUZ_NOAPTE: (doua puncte) necunoscut", [('cod[len(nume)] in " :("', 'cod[len(nume)] in " ("')]),
    ("expirate nemarcate", [("WHERE stare = 'de_trimis' AND expira_la <= ?", "WHERE stare = 'de_trimis' AND 0 AND expira_la <= ?")]),
    ("regula noptii stricata", [("    h = ora_locala(dt).hour\n    return h >= 22 or h < 7", "    h = ora_locala(dt).hour\n    return False")]),
    ("fereastra uneltei ignorata (noapte / expirare dupa lansare)", [
        ('if e_noapte(fin): return "NOAPTE_APROAPE"', 'pass'),
        ('(iso(a), iso(fin))).fetchone()', '(iso(a), iso(a))).fetchone()'),
        ('return not e_noapte(a) and not e_noapte(fin) and fin < din_iso(expira_la)', 'return True')]),
    ("OPRIT ignorat in timpul trecerii", [('if self._oprit(): return "OPRIT"', 'pass'),
                                          ('if self._oprit() or not self._fereastra_ok(a, r["expira_la"]):', 'if not self._fereastra_ok(a, r["expira_la"]):'),
                                          ('if self._oprit() or not self._fereastra_ok(a2, r["expira_la"])', 'if not self._fereastra_ok(a2, r["expira_la"])')]),
    ("adauga ignora OPRIT (sub lacat)", [('if os.path.exists(os.path.join(coada.dosar, "OPRIT")): raise Refuz("REFUZ_OPRIT"', 'if False: raise Refuz("REFUZ_OPRIT"')]),
    ("08:15 incert trimite rezerva pe WhatsApp", [('elif st in ("in_curs", "incert") or (r is not None', 'elif False or (r is not None')]),
    ("08:15 rezumatul intarziat nu e inlocuit", [('if r is not None and st == "de_trimis":', 'if False:')]),
    ("rezumat acceptat dupa rezerva", [('if r is not None and r["stare"] == "rezerva":', 'if False:')]),
    ("08:15 rezumat simulat socotit trimis", [('if st == "trimis" and r["simulat"] == 0: decizie = "ok"', 'if st == "trimis": decizie = "ok"')]),
    ("anunt de doua ori pe zi", [('if ex is not None:\n        if ex["text_baza_sha"]', 'if False:\n        if ex["text_baza_sha"]')]),
    ("lacat vechi neanuntat", [('if self.acum() - la > datetime.timedelta(minutes=self.cfg.lacat_max_minute): return "LACAT_VECHI"', 'pass')]),
    ("mod uscat fara --dry-run", [('(["--dry-run"] if self.cfg.mod == "uscat" else [])', '[]')]),
    ("uscat pe coada de productie", [('if c.mod == "uscat" and not proba: raise', 'if False: raise')]),
    ("textul nerescris ca wa_send", [('t = re.sub(r"(?m)^[ \\t]*[-*][ \\t]+", chr(0x2022) + " ", t)', 't = t')]),
    ("executorul ocoleste lansatorul (wa_send direct)", [('argv = ([self.cfg.trimite, "--wa-send", self.cfg.wa_send, "--buget-s", str(self.cfg.termen_trimitere_s),\n'
                                                          '                     "--oprit", os.path.join(self.c.dosar, "OPRIT"), "--", "--phone"',
                                                          'argv = ([self.cfg.wa_send, "--phone"')]),
    ("lansator: OPRIT neverificat la Enter", [('if os.path.exists(oprit): iesi(', 'if False: iesi(')], "wa_coada_trimite.py"),
    ("lansator: bugetul neverificat la Enter", [('if acum - t0 > buget: iesi(', 'if False: iesi(')], "wa_coada_trimite.py"),
    ("lansator: pas() original necheamat", [('        r = original(stadiu)\n', '        r = None\n')], "wa_coada_trimite.py"),
    ("poarta JS: termenul neverificat", [("const tarziu = Date.now() > g.t;", "const tarziu = false;")], "wa_coada_trimite.py"),
    ("poarta JS: se consuma la primul Enter", [("    if (tarziu) { e.preventDefault(); e.stopImmediatePropagation(); }\n",
                                                "    if (tarziu) { e.preventDefault(); e.stopImmediatePropagation(); }\n"
                                                "    for (const t of ['keydown', 'keypress', 'keyup']) window.removeEventListener(t, g.f, true);\n")], "wa_coada_trimite.py"),
    ("poarta JS: doar keydown (keyup netrecut prin poarta)", [("  for (const t of tipuri) window.addEventListener(t, g.f, true);",
                                                               "  window.addEventListener('keydown', g.f, true);")], "wa_coada_trimite.py"),
    ("poarta: dovada fara keyup", [(' and st.get("nu") == 1\n                            and st.get("ultim_up") == "blocat"', '')], "wa_coada_trimite.py"),
    ("poarta: blocarea din browser neraportata", [('if (isinstance(st, dict) and st.get("n") == 1', 'if (False and isinstance(st, dict) and st.get("n") == 1')],
     "wa_coada_trimite.py"),
    ("poarta: doua Enter-uri raportate ca blocare dovedita", [('st.get("n") == 1 and st.get("ultim")', 'st.get("ultim")'),
                                                              ('and st.get("nu") == 1\n', 'and True\n')], "wa_coada_trimite.py"),
    ("poarta: nescoasa dupa Enter-ul cozii", [("                        except Exception: st = None\n                        curata()\n",
                                               "                        except Exception: st = None\n")], "wa_coada_trimite.py"),
    # poarta PRIMA (sonda 21.12.2026)
    ("sonda: poarta ramasa ignorata", [('if captura["poarta_ramasa"]:\n        return', 'if False:\n        return')], "wa_coada_sonda.py"),
    ("sonda: ascultatori din alte lumi ignorati", [('if captura["alte_lumi"] != 0:', 'if False:')], "wa_coada_sonda.py"),
    ("sonda: lista de lumi fara lumea principala acceptata", [("if len(principale) == 1 else None", "if principale else (0, altele)")], "wa_coada_sonda.py"),
    ("sonda: documentul neverificat intre citiri", [("if l2 is None or l2[0] != l1[0]: return None", "if l2 is None: return None")], "wa_coada_sonda.py"),
    ("poarta: verificarea CDP de dupa punere sarita", [('if not poarta_prima(v["pagina"], c2[0], c2[1]):', "if False:")], "wa_coada_trimite.py"),
    ("poarta: verificarea din pagina ignorata", [('if v.get("ok") is not True: return', "if False: return")], "wa_coada_trimite.py"),
    ("poarta: alte lumi neverificate dupa punere", [("if l2[1] != 0: return", "if False: return")], "wa_coada_trimite.py"),
    ("poarta: alte lumi neverificate inainte de punere", [("if l1[1] != 0:", "if False:")], "wa_coada_trimite.py"),
    ("poarta: lista de lumi fara lumea principala acceptata", [("if len(principale) == 1 else None", "if principale else (0, altele)")], "wa_coada_trimite.py"),
    ("poarta: doua lumi principale acceptate", [("if len(principale) == 1 else None", "if principale else None")], "wa_coada_trimite.py"),
    ("poarta: fara script pentru documente noi", [('s = cdp.send("Page.addScriptToEvaluateOnNewDocument", {"source": expresie_poarta(t_ms, tok, False)})',
                                                   's = {"identifier": "1"}')], "wa_coada_trimite.py"),
    ("poarta: sesiunea (scriptul) inchisa inainte de Enter", [("refuz = pune_poarta(page, t_ms, tok, ses)\n",
                                                               "refuz = pune_poarta(page, t_ms, tok, ses); inchide_sesiunea(ses)\n")],
     "wa_coada_trimite.py"),
    ("poarta: curatarea scoate poarta inaintea scriptului", [
        ("                        inchide_sesiunea(ses)\n                        try: st = page.evaluate(JS_STARE, tok)",
         "                        try: st = page.evaluate(JS_STARE, tok)"),
        ('        inchide_sesiunea(ses)\n        if pusa["page"] is not None:\n            pg, pusa["page"] = pusa["page"], None\n'
         '            try: pg.evaluate(JS_SCOATE, tok)\n            except Exception: pass\n',
         '        if pusa["page"] is not None:\n            pg, pusa["page"] = pusa["page"], None\n'
         '            try: pg.evaluate(JS_SCOATE, tok)\n            except Exception: pass\n        inchide_sesiunea(ses)\n')], "wa_coada_trimite.py"),
    ("poarta: starea sesiunii pierduta la esec", [('    cdp, scos = ses["cdp"], not ses.get("script")\n',
                                                   '    cdp, scos = ses["cdp"], not ses.get("script"); ses["cdp"] = None\n')], "wa_coada_trimite.py"),
    ("poarta: context fara cadru ignorat", [('if not isinstance(aux.get("frameId"), str) or not aux["frameId"] or not isinstance(aux.get("isDefault"), bool): return None',
                                            'if not isinstance(aux.get("frameId"), str): continue')], "wa_coada_trimite.py"),
    ("poarta: id numeric de context in loc de uniqueId", [('(principale if aux["isDefault"] else altele).append(uid)',
                                                           '(principale if aux["isDefault"] else altele).append(c.get("id"))')], "wa_coada_trimite.py"),
    ("poarta JS: inventar citit o singura data", [("  if (gel && !la_fel(p, captura())) return", "  if (false) return")], "wa_coada_trimite.py"),
    ("poarta: nu se cere sa fie prima", [("seq[0] is not True or ", "")], "wa_coada_trimite.py"),
    ("poarta: de doua ori acceptata", [("seq.count(True) != 1 or ", "")], "wa_coada_trimite.py"),
    ("poarta: ascultatorii paginii nenumarati", [(" or len(seq) - 1 != pagina[t]", "")], "wa_coada_trimite.py"),
    ("poarta: alta poarta a cozii acceptata", [('if any(n and not a for n, a in zip(marcaj["ai_nostri"], marcaj["a_portii"])): return False', "pass")],
     "wa_coada_trimite.py"),
    ("poarta JS: ascultatorii paginii nemutati", [("    for (const x of p) window.removeEventListener(x.type, x.listener, true);\n", "")], "wa_coada_trimite.py"),
    ("poarta JS: ascultatorii paginii nepusi la loc", [("  } finally {\n    for (const x of p) window.addEventListener(", "  } finally {\n    if (0) window.addEventListener(")],
     "wa_coada_trimite.py"),
    ("poarta JS: optiunile paginii pierdute", [("{capture: true, passive: x.passive === true, once: x.once === true}", "true")], "wa_coada_trimite.py"),
    ("poarta JS: once pierdut", [("once: x.once === true}", "once: false}")], "wa_coada_trimite.py"),
    ("poarta JS: poarta netrecuta in registru", [("  reg.add(g.f);\n", "")], "wa_coada_trimite.py"),
    ("poarta JS: verificarea din pagina nu cere prima", [(" || s[0].listener !== g.f", "")], "wa_coada_trimite.py"),
    ("poarta JS: verificarea din pagina nu compara optiunile", [(" || s[i + 1].passive !== q[i].passive || s[i + 1].once !== q[i].once", "")],
     "wa_coada_trimite.py"),
    ("poarta JS: poarta orfana acceptata", [("if (p.some(x => reg.has(x.listener))) return", "if (false) return")], "wa_coada_trimite.py"),
    ("executor: ABORT_POARTA_BROWSER socotit netrimis", [('"ABORT_POARTA_BROWSER_NESIGURA")\n# ABORT_POARTA_BROWSER',
                                                          '"ABORT_POARTA_BROWSER_NESIGURA", "ABORT_POARTA_BROWSER")\n# ABORT_POARTA_BROWSER')]),
    ("poarta: ascultator fara functie acceptat", [('if not isinstance(oid, str) or not oid or not isinstance(x.get("passive"), bool)',
                                                    'if not isinstance(x.get("passive"), bool)')], "wa_coada_trimite.py"),
    ("poarta: keyup necontat", [('TIPURI_TASTATURA = ("keydown", "keyup", "keypress")', 'TIPURI_TASTATURA = ("keydown", "keypress")')], "wa_coada_trimite.py"),
    ("poarta: intrare CDP fara useCapture acceptata", [('or not isinstance(x.get("useCapture"), bool): return None\n        if x["type"] in TIPURI_TASTATURA and x["useCapture"]:',
                                                        ': return None\n        if x["type"] in TIPURI_TASTATURA and x.get("useCapture"):')], "wa_coada_trimite.py"),
    ("poarta: T fara fereastra OPRIT", [("min(t0 + buget, acum + fereastra)", "(t0 + buget)")], "wa_coada_trimite.py"),
    ("poarta: T fara bugetul de la creare", [("min(t0 + buget, acum + fereastra)", "(acum + fereastra)")], "wa_coada_trimite.py"),
    ("poarta neinstalata ignorata", [('iesi("ABORT_POARTA_BROWSER_NEINSTALATA', 'print("IGNORAT')], "wa_coada_trimite.py"),
]


def ruleaza_suita(dosar):
    p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(dosar, "test_wa_coada.py")], cwd=dosar, capture_output=True, timeout=900,
                       env={k: v for k, v in os.environ.items() if not k.startswith("WA_COADA_TEST")})
    return p.returncode


def copie(tinta):
    os.makedirs(tinta)
    for n in ("wa_coada.py", "wa_coada_sonda.py", "wa_coada_trimite.py", "test_wa_coada.py"):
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
        for i, (nume, inlocuiri, *fis) in enumerate(MUTANTI):
            d = os.path.join(rad, f"m{i:02d}", "wa_coada"); copie(d)
            cale = os.path.join(d, fis[0] if fis else FISIER)
            with open(cale, "rb") as f: src = f.read().decode("utf-8")
            for vechi, nou in inlocuiri:
                if src.count(vechi) != 1: print(f"MUTANT_INVALID {i:02d} {nume}: textul apare de {src.count(vechi)} ori: {vechi[:60]!r}"); return 2
                src = src.replace(vechi, nou)
            with open(cale, "wb") as f: f.write(src.encode("utf-8"))
            rc = ruleaza_suita(d)
            print(f"{'PRINS ' if rc != 0 else 'SCAPAT'} {i:02d} {nume}")
            scapati += rc == 0
        print(f"MUTANTI: {len(MUTANTI) - scapati}/{len(MUTANTI)} prinsi")
        return 0 if scapati == 0 else 1
    finally:
        shutil.rmtree(rad, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
