"use client";

import { Heart, MessageCircle, UserPlus, AtSign } from "lucide-react";
import { users } from "@/lib/mockData";

const notifs = [
  { id: "n1", type: "like", userId: "u1", text: "a aimé ta vidéo", time: "2m" },
  { id: "n2", type: "follow", userId: "u4", text: "s'est abonné à toi", time: "1h" },
  { id: "n3", type: "comment", userId: "u2", text: "a commenté : « top 🔥 »", time: "3h" },
  { id: "n4", type: "mention", userId: "u5", text: "t'a mentionné dans un commentaire", time: "1j" },
] as const;

const ICONS = {
  like: Heart,
  comment: MessageCircle,
  follow: UserPlus,
  mention: AtSign,
};

const COLORS = {
  like: "text-tiktokPink",
  comment: "text-tiktokCyan",
  follow: "text-emerald-400",
  mention: "text-amber-400",
};

export default function InboxPage() {
  return (
    <div className="min-h-screen pb-20 md:pb-8">
      <div className="max-w-2xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold mb-6">Boîte de réception</h1>
        <ul className="space-y-2">
          {notifs.map((n) => {
            const u = users[n.userId];
            const Icon = ICONS[n.type];
            return (
              <li
                key={n.id}
                className="flex items-center gap-3 p-3 rounded-lg hover:bg-white/5"
              >
                <div className="relative">
                  <img
                    src={u.avatar}
                    alt={u.username}
                    className="w-12 h-12 rounded-full object-cover"
                  />
                  <span
                    className={`absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-black border border-white/10 flex items-center justify-center ${COLORS[n.type]}`}
                  >
                    <Icon size={14} />
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm">
                    <span className="font-semibold">@{u.username}</span>{" "}
                    <span className="text-white/80">{n.text}</span>{" "}
                    <span className="text-white/40">· {n.time}</span>
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
