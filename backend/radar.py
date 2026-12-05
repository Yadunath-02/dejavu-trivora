"""DejaVu Radar: memory collision detection, contradiction checks, and timeline events.

Owner: DejaVu Radar Lead
"""

from typing import Optional
from uuid import UUID

from backend.models import MemoryCard, RadarAlert


def check_collisions(card: MemoryCard, similarity_threshold: float = 0.78) -> list[RadarAlert]:
    """Starter stub: compare a new MemoryCard against existing memory_cards for conflicts."""
    # TODO(Radar Lead):
    # 1. Query `match_memory_cards` for similar cards above `similarity_threshold`.
    # 2. Use Gemini to classify relation (`contradicts`, `supersedes`, `duplicates`, `related`).
    # 3. Persist links in `memory_links` and audit trail entries in `memory_events`.
    _ = (card, similarity_threshold)
    return []


def list_radar_alerts(project: Optional[str] = None, limit: int = 20) -> list[RadarAlert]:
    """Starter stub: return active collision and conflict alerts."""
    # TODO(Radar Lead): Query `memory_links` joined with `memory_cards` from Supabase.
    _ = (project, limit)
    return []


def get_timeline_events(card_id: Optional[UUID] = None, project: Optional[str] = None) -> list[dict]:
    """Starter stub: return chronological memory_events for the Timeline tab."""
    # TODO(Radar Lead): Query `memory_events` ordered by `event_time` DESC.
    _ = (card_id, project)
    return []
