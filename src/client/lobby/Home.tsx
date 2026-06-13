import { useState, type FormEvent } from "react";
import { navigate } from "../App";
import type { GameInfoResponse } from "../../shared/protocol";

export function getSavedName(): string {
  return localStorage.getItem("ember-name") ?? "";
}

export function saveName(name: string): void {
  localStorage.setItem("ember-name", name);
}

export function Home() {
  const [name, setName] = useState(getSavedName());
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requireName = (): boolean => {
    if (!name.trim()) {
      setError("Pick a name first");
      return false;
    }
    saveName(name.trim());
    return true;
  };

  const createGame = async () => {
    if (!requireName()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/games", { method: "POST" });
      if (!res.ok) throw new Error("Failed to create game");
      const info = (await res.json()) as GameInfoResponse;
      navigate(`/game/${info.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create game");
    } finally {
      setBusy(false);
    }
  };

  const joinGame = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireName()) return;
    const code = joinCode.trim().toUpperCase();
    if (code.length < 4) {
      setError("Enter the invite code");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/games/${code}`);
      if (res.status === 404) throw new Error("No game with that code");
      if (!res.ok) throw new Error("Could not look up that game");
      const info = (await res.json()) as GameInfoResponse;
      if (info.phase !== "lobby") throw new Error("That game has already started");
      if (info.playerCount >= info.maxPlayers) throw new Error("That game is full");
      navigate(`/game/${code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="home">
      <div className="home-card">
        <h1>Ember</h1>
        <p className="tagline">A multiplayer turn-based strategy game</p>

        <label className="field">
          <span>Your name</span>
          <input
            value={name}
            maxLength={20}
            placeholder="e.g. Cleopatra"
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <button className="primary" disabled={busy} onClick={createGame}>
          Create game
        </button>

        <div className="divider">or join a friend</div>

        <form className="join-row" onSubmit={joinGame}>
          <input
            value={joinCode}
            maxLength={6}
            placeholder="INVITE CODE"
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
          />
          <button disabled={busy}>Join</button>
        </form>

        {error && <div className="home-error">{error}</div>}
      </div>
    </div>
  );
}
