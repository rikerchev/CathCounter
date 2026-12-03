// v5.007 — how the inventory is shown in the drop-down lists of "Активна сесия":
//  - the order of every group (by name, latest added, by brand);
//  - which items are shown at all (a ticked item is shown, an unticked one is hidden).
// Kept on the device (localStorage), per browser; nothing here touches the database.
const KEY = "catchcount_tackle_prefs";

export const SORT_MODES = ["recent", "alpha", "brand"];
export const TACKLE_CATEGORIES = ["rod", "groundbait", "bait", "hook", "line", "feeder", "other"];

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    return {
      sort: raw && typeof raw.sort === "object" && raw.sort ? raw.sort : {},
      hidden: raw && typeof raw.hidden === "object" && raw.hidden ? raw.hidden : {},
    };
  } catch {
    return { sort: {}, hidden: {} };
  }
}

function write(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // storage blocked — the choice just lasts until the page is closed
  }
  try {
    window.dispatchEvent(new Event("catchcount:tackle-prefs"));
  } catch {
    // no window (tests)
  }
}

// scope: a category ("bait", "hook", ...) for the inventory, or "base" / "mine" for the other pages
export function getSort(scope, fallback = "recent") {
  const m = read().sort[scope];
  return m === "default" || SORT_MODES.includes(m) ? m : fallback;
}

export function setSort(scope, mode) {
  const p = read();
  p.sort[scope] = mode;
  write(p);
}

export function getHiddenSet() {
  return new Set(Object.keys(read().hidden));
}

// ids: array of item ids; hidden: true = hide in the session lists, false = show again
export function setHidden(ids, hidden) {
  const p = read();
  for (const id of ids) {
    if (hidden) p.hidden[id] = 1;
    else delete p.hidden[id];
  }
  write(p);
}

const cmp = (a, b) => String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base", numeric: true });

// accessors let the same sort serve Bait (name), UserInventory (item_name) and BaseItem (name)
export function sortItems(items, mode, acc = {}) {
  const name = acc.name || ((x) => x.name || x.item_name || "");
  const brand = acc.brand || ((x) => (x.brand ? String(x.brand).trim() : ""));
  const date = acc.date || ((x) => x.created_date || "");
  const list = [...items];
  if (mode === "alpha") {
    list.sort((a, b) => cmp(name(a), name(b)));
  } else if (mode === "brand") {
    // items with a brand first, grouped by brand; the ones without a brand follow, by name
    list.sort((a, b) => {
      const ba = brand(a);
      const bb = brand(b);
      if (!ba !== !bb) return ba ? -1 : 1;
      return cmp(ba, bb) || cmp(name(a), name(b));
    });
  } else if (mode === "recent") {
    list.sort((a, b) => String(date(b)).localeCompare(String(date(a))) || cmp(name(a), name(b)));
  }
  return list;
}

// The list the session screens get: hidden items removed, every group in its own order.
// The screens filter this list by category, so the order of the groups inside is kept.
export function applyTacklePrefs(all) {
  const prefs = read();
  const groups = new Map();
  for (const it of all || []) {
    if (prefs.hidden[it.id]) continue;
    const cat = it.category || "bait";
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(it);
  }
  const out = [];
  const known = new Set(TACKLE_CATEGORIES);
  for (const cat of [...TACKLE_CATEGORIES, ...[...groups.keys()].filter((c) => !known.has(c))]) {
    const g = groups.get(cat);
    if (!g) continue;
    const mode = prefs.sort[cat];
    out.push(...sortItems(g, SORT_MODES.includes(mode) ? mode : "recent"));
  }
  return out;
}
