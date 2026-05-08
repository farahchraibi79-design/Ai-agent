"use client";

import { useEffect, useRef, useState } from "react";
import { Video } from "@/lib/mockData";
import { VideoCard } from "./VideoCard";

type Props = {
  videos: Video[];
};

export function Feed({ videos }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(videos[0]?.id ?? null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let best: { id: string; ratio: number } | null = null;
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.id;
          if (!id) continue;
          if (!best || e.intersectionRatio > best.ratio) {
            best = { id, ratio: e.intersectionRatio };
          }
        }
        if (best && best.ratio > 0.6) {
          setActiveId(best.id);
        }
      },
      { root, threshold: [0.25, 0.6, 0.9] }
    );

    const items = root.querySelectorAll<HTMLElement>("[data-id]");
    items.forEach((it) => observer.observe(it));
    return () => observer.disconnect();
  }, [videos]);

  return (
    <div
      ref={containerRef}
      className="feed-container h-screen overflow-y-scroll no-scrollbar"
    >
      {videos.map((v) => (
        <div key={v.id} data-id={v.id}>
          <VideoCard video={v} active={v.id === activeId} />
        </div>
      ))}
    </div>
  );
}
