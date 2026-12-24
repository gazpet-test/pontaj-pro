"""Read-only app-server probe: config/read (cu straturi), configRequirements/read, skills/list.

Fara thread, turn sau cerere catre model. Orice abatere = JAK_CONFIG_REFUZAT <motiv> (motiv = nume de cheie,
fara valori), iar jak nu porneste. v4.6.8 r2: sonda verifica TOATA configuratia efectiva (lista alba), provenienta
fiecarei chei (doar profilul jak + override-urile lansatorului + valorile implicite din binarul revizuit),
cerintele administrate (registru / requirements.toml / cloud) si inventarul de skills al runtime-ului.
r3: provenienta e DOVEDITA pe fiecare valoare efectiva (validate_origins): origine prezenta, strat raportat exact,
valoare identica in acel strat; origins gol / partial = refuz.
"""
import json
import os
import queue
import re
import subprocess
import sys
import threading
import time


# v4.6.8 (Codex 0.179.0): aceeasi lista ca GetJakFeaturesOff din jak.ps1 (test de paritate).
FEATURES_OFF = (
    'apps', 'plugins', 'remote_plugin', 'skill_mcp_dependency_install', 'hooks',
    'plugin_hooks', 'codex_hooks', 'connectors', 'enable_mcp_apps', 'apps_early_resource_discovery',
    'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'remote_control',
    'external_migration', 'external_agent_memory_import', 'memories', 'memory_tool', 'image_generation',
    'recommended_plugins', 'plugin_discovery_prefetch', 'plugin_sharing', 'tool_suggest',
    'daemon_auto_start', 'daemon_updates', 'in_app_updates')
# Aceleasi valori ca in GetJakConfig (jak.ps1); "ultra" ar delega automat sarcini (multi-agent).
EXPECTED_MODEL = 'gpt-6.3-astra'
EXPECTED_EFFORT = 'high'
# Valorile EXACTE ale profilului jak (GetJakConfig, fara [features] si [projects], verificate separat).
# Test de paritate: tomllib(GetJakConfig) == EXPECTED + features + projects.
EXPECTED = {
    'model': EXPECTED_MODEL,
    'model_reasoning_effort': EXPECTED_EFFORT,
    'approval_policy': 'never',
    'sandbox_mode': 'read-only',
    'forced_login_method': 'chatgpt',
    'cli_auth_credentials_store': 'file',
    'check_for_update_on_startup': False,
    'notify': [],
    'windows': {'sandbox': 'unelevated'},
    'skills': {'include_instructions': False, 'bundled': {'enabled': False}},
}
# Orice alta cheie din configuratia efectiva trebuie sa fie nesetata (null) sau goala.
EMPTY = (None, {}, [])
# Straturi permise: profilul jak (user), override-urile lansatorului (sessionFlags), stratul system GOL
# (fisierul lipseste, AssertJakRules) si valorile implicite incorporate in binarul revizuit (packagedDefaults).
# Refuzate: project, profile, mdm, enterpriseManaged, legacyManagedConfig*, orice tip necunoscut.
ALLOWED_LAYERS = ('user', 'sessionFlags', 'system', 'packagedDefaults')
MISSING = object()


def exact(actual, expected):
    """Egalitate stricta pe tipuri JSON (False != 0, 1 != True, liste in ordine)."""
    if type(actual) is not type(expected):
        return False
    if isinstance(expected, dict):
        return set(actual) == set(expected) and all(exact(actual[k], expected[k]) for k in expected)
    if isinstance(expected, list):
        return len(actual) == len(expected) and all(exact(a, e) for a, e in zip(actual, expected))
    return actual == expected


def is_empty(value):
    return any(exact(value, empty) for empty in EMPTY)


def validate(config):
    """Configuratia efectiva (config/read): lista alba completa, orice abatere = refuz."""
    if not isinstance(config, dict):
        raise ValueError('config')
    for key, value in EXPECTED.items():
        if not exact(config.get(key, MISSING), value):
            raise ValueError(key)
    features = config.get('features')
    if not isinstance(features, dict):
        raise ValueError('features')
    for name in FEATURES_OFF:
        if features.get(name, MISSING) is not False:
            raise ValueError('features')
    # O functie in plus (din alt strat) poate fi doar oprita.
    for name, value in features.items():
        if value is not False:
            raise ValueError('features')
    projects = config.get('projects')
    if not isinstance(projects, dict) or not projects:
        raise ValueError('projects')
    for value in projects.values():
        if not exact(value, {'trust_level': 'untrusted'}):
            raise ValueError('projects')
    for key, value in config.items():
        if key in EXPECTED or key in ('features', 'projects'):
            continue
        if not is_empty(value):
            raise ValueError('cheie_in_plus')


def normalize_path(value):
    if not isinstance(value, str) or not value:
        raise ValueError('cale')
    # Codex poate canonicaliza cu prefixul \\?\ (doar forma cu litera de disc; UNC = refuz).
    if value.startswith('\\\\?\\'):
        value = value[4:]
    if not re.match(r'^[A-Za-z]:\\', value):
        raise ValueError('cale')
    return os.path.normcase(os.path.normpath(value))


def source_kind(source, user_file):
    if not isinstance(source, dict):
        raise ValueError('strat')
    kind = source.get('type')
    if kind not in ALLOWED_LAYERS:
        raise ValueError('strat_nepermis')
    if kind == 'user' and normalize_path(source.get('file')) != user_file:
        raise ValueError('strat_user_alt_fisier')
    return kind


def validate_layers(response, codex_home):
    """Provenienta: ce straturi s-au incarcat si din ce strat vine fiecare cheie efectiva."""
    if not isinstance(response, dict):
        raise ValueError('layers')
    layers, origins = response.get('layers'), response.get('origins')
    if not isinstance(layers, list) or not isinstance(origins, dict):
        raise ValueError('layers')
    user_file = normalize_path(os.path.join(codex_home, 'config.toml'))
    kinds = []
    for layer in layers:
        if not isinstance(layer, dict):
            raise ValueError('layers')
        kind = source_kind(layer.get('name'), user_file)
        # Un strat dezactivat (de ex. proiect netrusted) tot inseamna ca exista continut extern.
        if layer.get('disabledReason') is not None:
            raise ValueError('strat_dezactivat')
        if kind == 'system' and layer.get('config') not in (None, {}):
            raise ValueError('strat_system')
        kinds.append(kind)
    if kinds.count('user') != 1 or kinds.count('sessionFlags') != 1 or kinds.count('system') > 1:
        raise ValueError('layers')
    for meta in origins.values():
        if not isinstance(meta, dict) or source_kind(meta.get('name'), user_file) == 'system':
            raise ValueError('origins')
    validate_origins(response.get('config'), layers, origins)


def config_nodes(value, prefix=()):
    """Toate nodurile unei configuratii, cu calea lor (tabele pe cheie, liste pe index, ca in Codex)."""
    yield prefix, value
    if isinstance(value, dict):
        for key, child in value.items():
            yield from config_nodes(child, prefix + (key,))
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from config_nodes(child, prefix + (str(index),))


def node_at(value, path):
    for segment in path:
        if isinstance(value, dict) and segment in value:
            value = value[segment]
        elif isinstance(value, list) and segment.isdigit() and int(segment) < len(value):
            value = value[int(segment)]
        else:
            return MISSING
    return value


def validate_origins(config, layers, origins):
    """r3 (Jakarinos r2, P1 #2): provenienta DOVEDITA pentru fiecare valoare efectiva.

    Codex raporteaza in `origins` cheia cu puncte a fiecarei valori setate (scalar; listele pe index sau intregi)
    -> stratul care a dat-o. Se cere: (1) fiecare valoare setata (scalar ne-null) din configuratia efectiva are o
    origine, la calea ei sau la lista care o contine; (2) fiecare origine indica o valoare reala din configuratia
    efectiva (scalar sau lista, nu tabel / lipsa); (3) originea numeste EXACT un strat raportat (acelasi nume si
    aceeasi versiune), iar acel strat contine la acea cale EXACT valoarea efectiva. origins gol / partial = refuz.
    """
    if not isinstance(config, dict) or not origins:
        raise ValueError('origine_lipsa')
    by_key = {}
    for path, node in config_nodes(config):
        if path:
            key = '.'.join(path)
            if key in by_key:
                # Doua cai diferite cu aceeasi cheie cu puncte (ex. nume de proiect cu punct): nu se poate dovedi.
                raise ValueError('origine_ambigua')
            by_key[key] = (path, node)
    covered = set()
    for key, meta in origins.items():
        if key not in by_key:
            raise ValueError('origine_in_plus')
        path, node = by_key[key]
        if node is None or isinstance(node, dict):
            raise ValueError('origine_in_plus')
        matches = [layer for layer in layers
                   if exact(meta.get('name'), layer.get('name')) and exact(meta.get('version'), layer.get('version'))]
        if len(matches) != 1 or not isinstance(meta.get('version'), str):
            raise ValueError('origine_strat')
        if not exact(node_at(matches[0].get('config'), path), node):
            raise ValueError('origine_valoare')
        covered.add(key)
    for path, node in config_nodes(config):
        if not path or node is None or isinstance(node, (dict, list)):
            continue
        if not any('.'.join(path[:size]) in covered for size in range(1, len(path) + 1)):
            raise ValueError('origine_lipsa')


def validate_requirements(result):
    """Cerinte administrate (registru, requirements.toml, MDM, cloud): trebuie sa lipseasca."""
    if not isinstance(result, dict) or 'requirements' not in result or result['requirements'] is not None:
        raise ValueError('requirements')


def validate_skills(result):
    """Inventarul runtime-ului: niciun skill (nici bundled, nici din home / proiect), nicio eroare de citire."""
    data = result.get('data') if isinstance(result, dict) else None
    if not isinstance(data, list) or not data:
        raise ValueError('skills')
    for entry in data:
        if not isinstance(entry, dict) or not exact(entry.get('skills', MISSING), []):
            raise ValueError('skills')
        if not exact(entry.get('errors', []), []):
            raise ValueError('skills')


def check_read(response, codex_home):
    if not isinstance(response, dict):
        raise ValueError('config')
    validate(response.get('config'))
    validate_layers(response, codex_home)


def main(argv):
    exe, cli, cwd, *overrides = argv
    codex_home = os.environ.get('CODEX_HOME')
    if not codex_home:
        raise ValueError('codex_home')
    proc = subprocess.Popen([exe, cli, *overrides, 'app-server', '--listen', 'stdio://'],
                            cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, text=True, encoding='utf-8',
                            creationflags=0x08000000 if sys.platform == 'win32' else 0)
    messages = queue.Queue()

    def reader():
        try:
            for line in proc.stdout:
                messages.put(json.loads(line))
        except Exception:
            pass
        finally:
            messages.put(None)

    threading.Thread(target=reader, daemon=True).start()
    deadline = time.monotonic() + 40

    def send(value):
        proc.stdin.write(json.dumps(value) + '\n')
        proc.stdin.flush()

    def receive(ident):
        while True:
            value = messages.get(timeout=max(0.01, deadline-time.monotonic()))
            if value is None or time.monotonic() >= deadline:
                raise ValueError('unavailable')
            if isinstance(value, dict) and value.get('id') == ident:
                if 'error' in value or 'result' not in value:
                    raise ValueError('rpc')
                return value['result']

    try:
        send({'id': 1, 'method': 'initialize', 'params': {
            'clientInfo': {'name': 'paw-jak-preflight', 'version': '4.6.8'},
            'capabilities': {'experimentalApi': True}}})
        receive(1)
        send({'method': 'initialized'})
        send({'id': 2, 'method': 'config/read', 'params': {'includeLayers': True, 'cwd': cwd}})
        check_read(receive(2), codex_home)
        send({'id': 3, 'method': 'configRequirements/read'})
        validate_requirements(receive(3))
        send({'id': 4, 'method': 'skills/list', 'params': {'cwds': [cwd], 'forceReload': True}})
        validate_skills(receive(4))
        print('JAK_CONFIG_OK')
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(timeout=3)
        proc.stdout.close()


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except ValueError as error:
        reason = str(error)
        print('JAK_CONFIG_REFUZAT ' + (reason if re.match(r'^[a-z_]{1,40}$', reason) else 'eroare'))
        sys.exit(3)
    except Exception:
        print('JAK_CONFIG_REFUZAT eroare')
        sys.exit(3)
