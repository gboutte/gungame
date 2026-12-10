import { Schema, MapSchema, type } from "@colyseus/schema";
import { DEFAULT_MOVE } from "../shared/movement";

export class Player extends Schema {
  @type("string") name = "";
  @type("uint8") color = 0;
  @type("float32") x = 0;
  @type("float32") y = 0;
  @type("float32") z = 0;
  @type("float32") yaw = 0;
  @type("float32") pitch = 0;
  @type("boolean") moving = false;
  @type("boolean") crouch = false;
  @type("uint8") hp = 100;
  @type("uint8") level = 0;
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

/** Movement tuning (see shared/movement.ts), editable by the room owner from the F2 menu. */
export class MoveSettings extends Schema {
  @type("float32") walkSpeed = DEFAULT_MOVE.walkSpeed;
  @type("float32") sprintMult = DEFAULT_MOVE.sprintMult;
  @type("float32") crouchSpeed = DEFAULT_MOVE.crouchSpeed;
  @type("float32") groundAccel = DEFAULT_MOVE.groundAccel;
  @type("float32") airControl = DEFAULT_MOVE.airControl;
  @type("float32") gravity = DEFAULT_MOVE.gravity;
  @type("float32") jumpHeight = DEFAULT_MOVE.jumpHeight;
  @type("float32") slideBoost = DEFAULT_MOVE.slideBoost;
  @type("float32") slideTime = DEFAULT_MOVE.slideTime;
  @type("float32") slideCooldown = DEFAULT_MOVE.slideCooldown;
}

export class GameState extends Schema {
  @type("string") phase: "playing" | "ended" = "playing";
  @type("string") winner = "";
  @type("float64") restartAt = 0;
  @type("string") ownerId = "";
  @type(DevSettings) dev = new DevSettings();
  @type(MoveSettings) move = new MoveSettings();
  @type({ map: Player }) players = new MapSchema<Player>();
}
