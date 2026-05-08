"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Heart, Bookmark, Lock, Share2, Settings, Play } from "lucide-react";
import { me, users } from "@/lib/mockData";
import { useAppStore } from "@/store/useAppStore";
import { classNames, formatCount } from "@/lib/utils";

export default function ProfilePage() {
  const params = useParams<{ username: string }>();
  const username = params.username;

  const isMe = username === "me" || username === "you";
  const user = isMe
    ? me
    : Object.values(users).find((u) => u.username === username) ?? me;

  const videos = useAppStore((s) => s.videos);
  const likedVideos = useAppStore((s) => s.likedVideos);
  const savedVideos = useAppStore((s) => s.savedVideos);
  const followedUsers = useAppStore((s) => s.followedUsers);
  const toggleFollow = useAppStore((s) => s.toggleFollow);

  const followed = !!followedUsers[user.id];
  const [tab, setTab] = useState<"videos" | "liked" | "saved">("videos");

  const list = useMemo(() => {
    if (tab === "videos") return videos.filter((v) => v.authorId === user.id);
    if (tab === "liked") return videos.filter((v) => likedVideos[v.id]);
    return videos.filter((v) => savedVideos[v.id]);
  }, [tab, videos, likedVideos, savedVideos, user.id]);

  return (
    <div className="min-h-screen pb-20 md:pb-8">
      <div className="max-w-3xl mx-auto px-4 pt-8">
        <header className="flex flex-col md:flex-row md:items-center gap-6">
          <img
            src={user.avatar}
            alt={user.username}
            className="w-28 h-28 rounded-full object-cover border-2 border-white/10"
          />
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-extrabold">@{user.username}</h1>
              <p className="text-white/60">{user.displayName}</p>
            </div>
            <div className="flex flex-wrap gap-3 mt-3">
              {!isMe && (
                <button
                  onClick={() => toggleFollow(user.id)}
                  className={classNames(
                    "px-5 py-2 rounded text-sm font-bold",
                    followed
                      ? "bg-white/10 text-white"
                      : "bg-tiktokPink text-white hover:bg-tiktokPink/90"
                  )}
                >
                  {followed ? "Abonné" : "S'abonner"}
                </button>
              )}
              {isMe ? (
                <Link
                  href="/upload"
                  className="px-5 py-2 rounded bg-white/10 text-sm font-bold flex items-center gap-2"
                >
                  <Settings size={16} /> Modifier le profil
                </Link>
              ) : (
                <button className="px-3 py-2 rounded bg-white/10 text-sm">
                  <Share2 size={16} />
                </button>
              )}
            </div>
            <ul className="flex gap-6 mt-4 text-sm">
              <li>
                <span className="font-bold">{formatCount(user.following)}</span>{" "}
                <span className="text-white/60">Abonnements</span>
              </li>
              <li>
                <span className="font-bold">{formatCount(user.followers)}</span>{" "}
                <span className="text-white/60">Abonnés</span>
              </li>
              <li>
                <span className="font-bold">{formatCount(user.totalLikes)}</span>{" "}
                <span className="text-white/60">J'aime</span>
              </li>
            </ul>
            <p className="mt-3 text-sm text-white/80 max-w-prose">{user.bio}</p>
          </div>
        </header>

        <nav className="flex border-b border-white/10 mt-8">
          <TabButton
            active={tab === "videos"}
            onClick={() => setTab("videos")}
            label="Vidéos"
          />
          <TabButton
            active={tab === "liked"}
            onClick={() => setTab("liked")}
            label="J'aime"
            icon={<Heart size={16} />}
          />
          <TabButton
            active={tab === "saved"}
            onClick={() => setTab("saved")}
            label="Enregistrées"
            icon={<Bookmark size={16} />}
          />
        </nav>

        <div className="grid grid-cols-3 gap-1 mt-3">
          {list.map((v) => (
            <Link
              key={v.id}
              href={`/?v=${v.id}`}
              className="relative aspect-[9/16] bg-neutral-900 overflow-hidden group rounded"
            >
              <img
                src={v.poster}
                alt={v.caption}
                className="absolute inset-0 w-full h-full object-cover group-hover:opacity-90 transition"
              />
              <div className="absolute bottom-1 left-1 flex items-center gap-1 text-[11px] bg-black/40 px-1.5 py-0.5 rounded">
                <Play size={11} fill="white" /> {formatCount(v.likes)}
              </div>
            </Link>
          ))}
          {list.length === 0 && (
            <div className="col-span-3 text-center text-white/50 py-16 flex flex-col items-center gap-2">
              <Lock size={28} />
              <p>Rien à afficher pour l'instant.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={classNames(
        "flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-1.5 border-b-2 transition",
        active ? "border-white text-white" : "border-transparent text-white/50"
      )}
    >
      {icon}
      {label}
    </button>
  );
}
