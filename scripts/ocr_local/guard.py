"""012: immutable raw output, empty-cell-collapsed detection view only."""
import re, html, hashlib, collections
from .guard_base import Guard as PriorGuard
from .guard_legacy import repetition_reason, repeated_table_row
VERSION='empty-cells-v6-td-consecutive-rawrows-pipelineimg-tablerows'
POLICY={'last_cells_without_nonempty':600,'repeated_block_chars':200,'repeated_block_occurrences':4,'diversity_tokens_gt':3000,'diversity_chars_lt':100}
CELL=re.compile(r'<td\b([^>]*)>(.*?)</td\s*>',re.I|re.S)
MARK=''
# Decupajele puse de pipeline-ul MinerU (mineru_vl_utils: mask_and_encode_table_image -> replace_table_image_tokens) apar ca
# <img src="data:image/jpeg;base64,..."/>: zeci de KB cu ~65 de caractere distincte -> unique_chars suna fals.
# Scutirea e pe PROVENIENTA: `imagini` = payload-urile inregistrate la codificare (read.read_mineru), fiecare scos din vedere de cel mult
# atatea ori de cate a fost codificat. Fara inregistrare (LightOn, alta versiune a bibliotecii) nu se scoate nimic (= v4).
IMG_PIPELINE=re.compile(r'<img src="data:image/jpeg;base64,([A-Za-z0-9+/]+={0,2})"/>')
def empty(m):
 # Strict whitespace/entity-only body; nested markup and semantic attributes stay.
 return not re.search(r'\b(?:title|alt|aria-label|data-value)\s*=',m[1],re.I) and not html.unescape(m[2]).strip()
def _fara_imagini(text,imagini):
 n_img=0
 if imagini:
  ramase=collections.Counter(imagini)
  def scoate(m):
   nonlocal n_img
   if ramase[m[1]]<=0:return m[0]
   ramase[m[1]]-=1;n_img+=1;return '<img src="data:image/jpeg;base64,"/>'
  text=IMG_PIPELINE.sub(scoate,text)
 return text,n_img
def view(text,imagini=None):
 return _mascheaza(*_fara_imagini(text,imagini))
def _mascheaza(text,n_img):
 cells=list(CELL.finditer(text)); flags=[empty(m) for m in cells]
 masked=CELL.sub(lambda m:MARK if empty(m) else m[0],text)
 # Collapse adjacent empty cells across structural row boundaries, including
 # empty rows. Preserve every nonempty cell verbatim, including zero/dash.
 gap=r'(?:\s|\\n|\\r|\\t|</?tr\b[^>]*>)*'
 masked=re.sub(MARK+r'(?:'+gap+MARK+r')+',MARK,masked,flags=re.I)
 return masked,{'complete_cells':len(cells),'empty_cells':sum(flags),'last600_all_empty':len(flags)>=600 and all(flags[-600:]),'collapsed_markers':masked.count(MARK),'pipeline_images_stripped':n_img}
# v6 (28.11.2026, buletinele NDT): garda semantica (bloc de 200 x4, caractere unice) citeste tabelele RAND CU RAND, ca un registru scris
# de mana. Anexele au un rand pe sudura, aproape identic cu vecinii (`GAZPET TR1 S148 | Acc. Gazpet pipe book | - ... | Accepted | data`):
# randul cu marcaj are > 200 de caractere intre doua chei, deci blocul de 200 se repeta fara cheie si garda taia tabele corecte.
# Fiecare rand INCHIS si simplu (<tr> cu celule <td>/<th> despartite doar de spatii, atribute doar rowspan / colspan / text-align;
# linie markdown |...| terminata) devine o linie de continut `|c1|c2|`: fara marcaj; atributele celulei raman (`{colspan="2"}c`), o
# serie de <td> goale = un loc gol (ca MARK in vederea v5), deci geometria randului ramane vizibila; o serie de celule identice
# (atribute + continut) cu cele din ACELASI loc al randului de DEASUPRA (acelasi tabel, randuri vecine) se scrie DITTO + numarul lor.
# Cheia care variaza (cod de sudura, nr. crt., data) ramane in linie; randurile repetate identic devin linii `|"9|` identice, deci tot
# bucla. GARANTIA (r4, dupa Jakarinos r1-r3: orice rescriere a randului poate crea singura repetitii): blocul de 200 si caracterele
# unice opresc banda doar daca suna pe AMBELE vederi, v5 si v6 -> v6 poate doar retrage o alarma v5, niciodata adauga una noua.
# Raman ca in v5: randul deschis (in flux), randurile fara continut, cele cu alt marcaj / atribute / spatii lungi (> 32), textul din afara tabelelor. Regulile liniilor, randurilor identice la rand si
# celulelor goale: neschimbate, pe vederea v5 / textul brut.
DITTO='"'  # semnul „idem” al registrelor; ASCII = un singur token (regula caracterelor unice numara tokenii vederii)
ATR=r'(?:\s+(?:(?:rowspan|colspan)\s*=\s*"?\d{1,2}"?|style\s*=\s*"text-align:\s*[a-z]+;?"))*\s*'
# un rand = linie markdown |...| terminata de \n (grupa 1) SAU <tr ...>...</tr> fara alt <tr> inauntru (grupa 2), in ordinea din text
RAND_SEM=re.compile(r'^[ \t]*\|([^\n]*)\|[ \t\r]*\n|<tr'+ATR+r'>((?:(?!<tr\b|</tr\s*>).)*?)</tr\s*>',re.I|re.S|re.M)
CELL_SEM=re.compile(r'<t([dh])('+ATR+r')>((?:(?!</?t[dhr]\b|</?table\b).)*?)</t\1\s*>',re.I|re.S)
LUNG_SP=re.compile(r'\s{33,}')
COLSPAN=re.compile(r'colspan\s*=\s*"?(\d+)',re.I)
INTRE_RANDURI=re.compile(r'(?:\s|</?(?:thead|tbody|tfoot)\b[^>]*>)*\Z',re.I)
def _celule_html(inner):
 """[(coloana, atribute, continut, gol_td)] sau None: randul are si altceva decat celule simple despartite de spatii.
 `atribute` = rowspan / colspan / text-align normalizate: fac parte din celula (doua randuri cu alta geometrie raman diferite, ca in v5)."""
 if LUNG_SP.search(inner):return None
 out=[];poz=0;col=0
 for m in CELL_SEM.finditer(inner):
  if inner[poz:m.start()].strip():return None
  s=COLSPAN.search(m[2]);s=max(1,int(s[1])) if s else 1
  c=m[3].strip();out.append((col,re.sub(r'\s+',' ',m[2]).strip().lower(),c,m[1].lower()=='d' and not html.unescape(c).strip()));col+=s;poz=m.end()
 if inner[poz:].strip():return None
 return out
def _celule_md(inner):
 # celulele goale raman locuri goale in linie (in v5 erau vazute)
 if LUNG_SP.search(inner):return None
 return [(i,'',p.strip(),False) for i,p in enumerate(re.split(r'(?<!\\)\|',inner))]
def _esc(c):
 # `|`, `"`, `{` si `\` din continut se escapeaza: linia ramane injectiva (granita dintre celule, „idem” si atributele nu se confunda cu textul)
 return re.sub(r'([\\|"{])',r'\\\1',c)
def _linie(cel,sus,st):
 """Linia de continut a unui rand: celula = `{atribute}continut` (atributele doar daca exista, continutul escapat); o serie de celule
 consecutive identice (atribute + continut, inclusiv goale) cu cele din aceleasi coloane ale randului de deasupra = UN semn „idem” cu
 numarul lor (`"3`), ca un tabel lat cu multe celule repetate sa nu devina el insusi un sir periodic; o serie de <td> goale (cu orice
 rowspan / colspan: si v5 le socotea goale) = UN loc gol (ca MARK in vederea v5), deci pozitia golurilor ramane vizibila."""
 linie=[];idem=0;gol_ant=False
 for col,a,c,gol in cel:
  if sus and sus.get(col)==(a,c):idem+=1;gol_ant=False;continue
  if idem:linie.append(DITTO+str(idem));st['celule_ditto']+=idem;idem=0
  if gol:
   if not gol_ant:linie.append('')
   gol_ant=True;continue
  gol_ant=False;linie.append(('{'+a+'}' if a else '')+_esc(c))
 if idem:linie.append(DITTO+str(idem));st['celule_ditto']+=idem
 return '|'+'|'.join(linie)+'|\n'
TR_DESCHIS=re.compile(r'<tr\b|</tr\s*>',re.I)
class VedereTabele:
 """Vederea garzii semantice (o singura definitie, ambii cititori). Incrementala in flux: un rand se fixeaza (nu se mai recalculeaza)
 doar daca se termina inaintea GRANITEI SIGURE = inceputul ultimei linii neterminate si al ultimului <tr> fara </tr> dupa el: acolo poate
 incepe un rand mai lung care, cand se inchide, l-ar cuprinde (o linie markdown cu <tr> inauntru, un <tr> cu o linie |...| in celula).
 Dincolo de granita totul se reface la fiecare apel. Un text care nu continua prefixul fixat = de la capat. Rezultat = calculul pe tot textul."""
 def __init__(self):self.reset()
 def reset(self):self.prefix='';self.vedere='';self.sus=None;self.tip=None;self.st={'randuri_compacte':0,'celule_ditto':0}
 def __call__(self,text):
  if not text.startswith(self.prefix):self.reset()
  poz0=poz=len(self.prefix);parti=[];sus_a,tip_a,st=self.sus,self.tip,dict(self.st)
  sigur=len(text) if text.endswith('\n') else text.rfind('\n')+1
  # ultimul <tr> fara </tr> dupa el; inainte de poz0 nu exista unul: poz0 s-a fixat inaintea oricarui <tr> deschis atunci, iar un </tr>
  # odata scris ramane
  deschis=None
  for m in TR_DESCHIS.finditer(text,poz0):deschis=None if m[0].startswith('</') else m.start()
  if deschis is not None:sigur=min(sigur,deschis)
  fix=None
  for m in RAND_SEM.finditer(text,poz0):
   tip='md' if m[1] is not None else 'tr'
   cel=_celule_md(m[1]) if tip=='md' else _celule_html(m[2])
   # rand fara nicio celula cu continut (`<tr></tr>`, doar <td> goale, `|  |  |`) sau cu alt marcaj: ramane neschimbat, ca in v5
   # -> randurile goale ale formularelor se comaseaza ca inainte, `<tr></tr>` / `|  |` repetate raman bucla
   if cel is None or not any(c for col,a,c,gol in cel if not gol):
    parti.append(text[poz:m.end()]);poz=m.end();sus_a=None
   else:
    # randul de deasupra: doar in acelasi tabel (acelasi fel de rand, intre ele doar spatii / thead / tbody / tfoot)
    sus=sus_a if tip==tip_a and INTRE_RANDURI.match(text,poz,m.start()) else None
    parti.append(text[poz:m.start()]);parti.append(_linie(cel,sus,st));poz=m.end();st['randuri_compacte']+=1
    sus_a={col:(a,c) for col,a,c,gol in cel};tip_a=tip
   if m.end()<=sigur:fix=(len(parti),poz,sus_a,tip_a,dict(st))
  vedere=self.vedere+''.join(parti)+text[poz:]
  if fix:
   k,p,self.sus,self.tip,self.st=fix;self.vedere+=''.join(parti[:k]);self.prefix=text[:p]
  return vedere,st
def vedere_tabele(text):
 """Vederea pe tot textul (banca, teste): aceeasi definitie ca in flux."""
 return VedereTabele()(text)
class Guard:
 def __init__(self,imagini=()):
  self.imagini=collections.Counter(imagini);self.semantic=PriorGuard();self.semantic5=PriorGuard();self.tabele=VedereTabele();self.reset()
 def reset(self):
  self.semantic.reset();self.semantic5.reset();self.tabele.reset();self.previous=self.previous5='';self.event=None;self.stats={}
  self.r5=self.r6=None;self.e5=self.e6=None
 def __call__(self,text):
  t_img,n_img=_fara_imagini(text,self.imagini)
  filtered,self.stats=_mascheaza(t_img,n_img)
  reason=None;event=None;sem=filtered
  if self.stats['last600_all_empty']:
   reason='celule_goale_fara_continut';event={'reason':reason}
  else:
   # garda semantica pe AMBELE vederi; banda se opreste doar daca suna pe amandoua (fiecare verdict ramane odata dat, ca in v5, unde
   # prima alarma oprea banda): vederea pe randuri poate doar RETRAGE o alarma v5 (tabel cu cheie variabila), niciodata adauga una
   if not filtered.startswith(self.previous5):self.semantic5.reset()
   self.previous5=filtered
   if not self.r5:
    self.r5=self.semantic5(filtered)
    if self.r5:self.e5=self.semantic5.event
   sem,st=self.tabele(t_img);sem=_mascheaza(sem,0)[0];self.stats.update(st)
   # un rand care se inchide in flux se compacteaza -> vederea nu mai continua prefixul -> garda semantica se reia de la capat
   if not sem.startswith(self.previous):self.semantic.reset()
   self.previous=sem
   if not self.r6:
    self.r6=self.semantic(sem)
    if self.r6:self.e6=self.semantic.event
   if self.r5 and self.r6:reason=self.r6;event={**self.e6,'v5':self.e5}
   if not reason:
    old=repetition_reason(filtered) or repeated_table_row(text)  # randurile: pe textul brut
    if old:reason='bucla_previous_guard';event={'reason':reason,'detail':old}
  if reason:
   self.event={**(event or {}),'reason':reason,'view_stats':self.stats,'view_sha256':hashlib.sha256(filtered.encode()).hexdigest(),
               'semantic_view_sha256':hashlib.sha256(sem.encode()).hexdigest(),'guard_version':VERSION}
  return reason
