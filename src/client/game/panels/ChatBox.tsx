import { useEffect, useRef, useState, type FormEvent } from "react";
import { useStore } from "../store";
import { send } from "../ws";

export function ChatBox({ compact }: { compact: boolean }) {
  const chat = useStore((s) => s.chat);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(!compact);
  const logRef = useRef<HTMLDivElement>(null);
  const seenCount = useRef(0);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (open) {
      seenCount.current = chat.length;
      setUnread(0);
      logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
    } else {
      setUnread(chat.length - seenCount.current);
    }
  }, [chat, open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    send({ type: "chat", text: t });
    setText("");
  };

  if (compact && !open) {
    return (
      <button className="chat-toggle" onClick={() => setOpen(true)}>
        💬{unread > 0 ? ` ${unread}` : ""}
      </button>
    );
  }

  return (
    <div className={`chat-box ${compact ? "floating" : ""}`}>
      {compact && (
        <div className="chat-header">
          <span>Chat</span>
          <button className="ghost" onClick={() => setOpen(false)}>
            ✕
          </button>
        </div>
      )}
      <div className="chat-log" ref={logRef}>
        {chat.length === 0 && <div className="hint">Say hello…</div>}
        {chat.map((m, i) => (
          <div key={`${m.ts}-${i}`} className="chat-line">
            <strong>{m.from}:</strong> {m.text}
          </div>
        ))}
      </div>
      <form className="chat-input" onSubmit={submit}>
        <input
          value={text}
          maxLength={300}
          placeholder="Message…"
          onChange={(e) => setText(e.target.value)}
        />
        <button>Send</button>
      </form>
    </div>
  );
}
