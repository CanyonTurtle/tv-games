// Party Quest's heroes, monsters and level-up perks. All numbers live here
// so balancing is one file. Move effects are lists of ops run in order
// (logic.js `runOps`):
//   dmg n            hit the monster (scaled by level, perks, hype, mark)
//   heal n, to       to: "self" | "ally" (player picks) | "all"
//   revive n         every KO'd ally comes back with n HP (with heal "all")
//   block n, to      absorb the next n damage until the monster's turn ends
//   shield pct       the party takes pct less from the monster's next action
//   taunt            the monster's next action goes at this hero
//   hype, to         that hero's next damage move does x1.5
//   poison n, turns  the monster takes n at the start of each of its turns
//   weak pct, turns  the monster deals pct less
//   mark turns       the monster takes 30% more
//   stun             the monster loses its next action
//   charge n         Robot: +n charge (Laser spends it)
//   laser n, per     Robot: n + per x charge damage, charge back to 0
//   backstab n       Ninja: dmg n, doubled if the monster is marked
// `cd` is how many of your turns a move rests after use (0: every turn).

export const HEROES = {
  knight: {
    name: "Knight", emoji: "🛡️", hp: 38, growth: 6, role: "Tank",
    moves: [
      { id: "slash", name: "Slash", cd: 0, desc: "Hit for 6.", ops: [["dmg", 6]] },
      { id: "taunt", name: "Taunt", cd: 2, desc: "Draw the monster's next attack. Block 8.", ops: [["taunt"], ["block", 8, "self"]] },
      { id: "wall", name: "Shield Wall", cd: 3, desc: "Party takes half damage next monster turn.", ops: [["shield", 0.5]] },
    ],
  },
  wizard: {
    name: "Wizard", emoji: "🧙", hp: 22, growth: 3, role: "Big damage",
    moves: [
      { id: "bolt", name: "Firebolt", cd: 0, desc: "Hit for 8.", ops: [["dmg", 8]] },
      { id: "frost", name: "Frost Nova", cd: 2, desc: "Hit for 4. Monster deals 40% less for 2 turns.", ops: [["dmg", 4], ["weak", 0.4, 2]] },
      { id: "meteor", name: "Meteor", cd: 3, desc: "Hit for 18.", ops: [["dmg", 18]] },
    ],
  },
  fairy: {
    name: "Fairy", emoji: "🧚", hp: 24, growth: 4, role: "Healer",
    moves: [
      { id: "dust", name: "Pixie Dust", cd: 0, desc: "Hit for 4. Heal yourself 3.", ops: [["dmg", 4], ["heal", 3, "self"]] },
      { id: "heal", name: "Healing Light", cd: 1, desc: "Heal a friend 12.", ops: [["heal", 12, "ally"]] },
      { id: "bloom", name: "Bloom", cd: 3, desc: "Heal everyone 8 and bring back knocked-out friends.", ops: [["heal", 8, "all"], ["revive", 8]] },
    ],
  },
  ninja: {
    name: "Ninja", emoji: "🥷", hp: 26, growth: 4, role: "Sneaky",
    moves: [
      { id: "shuriken", name: "Shuriken", cd: 0, desc: "Hit for 7.", ops: [["dmg", 7]] },
      { id: "smoke", name: "Smoke Bomb", cd: 3, desc: "The monster loses its next turn.", ops: [["stun"]] },
      { id: "backstab", name: "Backstab", cd: 2, desc: "Hit for 10, double if the monster is marked.", ops: [["backstab", 10]] },
    ],
  },
  archer: {
    name: "Archer", emoji: "🏹", hp: 26, growth: 4, role: "Steady",
    moves: [
      { id: "arrow", name: "Arrow", cd: 0, desc: "Hit for 7.", ops: [["dmg", 7]] },
      { id: "mark", name: "Mark Target", cd: 2, desc: "Hit for 3. Monster takes 30% more for 3 turns.", ops: [["dmg", 3], ["mark", 3]] },
      { id: "rain", name: "Arrow Rain", cd: 3, desc: "Hit for 14.", ops: [["dmg", 14]] },
    ],
  },
  bard: {
    name: "Bard", emoji: "🎻", hp: 25, growth: 4, role: "Cheerleader",
    moves: [
      { id: "chord", name: "Power Chord", cd: 0, desc: "Hit for 5.", ops: [["dmg", 5]] },
      { id: "hype", name: "Hype Song", cd: 2, desc: "Everyone's next attack does 50% more.", ops: [["hype", "all"]] },
      { id: "lullaby", name: "Lullaby", cd: 3, desc: "The monster falls asleep and loses its next turn.", ops: [["stun"]] },
    ],
  },
  monk: {
    name: "Monk", emoji: "🥋", hp: 30, growth: 5, role: "Tough",
    moves: [
      { id: "palm", name: "Palm Strike", cd: 0, desc: "Hit for 6.", ops: [["dmg", 6]] },
      { id: "meditate", name: "Meditate", cd: 2, desc: "Heal yourself 12. Block 4.", ops: [["heal", 12, "self"], ["block", 4, "self"]] },
      { id: "fists", name: "Hundred Fists", cd: 3, desc: "Hit for 15.", ops: [["dmg", 15]] },
    ],
  },
  robot: {
    name: "Robot", emoji: "🤖", hp: 32, growth: 5, role: "Charges up",
    moves: [
      { id: "zap", name: "Zap", cd: 0, desc: "Hit for 5. +1 charge.", ops: [["dmg", 5], ["charge", 1]] },
      { id: "overclock", name: "Overclock", cd: 1, desc: "+2 charge. Block 5.", ops: [["charge", 2], ["block", 5, "self"]] },
      { id: "laser", name: "Laser", cd: 2, desc: "Hit for 6, +6 per charge. Uses all charge.", ops: [["laser", 6, 6]] },
    ],
  },
  dragon: {
    name: "Dragon Kid", emoji: "🐲", hp: 28, growth: 5, role: "Fire",
    moves: [
      { id: "bite", name: "Chomp", cd: 0, desc: "Hit for 6.", ops: [["dmg", 6]] },
      { id: "breath", name: "Fire Breath", cd: 2, desc: "Hit for 5. Burns for 4 a turn, 3 turns.", ops: [["dmg", 5], ["poison", 4, 3]] },
      { id: "roar", name: "Roar", cd: 3, desc: "Draw the next attack. Monster deals 30% less for 2 turns.", ops: [["taunt"], ["weak", 0.3, 2]] },
    ],
  },
  chef: {
    name: "Chef", emoji: "🧑‍🍳", hp: 27, growth: 4, role: "Snacks",
    moves: [
      { id: "bonk", name: "Pan Bonk", cd: 0, desc: "Hit for 5.", ops: [["dmg", 5]] },
      { id: "snack", name: "Snack", cd: 1, desc: "Heal a friend 8 and hype them up.", ops: [["heal", 8, "ally"], ["hype", "ally"]] },
      { id: "feast", name: "Feast", cd: 3, desc: "Heal everyone 9.", ops: [["heal", 9, "all"]] },
    ],
  },
};

export const HERO_KEYS = Object.keys(HEROES);

// Monster attacks: `hit` one hero, `all` everyone, `drain` one and heal by
// half, `windup` (the next attack does double; shown so the party can brace).
export const MONSTERS = [
  { key: "toad", name: "Swamp Toad", emoji: "🐸", hp: 40, atk: 6,
    moves: [["hit", "Tongue Lash"], ["hit", "Belly Flop"], ["all", "Mud Splash", 0.6]] },
  { key: "spider", name: "Cave Spider", emoji: "🕷️", hp: 46, atk: 7,
    moves: [["hit", "Bite"], ["drain", "Venom Sip"], ["hit", "Pounce"], ["all", "Web Spray", 0.5]] },
  { key: "troll", name: "Bridge Troll", emoji: "🧌", hp: 60, atk: 8,
    moves: [["hit", "Club"], ["windup", "Lifts the bridge…"], ["all", "Bridge Slam", 0.9]] },
  { key: "ghost", name: "Ghost King", emoji: "👻", hp: 52, atk: 8,
    moves: [["drain", "Chill Touch"], ["all", "Wail", 0.6], ["hit", "Spook"]] },
  { key: "kraken", name: "Kraken", emoji: "🐙", hp: 70, atk: 9,
    moves: [["hit", "Tentacle"], ["hit", "Tentacle"], ["windup", "Takes a deep breath…"], ["all", "Ink Wave", 0.8]] },
  { key: "rex", name: "T-Rex", emoji: "🦖", hp: 80, atk: 10,
    moves: [["hit", "Stomp"], ["drain", "Big Bite"], ["windup", "Rears back…"], ["all", "Tail Sweep", 0.8]] },
  { key: "dragon", name: "Elder Dragon", emoji: "🐉", hp: 95, atk: 11,
    moves: [["hit", "Claw"], ["all", "Wing Gust", 0.5], ["windup", "Smoke curls from its nose…"], ["all", "Inferno", 1.0]] },
];

// Monster size for a fight: more players and later fights make it tougher.
export function monsterFor(fight, partySize) {
  const t = MONSTERS[Math.min(fight - 1, MONSTERS.length - 1)];
  const loop = Math.max(0, fight - MONSTERS.length); // past the dragon it keeps growing
  // Heroes get ~15% stronger a level plus a perk, so monsters outgrow that
  // (which compounds), so monsters grow by a factor each fight
  const hpScale = (0.3 + 0.45 * partySize) * 1.25 ** (fight - 1);
  const atkScale = (1 + 0.1 * Math.max(0, partySize - 2)) * 1.15 ** (fight - 1);
  return {
    key: t.key, name: loop ? `${t.name} +${loop}` : t.name, emoji: t.emoji,
    maxHp: Math.round(t.hp * hpScale), hp: Math.round(t.hp * hpScale),
    atk: Math.round(t.atk * atkScale), moves: t.moves, step: 0,
    poison: null, weak: null, mark: 0, stun: false, windup: false,
  };
}

// Level-up choices: each player is offered 3 of these.
export const PERKS = [
  { id: "hp", name: "Tougher", desc: "+8 max HP" },
  { id: "dmg", name: "Stronger", desc: "+20% damage" },
  { id: "heal", name: "Kinder", desc: "+30% healing and blocks" },
  { id: "cdr", name: "Quicker", desc: "Your best move rests 1 turn less" },
  { id: "start", name: "Ready", desc: "Start each fight with block 8" },
];
