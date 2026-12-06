"""Render-safe shared synchronization engine: locking, deduplication, deletions, checkpoints & alerts."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import HTTPException, status

from backend.config import get_settings
from backend.db import get_supabase_client, require_supabase_client
from backend.db_compat import is_missing_relation_or_column
from backend.ingest import ingest_raw_text
from backend.integrations.base import ConnectorError, NormalizedSourceRecord
from backend.integrations.registry import get_connector
from backend.services.integration_service import ensure_valid_access_token
from backend.services.normalization_service import compute_content_hash
from backend.services.radar_trigger_service import generate_proactive_alerts_for_synced_cards
from backend.services.relationship_service import discover_cross_source_links_for_card

STALE_JOB_MINUTES = 5


def _mark_stale_jobs_failed(supabase: Any, integration_id: str) -> None:
    """Recover from crashed or sleeping Render instances cleanly."""
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=STALE_JOB_MINUTES)).isoformat()
    running = (
        supabase.table("sync_jobs")
        .select("id, heartbeat_at")
        .eq("integration_id", integration_id)
        .eq("status", "running")
        .execute()
    )
    for job in running.data or []:
        hb = str(job.get("heartbeat_at") or "")
        if hb and hb < cutoff:
            supabase.table("sync_jobs").update(
                {
                    "status": "failed",
                    "finished_at": datetime.now(timezone.utc).isoformat(),
                    "error_message": "Marked failed after worker heartbeat timeout.",
                }
            ).eq("id", job["id"]).execute()


def _handle_deleted_external_ids(
    supabase: Any,
    integration_id: str,
    deleted_external_ids: list[str],
) -> int:
    """Soft-delete revoked/trashed source_records and purge linked chunks/document."""
    if not deleted_external_ids:
        return 0
    cleaned = 0
    now_iso = datetime.now(timezone.utc).isoformat()
    for ext_id in deleted_external_ids:
        rec_res = (
            supabase.table("source_records")
            .select("id, document_id, deleted_at")
            .eq("integration_id", integration_id)
            .eq("external_id", ext_id)
            .limit(1)
            .execute()
        )
        if not rec_res.data:
            continue
        rec = rec_res.data[0]
        if rec.get("deleted_at"):
            continue
        supabase.table("source_records").update(
            {"deleted_at": now_iso, "ingest_status": "revoked_deleted", "updated_at": now_iso}
        ).eq("id", rec["id"]).execute()
        doc_id = rec.get("document_id")
        if doc_id:
            # Cascading delete removes chunks cleanly while keeping memory_events/cards traceable unless orphaned
            supabase.table("documents").delete().eq("id", doc_id).execute()
        cleaned += 1
    return cleaned


def run_connector_sync(
    *,
    workspace_id: str,
    owner_id: str,
    provider: str,
    trigger_type: str = "manual",
    limit: int = 25,
) -> dict[str, Any]:
    """Execute one bounded incremental sync run cleanly and update checkpoints only after commit."""
    supabase = require_supabase_client()
    connector = get_connector(provider)
    caps = connector.capabilities()
    settings = get_settings()

    try:
        int_res = (
            supabase.table("integrations")
            .select("*")
            .eq("workspace_id", workspace_id)
            .eq("provider", caps.provider)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            raise HTTPException(
                status_code=400,
                detail="Run migrations/002_connected_sources.sql in Supabase SQL Editor before syncing.",
            ) from exc
        raise

    integration_row = int_res.data[0] if int_res.data else None
    if not integration_row and caps.provider == "github" and settings.github_pat_configured:
        # Allow read-only GitHub PAT repo sync if configured
        raise HTTPException(status_code=400, detail="Save GitHub repository scope (`owner/name`) before running sync.")
    if not integration_row:
        raise HTTPException(status_code=400, detail=f"{caps.display_name} is not connected for this workspace.")

    integration_id = str(integration_row["id"])
    readiness = connector.evaluate_readiness(integration_row)
    if readiness.status in {"setup_required", "policy_restricted", "consent_required"}:
        raise HTTPException(status_code=403, detail=readiness.setup_instructions)

    _mark_stale_jobs_failed(supabase, integration_id)
    active = (
        supabase.table("sync_jobs")
        .select("id")
        .eq("integration_id", integration_id)
        .eq("status", "running")
        .limit(1)
        .execute()
    )
    if active.data:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A {caps.display_name} sync job is already running for this workspace.",
        )

    job_res = (
        supabase.table("sync_jobs")
        .insert(
            {
                "integration_id": integration_id,
                "workspace_id": workspace_id,
                "provider": caps.provider,
                "trigger_type": trigger_type,
                "status": "running",
                "started_at": datetime.now(timezone.utc).isoformat(),
                "heartbeat_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        .execute()
    )
    job = job_res.data[0]
    job_id = str(job["id"])

    state_res = (
        supabase.table("sync_state")
        .select("*")
        .eq("integration_id", integration_id)
        .limit(1)
        .execute()
    )
    sync_state = state_res.data[0] if state_res.data else None
    sync_config = dict(integration_row.get("sync_config") or {})

    supabase.table("sync_state").upsert(
        {
            "integration_id": integration_id,
            "workspace_id": workspace_id,
            "provider": caps.provider,
            "cursor_type": (sync_state or {}).get("cursor_type"),
            "cursor_value": (sync_state or {}).get("cursor_value"),
            "last_attempted_sync_at": datetime.now(timezone.utc).isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        on_conflict="integration_id",
    ).execute()

    try:
        access_token = ensure_valid_access_token(integration_row)
        fetch_result = connector.fetch_incremental(
            access_token=access_token,
            sync_state=sync_state,
            sync_config=sync_config,
            limit=limit,
        )
    except ConnectorError as exc:
        now_iso = datetime.now(timezone.utc).isoformat()
        supabase.table("sync_jobs").update(
            {"status": "failed", "finished_at": now_iso, "error_message": str(exc)}
        ).eq("id", job_id).execute()
        supabase.table("integrations").update(
            {"last_error": str(exc), "updated_at": now_iso}
        ).eq("id", integration_id).execute()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        now_iso = datetime.now(timezone.utc).isoformat()
        supabase.table("sync_jobs").update(
            {"status": "failed", "finished_at": now_iso, "error_message": str(exc)[:300]}
        ).eq("id", job_id).execute()
        raise

    deleted_count = _handle_deleted_external_ids(supabase, integration_id, fetch_result.deleted_external_ids)

    ingested_count = 0
    skipped_count = len(fetch_result.skipped_items)
    failed_count = 0
    cards_created_count = 0
    conflicts_count = 0
    alerts_emitted_count = 0

    for skipped in fetch_result.skipped_items:
        ext_id = str(skipped.get("external_id") or "")
        if not ext_id:
            continue
        supabase.table("source_records").upsert(
            {
                "workspace_id": workspace_id,
                "owner_id": owner_id,
                "integration_id": integration_id,
                "provider": caps.provider,
                "external_id": ext_id,
                "source_type": "skipped",
                "title": str(skipped.get("title") or ext_id)[:180],
                "content_hash": compute_content_hash("", ext_id),
                "ingest_status": "skipped",
                "skip_reason": str(skipped.get("reason") or "filtered"),
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
            on_conflict="integration_id,external_id",
        ).execute()

    for rec in fetch_result.records:
        supabase.table("sync_jobs").update(
            {"heartbeat_at": datetime.now(timezone.utc).isoformat()}
        ).eq("id", job_id).execute()

        c_hash = compute_content_hash(rec.content, rec.title, rec.external_id)
        existing_rec = (
            supabase.table("source_records")
            .select("id, content_hash, ingest_status, document_id")
            .eq("integration_id", integration_id)
            .eq("external_id", rec.external_id)
            .limit(1)
            .execute()
        )
        if (
            existing_rec.data
            and existing_rec.data[0].get("content_hash") == c_hash
            and existing_rec.data[0].get("ingest_status") == "ingested"
        ):
            skipped_count += 1
            continue

        src_row_res = (
            supabase.table("source_records")
            .upsert(
                {
                    "workspace_id": workspace_id,
                    "owner_id": owner_id,
                    "integration_id": integration_id,
                    "provider": rec.provider,
                    "external_id": rec.external_id,
                    "thread_id": rec.thread_id,
                    "source_type": rec.source_type,
                    "title": rec.title[:220],
                    "author": rec.author,
                    "participants": rec.participants,
                    "source_url": rec.source_url,
                    "source_timestamp": rec.source_timestamp.isoformat() if rec.source_timestamp else None,
                    "content_hash": c_hash,
                    "raw_metadata": rec.raw_metadata,
                    "ingest_status": "processing",
                    "skip_reason": None,
                    "visibility": rec.visibility,
                    "deleted_at": None,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                },
                on_conflict="integration_id,external_id",
            )
            .execute()
        )
        source_record_id = str(src_row_res.data[0]["id"])

        try:
            event_ts = rec.source_timestamp.isoformat() if rec.source_timestamp else None
            ingest_out = ingest_raw_text(
                title=rec.title,
                text=rec.content,
                source_type=rec.source_type,
                project=rec.project_hint,
                workspace_id=workspace_id,
                owner_id=owner_id,
                source_provider=rec.provider,
                source_record_id=source_record_id,
                source_url=rec.source_url,
                visibility=rec.visibility,
                event_timestamp=event_ts,
            )
            created_links: list[dict[str, Any]] = []
            for card in ingest_out.cards:
                created_links.extend(
                    discover_cross_source_links_for_card(
                        card=card,
                        workspace_id=workspace_id,
                        source_document_id=ingest_out.document_id,
                    )
                )
            alerts = generate_proactive_alerts_for_synced_cards(
                workspace_id=workspace_id,
                owner_id=owner_id,
                source_provider=rec.provider,
                source_record_id=source_record_id,
                created_cards=ingest_out.cards,
                collisions=ingest_out.collisions,
                created_links=created_links,
            )
            supabase.table("source_records").update(
                {
                    "ingest_status": "ingested",
                    "document_id": ingest_out.document_id,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            ).eq("id", source_record_id).execute()

            ingested_count += 1
            cards_created_count += ingest_out.cards_created
            conflicts_count += len(ingest_out.collisions)
            alerts_emitted_count += len(alerts)
        except Exception as exc:
            failed_count += 1
            supabase.table("source_records").update(
                {
                    "ingest_status": "failed",
                    "skip_reason": str(exc)[:220],
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            ).eq("id", source_record_id).execute()

    now_iso = datetime.now(timezone.utc).isoformat()
    # Commit checkpoint ONLY after durable record processing
    if failed_count == 0 or ingested_count > 0:
        supabase.table("sync_state").upsert(
            {
                "integration_id": integration_id,
                "workspace_id": workspace_id,
                "provider": caps.provider,
                "cursor_type": fetch_result.cursor_type or (sync_state or {}).get("cursor_type"),
                "cursor_value": fetch_result.cursor_value or (sync_state or {}).get("cursor_value"),
                "next_page_token": fetch_result.next_page_token,
                "last_successful_sync_at": now_iso,
                "last_attempted_sync_at": now_iso,
                "metadata": fetch_result.metadata_updates,
                "updated_at": now_iso,
            },
            on_conflict="integration_id",
        ).execute()

    job_status = "completed" if failed_count == 0 else ("partial_error" if ingested_count > 0 else "failed")
    final_job = (
        supabase.table("sync_jobs")
        .update(
            {
                "status": job_status,
                "finished_at": now_iso,
                "heartbeat_at": now_iso,
                "items_scanned": fetch_result.scanned_count,
                "items_ingested": ingested_count,
                "items_skipped": skipped_count,
                "items_failed": failed_count,
                "cards_created": cards_created_count,
                "conflicts_detected": conflicts_count,
                "details": {"deleted_cleaned": deleted_count, "alerts_emitted": alerts_emitted_count},
            }
        )
        .eq("id", job_id)
        .execute()
    )
    supabase.table("integrations").update(
        {
            "last_synced_at": now_iso,
            "last_error": None if failed_count == 0 else f"{failed_count} record(s) failed during sync.",
            "updated_at": now_iso,
        }
    ).eq("id", integration_id).execute()

    return final_job.data[0]


def list_workspace_sync_jobs(workspace_id: str, limit: int = 25) -> list[dict[str, Any]]:
    supabase = get_supabase_client()
    if not supabase:
        return []
    try:
        res = (
            supabase.table("sync_jobs")
            .select("*")
            .eq("workspace_id", workspace_id)
            .order("started_at", desc=True)
            .limit(limit)
            .execute()
        )
        return res.data or []
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return []
        raise


def list_workspace_source_records(
    workspace_id: str, provider: Optional[str] = None, limit: int = 50
) -> list[dict[str, Any]]:
    supabase = get_supabase_client()
    if not supabase:
        return []
    try:
        query = (
            supabase.table("source_records")
            .select("*")
            .eq("workspace_id", workspace_id)
            .is_("deleted_at", "null")
            .order("updated_at", desc=True)
            .limit(limit)
        )
        if provider:
            query = query.eq("provider", provider)
        return query.execute().data or []
    except Exception as exc:
        if is_missing_relation_or_column(exc):
            return []
        raise
