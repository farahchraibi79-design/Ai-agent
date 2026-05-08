"use client";

import { create } from "zustand";
import { Comment, Video, videos as initialVideos } from "@/lib/mockData";

type State = {
  videos: Video[];
  likedVideos: Record<string, boolean>;
  savedVideos: Record<string, boolean>;
  followedUsers: Record<string, boolean>;
  muted: boolean;
  toggleLike: (videoId: string) => void;
  toggleSave: (videoId: string) => void;
  toggleFollow: (userId: string) => void;
  toggleMute: () => void;
  addComment: (videoId: string, comment: Comment) => void;
  addVideo: (video: Video) => void;
  shareVideo: (videoId: string) => void;
};

export const useAppStore = create<State>((set) => ({
  videos: initialVideos,
  likedVideos: {},
  savedVideos: {},
  followedUsers: {},
  muted: true,
  toggleLike: (videoId) =>
    set((state) => {
      const liked = !state.likedVideos[videoId];
      return {
        likedVideos: { ...state.likedVideos, [videoId]: liked },
        videos: state.videos.map((v) =>
          v.id === videoId ? { ...v, likes: v.likes + (liked ? 1 : -1) } : v
        ),
      };
    }),
  toggleSave: (videoId) =>
    set((state) => {
      const saved = !state.savedVideos[videoId];
      return {
        savedVideos: { ...state.savedVideos, [videoId]: saved },
        videos: state.videos.map((v) =>
          v.id === videoId ? { ...v, saves: v.saves + (saved ? 1 : -1) } : v
        ),
      };
    }),
  toggleFollow: (userId) =>
    set((state) => ({
      followedUsers: { ...state.followedUsers, [userId]: !state.followedUsers[userId] },
    })),
  toggleMute: () => set((state) => ({ muted: !state.muted })),
  addComment: (videoId, comment) =>
    set((state) => ({
      videos: state.videos.map((v) =>
        v.id === videoId ? { ...v, comments: [comment, ...v.comments] } : v
      ),
    })),
  addVideo: (video) => set((state) => ({ videos: [video, ...state.videos] })),
  shareVideo: (videoId) =>
    set((state) => ({
      videos: state.videos.map((v) =>
        v.id === videoId ? { ...v, shares: v.shares + 1 } : v
      ),
    })),
}));
