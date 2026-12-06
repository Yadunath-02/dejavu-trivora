import { useEffect, useId, useMemo, useRef } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  FileText,
  FolderKanban,
  GitBranch,
  Quote,
  User,
  X,
} from "lucide-react";

const STATUS_STYLES = {
  active: "bg-emerald-50 text-emerald-800 border-emerald-200",
  superseded: "bg-amber-50 text-amber-900 border-amber-200",
  resolved: "bg-zinc-100 text-zinc-700 border-zinc-200",
};

export default function MemoryCardModal({ card, links = [], onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (card && !dialog.open) {
      dialog.showModal();
    } else if (!card && dialog.open) {
      dialog.close();
    }
  }, [card]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    let cleanupOutside = () => {};
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      const onPointerDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupOutside();
    };
  }, [onClose]);

  const relatedLinks = useMemo(() => {
    if (!card?.id || !Array.isArray(links)) return [];
    const cid = String(card.id);
    return links.filter(
      (lk) => String(lk.source_card) === cid || String(lk.target_card) === cid
    );
  }, [card, links]);

  const statusKey = String(card?.status || "active").toLowerCase();
  const statusClass =
    STATUS_STYLES[statusKey] || "bg-zinc-100 text-zinc-700 border-zinc-200";

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      className="my-0 ml-auto mr-0 h-dvh max-h-dvh w-[min(94vw,560px)] overflow-y-auto border-l border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl"
    >
      {card && (
        <div className="flex min-h-full flex-col p-6">
          <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs font-medium capitalize text-zinc-700">
                  {card.type || "decision"}
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${statusClass}`}
                >
                  {statusKey}
                </span>
                {card.has_conflict && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                    <AlertTriangle className="h-3 w-3" />
                    Conflict
                  </span>
                )}
                {card.project && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-700">
                    <FolderKanban className="h-3 w-3 text-[#B8821D]" />
                    {card.project}
                  </span>
                )}
                {card.card_date && (
                  <span className="inline-flex items-center gap-1 text-xs tabular-nums text-zinc-500">
                    <Calendar className="h-3 w-3" />
                    Decision Date: {String(card.card_date).slice(0, 10)}
                  </span>
                )}
              </div>
              <h1
                id={titleId}
                className="text-lg font-semibold leading-snug text-zinc-950"
              >
                {card.title}
              </h1>
              {card.source_document_title && (
                <div className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                  <FileText className="h-3.5 w-3.5 text-[#B8821D]" />
                  Source document: <span className="font-medium text-zinc-700">{card.source_document_title}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close detail drawer"
              autofocus
              className="rounded-lg border border-zinc-300 bg-white p-1.5 text-zinc-600 transition hover:bg-zinc-50 hover:text-zinc-950"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 flex-1 space-y-5 text-[15px]">
            <div>
              <h2 className="mb-1.5 text-sm font-semibold text-zinc-800">
                Summary
              </h2>
              <p className="leading-relaxed text-zinc-700">{card.summary}</p>
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-4">
                <h2 className="mb-1.5 text-sm font-semibold text-zinc-800">
                  Reasoning & Context
                </h2>
                <p className="text-sm leading-relaxed text-zinc-700">
                  {card.reasoning || "No additional reasoning captured."}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-4">
                <h2 className="mb-1.5 text-sm font-semibold text-zinc-800">
                  Solution / Outcome
                </h2>
                <p className="text-sm leading-relaxed text-zinc-700">
                  {card.solution || "No action or fix recorded."}
                </p>
              </div>
            </div>

            {Array.isArray(card.people) && card.people.length > 0 && (
              <div>
                <h2 className="mb-2 text-sm font-semibold text-zinc-800">
                  People & Teams
                </h2>
                <div className="flex flex-wrap gap-2">
                  {card.people.map((person) => (
                    <span
                      key={person}
                      className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-800"
                    >
                      <User className="h-3 w-3 text-[#B8821D]" />
                      {person}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {card.source_quote && (
              <div className="rounded-xl border border-zinc-200/80 border-l-4 border-l-[#E2A93B] bg-zinc-50 p-4">
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                  <Quote className="h-3.5 w-3.5 text-[#B8821D]" />
                  Verbatim Source Quote
                </div>
                <blockquote className="text-sm leading-relaxed text-zinc-700">
                  "{card.source_quote}"
                </blockquote>
              </div>
            )}

            {relatedLinks.length > 0 && (
              <div className="space-y-2.5 border-t border-zinc-200 pt-4">
                <h2 className="text-sm font-semibold text-zinc-800">
                  Linked Relationships & Collisions ({relatedLinks.length})
                </h2>
                <div className="space-y-2">
                  {relatedLinks.map((lk) => {
                    const rel = String(lk.relation_type || "").toLowerCase();
                    const isConflict = rel === "contradicts";
                    const isSupersede = rel === "supersedes";
                    return (
                      <div
                        key={lk.id}
                        className={`rounded-xl border p-3.5 ${
                          isConflict
                            ? "border-rose-200 bg-rose-50"
                            : isSupersede
                            ? "border-amber-200 bg-amber-50"
                            : "border-zinc-200 bg-zinc-50"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold capitalize ${
                              isConflict
                                ? "border-rose-200 bg-white text-rose-800"
                                : isSupersede
                                ? "border-amber-200 bg-white text-amber-900"
                                : "border-zinc-200 bg-white text-zinc-700"
                            }`}
                          >
                            {isConflict ? (
                              <AlertTriangle className="h-3 w-3" />
                            ) : (
                              <GitBranch className="h-3 w-3" />
                            )}
                            {rel}
                          </span>
                          <span className="font-semibold text-zinc-900">
                            {lk.source_title}
                          </span>
                          <ArrowRight className="h-3 w-3 text-zinc-500" />
                          <span className="font-semibold text-zinc-900">
                            {lk.target_title}
                          </span>
                        </div>
                        {lk.explanation && (
                          <p className="mt-1.5 text-xs leading-relaxed text-zinc-700">
                            {lk.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
