"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Heart, MessageCircle, Bookmark, Share2, Music2, Volume2, VolumeX, Play, Pause } from "lucide-react";
import { User, Video, users } from "@/lib/mockData";
import { useAppStore } from "@/store/useAppStore";
import { classNames, formatCount } from "@/lib/utils";
import { CommentsPanel } from "./CommentsPanel";

type Props = {
  video: Video;
  active: boolean;
};

export function VideoCard({ video, active }: Props) {
  const author = users[video.authorId];
  const videoRef = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number }[]>([]);
  const lastTapRef = useRef(0);

  const muted = useAppStore((s) => s.muted);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const liked = useAppStore((s) => !!s.likedVideos[video.id]);
  const saved = useAppStore((s) => !!s.savedVideos[video.id]);
  const followed = useAppStore((s) => !!s.followedUsers[video.authorId]);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const toggleSave = useAppStore((s) => s.toggleSave);
  const toggleFollow = useAppStore((s) => s.toggleFollow);
  const shareVideo = useAppStore((s) => s.shareVideo);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (active) {
      el.currentTime = 0;
      el.play().catch(() => {});
      setPaused(false);
    } else {
      el.pause();
    }
  }, [active]);

  function handleTogglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play();
      setPaused(false);
    } else {
      el.pause();
      setPaused(true);
    }
  }

  function spawnHeart(clientX: number, clientY: number, target: HTMLElement) {
    const rect = target.getBoundingClientRect();
    const id = Date.now() + Math.random();
    setHearts((h) => [
      ...h,
      { id, x: clientX - rect.left, y: clientY - rect.top },
    ]);
    setTimeout(() => setHearts((h) => h.filter((p) => p.id !== id)), 700);
  }

  function handleClick(e: React.MouseEvent<HTMLDivElement>) {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      if (!liked) toggleLike(video.id);
      spawnHeart(e.clientX, e.clientY, e.currentTarget);
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
      setTimeout(() => {
        if (lastTapRef.current && Date.now() - lastTapRef.current >= 250) {
          handleTogglePlay();
          lastTapRef.current = 0;
        }
      }, 280);
    }
  }

  function handleShare() {
    shareVideo(video.id);
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard
        .writeText(`${window.location.origin}/?v=${video.id}`)
        .catch(() => {});
    }
  }

  return (
    <article className="feed-item relative h-screen w-full snap-start flex items-center justify-center bg-black">
      <div
        className="relative h-full w-full md:w-auto md:max-w-[420px] md:aspect-[9/16] md:rounded-xl md:overflow-hidden md:my-4 md:shadow-2xl md:border md:border-white/10"
        onClick={handleClick}
      >
        <video
          ref={videoRef}
          src={video.src}
          poster={video.poster}
          loop
          muted={muted}
          playsInline
          preload="metadata"
          className="absolute inset-0 w-full h-full object-cover bg-neutral-900"
        />

        {paused && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="bg-black/40 rounded-full p-6">
              <Play size={42} className="text-white" />
            </div>
          </div>
        )}

        {hearts.map((h) => (
          <Heart
            key={h.id}
            size={80}
            fill="#FE2C55"
            className="text-tiktokPink absolute pointer-events-none heart-pop"
            style={{ left: h.x - 40, top: h.y - 40 }}
          />
        ))}

        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/30 pointer-events-none" />

        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleMute();
          }}
          className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/40 hover:bg-black/60"
          aria-label={muted ? "Activer le son" : "Couper le son"}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>

        <div className="absolute left-3 right-20 bottom-6 z-10 text-white">
          <Link
            href={`/profile/${author.username}`}
            className="font-bold text-base hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            @{author.username}
          </Link>
          <p className="text-sm mt-1 line-clamp-3">
            {video.caption}{" "}
            {video.hashtags.map((h) => (
              <span key={h} className="text-white/80">
                #{h}{" "}
              </span>
            ))}
          </p>
          <p className="flex items-center gap-2 text-xs mt-2 text-white/90">
            <Music2 size={14} />
            <span className="truncate">{video.music}</span>
          </p>
        </div>

        <ActionRail
          video={video}
          author={author}
          liked={liked}
          saved={saved}
          followed={followed}
          onLike={() => toggleLike(video.id)}
          onSave={() => toggleSave(video.id)}
          onFollow={() => toggleFollow(video.authorId)}
          onComment={() => setShowComments(true)}
          onShare={handleShare}
        />
      </div>

      <CommentsPanel
        video={video}
        open={showComments}
        onClose={() => setShowComments(false)}
      />
    </article>
  );
}

function ActionRail({
  video,
  author,
  liked,
  saved,
  followed,
  onLike,
  onSave,
  onFollow,
  onComment,
  onShare,
}: {
  video: Video;
  author: User;
  liked: boolean;
  saved: boolean;
  followed: boolean;
  onLike: () => void;
  onSave: () => void;
  onFollow: () => void;
  onComment: () => void;
  onShare: () => void;
}) {
  return (
    <div className="absolute right-2 bottom-24 md:bottom-6 z-10 flex flex-col items-center gap-5 text-white">
      <div className="relative">
        <Link
          href={`/profile/${author.username}`}
          onClick={(e) => e.stopPropagation()}
          className="block"
        >
          <img
            src={author.avatar}
            alt={author.username}
            className="w-12 h-12 rounded-full border-2 border-white object-cover"
          />
        </Link>
        {!followed && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onFollow();
            }}
            className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-tiktokPink text-white text-xs font-bold flex items-center justify-center"
            aria-label="Suivre"
          >
            +
          </button>
        )}
      </div>

      <ActionButton
        onClick={onLike}
        label={formatCount(video.likes)}
        active={liked}
      >
        <Heart
          size={32}
          fill={liked ? "#FE2C55" : "transparent"}
          className={classNames(liked && "text-tiktokPink")}
        />
      </ActionButton>

      <ActionButton
        onClick={onComment}
        label={formatCount(video.comments.length)}
      >
        <MessageCircle size={32} />
      </ActionButton>

      <ActionButton
        onClick={onSave}
        label={formatCount(video.saves)}
        active={saved}
      >
        <Bookmark
          size={30}
          fill={saved ? "#FFC107" : "transparent"}
          className={classNames(saved && "text-yellow-400")}
        />
      </ActionButton>

      <ActionButton onClick={onShare} label={formatCount(video.shares)}>
        <Share2 size={30} />
      </ActionButton>

      <div className="w-10 h-10 rounded-full bg-black border border-white/20 flex items-center justify-center animate-spin-slow">
        <img
          src={author.avatar}
          alt=""
          className="w-7 h-7 rounded-full object-cover"
        />
      </div>
    </div>
  );
}

function ActionButton({
  onClick,
  label,
  active,
  children,
}: {
  onClick: () => void;
  label: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="flex flex-col items-center gap-1 group"
    >
      <span
        className={classNames(
          "transition-transform group-active:scale-90",
          active ? "" : "text-white"
        )}
      >
        {children}
      </span>
      <span className="text-xs font-semibold">{label}</span>
    </button>
  );
}
