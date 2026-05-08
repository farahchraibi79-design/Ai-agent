"use client";

import { useState } from "react";
import { X, Heart, Send } from "lucide-react";
import { Video, users, me } from "@/lib/mockData";
import { useAppStore } from "@/store/useAppStore";
import { formatCount } from "@/lib/utils";

type Props = {
  video: Video;
  open: boolean;
  onClose: () => void;
};

export function CommentsPanel({ video, open, onClose }: Props) {
  const [text, setText] = useState("");
  const addComment = useAppStore((s) => s.addComment);

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    addComment(video.id, {
      id: `local-${Date.now()}`,
      userId: "me",
      text: text.trim(),
      createdAt: "à l'instant",
      likes: 0,
    });
    setText("");
  }

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label="Commentaires"
        className="fixed z-50 right-0 top-0 h-full w-full max-w-md bg-[#0f0f0f] border-l border-white/10 flex flex-col animate-in slide-in-from-right"
      >
        <header className="flex items-center justify-between p-4 border-b border-white/10">
          <h2 className="text-lg font-semibold">
            {formatCount(video.comments.length)} commentaire
            {video.comments.length > 1 ? "s" : ""}
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/10"
            aria-label="Fermer"
          >
            <X size={20} />
          </button>
        </header>

        <ul className="flex-1 overflow-y-auto p-4 space-y-4">
          {video.comments.length === 0 && (
            <li className="text-center text-white/50 py-12">
              Sois le premier à commenter ✨
            </li>
          )}
          {video.comments.map((c) => {
            const author = c.userId === "me" ? me : users[c.userId];
            if (!author) return null;
            return (
              <li key={c.id} className="flex gap-3">
                <img
                  src={author.avatar}
                  alt={author.username}
                  className="w-9 h-9 rounded-full object-cover shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">{author.displayName}</p>
                  <p className="text-sm text-white/90 break-words">{c.text}</p>
                  <p className="text-xs text-white/50 mt-1">
                    {c.createdAt} · Répondre
                  </p>
                </div>
                <button className="text-white/60 flex flex-col items-center gap-0.5">
                  <Heart size={16} />
                  <span className="text-[10px]">{c.likes}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <form
          onSubmit={handleSend}
          className="p-3 border-t border-white/10 flex gap-2 bg-[#0f0f0f]"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ajouter un commentaire…"
            className="flex-1 bg-white/5 border border-white/10 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-tiktokPink"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className="px-3 rounded-full bg-tiktokPink text-white disabled:opacity-40"
            aria-label="Envoyer"
          >
            <Send size={18} />
          </button>
        </form>
      </aside>
    </>
  );
}
