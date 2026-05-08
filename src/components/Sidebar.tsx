"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Compass, Users, MessageCircle, User, PlusSquare, Inbox } from "lucide-react";
import { classNames, formatCount } from "@/lib/utils";
import { suggestedUsers, users } from "@/lib/mockData";
import { useAppStore } from "@/store/useAppStore";

const links = [
  { href: "/", label: "Pour toi", icon: Home },
  { href: "/discover", label: "Explorer", icon: Compass },
  { href: "/following", label: "Abonnements", icon: Users },
  { href: "/upload", label: "Téléverser", icon: PlusSquare, accent: true },
  { href: "/inbox", label: "Boîte de réception", icon: Inbox },
  { href: "/messages", label: "Messages", icon: MessageCircle },
  { href: "/profile/me", label: "Profil", icon: User },
];

export function Sidebar() {
  const pathname = usePathname();
  const followedUsers = useAppStore((s) => s.followedUsers);
  const toggleFollow = useAppStore((s) => s.toggleFollow);

  return (
    <aside className="hidden md:flex md:w-64 lg:w-72 shrink-0 flex-col border-r border-white/10 bg-black sticky top-0 h-screen overflow-y-auto no-scrollbar">
      <div className="px-6 py-5">
        <Link href="/" className="flex items-center gap-2">
          <span className="text-2xl font-extrabold tracking-tight">
            <span className="text-tiktokCyan">Tik</span>
            <span className="text-tiktokPink">Tok</span>
          </span>
        </Link>
      </div>

      <nav className="px-2 flex-1">
        {links.map((l) => {
          const Icon = l.icon;
          const active = pathname === l.href || (l.href !== "/" && pathname.startsWith(l.href));
          return (
            <Link
              key={l.href}
              href={l.href}
              className={classNames(
                "flex items-center gap-3 px-4 py-3 rounded-lg text-base hover:bg-white/5 transition",
                active && "text-tiktokPink font-bold",
                l.accent && !active && "text-white"
              )}
            >
              <Icon size={26} strokeWidth={active ? 2.4 : 2} />
              <span>{l.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="px-6 py-4 border-t border-white/10">
        <p className="text-xs uppercase tracking-wider text-white/50 mb-3">Comptes suggérés</p>
        <ul className="space-y-3">
          {suggestedUsers.map((id) => {
            const u = users[id];
            const followed = !!followedUsers[id];
            return (
              <li key={id} className="flex items-center gap-3">
                <img src={u.avatar} alt={u.username} className="w-9 h-9 rounded-full object-cover" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{u.displayName}</p>
                  <p className="text-xs text-white/50 truncate">
                    @{u.username} · {formatCount(u.followers)} abonnés
                  </p>
                </div>
                <button
                  onClick={() => toggleFollow(id)}
                  className={classNames(
                    "text-xs px-3 py-1 rounded border transition",
                    followed
                      ? "border-white/30 text-white/70"
                      : "border-tiktokPink text-tiktokPink hover:bg-tiktokPink hover:text-white"
                  )}
                >
                  {followed ? "Suivi" : "Suivre"}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="px-6 py-4 text-xs text-white/40 leading-relaxed">
        © {new Date().getFullYear()} TikTok Clone — Démo
      </div>
    </aside>
  );
}
