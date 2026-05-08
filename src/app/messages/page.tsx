"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { users } from "@/lib/mockData";

type Msg = { from: string; text: string; time: string };

const initialThreads: Record<string, Msg[]> = {
  u1: [
    { from: "u1", text: "Hey, on collab sur la prochaine choré ?", time: "10:14" },
    { from: "me", text: "Avec plaisir 🔥", time: "10:18" },
  ],
  u2: [
    { from: "u2", text: "Tu testes ma recette ce week-end ?", time: "Hier" },
  ],
  u4: [{ from: "u4", text: "Tokyo en mai, ça te tente ?", time: "Lun." }],
};

export default function MessagesPage() {
  const ids = Object.keys(initialThreads);
  const [active, setActive] = useState(ids[0]);
  const [threads, setThreads] = useState<Record<string, Msg[]>>(initialThreads);
  const [text, setText] = useState("");

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setThreads((t) => ({
      ...t,
      [active]: [
        ...t[active],
        { from: "me", text: text.trim(), time: "à l'instant" },
      ],
    }));
    setText("");
  }

  return (
    <div className="min-h-screen pb-20 md:pb-8">
      <div className="max-w-5xl mx-auto h-[calc(100vh-4rem)] md:h-screen flex">
        <aside className="w-72 border-r border-white/10 hidden sm:block overflow-y-auto">
          <h2 className="px-4 py-4 font-bold">Messages</h2>
          <ul>
            {ids.map((id) => {
              const u = users[id];
              const last = threads[id][threads[id].length - 1];
              return (
                <li key={id}>
                  <button
                    onClick={() => setActive(id)}
                    className={`w-full text-left flex gap-3 p-3 hover:bg-white/5 ${active === id ? "bg-white/5" : ""}`}
                  >
                    <img
                      src={u.avatar}
                      alt=""
                      className="w-10 h-10 rounded-full object-cover"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate">
                        {u.displayName}
                      </p>
                      <p className="text-xs text-white/60 truncate">
                        {last.text}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        <section className="flex-1 flex flex-col">
          <header className="border-b border-white/10 p-4 flex items-center gap-3">
            <img
              src={users[active].avatar}
              alt=""
              className="w-9 h-9 rounded-full"
            />
            <div>
              <p className="font-semibold">{users[active].displayName}</p>
              <p className="text-xs text-white/50">@{users[active].username}</p>
            </div>
          </header>

          <ul className="flex-1 overflow-y-auto p-4 space-y-3">
            {threads[active].map((m, i) => (
              <li
                key={i}
                className={`flex ${m.from === "me" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[75%] px-3 py-2 rounded-2xl text-sm ${
                    m.from === "me"
                      ? "bg-tiktokPink text-white rounded-br-sm"
                      : "bg-white/10 text-white rounded-bl-sm"
                  }`}
                >
                  {m.text}
                  <span className="block text-[10px] opacity-60 mt-0.5">
                    {m.time}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <form
            onSubmit={send}
            className="border-t border-white/10 p-3 flex gap-2"
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Écris un message…"
              className="flex-1 bg-white/5 border border-white/10 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-tiktokPink"
            />
            <button
              type="submit"
              className="px-3 rounded-full bg-tiktokPink text-white"
              aria-label="Envoyer"
            >
              <Send size={18} />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
