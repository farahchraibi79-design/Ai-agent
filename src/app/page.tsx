"use client";

import { useMemo, useState } from "react";
import { Feed } from "@/components/Feed";
import { TopTabs } from "@/components/TopTabs";
import { useAppStore } from "@/store/useAppStore";

export default function Home() {
  const videos = useAppStore((s) => s.videos);
  const followedUsers = useAppStore((s) => s.followedUsers);
  const [tab, setTab] = useState<"foryou" | "following">("foryou");

  const list = useMemo(() => {
    if (tab === "following") {
      const filtered = videos.filter((v) => followedUsers[v.authorId]);
      return filtered.length ? filtered : videos.slice(0, 2);
    }
    return videos;
  }, [tab, videos, followedUsers]);

  return (
    <div className="relative">
      <TopTabs
        tabs={[
          { key: "following", label: "Abonnements" },
          { key: "foryou", label: "Pour toi" },
        ]}
        active={tab}
        onChange={(k) => setTab(k as "foryou" | "following")}
      />
      <Feed videos={list} />
    </div>
  );
}
