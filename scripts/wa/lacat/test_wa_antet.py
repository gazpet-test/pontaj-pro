# Testele identitatii conversatiei (wa_antet.py; Jakarinos r4 P2), fara WhatsApp si fara browser.
#   python -X utf8 test_wa_antet.py      -> iesire = numarul de esecuri
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_antet as A

REZ = {"PASS": 0, "FAIL": 0}


def ok(nume, cond, det=""):
    REZ["PASS" if cond else "FAIL"] += 1
    print(("PASS " if cond else "FAIL ") + nume + ("" if cond else f"   [{det}]"), flush=True)


# Q3: titluri care incep cu termenii vechiului filtru volatil raman identitati intregi, nevide
for t in ("Online SRL", "Typing Services", "Last seen Bistro", "Scrie Corect SRL", "online acum", "Văzut ultima dată", "Înregistrează Studio",
          "Recording Lab", "Click here SA", "Clic aici", "Faceți clic"):
    ok(f"Q3 titlu „{t}” = identitate nevida, intreaga", A.identitate(t) == t, A.identitate(t))
# Q4: contraexemplul r4 — doua conversatii diferite NU trec reverificarea
ok("Q4 „Online SRL” vs „Typing Services”: conversatii diferite", not A.aceeasi(A.identitate("Online SRL"), A.identitate("Typing Services")))
ok("Q4b „Ion” vs „Ion” (starea online / scrie e alt element, necitit): aceeasi", A.aceeasi(A.identitate("Ion"), A.identitate(" Ion ")))
# Q5: identitate goala / lipsa = refuz (nu se compara liste goale)
for t in (None, "", "   ", "​", "‎‏"):
    ok(f"Q5 titlu gol / invizibil {t!r} = fara identitate", A.identitate(t) is None)
ok("Q5b doua identitati lipsa NU sunt „aceeasi conversatie”", not A.aceeasi(A.identitate(""), A.identitate(None)))
ok("Q5c caractere invizibile nu schimba identitatea", A.identitate("Ion​ Pop") == "Ion Pop")
# Q6: numarul conversatiei (--phone), exact
ok("Q6 numar in Detalii contact, cu spatii: potrivit", A.numar_potrivit("40711222333", "Ion", ["+40 711 222 333"]))
ok("Q6b contact nesalvat: numarul e titlul", A.numar_potrivit("40711222333", "+40 711 222 333", []))
ok("Q6c alt numar in detalii: nepotrivit", not A.numar_potrivit("40711222333", "Ion", ["+40 711 222 334"]))
ok("Q6d fara sufix: 711222333 nu e 40711222333", not A.numar_potrivit("40711222333", "Ion", ["+711 222 333"]))
ok("Q6e titlu cu cifre dar nu numar („Firma 711222333”): nepotrivit", not A.numar_potrivit("711222333", "Firma 711222333", []))
ok("Q6f fara detalii si titlu nume: nepotrivit", not A.numar_potrivit("40711222333", "Online SRL", []))
ok("Q6g telefon prea scurt: nepotrivit", not A.numar_potrivit("123", "+123", ["+123"]))

# Q7-Q12 (13.12.2026, incidentul ciornei): cautarea in bara laterala pe o pagina SINTETICA, in Edge headless separat (profil temporar,
# fara WhatsApp, fara retea). Caseta conversatiei deschise are deja o ciorna a altcuiva si FOCUSUL; clicul pe cautare nu muta focusul (ca in
# incident). Metoda veche (click + tastatura) scrie numele in ciorna; cauta() (fill pe element) nu.
PAGINA = """<html><body>
<div id="side"><div contenteditable="true" role="textbox" id="cautare" onmousedown="event.preventDefault()"></div>
  <div id="pane-side"><span title="Gazpet - Poze Lucrari Proiecte">Gazpet - Poze Lucrari Proiecte</span></div></div>
<div id="main"><header><span title="Titi">Titi</span></header><footer><div contenteditable="true" id="caseta">ciorna Titi</div></footer></div>
<script>document.getElementById('caseta').focus();
  window.MOD = new URLSearchParams(location.search).get('mod');
  document.getElementById('cautare').addEventListener('input', e => {
    if (MOD === 'refuza') e.target.textContent = 'altceva';
    if (MOD === 'copiaza') document.getElementById('caseta').textContent += ' X';
    if (MOD === 'nu_goleste' && !e.target.textContent) e.target.textContent = 'ramas';
    if (MOD === 'spatii' && !e.target.textContent) e.target.textContent = String.fromCharCode(160); });
  if (MOD === 'fara_titlu') document.querySelector('#main header').innerHTML = '';
  if (MOD === 'doua') document.getElementById('side').insertAdjacentHTML('afterbegin', '<input type="text" aria-label="Cautati">');
  if (MOD === 'afara') { document.getElementById('cautare').remove(); document.body.insertAdjacentHTML('beforeend', '<input aria-label="Search" id="alt" value="neatins">'); }
  if (MOD === 'doua_casete') document.querySelector('#main footer').insertAdjacentHTML('beforeend', '<div contenteditable="true">alta</div>');
</script></body></html>"""
try:
    from playwright.sync_api import sync_playwright
    import tempfile, pathlib
    f = pathlib.Path(tempfile.mkdtemp()) / "wa_sintetic.html"; f.write_text(PAGINA, encoding="utf-8")
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        pg = b.new_page()
        def deschide(mod=""):
            pg.goto(f.as_uri() + "?mod=" + (mod or "nimic")); pg.wait_for_timeout(200)
        deschide()
        s = pg.locator(A.SEL_CAUTARE).first; s.click(); pg.keyboard.insert_text("Gazpet - Poze Lucrari Proiecte")
        ok("Q7 metoda veche (click + tastatura) cu focusul ramas in caseta: numele ajunge in CIORNA conversatiei (reproduce incidentul)",
           "Gazpet - Poze" in pg.inner_text("#caseta") and pg.inner_text("#cautare") == "", (pg.inner_text("#caseta"), pg.inner_text("#cautare")))
        deschide()
        try: A.cauta(pg, "Gazpet  - Poze Lucrari Proiecte"); r8 = "ok"
        except A.CautareNesigura as e: r8 = "refuz: " + str(e)
        ok("Q8 cauta(): numele in cautare (spatii comprimate), ciorna conversatiei neatinsa",
           r8 == "ok" and pg.inner_text("#cautare") == "Gazpet - Poze Lucrari Proiecte" and pg.inner_text("#caseta") == "ciorna Titi", (pg.inner_text("#cautare"), pg.inner_text("#caseta")))
        A.goleste_cautarea(pg)
        ok("Q9 goleste_cautarea(): cautarea goala, ciorna neatinsa (fara Ctrl+A / Backspace pe focus)", pg.inner_text("#cautare").strip() == "" and pg.inner_text("#caseta") == "ciorna Titi",
           (pg.inner_text("#cautare"), pg.inner_text("#caseta")))
        deschide("refuza")
        try: A.cauta(pg, "Gazpet - Poze Lucrari Proiecte"); r = "trecut"
        except A.CautareNesigura as e: r = "refuz"
        ok("Q10 cautarea nu contine textul cerut dupa fill: CautareNesigura (unealta se opreste)", r == "refuz", r)
        deschide("copiaza")
        try: A.cauta(pg, "Gazpet - Poze Lucrari Proiecte"); r = "trecut"
        except A.CautareNesigura as e: r = "refuz"
        ok("Q11 ciorna conversatiei deschise s-a schimbat in timpul cautarii: CautareNesigura", r == "refuz", r)
        deschide()
        pg.locator("#cautare").click()                                # clicul nu muta focusul (onmousedown preventDefault)
        ok("Q13 are_focus(): fals pe cautare (focusul a ramas in caseta), adevarat pe caseta",
           not A.are_focus(pg.locator("#cautare")) and A.are_focus(pg.locator("#caseta")))
        pg.goto("about:blank"); pg.set_content('<div id="side"></div>')
        try: A.cauta(pg, "x", asteptare_ms=1500); r = "trecut"
        except A.CautareNesigura: r = "refuz"
        except Exception as e: r = "exceptie " + type(e).__name__
        ok("Q12 fara element de cautare: CautareNesigura (nu alta exceptie), nimic tastat", r == "refuz", r)
        def incearca(fn):
            try: fn(); return "trecut"
            except A.CautareNesigura as e: return "refuz"
            except Exception as e: return "exceptie " + type(e).__name__
        deschide("afara")
        r = incearca(lambda: A.cauta(pg, "Gazpet", asteptare_ms=1500))
        ok("Q14 doar un input „Search” in afara #side: refuz, inputul strain neatins", r == "refuz" and pg.input_value("#alt") == "neatins", (r, pg.input_value("#alt")))
        deschide("doua")
        r = incearca(lambda: A.cauta(pg, "Gazpet"))
        ok("Q15 doua casete de cautare vizibile in #side: refuz (ambiguu), nimic completat", r == "refuz" and pg.inner_text("#cautare").strip() == "", r)
        deschide("doua_casete")
        r = incearca(lambda: A.cauta(pg, "Gazpet"))
        ok("Q16 doua casete de conversatie vizibile: refuz (ciorna nu se poate dovedi)", r == "refuz", r)
        deschide("nu_goleste"); A.cauta(pg, "Gazpet")
        r = incearca(lambda: A.goleste_cautarea(pg))
        ok("Q17 golirea cautarii neconfirmata (valoarea ramane): refuz", r == "refuz", r)
        deschide(); cas = pg.locator("#caseta"); pg.locator("#cautare").focus()
        r = incearca(lambda: A.scrie(pg, cas, "TEXT", titlu="Titi"))
        ok("Q18 scrie() cu focusul in afara casetei tinta: refuz, nimic tastat", r == "refuz" and "TEXT" not in pg.inner_text("#caseta") and "TEXT" not in pg.inner_text("#cautare"), r)
        cas.focus(); r1 = incearca(lambda: A.scrie(pg, cas, " TEXT", titlu="Titi"))
        pg.evaluate("document.querySelector('#main header span').setAttribute('title', 'Alt grup')")
        r2 = incearca(lambda: A.tasta(pg, cas, "Backspace", titlu="Titi"))
        deschide("fara_titlu")
        r = incearca(lambda: A.cauta(pg, "Gazpet"))
        ok("Q20 conversatie deschisa fara titlu citibil: cauta() refuza (identitatea nu se poate dovedi)", r == "refuz", r)
        deschide(); cas = pg.locator("#caseta"); cas.focus()
        r = incearca(lambda: A.tasta(pg, cas, "Backspace", titlu="Titi", asteptat="alt text"))
        ok("Q21 tasta() cu textul casetei diferit de cel asteptat: refuz, nimic sters", r == "refuz" and pg.inner_text("#caseta") == "ciorna Titi", (r, pg.inner_text("#caseta")))
        deschide("fara_titlu"); cas = pg.locator("#caseta"); cas.focus()
        r = incearca(lambda: A.tasta(pg, cas, "Backspace", titlu=None))
        ok("Q22 tasta() fara titlul conversatiei tinta (None, pagina fara titlu): refuz", r == "refuz" and pg.inner_text("#caseta") == "ciorna Titi", r)
        deschide(); cas = pg.locator("#caseta"); cas.focus()
        r = incearca(lambda: A.tasta(pg, cas, "End", titlu="Titi", asteptat="ciorna Titi"))
        ok("Q22b tasta() cu titlul, focusul si textul exacte: apasat", r == "trecut", r)
        deschide("spatii"); A.cauta(pg, "Gazpet")
        r = incearca(lambda: A.goleste_cautarea(pg))
        ok("Q23 golirea lasa doar spatii: refuz (exact goala)", r == "refuz", r)
        deschide(); cas = pg.locator("#caseta"); cas.focus()
        r1 = incearca(lambda: A.scrie(pg, cas, " TEXT", titlu="Titi"))
        pg.evaluate("document.querySelector('#main header span').setAttribute('title', 'Alt grup')")
        r2 = incearca(lambda: A.tasta(pg, cas, "Backspace", titlu="Titi"))
        ok("Q19 scrie() cu focus si titlul corect: tastat; tasta() dupa schimbarea conversatiei: refuz, nimic sters",
           r1 == "trecut" and r2 == "refuz" and "TEXT" in pg.inner_text("#caseta") and "ciorna Titi" in pg.inner_text("#caseta"), (r1, r2, pg.inner_text("#caseta")))
        b.close()
except Exception as e:
    ok("Q7-Q12 browserul headless (Edge, profil temporar) nu a pornit", False, repr(e)[:300])

print(f"== REZULTAT: {REZ['PASS']} PASS, {REZ['FAIL']} FAIL", flush=True)
sys.exit(REZ["FAIL"])
