"""Paw v4.6.8 - jak pe Codex 0.179.0: teste fara admin, fara retea, fara Codex real.

Rulare (din radacina repo-ului, Windows, ne-elevat):
    "C:\\Program Files\\Python313\\python.exe" -B docs/paw/run_paw_v468/teste/test_jak_runtime.py

PowerShell 5.1 ruleaza codul REAL din jak.ps1 / cdx_security.ps1; doar AssertCdxAdminAcl e
inlocuit (ACL-urile admin nu se pot crea ne-elevat). Asteptarile vin din surse independente:
hashlib / tomllib in Python, fixturi scrise de test, lista din cdx_security.ps1 citita ca text.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import tomllib
import unittest

HERE = Path(__file__).resolve().parent.parent          # docs/paw/run_paw_v468
V464 = HERE.parent / 'run_paw_v464'                     # pachetul instalat azi (v4.6.6)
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


class Parity(unittest.TestCase):
    """O singura definitie (L19): jak.ps1, config.toml, override-uri si sonda spun acelasi lucru."""

    @classmethod
    def setUpClass(cls):
        data = run_ps(". '%s'\r\n@{off=@(GetJakFeaturesOff);config=(GetJakConfig);"
                      # fara @(): GetJakOverrides intoarce `,$tablou` (un @() l-ar impacheta de doua ori)
                      "overrides=(GetJakOverrides 'C:\\Users\\Gazpet-Ai\\gazpet-erp');"
                      "version=(GetJakCodexVersion);delta=@(GetJakDeltaFiles)} | ConvertTo-Json -Compress -Depth 5\r\n"
                      % (HERE / 'jak.ps1'))
        cls.off, cls.config_text = data['off'], data['config']
        cls.overrides, cls.version, cls.delta = data['overrides'], data['version'], data['delta']
        cls.config = tomllib.loads(cls.config_text)

    def test_version_pinned(self):
        self.assertEqual(self.version, '0.179.0')

    def test_probe_list_equals_jak_list(self):
        self.assertEqual(list(PROBE.FEATURES_OFF), self.off)
        self.assertEqual(len(set(self.off)), len(self.off))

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
        self.assertEqual(self.config['windows'], {'sandbox': 'unelevated'})
        self.assertEqual(self.config['projects'], {r'C:\Users\Gazpet-Ai\gazpet-erp': {'trust_level': 'untrusted'}})
        for key in ('mcp_servers', 'hooks', 'plugins', 'marketplaces', 'apps', 'profiles', 'model_providers'):
            self.assertNotIn(key, self.config)

    def test_probe_accepts_the_installed_config(self):
        PROBE.validate(dict(self.config))

    def test_overrides_force_every_feature_once(self):
        values = [self.overrides[i + 1] for i in range(0, len(self.overrides), 2)]
        self.assertEqual(self.overrides[0::2], ['-c'] * len(values))
        for name in self.off:
            self.assertEqual(values.count('features.%s=false' % name), 1, name)
        self.assertIn('windows.sandbox="unelevated"', values)
        self.assertIn('notify=[]', values)
        self.assertIn('check_for_update_on_startup=false', values)
        self.assertEqual(values[-1], r'projects."C:\\Users\\Gazpet-Ai\\gazpet-erp".trust_level="untrusted"')
        self.assertFalse([v for v in values if v.startswith('model')], 'modelul vine doar din config / -m')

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
    """validate() pe config/read: orice abatere = refuz (L18: lipsa != oprit)."""

    def good(self):
        return {'notify': [], 'model': 'gpt-6.3-astra', 'model_reasoning_effort': 'high',
                'check_for_update_on_startup': False,
                'features': {name: False for name in PROBE.FEATURES_OFF}}

    def refused(self, config):
        with self.assertRaises(ValueError):
            PROBE.validate(config)

    def test_good(self):
        PROBE.validate(self.good())

    def test_each_feature_true_or_missing_refused(self):
        for name in PROBE.FEATURES_OFF:
            for value in (True, None, 'false', 0):
                config = self.good()
                config['features'][name] = value
                self.refused(config)
            config = self.good()
            del config['features'][name]
            self.refused(config)

    def test_features_not_a_table_refused(self):
        for value in (None, [], 'off'):
            config = self.good()
            config['features'] = value
            self.refused(config)

    def test_extensions_refused(self):
        for key, value in (('mcp_servers', {'x': {'command': 'node'}}), ('hooks', {'PreToolUse': []}),
                           ('plugins', {'p@m': {'enabled': True}}), ('marketplaces', {'m': {}})):
            config = self.good()
            config[key] = value
            self.refused(config)
        for key in ('mcp_servers', 'hooks', 'plugins', 'marketplaces'):
            config = self.good()
            config[key] = {}
            PROBE.validate(config)

    def test_model_effort_update_notify_refused(self):
        for key, value in (('model', 'gpt-6-astra'), ('model', None), ('model_reasoning_effort', 'ultra'),
                           ('model_reasoning_effort', 'xhigh'), ('model_reasoning_effort', None),
                           ('check_for_update_on_startup', True), ('check_for_update_on_startup', None),
                           ('notify', ['x']), ('notify', None)):
            config = self.good()
            config[key] = value
            self.refused(config)


class FeaturesList(unittest.TestCase):
    """AssertJakFeaturesList pe iesiri sintetice `features list` (format 0.162.0: nume, stadiu, efectiv)."""

    def check(self, text):
        body = (". '%s'\r\n$t=[IO.File]::ReadAllText('%%s')\r\n"
                "try {AssertJakFeaturesList $t;@{ok=$true}|ConvertTo-Json -Compress}\r\n"
                "catch {@{error=$_.Exception.Message}|ConvertTo-Json -Compress}\r\n" % (HERE / 'jak.ps1'))
        with tempfile.TemporaryDirectory(dir=HERE / 'teste') as directory:
            path = Path(directory) / 'features.txt'
            path.write_bytes(text.encode('ascii'))
            return run_ps(body % path)

    def rows(self, overrides=None, crlf=False):
        lines = ['web_search                      stable              true',
                 'unified_exec                    stable              true']
        for name in PROBE.FEATURES_OFF:
            lines.append('%-32s%-20s%s' % (name, 'under development', (overrides or {}).get(name, 'false')))
        return ('\r\n' if crlf else '\n').join(lines) + '\n'

    def test_all_off_passes_lf_and_crlf(self):
        self.assertEqual(self.check(self.rows()), {'ok': True})
        self.assertEqual(self.check(self.rows(crlf=True)), {'ok': True})

    def test_true_missing_duplicate_refused(self):
        for name in ('hooks', 'memories', 'remote_control', 'in_app_updates'):
            self.assertIn('jak_features_active_sau_necunoscute', self.check(self.rows({name: 'true'}))['error'])
            text = '\n'.join(line for line in self.rows().splitlines() if not line.startswith(name + ' '))
            self.assertIn('jak_features_active_sau_necunoscute', self.check(text)['error'])
            self.assertIn('jak_features_active_sau_necunoscute',
                          self.check(self.rows() + '%-32s%-20sfalse\n' % (name, 'stable'))['error'])

    def test_prefix_names_do_not_count(self):
        # `apps_x` / `memory_tool_v2` nu pot tine locul lui `apps` / `memory_tool`.
        text = self.rows().replace('\napps ', '\napps_x ').replace('memory_tool ', 'memory_tool_v2 ')
        self.assertIn('jak_features_active_sau_necunoscute', self.check(text)['error'])

    def test_empty_refused(self):
        self.assertIn('jak_features_active_sau_necunoscute', self.check('')['error'])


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


if __name__ == '__main__':
    unittest.main(verbosity=2)
