// Party Quest: everyone picks a hero, the party fights a monster together,
// taking turns, then levels up for a tougher one.
import { setup, act } from "./logic.js";

export default {
  id: "party_quest",
  name: "Party Quest",
  emoji: "⚔️",
  blurb: "Team up and battle monsters. Pick a hero, take turns, level up.",
  minPlayers: 1,
  maxPlayers: 8,
  setup,
  act,
  // Drawing is loaded only in the browser (views.js touches the DOM)
  views: () => import("./views.js"),
};
