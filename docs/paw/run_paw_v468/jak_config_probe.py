"""Read-only app-server config/read probe. No thread, turn or model request."""
import json
import queue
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


def validate(config):
    if not isinstance(config, dict) or config.get('notify') != []:
        raise ValueError('notify')
    if config.get('hooks') not in (None, {}):
        raise ValueError('hooks')
    if config.get('mcp_servers') not in (None, {}):
        raise ValueError('mcp')
    # 0.179.0: pluginuri si marketplace-uri declarate in config = cod / continut extern incarcat.
    for key in ('plugins', 'marketplaces'):
        if config.get(key) not in (None, {}):
            raise ValueError(key)
    if config.get('model') != EXPECTED_MODEL or config.get('model_reasoning_effort') != EXPECTED_EFFORT:
        raise ValueError('model')
    if config.get('check_for_update_on_startup') is not False:
        raise ValueError('update')
    features = config.get('features')
    if not isinstance(features, dict):
        raise ValueError('features')
    for name in FEATURES_OFF:
        if features.get(name) is not False:
            raise ValueError('features')


def main(argv):
    exe, cli, cwd, *overrides = argv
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
            if value.get('id') == ident:
                if 'error' in value or 'result' not in value:
                    raise ValueError('rpc')
                return value['result']

    try:
        send({'id': 1, 'method': 'initialize', 'params': {
            'clientInfo': {'name': 'paw-jak-preflight', 'version': '4.6.8'},
            'capabilities': {'experimentalApi': True}}})
        receive(1)
        send({'method': 'initialized'})
        send({'id': 2, 'method': 'config/read', 'params': {'includeLayers': False, 'cwd': cwd}})
        validate(receive(2)['config'])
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
    except Exception:
        print('JAK_CONFIG_REFUZAT')
        sys.exit(3)
