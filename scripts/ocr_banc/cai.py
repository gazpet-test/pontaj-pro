"""Cai Windows <-> WSL: bancul ruleaza in WSL (vLLM / Paddle pe GPU), datele stau pe C: (C:/Users/Public/paw-data -> /mnt/c/...)."""
import os
import pathlib
import re

_WIN = re.compile(r'^([A-Za-z]):[\\/](.*)$')
_WSL = re.compile(r'^/mnt/([a-z])/(.*)$')


def locala(p):
    """Calea in forma sistemului curent. UNC (\\\\server\\...) refuzata: NAS-ul nu intra in banc."""
    s = str(p)
    if s.startswith(('\\\\', '//')): raise ValueError('cale UNC refuzata: %s' % s)
    if os.name == 'nt':
        m = _WSL.match(s.replace('\\', '/'))
        return pathlib.Path('%s:/%s' % (m.group(1).upper(), m.group(2))) if m else pathlib.Path(s)
    m = _WIN.match(s)
    return pathlib.Path('/mnt/%s/%s' % (m.group(1).lower(), m.group(2).replace('\\', '/'))) if m else pathlib.Path(s)


def sub(radacina, relativ):
    """radacina / relativ, refuzat daca iese din radacina ('..', cale absoluta) - plan.json / set.json nu sunt de incredere pentru cai."""
    r = locala(radacina).resolve(); p = (r / relativ).resolve()
    if p != r and r not in p.parents: raise ValueError('cale in afara radacinii: %s' % relativ)
    return p
