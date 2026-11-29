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

    def _inchide_rand(self):
        """Închide celula și rândul deschise (HTML fără </td> / </tr>, sau un tabel imbricat): rândul nu se pierde (Jakarinos r6 P1)."""
        self._inchide_celula()
        if self._rand is not None and self._stiva:
            self._stiva[-1].append(self._rand)
        self._rand = None

    def handle_starttag(self, tag, attrs):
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
        # textul din afara celulelor (și cel rătăcit într-un <table> / <tr>, în afara <td>) NU se aruncă: merge la textul exterior,
        # pe care extractorul îl verifică după ancore de date (nimic pierdut tăcut, L12)
        if self._celula is not None:
            self._celula['text'].append(s)
        else:
            self.text_afara.append(s)

    def handle_data(self, data):
        self._scrie(data)


def tabele(text):
    """→ (tabele, text_din_afara). Un tabel neînchis (citire tăiată de gardă) se păstrează cu rândurile citite până acolo."""
    p = _Parser()
    p.feed(text or '')
    p.close()
    while p._stiva:   # citire tăiată: tabelul deschis rămâne, cu ce s-a citit (semnalat de apelant prin ok=False al cititorului)
        p._inchide_celula()
        if p._rand is not None:
            p._stiva[-1].append(p._rand)
            p._rand = None
        p.tabele.append(p._stiva.pop())
    return p.tabele, curata(' '.join(p.text_afara))
