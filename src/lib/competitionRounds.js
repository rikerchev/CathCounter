// v6.045 — team competitions in several rounds (маншове).
//
// Competition.team_config (JSON text, "" = not a team competition):
//   { "size": 3, "draw": "balanced_rotation", "teams": [ { "id": "t1", "name": "Отбор 1", "color": "#0891b2" }, ... ] }
// CompetitionRegistration.team_id = the id of the team of the participant (set by the organizer).
// CompetitionRegistration.round_draw (JSON text) = the place of the participant in EVERY round of a team competition:
//   [ { "sector": "A", "box": "3" }, { "sector": "B", "box": "5" }, ... ]
// (assigned_sector / assigned_box always hold the place of the FIRST round, so everything that was written before the
// teams - the live catch, the final table, the exports - keeps working with the first round.)

export const TEAM_COLORS = ["#0891b2", "#dc2626", "#16a34a", "#d97706", "#7c3aed", "#db2777", "#0d9488", "#4f46e5", "#65a30d", "#ea580c", "#0284c7", "#be123c"];
export const TEAM_DRAW = "balanced_rotation";
export const MIN_TEAM_SIZE = 2;
export const MAX_TEAM_SIZE = 20;

export function parseTeamConfig(json) {
  if (!json) return null;
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!raw || typeof raw !== "object") return null;
    const size = Math.round(Number(raw.size));
    if (!Number.isFinite(size) || size < MIN_TEAM_SIZE || size > MAX_TEAM_SIZE) return null;
    const teams = (Array.isArray(raw.teams) ? raw.teams : [])
      .filter((x) => x && x.id)
      .map((x, i) => ({ id: String(x.id), name: String(x.name || `${i + 1}`), color: String(x.color || TEAM_COLORS[i % TEAM_COLORS.length]) }));
    return { size, draw: TEAM_DRAW, teams, ...cleanRules(raw) };
  } catch {
    return null;
  }
}

// v7.042 — the conditions of the organizer for the random composition of the teams (ids of registrations):
//   together: [[id, id, ...], ...]  groups of ANY size (2 .. a team) that must be in one team
//   apart:    [[id, id, ...], ...]  groups of ANY size: no two of them in one team
function cleanRules(raw) {
  const groups = (g) => (Array.isArray(g) ? g : []).filter(Array.isArray).map((x) => [...new Set(x.map(String))]).filter((x) => x.length >= 2);
  return { together: groups(raw && raw.together), apart: groups(raw && raw.apart) };
}

// the conditions of a stored team_config, to be carried over when the config is written again (the form of the competition and
// the settings of a league round write only the size and the teams)
export function teamRulesOf(json) {
  const cfg = parseTeamConfig(json);
  return cfg ? { together: cfg.together, apart: cfg.apart } : { together: [], apart: [] };
}

export function stringifyTeamConfig(cfg) {
  if (!cfg) return "";
  const size = Math.round(Number(cfg.size));
  if (!Number.isFinite(size) || size < MIN_TEAM_SIZE || size > MAX_TEAM_SIZE) return "";
  const out = { size, draw: TEAM_DRAW, teams: (cfg.teams || []).map((x) => ({ id: x.id, name: x.name, color: x.color })) };
  const rules = cleanRules(cfg);
  if (rules.together.length) out.together = rules.together; // only when there are some: an old config stays byte for byte the same
  if (rules.apart.length) out.apart = rules.apart;
  return JSON.stringify(out);
}

export const isTeamComp = (comp) => !!comp && !!parseTeamConfig(comp.team_config);

export function parseRoundDraw(json) {
  if (!json) return [];
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!Array.isArray(raw)) return [];
    return raw.map((x) => (x && x.sector && x.box != null && x.box !== "" ? { sector: String(x.sector), box: String(x.box) } : null));
  } catch {
    return [];
  }
}

export function stringifyRoundDraw(list) {
  return JSON.stringify((list || []).map((x) => (x ? { sector: x.sector, box: x.box } : null)));
}

// the place of a participant in the round `roundIndex` (0-based): { sector, box } or null when he has none (not drawn).
// In a team competition the rounds after the first have their own places; everywhere else the place is the same.
export function placeOf(reg, roundIndex, comp) {
  if (!reg) return null;
  if (roundIndex > 0 && isTeamComp(comp)) {
    const p = parseRoundDraw(reg.round_draw)[roundIndex];
    return p || null;
  }
  return reg.assigned_sector && reg.assigned_box != null && reg.assigned_box !== "" ? { sector: String(reg.assigned_sector), box: String(reg.assigned_box) } : null;
}

export function teamOf(comp, reg) {
  const cfg = parseTeamConfig(comp && comp.team_config);
  if (!cfg || !reg || !reg.team_id) return null;
  return cfg.teams.find((x) => x.id === reg.team_id) || null;
}

export function newTeamId(teams) {
  const used = new Set((teams || []).map((x) => x.id));
  let i = (teams || []).length + 1;
  while (used.has(`t${i}`)) i++;
  return `t${i}`;
}
