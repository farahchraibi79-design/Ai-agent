"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, Play } from "lucide-react";
import { trendingHashtags, users } from "@/lib/mockData";
import { useAppStore } from "@/store/useAppStore";
import { formatCount } from "@/lib/utils";

export default function DiscoverPage() {
  const [q, setQ] = useState("");
  const videos = useAppStore((s) => s.videos);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return videos;
    return videos.filter(
      (v) =>
        v.caption.toLowerCase().includes(term) ||
        v.hashtags.some((h) => h.includes(term)) ||
        users[v.authorId]?.username.toLowerCase().includes(term)
    );
  }, [q, videos]);

  return (
    <div className="min-h-screen pb-20 md:pb-8">
      <header className="sticky top-0 z-20 bg-black/95 backdrop-blur border-b border-white/10 px-4 py-4">
        <div className="max-w-3xl mx-auto relative">
          <Search
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-white/50"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher des vidéos, créateurs, hashtags…"
            className="w-full bg-white/5 border border-white/10 rounded-full pl-10 pr-4 py-3 text-sm focus:outline-none focus:border-tiktokPink"
          />
        </div>
      </header>

      <section className="max-w-5xl mx-auto px-4 mt-6">
        <h2 className="text-lg font-bold mb-3">Tendances</h2>
        <div className="flex flex-wrap gap-2">
          {trendingHashtags.map((h) => (
            <button
              key={h.tag}
              onClick={() => setQ(h.tag)}
              className="px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-sm hover:bg-white/10"
            >
              <span className="text-tiktokCyan">#</span>
              {h.tag}
              <span className="text-white/50 text-xs ml-2">{h.views}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4 mt-6">
        <h2 className="text-lg font-bold mb-3">
          {q ? `Résultats pour "${q}"` : "Vidéos populaires"}
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
          {results.map((v) => {
            const a = users[v.authorId];
            return (
              <Link
                key={v.id}
                href={`/?v=${v.id}`}
                className="relative aspect-[9/16] rounded-lg overflow-hidden group bg-neutral-900"
              >
                <img
                  src={v.poster}
                  alt={v.caption}
                  className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent" />
                <div className="absolute top-2 left-2 flex items-center gap-1 text-xs bg-black/40 px-2 py-1 rounded-full">
                  <Play size={12} fill="white" />
                  {formatCount(v.likes)}
                </div>
                <div className="absolute bottom-2 left-2 right-2 text-xs">
                  <p className="font-semibold truncate">@{a.username}</p>
                  <p className="text-white/80 line-clamp-2">{v.caption}</p>
                </div>
              </Link>
            );
          })}
          {results.length === 0 && (
            <p className="col-span-full text-center text-white/50 py-12">
              Aucun résultat.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
