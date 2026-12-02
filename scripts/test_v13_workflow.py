
"""Coverage for evidence publication, replay identity and local assertions."""
import hashlib
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import agent, evaluation, knowledge, semantic
from app.agent_models import AgentRun
from app.db import Base, User, Workspace
from app.security import db_session, identity
from app.semantic_models import SemanticGovernance, SemanticRelease
from app.semantic_seed import make_asset


class KnowledgeEvaluationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine, expire_on_commit=False)
        self.user = User(id=1, username="test", display_name="test", password_hash="fixture", role="admin")
        self.db.add_all([self.user, Workspace(id=1, name="fixture"), Workspace(id=2, name="other")])
        self.db.commit()
        app = FastAPI()
        for router in [agent.router, knowledge.router, evaluation.router]:
            app.include_router(router)
        app.dependency_overrides[identity] = lambda: self.user
        app.dependency_overrides[db_session] = lambda: self.db
        self.client = TestClient(app)
        self.base = "/api/workspaces/1"
        self.body = {
            "title": "Cutoff guidelines",
            "format": "markdown",
            "text": "# Order cutoff\nOrders close at 16:45.\n\n# Archive policy\nKeep records for 90 days.",
        }

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def post(self, path, body, expected=200, key="v13-test"):
        response = self.client.post(self.base + path, json=body, headers={"Idempotency-Key": key})
        self.assertEqual(response.status_code, expected, response.text)
        return response.json()

    def ask(self, question, key, expected=202):
        return self.post("/agent/runs", {"message": {"text": question}, "interaction_mode": "KNOWLEDGE"}, expected, key)

    def test_parsers_preserve_text_and_reject_ambiguous_input(self):
        response = self.post("/knowledge/preview", {
            "title": "CSV fixture", "format": "csv", "text": 'title,text\n"Item 001","line one\nline two"\n',
        })
        self.assertEqual(response["units"], [{"title": "Item 001", "text": "line one\nline two", "location": "第 3 行结束"}])
        result = self.post("/knowledge/preview", {
            "title": "JSON fixture", "format": "json", "text": '[{"title":"Item 001","text":"0 and false"}]',
        })
        self.assertEqual(result["units"][0]["text"], "0 and false")
        for invalid in ['{"title":"Item"}', '[{"title":"Item","text":0}]']:
            self.post("/knowledge/preview", {"title": "JSON fixture", "format": "json", "text": invalid}, 422)

    def test_draft_publication_recall_traceability_and_revocation(self):
        first = self.post("/knowledge/sources", self.body, 201)
        self.assertEqual(first, self.post("/knowledge/sources", self.body, 201))
        detail_path = "/knowledge/sources/" + first["source_id"]
        detail = self.client.get(self.base + detail_path)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["original"], self.body["text"])
        self.assertEqual(detail.json()["units"][0]["location"], "第 1–3 行")
        self.assertEqual(self.client.get("/api/workspaces/2" + detail_path).status_code, 404)
        self.ask("Order cutoff", "before", 409)
        source_ref = {"workspace_id": 1, "asset_id": first["source_id"], "asset_type": "source", "revision": 1}
        with self.assertRaises(HTTPException) as error:
            semantic.create_release(self.db, 1, self.user, {"scope": "local_validation", "asset_refs": [source_ref]})
        self.assertEqual(error.exception.detail["code"], "KNOWLEDGE_REVIEW_REQUIRED")
        release = self.post("/knowledge/sources/" + first["source_id"] + "/publish", {"pointer_version": 0})["deployment"]
        self.post("/knowledge/sources/" + first["source_id"] + "/publish", {"pointer_version": 0}, 409)
        with patch("app.agent.validate_model_selection", side_effect=AssertionError("Knowledge needs no model")):
            run = self.ask("Order cutoff", "after")["data"]["run"]
        hit = run["knowledge_citations"][0]
        self.assertEqual(hit["text"], "Orders close at 16:45.")
        self.assertEqual(hit["source_ref"]["asset_id"], first["source_id"])
        self.assertEqual(hit["original_sha256"], hashlib.sha256(self.body["text"].encode()).hexdigest())
        evidence = semantic.resolve_asset(self.db, 1, hit["evidence_ref"])
        self.assertEqual(evidence["spec"]["fragment_sha256"], hit["fragment_sha256"])
        self.assertTrue(semantic.verify_archived_evidence(self.db, 1, evidence))
        self.assertEqual(run["pinned_deployment"]["release_id"], release["release_id"])
        source_gov = self.db.get(SemanticGovernance, (1, first["source_id"]))
        source_gov.workflow_state = "WITHDRAWN"
        self.db.commit()
        blocked = self.client.get(self.base + "/agent/runs/" + run["id"])
        self.assertEqual(blocked.status_code, 403, blocked.text)
        self.assertEqual(self.client.get(self.base + detail_path).status_code, 404)
        self.assertEqual(self.ask("Order cutoff", "revoked")["data"]["run"]["knowledge_citations"], [])

    def test_replay_creates_an_independent_run_and_exports_only_shape(self):
        item = self.post("/knowledge/sources", self.body, 201)
        self.post("/knowledge/sources/" + item["source_id"] + "/publish", {"pointer_version": 0})
        initial = self.ask("Order cutoff", "initial")["data"]["run"]
        path = "/evaluation/sources/" + initial["id"]
        calls = []
        attempts = []

        def meridian(path, method="GET", body=None):
            calls.append((path, method, body))
            return {"attempts": attempts, "annotations": []}

        with patch("app.evaluation.meridian", side_effect=meridian):
            annotation = {"label": "correct", "reason": "Read original source"}
            self.post(path + "/annotations", annotation, 201, "label")
            self.post(path + "/annotations", annotation, 201, "label")
            annotation_paths = [p for p, _, _ in calls if "/annotations/" in p]
            self.assertEqual(annotation_paths[0], annotation_paths[1])
            replayed = self.post(path + "/replay", {}, 202, "new-replay")["data"]["run"]
            self.assertEqual(replayed, self.post(path + "/replay", {}, 202, "new-replay")["data"]["run"])
            self.assertNotEqual(replayed["id"], initial["id"])
            self.assertEqual(replayed["pinned_deployment"], initial["pinned_deployment"])
            self.post(path + "/annotations", {**annotation, "replay_run_id": initial["id"]}, 409, "invalid-target")
            self.post(path + "/annotations", {**annotation, "replay_run_id": replayed["id"]}, 201, "replay-label")
            self.assertEqual(calls[-1][2]["replay_run_id"], replayed["id"])
            self.post(path + "/score", {"replay_run_id": initial["id"]}, 409)
            self.post(path + "/score", {
                "replay_run_id": replayed["id"], "knowledge_expected_source": item["source_id"],
                "knowledge_expected_text": "Orders close at 16:45.",
            }, 202, "score")
            sent = calls[-1][2]
            self.assertEqual(sent["checks"]["business_correctness"], "PASS")
            self.assertNotIn("16:45", sent["judge_input"])
            self.assertNotIn("Order cutoff", sent["judge_input"])
            self.post(path + "/score", {
                "replay_run_id": replayed["id"], "knowledge_expected_source": item["source_id"],
                "knowledge_expected_text": "Orders close at 18:00.",
            }, 202, "wrong-gold")
            self.assertEqual(calls[-1][2]["checks"]["business_correctness"], "FAIL")
            attempt_id = "a" * 64
            review = {**annotation, "replay_run_id": replayed["id"], "attempt_id": attempt_id,
                      "grade": "acceptable", "score": 0, "tags": ["格式问题"], "agree_with_model": False}
            self.post(path + "/annotations", review, 422, "pending-review")
            attempts.append({"id": attempt_id, "state": "SUCCEEDED", "replay_run_id": replayed["id"]})
            self.post(path + "/annotations", review, 201, "completed-review")
            self.assertEqual(calls[-1][2]["score"], 0)
            self.assertIs(calls[-1][2]["agree_with_model"], False)
            self.assertEqual(calls[-1][2]["grade"], "acceptable")
            self.assertEqual(calls[-1][2]["tags"], ["格式问题"])
            cross = self.client.get("/api/workspaces/2/evaluation/sources/" + initial["id"])
            self.assertEqual(cross.status_code, 404)
            self.assertIsNone(self.db.get(AgentRun, initial["id"]).payload.get("evaluation"))

    def test_incomplete_knowledge_gold_is_rejected(self):
        row = SimpleNamespace(payload={"interaction_mode": "KNOWLEDGE"})
        with self.assertRaises(HTTPException) as error:
            evaluation.check_outcome(row, evaluation.ScoreInput(replay_run_id="replay", knowledge_expected_text="x"), ["DELIVERED"])
        self.assertEqual(error.exception.status_code, 422)

    def test_numeric_assertion_distinguishes_zero_null_and_truncation(self):
        result = {"columns": ["metric_value"], "rows": [["0.00"]], "truncated": False}
        replay = SimpleNamespace(payload={"requirements": [{"result": result}]})

        def check(value):
            body = evaluation.ScoreInput(replay_run_id="replay", expected_metric_value=value)
            return evaluation.check_outcome(replay, body, ["DELIVERED"])["business_correctness"]

        self.assertEqual(check("0"), "PASS")
        self.assertEqual(check("1"), "FAIL")
        result["rows"] = [[None]]
        self.assertEqual(check("0"), "UNKNOWN")
        result.update(rows=[[0]], truncated=True)
        self.assertEqual(check("0"), "UNKNOWN")


if __name__ == "__main__":
    unittest.main()
