"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Compass, PlusSquare, Inbox, User } from "lucide-react";
import { classNames } from "@/lib/utils";

const tabs = [
  { href: "/", label: "Accueil", icon: Home },
  { href: "/discover", label: "Explorer", icon: Compass },
  { href: "/upload", label: "", icon: PlusSquare, primary: true },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/profile/me", label: "Profil", icon: User },
];

export function MobileTabBar() {
  const pathname = usePathname();
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-black/95 backdrop-blur border-t border-white/10">
      <ul className="flex items-center justify-around h-14">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = pathname === t.href;
          if (t.primary) {
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  className="relative inline-flex items-center justify-center w-12 h-8 rounded-md bg-white text-black"
                  aria-label="Téléverser"
                >
                  <span className="absolute -left-1 top-0 bottom-0 w-3 rounded-l-md bg-tiktokCyan" />
                  <span className="absolute -right-1 top-0 bottom-0 w-3 rounded-r-md bg-tiktokPink" />
                  <Icon size={22} className="relative" />
                </Link>
              </li>
            );
          }
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                className={classNames(
                  "flex flex-col items-center text-[10px] gap-0.5 px-2",
                  active ? "text-white" : "text-white/60"
                )}
              >
                <Icon size={22} />
                <span>{t.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
