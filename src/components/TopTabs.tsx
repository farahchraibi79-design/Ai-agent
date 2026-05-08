"use client";

import { classNames } from "@/lib/utils";

type Tab = { key: string; label: string };
type Props = {
  tabs: Tab[];
  active: string;
  onChange: (key: string) => void;
};

export function TopTabs({ tabs, active, onChange }: Props) {
  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-6 text-white">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={classNames(
            "relative pb-1 text-sm font-semibold",
            active === t.key ? "text-white" : "text-white/60"
          )}
        >
          {t.label}
          {active === t.key && (
            <span className="absolute left-1/2 -translate-x-1/2 bottom-0 w-6 h-0.5 bg-white rounded" />
          )}
        </button>
      ))}
    </div>
  );
}
