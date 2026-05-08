"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload as UploadIcon, Music2, Hash, CheckCircle2 } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";

export default function UploadPage() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [music, setMusic] = useState("Original Sound");
  const [tags, setTags] = useState("");
  const [done, setDone] = useState(false);
  const addVideo = useAppStore((s) => s.addVideo);

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setPreview(URL.createObjectURL(f));
  }

  function handlePublish() {
    const id = `local-${Date.now()}`;
    const hashtags = tags
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, "").trim())
      .filter(Boolean);

    addVideo({
      id,
      authorId: "me",
      src:
        preview ||
        "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
      poster: `https://picsum.photos/seed/${id}/720/1280`,
      caption: caption || "Ma nouvelle vidéo ✨",
      music,
      hashtags: hashtags.length ? hashtags : ["fyp"],
      likes: 0,
      shares: 0,
      saves: 0,
      comments: [],
    });
    setDone(true);
    setTimeout(() => router.push("/"), 1100);
  }

  if (done) {
    return (
      <div className="min-h-screen flex items-center justify-center pb-20">
        <div className="text-center">
          <CheckCircle2 size={64} className="text-tiktokCyan mx-auto" />
          <h1 className="text-2xl font-bold mt-4">Vidéo publiée !</h1>
          <p className="text-white/60 mt-1">Redirection vers le fil…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24 md:pb-8">
      <div className="max-w-4xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold mb-1">Téléverser une vidéo</h1>
        <p className="text-white/60 mb-6">
          Publie ta vidéo et touche une nouvelle audience.
        </p>

        <div className="grid md:grid-cols-[280px_1fr] gap-6">
          <div
            onClick={() => fileRef.current?.click()}
            className="aspect-[9/16] rounded-2xl border-2 border-dashed border-white/20 hover:border-tiktokPink transition flex items-center justify-center cursor-pointer relative overflow-hidden bg-neutral-950"
          >
            {preview ? (
              <video
                src={preview}
                className="absolute inset-0 w-full h-full object-cover"
                muted
                autoPlay
                loop
                playsInline
              />
            ) : (
              <div className="text-center px-4">
                <UploadIcon size={42} className="mx-auto text-white/70" />
                <p className="font-semibold mt-3">Sélectionne la vidéo</p>
                <p className="text-xs text-white/50 mt-1">
                  MP4 ou WebM, jusqu'à 60s
                </p>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="video/*"
              onChange={handleFile}
              className="hidden"
            />
          </div>

          <div className="space-y-4">
            <Field label="Légende">
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={3}
                maxLength={150}
                placeholder="Décris ta vidéo…"
                className="w-full bg-white/5 border border-white/10 rounded-lg p-3 text-sm focus:outline-none focus:border-tiktokPink resize-none"
              />
              <p className="text-xs text-white/40 text-right">{caption.length}/150</p>
            </Field>

            <Field label="Hashtags" icon={<Hash size={14} />}>
              <input
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="fyp, dance, viral"
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-tiktokPink"
              />
            </Field>

            <Field label="Son" icon={<Music2 size={14} />}>
              <input
                value={music}
                onChange={(e) => setMusic(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-tiktokPink"
              />
            </Field>

            <div className="flex items-center justify-between gap-3 pt-4 border-t border-white/10">
              <button
                onClick={() => {
                  setPreview(null);
                  setCaption("");
                  setTags("");
                }}
                className="px-4 py-2 rounded bg-white/5 text-sm hover:bg-white/10"
              >
                Réinitialiser
              </button>
              <button
                onClick={handlePublish}
                className="px-6 py-2 rounded bg-tiktokPink text-white font-bold text-sm hover:bg-tiktokPink/90"
              >
                Publier
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-white/60 mb-1.5">
        {icon}
        {label}
      </label>
      {children}
    </div>
  );
}
