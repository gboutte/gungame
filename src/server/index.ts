import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { defineServer, defineRoom, matchMaker } from "colyseus";
import { GunGameRoom } from "./GunGameRoom";
import { ROOM_NAME, VISIT_ROOM } from "../shared/constants";
import { FEATURES } from "./features";

const port = Number(process.env.PORT) || 2567;
const here = path.dirname(fileURLToPath(import.meta.url));
// In production the bundled server lives in dist/server and the client in dist/client.
const clientDir = path.resolve(here, "../client");

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(GunGameRoom),
    [VISIT_ROOM]: defineRoom(GunGameRoom), // `/?visite`: one shared room, out of the room list (the list asks for ROOM_NAME)
  },
  express: (app) => {
    app.get("/api/rooms", async (_req, res) => {
      const rooms = await matchMaker.query({ name: ROOM_NAME, private: false });
      res.json(
        rooms
          .filter((r) => !r.locked || r.clients < r.maxClients)
          .map((r) => ({
            roomId: r.roomId,
            clients: r.clients,
            maxClients: r.maxClients,
            name: (r.metadata as { roomName?: string } | undefined)?.roomName ?? "Partie",
            summary: (r.metadata as { summary?: string } | undefined)?.summary ?? "",
          })),
      );
    });
    app.get("/api/features", (_req, res) => { res.json(FEATURES); });
    // Info about one room (public or private), for invite links.
    app.get("/api/rooms/:id", async (req, res) => {
      const [r] = await matchMaker.query({ name: ROOM_NAME, roomId: req.params.id });
      if (!r) { res.status(404).json({ error: "not_found" }); return; }
      const meta = (r.metadata ?? {}) as { roomName?: string; summary?: string };
      res.json({
        roomId: r.roomId, clients: r.clients, maxClients: r.maxClients,
        name: meta.roomName ?? "Partie", summary: meta.summary ?? "",
      });
    });
    app.get("/healthz", (_req, res) => { res.send("ok"); });

    if (fs.existsSync(path.join(clientDir, "index.html"))) {
      // Vite puts a content hash in every file name under /assets: they can be cached for good.
      app.use("/assets", express.static(path.join(clientDir, "assets"), { maxAge: "1y", immutable: true, index: false }));
      // A file that is no longer there (a tab opened before the last deploy asks for an old chunk) is a 404,
      // not the page below with a 200: the client can then tell, and offer to reload.
      app.use("/assets", (_req, res) => { res.status(404).type("text/plain").send("Not found"); });
      app.use(express.static(clientDir, { maxAge: "1h", index: false }));
      app.get(/^\/(?!api|matchmake).*/, (_req, res) => {
        res.sendFile(path.join(clientDir, "index.html"));
      });
    }
  },
});

server.listen(port).then(() => {
  console.log(`Gun game server listening on :${port}`);
  const on = Object.entries(FEATURES).filter(([, v]) => v).map(([k]) => k);
  if (on.length) console.log(`Features: ${on.join(", ")}`);
});
