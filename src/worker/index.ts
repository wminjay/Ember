import { GameRoom } from "./game-room";

export { GameRoom };

// Unambiguous alphabet: no 0/O, 1/I/L.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  let code = "";
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return code;
}

function roomStub(env: Env, code: string) {
  return env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/games" && request.method === "POST") {
      // Retry on the (unlikely) chance the random code is already in use.
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode();
        const res = await roomStub(env, code).fetch("https://room/create", {
          method: "POST",
          body: JSON.stringify({ code }),
        });
        if (res.ok) return res;
      }
      return Response.json({ error: "Could not allocate a game code" }, { status: 500 });
    }

    const infoMatch = url.pathname.match(/^\/api\/games\/([A-Za-z0-9]+)$/);
    if (infoMatch && request.method === "GET") {
      const code = infoMatch[1].toUpperCase();
      return roomStub(env, code).fetch("https://room/info");
    }

    const wsMatch = url.pathname.match(/^\/ws\/([A-Za-z0-9]+)$/);
    if (wsMatch) {
      const code = wsMatch[1].toUpperCase();
      return roomStub(env, code).fetch(request);
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
