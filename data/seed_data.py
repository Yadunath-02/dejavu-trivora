"""Batch-ingest fictional company documents from data/sample_docs/ via the FastAPI API.

Owner: Data & Eval Lead
Usage:
    python data/seed_data.py
"""

import os
from pathlib import Path

from dotenv import load_dotenv
import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
SAMPLE_DOCS_DIR = ROOT_DIR / "data" / "sample_docs"

load_dotenv(dotenv_path=ROOT_DIR / ".env", override=False)


def seed_documents(backend_url: str) -> None:
    """Iterate over files in data/sample_docs/ and POST each to /ingest."""
    files = sorted(p for p in SAMPLE_DOCS_DIR.iterdir() if p.is_file() and p.name != ".gitkeep")
    if not files:
        print(f"No sample documents found in {SAMPLE_DOCS_DIR}. Add 12-15 fictional docs first.")
        return

    print(f"Found {len(files)} document(s). Target backend: {backend_url}")
    with httpx.Client(timeout=60.0) as client:
        for doc_path in files:
            # TODO(Data Lead): Infer project/source_type metadata from filename or manifest
            with doc_path.open("rb") as fh:
                response = client.post(
                    f"{backend_url}/ingest",
                    files={"file": (doc_path.name, fh, "application/octet-stream")},
                    data={"source_type": "sample_doc"},
                )
            print(f"[{response.status_code}] {doc_path.name} -> {response.text}")


if __name__ == "__main__":
    url = os.getenv("BACKEND_URL", "http://127.0.0.1:8000").rstrip("/")
    seed_documents(url)
