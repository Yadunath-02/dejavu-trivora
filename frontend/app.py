"""Streamlit dashboard for DejaVu — AI Organizational Memory System.

Owner: Frontend Lead
"""

import os
from pathlib import Path
from typing import Any, Optional
import uuid

from dotenv import load_dotenv
import requests
import streamlit as st

_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=_ROOT_ENV, override=False)

REQUEST_TIMEOUT = 90
SPINNER_MSG = "Analyzing with DejaVu (first request may take ~30s if backend is waking up)..."

EXAMPLE_QUESTIONS = [
    "Why did we switch authentication or session strategies, and what replaced what?",
    "What root causes and fixes were documented for recent production incidents?",
    "What active architecture policies or rate limits apply to new backend services?",
]


def get_backend_url() -> str:
    """Resolve BACKEND_URL from Streamlit secrets, env vars, or local default."""
    try:
        secret_url = str(st.secrets.get("BACKEND_URL", "")).strip()
        if secret_url:
            return secret_url.rstrip("/")
    except Exception:
        pass

    env_url = os.getenv("BACKEND_URL", "").strip()
    if env_url:
        return env_url.rstrip("/")
    return "http://127.0.0.1:8000"


def _extract_error_detail(resp: requests.Response) -> str:
    """Extract a readable error message from a FastAPI HTTP error response."""
    try:
        data = resp.json()
        if isinstance(data, dict) and data.get("detail"):
            return str(data["detail"])
    except Exception:
        pass
    return resp.text or f"HTTP {resp.status_code}"


def api_get(
    backend_url: str,
    path: str,
    params: Optional[dict[str, Any]] = None,
    timeout: int = REQUEST_TIMEOUT,
) -> tuple[bool, Any]:
    """Perform a resilient GET request against the FastAPI backend."""
    try:
        resp = requests.get(f"{backend_url}{path}", params=params, timeout=timeout)
        if not resp.ok:
            return False, _extract_error_detail(resp)
        return True, resp.json()
    except requests.Timeout:
        return False, "Backend request timed out (server may still be waking up). Please try again."
    except requests.RequestException as exc:
        return False, f"Could not reach backend at {backend_url}: {exc}"


def api_post_json(
    backend_url: str,
    path: str,
    payload: dict[str, Any],
    timeout: int = REQUEST_TIMEOUT,
) -> tuple[bool, Any]:
    """Perform a resilient JSON POST request against the FastAPI backend."""
    try:
        resp = requests.post(f"{backend_url}{path}", json=payload, timeout=timeout)
        if not resp.ok:
            return False, _extract_error_detail(resp)
        return True, resp.json()
    except requests.Timeout:
        return False, "Backend request timed out while processing with Gemini. Please retry."
    except requests.RequestException as exc:
        return False, f"Could not reach backend at {backend_url}: {exc}"


def api_post_file(
    backend_url: str,
    path: str,
    file_name: str,
    file_bytes: bytes,
    mime_type: str,
    data: dict[str, Any],
    timeout: int = REQUEST_TIMEOUT,
) -> tuple[bool, Any]:
    """Perform a resilient multipart file POST request against the FastAPI backend."""
    try:
        files = {"file": (file_name, file_bytes, mime_type or "application/octet-stream")}
        resp = requests.post(f"{backend_url}{path}", files=files, data=data, timeout=timeout)
        if not resp.ok:
            return False, _extract_error_detail(resp)
        return True, resp.json()
    except requests.Timeout:
        return False, "Document ingestion timed out. Large PDFs may take up to 90s; please check Documents."
    except requests.RequestException as exc:
        return False, f"Could not reach backend at {backend_url}: {exc}"


def render_memory_card(card: dict[str, Any]) -> None:
    """Render a structured Memory Card inside a clean bordered container."""
    status = str(card.get("status") or "active").lower()
    card_type = str(card.get("type") or "decision").lower()
    status_color = "green" if status == "active" else ("orange" if status == "superseded" else "blue")

    with st.container(border=True):
        top_left, top_right = st.columns([4, 1])
        with top_left:
            st.markdown(f"**{card.get('title', 'Untitled Card')}**")
        with top_right:
            st.markdown(f":{status_color}-badge[{status.upper()}]")

        meta_parts = [
            f":violet-badge[{card_type}]",
            f":blue-badge[{card.get('project') or 'General'}]",
        ]
        if card.get("card_date"):
            meta_parts.append(f":gray-badge[{str(card['card_date'])[:10]}]")
        st.markdown(" ".join(meta_parts))

        if card.get("summary"):
            st.write(card["summary"])

        col_r, col_s = st.columns(2)
        with col_r:
            if card.get("reasoning"):
                st.caption("Reasoning / Root cause")
                st.write(card["reasoning"])
        with col_s:
            if card.get("solution"):
                st.caption("Solution / Action")
                st.write(card["solution"])

        people = card.get("people") or []
        if people:
            chips = " ".join(f":gray-badge[:material/person: {p}]" for p in people)
            st.markdown(chips)

        if card.get("source_quote"):
            st.caption(f'Source quote: "{card["source_quote"]}"')


# ---------------------------------------------------------------------------
# Page Configuration & Session State
# ---------------------------------------------------------------------------
st.set_page_config(
    page_title="DejaVu — AI Organizational Memory",
    page_icon="🧠",
    layout="wide",
    initial_sidebar_state="expanded",
)

if "qa_session_id" not in st.session_state:
    st.session_state["qa_session_id"] = str(uuid.uuid4())
if "qa_history" not in st.session_state:
    st.session_state["qa_history"] = []
if "qa_input" not in st.session_state:
    st.session_state["qa_input"] = ""
if "last_ingest_result" not in st.session_state:
    st.session_state["last_ingest_result"] = None
if "last_radar_result" not in st.session_state:
    st.session_state["last_radar_result"] = None

BACKEND_URL = get_backend_url()

# ---------------------------------------------------------------------------
# Sidebar: Health Status & Live Knowledge Base Metrics
# ---------------------------------------------------------------------------
with st.sidebar:
    st.title("DejaVu")
    st.caption("TRIVORA 2026 • Team CodeBlooded")
    st.divider()

    is_healthy, health_data = api_get(BACKEND_URL, "/health", timeout=20)
    if is_healthy and isinstance(health_data, dict):
        st.badge("Backend Online", icon=":material/check_circle:", color="green")
        st.caption(f"Model: `{health_data.get('model', 'unknown')}`")
        supa_ok = bool(health_data.get("supabase_configured"))
        gem_ok = bool(health_data.get("gemini_configured"))
        if not supa_ok or not gem_ok:
            st.warning(
                "Missing backend credentials in `.env` "
                f"(Supabase: {'OK' if supa_ok else 'Missing'}, Gemini: {'OK' if gem_ok else 'Missing'})."
            )
    else:
        st.badge("Backend Offline", icon=":material/error:", color="red")
        st.caption(f"Endpoint: `{BACKEND_URL}`")
        st.info("Start the local backend via `run_local.bat` or check Render deployment.")

    st.divider()
    st.subheader("Knowledge Base")
    stats_ok, stats_data = (
        api_get(BACKEND_URL, "/stats", timeout=20) if is_healthy else (False, None)
    )
    if stats_ok and isinstance(stats_data, dict):
        m1, m2 = st.columns(2)
        m1.metric("Documents", stats_data.get("documents", 0))
        m2.metric("Memory Cards", stats_data.get("memory_cards", 0))
        st.metric("Detected Conflicts", stats_data.get("conflicts", 0))
    else:
        st.caption("Metrics unavailable while backend or Supabase is offline.")

    if st.button("Refresh", icon=":material/refresh:", width="stretch"):
        st.rerun()

# ---------------------------------------------------------------------------
# Main Header & 4-Tab Dashboard
# ---------------------------------------------------------------------------
st.title("DejaVu — AI Organizational Memory")
st.caption("Turn scattered company docs, postmortems, and threads into cited, conflict-aware memory.")

tab_upload, tab_ask, tab_radar, tab_timeline = st.tabs(
    ["Upload", "Ask", "DejaVu Radar", "Timeline"]
)

# ===========================================================================
# TAB 1: UPLOAD (INGEST)
# ===========================================================================
with tab_upload:
    st.subheader("Ingest Organizational Knowledge")
    ingest_mode = st.radio(
        "Input method",
        ["Upload File (PDF / TXT / MD)", "Paste Notes / Thread"],
        horizontal=True,
    )

    col_meta1, col_meta2, col_meta3 = st.columns(3)
    with col_meta1:
        doc_title = st.text_input(
            "Document title",
            placeholder="e.g., Payments Gateway Outage Postmortem",
        )
    with col_meta2:
        doc_project = st.text_input(
            "Project",
            placeholder="e.g., Payments, Auth, Infra",
        )
    with col_meta3:
        doc_source_type = st.selectbox(
            "Source type",
            ["postmortem", "rfc", "meeting_notes", "slack_thread", "policy"],
        )

    if ingest_mode == "Upload File (PDF / TXT / MD)":
        uploaded_file = st.file_uploader(
            "Select a document",
            type=["pdf", "txt", "md"],
        )
        if st.button("Ingest File", type="primary", icon=":material/upload_file:", disabled=uploaded_file is None):
            with st.spinner(SPINNER_MSG):
                ok, result = api_post_file(
                    backend_url=BACKEND_URL,
                    path="/ingest/file",
                    file_name=uploaded_file.name,
                    file_bytes=uploaded_file.getvalue(),
                    mime_type=uploaded_file.type or "application/octet-stream",
                    data={
                        "title": doc_title.strip() or uploaded_file.name,
                        "project": doc_project.strip(),
                        "source_type": doc_source_type,
                    },
                )
            if ok:
                st.session_state["last_ingest_result"] = result
            else:
                st.error(result, title="Ingestion Failed")
    else:
        raw_text = st.text_area(
            "Paste meeting notes, Slack export, or RFC text",
            height=200,
            placeholder="Paste raw organizational notes or conversation logs here...",
        )
        if st.button(
            "Ingest Text",
            type="primary",
            icon=":material/post_add:",
            disabled=not raw_text.strip() or not doc_title.strip(),
        ):
            with st.spinner(SPINNER_MSG):
                ok, result = api_post_json(
                    backend_url=BACKEND_URL,
                    path="/ingest/text",
                    payload={
                        "title": doc_title.strip(),
                        "project": doc_project.strip() or None,
                        "source_type": doc_source_type,
                        "text": raw_text.strip(),
                    },
                )
            if ok:
                st.session_state["last_ingest_result"] = result
            else:
                st.error(result, title="Ingestion Failed")

    ingest_res = st.session_state.get("last_ingest_result")
    if isinstance(ingest_res, dict):
        st.success(f"Ingested **{ingest_res.get('title')}** successfully.")
        c1, c2, c3 = st.columns(3)
        c1.metric("Chunks", ingest_res.get("chunks_created", 0))
        c2.metric("Memory Cards Extracted", ingest_res.get("cards_created", 0))
        collisions = ingest_res.get("collisions") or []
        c3.metric("Collisions Detected", len(collisions))

        if collisions:
            st.subheader("Memory Collisions Detected")
            for col_item in collisions:
                rel = str(col_item.get("relation_type", "")).lower()
                msg = (
                    f"**{col_item.get('source_card_title')}** {rel} "
                    f"**{col_item.get('target_card_title')}** "
                    f"(similarity {float(col_item.get('similarity', 0)) * 100:.0f}%): "
                    f"{col_item.get('explanation', '')}"
                )
                if rel == "contradicts":
                    st.error(msg, title="Contradiction Detected")
                else:
                    st.warning(msg, title="Policy / Decision Superseded")

        new_cards = ingest_res.get("cards") or []
        if new_cards:
            st.subheader("Newly Extracted Memory Cards")
            for card in new_cards:
                render_memory_card(card)

    st.divider()
    st.subheader("Ingested Documents")
    docs_ok, docs_data = api_get(BACKEND_URL, "/documents", timeout=30)
    if docs_ok and isinstance(docs_data, list):
        if not docs_data:
            st.info("No documents ingested yet. Upload a file or paste notes above.")
        else:
            for doc in docs_data:
                with st.container(border=True):
                    d_left, d_right = st.columns([3, 2])
                    with d_left:
                        st.markdown(f"**{doc.get('title', 'Untitled')}**")
                        st.caption(
                            f"Project: `{doc.get('project') or 'General'}` • "
                            f"Type: `{doc.get('source_type') or 'document'}`"
                        )
                    with d_right:
                        st.markdown(
                            f":blue-badge[{doc.get('chunk_count', 0)} chunks] "
                            f":violet-badge[{doc.get('card_count', 0)} cards]"
                        )
    else:
        st.caption(f"Could not load documents: {docs_data}")

# ===========================================================================
# TAB 2: ASK (CITED Q&A)
# ===========================================================================
with tab_ask:
    st.subheader("Ask Organizational Memory")
    qa_project = st.text_input(
        "Optional project filter",
        key="qa_project_filter",
        placeholder="Leave blank to search all projects",
    )

    st.caption("Quick example queries")
    ex_cols = st.columns(3)
    for idx, ex_q in enumerate(EXAMPLE_QUESTIONS):
        if ex_cols[idx].button(ex_q, key=f"ex_q_{idx}", width="stretch"):
            st.session_state["qa_input"] = ex_q

    with st.form("qa_form", clear_on_submit=False):
        col_q, col_btn = st.columns([5, 1], vertical_alignment="bottom")
        with col_q:
            question_text = st.text_input(
                "Ask a question",
                key="qa_input",
                placeholder="e.g., Why did we deprecate Redis sessions in Q1?",
            )
        with col_btn:
            ask_submitted = st.form_submit_button("Ask DejaVu", type="primary", width="stretch")

    if ask_submitted and question_text.strip():
        with st.spinner(SPINNER_MSG):
            ok, qa_res = api_post_json(
                backend_url=BACKEND_URL,
                path="/qa",
                payload={
                    "question": question_text.strip(),
                    "session_id": st.session_state["qa_session_id"],
                    "project": qa_project.strip() or None,
                },
            )
        if ok and isinstance(qa_res, dict):
            st.session_state["qa_history"].insert(0, qa_res)
        else:
            st.error(qa_res, title="Q&A Failed")

    if not st.session_state["qa_history"]:
        st.info("Ask any question about past decisions, postmortems, or policies to get a cited answer.")

    for turn_idx, turn in enumerate(st.session_state["qa_history"]):
        with st.container(border=True):
            st.markdown(f"**Q:** {turn.get('question', '')}")
            ev_status = str(turn.get("evidence_status", "insufficient")).lower()
            badge_map = {
                "sufficient": ("SUFFICIENT", "green", ":material/verified:"),
                "partial": ("PARTIAL", "orange", ":material/warning:"),
                "insufficient": ("INSUFFICIENT", "red", ":material/block:"),
            }
            label, color, icon = badge_map.get(ev_status, ("INSUFFICIENT", "red", ":material/block:"))
            st.badge(f"Evidence: {label}", icon=icon, color=color)

            if turn.get("confidence_note"):
                st.caption(turn["confidence_note"])

            st.write(turn.get("answer", ""))

            conflicts = turn.get("conflicts_found") or []
            if conflicts:
                conflict_lines = "\n".join(f"- {c}" for c in conflicts)
                st.warning(conflict_lines, title="Conflicts / Superseded Decisions Flagged")

            people = turn.get("related_people") or []
            if people:
                st.caption("People to ask")
                st.markdown(" ".join(f":blue-badge[:material/person: {p}]" for p in people))

            citations = turn.get("citations") or []
            if citations:
                with st.expander(f"Verified Citations ({len(citations)})", expanded=(turn_idx == 0)):
                    for cit in citations:
                        sim_pct = float(cit.get("similarity") or 0.0) * 100
                        st.markdown(
                            f"**[{cit.get('ref', '?')}] {cit.get('doc_title', 'Unknown')}** "
                            f"(Page {cit.get('page', 1)} • `{cit.get('source_type', 'doc')}` • "
                            f"{sim_pct:.0f}% match)"
                        )
                        st.caption(f'"{cit.get("quote", "")}"')

# ===========================================================================
# TAB 3: DEJAVU RADAR (PROACTIVE DISCOVERY)
# ===========================================================================
with tab_radar:
    st.subheader("DejaVu Radar — Proactive Memory Discovery")
    radar_context = st.text_area(
        "What are you planning to build, change, or debug right now?",
        height=150,
        placeholder="e.g., We want to add client-side retries to the billing webhook and store tokens in Redis...",
    )
    radar_project = st.text_input(
        "Optional project filter",
        key="radar_project_filter",
        placeholder="Leave blank to scan across all teams and projects",
    )

    if st.button(
        "Scan Organizational Memory",
        type="primary",
        icon=":material/radar:",
        disabled=not radar_context.strip(),
    ):
        with st.spinner(SPINNER_MSG):
            ok, radar_res = api_post_json(
                backend_url=BACKEND_URL,
                path="/radar",
                payload={
                    "context_text": radar_context.strip(),
                    "project": radar_project.strip() or None,
                },
            )
        if ok and isinstance(radar_res, dict):
            st.session_state["last_radar_result"] = radar_res
        else:
            st.error(radar_res, title="DejaVu Radar Scan Failed")

    radar_data = st.session_state.get("last_radar_result")
    if isinstance(radar_data, dict):
        risk = str(radar_data.get("risk_level", "low")).lower()
        risk_color = {"high": "red", "medium": "orange", "low": "green"}.get(risk, "blue")
        st.badge(f"Risk Level: {risk.upper()}", icon=":material/shield:", color=risk_color)
        st.info(radar_data.get("summary", ""), title="Executive Takeaway")

        alerts = radar_data.get("alerts") or []
        if alerts:
            st.subheader(f"Radar Alerts ({len(alerts)})")
            for alert in alerts:
                sev = str(alert.get("severity", "context")).lower()
                body = alert.get("detail", "")
                if alert.get("card_title"):
                    body += f"\n\n**Related Card:** {alert['card_title']}"
                if alert.get("source_quote"):
                    body += f'\n\n> "{alert["source_quote"]}"'

                if sev == "collision":
                    st.error(body, title=f"Collision Warning: {alert.get('title', '')}")
                elif sev == "warning":
                    st.warning(body, title=f"Warning: {alert.get('title', '')}")
                elif sev == "past_solution":
                    st.success(body, title=f"Past Solution Found: {alert.get('title', '')}")
                else:
                    st.info(body, title=f"Related Decision: {alert.get('title', '')}")

        experts = radar_data.get("experts_to_consult") or []
        if experts:
            st.subheader("Who Knows Best")
            for exp in experts:
                with st.container(border=True):
                    st.markdown(f":blue-badge[:material/person: {exp.get('name', 'Unknown')}]")
                    st.write(exp.get("reason", ""))

        matched_cards = radar_data.get("matched_cards") or []
        if matched_cards:
            with st.expander(f"Matched Historical Memory Cards ({len(matched_cards)})"):
                for mc in matched_cards:
                    st.caption(f"Similarity: {float(mc.get('similarity') or 0.0) * 100:.0f}%")
                    render_memory_card(mc)

# ===========================================================================
# TAB 4: TIMELINE (MEMORY EVOLUTION & CARDS)
# ===========================================================================
with tab_timeline:
    st.subheader("Timeline & Structured Memory Cards")

    f1, f2, f3 = st.columns(3)
    with f1:
        tl_project = st.text_input("Filter by project", key="tl_project", placeholder="All projects")
    with f2:
        tl_type = st.selectbox(
            "Card type",
            ["all", "decision", "incident", "lesson", "architecture", "policy"],
        )
    with f3:
        tl_status = st.selectbox(
            "Status",
            ["all", "active", "superseded", "resolved"],
        )

    tl_params = {"project": tl_project.strip()} if tl_project.strip() else None
    tl_ok, tl_data = api_get(BACKEND_URL, "/timeline", params=tl_params, timeout=45)

    st.markdown("### Evolution & Conflict Log")
    if tl_ok and isinstance(tl_data, dict):
        events = tl_data.get("events") or []
        links = tl_data.get("links") or []

        if links:
            for lk in links:
                rel = str(lk.get("relation_type", "")).lower()
                text = (
                    f"**{lk.get('source_title')}** `{rel}` **{lk.get('target_title')}** — "
                    f"{lk.get('explanation', '')}"
                )
                if rel == "contradicts":
                    st.error(text, title="Contradiction Link")
                elif rel == "supersedes":
                    st.warning(text, title="Supersession Link")
                else:
                    st.info(text, title="Related Link")

        if events:
            for ev in events:
                with st.container(border=True):
                    ev_type = str(ev.get("event_type", "created"))
                    ev_color = "red" if ev_type == "conflict_detected" else ("orange" if ev_type == "superseded" else "green")
                    st.markdown(
                        f":{ev_color}-badge[{ev_type}] **{ev.get('card_title', 'Card')}** "
                        f"`{str(ev.get('event_time', ''))[:19].replace('T', ' ')}`"
                    )
                    if ev.get("old_value") or ev.get("new_value"):
                        st.caption(
                            f"Change: `{ev.get('old_value') or '—'}` → `{ev.get('new_value') or '—'}`"
                        )
                    if ev.get("document_title"):
                        st.caption(f"Source document: {ev['document_title']}")
        else:
            st.info("No timeline events recorded yet.")
    else:
        st.caption(f"Could not load timeline: {tl_data}")

    st.divider()
    st.markdown("### Structured Memory Cards")
    card_params: dict[str, str] = {}
    if tl_project.strip():
        card_params["project"] = tl_project.strip()
    if tl_type != "all":
        card_params["card_type"] = tl_type
    if tl_status != "all":
        card_params["status"] = tl_status

    cards_ok, cards_data = api_get(BACKEND_URL, "/cards", params=card_params or None, timeout=45)
    if cards_ok and isinstance(cards_data, list):
        if not cards_data:
            st.info("No memory cards match the selected filters.")
        else:
            for card in cards_data:
                render_memory_card(card)
    else:
        st.caption(f"Could not load memory cards: {cards_data}")
