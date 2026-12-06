"""Lightweight NLP preprocessing, entity extraction, and BM25 hybrid retrieval for DejaVu."""

from __future__ import annotations

from collections import Counter
import math
import re
from typing import Any

from backend.services.normalization_service import html_to_clean_text, normalize_whitespace, strip_email_boilerplate

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "been", "by", "can", "did", "do", "does",
    "for", "from", "had", "has", "have", "he", "her", "his", "how", "i", "if", "in", "into",
    "is", "it", "its", "may", "me", "my", "no", "not", "of", "on", "or", "our", "out",
    "she", "should", "so", "some", "that", "the", "their", "them", "then", "there", "these",
    "they", "this", "those", "to", "up", "us", "was", "we", "were", "what", "when", "where",
    "which", "who", "why", "will", "with", "would", "you", "your",
}

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_DATE_RE = re.compile(
    r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{2,4}|"
    r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:,\s*\d{4})?)\b",
    re.IGNORECASE,
)
_PERSON_RE = re.compile(r"\b[A-Z][a-z]{1,20}\s+[A-Z][a-z]{1,20}\b")


def clean_email_text(raw_text: str) -> str:
    """Clean HTML markup, quoted reply chains, and email signatures safely."""
    if not raw_text:
        return ""
    text = raw_text
    if "<html" in text.lower() or "<div" in text.lower() or "<p>" in text.lower() or "<br" in text.lower():
        text = html_to_clean_text(text)
    return strip_email_boilerplate(normalize_whitespace(text))


def tokenize_for_bm25(text: str) -> list[str]:
    """Tokenize text into lowercase alphanumeric terms excluding common stopwords."""
    tokens = re.findall(r"[a-z0-9@._-]{2,}", (text or "").lower())
    expanded: list[str] = []
    for tok in tokens:
        if tok in _STOPWORDS:
            continue
        expanded.append(tok)
        if "@" in tok:
            # Also index local-part and domain-part separately for sender searches
            parts = [p for p in re.split(r"[@._-]+", tok) if len(p) >= 2 and p not in _STOPWORDS]
            expanded.extend(parts)
    return expanded


def extract_entities(text: str) -> dict[str, list[str]]:
    """Extract emails, dates/deadlines, likely person names, and top keywords cleanly."""
    cleaned = clean_email_text(text)
    emails = list(dict.fromkeys(_EMAIL_RE.findall(cleaned)))[:10]
    dates = list(dict.fromkeys(_DATE_RE.findall(cleaned)))[:10]
    people = list(dict.fromkeys(_PERSON_RE.findall(cleaned)))[:12]

    tokens = tokenize_for_bm25(cleaned)
    counts = Counter(t for t in tokens if len(t) >= 3 and "@" not in t)
    keywords = [term for term, _ in counts.most_common(12)]

    return {
        "emails": emails,
        "dates": dates,
        "people": people,
        "keywords": keywords,
    }


def extract_chunk_metadata(doc_title: str, chunk_text: str, source_type: str = "document") -> dict[str, str]:
    """Extract structured subject, sender, and date metadata from email/document text."""
    subject = doc_title or "Untitled"
    sender = ""
    date_str = ""

    for line in (chunk_text or "").splitlines()[:12]:
        stripped = line.strip()
        low = stripped.lower()
        if low.startswith(("subject:", "email thread subject:")) and not subject:
            subject = stripped.split(":", 1)[1].strip()
        elif low.startswith("subject:") or low.startswith("email thread subject:"):
            val = stripped.split(":", 1)[1].strip()
            if val:
                subject = val
        elif low.startswith("from:") and not sender:
            sender = stripped.split(":", 1)[1].strip()
        elif low.startswith("date:") and not date_str:
            date_str = stripped.split(":", 1)[1].strip()

    if not date_str:
        m = _DATE_RE.search(chunk_text or "")
        if m:
            date_str = m.group(0)

    return {
        "subject": subject,
        "sender": sender,
        "date": date_str,
        "source_type": source_type or "document",
    }


def bm25_score_corpus(
    query: str,
    corpus_texts: list[str],
    *,
    k1: float = 1.5,
    b: float = 0.75,
) -> list[float]:
    """Compute BM25 relevance scores for a query across a list of chunk texts."""
    if not corpus_texts:
        return []
    q_tokens = tokenize_for_bm25(query)
    if not q_tokens:
        return [0.0] * len(corpus_texts)

    tokenized_docs = [tokenize_for_bm25(txt) for txt in corpus_texts]
    num_docs = len(tokenized_docs)
    avgdl = sum(len(d) for d in tokenized_docs) / max(num_docs, 1)
    if avgdl <= 0:
        return [0.0] * num_docs

    doc_freqs: Counter[str] = Counter()
    for doc_toks in tokenized_docs:
        for t in set(doc_toks):
            doc_freqs[t] += 1

    scores: list[float] = []
    for doc_toks in tokenized_docs:
        dl = len(doc_toks)
        tf_map = Counter(doc_toks)
        score = 0.0
        for qt in q_tokens:
            tf = tf_map.get(qt, 0)
            if tf == 0:
                continue
            df = doc_freqs.get(qt, 0)
            idf = math.log((num_docs - df + 0.5) / (df + 0.5) + 1.0)
            denom = tf + k1 * (1.0 - b + b * (dl / avgdl))
            score += idf * ((tf * (k1 + 1.0)) / max(denom, 1e-6))
        scores.append(score)
    return scores


def hybrid_rank_chunks(
    query: str,
    candidates: list[dict[str, Any]],
    *,
    top_k: int = 6,
) -> list[dict[str, Any]]:
    """Combine pgvector semantic similarity (0.65) + BM25 lexical matching (0.35) + header boost."""
    if not candidates:
        return []

    texts_for_bm25 = [
        f"{c.get('doc_title', '')} {c.get('sender', '')} {c.get('date', '')} {c.get('text', '')}"
        for c in candidates
    ]
    bm25_raw = bm25_score_corpus(query, texts_for_bm25)
    max_bm25 = max(bm25_raw, default=0.0) or 1.0

    q_lower = (query or "").lower()
    ranked: list[dict[str, Any]] = []
    for cand, bm25_val in zip(candidates, bm25_raw):
        vec_sim = float(cand.get("similarity") or 0.0)
        bm25_norm = min(1.0, bm25_val / max_bm25) if bm25_val > 0 else 0.0

        # Exact metadata match bonus (sender email/name, subject, explicit date)
        meta_bonus = 0.0
        sender_l = str(cand.get("sender") or "").lower()
        subj_l = str(cand.get("subject") or cand.get("doc_title") or "").lower()
        if sender_l and any(part in q_lower for part in re.split(r"[\s<>@]+", sender_l) if len(part) >= 4):
            meta_bonus += 0.08
        if subj_l and any(word in subj_l for word in tokenize_for_bm25(query) if len(word) >= 4):
            meta_bonus += 0.06

        hybrid_score = (0.65 * vec_sim) + (0.35 * bm25_norm) + meta_bonus
        ranked.append(
            {
                **cand,
                "bm25_score": round(bm25_val, 4),
                "hybrid_score": round(hybrid_score, 4),
            }
        )

    ranked.sort(key=lambda c: (c["hybrid_score"], c["similarity"]), reverse=True)
    return ranked[:top_k]
