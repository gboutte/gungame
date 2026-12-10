import { Schema, MapSchema, type } from "@colyseus/schema";

export class Player extends Schema {
  @type("string") name = "";
  @type("uint8") color = 0;
  @type("float32") x = 0;
  @type("float32") y = 0;
  @type("float32") z = 0;
  @type("float32") yaw = 0;
  @type("float32") pitch = 0;
  @type("boolean") moving = false;
  @type("uint8") hp = 100;
  @type("uint8") level = 0;
  @type("uint16") kills = 0;
  @type("uint16") deaths = 0;
  @type("boolean") alive = false;
  @type("boolean") protected = false;
  @type("uint16") life = 0;
}

export class GameState extends Schema {
  @type("string") phase: "playing" | "ended" = "playing";
  @type("string") winner = "";
  @type("float64") restartAt = 0;
  @type({ map: Player }) players = new MapSchema<Player>();
}
