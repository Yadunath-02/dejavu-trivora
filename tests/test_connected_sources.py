"""Automated test suite for DejaVu Connected Organizational Memory System."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.integrations.github import GitHubConnector, verify_github_webhook_signature
from backend.integrations.google.calendar import GoogleCalendarConnector
from backend.integrations.google.drive import GoogleDriveConnector
from backend.integrations.google.gmail import (
    GmailConnector,
    evaluate_email_relevance,
    extract_body_from_mime_payload,
)
from backend.integrations.google.meet import GoogleMeetConnector
from backend.integrations.google.oauth import build_google_authorization_url
from backend.integrations.microsoft_teams import MicrosoftTeamsConnector
from backend.integrations.registry import list_connectors
from backend.integrations.slack import SlackConnector, verify_slack_signature
from backend.main import app
from backend.security.auth import WorkspaceContext, filter_rows_for_workspace
from backend.security.crypto import (
    CryptoConfigurationError,
    decrypt_secret,
    encrypt_secret,
    generate_fernet_key,
    generate_pkce_pair,
    redact_sensitive,
    sign_payload,
    verify_signed_payload,
)
from backend.services.normalization_service import compute_content_hash, html_to_clean_text, strip_email_boilerplate
from backend.services.permission_service import can_view_record


def _b64url(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode("utf-8")).decode("ascii").rstrip("=")


class TestSecurityAndIsolation(unittest.TestCase):
    def test_fernet_encryption_roundtrip_and_tamper_rejection(self) -> None:
        key_a = generate_fernet_key()
        key_b = generate_fernet_key()
        secret = "ya29.test_access_token_12345"
        cipher = encrypt_secret(secret, key_a)
        self.assertIsNotNone(cipher)
        self.assertNotIn("ya29", cipher or "")
        self.assertEqual(decrypt_secret(cipher, key_a), secret)
        with self.assertRaises(CryptoConfigurationError):
            decrypt_secret(cipher, key_b)

    def test_signed_payload_and_redaction(self) -> None:
        tok = sign_payload({"wid": "ws-1", "oid": "u-1"}, "super-secret-signing-key-12345")
        decoded = verify_signed_payload(tok, "super-secret-signing-key-12345")
        self.assertEqual(decoded, {"wid": "ws-1", "oid": "u-1"})
        self.assertIsNone(verify_signed_payload(tok + "x", "super-secret-signing-key-12345"))
        redacted = redact_sensitive("Error with token ya29.supersecretvaluehere in header")
        self.assertNotIn("supersecretvaluehere", redacted)
        self.assertIn("***REDACTED***", redacted)

    def test_workspace_isolation_never_leaks_private_records(self) -> None:
        ctx_alpha = WorkspaceContext(
            workspace_id="ws-alpha",
            owner_id="usr-a",
            workspace_name="Alpha",
            email="a@alpha.io",
            authenticated=True,
            include_legacy_public=False,
            auth_method="workspace_session",
        )
        ctx_anon = WorkspaceContext(
            workspace_id="legacy-public",
            owner_id="anonymous",
            workspace_name="Public",
            email=None,
            authenticated=False,
            include_legacy_public=True,
            auth_method="public_legacy",
        )
        rows = [
            {"id": "1", "workspace_id": "ws-alpha", "owner_id": "usr-a", "visibility": "workspace"},
            {"id": "2", "workspace_id": "ws-beta", "owner_id": "usr-b", "visibility": "workspace"},
            {"id": "3", "workspace_id": None, "owner_id": None, "visibility": "workspace"},
            {"id": "4", "workspace_id": "ws-alpha", "owner_id": "usr-other", "visibility": "private"},
        ]
        alpha_visible = filter_rows_for_workspace(rows, ctx_alpha)
        self.assertEqual({r["id"] for r in alpha_visible}, {"1", "4"})
        self.assertTrue(can_view_record(ctx_alpha, rows[0]))
        self.assertFalse(can_view_record(ctx_alpha, rows[1]))
        self.assertFalse(can_view_record(ctx_alpha, rows[3]))
        anon_visible = filter_rows_for_workspace(rows, ctx_anon)
        self.assertEqual([r["id"] for r in anon_visible], ["3"])

    def test_webhook_signatures(self) -> None:
        body = b'{"action":"opened"}'
        gh_secret = "github_webhook_secret_test"
        sig = "sha256=" + hmac.new(gh_secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
        self.assertTrue(verify_github_webhook_signature(body, sig, gh_secret))
        self.assertFalse(verify_github_webhook_signature(body + b" ", sig, gh_secret))

        slack_secret = "slack_signing_secret_test"
        ts = str(int(time.time()))
        base = f"v0:{ts}:".encode("utf-8") + body
        s_sig = "v0=" + hmac.new(slack_secret.encode("utf-8"), base, hashlib.sha256).hexdigest()
        self.assertTrue(verify_slack_signature(raw_body=body, timestamp_header=ts, signature_header=s_sig, signing_secret=slack_secret))
        stale_ts = str(int(time.time()) - 900)
        self.assertFalse(verify_slack_signature(raw_body=body, timestamp_header=stale_ts, signature_header=s_sig, signing_secret=slack_secret))


class TestConnectorsAndNormalization(unittest.TestCase):
    def test_pkce_and_google_oauth_url_generation(self) -> None:
        verifier, challenge = generate_pkce_pair()
        expected = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).decode("ascii").rstrip("=")
        self.assertEqual(challenge, expected)
        with patch.dict(
            os.environ,
            {
                "GOOGLE_OAUTH_CLIENT_ID": "test-client-id.apps.googleusercontent.com",
                "GOOGLE_OAUTH_CLIENT_SECRET": "test-client-secret-value",
                "GOOGLE_OAUTH_REDIRECT_URI": "http://127.0.0.1:8000/integrations/google/callback",
            },
        ):
            from backend.config import get_settings

            get_settings.cache_clear()
            url = build_google_authorization_url(provider="gmail", state="st123", code_challenge=challenge)
            self.assertIn("gmail.readonly", url)
            self.assertIn("code_challenge_method=S256", url)
            self.assertIn("include_granted_scopes=true", url)
            get_settings.cache_clear()

    def test_gmail_mime_normalization_and_html_sanitization(self) -> None:
        payload = {
            "mimeType": "multipart/alternative",
            "parts": [
                {
                    "mimeType": "text/html",
                    "body": {
                        "data": _b64url(
                            "<html><script>alert('xss')</script><body><p>Decision: Adopt PgBouncer.</p>-- <br>Sent from my iPhone</body></html>"
                        )
                    },
                }
            ],
        }
        extracted = extract_body_from_mime_payload(payload)
        self.assertIn("Decision: Adopt PgBouncer.", extracted)
        self.assertNotIn("alert('xss')", extracted)
        self.assertNotIn("Sent from my iPhone", strip_email_boilerplate(extracted))
        self.assertEqual(html_to_clean_text("<style>.a{}</style><div>Hello <b>Team</b></div>"), "Hello Team")

    def test_synthetic_scenarios_filtering(self) -> None:
        scenarios_path = Path(__file__).resolve().parent.parent / "demo_docs" / "connected_scenarios" / "scenarios.json"
        data = json.loads(scenarios_path.read_text(encoding="utf-8"))
        for sc in data["scenarios"]:
            if sc.get("provider") != "gmail":
                continue
            relevant, _, skip_reason = evaluate_email_relevance(
                subject=sc["title"],
                sender=sc["author"],
                body_text=sc["content"],
                headers=sc.get("headers") or {},
                label_ids=sc.get("labels") or ["INBOX"],
            )
            self.assertEqual(relevant, sc["expected_relevance"], msg=f"Failed scenario {sc['id']}")
            if not relevant:
                self.assertEqual(skip_reason, sc["expected_skip_reason"])

    def test_all_six_connectors_report_honest_readiness(self) -> None:
        connectors = list_connectors()
        self.assertEqual(len(connectors), 6)
        for conn in connectors:
            rep = conn.evaluate_readiness(None)
            self.assertNotEqual(rep.status, "connected")
        slack_report = SlackConnector().evaluate_readiness(None)
        self.assertEqual(slack_report.status, "policy_restricted")
        self.assertFalse(slack_report.policy_ok)
        self.assertEqual(compute_content_hash("abc", "t"), compute_content_hash("abc  \n", "t"))

    def test_nlp_preprocessing_and_hybrid_bm25_ranking(self) -> None:
        from backend.nlp_processor import clean_email_text, extract_entities, hybrid_rank_chunks

        raw = "<html><body><p>Meeting on 2026-04-02 with priya@velopay.io and Arjun Mehta.</p>-- <br>Sent from my iPhone</body></html>"
        cleaned = clean_email_text(raw)
        self.assertIn("2026-04-02", cleaned)
        self.assertNotIn("Sent from my iPhone", cleaned)

        ents = extract_entities(cleaned)
        self.assertIn("priya@velopay.io", ents["emails"])
        self.assertIn("2026-04-02", ents["dates"])

        candidates = [
            {"id": "c1", "doc_title": "General", "sender": "bob@x.com", "text": "Unrelated lunch menu", "similarity": 0.60},
            {"id": "c2", "doc_title": "Payment Retries", "sender": "priya@velopay.io", "text": "Priya Nair approved exponential backoff on 2026-04-02", "similarity": 0.58},
        ]
        ranked = hybrid_rank_chunks("What did priya@velopay.io approve on 2026-04-02?", candidates, top_k=2)
        self.assertEqual(ranked[0]["id"], "c2")

    def test_mocked_gmail_and_meet_incremental_sync_edge_cases(self) -> None:
        gmail = GmailConnector()
        with patch.object(
            gmail,
            "_collect_thread_ids_from_history",
            return_value=([], [], None, True),
        ), patch.object(
            gmail,
            "_collect_thread_ids_initial",
            return_value=(["t_001"], "999123"),
        ), patch.object(
            gmail,
            "_fetch_and_normalize_thread",
            return_value=(None, {"external_id": "thread:t_001", "reason": "automated_mailing_list_or_newsletter"}, "999124"),
        ):
            result = gmail.fetch_incremental(
                access_token="fake_tok",
                sync_state={"cursor_type": "history_id", "cursor_value": "100"},
                sync_config={"policy_consent_accepted": True, "limit": 10},
            )
            self.assertTrue(result.metadata_updates["resynced_from_expired_history"])
            self.assertEqual(result.cursor_value, "999124")
            self.assertEqual(len(result.skipped_items), 1)

        meet = GoogleMeetConnector()
        with patch("backend.integrations.google.meet.http_request_with_retry") as mock_http:
            mock_http.side_effect = [
                type("Resp", (), {"status_code": 200, "json": lambda self: {"conferenceRecords": [{"name": "conferenceRecords/conf1"}]}})(),
                type("Resp", (), {"status_code": 200, "json": lambda self: {"transcripts": []}})(),
            ]
            m_res = meet.fetch_incremental(access_token="fake_tok", sync_state=None, sync_config={})
            self.assertEqual(len(m_res.records), 0)
            self.assertEqual(m_res.skipped_items[0]["reason"], "no_recorded_transcript_artifact")

    def test_drive_calendar_github_teams_instantiate_cleanly(self) -> None:
        for cls in (GoogleDriveConnector, GoogleCalendarConnector, GitHubConnector, MicrosoftTeamsConnector):
            inst = cls()
            self.assertTrue(inst.capabilities().provider)


class TestFastAPIRoutesIntegration(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_health_and_api_key_integrations_flow(self) -> None:
        h = self.client.get("/health")
        self.assertEqual(h.status_code, 200)
        self.assertEqual(h.json()["status"], "ok")

        # Integrations status works directly without login wall and exposes all 6 providers
        st = self.client.get("/integrations/status")
        self.assertEqual(st.status_code, 200)
        data = st.json()
        self.assertEqual(data["total_connectors"], 6)
        self.assertEqual(len(data["connectors"]), 6)

        # Reject empty api_key cleanly
        bad_conn = self.client.post("/integrations/gmail/connect", json={"api_key": "   "})
        self.assertEqual(bad_conn.status_code, 400)

        # Direct API Key connect returns masked preview and toggles state
        ok_conn = self.client.post("/integrations/gmail/connect", json={"api_key": "demo-gmail-token-4f2a"})
        self.assertEqual(ok_conn.status_code, 200)
        self.assertTrue(ok_conn.json()["connected"])
        self.assertEqual(ok_conn.json()["masked_key"], "Key ••••4f2a")

        # Status reflects persisted connected state
        st_after = self.client.get("/integrations/status").json()
        gmail_row = [x for x in st_after["connectors"] if x["provider"] == "gmail"][0]
        self.assertTrue(gmail_row["connected"])
        self.assertEqual(gmail_row["masked_key"], "Key ••••4f2a")

        # Pasting an OAuth Client ID instead of a ya29... token fails with clear guidance
        self.client.post("/integrations/gmail/connect", json={"api_key": "12345.apps.googleusercontent.com"})
        bad_sync = self.client.post("/integrations/gmail/sync")
        self.assertEqual(bad_sync.status_code, 400)
        self.assertIn("Gmail token invalid or expired", bad_sync.json()["detail"])

        # Disconnect clears saved key cleanly
        disc = self.client.post("/integrations/gmail/disconnect")
        self.assertEqual(disc.status_code, 200)
        self.assertFalse(disc.json()["connected"])

        # Scheduled sync still protects against unauthenticated cron secret
        sched = self.client.post("/sync/scheduled")
        self.assertIn(sched.status_code, (401, 503))

        # Conversations list endpoint works cleanly
        convs = self.client.get("/conversations")
        self.assertEqual(convs.status_code, 200)
        self.assertIsInstance(convs.json(), list)

        # All 3 Google Workspace providers expose /auth-url cleanly
        for prov, expected_scope, expected_cb in (
            ("gmail", "gmail.readonly", "/integrations/gmail/callback"),
            ("google_drive", "drive.readonly", "/integrations/google_drive/callback"),
            ("google_calendar", "calendar.readonly", "/integrations/google_calendar/callback"),
        ):
            r = self.client.get(f"/integrations/{prov}/auth-url")
            self.assertEqual(r.status_code, 200)
            url = r.json()["auth_url"]
            self.assertIn(expected_scope, url)
            self.assertIn(expected_cb.replace("/", "%2F"), url)

    def test_multiturn_followup_resolution_uses_history(self) -> None:
        from backend.qa import _build_retrieval_query

        history = [
            {
                "question": "Why did VeloPay replace fixed payment retries in RFC-014?",
                "answer": "Because 10s fixed retries amplified gateway timeout cascades; Priya Nair approved exponential backoff.",
            }
        ]
        with patch(
            "backend.qa.generate_json",
            return_value={"standalone_query": "Who was responsible for replacing RFC-014 fixed payment retries?"},
        ):
            rewritten = _build_retrieval_query("Who was responsible for that?", history)
            self.assertIn("RFC-014", rewritten)

        # Fallback without LLM also preserves context cleanly
        with patch("backend.qa.generate_json", return_value={}):
            fallback = _build_retrieval_query("Why did we do it?", history)
            self.assertIn("RFC-014", fallback)
            self.assertIn("Why did we do it?", fallback)


if __name__ == "__main__":
    unittest.main()
