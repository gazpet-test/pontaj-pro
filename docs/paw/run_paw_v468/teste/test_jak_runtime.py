"""Paw v4.6.8 - jak pe Codex 0.179.0: teste fara admin, fara retea, fara Codex real.

Rulare (din radacina repo-ului, Windows, ne-elevat):
    "C:\\Program Files\\Python313\\python.exe" -B docs/paw/run_paw_v468/teste/test_jak_runtime.py

PowerShell 5.1 ruleaza codul REAL din jak.ps1 / cdx_security.ps1; doar AssertCdxAdminAcl e
inlocuit (ACL-urile admin nu se pot crea ne-elevat). Asteptarile vin din surse independente:
hashlib / tomllib in Python, fixturi scrise de test, lista din cdx_security.ps1 citita ca text.
r8: fixturile teste/fixtura_0179_*.{json,txt} = raspunsurile REALE ale lui Codex 0.179.0 (binarul fixat prin amprenta,
fara login, fara model) cu profilul jak al acestui pachet: config/read cu straturi, configRequirements/read, skills/list,
`features list` si 13 probe negative (o abatere in `-c` fiecare). Singura schimbare: CODEX_HOME temporar -> HOME.
r9: captura refacuta cu allow_login_shell = false in profil + override (raspuns + negative; `features list` identic cu r8)
si a 14-a proba negativa (allow_login_shell=true). daemon_updates = "stable true" acceptat in `features list` (decizia A).

In paralel (~1/3 din timp), cate un proces pe grup de clase, de ex.:
    python -B <fisier> Parity Probe RealShape RealNegatives Layers ProbeProtocol FeaturesList
    python -B <fisier> Runtime TreeHashAndDelta Policies ExternalContent AtomicWrite CdxPinnedVersion CdxCertificate
    python -B <fisier> InstallRollback PublicJakRollback
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest

HERE = Path(__file__).resolve().parent.parent          # docs/paw/run_paw_v468
V464 = HERE.parent / 'run_paw_v464'                     # baza pachetului (r7: v4.6.7c, PR #1493, instalat 28.12)
PS = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'),
                  r'System32\WindowsPowerShell\v1.0\powershell.exe')
CDX_BOUND = ('run_paw.cmd', 'run_paw.ps1', 'cdx.ps1', 'cdx_security.ps1', 'certifica_cdx.ps1',
             'cdx_wfp.ps1', 'cdx_wfp.cs', 'cdx_wfp_engine.ps1')


def load_probe():
    spec = importlib.util.spec_from_file_location('jak_config_probe', HERE / 'jak_config_probe.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


PROBE = load_probe()


def run_ps(body, cwd=None, timeout=60):
    """Ruleaza un script PS 5.1 temporar; intoarce stdout (JSON pe ultima linie nevida)."""
    with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
        script = Path(directory) / 't.ps1'
        script.write_text("$ErrorActionPreference='Stop'\r\n" + body, encoding='ascii')
        result = subprocess.run([PS, '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                                 '-File', str(script)], capture_output=True, text=True,
                                cwd=cwd or directory, timeout=timeout)
    if result.returncode != 0:
        raise AssertionError('PowerShell exit %s\n%s\n%s' % (result.returncode, result.stdout, result.stderr))
    lines = [line for line in result.stdout.splitlines() if line.strip()]
    return json.loads(lines[-1])


def jak_value(expression):
    return run_ps(". '%s'\r\n(%s) | ConvertTo-Json -Compress -Depth 5\r\n" % (HERE / 'jak.ps1', expression))


def sha_file(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest().upper()


HOME = r'C:\ProgramData\Gazpet\Paw\state\jak-home'
USER_SOURCE = {'type': 'user', 'file': HOME + r'\config.toml'}
SESSION_SOURCE = {'type': 'sessionFlags'}
REPO = r'C:\Users\Gazpet-Ai\gazpet-erp'
# r8: raspunsul REAL al lui Codex 0.179.0 (binarul fixat prin amprenta) cu profilul jak al ACESTUI pachet: config/read cu
# straturi, configRequirements/read, skills/list, capturate pe server fara login si fara model (28.12.2026). Singura
# schimbare: calea CODEX_HOME temporara inlocuita cu HOME. `features list` real, cu acelasi profil, neschimbat.
REAL = json.loads((HERE / 'teste' / 'fixtura_0179_raspuns.json').read_text(encoding='ascii'))
REAL_FEATURES_LIST = (HERE / 'teste' / 'fixtura_0179_features_list.txt').read_text(encoding='ascii')
# Aliasurile dovedite pe binarul real (sursa independenta de jak.ps1; paritatea in Parity.test_aliases).
ALIASES = {'codex_hooks': 'hooks', 'connectors': 'apps', 'memory_tool': 'memories'}


def real_read():
    return json.loads(json.dumps(REAL['config/read']))


def feature_rows(text):
    """Randurile `features list` (nume, stadiu, stare), citite independent de jak.ps1."""
    rows = []
    for line in text.splitlines():
        if line.strip():
            match = re.match(r'^([a-z0-9_.]+)[ \t]+([a-z][a-z ]*[a-z])[ \t]+(true|false)[ \t]*$', line)
            assert match, line
            rows.append(match.groups())
    return rows


def merge_toml_overrides(overrides):
    merged = {}

    def merge(into, value):
        for key, child in value.items():
            if isinstance(child, dict):
                merge(into.setdefault(key, {}), child)
            else:
                into[key] = child
    for override in overrides[1::2]:
        merge(merged, tomllib.loads(override))
    return merged


def set_at(value, path, new):
    for segment in path[:-1]:
        value = value[int(segment)] if isinstance(value, list) else value[segment]
    if isinstance(value, list):
        value[int(path[-1])] = new
    else:
        value[path[-1]] = new


def del_at(value, path):
    for segment in path[:-1]:
        value = value[int(segment)] if isinstance(value, list) else value[segment]
    del value[int(path[-1]) if isinstance(value, list) else path[-1]]


class Parity(unittest.TestCase):
    """O singura definitie (L19): jak.ps1, config.toml, override-uri, sonda si fixtura reala spun acelasi lucru."""

    @classmethod
    def setUpClass(cls):
        data = run_ps(". '%s'\r\n@{off=@(GetJakFeaturesOff);config=(GetJakConfig);"
                      # fara @(): GetJakOverrides intoarce `,$tablou` (un @() l-ar impacheta de doua ori)
                      "overrides=(GetJakOverrides);aliases=(GetJakFeatureAliases);on=@(GetJakFeaturesTrue);"
                      "accepted=(GetJakFeaturesAccepted);"
                      "version=(GetJakCodexVersion);delta=@(GetJakDeltaFiles)} | ConvertTo-Json -Compress -Depth 5\r\n"
                      % (HERE / 'jak.ps1'))
        cls.off, cls.config_text = data['off'], data['config']
        cls.overrides, cls.version, cls.delta = data['overrides'], data['version'], data['delta']
        cls.aliases, cls.on, cls.accepted = data['aliases'], data['on'], data['accepted']
        cls.config = tomllib.loads(cls.config_text)

    def test_version_pinned(self):
        self.assertEqual(self.version, '0.179.0')

    def test_probe_list_equals_jak_list(self):
        self.assertEqual(list(PROBE.FEATURES_OFF), self.off)
        self.assertEqual(len(set(self.off)), len(self.off))
        self.assertEqual(len(self.off), 39)

    def test_config_features_exactly_the_off_list(self):
        self.assertEqual(self.config['features'], {name: False for name in self.off})

    def test_config_model_effort_and_policy(self):
        self.assertEqual(self.config['model'], PROBE.EXPECTED_MODEL)
        self.assertEqual(self.config['model'], 'gpt-6.3-astra')
        self.assertEqual(self.config['model_reasoning_effort'], PROBE.EXPECTED_EFFORT)
        self.assertEqual(self.config['model_reasoning_effort'], 'high')
        self.assertEqual(self.config['sandbox_mode'], 'read-only')
        self.assertEqual(self.config['approval_policy'], 'never')
        self.assertEqual(self.config['notify'], [])
        self.assertIs(self.config['check_for_update_on_startup'], False)
        self.assertIs(self.config['allow_login_shell'], False)          # r9: implicit true in 0.179.0
        self.assertEqual(self.config['windows'], {'sandbox': 'unelevated'})
        self.assertEqual(self.config['projects'], {r'C:\Users\Gazpet-Ai\gazpet-erp': {'trust_level': 'untrusted'}})
        # r2: skills oprite (nici bundled, nici lista in prompt).
        self.assertEqual(self.config['skills'], {'include_instructions': False, 'bundled': {'enabled': False}})
        for key in ('mcp_servers', 'hooks', 'plugins', 'marketplaces', 'apps', 'profiles', 'model_providers',
                    'profile', 'model_provider', 'instructions', 'developer_instructions', 'linked_codex_home'):
            self.assertNotIn(key, self.config)

    def test_probe_expected_is_exactly_the_config(self):
        # L19: lista alba a sondei = config.toml jak (EXPECTED + FEATURES_OFF + PROJECTS = profile()).
        rest = {k: v for k, v in self.config.items() if k not in ('features', 'projects')}
        self.assertEqual(rest, PROBE.EXPECTED)
        for key, value in rest.items():
            self.assertTrue(PROBE.exact(value, PROBE.EXPECTED[key]), key)
        self.assertEqual(self.config['projects'], PROBE.PROJECTS)
        self.assertTrue(PROBE.exact(PROBE.profile(), self.config))

    def test_probe_accepts_the_installed_config(self):
        # r8: configuratia efectiva = config.toml jak peste valorile implicite reale.
        PROBE.validate(PROBE.merged(PROBE.DEFAULTS, self.config))

    def test_fixture_is_this_package_on_the_real_binary(self):
        # r8: fixtura reala a fost capturata cu ACEST profil: stratul user = config.toml jak (tomllib), stratul
        # sessionFlags = override-urile lansatorului, stratul system gol; nimic altceva.
        layers = {layer['name']['type']: layer for layer in REAL['config/read']['layers']}
        self.assertEqual(len(REAL['config/read']['layers']), 3)
        self.assertEqual(sorted(layers), ['sessionFlags', 'system', 'user'])
        self.assertEqual(layers['user']['config'], self.config)
        self.assertEqual(layers['user']['name'], {'type': 'user', 'file': HOME + r'\config.toml', 'profile': None})
        self.assertEqual(layers['sessionFlags']['config'], merge_toml_overrides(self.overrides))
        self.assertEqual(layers['system']['config'], {})
        self.assertEqual(REAL['configRequirements/read'], PROBE.REQUIREMENTS)
        self.assertEqual(REAL['skills/list'], {'data': [{'cwd': REPO, 'skills': [], 'errors': []}]})

    def test_fixture_layers_are_the_real_config(self):
        # Straturile sintetice din Layers = config.toml jak real si override-urile reale ale lansatorului.
        self.assertEqual(user_layer_config(), self.config)
        self.assertEqual(session_layer_config(), merge_toml_overrides(self.overrides))

    def test_overrides_force_every_feature_once(self):
        values = [self.overrides[i + 1] for i in range(0, len(self.overrides), 2)]
        self.assertEqual(self.overrides[0::2], ['-c'] * len(values))
        for name in self.off:
            self.assertEqual(values.count('features.%s=false' % name), 1, name)
        self.assertIn('windows.sandbox="unelevated"', values)
        self.assertIn('notify=[]', values)
        self.assertIn('check_for_update_on_startup=false', values)
        for forced in ('allow_login_shell=false', 'approval_policy="never"', 'sandbox_mode="read-only"',
                       'skills.include_instructions=false', 'skills.bundled.enabled=false'):
            self.assertEqual(values.count(forced), 1, forced)
        # r8: fara proiect in linia de comanda (pe binarul real cheia cu ghilimele crea un al doilea proiect).
        self.assertFalse([v for v in values if v.startswith('projects')])
        self.assertFalse([v for v in values if v.startswith('model')], 'modelul vine doar din config / -m')
        self.assertEqual(len(values), 8 + len(self.off))

    def test_aliases(self):
        self.assertEqual(self.aliases, ALIASES)
        for alias, canonical in ALIASES.items():
            self.assertIn(alias, self.off)
            self.assertIn(canonical, self.off)
        # Pe binarul real aliasurile NU apar in `features list`, canonicele da.
        names = [row[0] for row in feature_rows(REAL_FEATURES_LIST)]
        for alias, canonical in ALIASES.items():
            self.assertNotIn(alias, names)
            self.assertEqual(names.count(canonical), 1)

    def test_true_snapshot(self):
        self.assertEqual(self.on, sorted(set(self.on)))
        self.assertEqual(set(self.on) & set(self.off), set())
        self.assertIn('unified_exec', self.on)
        self.assertNotIn('daemon_updates', self.on)
        # Sursa independenta: starile true din `features list` real; singura diferenta = daemon_updates (acceptata, r9).
        real_on = {name for name, _, state in feature_rows(REAL_FEATURES_LIST) if state == 'true'}
        self.assertEqual(real_on - set(self.on), {'daemon_updates'})
        self.assertEqual(set(self.on) - real_on, set())

    def test_accepted_exception_is_only_daemon_updates(self):
        # r9 (decizia owner-ului, A): DOAR daemon_updates, in forma EXACTA din `features list` real; ramane trimisa false.
        self.assertEqual(self.accepted, {'daemon_updates': 'stable'})
        rows = [row for row in feature_rows(REAL_FEATURES_LIST) if row[0] == 'daemon_updates']
        self.assertEqual(rows, [('daemon_updates', 'stable', 'true')])
        self.assertIn('daemon_updates', self.off)
        self.assertIs(self.config['features']['daemon_updates'], False)
        self.assertIn('features.daemon_updates=false', self.overrides)
        # daemon_auto_start ramane oprita fara exceptie: false in `features list` real.
        self.assertIn('daemon_auto_start', self.off)
        self.assertNotIn('daemon_auto_start', self.accepted)
        self.assertEqual([row for row in feature_rows(REAL_FEATURES_LIST) if row[0] == 'daemon_auto_start'],
                         [('daemon_auto_start', 'stable', 'false')])
        # In config/read (profilul) daemon_updates e false: acceptarea NU slabeste sonda.
        self.assertIs(REAL['config/read']['config']['features']['daemon_updates'], False)

    def test_snapshots_versus_profile(self):
        # Instantaneul implicit nu dubleaza nicio valoare a profilului (o singura definitie, L19).
        for path, node in PROBE.config_nodes(PROBE.profile()):
            if path and not isinstance(node, dict):
                self.assertIs(PROBE.node_at(PROBE.DEFAULTS, path), PROBE.MISSING, path)
        # Cerinta raportata de binar vine din forced_login_method (dovedit pe binar: fara cheie -> null).
        self.assertEqual(PROBE.REQUIREMENTS['requirements']['allowedLoginMethods'], [PROBE.EXPECTED['forced_login_method']])
        others = {k: v for k, v in PROBE.REQUIREMENTS['requirements'].items() if v is not None}
        self.assertEqual(others, {'allowedLoginMethods': ['chatgpt'], 'allowLocal': True})

    def test_delta_never_touches_cdx_binding(self):
        # Lista legaturii cdx citita din cdx_security.ps1 (sursa independenta de jak.ps1).
        text = (HERE / 'cdx_security.ps1').read_text(encoding='ascii')
        bound = re.search(r"function GetCdxBinding \{.*?foreach\(\$name in @\(([^)]*)\)\)", text, re.S).group(1)
        bound = [name.strip().strip("'") for name in bound.split(',')]
        self.assertEqual(set(bound) & set(self.delta), set())
        self.assertEqual(self.delta, ['jak.ps1', 'jak_config_probe.py', 'install.ps1'])
        install = (HERE / 'install.ps1').read_text(encoding='ascii')
        names = re.search(r"\$jakRestoreNames=@\(([^)]*)\)", install).group(1)
        self.assertEqual([n.strip().strip("'") for n in names.split(',')], self.delta + ['SHA256.json'])

    def test_manifest_and_unchanged_files(self):
        manifest = json.loads((HERE / 'SHA256.json').read_text(encoding='ascii'))
        installed = json.loads((V464 / 'SHA256.json').read_text(encoding='ascii'))
        self.assertEqual(sorted(manifest), sorted(installed))
        for name, value in manifest.items():
            self.assertEqual(sha_file(HERE / name), value.upper(), name)
            if name in self.delta:
                self.assertNotEqual(value.upper(), installed[name].upper(), name)
            else:
                # Tot ce nu e jak = octet cu octet pachetul instalat (deci si legatura cdx).
                self.assertEqual(value.upper(), installed[name].upper(), name)
        for name in CDX_BOUND:
            self.assertEqual(sha_file(HERE / name), sha_file(V464 / name), name)


class Probe(unittest.TestCase):
    """validate() pe config/read: EXACT profilul jak peste instantaneul implicit real (L18: lipsa != oprit)."""

    def good(self):
        # r8: configuratia efectiva REALA (fixtura 0.179.0 cu profilul jak), nu o forma presupusa.
        return real_read()['config']

    def refused(self, config, reason=None):
        with self.assertRaises(ValueError) as ctx:
            PROBE.validate(config)
        if reason:
            self.assertEqual(str(ctx.exception), reason)

    def test_good(self):
        PROBE.validate(self.good())
        self.assertTrue(PROBE.exact(self.good(), PROBE.wanted()))

    def test_each_feature_true_or_missing_refused(self):
        for name in PROBE.FEATURES_OFF:
            for value in (True, None, 'false', 0):
                config = self.good()
                config['features'][name] = value
                self.refused(config, 'features')
            config = self.good()
            del config['features'][name]
            self.refused(config, 'features')

    def test_features_not_a_table_refused(self):
        for value in (None, [], 'off'):
            config = self.good()
            config['features'] = value
            self.refused(config, 'features')

    def test_extensions_refused(self):
        for key, value in (('mcp_servers', {'x': {'command': 'node'}}), ('hooks', {'PreToolUse': []}),
                           ('plugins', {'p@m': {'enabled': True}}), ('marketplaces', {'m': {}}), ('hooks', {}),
                           ('mcp_servers', None), ('plugins', [])):
            config = self.good()
            config[key] = value
            self.refused(config, 'valoare_implicita')

    def test_model_effort_update_notify_refused(self):
        for key, value in (('model', 'gpt-6-astra'), ('model', None), ('model_reasoning_effort', 'ultra'),
                           ('model_reasoning_effort', 'xhigh'), ('model_reasoning_effort', None),
                           ('check_for_update_on_startup', True), ('check_for_update_on_startup', None),
                           ('notify', ['x']), ('notify', None)):
            config = self.good()
            config[key] = value
            self.refused(config, key)

    # --- r2 (Jakarinos r1, P1 #1): ORICE abatere de configuratie, nu doar campurile alese ---

    def test_every_expected_key_changed_or_missing_refused(self):
        want = PROBE.wanted()
        for key in PROBE.EXPECTED:
            for value in ('abatere', None, 0, True, {}, []):
                if PROBE.exact(value, want[key]):
                    continue
                config = self.good()
                config[key] = value
                self.refused(config, key)
            config = self.good()
            del config[key]
            self.refused(config, key)

    def test_policy_and_sandbox_deviations_refused(self):
        # Scenariul din review: aceleasi campuri verificate pana acum, alta politica de aprobare / alt sandbox.
        for key, value in (('approval_policy', 'on-request'), ('approval_policy', 'untrusted'),
                           ('approval_policy', 'on-failure'), ('approval_policy', {'granular': {}}),
                           ('sandbox_mode', 'workspace-write'), ('sandbox_mode', 'danger-full-access'),
                           ('windows', {'sandbox': 'elevated', 'allow_mxc': None}),
                           ('windows', {'sandbox': 'unelevated', 'allow_mxc': None, 'x': 1}),
                           ('windows', {'sandbox': 'unelevated', 'allow_mxc': True}),
                           # r8: forma presupusa in decembrie (fara campul null allow_mxc) nu e cea reala
                           ('windows', {'sandbox': 'unelevated'}),
                           ('forced_login_method', 'api'), ('cli_auth_credentials_store', 'keyring'),
                           ('skills', {'include_instructions': True, 'bundled': {'enabled': False}}),
                           ('skills', {'include_instructions': False, 'bundled': {'enabled': True}}),
                           ('skills', {'include_instructions': False}),
                           ('skills', {'include_instructions': 0, 'bundled': {'enabled': 0}}),
                           # r9: shell-ul "login" fixat false in profil; valoarea implicita a binarului (true) = refuz
                           ('allow_login_shell', True), ('allow_login_shell', None), ('allow_login_shell', 0)):
            config = self.good()
            config[key] = value
            self.refused(config, key)

    def test_any_other_key_set_refused(self):
        # Furnizori de modele, profiluri, instructiuni, URL-uri, home legat, env shell etc. = refuz.
        for key, value in (('model_provider', 'oss'), ('model_providers', {'x': {'base_url': 'http://x'}}),
                           ('profile', 'p'), ('profiles', {'p': {'model': 'x'}}), ('instructions', 'x'),
                           ('developer_instructions', 'x'), ('model_instructions_file', 'C:\\x.md'),
                           ('chatgpt_base_url', 'https://x'), ('openai_base_url', 'https://x'),
                           ('linked_codex_home', 'C:\\x'), ('shell_environment_policy', {'inherit': 'all'}),
                           ('project_doc_fallback_filenames', ['X.md']), ('sandbox_workspace_write', {'network_access': True}),
                           ('tools', {'web_search': True}), ('agents', {'max_threads': 4}), ('cheie_noua', 1),
                           ('cheie_noua', False), ('cheie_noua', ''), ('include_environment_context', False),
                           ('project_root_markers', ['.git', '.hg'])):
            config = self.good()
            config[key] = value
            self.refused(config, 'valoare_implicita' if key in PROBE.DEFAULTS else 'cheie_in_plus')
        # r8: o cheie necunoscuta e refuzata si cand e null / goala (null = nesetat DOAR pe cheile din instantaneu).
        for value in (None, {}, []):
            config = self.good()
            config['cheie_noua'] = value
            self.refused(config, 'cheie_in_plus')

    def test_extra_features_refused(self):
        # r8: in plus nu mai e admisa nici o functie oprita: tabelul `features` e exact.
        for value in (False, True, None, 0, 'false'):
            config = self.good()
            config['features']['functie_noua'] = value
            self.refused(config, 'features')

    def test_projects_exact(self):
        for value in ({}, None, [], {REPO: {'trust_level': 'trusted'}}, {REPO: {'trust_level': 'untrusted', 'x': 1}},
                      {REPO: {}}, {'C:\\r': {'trust_level': 'untrusted'}}):
            config = self.good()
            config['projects'] = value
            self.refused(config, 'projects')
        # Al doilea proiect, chiar netrusted (inclusiv dublura reala cu ghilimele din `-c projects."..."`) = refuz.
        for extra in ('C:\\alt', '"C:\\\\Users\\\\Gazpet-Ai\\\\gazpet-erp"'):
            config = self.good()
            config['projects'][extra] = {'trust_level': 'untrusted'}
            self.refused(config, 'projects')


class RealShape(unittest.TestCase):
    """r8: forma REALA din 0.179.0 (fixtura) + mutanti: fiecare valoare implicita, cheie / functie / cerinta in plus, alias."""

    def refused(self, config, reason):
        with self.assertRaises(ValueError) as ctx:
            PROBE.validate(config)
        self.assertEqual(str(ctx.exception), reason)

    def test_real_response_accepted(self):
        PROBE.check_read(real_read(), HOME)
        PROBE.validate_requirements(json.loads(json.dumps(REAL['configRequirements/read'])))
        PROBE.validate_skills(REAL['skills/list'])

    def test_every_default_value_changed_or_missing_refused(self):
        count = 0
        for path, node in list(PROBE.config_nodes(PROBE.DEFAULTS)):
            if not path or (isinstance(node, dict) and node):
                continue
            reason = path[0] if path[0] in ('features', 'windows') else 'valoare_implicita'
            for value in (None, 'abatere', 0, 1, True, False, {}, [], ['x']):
                if PROBE.exact(value, node):
                    continue
                with self.subTest(path=path, value=value):
                    config = real_read()['config']
                    set_at(config, path, value)
                    self.refused(config, reason)
            with self.subTest(path=path, value='sters'):
                config = real_read()['config']
                del_at(config, path)
                self.refused(config, 'cheie_lipsa' if len(path) == 1 else reason)
            count += 1
        # Toate cele 119 valori implicite: cheile de pe primul nivel, campurile tabelelor, elementele listelor, functiile.
        # (r9: 120 -> 119, allow_login_shell a trecut in profil.)
        self.assertEqual(count, 119)

    def test_extra_key_or_field_refused(self):
        for value in (None, {}, [], 1, False, ''):
            config = real_read()['config']
            config['cheie_noua'] = value
            self.refused(config, 'cheie_in_plus')
        for table, reason in (('windows', 'windows'), ('skills', 'skills'), ('features', 'features'),
                              ('history', 'valoare_implicita'), ('shell_environment_policy', 'valoare_implicita'),
                              ('mcp_servers', 'valoare_implicita'), ('profiles', 'valoare_implicita')):
            for value in (None, False, {}):
                config = real_read()['config']
                config[table]['camp_nou'] = value
                self.refused(config, reason)

    def test_extra_true_feature_refused(self):
        # Orice functie a binarului pusa true in config (in afara celor implicite true) = refuz.
        names = {name for name, _, _ in feature_rows(REAL_FEATURES_LIST)} | set(ALIASES)
        default_true = {k for k, v in PROBE.DEFAULTS['features'].items() if v is True}
        for name in sorted(names - default_true):
            config = real_read()['config']
            config['features'][name] = True
            self.refused(config, 'features')
        for name in default_true:
            config = real_read()['config']
            config['features'][name] = False
            self.refused(config, 'features')

    def test_alias_true_refused(self):
        # Dovedit pe binar: aliasul pus true porneste canonica (la connectors / memory_tool castiga chiar daca
        # canonica e false). Aliasul true = refuz, si cu straturi / origini coerente.
        for alias, canonical in ALIASES.items():
            config = real_read()['config']
            config['features'][alias] = True
            self.assertIs(config['features'][canonical], False)
            self.refused(config, 'features')
            response = real_read()
            response['config']['features'][alias] = True
            session = next(layer for layer in response['layers'] if layer['name']['type'] == 'sessionFlags')
            session['config']['features'][alias] = True
            with self.assertRaises(ValueError) as ctx:
                PROBE.check_read(response, HOME)
            self.assertEqual(str(ctx.exception), 'features')

    def test_requirements_mutants(self):
        PROBE.validate_requirements(json.loads(json.dumps(REAL['configRequirements/read'])))
        refusals = []
        for key, value in REAL['configRequirements/read']['requirements'].items():
            for other in (None, [], ['chatgpt', 'api'], ['api'], True, False, 'x', {}):
                if not PROBE.exact(other, value):
                    result = json.loads(json.dumps(REAL['configRequirements/read']))
                    result['requirements'][key] = other
                    refusals.append(result)
            result = json.loads(json.dumps(REAL['configRequirements/read']))
            del result['requirements'][key]
            refusals.append(result)
        result = json.loads(json.dumps(REAL['configRequirements/read']))
        result['requirements']['cerintaNoua'] = None
        refusals.append(result)
        for other in (False, None):
            result = json.loads(json.dumps(REAL['configRequirements/read']))
            result['supportsIndependentSpeedModes'] = other
            refusals.append(result)
        result = json.loads(json.dumps(REAL['configRequirements/read']))
        del result['supportsIndependentSpeedModes']
        refusals.append(result)
        # Forma presupusa in decembrie (requirements null) si formele stricate.
        refusals += [{'supportsIndependentSpeedModes': True, 'requirements': None}, {'requirements': None},
                     {'requirements': {}}, {}, None, []]
        for result in refusals:
            with self.assertRaises(ValueError):
                PROBE.validate_requirements(result)
        self.assertGreater(len(refusals), 250)

    def test_defaults_need_no_origin_changes_do(self):
        response = real_read()
        for key in ('file_opener', 'features.mentions_v2', 'project_root_markers'):
            self.assertNotIn(key, response['origins'])
        # r9: allow_login_shell e acum valoare a profilului, deci are origine (override-ul castiga peste config.toml).
        self.assertEqual(response['origins']['allow_login_shell']['name'], {'type': 'sessionFlags'})
        # Valoare diferita de instantaneu fara origine = origine_lipsa (garda proprie, independenta de validate).
        config = response['config']
        config['file_opener'] = 'none'
        with self.assertRaises(ValueError) as ctx:
            PROBE.validate_origins(config, response['layers'], response['origins'])
        self.assertEqual(str(ctx.exception), 'origine_lipsa')
        # Cu origine dintr-un strat care chiar o contine, provenienta e dovedita; validate o refuza oricum.
        user = next(layer for layer in response['layers'] if layer['name']['type'] == 'user')
        user['config']['file_opener'] = 'none'
        response['origins']['file_opener'] = {'name': user['name'], 'version': user['version']}
        PROBE.validate_origins(config, response['layers'], response['origins'])
        self.refused(config, 'valoare_implicita')
        # O origine pe o valoare implicita, dintr-un strat care NU o contine = origine_valoare.
        response = real_read()
        response['origins']['file_opener'] = {'name': user['name'], 'version': user['version']}
        with self.assertRaises(ValueError) as ctx:
            PROBE.check_read(response, HOME)
        self.assertEqual(str(ctx.exception), 'origine_valoare')

    def test_each_real_origin_required(self):
        origins = REAL['config/read']['origins']
        profile_leaves = [path for path, node in PROBE.config_nodes(PROBE.profile())
                          if path and node is not None and not isinstance(node, (dict, list))]
        self.assertEqual(sorted(origins), sorted('.'.join(path) for path in profile_leaves))
        for key in origins:
            with self.subTest(key=key):
                response = real_read()
                del response['origins'][key]
                with self.assertRaises(ValueError) as ctx:
                    PROBE.check_read(response, HOME)
                self.assertEqual(str(ctx.exception), 'origine_lipsa')

    def test_empty_profile_containers_proved_by_layers(self):
        # Jakarinos r8/r1 P2: `notify = []` (profil) nu are origine pe binarul real; scos din TOATE straturile trecea.
        # Acum o lista / un tabel gol din profil (sau diferit de instantaneu) se dovedeste prin straturi.
        response = real_read()
        empty = [path for path, node in PROBE.config_nodes(PROBE.profile())
                 if path and isinstance(node, (dict, list)) and not node]
        self.assertIn(('notify',), empty)
        for path in empty:
            key = '.'.join(path)
            self.assertNotIn(key, response['origins'])
            held = [PROBE.node_at(layer['config'], path) for layer in response['layers']]
            self.assertEqual([value for value in held if value is not PROBE.MISSING], [[], []])
            mutants = []
            gone = real_read()                     # scos din toate straturile, valoarea efectiva neschimbata
            for layer in gone['layers']:
                if PROBE.node_at(layer['config'], path) is not PROBE.MISSING:
                    del_at(layer['config'], path)
            mutants.append(gone)
            for kind in ('user', 'sessionFlags'):  # un strat cu alta valoare (celalalt tot gol)
                for other in (['x'], None, {}, 'abatere'):
                    other_layer = real_read()
                    layer = next(item for item in other_layer['layers'] if item['name']['type'] == kind)
                    set_at(layer['config'], path, other)
                    mutants.append(other_layer)
            for mutant in mutants:
                with self.subTest(path=path):
                    with self.assertRaises(ValueError) as ctx:
                        PROBE.validate_origins(mutant['config'], mutant['layers'], mutant['origins'])
                    self.assertEqual(str(ctx.exception), 'origine_lipsa')
        # Un tabel / o lista goala din afara profilului, diferita de instantaneu, fara dovada = origine_lipsa.
        response = real_read()
        response['config']['project_doc_fallback_filenames'] = {}
        with self.assertRaises(ValueError) as ctx:
            PROBE.validate_origins(response['config'], response['layers'], response['origins'])
        self.assertEqual(str(ctx.exception), 'origine_lipsa')
        # Calea legitima: straturile reale dovedesc `notify` = [].
        response = real_read()
        PROBE.validate_origins(response['config'], response['layers'], response['origins'])


class RealNegatives(unittest.TestCase):
    """r8: probe NEGATIVE capturate pe binarul real (profilul jak + O abatere in `-c`): sonda le refuza pe toate."""

    def test_each_real_deviation_refused(self):
        cases = json.loads((HERE / 'teste' / 'fixtura_0179_negative.json').read_text(encoding='ascii'))
        self.assertEqual(len(cases), 14)
        for label, case in cases.items():
            with self.subTest(label=label, argv=case['argv']):
                with self.assertRaises(ValueError) as ctx:
                    PROBE.validate(case['config'])
                self.assertEqual(str(ctx.exception), case['motiv'])
                # Abaterea e singura: restul profilului ramane (inclusiv allow_login_shell = false, r9).
                if label != 'login_shell_true':
                    self.assertIs(case['config']['allow_login_shell'], False)
        # Binarul raporteaza aliasul asa cum e scris. In config/read REAL (r9, corectat dupa fixtura): `memory_tool` = true
        # porneste si canonica `memories`; la `codex_hooks` / `connectors` canonica ramane false (pe binar aliasul o porneste
        # oricum, in `features list`). In toate trei cazurile sonda refuza pe `features` (aliasul true e deja o abatere).
        canonical_on = {'codex_hooks': False, 'connectors': False, 'memory_tool': True}
        self.assertEqual(set(canonical_on), set(ALIASES))
        for alias, canonical in ALIASES.items():
            features = cases['alias_%s_true' % alias]['config']['features']
            self.assertIs(features[alias], True)
            self.assertIs(features[canonical], canonical_on[alias], alias)
        # r9: proba negativa reala pentru shell-ul "login": binarul raporteaza true, sonda refuza pe cheie.
        self.assertEqual(cases['login_shell_true']['argv'], ['-c', 'allow_login_shell=true'])
        self.assertIs(cases['login_shell_true']['config']['allow_login_shell'], True)
        # Proiectul dublat de override-ul din r7 (cheia cu ghilimele) = al doilea proiect, refuzat.
        self.assertEqual(len(cases['proiect_dublura_r7']['config']['projects']), 2)
        # Cerinta urmeaza login-ul: "api" da alta cerinta, refuzata.
        with self.assertRaises(ValueError):
            PROBE.validate_requirements(cases['login_api']['requirements'])


def user_layer_config():
    # Stratul user = config.toml jak, scris aici de mana (sursa independenta de sonda; paritatea cu GetJakConfig
    # e verificata in Parity.test_fixture_layers_are_the_real_config).
    config = {'model': 'gpt-6.3-astra', 'model_reasoning_effort': 'high', 'approval_policy': 'never',
              'sandbox_mode': 'read-only', 'forced_login_method': 'chatgpt', 'cli_auth_credentials_store': 'file',
              'check_for_update_on_startup': False, 'notify': [], 'allow_login_shell': False,
              'windows': {'sandbox': 'unelevated'},
              'skills': {'include_instructions': False, 'bundled': {'enabled': False}},
              'projects': {REPO: {'trust_level': 'untrusted'}}}
    config['features'] = {name: False for name in PROBE.FEATURES_OFF}
    return config


def session_layer_config():
    # Stratul sessionFlags = override-urile lansatorului (GetJakOverrides), ca tabel imbricat; r8: fara proiect.
    return {'windows': {'sandbox': 'unelevated'}, 'notify': [], 'check_for_update_on_startup': False,
            'allow_login_shell': False, 'approval_policy': 'never', 'sandbox_mode': 'read-only',
            'skills': {'include_instructions': False, 'bundled': {'enabled': False}},
            'features': {name: False for name in PROBE.FEATURES_OFF}}


def scalar_paths(value, prefix=()):
    # Enumerare proprie a testului (nu cea din sonda): frunzele scalare ne-null, liste pe index.
    if isinstance(value, dict):
        return [p for k, v in value.items() for p in scalar_paths(v, prefix + (k,))]
    if isinstance(value, list):
        return [p for i, v in enumerate(value) for p in scalar_paths(v, prefix + (str(i),))]
    return [] if value is None else [prefix]


def full_origins(list_leaves=False):
    # Ca record_origins din Codex: stratul cu prioritate mai mare (sessionFlags) castiga.
    session = session_layer_config()
    origins = {}
    for path in scalar_paths(user_layer_config()):
        holder = session
        for segment in path:
            holder = holder.get(segment) if isinstance(holder, dict) else None
        source, version = (SESSION_SOURCE, 'c') if holder is not None else (USER_SOURCE, 'b')
        origins['.'.join(path)] = {'name': source, 'version': version}
    if list_leaves:
        # Varianta in care Codex raporteaza listele intregi (inclusiv cele goale) ca o singura valoare.
        origins['notify'] = {'name': SESSION_SOURCE, 'version': 'c'}
    return origins


def read_response(layers=None, origins=None):
    if layers is None:
        layers = [
            {'name': {'type': 'system', 'file': r'C:\ProgramData\OpenAI\Codex\config.toml'}, 'version': 'a',
             'config': {}, 'disabledReason': None},
            {'name': USER_SOURCE, 'version': 'b', 'config': user_layer_config(), 'disabledReason': None},
            {'name': SESSION_SOURCE, 'version': 'c', 'config': session_layer_config(), 'disabledReason': None}]
    if origins is None:
        origins = full_origins()
    return {'config': Probe.good(None), 'origins': origins, 'layers': layers}


class Layers(unittest.TestCase):
    """r2 (P1 #1 + #2): provenienta fiecarui strat si a fiecarei chei efective."""

    def refused(self, response, reason=None):
        with self.assertRaises(ValueError) as ctx:
            PROBE.check_read(response, HOME)
        if reason:
            self.assertEqual(str(ctx.exception), reason)

    def test_good_and_tolerated_forms(self):
        PROBE.check_read(read_response(), HOME)
        # Prefixul \\?\, alta capitalizare si stratul packagedDefaults (incorporat in binar) sunt admise.
        response = read_response()
        response['layers'][1]['name'] = {'type': 'user', 'file': '\\\\?\\' + HOME.upper() + r'\CONFIG.TOML'}
        for meta in response['origins'].values():
            if meta['name'] == USER_SOURCE:
                meta['name'] = response['layers'][1]['name']
        response['layers'].append({'name': {'type': 'packagedDefaults', 'file': 'packaged'}, 'version': 'd',
                                   'config': {}, 'disabledReason': None})
        PROBE.check_read(response, HOME)
        # Fara strat system (fisier lipsa, neincarcat deloc) = admis.
        response = read_response()
        del response['layers'][0]
        PROBE.check_read(response, HOME)

    def test_external_layer_types_refused(self):
        for source in ({'type': 'project', 'dotCodexFolder': r'C:\Users\Gazpet-Ai\gazpet-erp\.codex'},
                       {'type': 'mdm', 'domain': 'd', 'key': 'k'}, {'type': 'enterpriseManaged', 'id': 'x', 'name': 'y'},
                       {'type': 'profile', 'name': 'p'}, {'type': 'legacyManagedConfigTomlFromFile', 'file': 'C:\\m.toml'},
                       {'type': 'legacyManagedConfigTomlFromMdm'}, {'type': 'cloudRequirements'}, {'type': 'plugin'},
                       {'type': 'necunoscut'}, {}, None, 'user'):
            response = read_response()
            response['layers'].append({'name': source, 'version': 'x', 'config': {}, 'disabledReason': None})
            self.refused(response)

    def test_disabled_project_layer_still_refused(self):
        # Un .codex de proiect ignorat (proiect netrusted) tot inseamna continut extern pe disc.
        response = read_response()
        response['layers'].append({'name': {'type': 'project', 'dotCodexFolder': 'C:\\r\\.codex'}, 'version': 'x',
                                   'config': {'mcp_servers': {}}, 'disabledReason': 'untrusted project'})
        self.refused(response)
        response = read_response()
        response['layers'][1]['disabledReason'] = 'x'
        self.refused(response, 'strat_dezactivat')

    def test_user_layer_must_be_jak_home(self):
        for path in (r'C:\Users\Gazpet-Ai\.codex\config.toml', HOME + r'\alt.toml', r'\\server\share\config.toml',
                     '\\\\?\\UNC\\server\\share\\config.toml', '', None, 5):
            response = read_response()
            response['layers'][1]['name'] = {'type': 'user', 'file': path}
            self.refused(response)

    def test_layer_counts(self):
        response = read_response()
        response['layers'].append(dict(response['layers'][1]))
        self.refused(response, 'layers')
        response = read_response()
        del response['layers'][2]
        self.refused(response, 'layers')
        response = read_response()
        del response['layers'][1]
        self.refused(response, 'layers')

    def test_system_layer_must_be_empty(self):
        for value in ({'model': 'x'}, {'mcp_servers': {}}, [], 'x'):
            response = read_response()
            response['layers'][0]['config'] = value
            self.refused(response)

    def test_origins_only_from_allowed_layers(self):
        for source in ({'type': 'project', 'dotCodexFolder': 'C:\\r\\.codex'}, {'type': 'mdm', 'domain': 'd', 'key': 'k'},
                       {'type': 'system', 'file': 'C:\\ProgramData\\OpenAI\\Codex\\config.toml'},
                       {'type': 'user', 'file': r'C:\Users\Gazpet-Ai\.codex\config.toml'}, None):
            response = read_response()
            response['origins']['approval_policy'] = {'name': source, 'version': 'x'}
            self.refused(response)

    def test_missing_layers_or_origins_refused(self):
        for key in ('layers', 'origins'):
            for value in (None, 'x', 1):
                response = read_response()
                response[key] = value
                self.refused(response, 'layers')
            response = read_response()
            del response[key]
            self.refused(response, 'layers')
        self.refused({'origins': {}, 'layers': []}, 'config')

    # --- r3 (Jakarinos r2, P1 #2): provenienta DOVEDITA pentru fiecare cheie efectiva ---

    def test_full_origins_both_list_forms_accepted(self):
        PROBE.check_read(read_response(), HOME)
        PROBE.check_read(read_response(origins=full_origins(list_leaves=True)), HOME)
        # Sanity pe fixtura: toate cele 39 de functii + politicile au origine (enumerare a testului).
        origins = full_origins()
        for name in PROBE.FEATURES_OFF:
            self.assertEqual(origins['features.' + name]['name'], SESSION_SOURCE)
        self.assertEqual(origins['model']['name'], USER_SOURCE)
        # r8: proiectul vine doar din config.toml jak (nu mai e in override-uri), ca in raspunsul real.
        self.assertEqual(origins['projects.%s.trust_level' % REPO]['name'], USER_SOURCE)
        self.assertEqual(REAL['config/read']['origins']['projects.%s.trust_level' % REPO]['name']['type'], 'user')

    def test_empty_origins_refused(self):
        # Scenariul din review: valori conforme, straturile obligatorii si origins {} = refuz.
        self.refused(read_response(origins={}), 'origine_lipsa')

    def test_each_missing_origin_refused(self):
        # Fiecare cheie efectiva fara origine (oricare din ele, una cate una) = refuz.
        for key in full_origins():
            with self.subTest(key=key):
                origins = full_origins()
                del origins[key]
                self.refused(read_response(origins=origins), 'origine_lipsa')

    def test_origin_must_name_a_reported_layer(self):
        for name, version in ((USER_SOURCE, 'alta'), (SESSION_SOURCE, 'b'), (USER_SOURCE, None), (USER_SOURCE, 7),
                              ({'type': 'packagedDefaults', 'file': 'packaged'}, 'd'),
                              ({'type': 'user', 'file': HOME + r'\config.toml', 'x': 1}, 'b')):
            with self.subTest(name=name, version=version):
                response = read_response()
                response['origins']['model'] = {'name': name, 'version': version}
                with self.assertRaises(ValueError):
                    PROBE.check_read(response, HOME)
        # Un strat raportat de doua ori cu acelasi nume si aceeasi versiune nu dovedeste un singur izvor.
        response = read_response()
        response['layers'].append({'name': {'type': 'packagedDefaults', 'file': 'p'}, 'version': 'd',
                                   'config': {}, 'disabledReason': None})
        response['layers'].append(dict(response['layers'][-1]))
        response['origins']['model'] = {'name': {'type': 'packagedDefaults', 'file': 'p'}, 'version': 'd'}
        self.refused(response, 'origine_strat')

    def test_origin_layer_must_hold_the_effective_value(self):
        # Originea indica un strat permis care NU contine valoarea efectiva = provenienta nedovedita.
        response = read_response()
        response['layers'][1]['config']['model'] = 'alt-model'
        self.refused(response, 'origine_valoare')
        response = read_response()
        del response['layers'][1]['config']['model']
        self.refused(response, 'origine_valoare')
        response = read_response()
        response['layers'][2]['config']['features']['hooks'] = True
        self.refused(response, 'origine_valoare')
        response = read_response()
        response['origins']['features.hooks'] = {'name': USER_SOURCE, 'version': 'b'}
        response['layers'][1]['config']['features']['hooks'] = 0
        self.refused(response, 'origine_valoare')
        # packagedDefaults poate da o valoare doar daca chiar o contine.
        response = read_response()
        response['layers'].append({'name': {'type': 'packagedDefaults', 'file': 'p'}, 'version': 'd',
                                   'config': {'model': PROBE.EXPECTED_MODEL}, 'disabledReason': None})
        response['origins']['model'] = {'name': {'type': 'packagedDefaults', 'file': 'p'}, 'version': 'd'}
        PROBE.check_read(response, HOME)
        response['layers'][-1]['config'] = {}
        self.refused(response, 'origine_valoare')

    def test_origin_for_unset_or_table_refused(self):
        for key in ('mcp_servers', 'model_provider', 'cheie_necunoscuta', 'features', 'windows', 'projects',
                    'features.functie_noua', 'notify.0'):
            with self.subTest(key=key):
                response = read_response()
                response['origins'][key] = {'name': USER_SOURCE, 'version': 'b'}
                self.refused(response, 'origine_in_plus')

    def test_origins_not_a_mapping_of_objects_refused(self):
        for value in ([], 'x', None):
            response = read_response()
            response['origins'] = value
            with self.assertRaises(ValueError):
                PROBE.check_read(response, HOME)
        response = read_response()
        response['origins']['model'] = 'user'
        self.refused(response, 'origins')

    def test_ambiguous_dotted_keys_refused(self):
        # Un proiect cu punct in nume ar da aceeasi cheie cu puncte ca alta cale: provenienta nu se poate dovedi.
        # (validate() refuza deja astfel de forme in configuratia efectiva; garda e testata direct.)
        layers = [{'name': USER_SOURCE, 'version': 'b', 'config': {'p': {'a.b': 1, 'a': {'b': 1}}}}]
        origins = {'p.a.b': {'name': USER_SOURCE, 'version': 'b'}}
        with self.assertRaises(ValueError) as ctx:
            PROBE.validate_origins({'p': {'a.b': 1, 'a': {'b': 1}}}, layers, origins)
        self.assertEqual(str(ctx.exception), 'origine_ambigua')
        # Fara coliziune, o cheie cu punct in nume e acceptata (ex. un proiect cu punct in cale).
        PROBE.validate_origins({'p': {'a.b': 1}}, [{'name': USER_SOURCE, 'version': 'b', 'config': {'p': {'a.b': 1}}}],
                               origins)

    def test_requirements(self):
        # r8: forma reala (cerinta derivata din forced_login_method); mutantii completi in RealShape.
        PROBE.validate_requirements(json.loads(json.dumps(REAL['configRequirements/read'])))
        for value in ({'requirements': None}, {'supportsIndependentSpeedModes': True, 'requirements': None},
                      {'requirements': {}}, {'requirements': {'allowedSandboxModes': ['read-only']}}, {}, None, []):
            with self.assertRaises(ValueError):
                PROBE.validate_requirements(value)

    def test_skills_inventory(self):
        PROBE.validate_skills({'data': [{'cwd': 'C:\\r', 'skills': [], 'errors': []}]})
        PROBE.validate_skills({'data': [{'cwd': 'C:\\r', 'skills': []}]})
        skill = {'name': 'x', 'path': HOME + r'\skills\x\SKILL.md', 'scope': 'user', 'enabled': True}
        for value in ({'data': [{'cwd': 'C:\\r', 'skills': [skill], 'errors': []}]},
                      {'data': [{'cwd': 'C:\\r', 'skills': [dict(skill, scope='system')], 'errors': []}]},
                      {'data': [{'cwd': 'C:\\r', 'skills': [dict(skill, enabled=False)], 'errors': []}]},
                      {'data': [{'cwd': 'C:\\r', 'skills': [], 'errors': [{'path': 'x', 'message': 'y'}]}]},
                      {'data': [{'cwd': 'C:\\r', 'errors': []}]}, {'data': [{'cwd': 'C:\\r', 'skills': None}]},
                      {'data': []}, {'data': None}, {}, None,
                      {'data': [{'cwd': 'C:\\r', 'skills': []}, {'cwd': 'C:\\s', 'skills': [skill]}]}):
            with self.assertRaises(ValueError):
                PROBE.validate_skills(value)


FAKE_SERVER = r'''
import json, os, sys
scenario = json.load(open(os.environ['FAKE_SCENARIO'], encoding='utf-8'))
log = open(os.environ['FAKE_LOG'], 'a', encoding='utf-8')
log.write(json.dumps({'argv': sys.argv[1:], 'codex_home': os.environ.get('CODEX_HOME')}) + '\n')
for line in sys.stdin:
    message = json.loads(line)
    log.write(json.dumps(message) + '\n')
    log.flush()
    if 'id' not in message:
        continue
    method = message['method']
    if method in scenario['errors']:
        reply = {'id': message['id'], 'error': {'code': -32600, 'message': 'x'}}
    else:
        reply = {'id': message['id'], 'result': scenario['results'].get(method, {})}
    sys.stdout.write(json.dumps(reply) + '\n')
    sys.stdout.flush()
'''


class ProbeProtocol(unittest.TestCase):
    """main() cap-coada pe un app-server fals (JSON-RPC pe stdio, ca Codex): cererile reale si refuzurile."""

    def run_probe(self, results=None, errors=(), codex_home=HOME):
        good = {'initialize': {}, 'config/read': read_response(),
                'configRequirements/read': json.loads(json.dumps(REAL['configRequirements/read'])),
                'skills/list': {'data': [{'cwd': 'C:\\r', 'skills': [], 'errors': []}]}}
        good.update(results or {})
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            (root / 'fake_server.py').write_text(FAKE_SERVER, encoding='ascii')
            (root / 'scenario.json').write_text(json.dumps({'results': good, 'errors': list(errors)}), encoding='ascii')
            env = dict(os.environ, FAKE_SCENARIO=str(root / 'scenario.json'), FAKE_LOG=str(root / 'log.jsonl'))
            env.pop('CODEX_HOME', None)
            if codex_home:
                env['CODEX_HOME'] = codex_home
            cwd = str(root)
            result = subprocess.run([sys.executable, '-I', '-B', str(HERE / 'jak_config_probe.py'), sys.executable,
                                     str(root / 'fake_server.py'), cwd, '-c', 'notify=[]'],
                                    capture_output=True, text=True, env=env, cwd=cwd, timeout=60)
            log_path = root / 'log.jsonl'
            log = [json.loads(line) for line in log_path.read_text(encoding='utf-8').splitlines()] if log_path.exists() else []
            return result.returncode, result.stdout.strip(), log, cwd

    def test_good_and_requests_as_sent(self):
        code, out, log, cwd = self.run_probe()
        self.assertEqual((code, out), (0, 'JAK_CONFIG_OK'))
        self.assertEqual(log[0]['argv'], ['-c', 'notify=[]', 'app-server', '--listen', 'stdio://'])
        self.assertEqual(log[0]['codex_home'], HOME)
        requests = {m['method']: m for m in log[1:] if 'id' in m}
        self.assertEqual(requests['config/read']['params'], {'includeLayers': True, 'cwd': cwd})
        self.assertIn('configRequirements/read', requests)
        self.assertEqual(requests['skills/list']['params'], {'cwds': [cwd], 'forceReload': True})
        # r8: raspunsurile REALE ale lui 0.179.0 (fixtura), cap-coada prin protocol.
        code, out, _, _ = self.run_probe({'config/read': real_read(), 'skills/list': REAL['skills/list']})
        self.assertEqual((code, out), (0, 'JAK_CONFIG_OK'))

    def test_deviations_refused_end_to_end(self):
        bad_policy = read_response()
        bad_policy['config']['approval_policy'] = 'on-request'
        project = read_response()
        project['layers'].append({'name': {'type': 'project', 'dotCodexFolder': 'C:\\r\\.codex'}, 'version': 'x',
                                  'config': {}, 'disabledReason': None})
        skill = {'data': [{'cwd': 'C:\\r', 'skills': [{'name': 'x', 'path': 'C:\\s\\SKILL.md'}], 'errors': []}]}
        # r8: forma presupusa in decembrie (windows fara campul null allow_mxc) pe raspunsul real = refuz.
        real_windows = real_read()
        del real_windows['config']['windows']['allow_mxc']
        for results, errors, reason in (({'config/read': bad_policy}, (), 'approval_policy'),
                                        ({'config/read': project}, (), 'strat_nepermis'),
                                        ({'configRequirements/read': {'requirements': {'x': 1}}}, (), 'requirements'),
                                        ({'configRequirements/read': {'supportsIndependentSpeedModes': True,
                                                                      'requirements': None}}, (), 'requirements'),
                                        ({'config/read': real_windows}, (), 'windows'),
                                        ({'skills/list': skill}, (), 'skills'),
                                        ({}, ('skills/list',), 'rpc'), ({}, ('configRequirements/read',), 'rpc')):
            with self.subTest(reason=reason, errors=errors):
                code, out, _, _ = self.run_probe(results, errors)
                self.assertEqual((code, out), (3, 'JAK_CONFIG_REFUZAT ' + reason))

    def test_without_codex_home_refused(self):
        code, out, log, _ = self.run_probe(codex_home=None)
        self.assertEqual((code, out), (3, 'JAK_CONFIG_REFUZAT codex_home'))
        self.assertEqual(log, [], 'fara CODEX_HOME nu porneste nici app-server-ul')


class FeaturesList(unittest.TestCase):
    """AssertJakFeaturesList pe `features list` REAL (0.179.0, fixtura) si pe mutantii lui, intr-un singur proces PowerShell."""

    @staticmethod
    def check_many(texts):
        # Cate un fisier pe text (octetii exacti, LF / CRLF pastrate), un singur proces PowerShell pentru toate.
        body = (". '%s'\r\n$r=@()\r\n"
                "for($i=0;$i -lt %d;$i++){\r\n"
                " $t=[IO.File]::ReadAllText((Join-Path '%s' ('t'+$i+'.txt')))\r\n"
                " try {AssertJakFeaturesList $t;$r+=,@{ok=$true}}\r\n"
                " catch {$r+=,@{error=$_.Exception.Message}}\r\n"
                "}\r\nConvertTo-Json -InputObject @($r) -Compress -Depth 3\r\n")
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            for index, text in enumerate(texts):
                (Path(directory) / ('t%d.txt' % index)).write_bytes(text.encode('ascii'))
            result = run_ps(body % (HERE / 'jak.ps1', len(texts), directory), timeout=300)
        return result if isinstance(result, list) else [result]

    @staticmethod
    def names(result):
        prefix = 'jak_features_active_sau_necunoscute: '
        error = result.get('error', '')
        return set(error[len(prefix):].split(',')) if error.startswith(prefix) else None

    @staticmethod
    def flip(text, name, state):
        new, count = re.subn(r'^(%s[ \t]+[a-z][a-z ]*[a-z][ \t]+)(true|false)$' % re.escape(name), r'\g<1>' + state,
                             text, flags=re.M)
        assert count == 1, name
        return new

    @staticmethod
    def drop(text, name):
        new, count = re.subn(r'^%s[ \t]+[^\n]*\n' % re.escape(name), '', text, flags=re.M)
        assert count == 1, name
        return new

    @staticmethod
    def restage(text, name, stage):
        new, count = re.subn(r'^(%s[ \t]+)[a-z][a-z ]*[a-z]([ \t]+(?:true|false))$' % re.escape(name),
                             r'\g<1>' + stage + r'\g<2>', text, flags=re.M)
        assert count == 1, name
        return new

    def test_real_list_and_mutants(self):
        rows = feature_rows(REAL_FEATURES_LIST)
        state = {name: value for name, _, value in rows}
        on = sorted(name for name, value in state.items() if value == 'true' and name != 'daemon_updates')
        # r9: daemon_updates are regula ei (acceptata EXACT "stable true"), nu e "oprita simpla".
        off_plain = [name for name in PROBE.FEATURES_OFF if name not in ALIASES and name != 'daemon_updates']
        # Baza = lista reala de azi (decizia owner-ului 28.12.2026, A: daemon_updates "stable true" acceptat).
        base = REAL_FEATURES_LIST
        cases = [('real', base, None), ('real_crlf', base.replace('\n', '\r\n'), None)]
        # daemon_updates in orice alta forma = refuz: oprita, lipsa, dublata (true / false), alt stadiu.
        daemon = {'daemon_updates'}
        cases.append(('daemon_false', self.flip(base, 'daemon_updates', 'false'), daemon))
        cases.append(('daemon_lipsa', self.drop(base, 'daemon_updates'), daemon))
        cases.append(('daemon_dubla_true', base + '%-41s%-19strue\n' % ('daemon_updates', 'stable'), daemon))
        cases.append(('daemon_dubla_false', base + '%-41s%-19sfalse\n' % ('daemon_updates', 'stable'), daemon))
        for stage in ('experimental', 'under development', 'deprecated', 'removed', 'stablex'):
            cases.append(('daemon_stadiu:' + stage, self.restage(base, 'daemon_updates', stage), daemon))
        # daemon_auto_start ramane obligatoriu false (inclusiv cand daemon_updates e in forma acceptata).
        cases.append(('daemon_auto_start_true', self.flip(base, 'daemon_auto_start', 'true'), {'daemon_auto_start'}))
        for name in on:
            cases.append(('true_oprita:' + name, self.flip(base, name, 'false'), {name}))
        for name in off_plain:
            aliases = {alias for alias, canonical in ALIASES.items() if canonical == name}
            cases.append(('oprita_true:' + name, self.flip(base, name, 'true'), {name} | aliases))
            cases.append(('oprita_lipsa:' + name, self.drop(base, name), {name} | aliases))
            cases.append(('oprita_dubla:' + name, base + '%-41s%-19sfalse\n' % (name, 'stable'), {name}))
        for alias in ALIASES:
            cases.append(('alias_prezent:' + alias, base + '%-41s%-19sfalse\n' % (alias, 'stable'), {alias}))
        for name, value in sorted(state.items()):
            if value == 'false' and name not in PROBE.FEATURES_OFF:
                cases.append(('true_in_plus:' + name, self.flip(base, name, 'true'), {name}))
        for name in on[:3]:
            cases.append(('true_dubla:' + name, base + '%-41s%-19strue\n' % (name, 'stable'), {name}))
        cases.append(('true_lipsa:' + on[0], self.drop(base, on[0]), {on[0]}))
        cases.append(('rand_strain', base + 'ceva fara format\n', {'format'}))
        cases.append(('majuscule', base + '%-41s%-19sTRUE\n' % ('functie_noua', 'stable'), {'format'}))
        cases.append(('prefix', base.replace('\napps ', '\napps_x '), {'apps', 'connectors'}))
        cases.append(('gol', '', set(off_plain) | set(ALIASES) | set(on) | daemon))
        results = self.check_many([text for _, text, _ in cases])
        self.assertEqual(len(results), len(cases))
        self.assertGreater(len(cases), 250)
        for (label, _, expected), result in zip(cases, results):
            with self.subTest(label=label):
                if expected is None:
                    self.assertEqual(result, {'ok': True})
                else:
                    self.assertEqual(self.names(result), expected, result)
        # r9: lista reala de azi trece (era refuzata in r8 doar pentru daemon_updates, decizie deschisa atunci).
        self.assertEqual(results[0], {'ok': True})


class Runtime(unittest.TestCase):
    """GetJakRuntime pe un arbore sintetic; doar AssertCdxAdminAcl e inlocuit."""

    def case(self, mode):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            leaf = '0.162.0-fixture' if mode == 'leaf' else '0.179.0-fixture'
            runtime = root / 'codex' / leaf
            (runtime / 'package/bin').mkdir(parents=True)
            (runtime / 'node.exe').write_text('synthetic node', encoding='ascii')
            (runtime / 'package/bin/codex.js').write_text('// synthetic CLI', encoding='ascii')
            pkg_version = '0.162.0' if mode == 'pkgversion' else '0.179.0'
            (runtime / 'package/package.json').write_text(
                json.dumps({'name': '@openai/codex', 'version': pkg_version}), encoding='ascii')
            bin_dir = root / 'bin'
            bin_dir.mkdir()
            shutil.copyfile(HERE / 'jak.ps1', bin_dir / 'jak.ps1')
            cfg = dict(schema=1, kind='jak', version='0.179.0', runtime_root=str(runtime))
            if mode == 'outside':
                cfg['runtime_root'] = str(root)
            if mode == 'version':
                cfg['version'] = '0.162.0'
            if mode == 'kind':
                cfg['kind'] = 'cdx'
            if mode == 'schema':
                cfg['schema'] = 2
            if mode != 'missing':
                (bin_dir / 'jak_install.json').write_text(json.dumps(cfg), encoding='ascii')
            # Pointerul cdx (0.162.0) exista mereu: jak NU trebuie sa cada pe el.
            (bin_dir / 'cdx_install.json').write_text(json.dumps(dict(
                schema=2, version='0.162.0', runtime_root=str(runtime))), encoding='ascii')
            body = r'''
$PAW_ROOT='__ROOT__'
. '__SOURCE__\cdx_security.ps1'
. '__BIN__\jak.ps1'
function AssertCdxAdminAcl($p){}
$runtime='__RUNTIME__'
WriteCdxJson '__BIN__\jak_runtime_manifest.json' (GetCdxTreeHashes $runtime)
WriteCdxJson '__BIN__\cdx_runtime_manifest.json' (GetCdxTreeHashes $runtime)
if('__MODE__' -eq 'tamper'){[IO.File]::AppendAllText((Join-Path $runtime 'package\bin\codex.js'),'tamper')}
if('__MODE__' -eq 'extra'){[IO.File]::WriteAllText((Join-Path $runtime 'extra.js'),'unreviewed')}
try {GetJakRuntime|ConvertTo-Json -Compress}
catch {@{error=$_.Exception.Message}|ConvertTo-Json -Compress}
'''
            for key, value in (('__ROOT__', root), ('__SOURCE__', HERE), ('__BIN__', bin_dir),
                               ('__RUNTIME__', runtime), ('__MODE__', mode)):
                body = body.replace(key, str(value))
            return run_ps(body.replace('\n', '\r\n'), cwd=root), runtime

    def test_protected(self):
        data, runtime = self.case('clean')
        self.assertEqual(data, dict(exe=str(runtime / 'node.exe'), cli=str(runtime / 'package/bin/codex.js')))

    def test_refusals(self):
        for mode, expected in (('missing', 'jak_install_lipsa'), ('outside', 'jak_runtime_outside'),
                               ('version', 'jak_runtime_versiune'), ('kind', 'jak_runtime_versiune'),
                               ('schema', 'jak_runtime_versiune'), ('leaf', 'jak_runtime_versiune'),
                               ('pkgversion', 'jak_runtime_versiune'), ('tamper', 'cdx_hash_set_mismatch'),
                               ('extra', 'cdx_hash_set_mismatch')):
            with self.subTest(mode=mode):
                data, _ = self.case(mode)
                self.assertIn(expected, data.get('error', ''))


class TreeHashAndDelta(unittest.TestCase):

    def test_tree_sha_matches_independent_hashlib(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory) / 'pkg'
            (root / 'b').mkdir(parents=True)
            (root / 'a.txt').write_bytes(b'alpha')
            (root / 'b' / 'c.txt').write_bytes(b'gamma')
            expected_tree = {'a.txt': hashlib.sha256(b'alpha').hexdigest().upper(), 'b': 'DIRECTORY',
                             'b/c.txt': hashlib.sha256(b'gamma').hexdigest().upper()}
            expected = hashlib.sha256(json.dumps(expected_tree, separators=(',', ':')).encode()).hexdigest().upper()
            data = run_ps(". '%s\\cdx_security.ps1'\r\n. '%s\\jak.ps1'\r\n"
                          "@{sha=(GetJakPackageTreeSha256 (GetCdxTreeHashes '%s'))}|ConvertTo-Json -Compress\r\n"
                          % (HERE, HERE, root))
            self.assertEqual(data['sha'], expected)

    def delta_case(self, change):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            stage, bin_dir = Path(directory) / 'stage', Path(directory) / 'bin'
            stage.mkdir()
            bin_dir.mkdir()
            manifest = {}
            for name in ('jak.ps1', 'jak_config_probe.py', 'install.ps1', 'run_paw.ps1', 'gemini_pw.py'):
                new = ('new ' + name).encode()
                old = ('old ' + name).encode()
                (stage / name).write_bytes(new)
                is_delta = name in ('jak.ps1', 'jak_config_probe.py', 'install.ps1')
                (bin_dir / name).write_bytes(old if is_delta else new)
                manifest[name] = hashlib.sha256(new).hexdigest().upper()
            if change == 'bin_non_delta':
                (bin_dir / 'run_paw.ps1').write_bytes(b'drift')
            if change == 'stage_delta':
                (stage / 'jak.ps1').write_bytes(b'unreviewed')
            (Path(directory) / 'm.json').write_text(json.dumps(manifest), encoding='ascii')
            return run_ps(". '%s\\cdx_security.ps1'\r\n. '%s\\jak.ps1'\r\n"
                          "$m=Get-Content -LiteralPath '%s' -Raw|ConvertFrom-Json\r\n"
                          "try {AssertJakDelta $m '%s' '%s';@{ok=$true}|ConvertTo-Json -Compress}\r\n"
                          "catch {@{error=$_.Exception.Message}|ConvertTo-Json -Compress}\r\n"
                          % (HERE, HERE, Path(directory) / 'm.json', stage, bin_dir))

    def test_delta(self):
        self.assertEqual(self.delta_case(None), {'ok': True})
        self.assertIn('jak_delta_nepermis: run_paw.ps1', self.delta_case('bin_non_delta')['error'])
        self.assertIn('jak_delta_nepermis: jak.ps1', self.delta_case('stage_delta')['error'])


class Policies(unittest.TestCase):
    """AssertJakRules: radacinile de politici (fisiere SI registru) prezente = refuz."""

    def rules(self, mode):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            home = root / 'jak-home'
            home.mkdir()
            reg = root / 'reg-policy'
            if mode == 'registry':
                reg.mkdir()
            body = r'''
. '__SOURCE__\jak.ps1'
function GetJakSystemPolicyRoots { return @('__ROOT__\system-absent') }
function GetJakRegistryPolicyRoots { return @('__REG__') }
try {AssertJakRules '__HOME__';@{ok=$true}|ConvertTo-Json -Compress}
catch {@{error=$_.Exception.Message}|ConvertTo-Json -Compress}
'''
            for key, value in (('__SOURCE__', HERE), ('__ROOT__', root), ('__REG__', reg), ('__HOME__', home)):
                body = body.replace(key, str(value))
            return run_ps(body.replace('\n', '\r\n'))

    def test_absent_ok_present_refused(self):
        self.assertEqual(self.rules('absent'), {'ok': True})
        self.assertIn('jak_rules_neverificabile', self.rules('registry')['error'])

    def test_registry_provider_absence_is_null(self):
        data = run_ps(". '%s\\jak.ps1'\r\n@{none=($null -eq (GetJakPolicyItem "
                      "'HKCU:\\SOFTWARE\\Policies\\OpenAI-paw-test-absent-4d1c'))}|ConvertTo-Json -Compress\r\n" % HERE)
        self.assertEqual(data, {'none': True})

    def test_real_roots_listed(self):
        self.assertEqual(jak_value('@(GetJakRegistryPolicyRoots)'),
                         [r'HKLM:\SOFTWARE\Policies\OpenAI', r'HKCU:\SOFTWARE\Policies\OpenAI',
                          r'HKLM:\SOFTWARE\WOW6432Node\Policies\OpenAI'])

    def test_system_root_skills_and_agents_refused(self):
        # r2: skills / AGENTS.md administrate din ProgramData\OpenAI\Codex = refuz (ca config.toml de acolo).
        for name, is_dir in (('skills', True), ('AGENTS.md', False), ('AGENTS.override.md', False)):
            with self.subTest(name=name), tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
                root = Path(directory)
                (root / 'jak-home').mkdir()
                (root / 'system').mkdir()
                if is_dir:
                    (root / 'system' / name / 'x').mkdir(parents=True)
                else:
                    (root / 'system' / name).write_text('x', encoding='ascii')
                body = r'''
. '__SOURCE__\jak.ps1'
function GetJakSystemPolicyRoots { return @('__ROOT__\system') }
function GetJakRegistryPolicyRoots { return @('__ROOT__\reg-absent') }
try {AssertJakRules '__ROOT__\jak-home';@{ok=$true}|ConvertTo-Json -Compress}
catch {@{error=$_.Exception.Message}|ConvertTo-Json -Compress}
'''.replace('__SOURCE__', str(HERE)).replace('__ROOT__', str(root))
                self.assertIn('jak_rules_neverificabile', run_ps(body.replace('\n', '\r\n')).get('error', ''))


class ExternalContent(unittest.TestCase):
    """r2 (Jakarinos r1, P1 #2): skills / instructiuni / config de proiect pe disc = refuz inainte si dupa sonda."""

    def guard(self, plant, through_home=False):
        # r3: fixtura sta in %TEMP%, NU in worktree: garda urca prin TOTI parintii repo-ului pana la radacina discului,
        # iar radacina repo-ului de lucru are AGENTS.md (versionat). Parintii lui %TEMP% (profilul contului, C:\Users,
        # C:\) sunt aceiasi ca ai repo-ului jak real (C:\Users\Gazpet-Ai\gazpet-erp): un AGENTS.md acolo pica si testul.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for sub in ('jak-home', 'user', 'parinte/repo'):
                (root / sub).mkdir(parents=True)
            for rel, kind in plant:
                path = root / rel
                if kind == 'dir':
                    path.mkdir(parents=True, exist_ok=True)
                else:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text('---\nname: x\n---\nx', encoding='ascii')
            call = ("AssertJakHome '__ROOT__\\jak-home' '__ROOT__\\parinte\\repo'" if through_home else
                    "AssertJakNoExternalContent '__ROOT__\\jak-home' '__ROOT__\\parinte\\repo'")
            body = (". '__SOURCE__\\jak.ps1'\r\n"
                    "function GetJakUserProfile { return '__ROOT__\\user' }\r\n"
                    "function GetJakSystemPolicyRoots { return @('__ROOT__\\system-absent') }\r\n"
                    "function GetJakRegistryPolicyRoots { return @('__ROOT__\\reg-absent') }\r\n"
                    "try {" + call + ";@{ok=$true}|ConvertTo-Json -Compress}\r\n"
                    "catch {@{error=$_.Exception.Message}|ConvertTo-Json -Compress}\r\n")
            return run_ps(body.replace('__SOURCE__', str(HERE)).replace('__ROOT__', str(root)))

    def test_clean_and_allowed(self):
        self.assertEqual(self.guard([]), {'ok': True})
        # Admis: folderul .system scris de Codex din binar (+ marcajul lui) si AGENTS.md versionat in repo.
        self.assertEqual(self.guard([('jak-home/skills/.system/skill-creator/SKILL.md', 'file'),
                                     ('jak-home/skills/.codex-system-skills.marker', 'file'),
                                     ('parinte/repo/AGENTS.md', 'file')]), {'ok': True})
        self.assertEqual(self.guard([], through_home=True), {'ok': True})

    def test_planted_content_refused(self):
        for rel, kind in (('jak-home/AGENTS.md', 'file'), ('jak-home/AGENTS.override.md', 'file'),
                          ('jak-home/agents', 'dir'), ('jak-home/hooks', 'dir'), ('jak-home/hooks.json', 'file'),
                          ('jak-home/prompts', 'dir'), ('jak-home/plugins', 'dir'), ('jak-home/.agents', 'dir'),
                          ('jak-home/skills/evil/SKILL.md', 'file'), ('jak-home/skills/note.md', 'file'),
                          ('jak-home/skills/.system2', 'dir'), ('jak-home/skills/.codex-system-skills.marker', 'dir'),
                          ('user/.agents/skills/x/SKILL.md', 'file'), ('parinte/repo/.codex/config.toml', 'file'),
                          ('parinte/repo/.codex', 'dir'), ('parinte/repo/.agents/skills/x/SKILL.md', 'file'),
                          ('parinte/repo/AGENTS.override.md', 'file'), ('parinte/.agents/skills/x/SKILL.md', 'file'),
                          ('.agents', 'dir')):
            with self.subTest(path=rel):
                self.assertIn('jak_continut_extern_refuzat', self.guard([(rel, kind)]).get('error', ''))

    def test_parent_instructions_refused(self):
        # r3 (Jakarinos r2, P1 #1): AGENTS.md / AGENTS.override.md in ORICARE parinte al repo-ului (ex. home-ul
        # contului) = refuz; ca fisier sau ca folder, orice capitalizare (NTFS), la orice nivel de deasupra.
        for rel, kind in (('parinte/AGENTS.md', 'file'), ('parinte/AGENTS.override.md', 'file'),
                          ('AGENTS.md', 'file'), ('AGENTS.override.md', 'file'), ('parinte/agents.md', 'file'),
                          ('parinte/Agents.Override.MD', 'file'), ('parinte/AGENTS.md', 'dir'), ('.agents', 'file')):
            with self.subTest(path=rel, kind=kind):
                self.assertIn('jak_continut_extern_refuzat', self.guard([(rel, kind)]).get('error', ''))
        # Si prin AssertJakHome (calea folosita de InvokeJak inainte si dupa sonda).
        self.assertIn('jak_continut_extern_refuzat',
                      self.guard([('parinte/AGENTS.md', 'file')], through_home=True).get('error', ''))

    def test_parent_list_and_repo_exception(self):
        self.assertEqual(jak_value('@(GetJakParentRefused)'), ['.agents', 'AGENTS.md', 'AGENTS.override.md'])
        # Exceptia ramane DOAR AGENTS.md din radacina repo-ului; alte fisiere banale din parinti nu conteaza.
        self.assertEqual(self.guard([('parinte/repo/AGENTS.md', 'file'), ('parinte/README.md', 'file'),
                                     ('parinte/AGENTS.txt', 'file')]), {'ok': True})

    def test_skills_as_file_refused(self):
        self.assertIn('jak_continut_extern_refuzat', self.guard([('jak-home/skills', 'file')]).get('error', ''))

    def test_guard_is_part_of_assert_jak_home(self):
        # InvokeJak apeleaza AssertJakHome inainte SI dupa sonda; garda e in ea.
        self.assertIn('jak_continut_extern_refuzat',
                      self.guard([('jak-home/AGENTS.md', 'file')], through_home=True).get('error', ''))
        text = (HERE / 'jak.ps1').read_text(encoding='ascii')
        self.assertEqual(text.count('AssertJakHome $jakHomePath $repo'), 2)


# Pasii de injectie din InstallJakBin / InstallJakRuntime, in ordine.
STEPS = ('copie_config', 'pregatire', 'copie_bin', 'runtime_copie', 'runtime', 'verificare', 'comutare', 'dupa_comutare', 'config')
OLD_FILES = {'jak.ps1': b'old jak', 'jak_config_probe.py': b'old probe', 'install.ps1': b'old install',
             'SHA256.json': b'{"old":1}', 'run_paw.ps1': b'launcher', 'cdx_install.json': b'{"cdx":1}',
             'cdx_sandbox_validat.json': b'{"cert":1}', 'no-hooks/': None}
NEW_FILES = {'jak.ps1': b'new jak', 'jak_config_probe.py': b'new probe', 'install.ps1': b'new install',
             'SHA256.json': b'{"new":1}'}
OLD_CONFIG = b'model = "gpt-6-astra"\nold = true\n'
AUDIT_ID = '20261222-010203-0001'

INSTALL_BODY = r'''
$PAW_ROOT='__PAW__'
. '__SOURCE__\cdx_security.ps1'
. '__SOURCE__\jak.ps1'
function AssertCdxAdminAcl($p){}
function SetCdxAdminAcl($p,$s){}
$script:fail='__FAIL__';$script:failRestore='__FAILR__'
function JakPas([string]$n){if($n -ceq $script:fail -or $n -ceq $script:failRestore){throw ('injectat: '+$n)}}
$id='__ID__';$bin=Join-Path $PAW_ROOT 'bin'
$audit=Join-Path $PAW_ROOT ('operator-v468-'+$id);[void][IO.Directory]::CreateDirectory($audit)
$sha=GetJakPackageTreeSha256 (GetCdxTreeHashes '__PKG__')
$r=[ordered]@{}
__PREINSTALL__
try {InstallJakBin $PAW_ROOT $bin '__STAGE__' $audit $id '__PKG__' '__NODE__' $sha 'S-1-5-32-545';$r.install='ok'}
catch {$r.install=$_.Exception.Message}
__POSTINSTALL__
$script:fail=''
for($i=1;$i -le __RESTORES__;$i++){
 try {RestoreJakState $PAW_ROOT $bin $audit $id 'S-1-5-32-545';$r['restore'+$i]='ok'}
 catch {$r['restore'+$i]=$_.Exception.Message}
 $script:failRestore=''
}
$r.dirs=@(Get-ChildItem -LiteralPath $PAW_ROOT -Force | ForEach-Object {$_.Name} | Sort-Object)
$r.codex=@(Get-ChildItem -LiteralPath (Join-Path $PAW_ROOT 'codex') -Force | ForEach-Object {$_.Name} | Sort-Object)
$r | ConvertTo-Json -Compress -Depth 5
'''


class InstallRollback(unittest.TestCase):
    """r2 (Jakarinos r1, P1 #3): instalare / revenire fara stari pe jumatate, cu esec injectat la FIECARE pas.

    Codul real din jak.ps1 (InstallJakBin / InstallJakRuntime / RestoreJakState), pe un Paw sintetic;
    doar ACL-urile admin sunt simulate. Starea finala e comparata cu octetii scrisi de test (sursa independenta).
    """

    @classmethod
    def setUpClass(cls):
        cls.jak_config = run_ps(". '%s'\r\n@{c=(GetJakConfig)}|ConvertTo-Json -Compress\r\n" % (HERE / 'jak.ps1'))['c']

    def scenario(self, fail='', fail_restore='', restores=1, preinstall='', postinstall='', check=None):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            paw, stage, pkg = root / 'paw', root / 'stage', root / 'pkg'
            for name, data in OLD_FILES.items():
                if data is None:
                    (paw / 'bin' / name).mkdir(parents=True)
                else:
                    (paw / 'bin').mkdir(parents=True, exist_ok=True)
                    (paw / 'bin' / name).write_bytes(data)
            (paw / 'codex').mkdir()
            (paw / 'state' / 'jak-home').mkdir(parents=True)
            (paw / 'state' / 'jak-home' / 'config.toml').write_bytes(OLD_CONFIG)
            stage.mkdir()
            for name, data in NEW_FILES.items():
                (stage / name).write_bytes(data)
            native = pkg / 'node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin'
            native.mkdir(parents=True)
            (native / 'codex.exe').write_bytes(b'native')
            (pkg / 'bin').mkdir()
            (pkg / 'bin' / 'codex.js').write_bytes(b'// cli')
            (pkg / 'package.json').write_text(json.dumps({'name': '@openai/codex', 'version': '0.179.0'}), encoding='ascii')
            (root / 'node.exe').write_bytes(b'node')
            body = INSTALL_BODY
            for key, value in (('__PREINSTALL__', preinstall), ('__POSTINSTALL__', postinstall), ('__PAW__', paw),
                               ('__SOURCE__', HERE), ('__FAILR__', fail_restore), ('__FAIL__', fail),
                               ('__ID__', AUDIT_ID), ('__PKG__', pkg), ('__STAGE__', stage),
                               ('__NODE__', root / 'node.exe'), ('__RESTORES__', restores)):
                body = body.replace(key, str(value))
            data = run_ps(body.replace('\n', '\r\n'), cwd=root, timeout=180)
            data['bin'] = self.snapshot(paw / 'bin')
            data['config'] = (paw / 'state' / 'jak-home' / 'config.toml').read_bytes()
            data['tmp_left'] = sorted(p.name for p in (paw / 'state' / 'jak-home').iterdir() if p.name.endswith('.paw-nou'))
            data['audit_left'] = sorted(p.name for p in (paw / ('operator-v468-' + AUDIT_ID)).iterdir())
            if check:
                check(paw, data)
            return data

    @staticmethod
    def snapshot(bin_dir):
        result = {}
        for path in sorted(bin_dir.rglob('*')):
            rel = path.relative_to(bin_dir).as_posix()
            result[rel + ('/' if path.is_dir() else '')] = None if path.is_dir() else path.read_bytes()
        return result

    def old_bin(self):
        return dict(OLD_FILES)

    def assert_restored(self, data, anulat):
        self.assertEqual(data['bin'], self.old_bin())
        self.assertEqual(data['config'], OLD_CONFIG)
        self.assertEqual(data['codex'], [], 'runtime-ul 0.179.0 / folderul partial sterse')
        self.assertEqual(data['tmp_left'], [])
        self.assertEqual([n for n in data['audit_left'] if n.endswith('.paw-nou')], [])
        expected = ['bin', 'codex', 'operator-v468-' + AUDIT_ID, 'state'] + (['bin-anulat-v468-' + AUDIT_ID] if anulat else [])
        self.assertEqual(sorted(data['dirs']), sorted(expected))

    def test_install_ok(self):
        data = self.scenario(restores=0)
        self.assertEqual(data['install'], 'ok')
        want = self.old_bin()
        want.update(NEW_FILES)
        pointer = json.loads(data['bin'].pop('jak_install.json'))
        manifest = json.loads(data['bin'].pop('jak_runtime_manifest.json'))
        self.assertEqual(data['bin'], want, 'tot ce nu e jak = octet cu octet bin-ul vechi')
        self.assertEqual((pointer['kind'], pointer['version']), ('jak', '0.179.0'))
        self.assertTrue(pointer['runtime_root'].endswith('\\codex\\0.179.0-' + AUDIT_ID))
        self.assertEqual(manifest['node.exe'], hashlib.sha256(b'node').hexdigest().upper())
        self.assertEqual(data['config'], self.jak_config.encode('utf-8'))
        self.assertEqual(data['codex'], ['0.179.0-' + AUDIT_ID])
        self.assertEqual(sorted(data['dirs']), sorted(['bin', 'bin-retired-v468-' + AUDIT_ID, 'codex',
                                                       'operator-v468-' + AUDIT_ID, 'state']))
        self.assertEqual(data['tmp_left'], [])

    def test_failure_at_every_step_restores_everything(self):
        for step in STEPS:
            with self.subTest(step=step):
                data = self.scenario(fail=step)
                self.assertEqual(data['install'], 'injectat: ' + step)
                self.assertEqual(data['restore1'], 'ok')
                self.assert_restored(data, anulat=step in ('dupa_comutare', 'config'))

    def test_partial_runtime_removed_by_install_itself(self):
        # Fara RestoreJakState: InstallJakRuntime sterge singur folderul partial.
        data = self.scenario(fail='runtime_copie', restores=0)
        self.assertEqual(data['install'], 'injectat: runtime_copie')
        self.assertEqual(data['codex'], [])
        self.assertEqual(data['bin'], self.old_bin(), 'bin-ul activ neatins inainte de comutare')
        self.assertEqual(data['config'], OLD_CONFIG)

    def test_rollback_after_success_is_idempotent(self):
        data = self.scenario(restores=2)
        self.assertEqual((data['install'], data['restore1'], data['restore2']), ('ok', 'ok', 'ok'))
        self.assert_restored(data, anulat=True)

    def test_interrupted_rollback_resumes(self):
        for step in ('revenire_start', 'revenire_comutare', 'revenire_bin', 'revenire_config'):
            with self.subTest(step=step):
                data = self.scenario(fail_restore=step, restores=2)
                self.assertEqual(data['install'], 'ok')
                self.assertEqual(data['restore1'], 'injectat: ' + step)
                self.assertEqual(data['restore2'], 'ok')
                self.assert_restored(data, anulat=True)

    def test_interrupted_between_renames(self):
        # Ca o cadere intre cele doua redenumiri: bin lipseste, bin-retired e cel vechi.
        move = "Move-Item -LiteralPath $bin -Destination (Join-Path $PAW_ROOT ('bin-retired-v468-'+$id))"
        data = self.scenario(fail='verificare', postinstall=move)
        self.assertEqual(data['restore1'], 'ok')
        self.assert_restored(data, anulat=False)

    def test_bin_changed_after_install_refused_untouched(self):
        plant = "[IO.File]::WriteAllText((Join-Path $bin 'strain.txt'),'x')"
        data = self.scenario(postinstall=plant)
        self.assertIn('jak_revenire_bin_necunoscut', data['restore1'])
        self.assertEqual(data['bin']['jak.ps1'], NEW_FILES['jak.ps1'])
        self.assertEqual(data['bin']['strain.txt'], b'x')
        self.assertEqual(data['config'], self.jak_config.encode('utf-8'))

    def test_locked_file_during_copy(self):
        # Exemplul din review: un fisier blocat (alt proces) la a treia copiere a deltei jak. Copierea se face in
        # bin-staged, deci bin-ul activ ramane intreg; folderele noi se sterg.
        for path in ("'__STAGE__\\install.ps1'", "(Join-Path $bin 'run_paw.ps1')"):
            with self.subTest(path=path):
                lock = ("$lock=[IO.File]::Open(" + path + ",[IO.FileMode]::Open,"
                        "[IO.FileAccess]::Read,[IO.FileShare]::None)")
                data = self.scenario(preinstall=lock, postinstall='$lock.Dispose()')
                self.assertNotEqual(data['install'], 'ok')
                self.assertEqual(data['restore1'], 'ok')
                self.assert_restored(data, anulat=False)

    # r4 (Jakarinos r3, P2): esecul unei scrieri atomice nu lasa <tinta>.paw-nou, nici FARA revenire.
    def test_failed_atomic_write_leaves_no_temp(self):
        for name in ('config.toml', 'bin_nou.json'):
            for stage in ('scriere_temp', 'scriere_acl'):
                step = stage + ':' + name
                with self.subTest(step=step):
                    data = self.scenario(fail=step, restores=0)
                    self.assertEqual(data['install'], 'injectat: ' + step)
                    self.assertEqual(data['tmp_left'], [])
                    self.assertEqual([n for n in data['audit_left'] if n.endswith('.paw-nou')], [])
                    # Tinta valida neatinsa: config.toml ramane cel vechi (inlocuirea n-a avut loc).
                    self.assertEqual(data['config'], OLD_CONFIG)
                    self.assertEqual('bin_nou.json' in data['audit_left'], name == 'config.toml')
                    self.assertIn('bin_inainte.json', data['audit_left'], 'markerul (tinta valida) pastrat')
                    data = self.scenario(fail=step)
                    self.assertEqual(data['restore1'], 'ok')
                    self.assert_restored(data, anulat=name == 'config.toml')

    def test_failure_before_marker_leaves_audit_empty(self):
        # Exemplul din review: esec in audit inainte de bin_inainte.json. Nimic schimbat, nimic ramas.
        for step in ('copie_config', 'scriere_temp:bin_inainte.json', 'scriere_acl:bin_inainte.json'):
            for restores in (0, 1):
                with self.subTest(step=step, restores=restores):
                    data = self.scenario(fail=step, restores=restores)
                    self.assertEqual(data['install'], 'injectat: ' + step)
                    self.assertEqual(data['audit_left'], [])
                    self.assertEqual(data['bin'], self.old_bin())
                    self.assertEqual(data['config'], OLD_CONFIG)
                    self.assertEqual(data['tmp_left'], [])
                    if restores:
                        self.assertEqual(data['restore1'], 'ok')

    def test_real_replace_failure_keeps_old_config(self):
        # Esec REAL al File.Replace (config.toml deschis de alt proces fara drept de stergere): vechiul config
        # ramane intact, temporarul dispare; revenirea readuce apoi tot.
        config = "(Join-Path $PAW_ROOT 'state\\jak-home\\config.toml')"
        lock = "$lock=[IO.File]::Open(" + config + ",[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)"
        data = self.scenario(preinstall=lock, postinstall='$lock.Dispose()', restores=0)
        self.assertNotEqual(data['install'], 'ok')
        self.assertNotIn('injectat', data['install'])
        self.assertEqual(data['config'], OLD_CONFIG)
        self.assertEqual(data['tmp_left'], [])
        data = self.scenario(preinstall=lock, postinstall='$lock.Dispose()')
        self.assertEqual(data['restore1'], 'ok')
        self.assert_restored(data, anulat=True)

    def test_restore_removes_temps_left_by_a_crash(self):
        # Proces oprit (finally nerulat): temporarele ramase sunt sterse de revenire, dupa ce tintele sunt verificate.
        plant = ("foreach($t in @((Join-Path $PAW_ROOT 'state\\jak-home\\config.toml.paw-nou'),"
                 "(Join-Path $audit 'bin_inainte.json.paw-nou'),(Join-Path $audit 'bin_nou.json.paw-nou')))"
                 "{[IO.File]::WriteAllText($t,'ramas')}")
        data = self.scenario(postinstall=plant)
        self.assertEqual((data['install'], data['restore1']), ('ok', 'ok'))
        self.assert_restored(data, anulat=True)
        self.assertEqual(data['audit_left'], ['bin_inainte.json', 'bin_nou.json', 'jak-home-config.toml.v466'])
        # Inainte de marker: copia config si temporarul markerului, lasate de o cadere, sterse.
        plant = ("foreach($n in @('jak-home-config.toml.v466','bin_inainte.json.paw-nou'))"
                 "{[IO.File]::WriteAllText((Join-Path $audit $n),'ramas')}")
        data = self.scenario(fail='copie_config', postinstall=plant)
        self.assertEqual(data['restore1'], 'ok')
        self.assertEqual(data['audit_left'], [])

    def test_temp_that_is_a_directory_is_refused_untouched(self):
        # In locul temporarului, un folder (nu un rest al nostru): refuz, nimic sters, config neschimbat.
        plant = "[void][IO.Directory]::CreateDirectory((Join-Path $PAW_ROOT 'state\\jak-home\\config.toml.paw-nou'))"
        data = self.scenario(preinstall=plant, restores=0)
        self.assertNotEqual(data['install'], 'ok')
        self.assertEqual(data['tmp_left'], ['config.toml.paw-nou'])
        self.assertEqual(data['config'], OLD_CONFIG)


# r5 (Jakarinos r4, P2): calea PUBLICA de revenire (faza JakRollback din install.ps1), nu doar RestoreJakState.
# Instalarea e oprita brusc ([Environment]::Exit: niciun catch / finally nu ruleaza) la un pas dinaintea markerului.
CRASH_BODY = r'''
. '__SOURCE__\cdx_security.ps1'
. '__SOURCE__\jak.ps1'
function AssertCdxAdminAcl($p){}
function SetCdxAdminAcl($p,$s){}
function JakPas([string]$n){if($n -ceq '__CRASH__'){[Environment]::Exit(9)}}
$PAW_ROOT='__PAW__';$id='__ID__';$audit=Join-Path $PAW_ROOT ('operator-v468-'+$id)
$sha=GetJakPackageTreeSha256 (GetCdxTreeHashes '__PKG__')
InstallJakBin $PAW_ROOT (Join-Path $PAW_ROOT 'bin') '__STAGE__' $audit $id '__PKG__' '__NODE__' $sha 'S-1-5-32-545'
@{ok=$true}|ConvertTo-Json -Compress
'''

# Faza JakRollback EXACT cum e scrisa in install.ps1 (blocul if extras din AST); doar ACL-urile admin, enumerarea
# proceselor si verificarea pachetului (PrepareJakStage) sunt simulate. Stage = folderul cu jak.ps1 revizuit.
ROLLBACK_BODY = r'''
$ErrorActionPreference='Stop'
. '__SOURCE__\cdx_security.ps1'
$Phase='JakRollback';$PAW_ROOT='__PAW__';$Destination=Join-Path $PAW_ROOT 'bin';$Stage='__SOURCE__'
$JakAudit=Join-Path $PAW_ROOT 'operator-v468-__ID__';$readerSid='S-1-5-32-545'
$ast=[Management.Automation.Language.Parser]::ParseFile('__SOURCE__\install.ps1',[ref]$null,[ref]$null)
foreach($s in $ast.EndBlock.Statements){
 if($s -is [Management.Automation.Language.FunctionDefinitionAst]){. ([scriptblock]::Create($s.Extent.Text))}
 elseif($s -is [Management.Automation.Language.AssignmentStatementAst] -and @('$cdxBound','$jakRestoreNames') -ccontains $s.Left.Extent.Text){. ([scriptblock]::Create($s.Extent.Text))}
}
function AssertCdxAdminAcl($p){}
function SetCdxAdminAcl($p,$s){}
function AssertNoPawLaunchers {}
function PrepareJakStage {}
$blocks=@($ast.EndBlock.Statements | Where-Object {$_ -is [Management.Automation.Language.IfStatementAst] -and $_.Clauses[0].Item1.Extent.Text -ceq "`$Phase -eq 'JakRollback'"})
if($blocks.Count -ne 1){throw 'test: blocul JakRollback negasit'}
. ([scriptblock]::Create($blocks[0].Extent.Text))
'''

INSTALL_CDX_BOUND = ('run_paw.cmd', 'run_paw.ps1', 'cdx.ps1', 'cdx_security.ps1', 'certifica_cdx.ps1', 'cdx_wfp.ps1',
                     'cdx_wfp.cs', 'cdx_wfp_engine.ps1', 'cdx_install.json', 'cdx_runtime_manifest.json',
                     'cdx_sandbox_validat.json')


def sha_upper(data):
    return hashlib.sha256(data).hexdigest().upper()


class PublicJakRollback(unittest.TestCase):
    """r5 (Jakarinos r4, P2): JakRollback curata resturile unei instalari oprite brusc inainte de bin_inainte.json,
    nu refuza cand nu e nimic de curatat si nu atinge o instalare valida (nici cand markerul ei lipseste)."""

    def build(self, root):
        paw, stage, pkg = root / 'paw', root / 'stage', root / 'pkg'
        (paw / 'bin' / 'no-hooks').mkdir(parents=True)
        files = {k: v for k, v in OLD_FILES.items() if v is not None and k != 'SHA256.json'}
        for name, data in files.items():
            (paw / 'bin' / name).write_bytes(data)
        # Manifestul vechi CORECT (faza JakRollback verifica bin-ul revenit fata de el).
        manifest = json.dumps({k: sha_upper(v) for k, v in files.items()}, indent=2).encode('ascii')
        (paw / 'bin' / 'SHA256.json').write_bytes(manifest)
        (paw / 'codex').mkdir()
        (paw / 'state' / 'jak-home').mkdir(parents=True)
        (paw / 'state' / 'jak-home' / 'config.toml').write_bytes(OLD_CONFIG)
        (paw / 'install.lock').write_bytes(b'Paw installation barrier')
        audit = paw / ('operator-v468-' + AUDIT_ID)
        audit.mkdir()
        bound = {}
        for name in INSTALL_CDX_BOUND:
            path = paw / 'bin' / name
            bound[name] = sha_upper(path.read_bytes()) if path.is_file() else 'ABSENT'
        (audit / 'cdx_inainte.json').write_text(json.dumps(bound, indent=2), encoding='ascii')
        stage.mkdir()
        for name, data in NEW_FILES.items():
            (stage / name).write_bytes(data)
        native = pkg / 'node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin'
        native.mkdir(parents=True)
        (native / 'codex.exe').write_bytes(b'native')
        (pkg / 'bin').mkdir()
        (pkg / 'bin' / 'codex.js').write_bytes(b'// cli')
        (pkg / 'package.json').write_text(json.dumps({'name': '@openai/codex', 'version': '0.179.0'}), encoding='ascii')
        (root / 'node.exe').write_bytes(b'node')
        old_bin = InstallRollback.snapshot(paw / 'bin')
        return paw, audit, old_bin

    @staticmethod
    def ps(root, body, crash=''):
        for key, value in (('__CRASH__', crash), ('__PAW__', root / 'paw'), ('__SOURCE__', HERE), ('__ID__', AUDIT_ID),
                           ('__PKG__', root / 'pkg'), ('__STAGE__', root / 'stage'), ('__NODE__', root / 'node.exe')):
            body = body.replace(key, str(value))
        script = root / ('t%d.ps1' % len(list(root.glob('t*.ps1'))))
        script.write_text("$ErrorActionPreference='Stop'\r\n" + body.replace('\n', '\r\n'), encoding='ascii')
        result = subprocess.run([PS, '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', str(script)],
                                capture_output=True, text=True, cwd=root, timeout=180)
        return result.returncode, result.stdout + result.stderr

    def rollback(self, root):
        return self.ps(root, ROLLBACK_BODY)

    def assert_untouched(self, paw, old_bin):
        self.assertEqual(InstallRollback.snapshot(paw / 'bin'), old_bin)
        self.assertEqual((paw / 'state' / 'jak-home' / 'config.toml').read_bytes(), OLD_CONFIG)
        self.assertEqual(sorted(p.name for p in (paw / 'state' / 'jak-home').iterdir()), ['config.toml'])
        self.assertEqual(sorted(p.name for p in paw.iterdir()),
                         ['bin', 'codex', 'install.lock', 'operator-v468-' + AUDIT_ID, 'state'])
        self.assertEqual(list((paw / 'codex').iterdir()), [])

    def test_crash_before_marker_cleaned_by_public_rollback(self):
        # Exemplul din review: proces oprit dupa copia config.toml sau in timpul temporarului markerului.
        expected_left = {'copie_config': ['cdx_inainte.json', 'jak-home-config.toml.v466'],
                         'scriere_temp:bin_inainte.json': ['bin_inainte.json.paw-nou', 'cdx_inainte.json', 'jak-home-config.toml.v466'],
                         'scriere_acl:bin_inainte.json': ['bin_inainte.json.paw-nou', 'cdx_inainte.json', 'jak-home-config.toml.v466']}
        for step, left in expected_left.items():
            with self.subTest(step=step), tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
                root = Path(directory)
                paw, audit, old_bin = self.build(root)
                code, out = self.ps(root, CRASH_BODY, crash=step)
                self.assertEqual(code, 9, out)
                self.assertEqual(sorted(p.name for p in audit.iterdir()), left, 'resturile lasate de oprire')
                self.assertEqual((audit / 'jak-home-config.toml.v466').read_bytes(), OLD_CONFIG)
                for attempt in (1, 2):   # reluabila: a doua rulare nu mai are nimic de curatat si nu refuza
                    code, out = self.rollback(root)
                    self.assertEqual(code, 0, out)
                    self.assertIn('Nimic de revenit', out)
                    self.assertEqual(sorted(p.name for p in audit.iterdir()), ['cdx_inainte.json'])
                    self.assert_untouched(paw, old_bin)

    def test_nothing_to_clean_is_not_refused(self):
        # Audit fara marker si fara resturi; cdx_inainte.json scris pe jumatate nu e citit pe aceasta cale.
        for cdx in (None, b'{"run_paw'):
            with self.subTest(cdx=cdx), tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
                root = Path(directory)
                paw, audit, old_bin = self.build(root)
                if cdx is not None:
                    (audit / 'cdx_inainte.json').write_bytes(cdx)
                before = {p.name: p.read_bytes() for p in audit.iterdir()}
                code, out = self.rollback(root)
                self.assertEqual(code, 0, out)
                self.assertIn('Nimic de revenit', out)
                self.assertEqual({p.name: p.read_bytes() for p in audit.iterdir()}, before)
                self.assert_untouched(paw, old_bin)

    def test_valid_install_rolled_back_through_public_path(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            paw, audit, old_bin = self.build(root)
            code, out = self.ps(root, CRASH_BODY)
            self.assertEqual(code, 0, out)
            self.assertEqual((paw / 'bin' / 'jak.ps1').read_bytes(), NEW_FILES['jak.ps1'])
            code, out = self.rollback(root)
            self.assertEqual(code, 0, out)
            self.assertIn('Revenit', out)
            self.assertEqual(InstallRollback.snapshot(paw / 'bin'), old_bin)
            self.assertEqual((paw / 'state' / 'jak-home' / 'config.toml').read_bytes(), OLD_CONFIG)
            self.assertEqual(sorted(p.name for p in audit.iterdir()),
                             ['bin_inainte.json', 'bin_nou.json', 'cdx_inainte.json', 'jak-home-config.toml.v466'])

    def test_marker_missing_after_valid_install_refused_untouched(self):
        # Instalare REUSITA, apoi markerul (si eventual bin_nou.json) lipsa: copia config din audit e singura copie a
        # config-ului vechi. Revenirea publica refuza si nu sterge nimic (instalarea valida ramane activa).
        for removed in (('bin_inainte.json',), ('bin_inainte.json', 'bin_nou.json')):
            with self.subTest(removed=removed), tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
                root = Path(directory)
                paw, audit, old_bin = self.build(root)
                code, out = self.ps(root, CRASH_BODY)
                self.assertEqual(code, 0, out)
                for name in removed:
                    (audit / name).unlink()
                installed = InstallRollback.snapshot(paw / 'bin')
                config = (paw / 'state' / 'jak-home' / 'config.toml').read_bytes()
                audit_before = {p.name: p.read_bytes() for p in audit.iterdir()}
                dirs_before = sorted(p.name for p in paw.iterdir())
                code, out = self.rollback(root)
                self.assertNotEqual(code, 0, out)
                self.assertIn('jak_audit_fara_marker_contradictoriu', out)
                self.assertEqual({p.name: p.read_bytes() for p in audit.iterdir()}, audit_before)
                self.assertEqual((audit / 'jak-home-config.toml.v466').read_bytes(), OLD_CONFIG)
                self.assertEqual(InstallRollback.snapshot(paw / 'bin'), installed)
                self.assertEqual((paw / 'state' / 'jak-home' / 'config.toml').read_bytes(), config)
                self.assertEqual(sorted(p.name for p in paw.iterdir()), dirs_before)

    def test_leftover_folder_without_marker_refused(self):
        # Fara marker, dar cu un folder al acestei instalari (de dupa marker): refuz, copia config pastrata.
        for folder in (('bin-retired-v468-' + AUDIT_ID,), ('codex', '0.179.0-' + AUDIT_ID), ('codex', 'partial-0.179.0-' + AUDIT_ID)):
            with self.subTest(folder=folder), tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
                root = Path(directory)
                paw, audit, old_bin = self.build(root)
                (audit / 'jak-home-config.toml.v466').write_bytes(OLD_CONFIG)
                paw.joinpath(*folder).mkdir()
                code, out = self.rollback(root)
                self.assertNotEqual(code, 0, out)
                self.assertIn('jak_audit_fara_marker_contradictoriu', out)
                self.assertTrue((audit / 'jak-home-config.toml.v466').exists())
                self.assertTrue(paw.joinpath(*folder).is_dir())


INSTALL_FUNCTIONS = r'''
$ast=[Management.Automation.Language.Parser]::ParseFile('__INSTALL__',[ref]$null,[ref]$null)
$fns=$ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst]},$true)
foreach($f in $fns){if(@('GetCdxPinnedVersion','AssertCdxInstallPackage') -ccontains $f.Name){. ([scriptblock]::Create($f.Extent.Text))}}
$params=@($ast.ParamBlock.Parameters | ForEach-Object {$_.Name.VariablePath.UserPath})
$vars=@($ast.FindAll({param($n) $n -is [Management.Automation.Language.VariableExpressionAst]},$true) | ForEach-Object {$_.VariablePath.UserPath} | Sort-Object -Unique)
$r=[ordered]@{params=$params;vars=$vars;pinned=(GetCdxPinnedVersion);cases=(New-Object 'System.Collections.Specialized.OrderedDictionary' ([StringComparer]::Ordinal))}
foreach($c in @(@('0.162.0','@openai/codex'),@('0.179.0','@openai/codex'),@('0.162.1','@openai/codex'),@('0.162.0 ','@openai/codex'),@('','@openai/codex'),@('0.162.0','@OpenAI/codex'),@('0.162.0','codex'))){
 try {AssertCdxInstallPackage ([pscustomobject]@{version=$c[0];name=$c[1]});$r.cases[$c[1]+'@'+$c[0]]='ok'}
 catch {$r.cases[$c[1]+'@'+$c[0]]=$_.Exception.Message}
}
$r | ConvertTo-Json -Compress -Depth 5
'''


class CdxPinnedVersion(unittest.TestCase):
    """r3 (Jakarinos r2, P2): Install complet fixeaza cdx pe 0.162.0 printr-o constanta, nu printr-un parametru."""

    @classmethod
    def setUpClass(cls):
        cls.data = run_ps(INSTALL_FUNCTIONS.replace('__INSTALL__', str(HERE / 'install.ps1')).replace('\n', '\r\n'))

    def test_no_version_parameter(self):
        self.assertNotIn('CdxCodexVersion', self.data['params'])
        self.assertFalse([v for v in self.data['vars'] if v.lower() == 'cdxcodexversion'])
        self.assertEqual(self.data['pinned'], '0.162.0')

    def test_only_the_certified_package_passes(self):
        cases = self.data['cases']
        self.assertEqual(cases.pop('@openai/codex@0.162.0'), 'ok')
        for key, message in cases.items():
            self.assertIn('cdx fixat pe 0.162.0', message, key)

    def test_install_phase_uses_the_check(self):
        # Exact un apel, in blocul Install, inainte de orice copiere (ordinea din text).
        text = (HERE / 'install.ps1').read_text(encoding='ascii')
        block = text.split("if($Phase -eq 'Install') {", 1)[1].split('\n}', 1)[0]
        self.assertEqual(block.count('AssertCdxInstallPackage $pkg'), 1)
        self.assertEqual(text.count('AssertCdxInstallPackage $pkg'), 1)
        self.assertLess(text.index('AssertCdxInstallPackage $pkg'), text.index('Copy-Item -LiteralPath $CodexPackage'))

    def test_old_parameter_refused_by_powershell(self):
        # Scenariul din review: `-CdxCodexVersion 0.179.0` nu mai poate muta pinul; PowerShell refuza apelul la
        # legarea parametrilor, inainte sa ruleze vreo linie din script.
        with tempfile.TemporaryDirectory() as directory:
            result = subprocess.run([PS, '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
                                     str(HERE / 'install.ps1'), '-Phase', 'Install', '-Stage',
                                     str(Path(directory) / 'stage'), '-ManifestSha256', '0' * 64,
                                     '-CdxCodexVersion', '0.179.0'], capture_output=True, text=True, timeout=60)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('CdxCodexVersion', result.stdout + result.stderr)
            self.assertNotIn('Administrator required', result.stdout + result.stderr)
            self.assertEqual(os.listdir(directory), [])


class AtomicWrite(unittest.TestCase):

    def test_replace_and_stale_temp(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            (root / 'config.toml').write_bytes(b'vechi')
            (root / 'config.toml.paw-nou').write_bytes(b'ramas de la o cadere')
            body = (". '%s\\cdx_security.ps1'\r\n. '%s\\jak.ps1'\r\nfunction SetCdxAdminAcl($p,$s){}\r\n"
                    "WriteJakFileAtomic '%s\\config.toml' ([Text.Encoding]::ASCII.GetBytes('nou')) 'S-1-5-32-545'\r\n"
                    "WriteJakFileAtomic '%s\\creat.toml' ([Text.Encoding]::ASCII.GetBytes('creat')) 'S-1-5-32-545'\r\n"
                    "@{ok=$true}|ConvertTo-Json -Compress\r\n" % (HERE, HERE, root, root))
            self.assertEqual(run_ps(body), {'ok': True})
            self.assertEqual((root / 'config.toml').read_bytes(), b'nou')
            self.assertEqual((root / 'creat.toml').read_bytes(), b'creat')
            self.assertEqual(sorted(p.name for p in root.iterdir()), ['config.toml', 'creat.toml'])

    def test_lost_target_keeps_the_only_copy(self):
        # r4: daca inlocuirea pierde tinta (ReplaceFile fara copie de rezerva), temporarul e singura copie:
        # nu se sterge, eroarea il numeste; urmatoarea scriere (ca revenirea) il curata si scrie tinta.
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            (root / 'config.toml').write_bytes(b'vechi')
            body = (". '%s\\cdx_security.ps1'\r\n. '%s\\jak.ps1'\r\nfunction SetCdxAdminAcl($p,$s){}\r\n"
                    "$t='%s\\config.toml'\r\n"
                    "function JakPas([string]$n){if($n -ceq 'scriere_acl:config.toml'){[IO.File]::Delete($t);throw 'injectat'}}\r\n"
                    "try {WriteJakFileAtomic $t ([Text.Encoding]::ASCII.GetBytes('nou')) 'S-1-5-32-545';$m='ok'} catch {$m=$_.Exception.Message}\r\n"
                    "$left=[IO.File]::ReadAllText($t+'.paw-nou')\r\n"
                    "function JakPas([string]$n){}\r\n"
                    "WriteJakFileAtomic $t ([Text.Encoding]::ASCII.GetBytes('refacut')) 'S-1-5-32-545'\r\n"
                    "@{m=$m;left=$left}|ConvertTo-Json -Compress\r\n" % (HERE, HERE, root))
            data = run_ps(body)
            self.assertIn('jak_temporar_ramas', data['m'])
            self.assertIn('tinta lipsa', data['m'])
            self.assertIn('injectat', data['m'])
            self.assertEqual(data['left'], 'nou')
            self.assertEqual((root / 'config.toml').read_bytes(), b'refacut')
            self.assertEqual(sorted(p.name for p in root.iterdir()), ['config.toml'])


class CdxCertificate(unittest.TestCase):
    """r2 (Jakarinos r1, P2): pasul 4 din runbook = legatura COMPLETA + verificarea certificatului din cdx.ps1."""

    def authorize(self, change=None):
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            root = Path(directory)
            for name in ('cdx.ps1', 'cdx_security.ps1'):
                shutil.copyfile(HERE / name, root / name)
            body = r'''
. '__ROOT__\cdx_security.ps1'
. '__ROOT__\cdx.ps1'
function AssertCdxAdminAcl($p){}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$CdxInstall=[pscustomobject]@{reader_sid=$sid}
$b=[ordered]@{schema=5;wfp='WFP';codex_version='0.162.0';auth_acl_sddl='A';codex_home_acl_sddl='H';bin=[ordered]@{'cdx.ps1'='X'};runtime_manifest_sha256='M';node_sha256='N';identity=$sid;isolation='native-elevated-candidate'}
$c=[ordered]@{schema=7;protocol='cdx-probes-r6';result='PASS';probe_count=20;evidence_sha256='E';admin_review_sha256='R';validity_policy='until-deliberate-change';expires_utc=$null;certified_utc='2026-11-03T15:00:00Z';network_denied=$true;dns_exception_accepted=$false;parent_apply_patch_residual_accepted=$true;parent_apply_patch_residual_reason='r';parent_apply_patch='policy-enforced, not OS-attested';scope='parent_apply_patch=policy-enforced, not OS-attested';binding=$b}
__CHANGE__
WriteCdxJson '__ROOT__\cdx_sandbox_validat.json' $c
$c=Get-Content -LiteralPath '__ROOT__\cdx_sandbox_validat.json' -Raw | ConvertFrom-Json
$b=[ordered]@{schema=5;wfp='WFP';codex_version='0.162.0';auth_acl_sddl='A';codex_home_acl_sddl='H';bin=[ordered]@{'cdx.ps1'='X'};runtime_manifest_sha256='M';node_sha256='N';identity=$sid;isolation='native-elevated-candidate'}
try {AssertCdxHashes $b $c.binding;[void](GetCdxAuthorization $b);@{ok=$true}|ConvertTo-Json -Compress}
catch {@{error=$_.Exception.Message}|ConvertTo-Json -Compress}
'''.replace('__CHANGE__', change or '').replace('__ROOT__', str(root))
            return run_ps(body.replace('\n', '\r\n'), cwd=root)

    def test_valid(self):
        self.assertEqual(self.authorize(), {'ok': True})

    def test_binding_change_outside_bin_refused(self):
        # Exemplul din review: o componenta a legaturii din afara `bin` (WFP, ACL auth/home, node, manifest).
        for field in ('wfp', 'auth_acl_sddl', 'codex_home_acl_sddl', 'node_sha256', 'runtime_manifest_sha256',
                      'codex_version', 'identity', 'isolation'):
            with self.subTest(field=field):
                self.assertIn('cdx_hash_set_mismatch', self.authorize("$c.binding.%s='ALTA'" % field).get('error', ''))

    def test_certificate_fields_refused(self):
        for change, error in (("$c.result='FAIL'", 'cdx_sandbox_unverified'), ("$c.probe_count=19", 'cdx_sandbox_unverified'),
                              ("$c.expires_utc='2027-01-01T00:00:00Z'", 'cdx_certificate_policy_invalid'),
                              ("$c.network_denied=$false", 'cdx_network_claim_invalid')):
            with self.subTest(change=change):
                self.assertIn(error, self.authorize(change).get('error', ''))

    def test_runbook_step4_uses_full_check(self):
        text = (HERE / 'RUNBOOK_RAZVAN.md').read_text(encoding='ascii')
        step = text.split('## 4.', 1)[1].split('## 5.', 1)[0]
        self.assertIn('AssertCdxHashes $b $c.binding', step)
        self.assertIn('GetCdxAuthorization $b', step)
        self.assertIn('cdx_certification_permit.json', step)
        self.assertNotIn('binding.bin.PSObject', step)


if __name__ == '__main__':
    unittest.main(verbosity=2)
