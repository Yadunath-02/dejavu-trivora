import {
  Clock,
  FileUp,
  MessageSquareText,
  Radar,
  RefreshCw,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "ask", label: "Ask DejaVu", icon: MessageSquareText },
  { id: "radar", label: "DejaVu Radar", icon: Radar },
  { id: "ingest", label: "Ingest Knowledge", icon: FileUp },
  { id: "timeline", label: "Timeline & Vault", icon: Clock },
];

export function DejaVuLogo({ className = "h-8 w-8" }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="7.5"
        fill="#FFFFFF"
        stroke="#E4E4E7"
      />
      <circle cx="13.5" cy="16" r="5.75" stroke="#18181B" strokeWidth="2.1" />
      <circle cx="18.5" cy="16" r="5.75" stroke="#E2A93B" strokeWidth="2.1" />
    </svg>
  );
}

export default function Sidebar({
  activeTab,
  onSelectTab,
  stats,
  statsLoading,
  statsError,
  onRefreshStats,
  mobileOpen,
  onCloseMobile,
}) {
  const content = (
    <div className="flex h-full w-[240px] flex-col justify-between border-r border-zinc-200 bg-white px-3.5 py-5">
      <div>
        {/* Brand Header */}
        <div className="mb-7 flex items-center justify-between px-2">
          <div className="flex items-center gap-2.5">
            <DejaVuLogo />
            <div>
              <div className="text-[15px] font-bold tracking-tight text-zinc-950">
                DejaVu
              </div>
              <div className="text-[11px] font-medium text-zinc-500">
                Organizational Memory
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`group flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[15px] transition-colors ${
                  active
                    ? "border border-[#E2A93B]/40 bg-[#E2A93B]/15 font-semibold text-zinc-950"
                    : "border border-transparent font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    active
                      ? "text-[#B8821D]"
                      : "text-zinc-500 group-hover:text-zinc-800"
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Workspace Overview */}
      <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-700">
            Workspace Overview
          </span>
          <button
            type="button"
            onClick={onRefreshStats}
            aria-label="Refresh workspace metrics"
            title="Refresh workspace metrics"
            className="rounded-md p-1 text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                statsLoading ? "animate-spin text-[#B8821D]" : ""
              }`}
            />
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-zinc-600">Documents</span>
            <span className="font-semibold tabular-nums text-zinc-900">
              {stats ? stats.documents : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-zinc-600">Cards</span>
            <span className="font-semibold tabular-nums text-zinc-900">
              {stats ? stats.memory_cards : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-zinc-600">Conflicts</span>
            <span
              className={`font-semibold tabular-nums ${
                stats && stats.conflicts > 0
                  ? "text-rose-700"
                  : "text-zinc-900"
              }`}
            >
              {stats ? stats.conflicts : "—"}
            </span>
          </div>
        </div>

        {statsError && (
          <p className="mt-2.5 border-t border-zinc-200 pt-2 text-xs text-zinc-500">
            Click refresh to sync
          </p>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-[240px] lg:shrink-0">
        <div className="fixed inset-y-0 left-0 z-20">{content}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/20 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 h-full shadow-xl">{content}</div>
        </div>
      )}
    </>
  );
}
