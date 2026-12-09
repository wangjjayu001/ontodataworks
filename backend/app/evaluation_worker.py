"""Source authorization synchronizer; Meridian owns task triggers and judge jobs."""
import time
import logging
from fastapi import HTTPException, Request
from sqlalchemy import select
from .db import SessionLocal, User
from .evaluation_tasks import EvaluationBinding, sync_sources, scoped, source_run, evidence_snapshot
from .evaluation import replay, ReplayInput, case_replay

log = logging.getLogger(__name__)

def tick():
    with SessionLocal() as db:
        bindings = db.scalars(select(EvaluationBinding)).all()
        for binding in bindings:
            user = db.get(User, binding.actor_id)
            if not user or not user.enabled or user.role not in {'admin', 'developer'}:
                continue
            wid = binding.workspace_id
            try:
                sync_sources(db, wid, user)
                for item in scoped(wid, user, '/replay-work').get('records', []):
                    source = source_run(db, user, wid, item['source_id'], write=True)
                    request = Request({'type': 'http', 'method': 'POST', 'path': '/internal/evaluation-replay',
                                       'headers': [(b'idempotency-key', ('automatic-replay:' + item['id']).encode())]})
                    response = replay(wid, source.id, ReplayInput(model_selection=item['task_snapshot'].get('replay_model_selection')), request, user, db)
                    run_id = response['data']['run']['id']
                    target = case_replay(db, wid, user, source, run_id)
                    from .evaluation import SCOREABLE
                    states = [r.get('state') for r in target.payload.get('requirements', [])] or [target.state]
                    if all(state in SCOREABLE for state in states):
                        snapshot = evidence_snapshot(target)
                        payload = {'replay_run_id': run_id, 'judge_input': snapshot['judge_input'], 'checks': snapshot['checks']}
                    else:
                        payload = {'replay_run_id': run_id, 'error': '重放已创建；请在智能问数完成本次澄清、口径确认与执行后重新评分。'}
                    scoped(wid, user, '/items/' + item['id'] + '/replay', 'POST', payload)
            except Exception as exc:
                db.rollback()
                log.warning('Evaluation sync failed for workspace=%s actor=%s type=%s', wid, user.id, type(exc).__name__)

def main():
    logging.basicConfig(level=logging.INFO)
    while True:
        tick()
        time.sleep(15)

if __name__ == '__main__':
    main()
