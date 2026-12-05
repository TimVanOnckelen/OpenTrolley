import type { IconSet } from "../types.js";

/**
 * Original OpenTrolley artwork (CC-BY-4.0). Flat style: a currentColor outline
 * (2px, round caps) over fills taken from a small fixed palette.
 */
export const PALETTE = {
  red: "#E5484D",
  orange: "#F5A524",
  yellow: "#FFD43B",
  green: "#46A758",
  brown: "#8B5E3C",
  blue: "#3E63DD",
  cream: "#F6E7C8",
  pink: "#F4A3B5",
  gray: "#D0D7E2",
  white: "#FFFFFF",
  purple: "#8E4EC6",
} as const;

const P = PALETTE;

const wrap = (inner: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

const leaf = (d: string): string => `<path d="${d}" fill="${P.green}"/>`;

/** Item icons, keyed by stable icon key. */
const item: Record<string, string> = {
  apple: `<path d="M24 15c-5-4-14-2-14 9 0 9 6 17 11 17 2 0 2-1 3-1s1 1 3 1c5 0 11-8 11-17 0-11-9-13-14-9z" fill="${P.red}"/><path d="M24 15c0-4 1-7 4-9"/>${leaf("M26 9c3-3 8-2 9-1-1 3-5 5-9 4z")}`,
  banana: `<path d="M11 9c-2 17 7 29 27 29 2 0 3-2 1-4-9-2-14-8-15-25z" fill="${P.yellow}"/><path d="M11 9l4-2 5 2"/>`,
  pear: `<path d="M24 16c-4 0-6 4-6 7 0 3-5 5-5 11 0 5 5 8 11 8s11-3 11-8c0-6-5-8-5-11 0-3-2-7-6-7z" fill="${P.green}"/><path d="M24 16c0-4 1-7 3-9"/>`,
  citrus: `<circle cx="24" cy="25" r="16" fill="${P.orange}"/><circle cx="24" cy="25" r="11" fill="${P.yellow}"/><path d="M24 14v22M13 25h22M16 17l16 16M32 17L16 33"/>`,
  grapes: `<circle cx="17" cy="21" r="5" fill="${P.purple}"/><circle cx="27" cy="21" r="5" fill="${P.purple}"/><circle cx="21" cy="29" r="5" fill="${P.purple}"/><circle cx="31" cy="29" r="5" fill="${P.purple}"/><circle cx="26" cy="37" r="5" fill="${P.purple}"/><path d="M22 16c0-4 2-7 5-8"/>`,
  berries: `<path d="M24 16c-8-4-15 2-13 11 2 8 8 14 13 14s11-6 13-14c2-9-5-15-13-11z" fill="${P.red}"/><path d="M18 12l6 6 6-6" fill="${P.green}"/><path d="M19 26h.01M25 24h.01M29 30h.01M21 33h.01"/>`,
  melon: `<path d="M5 20a19 19 0 0 0 38 0z" fill="${P.red}"/><path d="M5 20h38"/><path d="M8 24a16 16 0 0 0 32 0" stroke="${P.green}"/><path d="M17 27h.01M24 31h.01M31 27h.01"/>`,
  tomato: `<circle cx="24" cy="27" r="15" fill="${P.red}"/><path d="M15 15l9 5 9-5-5-1-4-4-4 4z" fill="${P.green}"/>`,
  carrot: `<path d="M34 14c4 4 3 8-1 13L17 41c-2 1-4 0-4-2L22 15c4-5 8-5 12-1z" fill="${P.orange}"/><path d="M20 22l4 2M17 30l4 2"/><path d="M30 12c1-4 2-6 5-7M35 17c3-1 5-1 8 1"/>`,
  leafy: `<path d="M8 36c-2-16 8-28 32-28 1 22-10 32-26 30z" fill="${P.green}"/><path d="M8 40c8-8 14-15 22-22"/>`,
  potato: `<path d="M10 25c0-9 9-14 19-12 8 2 11 9 8 17-3 7-12 9-20 7-5-1-7-6-7-12z" fill="${P.brown}"/><path d="M19 22h.01M28 27h.01M22 32h.01M30 19h.01"/>`,
  onion: `<path d="M24 12c-6 4-13 10-13 18 0 7 6 11 13 11s13-4 13-11c0-8-7-14-13-18z" fill="${P.cream}"/><path d="M24 12c-3 6-4 17 0 29M24 12c3 6 4 17 0 29"/><path d="M24 12V6"/>`,
  pepper: `<path d="M14 18c-3 8-1 20 6 22 4 1 6-2 6-5 0-4 8-5 8-14 0-6-6-9-12-8-4 0-7 1-8 5z" fill="${P.red}"/><path d="M22 10c2 0 4 1 5 3" /><path d="M24 10c0-3 1-4 3-5"/>`,
  cucumber: `<rect x="5" y="17" width="38" height="14" rx="7" transform="rotate(-25 24 24)" fill="${P.green}"/><path d="M16 27h.01M24 22h.01M31 18h.01M27 28h.01"/>`,
  broccoli: `<circle cx="16" cy="19" r="8" fill="${P.green}"/><circle cx="30" cy="18" r="9" fill="${P.green}"/><circle cx="24" cy="14" r="7" fill="${P.green}"/><path d="M19 24l-2 17h14l-2-17z" fill="${P.cream}"/>`,
  mushroom: `<path d="M6 25c0-10 8-17 18-17s18 7 18 17z" fill="${P.brown}"/><path d="M19 25v10c0 3 2 5 5 5s5-2 5-5V25z" fill="${P.cream}"/><path d="M16 17h.01M26 14h.01M33 20h.01"/>`,
  avocado: `<path d="M24 5c-6 0-9 7-9 13 0 4-5 8-5 14 0 6 6 11 14 11s14-5 14-11c0-6-5-10-5-14 0-6-3-13-9-13z" fill="${P.green}"/><circle cx="24" cy="31" r="6" fill="${P.brown}"/>`,
  bread: `<path d="M9 22c-3-8 3-14 15-14s18 6 15 14v16c0 2-1 3-3 3H12c-2 0-3-1-3-3z" fill="${P.orange}"/><path d="M17 20v6M24 18v6M31 20v6"/>`,
  baguette: `<rect x="3" y="18" width="42" height="12" rx="6" transform="rotate(-30 24 24)" fill="${P.orange}"/><path d="M17 27l4-7M24 31l4-7M31 35l4-7" transform="translate(-8 -6)"/>`,
  croissant: `<path d="M4 31c1-10 8-18 20-18s19 8 20 18c-5 2-8 0-10-3-2 4-6 6-10 6s-8-2-10-6c-2 3-5 5-10 3z" fill="${P.orange}"/><path d="M17 15l3 14M31 15l-3 14M24 13v18"/>`,
  roll: `<ellipse cx="24" cy="27" rx="18" ry="13" fill="${P.orange}"/><path d="M14 22l4 4M22 19l4 4M30 22l4 4"/>`,
  milk: `<path d="M16 6h16l4 8v26c0 2-1 3-3 3H15c-2 0-3-1-3-3V14z" fill="${P.white}"/><path d="M12 14h24"/><path d="M12 24h24" stroke="${P.blue}" /><rect x="17" y="28" width="14" height="8" rx="2" fill="${P.blue}" stroke="none"/>`,
  cheese: `<path d="M5 30V18l38-8v20z" fill="${P.yellow}"/><path d="M5 30v8h38v-8" fill="${P.yellow}"/><circle cx="16" cy="25" r="2.5" fill="${P.orange}"/><circle cx="30" cy="20" r="2" fill="${P.orange}"/><circle cx="34" cy="31" r="2.5" fill="${P.orange}"/>`,
  egg: `<path d="M24 6c-8 0-14 12-14 21 0 8 6 14 14 14s14-6 14-14c0-9-6-21-14-21z" fill="${P.cream}"/><path d="M17 28c0 4 3 7 7 7"/>`,
  butter: `<path d="M5 24l10-9h28v14L33 38H5z" fill="${P.yellow}"/><path d="M5 24h28l10-9M33 24v14"/>`,
  yogurt: `<path d="M10 12h28l-3 28c0 2-1 3-3 3H16c-2 0-3-1-3-3z" fill="${P.white}"/><path d="M9 12h30M11 20h26" /><path d="M12 22h24l-1 8H13z" fill="${P.pink}" stroke="none"/>`,
  steak: `<path d="M8 22c0-8 8-14 18-14 9 0 14 6 14 13 0 10-9 19-20 19-7 0-12-6-12-18z" fill="${P.red}"/><circle cx="26" cy="22" r="6" fill="${P.pink}"/>`,
  drumstick: `<path d="M30 6c8 0 12 7 9 14-2 5-8 8-13 7l-7 7c-2-1-3-2-4-4l7-7c-1-5 1-10 5-13 1-2 2-4 3-4z" fill="${P.orange}"/><path d="M14 33l-4 4c-2-1-2-3 0-5zM18 37l-4 4c-2 0-3-2-1-4z" fill="${P.cream}"/>`,
  sausage: `<rect x="4" y="17" width="40" height="14" rx="7" transform="rotate(-20 24 24)" fill="${P.pink}"/><path d="M14 27l3-5M22 25l3-5M30 22l3-5" transform="translate(0 2)"/>`,
  fish: `<path d="M4 24c6-9 18-12 28-3l8-7v20l-8-7C22 36 10 33 4 24z" fill="${P.blue}"/><circle cx="14" cy="22" r="1.5" fill="currentColor" stroke="none"/><path d="M22 18c2 4 2 8 0 12"/>`,
  shrimp: `<path d="M36 10c-14-6-28 2-27 15 1 8 7 12 15 12l-3-4c-5 0-7-4-7-8 0-8 9-11 17-6z" fill="${P.orange}"/><path d="M28 14l-2 6M20 16l-2 6M36 10l6 2M36 10l5 5"/>`,
  bottle: `<path d="M20 4h8v8c0 3 5 5 5 11v17c0 2-1 4-3 4H18c-2 0-3-2-3-4V23c0-6 5-8 5-11z" fill="${P.gray}"/><path d="M15 26h18M15 34h18"/><rect x="19" y="3" width="10" height="4" rx="1" fill="${P.blue}"/>`,
  can: `<path d="M12 10c0-2 5-4 12-4s12 2 12 4v28c0 2-5 4-12 4s-12-2-12-4z" fill="${P.gray}"/><ellipse cx="24" cy="10" rx="12" ry="4"/><path d="M12 20h24M12 32h24" stroke="${P.red}"/>`,
  jar: `<rect x="12" y="6" width="24" height="7" rx="2" fill="${P.gray}"/><path d="M14 13c-3 2-4 4-4 8v17c0 3 2 5 5 5h18c3 0 5-2 5-5V21c0-4-1-6-4-8z" fill="${P.cream}"/><rect x="14" y="23" width="20" height="12" rx="2" fill="${P.white}"/>`,
  box: `<path d="M8 14l16-8 16 8v22l-16 8-16-8z" fill="${P.cream}"/><path d="M8 14l16 8 16-8M24 22v22"/>`,
  bag: `<path d="M10 12h28l3 28c0 2-1 3-3 3H10c-2 0-3-1-3-3z" fill="${P.cream}"/><path d="M17 12c0-4 3-7 7-7s7 3 7 7"/><path d="M10 24h28"/>`,
  pasta: `<path d="M5 26h38c0 9-8 16-19 16S5 35 5 26z" fill="${P.white}"/><path d="M12 24c0-6 4-9 6-14M20 24c0-6 4-9 6-14M28 24c0-6 4-9 6-14" stroke="${P.orange}" stroke-width="3"/>`,
  rice: `<path d="M5 24h38c0 10-8 17-19 17S5 34 5 24z" fill="${P.white}"/><path d="M10 24c0-8 6-13 14-13s14 5 14 13z" fill="${P.cream}"/><path d="M19 18h.01M26 16h.01M30 21h.01M22 21h.01"/>`,
  cookie: `<circle cx="24" cy="24" r="18" fill="${P.orange}"/><circle cx="17" cy="19" r="2.5" fill="${P.brown}"/><circle cx="30" cy="18" r="2.5" fill="${P.brown}"/><circle cx="19" cy="31" r="2.5" fill="${P.brown}"/><circle cx="31" cy="30" r="2.5" fill="${P.brown}"/>`,
  chocolate: `<rect x="8" y="6" width="32" height="36" rx="3" fill="${P.brown}"/><path d="M8 18h32M8 30h32M19 6v36M29 6v36"/>`,
  candy: `<circle cx="24" cy="24" r="9" fill="${P.pink}"/><path d="M15 24L5 17v14zM33 24l10-7v14z" fill="${P.red}"/>`,
  nut: `<path d="M24 5c-9 3-14 11-12 20 2 9 8 16 12 16s10-7 12-16c2-9-3-17-12-20z" fill="${P.brown}"/><path d="M24 5c-4 10-4 26 0 36"/>`,
  chips: `<path d="M10 8h28l-2 34H12z" fill="${P.yellow}"/><path d="M10 8c4 3 24 3 28 0"/><circle cx="24" cy="26" r="6" fill="${P.white}"/><path d="M21 26h6"/>`,
  coffee: `<path d="M8 18h26v12c0 7-5 12-13 12S8 37 8 30z" fill="${P.brown}"/><path d="M34 21h4c3 0 5 2 5 5s-2 5-5 5h-5"/><path d="M16 6c-2 3 2 5 0 8M24 6c-2 3 2 5 0 8"/>`,
  tea: `<path d="M8 20h26v10c0 6-5 11-13 11S8 36 8 30z" fill="${P.cream}"/><path d="M34 23h3c3 0 5 2 5 4s-2 4-5 4h-3"/><path d="M21 6v8" /><path d="M21 14l-4 5h8z" fill="${P.green}"/>`,
  water: `<path d="M24 5C15 17 10 23 10 30a14 14 0 0 0 28 0c0-7-5-13-14-25z" fill="${P.blue}"/><path d="M18 32c0 4 3 6 6 6" stroke="${P.white}"/>`,
  juice: `<path d="M12 12h24l-3 28c0 2-1 3-3 3H18c-2 0-3-1-3-3z" fill="${P.orange}"/><path d="M12 12h24"/><path d="M28 12l6-8"/><circle cx="14" cy="9" r="4" fill="${P.yellow}"/>`,
  wine: `<path d="M14 5h20c1 12 0 22-10 22S13 17 14 5z" fill="${P.red}"/><path d="M24 27v14M16 42h16"/><path d="M13 13h22"/>`,
  beer: `<path d="M10 12h22v26c0 2-1 4-3 4H13c-2 0-3-2-3-4z" fill="${P.yellow}"/><path d="M32 17h4c3 0 5 2 5 5v4c0 3-2 5-5 5h-4"/><path d="M10 12c0-5 6-6 8-3 2-3 8-3 9 0 3-2 5 1 5 3z" fill="${P.white}"/>`,
  ice: `<path d="M24 5v38M7 14l34 20M41 14L7 34M24 5l-4 4M24 5l4 4M24 43l-4-4M24 43l4-4" stroke="${P.blue}"/><circle cx="24" cy="24" r="4" fill="${P.white}"/>`,
  pizza: `<path d="M4 14c12-8 28-8 40 0L24 44z" fill="${P.yellow}"/><path d="M4 14c12-8 28-8 40 0" stroke-width="4" stroke="${P.orange}"/><circle cx="20" cy="22" r="3" fill="${P.red}"/><circle cx="29" cy="25" r="3" fill="${P.red}"/><circle cx="24" cy="33" r="3" fill="${P.red}"/>`,
  icecream: `<path d="M13 22h22L24 44z" fill="${P.orange}"/><path d="M11 22c-2-9 5-16 13-16s15 7 13 16z" fill="${P.pink}"/>`,
  soup: `<path d="M5 22h38c0 11-8 19-19 19S5 33 5 22z" fill="${P.orange}"/><path d="M14 16c-2-3 2-5 0-8M24 16c-2-3 2-5 0-8M34 16c-2-3 2-5 0-8"/>`,
  spice: `<rect x="14" y="5" width="20" height="8" rx="2" fill="${P.gray}"/><path d="M15 13h18l2 26c0 2-1 4-3 4H16c-2 0-3-2-3-4z" fill="${P.brown}"/><path d="M19 4v.01M24 4v.01M29 4v.01"/>`,
  sponge: `<rect x="7" y="14" width="34" height="22" rx="4" fill="${P.yellow}"/><path d="M7 28h34" stroke="${P.green}" stroke-width="5"/><path d="M15 20h.01M24 19h.01M33 21h.01"/>`,
  spray: `<path d="M14 20h14v22c0 1-1 2-2 2H16c-1 0-2-1-2-2z" fill="${P.blue}"/><path d="M16 20v-6h12v6"/><path d="M28 14h6l-2-4h-4M38 11h4M38 15h4M37 19l4 2"/>`,
  tissue: `<ellipse cx="24" cy="14" rx="14" ry="6" fill="${P.white}"/><path d="M10 14v22c0 3 6 6 14 6s14-3 14-6V14" fill="${P.white}"/><ellipse cx="24" cy="14" rx="5" ry="2"/>`,
  soap: `<rect x="17" y="22" width="14" height="20" rx="3" fill="${P.pink}"/><path d="M21 22v-8h10l4-4h5M21 14h-3"/>`,
  toothbrush: `<path d="M6 40L32 14" stroke-width="5" stroke="${P.blue}"/><path d="M6 40L32 14" stroke="currentColor" stroke-width="1" /><rect x="30" y="6" width="12" height="9" rx="2" transform="rotate(45 36 10)" fill="${P.white}"/>`,
  diaper: `<path d="M5 14h38v8c0 8-6 14-12 14l-7-6-7 6C11 36 5 30 5 22z" fill="${P.white}"/><path d="M5 14c8 4 30 4 38 0M12 18v4M36 18v4" stroke="${P.blue}"/>`,
  paw: `<ellipse cx="24" cy="32" rx="10" ry="8" fill="${P.brown}"/><ellipse cx="11" cy="22" rx="4" ry="5" fill="${P.brown}"/><ellipse cx="20" cy="13" rx="4" ry="5.5" fill="${P.brown}"/><ellipse cx="29" cy="13" rx="4" ry="5.5" fill="${P.brown}"/><ellipse cx="38" cy="22" rx="4" ry="5" fill="${P.brown}"/>`,
  bone: `<path d="M13 8a5 5 0 0 0-5 7 5 5 0 0 0 5 8l12 12a5 5 0 0 0 8 5 5 5 0 0 0 7-5 5 5 0 0 0-8-5L23 15a5 5 0 0 0-5-8z" fill="${P.cream}" transform="translate(0 -2)"/>`,
  flower: `<circle cx="24" cy="14" r="6" fill="${P.pink}"/><circle cx="34" cy="22" r="6" fill="${P.pink}"/><circle cx="14" cy="22" r="6" fill="${P.pink}"/><circle cx="30" cy="32" r="6" fill="${P.pink}"/><circle cx="18" cy="32" r="6" fill="${P.pink}"/><circle cx="24" cy="25" r="5" fill="${P.yellow}"/>`,
  basket: `<path d="M6 20h36l-4 22H10z" fill="${P.cream}"/><path d="M14 20l8-12M34 20l-8-12M17 27v9M24 27v9M31 27v9"/>`,
  trash: `<path d="M12 12h24l-2 30H14z" fill="${P.gray}"/><path d="M8 12h32M19 12V7h10v5M20 20v16M28 20v16"/>`,
  battery: `<rect x="8" y="14" width="30" height="20" rx="3" fill="${P.gray}"/><path d="M38 21h4v6h-4"/><path d="M15 20v8M21 20v8" stroke="${P.green}" stroke-width="3"/>`,
  bulb: `<path d="M24 5c-7 0-12 5-12 12 0 5 3 8 5 11v4h14v-4c2-3 5-6 5-11 0-7-5-12-12-12z" fill="${P.yellow}"/><path d="M18 36h12M20 41h8"/>`,
  pill: `<rect x="5" y="17" width="38" height="14" rx="7" transform="rotate(-35 24 24)" fill="${P.white}"/><path d="M24 24l-8-11" stroke-width="2"/>`,
  razor: `<path d="M8 14h24v8H8z" fill="${P.gray}"/><path d="M20 22v20M16 42h8" stroke="${P.blue}" stroke-width="4"/><path d="M12 14v-5h16v5"/>`,
  sugar: `<path d="M10 14h28l3 28H7z" fill="${P.white}"/><path d="M10 14l-2-6h32l-2 6"/><rect x="16" y="24" width="16" height="10" rx="2" fill="${P.blue}" stroke="none"/>`,
  honey: `<path d="M14 12h20c3 2 5 5 5 9v15c0 4-3 6-6 6H15c-3 0-6-2-6-6V21c0-4 2-7 5-9z" fill="${P.orange}"/><rect x="13" y="6" width="22" height="6" rx="2" fill="${P.brown}"/><path d="M16 24h16"/>`,
};

/**
 * Category icons. Most reuse a representative item composition; keys are
 * distinct so categories can be restyled independently.
 */
const categoryFrom: Record<string, string> = {
  produce: "apple",
  bakery: "bread",
  "dairy-eggs": "milk",
  "meat-fish": "steak",
  frozen: "ice",
  pantry: "jar",
  "sauces-spices": "spice",
  "breakfast-spreads": "honey",
  drinks: "juice",
  alcohol: "wine",
  snacks: "cookie",
  household: "spray",
  "personal-care": "soap",
  baby: "diaper",
  pets: "paw",
  other: "basket",
};

const all: Record<string, string> = {};
for (const key of Object.keys(item).sort()) all[key] = wrap(item[key] ?? "");
for (const key of Object.keys(categoryFrom).sort()) {
  all[`category-${key}`] = wrap(item[categoryFrom[key] ?? ""] ?? "");
}

export const icons: IconSet = Object.freeze(all);
