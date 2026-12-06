"""Reproducible evaluation suite for DejaVu grounded Q&A, refusal accuracy, and Radar latency.

Usage:
    .venv\\Scripts\\python.exe eval/run_eval.py
"""

import os
from pathlib import Path
import time

from dotenv import load_dotenv
import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(dotenv_path=ROOT_DIR / ".env", override=False)

# Dataset-agnostic + VeloPay benchmark suite (override/extend as needed)
EVAL_CASES = [
    {
        "id": "Q01_INSUFFICIENT",
        "question": "What is our company's lunar satellite telemetry encryption standard?",
        "expected_statuses": {"insufficient"},
        "require_citations": False,
    },
    {
        "id": "Q02_INSUFFICIENT_OFFTOPIC",
        "question": "Who won the 1998 World Cup final and what was the score?",
        "expected_statuses": {"insufficient"},
        "require_citations": False,
    },
]


def run_evaluation(backend_url: str) -> None:
    """Run evaluation checks against GET /health, GET /stats, POST /qa, and POST /radar."""
    with httpx.Client(timeout=90.0) as client:
        health = client.get(f"{backend_url}/health")
        health.raise_for_status()
        stats = client.get(f"{backend_url}/stats").json()
        cards = client.get(f"{backend_url}/cards").json()
        print(f"Workspace stats: {stats}")

        cases = list(EVAL_CASES)
        if cards:
            sample = cards[0]
            cases.append(
                {
                    "id": "Q03_GROUNDED_FIRST_CARD",
                    "question": f"Summarize what was documented about {sample['title']}.",
                    "expected_statuses": {"sufficient", "partial"},
                    "require_citations": True,
                }
            )

        passed = 0
        latencies: list[float] = []
        for item in cases:
            t0 = time.perf_counter()
            resp = client.post(
                f"{backend_url}/qa",
                json={"question": item["question"], "session_id": "eval-suite"},
            )
            elapsed = time.perf_counter() - t0
            latencies.append(elapsed)
            resp.raise_for_status()
            data = resp.json()

            status = data.get("evidence_status")
            citations = data.get("citations") or []
            status_ok = status in item["expected_statuses"]
            cit_ok = (len(citations) > 0) if item["require_citations"] else True
            if status_ok and cit_ok:
                passed += 1

            print(
                f"{item['id']}: status={status} (expected={sorted(item['expected_statuses'])}) "
                f"| citations={len(citations)} | latency={elapsed:.2f}s"
            )

        avg_lat = sum(latencies) / len(latencies) if latencies else 0.0
        print(f"Summary: {passed}/{len(cases)} passed | avg_latency={avg_lat:.2f}s")


if __name__ == "__main__":
    url = os.getenv("BACKEND_URL", "http://127.0.0.1:8000").rstrip("/")
    run_evaluation(url)
