"""Start/stop the dedicated local evaluation services, never the reference Meridian.

Provision the two named containers and local secrets first; see deployment docs.
No credentials are printed or passed on a process command line.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
LOCAL = ROOT / 'local/automatic-evaluation'
CONTAINERS = ('onto-auto-mysql', 'onto-auto-meridian')
EXECUTOR = ROOT / 'scripts/meridian_judge_executor.py'


def healthy():
    try:
        with urllib.request.urlopen('http://127.0.0.1:19292/health', timeout=2) as r:
            return json.load(r).get('runtime') == 'real-codex-app-server'
    except Exception:
        return False


def managed_process():
    pidfile = LOCAL / 'judge.pid'
    if not pidfile.exists() or os.name != 'nt':
        return None
    pid = int(pidfile.read_text().strip())
    cmd = f"Get-CimInstance Win32_Process -Filter 'ProcessId={pid}' | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"
    r = subprocess.run(['powershell', '-NoProfile', '-Command', cmd], capture_output=True, text=True, encoding='utf-8', errors='replace')
    if not r.stdout.strip():
        return None
    p = json.loads(r.stdout)
    return pid if str(EXECUTOR).casefold() in p.get('CommandLine', '').casefold() else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['start', 'stop', 'status'])
    args = parser.parse_args()
    if args.action == 'status':
        subprocess.run(['docker', 'ps', '-a', '--filter', 'name=onto-auto-', '--format', '{{.Names}} {{.Status}}'], check=True)
        print('Real model executor:', 'healthy' if healthy() else 'unavailable')
        return
    if args.action == 'stop':
        pid = managed_process()
        if pid:
            subprocess.run(['taskkill', '/PID', str(pid), '/T', '/F'], check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['docker', 'stop', CONTAINERS[1], CONTAINERS[0]], check=True)
        return
    LOCAL.mkdir(parents=True, exist_ok=True)
    if not healthy():
        if not (LOCAL / 'secrets.json').is_file():
            raise SystemExit('Missing ignored local/automatic-evaluation/secrets.json; follow deployment instructions.')
        env = os.environ.copy()
        env['PYTHONPATH'] = str(ROOT / 'backend')
        env['PYTHONIOENCODING'] = 'utf-8'
        with (LOCAL/'judge.stdout.log').open('ab') as out, (LOCAL/'judge.stderr.log').open('ab') as err:
            p = subprocess.Popen([sys.executable, '-X', 'utf8', str(EXECUTOR)], cwd=ROOT, env=env,
                                 stdout=out, stderr=err, creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        (LOCAL/'judge.pid').write_text(str(p.pid), 'ascii')
        for _ in range(20):
            if healthy():
                break
            if p.poll() is not None:
                raise SystemExit('Executor failed; inspect ignored local logs.')
            time.sleep(0.5)
        else:
            raise SystemExit('Executor health timed out; inspect ignored local logs.')
    subprocess.run(['docker', 'start', *CONTAINERS], check=True)
    print('Dedicated evaluation services started. Platform API and evaluation-worker must also be running.')


if __name__ == '__main__':
    main()
