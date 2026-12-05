"""20-question evaluation suite for DejaVu grounded Q&A and refusal accuracy.

Owner: Data & Eval Lead
Usage:
    python eval/run_eval.py
"""

import os
from pathlib import Path

from dotenv import load_dotenv
import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(dotenv_path=ROOT_DIR / ".env", override=False)

# TODO(Data & Eval Lead): Expand to 20 labeled benchmark questions covering:
# - Single-doc factual recall
# - Cross-doc synthesis
# - Conflicting / superseded decisions
# - Unanswerable questions (expected evidence_status == "insufficient")
EVAL_QUESTIONS = [
    {
        "id": "Q01",
        "question": "Placeholder benchmark question — replace with real 20-question suite.",
        "expected_status": "insufficient",
    }
]


def run_evaluation(backend_url: str) -> None:
    """Send benchmark questions to POST /ask and report summary metrics."""
    print(f"Running {len(EVAL_QUESTIONS)} evaluation question(s) against {backend_url}/ask ...")
    passed = 0
    with httpx.Client(timeout=30.0) as client:
        for item in EVAL_QUESTIONS:
            resp = client.post(f"{backend_url}/ask", json={"question": item["question"]})
            resp.raise_for_status()
            data = resp.json()
            status_ok = data.get("evidence_status") == item["expected_status"]
            if status_ok:
                passed += 1
            print(
                f"{item['id']}: status={data.get('evidence_status')} "
                f"(expected={item['expected_status']}) | citations={len(data.get('citations', []))}"
            )
    print(f"Summary: {passed}/{len(EVAL_QUESTIONS)} matched expected evidence status.")


if __name__ == "__main__":
    url = os.getenv("BACKEND_URL", "http://127.0.0.1:8000").rstrip("/")
    run_evaluation(url)
