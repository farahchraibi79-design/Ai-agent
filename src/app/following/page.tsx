"use client";

import { useMemo } from "react";
import { Feed } from "@/components/Feed";
import { useAppStore } from "@/store/useAppStore";

export default function FollowingPage() {
  const videos = useAppStore((s) => s.videos);
  const followedUsers = useAppStore((s) => s.followedUsers);

  const list = useMemo(() => {
    const filtered = videos.filter((v) => followedUsers[v.authorId]);
    return filtered.length ? filtered : videos.slice(0, 3);
  }, [videos, followedUsers]);

  return <Feed videos={list} />;
}
