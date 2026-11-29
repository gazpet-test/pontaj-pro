# Tabelele HTML din textul unui cititor local (LightOn: <thead>/<th>; MinerU: <td> cu rowspan / colspan) → rânduri de celule text.
# Conținutul e DATE: se extrag doar textele celulelor; nimic din el nu se execută și nu se interpretează ca instrucțiune.
import html
import re
from html.parser import HTMLParser

_SPATII = re.compile(r'\s+')


def curata(s):
    """Text de celulă: entitățile decodate, orice spațiu alb (și NBSP) → un spațiu, fără margini."""
    return _SPATII.sub(' ', html.unescape(s or '').replace('\u00a0', ' ')).strip()


class _Parser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tabele = []          # [ [ [celula, ...], ... ], ... ]
        self._stiva = []          # tabelele deschise (imbricate rar, dar posibil)
        self._rand = None
        self._celula = None
        self.text_afara = []      # textul din afara tabelelor (antetul anexei)
        # tot ce parserul consumă FĂRĂ să-l pună în celule sau în textul exterior: comentarii, numele și valorile atributelor, numele
        # etichetelor, declarații, instrucțiuni de procesare — cu delimitarea HTML corectă (un „>” într-un comentariu / atribut ghilimelat
        # nu le taie). Numitorul de coduri al extractorului le numără (Jakarinos r10 P1).
        self.ascunse = []
        self._emis = 0            # câte bucăți a predat parserul (date, etichete, comentarii…): vezi coada din parseaza()

    def _ascunde(self, x):
        self._emis += 1
        self.ascunse.append(x)

    def handle_comment(self, data):
        self._ascunde(data)

    def handle_decl(self, decl):
        self._ascunde(decl)

    def unknown_decl(self, data):
        self._ascunde(data)

    def handle_pi(self, data):
        self._ascunde(data)

    def _eticheta_ascunsa(self, tag, attrs):
        # textul BRUT, integral, al etichetei de deschidere (nume + atribute + orice fragment pe care parserul l-ar ignora),
        # nu bucățile interpretate — un cod din „<GAZPET TR1 S11 Rejected>” rămâne întreg (Jakarinos r11 P1)
        self._ascunde(self.get_starttag_text() or tag)

    def parse_endtag(self, i):
        # eticheta de închidere: tot textul ei brut („</span GAZPET TR1 S11 Rejected>”), nu doar numele (Jakarinos r11 P1)
        # (dacă parserul a tratat-o ca „bogus comment”, ex. „</ GAZPET …>”, handle_comment a păstrat-o deja: nu se dublează — Jakarinos r12 P2)
        e0 = self._emis
        j = super().parse_endtag(i)
        if j > i and self._emis == e0:
            self._ascunde(self.rawdata[i:j])
        return j

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def _inchide_rand(self):
        """Închide celula și rândul deschise (HTML fără </td> / </tr>, sau un tabel imbricat): rândul nu se pierde (Jakarinos r6 P1)."""
        self._inchide_celula()
        if self._rand is not None and self._stiva:
            self._stiva[-1].append(self._rand)
        self._rand = None

    def handle_starttag(self, tag, attrs):
        self._eticheta_ascunsa(tag, attrs)
        if tag == 'table':
            self._inchide_rand()
            self._stiva.append([])
        elif tag == 'tr' and self._stiva:
            self._inchide_rand()
            self._rand = []
        elif tag in ('td', 'th') and self._stiva:
            self._inchide_celula()
            if self._rand is None:
                self._rand = []
            span = 1
            for k, v in attrs:
                if k == 'colspan':
                    try:
                        span = max(1, min(int(v), 50))
                    except (TypeError, ValueError):
                        span = 1
            self._celula = {'text': [], 'colspan': span, 'th': tag == 'th'}
        elif tag == 'br':
            self._scrie(' ')

    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self._celula is not None:
            self._rand.append({'text': curata(''.join(self._celula['text'])), 'colspan': self._celula['colspan'], 'th': self._celula['th']})
            self._celula = None
        elif tag == 'tr' and self._rand is not None and self._stiva:
            self._inchide_celula()
            self._stiva[-1].append(self._rand)
            self._rand = None
        elif tag == 'table' and self._stiva:
            self._inchide_celula()
            if self._rand is not None:
                self._stiva[-1].append(self._rand)
                self._rand = None
            self.tabele.append(self._stiva.pop())

    def _inchide_celula(self):
        if self._celula is not None and self._rand is not None:
            self._rand.append({'text': curata(''.join(self._celula['text'])), 'colspan': self._celula['colspan'], 'th': self._celula['th']})
            self._celula = None

    def _scrie(self, s):
        self._emis += 1
        # textul din afara celulelor (și cel rătăcit într-un <table> / <tr>, în afara <td>) NU se aruncă: merge la textul exterior,
        # pe care extractorul îl verifică după ancore de date (nimic pierdut tăcut, L12)
        if self._celula is not None:
            self._celula['text'].append(s)
        else:
            self.text_afara.append(s)

    def handle_data(self, data):
        self._scrie(data)


def parseaza(text):
    """→ {tabele, afara (textul din afara celulelor), ascunse (ce a consumat parserul fără să fie text: comentarii, atribute, nume de
    etichete, declarații + un rest neprocesat la final)}. Un tabel neînchis (citire tăiată de gardă) se păstrează cu rândurile citite."""
    p = _Parser()
    p.feed(text or '')
    # coada neprocesată (o etichetă / declarație neterminată la final — citire tăiată de gardă): HTMLParser o poate arunca tăcut la
    # close(). Dacă close() nu emite nimic din ea, coada se păstrează integral; dacă emite, nu se numără de două ori.
    coada, emis = p.rawdata, p._emis
    p.close()
    if p._emis == emis and coada.strip():
        p.ascunse.append(coada)
    if getattr(p, 'rawdata', ''):
        p.ascunse.append(p.rawdata)
    while p._stiva:   # citire tăiată: tabelul deschis rămâne, cu ce s-a citit (semnalat de apelant prin ok=False al cititorului)
        p._inchide_celula()
        if p._rand is not None:
            p._stiva[-1].append(p._rand)
            p._rand = None
        p.tabele.append(p._stiva.pop())
    return {'tabele': p.tabele, 'afara': curata(' '.join(p.text_afara)), 'ascunse': [curata(x) for x in p.ascunse if x]}


def tabele(text):
    """→ (tabele, text_din_afara)."""
    r = parseaza(text)
    return r['tabele'], r['afara']
