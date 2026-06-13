import { navigate } from "../App";
import { MapCanvas } from "./MapCanvas";
import { ChatBox } from "./panels/ChatBox";
import { CityPanel } from "./panels/CityPanel";
import { PlayersPanel } from "./panels/PlayersPanel";
import { TechPanel } from "./panels/TechPanel";
import { TopBar } from "./panels/TopBar";
import { UnitPanel } from "./panels/UnitPanel";
import { useGame, useStore } from "./store";

function Toasts() {
  const notices = useStore((s) => s.notices);
  const dismiss = useStore((s) => s.dismissNotice);
  return (
    <div className="toasts">
      {notices.filter((n) => n.kind !== "win").map((n) => (
        <div key={n.id} className={`notice ${n.kind}`} onClick={() => dismiss(n.id)}>
          {n.text}
        </div>
      ))}
    </div>
  );
}

function WinnerBanner() {
  const game = useGame();
  if (!game?.winner) return null;
  const winner = game.players.find((p) => p.id === game.winner);
  return (
    <div className="winner-overlay">
      <div className="winner-card">
        <h1>🏆 {winner?.name ?? "Someone"} wins!</h1>
        <p>All rival civilizations have fallen.</p>
        <button className="primary" onClick={() => navigate("/")}>
          Back to home
        </button>
      </div>
    </div>
  );
}

export function GameScreen() {
  const techOpen = useStore((s) => s.techOpen);
  return (
    <div className="game-screen">
      <MapCanvas />
      <TopBar />
      <PlayersPanel />
      <UnitPanel />
      <CityPanel />
      {techOpen && <TechPanel />}
      <ChatBox compact />
      <Toasts />
      <WinnerBanner />
    </div>
  );
}
