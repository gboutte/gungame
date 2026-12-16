import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";
import { DEFAULT_MOVE } from "../shared/movement";

export class Player extends Schema {
  @type("string") name = "";
  @type("uint8") color = 0;
  @type("boolean") spectator = false;
  @type("float32") x = 0;
  @type("float32") y = 0;
  @type("float32") z = 0;
  @type("float32") yaw = 0;
  @type("float32") pitch = 0;
  @type("boolean") moving = false;
  @type("boolean") crouch = false;
  @type("float64") nadeAt = 0; // server time when the next grenade is available (0 = now)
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
  @type("boolean") away = false; // disconnected and parked: out of the world, seat and score kept
  @type("uint8") outfit = 0; // character model worn (0..OUTFIT_COUNT-1), chosen by the player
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
  @type("float32") coyoteTime = DEFAULT_MOVE.coyoteTime;
  @type("float32") jumpBuffer = DEFAULT_MOVE.jumpBuffer;
  @type("float32") aimSlow = DEFAULT_MOVE.aimSlow;
  @type("float32") sprintSpread = DEFAULT_MOVE.sprintSpread;
  @type("float32") crouchSpread = DEFAULT_MOVE.crouchSpread;
  @type("float32") airSpread = DEFAULT_MOVE.airSpread;
  @type("float32") sprintFov = DEFAULT_MOVE.sprintFov;
  @type("float32") nadeFuse = DEFAULT_MOVE.nadeFuse;
  @type("float32") nadeRadius = DEFAULT_MOVE.nadeRadius;
  @type("float32") nadeDamage = DEFAULT_MOVE.nadeDamage;
  @type("float32") nadeSpeed = DEFAULT_MOVE.nadeSpeed;
  @type("float32") nadeGravity = DEFAULT_MOVE.nadeGravity;
  @type("float32") nadeBounce = DEFAULT_MOVE.nadeBounce;
  @type("float32") nadeRecharge = DEFAULT_MOVE.nadeRecharge;
  @type("float32") pcOn = DEFAULT_MOVE.pcOn;
  @type("float32") pcRadius = DEFAULT_MOVE.pcRadius;
  @type("float32") pcStiff = DEFAULT_MOVE.pcStiff;
  @type("float32") pcLead = DEFAULT_MOVE.pcLead;
}

export class GameState extends Schema {
  /**
   * Time of this state, in ms since the room was created, stamped when it is sent. The clients place the
   * other players on this timeline, and send it back with their shots: the server rewinds to exactly what
   * the shooter was shown. Changes with every patch (4 bytes): the one deliberate exception to "no field
   * that changes every tick".
   */
  @type("uint32") t = 0;
  @type("string") phase: "playing" | "ended" = "playing";
  @type("string") winner = "";
  @type("float64") restartAt = 0;
  @type("string") name = "";
  @type("string") ownerId = "";
  @type("string") leaderId = "";
  @type("string") settings = "{}"; // JSON GameSettings
  @type(["uint8"]) ladder = new ArraySchema<number>();
  @type("float64") endsAt = 0; // 0 = no time limit
  @type(DevSettings) dev = new DevSettings();
  @type(MoveSettings) move = new MoveSettings();
  @type({ map: Player }) players = new MapSchema<Player>();
  @type("string") mapId = ""; // map in play (settings.map, or the one drawn for this match when it is "random")
  @type("uint8") mapSeq = 0; // counts the map changes of the room: the client derives the ambiance from it
  @type("string") weather = ""; // weather in play (settings.weather, or the one drawn for this match when it is "random")
  @type("string") amb = ""; // time of day in play: day | dusk | night (settings.time, or drawn)
  @type("string") nextAmb = ""; // with `nextMapId`: the time of day of the next match, for the world built ahead
  @type("string") nextMapId = ""; // "random" map, end screen only: the map of the next match, so that the clients build it ahead
  @type("boolean") visit = false; // visit room: nobody is armed, no match, everyone appears at the map's entrance
}
