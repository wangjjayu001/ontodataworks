
"""Validate the knowledge and evaluation path on an already configured isolated test stack."""
from __future__ import annotations

import os
import time
from uuid import uuid4
from urllib.parse import urlsplit

import httpx


def main():
    base = os.environ["V13_ACCEPTANCE_URL"]
    workspace = int(os.environ["V13_ACCEPTANCE_WORKSPACE"])
    user = os.environ["V13_ACCEPTANCE_USERNAME"]
    password = os.environ["V13_ACCEPTANCE_PASSWORD"]
    port = urlsplit(base).port
    if (urlsplit(base).hostname not in {"localhost", "127.0.0.1"} or port in {None, 80, 443, 19090}
            or os.environ.get("V13_ACCEPTANCE_ISOLATED") != "1"):
        raise SystemExit("Use a disposable local workbench and set V13_ACCEPTANCE_ISOLATED=1")
    with httpx.Client(base_url=base, timeout=15, trust_env=False) as client:
        login = client.post("/api/auth/login", json={"username": user, "password": password})
        login.raise_for_status()
        client.headers["X-CSRF-Token"] = login.json()["csrf"]
        prefix = f"/api/workspaces/{workspace}"

        def get(path, status=200):
            response = client.get(prefix + path)
            assert response.status_code == status, (path, response.status_code)
            return response.json()

        def post(path, payload, status=200, key=None):
            response = client.post(prefix + path, json=payload, headers={"Idempotency-Key": key or uuid4().hex})
            assert response.status_code == status, (path, response.status_code)
            return response.json()

        status = get("/evaluation/capabilities")
        assert status["judge_available"], "Configure the isolated Meridian judge first"
        before = get("/knowledge/sources")
        title = "紫薇采购验收" + uuid4().hex
        answer = "供应商复核在17:30截止。"
        body = {"title": title, "text": f"# {title}\n{answer}", "format": "markdown"}
        parsed = post("/knowledge/preview", body)
        assert parsed["units"][0]["text"] == answer
        source = post("/knowledge/sources", body, status=201)

        def ask(expected=202):
            return post("/agent/runs", {"interaction_mode": "KNOWLEDGE", "message": {"text": title}}, status=expected)

        if before["pointer_version"] == 0:
            ask(expected=409)
        else:
            assert all(item["source_ref"]["asset_id"] != source["source_id"]
                       for item in ask()["data"]["run"]["knowledge_citations"])
        deployment = post("/knowledge/sources/" + source["source_id"] + "/publish",
                          {"pointer_version": before["pointer_version"]})["deployment"]
        original = ask()["data"]["run"]
        citation = next(item for item in original["knowledge_citations"]
                        if item["source_ref"]["asset_id"] == source["source_id"])
        assert citation["text"] == answer and citation["original_sha256"] == parsed["original_sha256"]
        assert original["pinned_deployment"]["release_id"] == deployment["release_id"]

        case = "/evaluation/sources/" + original["id"]
        annotation_key = uuid4().hex
        label = {"label": "correct", "reason": "原文段落核验", "correction": ""}
        annotation = post(case + "/annotations", label, status=201, key=annotation_key)
        repeated = post(case + "/annotations", label, status=201, key=annotation_key)
        assert len(annotation["annotations"]) == len(repeated["annotations"]) == 1
        assert repeated["attempts"] == []

        key = uuid4().hex
        replay = post(case + "/replay", {}, status=202, key=key)["data"]["run"]
        reused = post(case + "/replay", {}, status=202, key=key)["data"]["run"]
        assert replay["id"] == reused["id"] != original["id"]
        assert replay["pinned_deployment"] == original["pinned_deployment"]
        replay_annotation = post(case + "/annotations", {**label, "replay_run_id": replay["id"]}, status=201)
        assert replay_annotation["annotations"][0]["annotation"]["replay_run_id"] == replay["id"]

        evaluation = post(case + "/score", {"replay_run_id": replay["id"],
                          "knowledge_expected_source": source["source_id"], "knowledge_expected_text": answer}, status=202)
        attempt_id = evaluation["attempts"][0]["id"]
        assert evaluation["attempts"][0]["checks"]["business_correctness"] == "PASS"
        deadline = time.monotonic() + float(os.environ.get("V13_ACCEPTANCE_JUDGE_TIMEOUT", "45"))
        while time.monotonic() < deadline:
            attempt = next(item for item in get(case)["case"]["attempts"] if item["id"] == attempt_id)
            if attempt["state"] in {"SUCCEEDED", "FAILED", "INTERRUPTED"}:
                break
            time.sleep(1)
        else:
            raise AssertionError("Meridian did not finish scoring")
        assert attempt["state"] == "SUCCEEDED", attempt["state"]
        assert attempt["checks"]["business_correctness"] == "PASS"
        print("PASS: draft isolation, published citation, source hash, replay idempotency, original and replay annotations, async Meridian score")


if __name__ == "__main__":
    main()
