export type User = {
  id: string;
  username: string;
  displayName: string;
  avatar: string;
  bio: string;
  followers: number;
  following: number;
  totalLikes: number;
};

export type Comment = {
  id: string;
  userId: string;
  text: string;
  createdAt: string;
  likes: number;
};

export type Video = {
  id: string;
  authorId: string;
  src: string;
  poster: string;
  caption: string;
  music: string;
  hashtags: string[];
  likes: number;
  comments: Comment[];
  shares: number;
  saves: number;
};

export const users: Record<string, User> = {
  u1: {
    id: "u1",
    username: "lunadance",
    displayName: "Luna ✨",
    avatar: "https://i.pravatar.cc/150?img=47",
    bio: "Dancer • Paris 🇫🇷 • DM for collabs",
    followers: 124300,
    following: 312,
    totalLikes: 2_400_000,
  },
  u2: {
    id: "u2",
    username: "chefmateo",
    displayName: "Chef Matéo",
    avatar: "https://i.pravatar.cc/150?img=12",
    bio: "Recettes en 60s 🍳 — Lyon",
    followers: 89200,
    following: 145,
    totalLikes: 1_100_000,
  },
  u3: {
    id: "u3",
    username: "skatekid",
    displayName: "Skate Kid",
    avatar: "https://i.pravatar.cc/150?img=68",
    bio: "Tricks & fails 🛹",
    followers: 45000,
    following: 89,
    totalLikes: 540_000,
  },
  u4: {
    id: "u4",
    username: "voyagecam",
    displayName: "Voyage Cam",
    avatar: "https://i.pravatar.cc/150?img=32",
    bio: "Le monde en vertical 🌍",
    followers: 210000,
    following: 410,
    totalLikes: 5_200_000,
  },
  u5: {
    id: "u5",
    username: "comedyclub",
    displayName: "Comedy Club",
    avatar: "https://i.pravatar.cc/150?img=15",
    bio: "Sketchs quotidiens 😂",
    followers: 670000,
    following: 22,
    totalLikes: 12_300_000,
  },
};

export const me: User = {
  id: "me",
  username: "you",
  displayName: "Toi",
  avatar: "https://i.pravatar.cc/150?img=5",
  bio: "Mon profil",
  followers: 12,
  following: 38,
  totalLikes: 240,
};

const SAMPLE_VIDEOS = [
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/SubaruOutbackOnStreetAndDirt.mp4",
  "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4",
];

export const videos: Video[] = [
  {
    id: "v1",
    authorId: "u1",
    src: SAMPLE_VIDEOS[0],
    poster: "https://picsum.photos/seed/v1/720/1280",
    caption: "Nouvelle choré sur ce son 🔥 vous en pensez quoi ?",
    music: "Luna - Original Sound",
    hashtags: ["dance", "fyp", "viral"],
    likes: 24300,
    shares: 540,
    saves: 1200,
    comments: [
      { id: "c1", userId: "u2", text: "Incroyable 🔥🔥", createdAt: "2h", likes: 230 },
      { id: "c2", userId: "u3", text: "Tutoriel stp 🙏", createdAt: "1h", likes: 88 },
    ],
  },
  {
    id: "v2",
    authorId: "u2",
    src: SAMPLE_VIDEOS[1],
    poster: "https://picsum.photos/seed/v2/720/1280",
    caption: "Pâtes carbonara en 60s 🍝 (la vraie recette)",
    music: "Chef Matéo - Cooking Beat",
    hashtags: ["cuisine", "recette", "italia"],
    likes: 18900,
    shares: 410,
    saves: 4300,
    comments: [
      { id: "c1", userId: "u4", text: "Sans crème, enfin 👏", createdAt: "30m", likes: 540 },
    ],
  },
  {
    id: "v3",
    authorId: "u3",
    src: SAMPLE_VIDEOS[2],
    poster: "https://picsum.photos/seed/v3/720/1280",
    caption: "Premier kickflip réussi après 3 mois 🛹",
    music: "Punk Rock Anthem",
    hashtags: ["skate", "kickflip", "fail"],
    likes: 9800,
    shares: 120,
    saves: 340,
    comments: [],
  },
  {
    id: "v4",
    authorId: "u4",
    src: SAMPLE_VIDEOS[3],
    poster: "https://picsum.photos/seed/v4/720/1280",
    caption: "Bali sunrise 🌅 — sound on",
    music: "Voyage Cam - Calm Waves",
    hashtags: ["voyage", "bali", "asia"],
    likes: 56700,
    shares: 1200,
    saves: 8900,
    comments: [
      { id: "c1", userId: "u1", text: "Magnifique ✨", createdAt: "5h", likes: 120 },
      { id: "c2", userId: "u5", text: "Take me there 😭", createdAt: "3h", likes: 45 },
    ],
  },
  {
    id: "v5",
    authorId: "u5",
    src: SAMPLE_VIDEOS[4],
    poster: "https://picsum.photos/seed/v5/720/1280",
    caption: "POV : ton chat à 3h du matin 😹",
    music: "Comedy Club - Meow Mix",
    hashtags: ["humour", "chat", "pov"],
    likes: 132000,
    shares: 5400,
    saves: 12000,
    comments: [
      { id: "c1", userId: "u3", text: "Trop vrai 😂😂", createdAt: "10m", likes: 890 },
    ],
  },
  {
    id: "v6",
    authorId: "u1",
    src: SAMPLE_VIDEOS[5],
    poster: "https://picsum.photos/seed/v6/720/1280",
    caption: "Behind the scenes du dernier clip 🎬",
    music: "Luna - Studio Vibes",
    hashtags: ["dance", "bts", "studio"],
    likes: 14200,
    shares: 220,
    saves: 670,
    comments: [],
  },
  {
    id: "v7",
    authorId: "u4",
    src: SAMPLE_VIDEOS[7],
    poster: "https://picsum.photos/seed/v7/720/1280",
    caption: "Tokyo by night 🌃 — quel quartier vous préférez ?",
    music: "Voyage Cam - Neon Dreams",
    hashtags: ["tokyo", "japan", "night"],
    likes: 78400,
    shares: 1900,
    saves: 9800,
    comments: [
      { id: "c1", userId: "u2", text: "Shibuya 🤩", createdAt: "1d", likes: 210 },
    ],
  },
  {
    id: "v8",
    authorId: "u5",
    src: SAMPLE_VIDEOS[8],
    poster: "https://picsum.photos/seed/v8/720/1280",
    caption: "Quand ton boss te dit 'c'est urgent' un vendredi à 17h59",
    music: "Comedy Club - Office Drama",
    hashtags: ["humour", "travail", "mood"],
    likes: 245000,
    shares: 12000,
    saves: 23000,
    comments: [
      { id: "c1", userId: "u1", text: "Trop relatable 💀", createdAt: "4h", likes: 1200 },
      { id: "c2", userId: "u4", text: "Ahah la vraie vie", createdAt: "2h", likes: 340 },
    ],
  },
];

export const trendingHashtags = [
  { tag: "fyp", views: "12.3B" },
  { tag: "dance", views: "890M" },
  { tag: "humour", views: "540M" },
  { tag: "voyage", views: "210M" },
  { tag: "cuisine", views: "180M" },
  { tag: "skate", views: "92M" },
];

export const suggestedUsers = ["u1", "u4", "u5"];
