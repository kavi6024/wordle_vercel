export const COUP_ROLES = {
  Duke: {
    icon: "♜",
    title: "The Duke",
    color: "from-amber-700 to-yellow-950",
    ability: "Tax +3 coins · blocks Foreign Aid",
  },
  Assassin: {
    icon: "✦",
    title: "The Assassin",
    color: "from-rose-700 to-stone-950",
    ability: "Assassinate for 3 coins",
  },
  Captain: {
    icon: "⚓",
    title: "The Captain",
    color: "from-sky-700 to-slate-950",
    ability: "Steal 2 coins · blocks stealing",
  },
  Ambassador: {
    icon: "❖",
    title: "The Ambassador",
    color: "from-emerald-700 to-teal-950",
    ability: "Exchange influences at random · blocks stealing",
  },
  Contessa: {
    icon: "♕",
    title: "The Contessa",
    color: "from-violet-700 to-indigo-950",
    ability: "Blocks assassination",
  },
};

export const COUP_ACTIONS = [
  { id: "income", name: "Income", detail: "Take 1 coin · cannot be challenged" },
  { id: "foreign_aid", name: "Foreign Aid", detail: "Take 2 coins · Duke may block" },
  { id: "tax", name: "Tax", detail: "Claim Duke · take 3 coins" },
  { id: "assassinate", name: "Assassinate", detail: "Claim Assassin · pay 3 coins" },
  { id: "steal", name: "Steal", detail: "Claim Captain · take up to 2 coins" },
  { id: "exchange", name: "Exchange", detail: "Claim Ambassador · redraw your influences at random" },
  { id: "coup", name: "Coup", detail: "Pay 7 coins · target loses influence" },
];

export function actionName(action) {
  return COUP_ACTIONS.find((item) => item.id === action)?.name || action;
}

export function getCoupAccessToken(roomId, playerId, create = false) {
  if (typeof window === "undefined") return null;
  const key = `coup-seat:${roomId}:${playerId}`;
  const existing = window.localStorage.getItem(key);
  if (existing || !create) return existing;

  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  window.localStorage.setItem(key, token);
  return token;
}
