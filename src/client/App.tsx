import { useEffect, useState } from "react";
import { Home } from "./lobby/Home";
import { GamePage } from "./game/GamePage";

export function navigate(path: string): void {
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function App() {
  const [path, setPath] = useState(location.pathname);

  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const gameMatch = path.match(/^\/game\/([A-Za-z0-9]+)$/);
  if (gameMatch) return <GamePage code={gameMatch[1].toUpperCase()} />;
  return <Home />;
}
