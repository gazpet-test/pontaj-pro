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
<div id="main"><footer><div contenteditable="true" id="caseta">ciorna Titi</div></footer></div>
<script>document.getElementById('caseta').focus();
  window.MOD = new URLSearchParams(location.search).get('mod');
  document.getElementById('cautare').addEventListener('input', e => {
    if (MOD === 'refuza') e.target.textContent = 'altceva';
    if (MOD === 'copiaza') document.getElementById('caseta').textContent += ' X'; });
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
        ok("Q12 fara element de cautare: exceptie (timeout), nimic tastat", r.startswith("exceptie"), r)
        b.close()
except Exception as e:
    ok("Q7-Q12 browserul headless (Edge, profil temporar) nu a pornit", False, repr(e)[:300])

print(f"== REZULTAT: {REZ['PASS']} PASS, {REZ['FAIL']} FAIL", flush=True)
sys.exit(REZ["FAIL"])
