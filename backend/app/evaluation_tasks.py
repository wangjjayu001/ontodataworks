"""Authenticated task BFF and permission-checked question evidence for Meridian."""
import copy
import json
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import Integer, String, select
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base, now
from .security import identity, db_session, workspace_access
from .agent import fail, check_run_access
from .agent_models import AgentRun
from .agent_planner import canonical_hash
from .evaluation import meridian, case_ref, source_run, idempotency, SCOREABLE

router = APIRouter(prefix='/api/workspaces/{wid}/evaluation/automatic', tags=['automatic-evaluation'])


class EvaluationBinding(Base):
    __tablename__ = 'wb_evaluation_binding'
    scope: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspace_id: Mapped[int] = mapped_column(Integer, index=True)
    actor_id: Mapped[int] = mapped_column(Integer, index=True)


class Filters(BaseModel):
    model_config = ConfigDict(extra='forbid')
    keyword: str = Field(default='', max_length=500)
    source_ids: list[str] = Field(default_factory=list, max_length=100)
    statuses: list[str] = Field(default_factory=list, max_length=12)
    interaction_modes: list[Literal['KNOWLEDGE', 'CONVERSATION']] = Field(default_factory=list, max_length=2)
    time_mode: Literal['all', 'range', 'recent'] = 'all'
    recent_hours: int = Field(default=24, ge=1, le=87600)
    from_: Annotated[datetime | None, Field(alias='from')] = None
    to: datetime | None = None

    @model_validator(mode='after')
    def valid_time_range(self):
        if self.time_mode == 'range':
            if not self.from_ or not self.to or not self.from_.tzinfo or not self.to.tzinfo or self.from_ >= self.to:
                raise ValueError('指定范围需要带时区的起止时间，且起始时间早于截止时间')
        return self


class TaskInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=1, max_length=160)
    description: str = Field(default='', max_length=1000)
    judge_model: str = Field(min_length=1, max_length=256)
    mode: Literal['LOG_REVIEW', 'REPLAY'] = 'LOG_REVIEW'
    replay_model_selection: dict | None = None
    filters: Filters = Field(default_factory=Filters)
    criteria: str = Field(default='核对问题、澄清、口径、工具事实和最终结果；证据不足明确说明，不推断业务正确。', max_length=4000)
    pass_score: int = Field(default=60, ge=0, le=100)
    skip_evaluated: bool = True
    trigger: Literal['manual', 'schedule', 'realtime'] = 'manual'
    cron: str = Field(default='0 2 * * *', max_length=100)
    timezone: str = Field(default='Asia/Shanghai', max_length=80)
    enabled: bool = False
    max_cases: int = Field(default=100, ge=1, le=100)
    revision: int | None = None


def scope_for(wid, user):
    return canonical_hash({'application': 'ontodataworks', 'workspace_id': wid, 'actor_id': user.id})


def scoped(wid, user, path, method='GET', body=None):
    return meridian('/scopes/' + scope_for(wid, user) + path, method, body)


def stamped(value):
    return value.replace(tzinfo=value.tzinfo or timezone.utc).astimezone(timezone.utc).isoformat()


def evidence_snapshot(row):
    """Explicit public DTO; never serialize run payloads, secrets or model thinking."""
    p = row.payload
    reqs = []
    for r in p.get('requirements', []):
        result = r.get('result') or {}
        reqs.append({
            'question': r.get('question') or r.get('intent_frame', {}).get('question'),
            'state': r.get('state'), 'intent': r.get('intent_frame'),
            'clarifications': r.get('clarifications'), 'answers': r.get('answers'),
            'metric_confirmation': r.get('metric_confirmation'),
            'metric_card': {k: (r.get('metric_card') or {}).get(k) for k in
                            ['name', 'definition', 'unit', 'start', 'end_exclusive', 'dimensions', 'scope',
                             'business_approved', 'physical_expression', 'notice']},
            'query_plan': {k: (r.get('query_frame') or {}).get(k) for k in
                           ['metric_id', 'result_kind', 'physical_source', 'time_field_name', 'time_expression',
                            'physical_refs', 'resolved_parameters', 'dimension_ids', 'execution_authority']},
            'executed_query': {k: (r.get('preview') or {}).get(k) for k in ['sql', 'parameters', 'sql_hash']},
            'response_presentation': 'STRUCTURED_RESULT_TABLE' if result else None,
            'result': {k: result.get(k) for k in ['columns', 'column_metadata', 'rows', 'row_count', 'query_id',
                       'data_as_of', 'data_coverage', 'verified_sources', 'validation', 'warnings', 'no_data', 'truncated']},
            'knowledge_citations': [{k: c.get(k) for k in ['text', 'location', 'source_ref', 'fragment_sha256']} for c in r.get('knowledge_citations', [])],
            'error': r.get('error'),
        })
    evidence = {'data_classification': 'synthetic', 'purpose': 'LOG_REVIEW', 'question': p['message']['text'],
                'source_run_id': row.id, 'state': row.state, 'requirements': reqs,
                'final_message': p.get('message_text'),
                'knowledge_citations': [{k: c.get(k) for k in ['text', 'location', 'source_ref', 'fragment_sha256']}
                                       for c in p.get('knowledge_citations', [])],
                'semantic_version': p.get('pinned_deployment'), 'model': p.get('model_selection'),
                'limitations': ['无独立金标时只评价证据支持程度，查询成功不能证明业务正确',
                                '问数界面以结果表、列标签、计算口径和校验信息答复；未另行生成自然语言回答。按实际交付格式评价。']}
    for req in evidence['requirements']:
        rows = req['result'].get('rows')
        if isinstance(rows, list) and len(rows) > 30:
            req['result']['rows'] = rows[:30]
            req['result']['evaluation_preview_truncated'] = True
    raw = json.dumps(evidence, ensure_ascii=False, allow_nan=False, default=str)
    if len(raw) > 50000:
        for req in evidence['requirements']:
            req['result']['rows'] = []
            req['result']['evaluation_preview_truncated'] = True
        raw = json.dumps(evidence, ensure_ascii=False, allow_nan=False, default=str)
    if len(raw) > 60000:
        fail('EVAL_EVIDENCE_TOO_LARGE', '本次证据超出评分预算，需缩小范围', 422)
    return {'source_id': row.id, 'version': canonical_hash(evidence), 'case_id': case_ref(row),
            'context': {'source_run_id': row.id, 'actor': str(row.actor_id), 'conversation_id': row.conversation_id},
            'title': p['message']['text'][:160], 'question': p['message']['text'], 'state': row.state,
            'updated_at': stamped(row.updated_at), 'interaction_mode': p.get('interaction_mode', 'CONVERSATION'),
            'model': (p.get('model_selection') or {}).get('model'), 'judge_input': raw,
            'checks': {'business_correctness': 'UNKNOWN', 'execution_states': [r.get('state') for r in reqs] or [row.state]}}


def sync_sources(db, wid, user):
    workspace_access(db, user, wid, write=True)
    records = []
    candidates = db.scalars(select(AgentRun).where(AgentRun.workspace_id == wid, AgentRun.actor_id == user.id)
                           .order_by(AgentRun.updated_at.desc()).limit(500))
    for row in candidates:
        p = row.payload
        if p.get('evaluation') or p.get('execution_mode') != 'local_validation' or not p.get('message', {}).get('text'):
            continue
        states = [r.get('state') for r in p.get('requirements', [])] or [row.state]
        if any(s not in SCOREABLE for s in states):
            continue
        try:
            check_run_access(db, row, user)
            records.append(evidence_snapshot(row))
        except HTTPException:
            continue
    value = scoped(wid, user, '/sources', 'PUT', {'sources': records})
    scope = scope_for(wid, user)
    if not db.get(EvaluationBinding, scope):
        db.add(EvaluationBinding(scope=scope, workspace_id=wid, actor_id=user.id))
        db.commit()
    return value


def authorize_results(db, wid, user, value):
    """No result preview or export bypasses current source policies."""
    for item in value.get('results', []):
        source_run(db, user, wid, item['source_id'])
    return value


@router.get('/options')
def options(wid: int, user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid)
    return scoped(wid, user, '/options')


@router.post('/sync')
def sync(wid: int, user=Depends(identity), db=Depends(db_session)):
    return sync_sources(db, wid, user)


@router.post('/candidates')
def candidates(wid: int, body: Filters, user=Depends(identity), db=Depends(db_session)):
    sync_sources(db, wid, user)
    filters = body.model_dump(by_alias=True, mode='json')
    return scoped(wid, user, '/candidates', 'POST', {'filters': filters})


@router.get('/tasks')
def tasks(wid: int, user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid)
    return scoped(wid, user, '/tasks')


@router.post('/tasks', status_code=201)
def create(wid: int, body: TaskInput, request: Request, user=Depends(identity), db=Depends(db_session)):
    sync_sources(db, wid, user)
    value = body.model_dump(by_alias=True, mode='json')
    value['command_key'] = idempotency(request)
    return scoped(wid, user, '/tasks', 'POST', value)


@router.get('/tasks/{task_id}')
def detail(wid: int, task_id: str, user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid)
    return authorize_results(db, wid, user, scoped(wid, user, '/tasks/' + valid_id(task_id)))


def valid_id(value):
    import re
    if not re.fullmatch('[a-f0-9]{32}', value):
        fail('EVAL_ID_INVALID', '评测标识无效', 422)
    return value


@router.put('/tasks/{task_id}')
def update(wid: int, task_id: str, body: TaskInput, user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid, write=True)
    return scoped(wid, user, '/tasks/' + valid_id(task_id), 'PUT', body.model_dump(by_alias=True, mode='json'))


@router.post('/tasks/{task_id}/{action}')
def task_command(wid: int, task_id: str, action: str, body: dict, request: Request,
                 user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid, write=True)
    if action not in {'run', 'enabled', 'archive'}:
        fail('ACTION_INVALID', '不支持的任务操作', 422)
    sync_sources(db, wid, user)
    payload = {'command_key': idempotency(request)} if action == 'run' else {'enabled': body.get('enabled') is True}
    return scoped(wid, user, '/tasks/' + valid_id(task_id) + '/' + action, 'POST', payload)


@router.post('/{kind}/{target_id}/{action}')
def result_command(wid: int, kind: str, target_id: str, action: str, body: dict,
                   user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid, write=True)
    if (kind, action) not in {('runs', 'stop'), ('items', 'rerun')}:
        fail('ACTION_INVALID', '不支持的评测操作', 422)
    sync_sources(db, wid, user)
    return scoped(wid, user, '/' + kind + '/' + valid_id(target_id) + '/' + action, 'POST', {})


@router.post('/cron-preview')
def cron_preview(wid: int, body: dict, user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid)
    return scoped(wid, user, '/cron-preview', 'POST', {'cron': str(body.get('cron', ''))[:100], 'timezone': str(body.get('timezone', 'Asia/Shanghai'))[:80]})


@router.get('/tasks/{task_id}/export')
def export(wid: int, task_id: str, user=Depends(identity), db=Depends(db_session)):
    import csv
    import io
    t = detail(wid, task_id, user, db)
    out = io.StringIO(); writer = csv.writer(out)
    writer.writerow(['source_run_id', 'batch_id', 'state', 'judge_model', 'score', 'summary'])
    for row in t.get('results', []):
        a = row.get('attempt') or {}; r = a.get('result') or {}
        def cell(v):
            s = str(v) if v is not None else ''
            return "'" + s if s.startswith(('=', '+', '-', '@')) else s
        writer.writerow([cell(v) for v in [row['source_id'], row['run_id'], row['status'], a.get('judge_model'), r.get('score'), r.get('summary')]])
    return Response('\ufeff' + out.getvalue(), media_type='text/csv', headers={'Content-Disposition': 'attachment; filename="evaluation-results.csv"'})
