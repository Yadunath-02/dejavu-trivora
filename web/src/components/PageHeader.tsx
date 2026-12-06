import type { ReactNode } from "react";

// One header bar for every workspace page: title on the left, page actions on the right.
export default function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex min-h-[72px] shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-[#E5E5EA] bg-white px-6 py-4">
      <div className="min-w-0">
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-[#111111] sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-[14px] leading-[1.45] text-[#52525B]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}
