// Jungle Swing: everyone swings through the same jungle in first person on
// their phone, grabbing vines and bananas; the TV keeps the team's score.
import { setup, act } from "./logic.js";

export default {
  id: "jungle",
  name: "Jungle Swing",
  emoji: "🐒",
  blurb: "Swing vine to vine in 3D on your phone. Swipe to aim, tap to grab, collect bananas together.",
  minPlayers: 1,
  maxPlayers: 8,
  setup,
  act,
  views: () => import("./views.js"),
};
