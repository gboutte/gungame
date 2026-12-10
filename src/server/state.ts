import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";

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
  @type("uint8") level = 0; // position on the ladder
  @type("uint8") weapon = 0; // weapon index (ladder[level])
  @type("uint8") progress = 0; // kills with the current weapon
  @type("uint16") kills = 0;
  @type("uint16") deaths = 0;
  @type("boolean") alive = false;
  @type("boolean") protected = false;
  @type("uint16") life = 0;
  @type("boolean") dummy = false;
  @type("boolean") god = false;
}

/** Testing options, editable by the room owner from the F2 menu. */
export class DevSettings extends Schema {
  @type("boolean") closeSpawn = false;
  @type("boolean") infiniteAmmo = false;
  @type("boolean") fastRespawn = false;
}

export class GameState extends Schema {
  @type("string") phase: "playing" | "ended" = "playing";
  @type("string") winner = "";
  @type("float64") restartAt = 0;
  @type("string") name = "";
  @type("string") ownerId = "";
  @type("string") settings = "{}"; // JSON GameSettings
  @type(["uint8"]) ladder = new ArraySchema<number>();
  @type("float64") endsAt = 0; // 0 = no time limit
  @type(DevSettings) dev = new DevSettings();
  @type({ map: Player }) players = new MapSchema<Player>();
}
