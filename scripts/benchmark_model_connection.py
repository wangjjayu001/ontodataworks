"""Compare a saved bridge source against this bridge with identical real model settings.

Example: .venv/Scripts/python scripts/benchmark_model_connection.py --before local/performance/source-before/scripts/codex_bridge.py
Only sends public, synthetic explanation facts. Reports never include credentials.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import statistics
import sys
import time
import uuid

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / 'backend'), str(ROOT / 'scripts')]
from codex_bridge import Bridge
from app.model_runtime import MODEL_CONTRACT_VERSION, STAGE_SCHEMAS, canonical_hash
import shutil


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--before', required=True, type=Path)
    parser.add_argument('--samples', type=int, default=5)
    parser.add_argument('--output', type=Path, default=ROOT / 'local/performance/model-comparison.json')
    args = parser.parse_args()
    spec = importlib.util.spec_from_file_location('bridge_before', args.before.resolve())
    old = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(old)
    # Resolve runtime files relative to the repository, not the snapshot directory.
    old.LOCAL = ROOT / 'local'
    before = old.Bridge(ROOT / 'local/codex-bridge.token', shutil.which('codex'))
    after = Bridge(ROOT / 'local/codex-bridge.token', shutil.which('codex'))
    report = {'samples': [], 'metric': 'bridge invoke accepted to turn/start acknowledged; same model/effort/tier; model generation excluded'}
    try:
        catalog = before.models()
        default = next(m for m in catalog['models'] if m.get('isDefault'))
        selection = {'model': default.get('model') or default['id'], 'reasoningEffort': default['defaultReasoningEffort'], 'serviceTier': None}
        report['selection'] = selection
        after.models()
        # Wait for the initial two empty threads, outside the measured request.
        for future in list(after.ready_sessions.pending):
            future.result(timeout=22)
        for index in range(args.samples):
            for label, bridge in [('before', before), ('after', after)]:
                started = time.monotonic()
                connected = []
                original_progress = bridge.report_progress
                def progress(ident, phase):
                    if phase == 'MODEL_RUNNING':
                        connected.append(time.monotonic())
                    original_progress(ident, phase)
                bridge.report_progress = progress
                try:
                    result = bridge.invoke({'request_id': 'perf-' + uuid.uuid4().hex, 'stage': 'explain',
                        'input': {'facts': [{'id': 'synthetic-fact', 'description': '合成验证表已完成只读查询。'}],
                                  'instruction': '简短总结提供的事实，引用 synthetic-fact；没有额外限制时 limitations 返回空数组。'},
                        'model_selection': selection, 'data_classification': 'synthetic',
                        'model_contract_version': MODEL_CONTRACT_VERSION,
                        'output_schema_hash': canonical_hash(STAGE_SCHEMAS['explain'])})
                    assert connected and not result['tool_events']
                    report['samples'].append({'variant': label, 'index': index + 1,
                        'connect_ms': round((connected[0] - started) * 1000, 2),
                        'total_ms': round((time.monotonic() - started) * 1000, 2),
                        'model': result['model'], 'thread_id': result['thread_id'], 'output_valid': True})
                    print(json.dumps(report['samples'][-1]), flush=True)
                finally:
                    bridge.report_progress = original_progress
                args.output.parent.mkdir(parents=True, exist_ok=True)
                args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        report['summary'] = {}
        for label in ('before', 'after'):
            times = sorted(x['connect_ms'] for x in report['samples'] if x['variant'] == label)
            report['summary'][label] = {'median_ms': statistics.median(times), 'p95_ms': times[max(0, __import__('math').ceil(len(times) * .95) - 1)]}
        report['reduction_percent'] = round((1 - report['summary']['after']['median_ms'] / report['summary']['before']['median_ms']) * 100, 2)
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps(report['summary']), flush=True)
        print('Connection reduction:', report['reduction_percent'], '%', flush=True)
    finally:
        after.close()
        if after.ready_sessions:
            after.ready_sessions.executor.shutdown(wait=True)


if __name__ == '__main__':
    main()
