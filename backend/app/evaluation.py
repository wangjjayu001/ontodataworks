
"""Workspace façade for Meridian cases and replay of an existing question."""
import json
import os
import re
from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from fastapi import APIRouter, Depends, Request as WebRequest
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select

from .agent import check_run_access, fail, run_row, start_run
from .agent_models import AgentRun
from .agent_planner import canonical_hash
from .knowledge import pinned
from .security import db_session, identity, workspace_access

router = APIRouter(prefix="/api/workspaces/{wid}/evaluation", tags=["evaluation"])
PROTOCOL = "ontodataworks-meridian/1.0"
SCOREABLE = {"DELIVERED", "MODEL_FAILED", "EXECUTION_FAILED", "CANCELLED", "BLOCKED_EVIDENCE", "GOVERNANCE_REQUIRED", "BLOCKED_POLICY", "BLOCKED_PERMISSION", "SOURCE_STALE"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def meridian(path, method="GET", body=None):
    base = os.environ.get("MERIDIAN_INTEGRATION_URL", "").rstrip("/")
    internal = os.environ.get("MERIDIAN_INTERNAL_TOKEN", "")
    token = os.environ.get("MERIDIAN_INTEGRATION_TOKEN", "")
    parsed = urlsplit(base)
    if (not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment
            or parsed.scheme not in {"http", "https"} or len(token) < 32 or not internal):
        fail("MERIDIAN_NOT_CONFIGURED", "请配置 Meridian 外部评测服务", 503)
    request = Request(base + "/api/internal/ontodataworks/v1" + path, method=method,
                      data=json.dumps(body, ensure_ascii=False, allow_nan=False).encode() if body is not None else None,
                      headers={"Content-Type": "application/json", "X-Internal-Token": internal,
                               "X-OntoDataWorks-Token": token})
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=8) as response:
            raw = response.read(2_000_001)
            if len(raw) > 2_000_000:
                raise ValueError("oversized response")
        reply = json.loads(raw)
        if not isinstance(reply, dict):
            raise ValueError("invalid envelope")
        if reply.get("code") not in {0, 200}:
            code = reply.get("code")
            fail("MERIDIAN_REJECTED", "Meridian 拒绝了该操作", code if code in {404, 409, 422} else 502)
        return reply["data"]
    except HTTPError as error:
        fail("MERIDIAN_REJECTED", "Meridian 拒绝了该操作", error.code if error.code in {404, 409, 422} else 502)
    except (URLError, TimeoutError, ValueError, KeyError):
        fail("MERIDIAN_UNAVAILABLE", "Meridian 评测服务暂不可用", 503)


class ReplayInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model_selection: dict | None = None


class ScoreInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    replay_run_id: str = Field(min_length=1, max_length=80)
    retry: bool = False
    knowledge_expected_text: str | None = Field(default=None, min_length=1, max_length=4000)
    knowledge_expected_source: str | None = Field(default=None, min_length=1, max_length=120)
    expected_metric_value: str | None = Field(default=None, min_length=1, max_length=80)


class AnnotationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str
    reason: str = Field(min_length=1, max_length=2000)
    correction: str = Field(default="", max_length=2000)
    requirement_id: str | None = Field(default=None, max_length=80)
    replay_run_id: str | None = Field(default=None, max_length=80)
    grade: Literal["good", "acceptable", "bad"] | None = None
    score: int | None = Field(default=None, ge=0, le=100, strict=True)
    tags: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]] | None = Field(default=None, max_length=12)
    agree_with_model: bool | None = Field(default=None, strict=True)
    attempt_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


def source_run(db, user, wid, run_id, write=False):
    workspace_access(db, user, wid, write=write)
    row = run_row(db, wid, run_id, user)
    check_run_access(db, row, user)
    if row.payload.get("evaluation"):
        fail("EVAL_SOURCE_INVALID", "请选择原始问数会话", 422)
    if not row.payload.get("message", {}).get("text"):
        fail("EVAL_SOURCE_INVALID", "原会话缺少可重跑的问题", 422)
    return row


def case_ref(row):
    return canonical_hash({"workspace": row.workspace_id, "actor": row.actor_id, "source_run_id": row.id})


def case_path(row):
    return "/cases/" + case_ref(row)


def case_replay(db, wid, user, source, replay_id):
    replayed = run_row(db, wid, replay_id, user)
    check_run_access(db, replayed, user)
    target = replayed.payload.get("evaluation") or {}
    if target.get("target_ref") != case_ref(source) or target.get("source_run_id") != source.id:
        fail("EVAL_REPLAY_MISMATCH", "此运行不属于当前评测案例", 409)
    return replayed


def idempotency(request):
    key = request.headers.get("Idempotency-Key", "")
    if not key or len(key) > 180:
        fail("IDEMPOTENCY_KEY_REQUIRED", "请提供有效的幂等键", 400)
    return key


def register(row, user):
    return meridian(case_path(row), "PUT", {"source_run_id": row.id,
                                          "actor": str(user.id), "conversation_id": row.conversation_id})


@router.get("/capabilities")
def capabilities(wid: int, user=Depends(identity), db=Depends(db_session)):
    workspace_access(db, user, wid)
    value = meridian("/capabilities")
    if value.get("protocol") != PROTOCOL or value.get("external_case") is not True:
        fail("MERIDIAN_PROTOCOL_MISMATCH", "Meridian 外部评测协议不兼容", 502)
    return value


@router.get("/sources/{run_id}")
def get_case(wid: int, run_id: str, user=Depends(identity), db=Depends(db_session)):
    row = source_run(db, user, wid, run_id)
    candidates = db.scalars(select(AgentRun).where(AgentRun.workspace_id == wid, AgentRun.actor_id == user.id,
        AgentRun.payload["evaluation"]["source_run_id"].as_string() == run_id).order_by(AgentRun.created_at.desc()).limit(30))
    from .agent import view
    replays = []
    for item in candidates:
        check_run_access(db, item, user)
        replays.append(view(item, user))
    from fastapi import HTTPException
    try:
        external = meridian(case_path(row))
    except HTTPException as error:
        if error.status_code != 404:
            raise
        external = None
    return {"source": view(row, user), "case": external, "replays": replays}


@router.post("/sources/{run_id}/replay", status_code=202)
def replay(wid: int, run_id: str, body: ReplayInput, request: WebRequest,
           user=Depends(identity), db=Depends(db_session)):
    idempotency(request)
    row = source_run(db, user, wid, run_id, write=True)
    deployment = row.payload.get("pinned_deployment") or {}
    pinned(db, wid, deployment)
    if row.payload.get("execution_mode") != "local_validation":
        fail("EVAL_SCOPE_UNSUPPORTED", "当前评测仅开放本地技术验证", 422)
    register(row, user)
    mode = row.payload.get("interaction_mode", "CONVERSATION")
    return start_run(wid, {
        "message": {"text": row.payload["message"]["text"]}, "interaction_mode": mode,
        "model_selection": body.model_selection, "execution_mode": "local_validation",
    }, request, user, db, evaluation={"deployment": deployment, "target_ref": case_ref(row), "source_run_id": row.id})


def score_evidence(replayed):
    payload = replayed.payload
    evidence = []
    for requirement in payload.get("requirements", []):
        result = requirement.get("result") or {}
        evidence.append({
            "state": requirement["state"],
            "column_count": len(result.get("columns") or []),
            "returned_row_count": len(result.get("rows") or []),
            "truncated": result.get("truncated"),
            "knowledge_citations": len(requirement.get("knowledge_citations", [])),
            "metric_verified": bool(requirement.get("metric_confirmation")),
            "read_only_gate": (requirement.get("gate", {}).get("checks") or {}).get("read_only") is True,
        })
    # Only execution shape is delegated; question, row values and SQL stay local.
    return json.dumps({"model": payload.get("model_selection", {}).get("model"),
                       "state": replayed.state, "knowledge_citations": len(payload.get("knowledge_citations", [])),
                       "requirements": evidence}, ensure_ascii=False)


def check_outcome(replayed, body, states):
    expected_text = (body.knowledge_expected_text or "").strip()
    expected_source = (body.knowledge_expected_source or "").strip()
    expected_value = (body.expected_metric_value or "").strip()
    payload = replayed.payload
    if expected_value:
        if (expected_source or expected_text or payload.get("interaction_mode") == "KNOWLEDGE"
                or not re.fullmatch(r"-?[0-9]+(?:\.[0-9]+)?", expected_value)):
            fail("EVAL_GOLD_INVALID", "请为单指标数据查询填写有效数字", 422)
        requirements = payload.get("requirements") or []
        result = (requirements[0].get("result") or {}) if len(requirements) == 1 else {}
        columns, rows = result.get("columns") or [], result.get("rows") or []
        outcome = "UNKNOWN"
        if (states == ["DELIVERED"] and columns == ["metric_value"] and len(rows) == 1
                and len(rows[0]) == 1 and isinstance(rows[0][0], (int, float, str)) and not isinstance(rows[0][0], bool)
                and not result.get("truncated")):
            try:
                observed = Decimal(str(rows[0][0]))
                if observed.is_finite():
                    outcome = "PASS" if observed == Decimal(expected_value) else "FAIL"
            except InvalidOperation:
                pass
        return {"execution_states": states, "business_correctness": outcome,
                "gold_ref": canonical_hash({"kind": "exact_scalar", "value": expected_value}),
                "check_type": "exact_scalar"}
    if not expected_text and not expected_source:
        return {"execution_states": states, "business_correctness": "UNKNOWN", "gold_ref": None}
    if not expected_text or not expected_source:
        fail("EVAL_GOLD_INVALID", "请同时填写独立核验的原文与来源编号", 422)
    if payload.get("interaction_mode") != "KNOWLEDGE":
        fail("EVAL_GOLD_INVALID", "当前原文断言仅用于知识查询", 422)
    matches = [item for item in payload.get("knowledge_citations", [])
               if item["source_ref"]["asset_id"] == expected_source and item["text"] == expected_text]
    return {
        "execution_states": states, "business_correctness": "PASS" if matches else "FAIL",
        "gold_ref": canonical_hash({"kind": "exact_knowledge", "source": expected_source, "text": expected_text}),
        "check_type": "exact_knowledge", "matched_citations": len(matches),
    }


@router.post("/sources/{run_id}/score", status_code=202)
def score(wid: int, run_id: str, body: ScoreInput, request: WebRequest,
          user=Depends(identity), db=Depends(db_session)):
    command_key = idempotency(request)
    row = source_run(db, user, wid, run_id, write=True)
    replayed = case_replay(db, wid, user, row, body.replay_run_id)
    states = [item["state"] for item in replayed.payload.get("requirements", [])] or [replayed.state]
    if any(state not in SCOREABLE for state in states):
        fail("EVAL_REPLAY_INCOMPLETE", "请先完成新运行的澄清、确认和执行", 409)
    checks = check_outcome(replayed, body, states)
    register(row, user)
    attempt = canonical_hash({"run": replayed.id, "gold_ref": checks["gold_ref"],
                              "retry": command_key if body.retry else None})
    return meridian(case_path(row) + "/attempts/" + attempt, "PUT", {
        "replay_run_id": replayed.id, "judge_input": score_evidence(replayed),
        "checks": checks,
    })


@router.post("/sources/{run_id}/annotations", status_code=201)
def annotate(wid: int, run_id: str, body: AnnotationInput, request: WebRequest,
             user=Depends(identity), db=Depends(db_session)):
    key = idempotency(request)
    row = source_run(db, user, wid, run_id, write=True)
    target = case_replay(db, wid, user, row, body.replay_run_id) if body.replay_run_id else row
    if body.label not in {"correct", "incorrect", "undetermined"} or not body.reason.strip():
        fail("ANNOTATION_INVALID", "请选择标注结论并填写依据", 422)
    if body.requirement_id and body.requirement_id not in {req["id"] for req in target.payload.get("requirements", [])}:
        fail("ANNOTATION_TARGET_INVALID", "需求项不属于所选运行", 422)
    if body.agree_with_model is not None and not body.attempt_id:
        fail("ANNOTATION_TARGET_INVALID", "请选择已完成的模型评测", 422)
    case = register(row, user)
    if body.attempt_id and not any(
        attempt["id"] == body.attempt_id and attempt["state"] == "SUCCEEDED"
        and attempt["replay_run_id"] == (body.replay_run_id or row.id) for attempt in case.get("attempts", [])
    ):
        fail("ANNOTATION_TARGET_INVALID", "评测结果不属于所选运行或尚未完成", 422)
    revision = canonical_hash({"case": case_ref(row), "actor": user.id, "key": key})
    optional_fields = {"grade", "score", "tags", "agree_with_model", "attempt_id"}
    return meridian(case_path(row) + "/annotations/" + revision, "PUT",
                    {**body.model_dump(exclude=optional_fields - body.model_fields_set), "actor": str(user.id)})
