import { useEffect } from "react";
import { navigate } from "../App";
import { getSavedName } from "../lobby/Home";
import { LobbyScreen } from "../lobby/LobbyScreen";
import { GameScreen } from "./GameScreen";
import { useStore } from "./store";
import { connectToGame, leaveGame } from "./ws";

export function GamePage({ code }: { code: string }) {
  const connection = useStore((s) => s.connection);
  const lobby = useStore((s) => s.lobby);
  const hasGame = useStore((s) => s.game !== null);

  useEffect(() => {
    const name = getSavedName();
    if (!name) {
      navigate("/");
      return;
    }
    // Deferred so StrictMode's mount/unmount/mount cycle cancels the first
    // connect before any WebSocket handshake reaches the server.
    const timer = setTimeout(() => connectToGame(code, name), 30);
    return () => {
      clearTimeout(timer);
      leaveGame();
    };
  }, [code]);

  if (connection === "idle" || connection === "connecting") {
    return <div className="centered-page">Connecting…</div>;
  }
  if (connection === "disconnected") {
    return <div className="centered-page">Connection lost — reconnecting…</div>;
  }
  if (hasGame) return <GameScreen />;
  if (lobby) return <LobbyScreen />;
  return <div className="centered-page">Joining game {code}…</div>;
}
