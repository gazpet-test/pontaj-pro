"""Read-only app-server probe: config/read (cu straturi), configRequirements/read, skills/list.

Fara thread, turn sau cerere catre model. Orice abatere = JAK_CONFIG_REFUZAT <motiv> (motiv = nume de cheie,
fara valori), iar jak nu porneste. v4.6.8 r2: sonda verifica TOATA configuratia efectiva (lista alba), provenienta
fiecarei chei (doar profilul jak + override-urile lansatorului + valorile implicite din binarul revizuit),
cerintele administrate (registru / requirements.toml / cloud) si inventarul de skills al runtime-ului.
r3: provenienta e DOVEDITA pe fiecare valoare efectiva (validate_origins): origine prezenta, strat raportat exact,
valoare identica in acel strat; origins gol / partial = refuz.
r8 (forma REALA a lui Codex 0.179.0, 28.12.2026): config/read intoarce si valorile implicite completate de binar (chei
tipate cu null, tabele cu campuri null, functii implicite). Binarul e fixat prin amprenta, deci configuratia efectiva
trebuie sa fie EXACT profilul jak peste instantaneul versionat al valorilor implicite (DEFAULTS, luat din raspunsul real):
cheie in plus / lipsa, alt tip, alta valoare (inclusiv o functie true in plus sau un alias pus true) = refuz. null e
"nesetat" doar unde instantaneul are null. Provenienta ramane obligatorie pentru toate valorile profilului si pentru orice
valoare care difera de instantaneul implicit. configRequirements/read = EXACT instantaneul real (derivat din
forced_login_method = "chatgpt", dovedit pe binar: fara cheie -> requirements null).
r9: allow_login_shell = false in profil (EXPECTED); true = refuz. daemon_updates ramane false in config/read (profilul
il trimite false); acceptarea lui "stable true" e doar in `features list` (jak.ps1 GetJakFeaturesAccepted).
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
    'daemon_auto_start', 'daemon_updates', 'in_app_updates',
    'shell_snapshot', 'goals', 'multi_agent', 'workspace_dependencies', 'code_mode_host',
    'browser_use_full_cdp_access', 'in_app_chat', 'in_app_dictation', 'in_app_local_automation', 'in_app_voice',
    'auth_elicitation', 'tool_call_mcp_elicitation')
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
    # r9 (hotararea coordonatoarei, intarire): implicit true in 0.179.0 -> fixat false in profil si in override-uri.
    'allow_login_shell': False,
    'windows': {'sandbox': 'unelevated'},
    'skills': {'include_instructions': False, 'bundled': {'enabled': False}},
}
# r8: proiectul din config.toml jak, EXACT (fara alt proiect; dublura din `-c projects."..."` a fost scoasa din override-uri).
PROJECTS = {'C:\\Users\\Gazpet-Ai\\gazpet-erp': {'trust_level': 'untrusted'}}
# r8: instantaneul EXACT al valorilor implicite din Codex 0.179.0 (config/read real cu profilul jak, 28.12.2026, binar fixat
# prin amprenta): tot ce raporta binarul in afara valorilor puse de profil (EXPECTED, FEATURES_OFF, PROJECTS). Cheie, tip si
# valoare; null = nesetat. Schimbat doar printr-o captura noua pe binarul revizuit (test: teste/fixtura_0179_raspuns.json).
# r9: allow_login_shell (implicit true) a iesit de aici: e acum valoare a profilului (EXPECTED, false), captura refacuta.
DEFAULTS = json.loads(r'''{
 "agents": null,
 "allow_symlinked_codex_home": null,
 "analytics": null,
 "approvals_reviewer": null,
 "apps": null,
 "apps_mcp_product_sku": null,
 "audio": null,
 "auto_review": null,
 "background_terminal_max_timeout": 300000,
 "browser_use": null,
 "chatgpt_base_url": "https://chatgpt.com/backend-api/",
 "cloud": null,
 "code_mode": null,
 "compact_prompt": null,
 "computer_use": null,
 "daybreak": null,
 "default_permissions": null,
 "desktop": null,
 "developer_instructions": null,
 "disable_paste_burst": null,
 "experimental_compact_prompt_file": null,
 "experimental_realtime_start_instructions": null,
 "experimental_realtime_webrtc_call_base_url": null,
 "experimental_realtime_ws_backend_prompt": null,
 "experimental_realtime_ws_base_url": null,
 "experimental_realtime_ws_model": null,
 "experimental_realtime_ws_startup_context": null,
 "experimental_thread_store": null,
 "experimental_thread_store_endpoint": null,
 "experimental_use_unified_exec_tool": null,
 "feedback": null,
 "file_opener": "vscode",
 "forced_chatgpt_workspace_id": null,
 "ghost_snapshot": null,
 "goals": null,
 "hide_agent_reasoning": false,
 "history": {"max_bytes": null, "persistence": "save-all"},
 "hooks": null,
 "include_apps_instructions": true,
 "include_collaboration_mode_instructions": true,
 "include_environment_context": true,
 "include_environment_context_time": true,
 "include_permissions_instructions": true,
 "instructions": null,
 "js_repl_node_module_dirs": null,
 "js_repl_node_path": null,
 "log_dir": null,
 "marketplaces": {},
 "mcp_enterprise_managed_auth": null,
 "mcp_oauth_callback_port": null,
 "mcp_oauth_callback_url": null,
 "mcp_oauth_credentials_store": "auto",
 "mcp_optional_startup_grace_ms": null,
 "mcp_servers": {},
 "memories": null,
 "model_auto_compact_token_limit": null,
 "model_auto_compact_token_limit_scope": null,
 "model_catalog_json": null,
 "model_context_window": null,
 "model_instructions_file": null,
 "model_post_turn_compact_threshold_percent": null,
 "model_provider": null,
 "model_providers": {},
 "model_reasoning_summary": null,
 "model_verbosity": null,
 "notice": null,
 "openai_base_url": null,
 "orchestrator": null,
 "oss_provider": null,
 "otel": null,
 "permissions": null,
 "personality": null,
 "plan_mode_reasoning_effort": null,
 "plugins": {},
 "profile": null,
 "profiles": {},
 "project_doc_fallback_filenames": [],
 "project_doc_max_bytes": 32768,
 "project_root_markers": [".git"],
 "realtime": null,
 "responses": null,
 "responses_api_metadata": null,
 "review_model": null,
 "rollout_trace": null,
 "sandbox_workspace_write": null,
 "service_tier": null,
 "shell_environment_policy": {"exclude": null, "experimental_use_profile": null, "filters": null, "ignore_default_excludes": null, "include_only": null, "inherit": null, "set": null},
 "show_raw_agent_reasoning": null,
 "sqlite_home": null,
 "suppress_unstable_features_warning": null,
 "thread_unload_delay_secs": null,
 "tool_output_token_limit": null,
 "tool_suggest": null,
 "tools": null,
 "tui": null,
 "web_search": null,
 "windows": {"allow_mxc": null}
}''')
# Functiile implicite raportate de config/read in tabelul `features` (in afara celor din FEATURES_OFF), EXACT.
DEFAULTS['features'] = json.loads(r'''{
 "api_key_cyber_access_programs": true,
 "api_key_model_discovery": true,
 "background_paginated_rollout_migration": false,
 "chatgpt_account_switching": false,
 "codex_apps_mcp_2026_07_28": false,
 "daybreak_program_propagation": false,
 "mcp_2026_07_28": false,
 "mcp_connection_sharing": true,
 "mcp_lazy_stdio_startup": true,
 "mcp_shared_repl_cwd": true,
 "mentions_v2": true,
 "network_proxy": null,
 "realtime_frames_local": false,
 "windows_sandbox_service": false
}''')
# r8: configRequirements/read pe binarul real, EXACT. allowedLoginMethods / allowLocal vin din forced_login_method = "chatgpt"
# (dovedit: profil gol -> requirements null; "api" -> ["api"]). Orice cerinta in plus / alta = refuz.
REQUIREMENTS = {'supportsIndependentSpeedModes': True, 'requirements': json.loads(r'''{
 "additionalDeveloperInstructions": null,
 "allowAppshots": null,
 "allowBrowserAndComputerUse": null,
 "allowLocal": true,
 "allowLoginShell": null,
 "allowManagedHooksOnly": null,
 "allowRemoteControl": null,
 "allowedApprovalPolicies": null,
 "allowedApprovalsReviewers": null,
 "allowedLoginMethods": ["chatgpt"],
 "allowedModelProviders": null,
 "allowedPermissionProfiles": null,
 "allowedSandboxModes": null,
 "allowedWebSearchModes": null,
 "allowedWindowsSandboxImplementations": null,
 "application": null,
 "autoReview": null,
 "browserUse": null,
 "chatgptBaseUrl": null,
 "checkForUpdateOnStartup": null,
 "cliAuthCredentialsStore": null,
 "computerUse": null,
 "defaultPermissions": null,
 "enforceResidency": null,
 "featureRequirements": null,
 "feedback": null,
 "hooks": null,
 "inAppBrowser": null,
 "logDir": null,
 "modelCatalogJson": null,
 "modelProvider": null,
 "modelProviders": null,
 "models": null,
 "network": null,
 "otel": null,
 "sqliteHome": null,
 "workspaceAnnouncements": null
}''')}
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


def profile():
    """Valorile puse de profilul jak (config.toml + override-uri): EXPECTED + functiile oprite + proiectul."""
    value = json.loads(json.dumps(EXPECTED))
    value['features'] = {name: False for name in FEATURES_OFF}
    value['projects'] = json.loads(json.dumps(PROJECTS))
    return value


def merged(base, top):
    """Copie a lui base cu top pus deasupra (tabelele se imbina pe chei, restul se inlocuieste)."""
    out = json.loads(json.dumps(base))
    for key, value in top.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = merged(out[key], value)
        else:
            out[key] = json.loads(json.dumps(value))
    return out


def wanted():
    """Configuratia efectiva asteptata: profilul jak peste instantaneul valorilor implicite."""
    return merged(DEFAULTS, profile())


def validate(config):
    """Configuratia efectiva (config/read): EXACT wanted(), orice abatere = refuz (motivul = cheia, fara valori)."""
    if not isinstance(config, dict):
        raise ValueError('config')
    want = wanted()
    # Intai cheile profilului (motivul spune ce valoare a profilului a fost schimbata), apoi restul.
    for key in tuple(EXPECTED) + ('features', 'projects'):
        if not exact(config.get(key, MISSING), want[key]):
            raise ValueError(key)
    for key in config:
        if key not in want:
            raise ValueError('cheie_in_plus')
    for key, value in want.items():
        if key not in config:
            raise ValueError('cheie_lipsa')
        if not exact(config[key], value):
            raise ValueError('valoare_implicita')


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
    r8: pe forma reala, valorile implicite completate de binar NU au origine. Origine obligatorie: (a) fiecare valoare
    a profilului jak (profile()) si (b) orice valoare care difera de instantaneul DEFAULTS sau nu exista in el. O valoare
    identica cu instantaneul si din afara profilului poate lipsi din origins; daca are origine, (2) si (3) se aplica.
    """
    if not isinstance(config, dict) or not origins:
        raise ValueError('origine_lipsa')
    profile_paths = {path for path, node in config_nodes(profile()) if path and not isinstance(node, dict)}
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
        # Tabelele / listele NEGOALE se dovedesc prin elementele lor (scalari, verificati aici); cele GOALE nu au
        # elemente, deci se verifica ele insele (r8, Jakarinos r1 P2: `notify = []` din profil trecea fara dovada).
        if not path or node is None or (isinstance(node, (dict, list)) and node):
            continue
        in_profile = any(path[:size] in profile_paths for size in range(1, len(path) + 1))
        if not in_profile and exact(node_at(DEFAULTS, path), node):
            continue
        if any('.'.join(path[:size]) in covered for size in range(1, len(path) + 1)):
            continue
        if isinstance(node, (dict, list)):
            # Pe binarul real o lista / un tabel gol nu primeste origine (fixtura: `notify` = [] fara origine).
            # Dovada = straturile raportate (deja limitate la user / sessionFlags / system gol): cel putin unul
            # contine la aceasta cale EXACT valoarea efectiva si niciunul nu contine alta valoare.
            held = [node_at(layer.get('config'), path) for layer in layers]
            held = [value for value in held if value is not MISSING]
            if held and all(exact(value, node) for value in held):
                continue
        raise ValueError('origine_lipsa')


def validate_requirements(result):
    """Cerinte administrate (registru, requirements.toml, MDM, cloud): EXACT instantaneul real (REQUIREMENTS).

    r8: pe 0.179.0 raspunsul nu e null - contine cerinta derivata din forced_login_method (allowedLoginMethods ["chatgpt"],
    allowLocal true), restul null. Orice alta cerinta / valoare / cheie (in plus sau lipsa) = refuz.
    """
    if not exact(result, REQUIREMENTS):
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
