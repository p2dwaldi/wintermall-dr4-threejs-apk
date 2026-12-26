import type { ZoneId } from "../types";

export type ZoneAudioId = "atrium" | "exterior" | "basement" | "safehouse" | "arcade";

/** Maps CircularMallWorld.getZoneAt(x, z, y) to one of 5 living procedural soundscape families. */
export function audioZoneFromZoneId(zone: ZoneId): ZoneAudioId {
  switch (zone) {
    case "security_shelter":
      return "safehouse";
    case "food_court":
    case "shopping_gallery":
      return "arcade";
    case "parking_lot":
    case "film_backlot":
    case "holiday_market":
    case "biohazard_checkpoint":
    case "doomsday_bunker":
    case "radar_armored_convoy":
    case "ferris_wheel_ruin":
      return "exterior";
    case "ug_garage":
    case "ug_utility":
    case "ug_warehouse":
    case "ug_secret_stash":
    case "backhouse_corridor":
    case "loading_dock":
      return "basement";
    case "atrium":
    case "santa_plaza":
    case "medieval_wing":
    default:
      return "atrium";
  }
}

export function resolveAudioZone(
  x: number,
  y: number,
  z: number,
  getZoneAt: (x: number, z: number, y?: number) => ZoneId
): ZoneAudioId {
  return audioZoneFromZoneId(getZoneAt(x, z, y));
}
