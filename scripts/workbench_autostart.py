"""Run scheduled management through pythonw without creating a Windows console."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys


ROOT = Path(__file__).resolve().parent.parent


def main():
    local = ROOT / 'local'
    local.mkdir(exist_ok=True)
    if (local / 'autostart.paused').exists():
        return 0
    log = local / 'autostart.log'
    if log.exists() and log.stat().st_size > 1024 * 1024:
        log.replace(local / 'autostart.previous.log')
    shell = Path(os.environ['WINDIR']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    arguments = [str(shell), '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden',
                 '-ExecutionPolicy', 'Bypass', '-File', str(ROOT / 'Manage-Workbench.ps1'),
                 '-Action', 'Start', '-Automatic']
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    with log.open('ab', buffering=0) as output:
        try:
            # Only wait for management, not its persistent bridge/tunnel children.
            result = subprocess.run(arguments, cwd=ROOT, stdin=subprocess.DEVNULL,
                                    stdout=output, stderr=output,
                                    creationflags=subprocess.CREATE_NO_WINDOW,
                                    startupinfo=startup, timeout=540)
            return result.returncode
        except subprocess.TimeoutExpired:
            output.write(b'Automatic management exceeded its nine-minute timeout.\n')
            return 1
        except OSError:
            output.write(b'Automatic management could not launch Windows PowerShell.\n')
            return 1


if __name__ == '__main__':
    sys.exit(main())
