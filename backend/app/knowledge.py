
"""Structured knowledge staged and published through existing semantic assets."""
import csv
import hashlib
import io
import json
import re
from collections import defaultdict

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from . import semantic as sem
from .security import db_session, identity, workspace_access
from .semantic_models import SemanticGovernance, SemanticIndex, SemanticRelease, SemanticRevision, SemanticSourceBlob
from .semantic_seed import make_asset

router = APIRouter(prefix="/api/workspaces/{wid}/knowledge", tags=["knowledge"])
PREFIX = "source:knowledge."
FORMATS = {"markdown", "json", "csv"}


class KnowledgeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=2, max_length=200)
    format: str
    text: str = Field(min_length=1, max_length=250_000)
    metric_id: str | None = Field(default=None, max_length=160)


class PublishInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pointer_version: int = Field(ge=0)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def structure(body):
    title = body.title.strip()
    if len(title) < 2 or body.format not in FORMATS:
        sem.failure("KNOWLEDGE_FORMAT", "请填写标题并选择 Markdown、JSON 或 CSV", 422)
    units = []

    def add(name, content, location):
        if not isinstance(name, str) or not isinstance(content, str):
            raise ValueError("标题和正文必须是文本")
        name, content = name.strip(), content.strip()
        if len(name) < 2 or len(name) > 200 or not content or len(content) > 4000:
            raise ValueError("每条知识须有2至200字标题和1至4000字正文")
        units.append({"title": name, "text": content, "location": location})

    try:
        if body.format == "json":
            value = json.loads(body.text)
            if not isinstance(value, list):
                raise ValueError("JSON 必须是含 title 和 text 字段的数组")
            for index, row in enumerate(value):
                if not isinstance(row, dict) or set(row) != {"title", "text"}:
                    raise ValueError("JSON 每条记录必须且仅包含 title 和 text")
                add(row["title"], row["text"], f"/{index}")
        elif body.format == "csv":
            reader = csv.reader(io.StringIO(body.text, newline=""), strict=True)
            if next(reader, None) != ["title", "text"]:
                raise ValueError("CSV 表头必须为 title,text")
            for row in reader:
                if len(row) != 2:
                    raise ValueError("CSV 每条记录必须有两列")
                add(*row, f"第 {reader.line_num} 行结束")
        else:
            name, start, lines = title, 1, []
            fence = None
            for number, line in enumerate(body.text.splitlines(), 1):
                mark = re.match(r"^\s*([~]{3,}|[\x60]{3,})", line)
                heading = re.match(r"^#{1,6}\s+(.+?)\s*$", line) if not fence and not mark else None
                if mark:
                    if not fence:
                        fence = mark[1]
                    elif mark[1][0] == fence[0] and len(mark[1]) >= len(fence) and not line.strip().strip(fence[0]):
                        fence = None
                if heading:
                    if any(line.strip() for line in lines):
                        add(name, "\n".join(lines), f"第 {start}–{number-1} 行")
                    name, start, lines = heading[1], number, []
                else:
                    lines.append(line)
            if fence:
                raise ValueError("Markdown 代码围栏未闭合")
            if any(line.strip() for line in lines):
                add(name, "\n".join(lines), f"第 {start}–{number} 行")
        if not units or len(units) > 60:
            raise ValueError("每份来源需要 1 至 60 条知识")
    except (ValueError, csv.Error, RecursionError) as exc:
        sem.failure("KNOWLEDGE_PARSE", str(exc), 422)
    return {"title": title, "format": body.format, "original_sha256": digest(body.text), "original": body.text, "units": units}


def admin(db, user, wid):
    workspace_access(db, user, wid, write=True)
    if user.role != "admin":
        sem.failure("BLOCKED_PERMISSION", "本地知识工作台仅对管理员开放", 403)


@router.post("/preview")
def preview(wid: int, body: KnowledgeInput, user=Depends(identity), db=Depends(db_session)):
    admin(db, user, wid)
    result = structure(body)
    return {"units": result["units"], "original_sha256": result["original_sha256"]}


@router.post("/sources", status_code=201)
def ingest(wid: int, body: KnowledgeInput, user=Depends(identity), db=Depends(db_session)):
    admin(db, user, wid)
    parsed = structure(body)
    if body.metric_id:
        deployment = sem.get_deployment(db, wid, user)
        if not deployment:
            sem.failure("KNOWLEDGE_METRIC_UNAVAILABLE", "请先部署要关联的指标", 422)
        release, _ = pinned(db, wid, deployment)
        target = next((item["asset_ref"] for item in release.content["items"]
                       if item["asset_ref"]["asset_id"] == body.metric_id
                       and item["asset_ref"]["asset_type"] == "metric"), None)
        if not target or not visible(db, wid, user, sem.resolve_asset(db, wid, target)):
            sem.failure("KNOWLEDGE_METRIC_UNAVAILABLE", "当前发布中没有可关联的指标", 422)
        parsed["metric_ref"] = target
    raw = sem.canonical(parsed)
    checksum = digest(raw)
    key = "knowledge." + checksum
    source_id = "source:" + key
    if db.bind.dialect.name == "postgresql":
        lock = int.from_bytes(bytes.fromhex(digest(f"{wid}:{source_id}"))[:8], "big", signed=True)
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": lock})
    existing = db.get(SemanticRevision, (wid, source_id, 1))
    if not existing:
        source = make_asset(wid, "source", key, parsed["title"], "知识库结构化来源", {
            "source_kind": "BUSINESS_SPEC", "uri": "archive://knowledge/" + checksum,
            "source_revision": parsed["original_sha256"], "content_sha256": checksum,
            "classification": "INTERNAL", "authority": "UNREVIEWED",
        })
        sem.save_asset(db, wid, user, source)
        db.add(SemanticSourceBlob(workspace_id=wid, source_id=source_id, content_hash=checksum,
                                 content={"raw_text": raw, "json": parsed}))
        for index, unit in enumerate(parsed["units"]):
            suffix = f"{key}.{index}"
            excerpt = sem.canonical(unit)
            evidence = make_asset(wid, "evidence", suffix, unit["title"], unit["text"], {
                "source_ref": sem.ref(source), "locator": {"kind": "JSON_POINTER", "pointer": f"/units/{index}"},
                "excerpt": excerpt, "fragment_sha256": digest(excerpt), "evidence_kind": "BUSINESS_TEXT",
                "observed_at": None, "assertion": unit["text"],
            }, [sem.ref(source)])
            sem.save_asset(db, wid, user, evidence)
            claim = make_asset(wid, "claim", suffix, unit["title"], unit["text"], {
                "subject_ref": parsed.get("metric_ref", sem.ref(source)), "claim_kind": "BUSINESS_DEFINITION",
                "statement": unit["text"], "condition": None,
                "evidence_links": [{"evidence_ref": sem.ref(evidence), "stance": "SUPPORT"}],
            }, [sem.ref(source)])
            sem.save_asset(db, wid, user, claim)
        db.commit()
    return {"source_id": source_id, "revision": 1, "unit_count": len(parsed["units"]), "content_hash": checksum}


@router.get("/sources")
def sources(wid: int, user=Depends(identity), db=Depends(db_session)):
    admin(db, user, wid)
    deployment = sem.get_deployment(db, wid, user)
    release = db.get(SemanticRelease, deployment["release_id"]) if deployment else None
    active = {item["asset_ref"]["asset_id"] for item in release.content["items"]} if release else set()
    return {
        "pointer_version": deployment["pointer_version"] if deployment else 0,
        "items": [{"source_id": row.asset_id, "title": row.content["name"], "published": row.asset_id in active,
                   "created_at": row.created_at.isoformat()}
                  for row in sem.current_assets(db, wid) if row.asset_id.startswith(PREFIX)
                  and visible(db, wid, user, row.content)],
    }


def visible(db, wid, user, asset):
    if not sem.can_read_asset(db, wid, user, asset) or not sem.validity_active(asset["validity"]):
        return False
    gov = db.get(SemanticGovernance, (wid, asset["asset_id"]))
    return not (gov and gov.revision == asset["revision"] and gov.workflow_state in {"REJECTED", "WITHDRAWN"})


def archived_knowledge(db, wid, user, source_id):
    source = db.get(SemanticRevision, (wid, source_id, 1))
    if not source_id.startswith(PREFIX) or not source or not visible(db, wid, user, source.content):
        sem.failure("KNOWLEDGE_UNAVAILABLE", "知识来源不可用", 404)
    if not sem.verify_archived_source(db, wid, source.content):
        sem.failure("KNOWLEDGE_UNVERIFIED", "原文校验失败", 409)
    blob = db.get(SemanticSourceBlob, (wid, source_id, source.content["spec"]["content_sha256"]))
    return source, json.loads(blob.content["raw_text"])


@router.get("/sources/{source_id}")
def source_detail(wid: int, source_id: str, user=Depends(identity), db=Depends(db_session)):
    admin(db, user, wid)
    source, parsed = archived_knowledge(db, wid, user, source_id)
    return {"source_id": source_id, "revision": source.revision, **parsed}


@router.post("/sources/{source_id}/publish")
def publish(wid: int, source_id: str, body: PublishInput, user=Depends(identity), db=Depends(db_session)):
    admin(db, user, wid)
    source, parsed = archived_knowledge(db, wid, user, source_id)
    suffix = source_id.split(":", 1)[1]
    rows = list(db.scalars(select(SemanticRevision).where(
        SemanticRevision.workspace_id == wid, SemanticRevision.revision == 1,
        (SemanticRevision.asset_id.startswith(f"claim:{suffix}.") |
         SemanticRevision.asset_id.startswith(f"evidence:{suffix}.")))))
    claims = [r for r in rows if r.asset_type == "claim"]
    evidence = [r for r in rows if r.asset_type == "evidence"]
    count = len(parsed["units"])
    if len(claims) != count or len(evidence) != count or any(not visible(db, wid, user, r.content) for r in rows):
        sem.failure("KNOWLEDGE_UNVERIFIED", "知识条目及证据未完整通过核验", 409)
    if any(not sem.verify_archived_evidence(db, wid, r.content) for r in evidence):
        sem.failure("KNOWLEDGE_UNVERIFIED", "段落证据校验失败", 409)
    deployment = sem.get_deployment(db, wid, user)
    if body.pointer_version != (deployment["pointer_version"] if deployment else 0):
        sem.failure("REVISION_CONFLICT", "部署已变化，请刷新后发布", 409)
    refs = {}
    if deployment:
        previous = db.get(SemanticRelease, deployment["release_id"])
        refs = {item["asset_ref"]["asset_id"]: item["asset_ref"] for item in previous.content["items"]}
    for row in [source, *rows]:
        refs[row.asset_id] = sem.ref(row.content)
    try:
        release = sem.create_release(db, wid, user, {"scope": "local_validation", "asset_refs": list(refs.values())},
                                     validated_knowledge_source=suffix)
        db.flush()
        index = sem.build_index(db, wid, user, release["release_ref"])
        db.flush()
        response = sem.activate(db, wid, user, "local_validation", {
            "release_ref": release["release_ref"], "index_snapshot_ref": index["index_snapshot_ref"],
            "expected_pointer_version": body.pointer_version,
        })
        db.commit()
    except IntegrityError:
        db.rollback()
        sem.failure("REVISION_CONFLICT", "部署已变化，请刷新后发布", 409)
    return response


def pinned(db, wid, deployment):
    release = db.get(SemanticRelease, deployment.get("release_id"))
    index = db.get(SemanticIndex, deployment.get("index_snapshot_id"))
    if (not release or not index or release.workspace_id != wid or index.workspace_id != wid
            or release.content_hash != deployment.get("release_hash") or sem.sha(release.content) != release.content_hash
            or index.content_hash != deployment.get("index_snapshot_hash") or sem.sha(index.content) != index.content_hash
            or index.release_id != release.id or index.release_hash != release.content_hash):
        sem.failure("INDEX_RELEASE_MISMATCH", "知识检索依赖的固定发布不可用", 409)
    return release, index


def recall(db, wid, user, deployment, query, *, metric_ref=None):
    release, index = pinned(db, wid, deployment)
    if release.scope == "local_validation" and user.role != "admin":
        if user.role != "guest":
            sem.failure("BLOCKED_PERMISSION", "本地验证知识仅对管理员开放", 403)
        from .guest import guest_source_for
        if not guest_source_for(db, user, wid):
            sem.failure("BLOCKED_PERMISSION", "访客只读副本尚未完成安全配置", 403)
    refs = {(item["asset_ref"]["asset_id"], item["asset_ref"]["revision"]): item["content_hash"]
            for item in release.content["items"]}

    def read(target):
        asset = sem.resolve_asset(db, wid, target)
        if refs.get((asset["asset_id"], asset["revision"])) == sem.sha(asset) and visible(db, wid, user, asset):
            return asset

    documents = []
    claims = {}
    linked = []
    for doc in index.documents:
        if doc["role"] != "claim" or not doc["target_ref"]["asset_id"].startswith("claim:knowledge."):
            continue
        claim = read(doc["target_ref"])
        if not claim or not read(claim["spec"]["subject_ref"]):
            continue
        claims[doc["document_id"]] = claim
        documents.append(doc)
        if metric_ref and claim["spec"]["subject_ref"] == metric_ref:
            linked.append({"doc": doc})
    results = []
    seen = set()
    for match in [*linked, *sem.hybrid_rank(query, documents)]:
        document = match["doc"]["document_id"]
        if document in seen:
            continue
        seen.add(document)
        claim = claims[document]
        for link in claim["spec"]["evidence_links"]:
            evidence = read(link["evidence_ref"])
            if not evidence or link["stance"] != "SUPPORT":
                continue
            source = read(evidence["spec"]["source_ref"])
            if source and sem.verify_archived_evidence(db, wid, evidence):
                unit = json.loads(evidence["spec"]["excerpt"])
                results.append({"title": claim["name"], "text": unit["text"], "location": unit["location"],
                                "source_title": source["name"], "source_ref": sem.ref(source),
                                "claim_ref": sem.ref(claim), "evidence_ref": sem.ref(evidence),
                                "subject_ref": claim["spec"]["subject_ref"],
                                "fragment_sha256": evidence["spec"]["fragment_sha256"],
                                "original_sha256": source["spec"]["source_revision"]})
        if len(results) >= 5:
            break
    return results[:5]


def check_citations(db, wid, user, citations):
    for item in citations:
        claim, evidence, source = (sem.resolve_asset(db, wid, item[key])
                                   for key in ("claim_ref", "evidence_ref", "source_ref"))
        if (not all(visible(db, wid, user, asset) for asset in (claim, evidence, source))
                or not visible(db, wid, user, sem.resolve_asset(db, wid, claim["spec"]["subject_ref"]))
                or not sem.verify_archived_evidence(db, wid, evidence)):
            sem.failure("BLOCKED_PERMISSION", "知识引用已失效或无权读取", 403)
