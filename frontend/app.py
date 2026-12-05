"""Streamlit dashboard shell for DejaVu — AI Organizational Memory System.

Owner: Frontend Lead
"""

import os
from pathlib import Path

from dotenv import load_dotenv
import requests
import streamlit as st

_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=_ROOT_ENV, override=False)


def get_backend_url() -> str:
    """Resolve BACKEND_URL from environment or Streamlit secrets."""
    env_url = os.getenv("BACKEND_URL", "").strip()
    if env_url:
        return env_url.rstrip("/")
    try:
        secret_url = str(st.secrets.get("BACKEND_URL", "")).strip()
        if secret_url:
            return secret_url.rstrip("/")
    except Exception:
        pass
    return "http://127.0.0.1:8000"


def fetch_backend_health(backend_url: str) -> tuple[bool, dict | str]:
    """Ping GET /health on the FastAPI backend."""
    try:
        resp = requests.get(f"{backend_url}/health", timeout=3)
        resp.raise_for_status()
        return True, resp.json()
    except requests.RequestException as exc:
        return False, str(exc)


st.set_page_config(
    page_title="DejaVu — AI Organizational Memory",
    page_icon="🧠",
    layout="wide",
    initial_sidebar_state="expanded",
)

# Enforce a clean dark-themed dashboard surface
st.markdown(
    """
    <style>
    .stApp {
        background-color: #0b0f17;
        color: #e6edf3;
    }
    section[data-testid="stSidebar"] {
        background-color: #111827;
        border-right: 1px solid #1f2937;
    }
    .echo-card {
        background-color: #131b2b;
        border: 1px solid #243047;
        border-radius: 10px;
        padding: 1rem 1.2rem;
        margin-bottom: 0.75rem;
    }
    .echo-badge-ok {
        display: inline-block;
        padding: 0.2rem 0.6rem;
        border-radius: 999px;
        background-color: #064e3b;
        color: #6ee7b7;
        font-size: 0.8rem;
        font-weight: 600;
    }
    .echo-badge-err {
        display: inline-block;
        padding: 0.2rem 0.6rem;
        border-radius: 999px;
        background-color: #7f1d1d;
        color: #fca5a5;
        font-size: 0.8rem;
        font-weight: 600;
    }
    .echo-badge-warn {
        display: inline-block;
        padding: 0.2rem 0.6rem;
        border-radius: 999px;
        background-color: #78350f;
        color: #fcd34d;
        font-size: 0.8rem;
        font-weight: 600;
    }
    </style>
    """,
    unsafe_allow_html=True,
)

BACKEND_URL = get_backend_url()

# ---------------------------------------------------------------------------
# Sidebar: Backend Health & Configuration Status
# ---------------------------------------------------------------------------
with st.sidebar:
    st.title("DejaVu")
    st.caption("AI Organizational Memory System")
    st.divider()

    st.subheader("System Status")
    is_healthy, health_data = fetch_backend_health(BACKEND_URL)

    if is_healthy and isinstance(health_data, dict):
        st.markdown('<span class="echo-badge-ok">● Backend Online</span>', unsafe_allow_html=True)
        st.caption(f"Endpoint: `{BACKEND_URL}`")
        st.caption(f"LLM: `{health_data.get('model', 'unknown')}`")
        st.caption(f"Embedder: `{health_data.get('embed_model', 'unknown')}`")

        supa_ok = health_data.get("supabase_configured", False)
        gem_ok = health_data.get("gemini_configured", False)
        st.write(f"Supabase: {'Configured' if supa_ok else 'Missing keys in .env'}")
        st.write(f"Gemini API: {'Configured' if gem_ok else 'Missing key in .env'}")
    else:
        st.markdown('<span class="echo-badge-err">● Backend Offline</span>', unsafe_allow_html=True)
        st.caption(f"Tried: `{BACKEND_URL}/health`")
        st.info("Start the backend via `run_local.bat` or `uvicorn backend.main:app --reload`.")

    if st.button("Refresh Health Check", use_container_width=True):
        st.rerun()

# ---------------------------------------------------------------------------
# Main Dashboard Header & 4-Tab Shell
# ---------------------------------------------------------------------------
st.title("DejaVu — AI Organizational Memory")
st.caption("Team CodeBlooded | TRIVORA 2026 — Project Echo")

tab_upload, tab_ask, tab_radar, tab_timeline = st.tabs(
    ["Upload", "Ask", "DejaVu Radar", "Timeline"]
)

with tab_upload:
    st.subheader("Upload Organizational Documents")
    st.markdown(
        '<div class="echo-card">Ingest meeting notes, RFCs, postmortems, Slack exports, or PDFs '
        "to extract structured Memory Cards and 768-d embeddings.</div>",
        unsafe_allow_html=True,
    )
    uploaded_file = st.file_uploader(
        "Choose a document (.pdf, .md, .txt)",
        type=["pdf", "md", "txt"],
    )
    col1, col2 = st.columns(2)
    with col1:
        project_name = st.text_input("Project / Initiative", placeholder="e.g., Auth-Migration-Q2")
    with col2:
        source_type = st.selectbox("Source Type", ["rfc", "meeting_notes", "postmortem", "slack_export", "policy"])

    if st.button("Ingest Document", type="primary", disabled=uploaded_file is None):
        # TODO(Frontend Lead): Wire POST {BACKEND_URL}/ingest with multipart file upload
        st.info(
            f"Placeholder ready: will POST `{uploaded_file.name}` "
            f"(project=`{project_name or 'N/A'}`, source_type=`{source_type}`) to `{BACKEND_URL}/ingest`."
        )

with tab_ask:
    st.subheader("Ask Organizational Memory")
    st.markdown(
        '<div class="echo-card">Query past decisions, incidents, and owners. '
        "Answers include exact source citations and an evidence sufficiency status.</div>",
        unsafe_allow_html=True,
    )
    question = st.text_input(
        "Ask a question",
        placeholder="Why did we switch from Redis sessions to JWT in Q1?",
    )
    if st.button("Ask DejaVu", type="primary", disabled=not question.strip()):
        # TODO(Frontend Lead): Wire POST {BACKEND_URL}/ask and render citations + evidence badge
        st.markdown('<span class="echo-badge-warn">Evidence Status: Placeholder</span>', unsafe_allow_html=True)
        st.info(f"Placeholder ready: will POST `{question}` to `{BACKEND_URL}/ask`.")

with tab_radar:
    st.subheader("DejaVu Radar — Collisions & Conflicts")
    st.markdown(
        '<div class="echo-card">Proactively surfaces duplicate initiatives, contradicting decisions, '
        "and superseded policies across teams.</div>",
        unsafe_allow_html=True,
    )
    st.info("Placeholder ready: wire `GET /radar` to display active collision & contradiction alerts.")

with tab_timeline:
    st.subheader("Memory Evolution Timeline")
    st.markdown(
        '<div class="echo-card">Track how decisions, owners, and technical directions evolved over time '
        "across source documents.</div>",
        unsafe_allow_html=True,
    )
    st.info("Placeholder ready: wire `GET /timeline` to display chronological `memory_events`.")
