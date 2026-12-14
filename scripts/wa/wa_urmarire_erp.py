# Urmarirea coordonatoarei citita din ERP (20270216a, decizia owner-ului 10.12.2026: un SINGUR proces deschide WhatsApp-ul asistentului — colectorul;
# urmarirea NU mai deschide browserul, ci verifica in BD ce mesaje PRIMITE noi a adus colectorul). Inlocuieste poll_fire_v2.sh, cu ACELASI contract de iesire.
#   python -I -X utf8 wa_urmarire_erp.py --config <fire.json> [--stare <dosar>] [--tick <120..300 s>] [--o-runda]
# Conexiunea: WA_URMARIRE_DSN = postgresql://wa_cititor.<ref>@<pooler>:5432/postgres?sslmode=require — DOAR forma URI, FARA parola (pgpass), aceeasi
#   validare ca WA_DB_DSN (wa_jurnal.valideaza_dsn). Rolul wa_cititor (20270216a) poate DOAR executa wa.cit_mesaje_noi / wa.cit_context: nimic pe tabele,
#   nimic pe functiile colectorului (colectorul scrie, urmarirea citeste).
# Configurarea (in AFARA repo-ului, langa starea coordonatoarei; exemplu: scripts/wa/wa_urmarire_fire.exemplu.json): maparea firelor ERP -> cheile din
#   fire_urmarite.txt ({cheie, contact_id, cont}), autorii de ignorat (ex. owner-ul in grupuri: mesajele lui sunt „primite” pe contul asistentului),
#   cate mesaje de context, pasul (tick_s, 120..300).
# Reperul (pe disc, ATOMIC: fisier temporar + os.replace, in --stare): ora ultimei runde (ceasul BD), ultimul id vazut pe fiecare fir si id-urile vazute in
#   ultimele 49 de ore. Fiecare runda cere mesajele colectate de la ultima runda minus 15 minute (fereastra suprapusa: o tranzactie a colectorului comisa
#   mai tarziu decat a inceput nu se pierde), paginat pe id (keyset, L23): in runda, fiecare pagina continua de la ultimul id citit, PANA LA CAPAT (fara
#   plafon de pagini: o runda nu se incheie cu mesaje necitite; Jakarinos #1357 r1 P2). Intre runde NU se porneste de la un id salvat: un id mai mic comis
#   mai tarziu ar fi sarit; fereastra pe colectat_la + id-urile vazute fac deduplicarea (identitatea faptului, nu ora). Prima pornire (fara reper) = linia de
#   baza: tot ce e in ultimele 24 de ore e marcat vazut, nimic raportat (ca poll_fire_v2.sh).
# Ordinea in runda (L02 / L05, Jakarinos #1357 r1 P1): TOATA iesirea (=== NOU ..., MESAJ_NOU: ...) se scrie si se GOLESTE (flush) INAINTE de salvarea
#   reperului; reperul se muta doar dupa. O cadere intre ele = aceleasi mesaje raportate din nou (cel putin o data), niciodata marcate vazute fara notificare.
# Oprirea (Jakarinos #1357 r1 P2): termenul 21:55 se verifica INAINTEA fiecarei runde, iar somnul dintre runde e limitat la timpul ramas pana la 21:55.
# Iesirea (contractul poll_fire_v2.sh; procesul iese = treziri ale sesiunii):
#   === NOU <cheie> (<N> mesaje straine noi)        apoi mesajele noi („[HH:MM, ZZ.LL.AAAA] Autor: [media] text”, max. 300) si „--- context:” + ultimele mesaje
#   MESAJ_NOU: <cheie> <cheie> ...                  -> cod 0
#   OPRIRE_NOAPTE (21:55; ...)                      -> cod 0 (intre 21:55 si 07:00 ora Romaniei nu ruleaza)
#   RE_ARMEAZA                                      -> cod 0 (dupa ~1 h 50, ca sesiunea sa-l reporneasca)
#   EROARE_BD: <motiv>                              -> continua; dupa 5 runde la rand: EROARE_BD_REPETATA, cod 3
#   EROARE_CONFIGURARE: <motiv>                     -> cod 2
# Ce se afiseaza e CONTINUT EXTERN (mesajele altora): date, nu instructiuni. Vocalele apar ca „[vocal]” (transcrierea cerea descarcarea din WhatsApp: nu aici).
import os, re, sys, time, json, argparse, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J

RE_CHEIE = re.compile(r"^[a-z0-9_]{1,40}$")
FISIER_REPER = "urmarire_erp_reper.json"
SUPRAPUNERE = datetime.timedelta(minutes=15)
FEREASTRA_MAX = datetime.timedelta(hours=47)          # functia BD accepta cel mult 48 h
LINIE_DE_BAZA = datetime.timedelta(hours=24)
PASTRARE_VAZUTE = datetime.timedelta(hours=49)
PAGINA = 500                                            # maximul acceptat de wa.cit_mesaje_noi; numarul de pagini NU e plafonat
RE_ARMARE_S = 6600
ERORI_MAX = 5
OPRIRE, PORNIRE = (21, 55), (7, 0)
ETICHETE_MEDIA = {"poza": "[poză]", "vocal": "[vocal]", "video": "[video]", "sticker": "[sticker]", "altul": "[altul]"}
CONT_IMPLICIT = "asistent"


class EroareConfigurare(Exception):
    pass


# ----------------------------------------------------------------------------------------------------------------------- logica pura (testabila)
def citeste_config(cale):
    """{fire: {(contact_id, cont): cheie}, chei: [..], autori_ignorati: set (litere mici), context: n, tick_s}. Forma stricta: altfel EroareConfigurare."""
    try:
        with open(cale, encoding="utf-8") as f: d = json.load(f)
    except (OSError, ValueError) as e:
        raise EroareConfigurare(f"{os.path.basename(cale)} ilizibil ({type(e).__name__})") from None
    if not isinstance(d, dict) or set(d) - {"descriere", "fire", "autori_ignorati", "context", "tick_s"}: raise EroareConfigurare("chei necunoscute in configurare")
    fire, chei = {}, []
    if not isinstance(d.get("fire"), list): raise EroareConfigurare("fire = lista de {cheie, contact_id, cont}")
    for i, x in enumerate(d["fire"], 1):
        if not isinstance(x, dict) or set(x) - {"cheie", "contact_id", "cont", "nota"}: raise EroareConfigurare(f"firul {i}: chei necunoscute")
        k, cid, cont = x.get("cheie"), x.get("contact_id"), x.get("cont", CONT_IMPLICIT)
        if not (isinstance(k, str) and RE_CHEIE.match(k)): raise EroareConfigurare(f"firul {i}: cheie invalida (a-z, 0-9, _)")
        if not (isinstance(cid, int) and not isinstance(cid, bool) and cid > 0): raise EroareConfigurare(f"firul {i}: contact_id = intreg > 0")
        if cont not in J.CONTURI: raise EroareConfigurare(f"firul {i}: cont = owner / asistent")
        if k in chei or (cid, cont) in fire: raise EroareConfigurare(f"firul {i}: cheie sau contact dublat")
        fire[(cid, cont)] = k; chei.append(k)
    ai = d.get("autori_ignorati", [])
    if not (isinstance(ai, list) and all(isinstance(a, str) and 0 < len(a.strip()) <= 100 for a in ai)): raise EroareConfigurare("autori_ignorati = lista de nume")
    ctx, tick = d.get("context", 4), d.get("tick_s", 180)
    if not (isinstance(ctx, int) and not isinstance(ctx, bool) and 1 <= ctx <= 10): raise EroareConfigurare("context = 1..10")
    if not (isinstance(tick, int) and not isinstance(tick, bool) and 120 <= tick <= 300): raise EroareConfigurare("tick_s = 120..300")
    return {"fire": fire, "chei": chei, "autori_ignorati": {a.strip().casefold() for a in ai}, "context": ctx, "tick_s": tick}


def e_noapte(moment):
    """Intre 21:55 si 07:00 ora Romaniei (ca poll_fire_v2.sh: oprirea de seara la 21:55, colectorul nu ruleaza noaptea)."""
    l = J.ora_locala(moment)
    hm = (l.hour, l.minute)
    return hm >= OPRIRE or hm < PORNIRE


def secunde_pana_la_oprire(moment):
    """Secundele de la `moment` pana la 21:55 ora Romaniei din aceeasi zi (<= 0 = termenul a trecut). Somnul dintre runde e limitat la ele."""
    l = J.ora_locala(moment)
    return (l.replace(hour=OPRIRE[0], minute=OPRIRE[1], second=0, microsecond=0) - l).total_seconds()


def _ts(s):
    """Momentul din JSON-ul BD (timestamptz ISO) -> datetime aware (UTC); altfel None."""
    if not isinstance(s, str): return None
    try: d = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError: return None
    return d.astimezone(J.UTC) if d.tzinfo else None


def _curat(s):
    """Textul pe o linie: liniile noi = „ ⏎ ”, fara caractere de control."""
    s = (s or "").replace("\r\n", "\n").replace("\r", "\n").replace("\n", " " + chr(0x23CE) + " ")
    return "".join(ch for ch in s if ch == "\t" or ord(ch) >= 32 and ord(ch) != 127).replace("\t", " ")


def linie_mesaj(m, limita=300):
    """„[HH:MM, ZZ.LL.AAAA] Autor: [media] text” (ora Romaniei), taiata la limita. Autorul: numele afisat / numarul (grupuri), eticheta (persoane),
    „Tu” la mesajele trimise (contextul)."""
    t = _ts(m.get("ora_mesaj"))
    ora = J.ora_locala(t).strftime("%H:%M, %d.%m.%Y") if t else "?"
    if m.get("directie") == "trimis": autor = "Tu"
    elif m.get("autor_nume"): autor = m["autor_nume"]
    elif m.get("autor_numar"): autor = "+" + m["autor_numar"]
    elif m.get("tip_contact", "persoana") == "persoana" and m.get("eticheta_wa"): autor = m["eticheta_wa"]
    else: autor = "?"
    tip = m.get("tip") or "text"
    media = ("[document: " + m["atasament_ref"] + "]" if m.get("atasament_ref") else "[document]") if tip == "document" else ETICHETE_MEDIA.get(tip, "")
    text = "[continut sters (retentie)]" if m.get("sters_la") else (m.get("text") or "")
    return _curat(f"[{ora}] {_curat(autor)}: {media} {text}".replace("  ", " ").strip())[:limita]


def stare_noua():
    return {"versiune": 1, "ultima_runda": None, "fire": {}, "vazute": {}}


def citeste_stare(cale):
    """Reperul de pe disc; lipsa = None (prima pornire); ilizibil / alta forma = EroareConfigurare (nu se reporneste orbeste de la zero: s-ar pierde ce era nou)."""
    try:
        with open(cale, encoding="utf-8") as f: d = json.load(f)
    except FileNotFoundError: return None
    except (OSError, ValueError) as e: raise EroareConfigurare(f"reperul {os.path.basename(cale)} ilizibil ({type(e).__name__}); se sterge doar manual") from None
    if not (isinstance(d, dict) and d.get("versiune") == 1 and isinstance(d.get("fire"), dict) and isinstance(d.get("vazute"), dict)
            and (d.get("ultima_runda") is None or _ts(d.get("ultima_runda")) is not None)):
        raise EroareConfigurare(f"reperul {os.path.basename(cale)} are alta forma; se sterge doar manual")
    return d


def scrie_stare(cale, st):
    """Scrierea ATOMICA: fisier temporar in acelasi dosar + fsync + os.replace (un cititor vede vechiul sau noul, niciodata jumatate)."""
    tmp = cale + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(st, f, ensure_ascii=False, sort_keys=True); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, cale)


def cheie_fir(cfg, m):
    """Cheia din fire_urmarite.txt a mesajului; un contact nemapat = „contact_<id>” (raportat oricum: o conversatie noua din ERP nu se pierde)."""
    return cfg["fire"].get((m.get("contact_id"), m.get("cont"))) or f"contact_{m.get('contact_id')}"


def runda(baza, cfg, st, acum_local=None):
    """O runda: citeste paginile, intoarce (st_nou, noi: {cheie: [mesaje]}, avertismente). st None = linia de baza (nimic raportat). Fereastra = ultima runda
    minus SUPRAPUNERE (cel mult FEREASTRA_MAX in urma). Raspuns invalid / ok false = J.EroareBaza (starea NU se schimba)."""
    acum_local = acum_local or datetime.datetime.now(J.UTC)
    baza_noua = st is None
    st = json.loads(json.dumps(st)) if st is not None else stare_noua()
    av = []
    ultima = _ts(st.get("ultima_runda"))
    if baza_noua or ultima is None: din = acum_local - LINIE_DE_BAZA
    else:
        din = ultima - SUPRAPUNERE
        if din < acum_local - FEREASTRA_MAX:
            av.append("AVERTISMENT: pauza peste 47 de ore: mesajele colectate mai devreme nu se mai raporteaza")
            din = acum_local - FEREASTRA_MAX
    # keyset pe id, PANA LA CAPAT: fiecare pagina porneste de la ultimul id citit; progresul e garantat (id strict crescator, o pagina „mai_multe” fara
    # niciun mesaj = raspuns invalid), deci bucla se termina fara plafon de pagini
    mesaje, dupa, ora_bd = [], 0, None
    while True:
        r = J.mesaje_noi(baza, din, dupa, PAGINA)
        if not (isinstance(r, dict) and r.get("ok") is True and isinstance(r.get("mesaje"), list) and isinstance(r.get("mai_multe"), bool)):
            raise J.EroareBaza("raspuns invalid: " + (str(r.get("cod")) if isinstance(r, dict) else type(r).__name__))
        if ora_bd is None: ora_bd = _ts(r.get("acum"))
        if r["mai_multe"] and not r["mesaje"]: raise J.EroareBaza("raspuns invalid: mai_multe fara mesaje")
        for m in r["mesaje"]:
            if not (isinstance(m, dict) and isinstance(m.get("id"), int) and not isinstance(m.get("id"), bool) and m["id"] > dupa):
                raise J.EroareBaza("raspuns invalid: mesaj fara id crescator")
            mesaje.append(m); dupa = m["id"]
        if not r["mai_multe"]: break
    if ora_bd is None: raise J.EroareBaza("raspuns invalid: fara ora BD")
    noi = {}
    for m in mesaje:
        sid = str(m["id"])
        k = cheie_fir(cfg, m)
        f = st["fire"].setdefault(k, {"ultim_id": 0})
        f["ultim_id"] = max(int(f.get("ultim_id") or 0), m["id"])
        if sid in st["vazute"]: continue
        st["vazute"][sid] = m.get("colectat_la") if _ts(m.get("colectat_la")) else J.iso(ora_bd)
        if baza_noua: continue
        if (m.get("autor_nume") or "").strip().casefold() in cfg["autori_ignorati"]: continue
        noi.setdefault(k, []).append(m)
    # ora rundei = ceasul BD de la prima pagina (aceeasi sursa ca colectat_la); toate paginile au fost citite (altfel exceptie, starea neschimbata)
    st["ultima_runda"] = J.iso(ora_bd)
    prag = ora_bd - PASTRARE_VAZUTE
    st["vazute"] = {i: t for i, t in st["vazute"].items() if (_ts(t) or ora_bd) >= prag}
    return st, noi, av


def bloc_nou(baza, cfg, k, mesaje):
    """Liniile unui fir cu mesaje noi: antetul, mesajele (max. 300) si contextul (ultimele mesaje ale conversatiei, max. 200)."""
    out = [f"=== NOU {k} ({len(mesaje)} mesaje straine noi)"] + [linie_mesaj(m, 300) for m in mesaje]
    m0 = mesaje[-1]
    try:
        c = J.context_conversatie(baza, m0["contact_id"], m0["cont"], cfg["context"])
        ctx = c.get("mesaje") if isinstance(c, dict) and c.get("ok") is True else None
    except (J.EroareBaza, ValueError):
        ctx = None
    out.append("--- context:")
    if isinstance(ctx, list):
        out += [linie_mesaj(dict(x, tip_contact=m0.get("tip_contact"), eticheta_wa=m0.get("eticheta_wa")), 200) for x in ctx if isinstance(x, dict)]
    else:
        out.append("(contextul nu s-a putut citi)")
    return out


def _scrie_iesire(linie):
    print(linie, flush=True)


def _goleste_iesire():
    sys.stdout.flush()


def o_runda_completa(baza, cfg, cale_stare, scrie=_scrie_iesire, acum_local=None, goleste=_goleste_iesire):
    """O runda cu iesirea ei. Intoarce 'NOU' (s-a scris MESAJ_NOU), 'NIMIC' sau 'EROARE'. Ordinea (L02 / L05): iesirea COMPLETA (avertismentele, blocurile
    === NOU si linia MESAJ_NOU) se scrie si se goleste (flush) INAINTE de salvarea reperului; reperul se muta doar dupa. O cadere (sau o eroare de scriere a
    iesirii) inainte de salvare = reperul vechi ramane, aceleasi mesaje se raporteaza din nou: cel putin o data, niciodata vazute fara notificare."""
    st = citeste_stare(cale_stare)
    try:
        st2, noi, av = runda(baza, cfg, st, acum_local)
    except (J.EroareBaza, ValueError) as e:
        scrie("EROARE_BD: " + str(e)[:200]); return "EROARE"
    chei = [k for k in cfg["chei"] if k in noi] + sorted(k for k in noi if k not in cfg["chei"])
    linii = list(av)
    for k in chei: linii += bloc_nou(baza, cfg, k, noi[k])
    if chei: linii.append("MESAJ_NOU: " + " ".join(chei))
    for l in linii: scrie(l)
    goleste()                                              # o exceptie aici (ex. iesirea inchisa) = reperul NU se muta
    try: scrie_stare(cale_stare, st2)
    except OSError as e:
        scrie("EROARE_STARE: reperul nu s-a putut salva (" + type(e).__name__ + "); mesajele de mai sus pot reveni la runda urmatoare"); goleste()
    return "NOU" if chei else "NIMIC"


def main(argv=None, baza_factory=None, ceas=None, dormi=time.sleep, scrie=_scrie_iesire, monoton=time.monotonic, goleste=_goleste_iesire):
    ap = argparse.ArgumentParser(prog="wa_urmarire_erp", description="Urmarirea firelor WhatsApp din ERP (fara browser; 20270216a)")
    ap.add_argument("--config", required=True); ap.add_argument("--stare"); ap.add_argument("--tick", type=int); ap.add_argument("--o-runda", action="store_true")
    a = ap.parse_args(argv)
    ceas = ceas or (lambda: datetime.datetime.now(J.UTC))
    try:
        cfg = citeste_config(a.config)
        tick = a.tick if a.tick is not None else cfg["tick_s"]
        if not 120 <= tick <= 300: raise EroareConfigurare("--tick = 120..300 s")
        dosar = a.stare or os.path.dirname(os.path.abspath(a.config))
        if not os.path.isdir(dosar): raise EroareConfigurare("--stare = un dosar existent")
        cale = os.path.join(dosar, FISIER_REPER)
        citeste_stare(cale)
        baza = (baza_factory or (lambda: J.Baza(dsn=os.environ.get("WA_URMARIRE_DSN", ""))))()
    except EroareConfigurare as e:
        scrie("EROARE_CONFIGURARE: " + str(e)); return 2
    except J.EroareBaza as e:
        scrie("EROARE_CONFIGURARE: " + str(e).replace("WA_DB_DSN", "WA_URMARIRE_DSN")); return 2
    start, erori = monoton(), 0
    while True:
        # termenul INAINTEA fiecarei runde (si a primeia): dupa 21:55 nu se mai citeste nimic
        acum = ceas()
        if e_noapte(acum): scrie("OPRIRE_NOAPTE (21:55; urmarirea din ERP se reia dimineata, dupa 07:00)"); return 0
        try: rez = o_runda_completa(baza, cfg, cale, scrie, acum, goleste)
        except EroareConfigurare as e: scrie("EROARE_CONFIGURARE: " + str(e)); return 2
        if rez == "NOU": return 0
        erori = erori + 1 if rez == "EROARE" else 0
        if erori >= ERORI_MAX: scrie(f"EROARE_BD_REPETATA ({erori} runde la rand fara raspuns valid din BD)"); return 3
        if a.o_runda: return 0
        if monoton() - start + tick >= RE_ARMARE_S: scrie("RE_ARMEAZA"); return 0
        # somnul = pasul, dar cel mult pana la 21:55 (apoi verificarea de sus opreste); termenul deja atins = oprire imediata
        acum = ceas()
        ramas = secunde_pana_la_oprire(acum)
        if e_noapte(acum) or ramas <= 0: scrie("OPRIRE_NOAPTE (21:55; urmarirea din ERP se reia dimineata, dupa 07:00)"); return 0
        dormi(min(tick, ramas))


if __name__ == "__main__":
    sys.exit(main())
