import React, { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { hasRole, effectiveRoles, highestRole } from "@/lib/roles";
import { Waves, PlusCircle, Users, Medal, Settings2, CalendarCheck, ArrowLeft, Pencil, Landmark, ArrowRightLeft, Download, Loader2, ClipboardList, FileDown, Phone, Mail, Shuffle, Trash2, X, RotateCcw, Copy, Trophy, Scale, GripVertical, Upload, Image as ImageIcon, Send, Clock, Calendar as CalendarIcon, List as ListIcon, Map as MapIcon, Ticket } from "lucide-react";
import { maskEmail } from "@/lib/emailMask";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import { getMerchantBrochureLink } from "@/lib/referral";
import { downloadInviteBrochure, downloadInvitePoster } from "@/lib/brochure";
import BrochureContactDialog from "@/components/BrochureContactDialog";
import {
  parseSectorsConfig, stringifySectorsConfig, sectorsSignature, totalBoxes, allBoxes, drawBoxes, NOT_ENOUGH_BOXES,
} from "@/lib/competitionSectors";
import { boxLabelsFor, sectorGroupsFor, stringifyBoxLabels } from "@/lib/sectorLabels";
import ZoomableImage from "@/components/ZoomableImage";
import {
  parseCatchResults, stringifyCatchResults, totalCatchWeight, roundSectorPoints, rankByPenaltyAndWeight,
  normalizeScoring, parseRoundStatus, stringifyRoundStatus, // v7.050
} from "@/lib/competitionResults";
import {
  exportCompetitionResultsExcel, parseCompetitionResultsExcelFile, buildCompetitionResultsImport,
} from "@/lib/competitionExcel";
import { downloadStandingsImage, downloadParticipantsImage, downloadDrawResultsImage } from "@/lib/standingsImage";
import WaterBodyEditDialog from "@/components/WaterBodyEditDialog";
import BoxMapEditorDialog from "@/components/BoxMapEditorDialog";
import ReservationBoxMapEditor from "@/components/ReservationBoxMapEditor";
import ReservationChangesDialog, { CANCEL_CHOICE } from "@/components/ReservationChangesDialog";
import { parseBoxMap, isGeoMap, stringifyBoxMap, findPin, normLabel as normBoxLabel } from "@/lib/boxMap";
import * as RB from "@/lib/reservationBoxes";
import MerchantBanner from "@/components/MerchantBanner";
import PendingMerchantApprovals from "@/components/PendingMerchantApprovals";
import PendingApprovals from "@/components/PendingApprovals";
import { canDrawLots } from "@/lib/leagueOrganizer";
import { needsApproval } from "@/lib/roundApproval";
import { membersFromText, membersToText, parseMembers, isMemberOf } from "@/lib/memberList";
import SponsorBannersEditor from "@/components/SponsorBannersEditor";
import { SPONSOR_SECONDS_DEFAULT, sponsorFormOf, stringifySponsors } from "@/lib/sponsorBanners";
import DialogSaveBar from "@/components/DialogSaveBar";
import { CountryFilterSelect, MerchantSearchInput, MerchantRow, MerchantStatusBadge, matchesSearch, sortPendingFirst } from "@/components/MerchantList";
import { useBannerPreview } from "@/lib/bannerPreview";
import MerchantRegistrationsDialog from "@/components/MerchantRegistrationsDialog";
import { TimeField } from "@/components/CompetitionPanel";
import { parseRaceTimes, stringifyRaceTimes } from "@/lib/competitionLink";
import { COMP_KEYS } from "@/lib/competition";
import { competitionFinished } from "@/lib/competitionOver";
import PrepayEditor, { weekdayShort } from "@/components/PrepayEditor";
import CardsManager from "@/components/CardsManager";
import { parsePrepay, stringifyPrepay, emptyPrepay } from "@/lib/prepay";
import FrenchSectorWarning, { frenchWarningLines } from "@/components/FrenchSectorWarning";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import DatePicker from "@/components/DatePicker";
import TeamsDialog from "@/components/TeamsDialog";
import TeamPlaces from "@/components/TeamPlaces";
import TeamStandings from "@/components/TeamStandings";
import { isTeamComp, parseTeamConfig, stringifyTeamConfig, stringifyRoundDraw, teamRulesOf, MIN_TEAM_SIZE, MAX_TEAM_SIZE } from "@/lib/competitionRounds";
import { drawTeamRounds, ERR_FEW_TEAMS, ERR_MEMBERS, ERR_BOXES, ERR_UNASSIGNED } from "@/lib/teamDraw";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";

// v2.83 — fishing_type used to be a fixed enum (see below in the create/edit
// form, now a free-text Input); FISHING_TYPE_KEYS is only kept to translate
// OLD competitions that still hold one of these six values when they're
// opened for editing (see openEditCompForm), so the input shows "Фидер"
// instead of the raw internal key "feeder".
const FISHING_TYPE_KEYS = ["feeder", "float", "carp", "predator", "match", "other"];
function fishingTypeLabel(value, t) {
  if (!value) return "";
  return FISHING_TYPE_KEYS.includes(value) ? t("fishing." + value) : value;
}

// v2.84 — boxCount only drives how many label cells appear in the editor
// (see updateSectorRow); the actual per-box names/numbers live in `boxes`
// and are what gets saved (see stringifySectorsConfig).
const EMPTY_SECTOR_ROW = { name: "", boxCount: "", boxes: [], orig: [], pos: [] };

// v6.063 — the pins of the (real-map) box map of a water body; a picture map of the old kind has none
function geoPinsOf(boxMapJson) {
  const m = parseBoxMap(boxMapJson);
  return isGeoMap(m) ? m.pins : [];
}

// where the map in the dialog "Места" opens: the saved map, else the coordinates of the water, else Bulgaria
function startViewFor(wb) {
  const m = parseBoxMap(wb && wb.box_map);
  if (isGeoMap(m)) return { center: m.center, zoom: m.zoom };
  const lat = Number(wb && wb.latitude);
  const lng = Number(wb && wb.longitude);
  if (wb && wb.latitude != null && wb.longitude != null && Number.isFinite(lat) && Number.isFinite(lng)) return { center: { lat, lng }, zoom: 17 };
  return { center: { lat: 42.7, lng: 25.3 }, zoom: 7 };
}

// the sentence of an error code of save-reservation-period
function periodErrorText(err, t) {
  const code = err && err.data && err.data.error;
  const map = { invalid_dates: "wb.periodEndBeforeStart", need_one_box: "wb.needAtLeastOneBox", duplicate_labels: "rb.duplicate", target_taken: "rb.targetTaken" };
  return map[code] ? t(map[code]) : (err && err.message) || "";
}

function formatDate(d, lang) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString(lang === "bg" ? "bg-BG" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// v3.14 — SectorAvailability.date/end_date and SectorReservation.date are
// plain "YYYY-MM-DD" calendar dates with NO time component of their own
// (unlike Competition.date above, a real timestamp with a meaningful hour —
// e.g. the draw/start time) — they only say WHICH DAY a reservation period
// runs or a booking is for. `new Date("2026-09-21")` parses that as
// midnight UTC; formatDate's `hour`/`minute` options then rendered it in
// the BROWSER's local timezone (Europe/Sofia, UTC+2/+3), producing a bogus
// artifact time with no real meaning — e.g. "21.09.2026 г., 03:00" — that
// the water body owner mistook for an actual opening time. Fixed by never
// asking for hour/minute here; the water body's REAL operating hours are a
// separate free-text field (SectorAvailability.working_hours) shown
// alongside the date range instead — see its own card below.
function formatDateOnly(d, lang) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString(lang === "bg" ? "bg-BG" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// datetime-local inputs need "YYYY-MM-DDTHH:mm" in LOCAL time, not the ISO
// string (UTC, with seconds/millis) that Competition.date is stored as —
// used only when opening an existing competition for editing.
function toDatetimeLocal(isoString) {
  if (!isoString) return "";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// v3.14 — calendar-grid helpers for the "view by day" toggle on a
// multi-day SectorAvailability period (see AvailabilityCalendar below).
// Weeks start Monday (Bulgarian convention), matching a normal wall
// calendar rather than the US Sunday-first layout.
const WEEKDAY_LABELS_BG = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];

function isoDateOf(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Every {year, month} (month 0-indexed) the [startISO, endISO] range
// touches, so a period spanning several months (like the 21.09–01.11
// example that prompted this) renders one grid per month instead of one
// giant one.
function monthsBetween(startISO, endISO) {
  const start = new Date(`${startISO}T00:00:00`);
  const end = new Date(`${endISO}T00:00:00`);
  const out = [];
  let y = start.getFullYear();
  let m = start.getMonth();
  while (y < end.getFullYear() || (y === end.getFullYear() && m <= end.getMonth())) {
    out.push({ year: y, month: m });
    m += 1;
    if (m > 11) { m = 0; y += 1; }
  }
  return out;
}

// A flat array of 7*N Date objects (or null for the leading/trailing
// padding cells before day 1 / after the last day), grouped into full
// weeks so the grid always renders as complete rows.
function buildMonthGrid(year, month) {
  const startOffset = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(new Date(year, month, day));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

// v3.14 — the calendar view of a reservation period's own component: one
// small month grid per month the period spans, each day cell listing that
// day's active reservations (box + name, same info as the flat-list
// badges), so a long multi-day period (weeks/months, e.g. 21.09–01.11) can
// be scanned for which days are busy at a glance instead of hunting
// through one long undifferentiated list. Days outside the availability's
// own [date, end_date] range (padding from the month grid, or days before/
// after the period within its own months) are dimmed and never
// interactive — this is a read-only view, not a picker.
// v6.124 - "Fri, Sat, Sun + 2 dates" / "all days" for the card of a period
function prepaySummary(p, lang, t) {
  if (p.mode === "always") return t("pp.allDays");
  const days = [1, 2, 3, 4, 5, 6, 0].filter((n) => p.days.includes(n)).map((n) => weekdayShort(n, lang));
  const parts = [];
  if (days.length > 0) parts.push(days.join(", "));
  if (p.dates.length > 0) parts.push(t("pp.nDates").replace("{n}", String(p.dates.length)));
  return parts.join(" + ");
}

// v6.124 - the moment (ISO) as a short local date and time
function formatWhen(iso, lang) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(lang === "bg" ? "bg-BG" : lang || "en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function AvailabilityCalendar({ avail, reservations, t, lang }) {
  const startISO = avail.date;
  const endISO = avail.end_date || avail.date;
  const months = monthsBetween(startISO, endISO);
  return (
    <div className="space-y-3 mt-2">
      {months.map(({ year, month }) => {
        const cells = buildMonthGrid(year, month);
        const monthLabel = new Date(year, month, 1).toLocaleDateString(lang === "bg" ? "bg-BG" : "en-GB", { month: "long", year: "numeric" });
        return (
          <div key={`${year}-${month}`} className="rounded-lg border border-slate-200 dark:border-border overflow-hidden">
            <div className="bg-slate-100 dark:bg-accent px-2 py-1 text-xs font-medium text-slate-600 dark:text-foreground capitalize">
              {monthLabel}
            </div>
            <div className="grid grid-cols-7 text-[10px] text-slate-400 dark:text-muted-foreground border-b border-slate-100 dark:border-border">
              {WEEKDAY_LABELS_BG.map((w) => (
                <div key={w} className="text-center py-1">{w}</div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((d, i) => {
                if (!d) {
                  return <div key={i} className="min-h-[46px] border-t border-r border-slate-100 dark:border-border last:border-r-0" />;
                }
                const iso = isoDateOf(d);
                const inRange = iso >= startISO && iso <= endISO;
                const dayRes = inRange ? reservations.filter((r) => r.date === iso) : [];
                return (
                  <div
                    key={i}
                    className={`min-h-[46px] border-t border-r border-slate-100 dark:border-border last:border-r-0 p-1 ${inRange ? "" : "opacity-30"}`}
                  >
                    <div className="text-[10px] text-slate-400 dark:text-muted-foreground">{d.getDate()}</div>
                    {dayRes.length > 0 && (
                      <div className="space-y-0.5 mt-0.5">
                        {dayRes.map((r) => (
                          <div
                            key={r.id}
                            title={`${t("wb.sector")}.${r.sector_number} — ${r.reserved_by_name}${r.reserved_by_phone ? ` · ${r.reserved_by_phone}` : ""}${r.arrival_time ? ` · ${r.arrival_time}` : ""}`}
                            className="text-[9px] leading-tight px-1 py-0.5 rounded bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400 truncate"
                          >
                            {r.sector_number} {r.reserved_by_name}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const PAYMENT_STATUS_LABEL_KEYS = {
  pending: "wb.paymentStatusPending",
  paid: "wb.paymentStatusPaid",
  transferred: "wb.paymentStatusTransferred",
};

// v3.14 — was defined INSIDE the participants dialog's own render function
// (a fresh `const ParticipantRow = ({ r }) => {...}` on every single
// render), which is exactly the mistake it looks like: a component's
// IDENTITY, not just its props, decides whether React updates its existing
// DOM or tears it down and rebuilds it from scratch, and a brand-new
// function is a brand-new identity every time — even though every
// `<ParticipantRow key={r.id} .../>` element still had the same key. So
// every keystroke in a weight input (updateResultDraft -> setResultsDraft
// -> the whole dialog re-renders -> a new ParticipantRow function exists)
// made React discard and recreate EVERY participant row's entire DOM
// subtree, not just the one being edited — destroying the focused <Input>
// mid-typing and resetting the dialog's scroll position back to the top on
// every single result entered. That's exactly the site owner's report:
// losing your place in a 28-participant list after every weigh-in, and
// mistyping as a result. Lifted out to a stable, module-level component
// fixes both: React now just diffs props against the SAME existing DOM
// node, so focus and scroll position are left alone.
function ParticipantRow({
  r, seqById, rankedMap, roundPointsMatrix, roundsCount, resultsDraft, updateResultDraft,
  scaleDraft, updateScaleDraft, statusDraft, updateStatusDraft, openEditReg, t, comp,
}) {
  const draftResults = resultsDraft[r.id] || Array.from({ length: roundsCount }, () => "");
  // v3.69 — "Кантарни риби" (scaleDraft), a parallel per-round draft next to
  // the pre-existing "Улов" one (resultsDraft) — see
  // src/lib/competitionResults.js's combinedResults() for why the two are
  // summed for scoring/total, never one in place of the other.
  const draftScale = scaleDraft[r.id] || Array.from({ length: roundsCount }, () => "");
  const combined = draftResults.map((v, i) => {
    const catchW = v === "" ? null : Number(v);
    const scaleW = draftScale[i] === "" ? null : Number(draftScale[i]);
    if ((statusDraft[r.id] || [])[i]) return null; // v7.050 - a round that was not fished / was disqualified has no weight
    return catchW == null && scaleW == null ? null : (catchW || 0) + (scaleW || 0);
  });
  const total = totalCatchWeight(combined);
  const ranked = rankedMap.get(r.id);
  const roundPoints = roundPointsMatrix.map((m) => m.get(r.id));
  return (
    <div className="rounded-xl bg-slate-50 dark:bg-accent p-3 space-y-1">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-slate-800 dark:text-foreground">
          <span className="text-slate-400 dark:text-muted-foreground font-normal">#{seqById.get(r.id)}</span> {r.participant_name}
        </p>
        <Button variant="ghost" size="icon" onClick={() => openEditReg(r)} className="w-7 h-7 shrink-0 -mt-1 -mr-1 text-slate-400 hover:text-cyan-600">
          <Pencil className="w-3.5 h-3.5" />
        </Button>
      </div>
      {/* v3.09 — the whole point of this release: a weight input per round,
          right here on the participant's own row, so recording a weigh-in
          no longer needs the pencil button/a separate dialog at all.
          Purely local (resultsDraft) until "Запази" in the dialog's own
          footer below — see saveParticipantsResults. */}
      <div className="flex items-center gap-1.5 flex-wrap pt-0.5 pb-0.5">
        {draftResults.map((w, i) => (
          <div key={i} className="flex items-center gap-1 flex-wrap">
            {roundsCount > 1 && (
              <span className="text-[10px] text-slate-400 dark:text-muted-foreground shrink-0">{t("wb.roundLabel")} {i + 1}</span>
            )}
            {/* v3.69 — "Кантарни риби" (weighed on the scale and released
                right away) and "Улов" (from the keep-net) are now tracked as
                two separate numbers per round, summed only for the total/
                scoring shown below — see combinedResults(). */}
            <Input
              type="number"
              step="any"
              min="0"
              inputMode="decimal"
              placeholder={t("wb.scaleCatchLabel")}
              title={t("wb.scaleCatchLabel")}
              value={draftScale[i] ?? ""}
              onChange={(e) => updateScaleDraft(r.id, i, e.target.value)}
              className="h-8 w-[86px] text-xs px-2"
            />
            <Input
              type="number"
              step="any"
              min="0"
              inputMode="decimal"
              placeholder={t("wb.keepnetCatchLabel")}
              title={t("wb.keepnetCatchLabel")}
              value={w}
              onChange={(e) => updateResultDraft(r.id, i, e.target.value)}
              className="h-8 w-[86px] text-xs px-2"
            />
            {/* v7.050 — the status of the participant in this round: fished / did not start / disqualified (see competitionResults.js) */}
            <select
              value={(statusDraft[r.id] || [])[i] || ""}
              onChange={(e) => updateStatusDraft(r.id, i, e.target.value)}
              aria-label={t("rs.label")}
              title={t("rs.label")}
              data-testid={`round-status-${r.id}-${i}`}
              className={`h-8 text-xs px-1 rounded-md border bg-background ${(statusDraft[r.id] || [])[i] ? "border-red-300 text-red-700 dark:text-red-400" : "border-input text-slate-600 dark:text-muted-foreground"}`}
            >
              <option value="">{t("rs.fished")}</option>
              <option value="dns">{t("rs.dns")}</option>
              <option value="dsq">{t("rs.dsq")}</option>
            </select>
          </div>
        ))}
      </div>
      {r.registered_by_email && (
        <p className="text-xs text-slate-500 dark:text-muted-foreground flex items-center gap-1">
          {/* v3.03 — masked (see src/lib/emailMask.js): the organizer can
              still tell registrations apart by account without seeing
              another user's full email — the "Съобщение до участниците"/
              CSV-export flows below reach the real address server-side. */}
          <Mail className="w-3 h-3 shrink-0" /> {t("wb.registeredByAccount")}: {maskEmail(r.registered_by_email)}
        </p>
      )}
      {/* v2.90 — set only by the organizer's "assign to user" action
          (reassignParticipant) — the account that now actually owns this
          registration, when it differs from whoever originally submitted
          it above. */}
      {r.assigned_user_email && (
        <p className="text-xs text-cyan-700 dark:text-cyan-400 flex items-center gap-1 font-medium">
          <ArrowRightLeft className="w-3 h-3 shrink-0" /> {t("wb.assignedToAccount")}: {maskEmail(r.assigned_user_email)}
        </p>
      )}
      {r.participant_phone && (
        <p className="text-xs text-slate-500 dark:text-muted-foreground flex items-center gap-1">
          <Phone className="w-3 h-3 shrink-0" /> {r.participant_phone}
        </p>
      )}
      <div className="flex items-center gap-2 flex-wrap pt-0.5">
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-accent text-slate-600 dark:text-muted-foreground">
          {t(PAYMENT_STATUS_LABEL_KEYS[r.payment_status] || "wb.paymentStatusPending")}
        </span>
        {/* v2.83 — set once the organizer runs "Тегли жребий" below.
            v3.69 — box_manual (set via xlsx import instead of the system
            draw) is marked with a trailing " *", per the site owner's own
            request, so a manually-entered placement is never mistaken for
            a system-drawn one. */}
        {r.assigned_box != null && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400">
            {t("wb.competitionSector")} {r.assigned_sector} — {t("wb.assignedBox")} {r.assigned_box}{r.box_manual ? " *" : ""}
          </span>
        )}
        {total > 0 && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
            {t("wb.totalWeight")}: {total} {t("wb.kg")}
          </span>
        )}
        {/* v2.89 — overall standing (penalty points first, total weight as
            tie-break — see rankByPenaltyAndWeight), shown only once this
            participant has at least one scored round. */}
        {ranked && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400">
            {t("comp.standings")} #{ranked.rank} · {ranked.penalty} {t("comp.pointsUnit")}
          </span>
        )}
      </div>
      <TeamPlaces reg={r} comp={comp} />
      {/* v2.89 — per-round placing within the participant's own sector (see
          roundSectorPoints); a round with no points yet (not weighed in yet
          for anyone in the sector, or no box assigned) simply isn't shown
          for that round. */}
      {roundsCount > 1 && roundPoints.some((p) => typeof p === "number") && (
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
          {roundPoints.map((p, i) => typeof p === "number" && (
            <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-violet-50 text-violet-600 dark:bg-violet-900/20 dark:text-violet-400">
              {t("wb.roundLabel")} {i + 1}: {p} {t("comp.pointsUnit")}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function WaterBodyManagement() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const [waterBodies, setWaterBodies] = useState([]);
  const [competitions, setCompetitions] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  // v6.092 - the leagues (read once): who draws the lots of a round of a league
  const [leaguesList, setLeaguesList] = useState([]);
  useEffect(() => {
    let alive = true;
    base44.entities.League.list("-created_date", 200).then((l) => { if (alive) setLeaguesList(l || []); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const [loading, setLoading] = useState(true);
  const [showCompForm, setShowCompForm] = useState(false);
  const [compFor, setCompFor] = useState(null);
  // v2.83 — null = creating a new competition (compFor says for which water
  // body); an object = editing that existing competition instead.
  const [compEditing, setCompEditing] = useState(null);
  // v6.008 — the times of the race (the timers of the participants) have a button of their own: saving them
  // changes ONLY Competition.race_times, so a draw that was already made is never touched
  const [timersFor, setTimersFor] = useState(null);
  const [timersForm, setTimersForm] = useState({ settle: "", heavy: "", start: "", end: "" });
  const [timersSaving, setTimersSaving] = useState(false);
  const [compForm, setCompForm] = useState({
    title: "", fishing_type: "", max_participants: "20", max_reserves: "5",
    conditions: "", prize_fund: "", fee: "", date: "", registration_deadline: "",
    sectors: [EMPTY_SECTOR_ROW], rounds_count: "1", notify_users: false,
    visible_all: true, live_all: false, fips_device: false, scoring_system: "classic", team_mode: false, team_size: "3", approval_mode: "", member_text: "", sponsors: { seconds: SPONSOR_SECONDS_DEFAULT, items: [] },
    race_times: { settle: "", heavy: "", start: "", end: "" },
  });
  // v2.83 — editing one participant's name/phone/slot/payment status from
  // the organizer's participant list (see participantsFor below).
  // v3.09 — catch_results moved out of this dialog entirely, into inline
  // per-row inputs on the participants list itself (see resultsDraft) — this
  // form is name/phone/slot/payment status only now.
  const [editingReg, setEditingReg] = useState(null);
  const [regEditForm, setRegEditForm] = useState({
    participant_name: "", participant_phone: "", slot_type: "main", payment_status: "pending",
    assigned_sector: "", assigned_box: "",
  });
  // v3.85 — tracks whether the organizer actually touched the new manual
  // sector/box selects below (openEditReg resets it to false). saveRegEdit
  // only sends assigned_sector/assigned_box/box_manual when this is true —
  // otherwise just opening the dialog to fix e.g. the phone number and
  // saving would silently re-stamp an existing, system-drawn placement as
  // "manual" even though nothing about it was touched.
  const [regBoxTouched, setRegBoxTouched] = useState(false);
  // v2.90 — "assign this registration to a real system account" (see
  // reassignParticipant below): a single draft email input + busy flag,
  // reset whenever a different participant is opened for editing (openEditReg).
  const [reassignEmail, setReassignEmail] = useState("");
  const [reassigning, setReassigning] = useState(false);
  // v3.03 — "message everyone registered for this competition" (see
  // sendParticipantsMessage below): the competition the dialog is currently
  // open for, the organizer's free-text message, and a busy flag.
  const [messagingFor, setMessagingFor] = useState(null);
  const [messageText, setMessageText] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  // v2.87 — competition whose standings dialog is open. v2.89 — ranked by
  // penalty points first, total catch weight only as the tie-break — see
  // rankByPenaltyAndWeight. v2.92 — generatingImage backs the "Изтегли
  // като снимка" button (src/lib/standingsImage.js draws its own canvas
  // now, no DOM screenshot involved).
  const [standingsFor, setStandingsFor] = useState(null);
  const [teamsFor, setTeamsFor] = useState(null); // v6.045 — the team competition whose teams are being composed
  const [generatingImage, setGeneratingImage] = useState(false);
  // v2.94 — separate busy flag for the "Списък участници" button (next to
  // "Класиране" in the participants dialog footer): its own
  // downloadParticipantsImage call, kept independent of generatingImage so
  // clicking one button never shows the other's spinner.
  const [generatingParticipantsImage, setGeneratingParticipantsImage] = useState(false);
  // v3.07 — separate busy flag for the new "Изтегли жребий (снимка)" button
  // (participants dialog footer, shown once a draw has happened) — its own
  // downloadDrawResultsImage call, same independent-spinner reasoning as
  // generatingParticipantsImage above.
  const [generatingDrawResultsImage, setGeneratingDrawResultsImage] = useState(false);
  // v2.94 — "assign an owner to a water body the admin created/still owns"
  // (see reassignWaterBodyOwner below) — same email-draft + busy-id pattern
  // as AdminTraders.jsx's own reassignOwner, now also reachable from here
  // (admin-only) since this is where admin already manages every water body
  // day to day (v2.78), not just from the separate "Търговци" screen.
  const [reassignOwnerEmail, setReassignOwnerEmail] = useState({});
  const [reassigningOwnerId, setReassigningOwnerId] = useState("");
  const [sectorAvail, setSectorAvail] = useState([]);
  const [sectorRes, setSectorRes] = useState([]);
  // v3.14 — busy-id for deleteSectorAvailability below, same pattern as
  // deletingCompId. calendarView toggles the list/calendar display per
  // availability id (keyed by SectorAvailability.id, default = list).
  const [deletingAvailId, setDeletingAvailId] = useState("");
  const [calendarView, setCalendarView] = useState({});
  // v3.143 — past reservation periods are hidden by default; setting a
  // From/To range here shows every period overlapping it (past included).
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [showSectorForm, setShowSectorForm] = useState(false);
  const [sectorFor, setSectorFor] = useState(null);
  // v3.142 — editing an already declared reservation period (the same dialog
  // as declaring one; null = a new period) and a made reservation (the water
  // body owner can correct name/phone/arrival, day and box).
  const [editingAvail, setEditingAvail] = useState(null);
  const [editRes, setEditRes] = useState(null); // { r: reservation, a: its period }
  const [editResForm, setEditResForm] = useState({ name: "", phone: "", arrival: "", date: "", box: "" });
  const [savingRes, setSavingRes] = useState(false);
  // v3.04 — was a flat box count + flat label list; now the same named
  // {name, boxCount, boxes} sector-row shape the competition form already
  // uses (see EMPTY_SECTOR_ROW/compForm.sectors above), so a water body's
  // general reservation places can also be grouped into named sectors, not
  // just one flat list of boxes.
  const [sectorForm, setSectorForm] = useState({ date: "", end_date: "", fee_per_person: "", working_hours: "", prepay: emptyPrepay(), sectors: [EMPTY_SECTOR_ROW] });
  // v2.96 — scheme/layout reference photo, uploaded from the same sector
  // declaration dialog but saved straight onto the WaterBody itself (see
  // uploadSchemeImage below and the column comment in
  // server/schema/entities.generated.ts) rather than onto the
  // SectorAvailability row, since a water body's physical layout doesn't
  // change between different reservation-date declarations.
  const [uploadingSchemeImage, setUploadingSchemeImage] = useState(false);
  const [editWb, setEditWb] = useState(null);
  // v6.001 — the water body whose map of the boxes is being edited
  const [boxMapFor, setBoxMapFor] = useState(null);
  const [cardsFor, setCardsFor] = useState(null); // v6.125 - the water whose subscription cards are managed
  // v6.063 — the map of the boxes inside the dialog "Места": where it opens, the view to save, the reservations that need a decision
  const [mapView, setMapView] = useState(null);
  const [mapKey, setMapKey] = useState(0);
  const [mapOldScheme, setMapOldScheme] = useState(false);
  const mapViewRef = useRef(null);
  const [pendingSave, setPendingSave] = useState(null);
  const [resolveChoices, setResolveChoices] = useState({});
  const [savingPeriod, setSavingPeriod] = useState(false);
  const [showEditForm, setShowEditForm] = useState(false);
  const [downloadingId, setDownloadingId] = useState("");
  // v3.21 — the water body pending a brochure download, while
  // BrochureContactDialog is open asking for an optional contact line.
  const [brochureTarget, setBrochureTarget] = useState(null);
  // v3.51 — the water body whose QR/brochure registrations list is open.
  const [registrationsTarget, setRegistrationsTarget] = useState(null);
  // v3.53 — { [waterBodyId]: count } for the "Регистрации (N)" badge on
  // each card's button. See the same feature/naming in TraderVenues.jsx —
  // named merchantRegCounts here (not `registrations`) because that name
  // is already taken by the competition-registrations list above.
  const [merchantRegCounts, setMerchantRegCounts] = useState({});
  // v3.54 — permanent delete (see deleteWaterBody below), separate from
  // toggling status/approval — there was previously no way to actually
  // remove a water body at all from this page.
  const [deletingWbId, setDeletingWbId] = useState("");
  // v3.25 — same BrochureContactDialog reuse, this time in front of the
  // "Списък участници" / "Изтегли жребий (снимка)" image exports (both
  // embed the water body's real brochure at the bottom — see
  // standingsImage.js's renderRowsPage — so the same optional contact line
  // applies). Holds the competition pending each export while its dialog is
  // open; null when neither is open.
  const [participantsImageTarget, setParticipantsImageTarget] = useState(null);
  const [drawResultsImageTarget, setDrawResultsImageTarget] = useState(null);
  // v2.91 — "delete a closed competition" (see deleteClosedCompetition).
  const [deletingCompId, setDeletingCompId] = useState("");
  // v2.80 — participant list + CSV export for a competition, per the
  // organizer's request: see participantsFor/regsFor/exportRegistrations.
  const [participantsFor, setParticipantsFor] = useState(null);
  // v2.94 — manual drag-and-drop reordering of the participants list (see
  // startParticipantsReorder/finishParticipantsReorder/onParticipantsDragEnd
  // below), same on/off-switch-IS-the-save-action pattern as AdminSetup.jsx's
  // menu reorder (v2.88). orderDraft holds registration IDs in draft order
  // while the switch is on; reset to null/false whenever the participants
  // dialog is opened for a (possibly different) competition or closed, so a
  // stale draft never leaks between competitions.
  const [reorderParticipants, setReorderParticipants] = useState(false);
  const [participantsOrderDraft, setParticipantsOrderDraft] = useState(null);
  const [savingParticipantsOrder, setSavingParticipantsOrder] = useState(false);
  // v3.09 — inline catch-results entry, right in the participants dialog:
  // one weight-per-round draft, keyed by registration id, seeded from
  // whatever's already saved whenever the dialog opens (openParticipants)
  // and edited in place by each ParticipantRow's own inputs
  // (updateResultDraft) — no separate per-participant dialog needed just to
  // record a weigh-in anymore. Nothing here touches the server until the
  // organizer presses "Запази" (saveParticipantsResults); "Отказ" just
  // discards the draft, same as closing without saving. Also the reason the
  // participants dialog itself no longer closes on an outside click/Escape
  // (see its DialogContent props below) — losing an afternoon's worth of
  // typed-in weights to a stray click was exactly the failure mode this
  // whole feature exists to prevent.
  const [resultsDraft, setResultsDraft] = useState({});
  // v3.69 — "Кантарни риби" per-round draft, parallel to resultsDraft above
  // ("Улов") — same seeding/save/reset lifecycle, just a second field. See
  // updateScaleDraft/openParticipants/saveParticipantsResults.
  const [scaleDraft, setScaleDraft] = useState({});
  // v7.050 — the status of every participant in every round ("" fished / "dns" did not start / "dsq" disqualified), same lifecycle as the weights
  const [statusDraft, setStatusDraft] = useState({});
  const [importingResults, setImportingResults] = useState(false);
  const resultsFileInputRef = useRef(null);
  const [savingResults, setSavingResults] = useState(false);

  // v2.77 scoped this to the signed-in merchant's own water bodies only.
  // v2.78 — reverted that for admin accounts specifically: rkerchev@gmail.com
  // (and any admin) should be able to see and edit every merchant's objects
  // straight from "Одобрени търговци" too, not only from the dedicated
  // "Търговци" admin screen (AdminTraders.jsx) — that screen still owns
  // approval/rejection, bonus ad-time and reassigning the owner, but a plain
  // admin account is never blocked from this page anymore either.
  const isAdmin = hasRole(user, "admin");
  const [searchParams] = useSearchParams();
  const [wbSearch, setWbSearch] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [selectedWbId, setSelectedWbId] = useState(searchParams.get("open") || "");
  // v4.027 — the selected merchant's banner replaces the normal top banner
  // (hook kept above every early return).
  useBannerPreview("water_body", waterBodies.find((w) => w.id === selectedWbId) || null);
  const load = useCallback(async () => {
    if (!user) return;
    try {
      const allWb = await base44.entities.WaterBody.list();
      const mine = isAdmin ? (allWb || []) : (allWb || []).filter((w) => w.created_by_id === user.id);
      setWaterBodies(mine);

      const allComps = await base44.entities.Competition.list("-date", 200);
      const mineCompIds = {};
      mine.forEach((w) => { mineCompIds[w.id] = true; });
      setCompetitions((allComps || []).filter((c) => mineCompIds[c.water_body_id]));

      const allRegs = await base44.entities.CompetitionRegistration.list();
      setRegistrations(allRegs || []);

      const allSectAvail = await base44.entities.SectorAvailability.list("-date", 200);
      setSectorAvail(allSectAvail || []);

      const allSectRes = await base44.entities.SectorReservation.list();
      setSectorRes((allSectRes || []).filter((r) => r.status === "active"));
    } catch (e) {
      toast({ title: t("wb.errorLoading"), description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast, user, t, isAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  // v3.53 — one batch call for every visible water body's registration
  // count, instead of one /stats round trip per row. See the identical
  // pattern (and the server/API comment it points to) in TraderVenues.jsx.
  // Best-effort: a failure here must never block the water bodies list
  // itself from rendering — the buttons just show without a count.
  useEffect(() => {
    if (waterBodies.length === 0) return;
    base44.merchantReferrals
      .counts(waterBodies.map((w) => ({ type: "water_body", id: w.id })))
      .then((data) => {
        const byId = {};
        for (const [key, count] of Object.entries(data || {})) {
          const i = key.indexOf(":");
          byId[key.slice(i + 1)] = count;
        }
        setMerchantRegCounts(byId);
      })
      .catch(() => {});
  }, [waterBodies]);

  function openCompForm(wb) {
    setCompFor(wb);
    setCompEditing(null);
    setCompForm({
      title: "", fishing_type: "", max_participants: "20", max_reserves: "5",
      conditions: "", prize_fund: "", fee: "", date: "", registration_deadline: "",
      sectors: [EMPTY_SECTOR_ROW], rounds_count: "1", notify_users: false,
      visible_all: true, live_all: false, fips_device: false, scoring_system: "classic", team_mode: false, team_size: "3", approval_mode: "", member_text: "", sponsors: { seconds: SPONSOR_SECONDS_DEFAULT, items: [] },
    race_times: { settle: "", heavy: "", start: "", end: "" },
    });
    setShowCompForm(true);
  }

  // v2.83 — edit an existing competition (title, fishing type, capacity,
  // fee, dates, conditions, and its sectors/boxes config). Same dialog as
  // create, just prefilled and routed to update() on submit.
  function openTimersForm(comp) {
    setTimersForm({ settle: "", heavy: "", start: "", end: "", ...(parseRaceTimes(comp.race_times) || {}) });
    setTimersFor(comp);
  }

  async function saveTimers(e) {
    e.preventDefault();
    if (!timersFor) return;
    setTimersSaving(true);
    try {
      await base44.entities.Competition.update(timersFor.id, { race_times: stringifyRaceTimes(timersForm) });
      toast({ title: t("ct.saved") });
      setTimersFor(null);
      await load();
    } catch (err) {
      toast({ title: t("wb.errorSaving"), description: err.message, variant: "destructive" });
    } finally {
      setTimersSaving(false);
    }
  }

  function openEditCompForm(comp) {
    setCompFor(null);
    setCompEditing(comp);
    // parseSectorsConfig returns {name, boxes} only — boxCount is a
    // form-only convenience field, so it's derived here from boxes.length
    // for display (see updateSectorRow for how it's kept in sync afterward).
    const parsed = parseSectorsConfig(comp.sectors_config).map((s) => ({ ...s, boxCount: String(s.boxes.length) }));
    setCompForm({
      title: comp.title || "",
      fishing_type: fishingTypeLabel(comp.fishing_type, t),
      max_participants: String(comp.max_participants ?? "20"),
      max_reserves: String(comp.max_reserves ?? "5"),
      conditions: comp.conditions || "",
      prize_fund: comp.prize_fund || "",
      fee: comp.fee ? String(comp.fee) : "",
      date: toDatetimeLocal(comp.date),
      registration_deadline: toDatetimeLocal(comp.registration_deadline),
      sectors: parsed.length > 0 ? parsed : [EMPTY_SECTOR_ROW],
      rounds_count: String(comp.rounds_count || 1),
      visible_all: comp.visible_all !== false,
      live_all: comp.live_all === true,
      fips_device: comp.fips_device === true, // v7.051
      scoring_system: normalizeScoring(comp.scoring_system),
      team_mode: !!parseTeamConfig(comp.team_config), team_size: String(parseTeamConfig(comp.team_config)?.size || 3),
      race_times: { settle: "", heavy: "", start: "", end: "", ...(parseRaceTimes(comp.race_times) || {}) },
      approval_mode: comp.approval_mode === "manual" ? "manual" : "", member_text: membersToText(comp.member_list), sponsors: sponsorFormOf(comp.sponsor_banners),
    });
    setShowCompForm(true);
  }

  // v2.85 — clone an existing competition as the starting point for a new
  // one, mainly so its sectors/boxes config doesn't have to be retyped by
  // hand. Opens the same dialog in CREATE mode (compEditing stays null, so
  // saveCompetition makes a brand-new row) prefilled from `comp` — except
  // the date/deadline, left blank on purpose: the date input is required,
  // so the organizer has to consciously pick a new date rather than risk
  // accidentally duplicating the source competition's own date. Participants
  // and any existing draw are naturally NOT copied, since this creates a
  // fresh competition with no registrations of its own.
  function openCloneCompForm(wb, comp) {
    setCompFor(wb);
    setCompEditing(null);
    const parsed = parseSectorsConfig(comp.sectors_config).map((s) => ({ ...s, boxCount: String(s.boxes.length) }));
    setCompForm({
      title: comp.title || "",
      fishing_type: fishingTypeLabel(comp.fishing_type, t),
      max_participants: String(comp.max_participants ?? "20"),
      max_reserves: String(comp.max_reserves ?? "5"),
      conditions: comp.conditions || "",
      prize_fund: comp.prize_fund || "",
      fee: comp.fee ? String(comp.fee) : "",
      date: "",
      registration_deadline: "",
      sectors: parsed.length > 0 ? parsed : [EMPTY_SECTOR_ROW],
      rounds_count: String(comp.rounds_count || 1),
      visible_all: comp.visible_all !== false,
      live_all: comp.live_all === true,
      fips_device: comp.fips_device === true, // v7.051
      scoring_system: normalizeScoring(comp.scoring_system),
      team_mode: !!parseTeamConfig(comp.team_config), team_size: String(parseTeamConfig(comp.team_config)?.size || 3),
      race_times: { settle: "", heavy: "", start: "", end: "", ...(parseRaceTimes(comp.race_times) || {}) },
      approval_mode: comp.approval_mode === "manual" ? "manual" : "", member_text: membersToText(comp.member_list), sponsors: (() => { const f = sponsorFormOf(comp.sponsor_banners); return isAdmin ? f : { ...f, items: f.items.map((x) => ({ ...x, status: "pending" })) }; })() /* v7.049 — a copy made by an organizer waits for the approval again (the server does the same) */,
    });
    setShowCompForm(true);
  }

  function addSectorRow() {
    setCompForm((f) => ({ ...f, sectors: [...f.sectors, EMPTY_SECTOR_ROW] }));
  }

  // v2.84 — changing boxCount resizes `boxes` to match: growing appends
  // default labels ("1", "2", ...) for the new slots, shrinking just
  // truncates (any custom labels already typed into the kept slots are left
  // alone). boxCount itself is kept only as the input's own display value —
  // stringifySectorsConfig never looks at it, only at `boxes`.
  function updateSectorRow(index, field, value) {
    setCompForm((f) => {
      const sectors = f.sectors.slice();
      if (field === "boxCount") {
        const n = Math.max(0, Number(value) || 0);
        const oldBoxes = sectors[index].boxes || [];
        const boxes = oldBoxes.slice(0, n);
        for (let i = boxes.length; i < n; i++) boxes.push(String(i + 1));
        sectors[index] = { ...sectors[index], boxCount: value, boxes };
      } else {
        sectors[index] = { ...sectors[index], [field]: value };
      }
      return { ...f, sectors };
    });
  }

  // v2.84 — edits one individual box's own label within a sector, e.g.
  // renaming the auto-generated "3" to "VIP-1" or leaving gaps.
  function updateBoxLabel(sectorIndex, boxIndex, value) {
    setCompForm((f) => {
      const sectors = f.sectors.slice();
      const boxes = (sectors[sectorIndex].boxes || []).slice();
      boxes[boxIndex] = value;
      sectors[sectorIndex] = { ...sectors[sectorIndex], boxes };
      return { ...f, sectors };
    });
  }

  function removeSectorRow(index) {
    setCompForm((f) => ({ ...f, sectors: f.sectors.filter((_, i) => i !== index) }));
  }

  function openEditForm(wb) {
    setEditWb(wb);
    setShowEditForm(true);
  }

  // v2.69 — printable brochure whose QR identifies this water body directly
  // (see src/lib/brochure.js / server/routes/merchantReferrals.ts).
  // v3.21 — now takes the free-text contact line collected by
  // BrochureContactDialog (may be empty — entirely optional).
  // v3.22 — `filename` has no extension anymore; downloadInviteBrochure
  // appends the right one for `format` (PDF/JPG/PNG, picked in the dialog).
  // v3.84 — `kind` ("brochure" | "poster", from BrochureContactDialog's new
  // picker) selects which of the two downloaders to call; both take the
  // water body's own logo now too (logo_url — blank/missing is handled
  // gracefully by brochure.js, drawn card just no-ops).
  async function handleDownloadBrochure(wb, contactText, format, kind) {
    setDownloadingId(wb.id);
    try {
      const baseFilename = `catchcount-${kind === "poster" ? "poster" : "broshura"}-${(wb.name || "vodoem").toLowerCase().replace(/[^a-z0-9а-я]+/gi, "-")}`;
      const download = kind === "poster" ? downloadInvitePoster : downloadInviteBrochure;
      await download({
        name: wb.name,
        link: getMerchantBrochureLink("water_body", wb.id),
        filename: baseFilename,
        contactText,
        logoUrl: wb.logo_url,
        logoBgColor: wb.logo_bg_color,
        logoScale: wb.brochure_logo_size,
        format,
      });
      setBrochureTarget(null);
    } catch (e) {
      toast({ title: t("tv.brochureFailed"), description: e.message, variant: "destructive" });
    } finally {
      setDownloadingId("");
    }
  }

  async function saveWaterBody(data) {
    if (!editWb) return;
    try {
      await base44.entities.WaterBody.update(editWb.id, data);
      toast({ title: t("wb.waterBodyUpdated") });
      setShowEditForm(false);
      await load();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: e.message, variant: "destructive" });
    }
  }

  // v6.124 - the rule of prepayment must make sense: a schedule needs a day or a date, and there is nothing to prepay without a fee
  function prepayProblem(form) {
    const p = form.prepay || emptyPrepay();
    if (p.mode === "none") return null;
    if (!(Number(form.fee_per_person) > 0)) return "pp.needFee";
    if (p.mode === "days" && p.days.length === 0 && p.dates.length === 0) return "pp.needDays";
    return null;
  }

  function openSectorForm(wb) {
    setEditingAvail(null);
    setSectorFor(wb);
    // v3.06 — was always reset to a blank 10-box default every time; now
    // pre-fills from the water body's own last-used layout
    // (WaterBody.default_sectors_config, saved by createSectorAvailability
    // below every time a new opening is created) so an owner who reopens
    // reservations for the same water body doesn't have to re-type the same
    // sectors/boxes each time — they can still edit or replace it here
    // before saving. Falls back to the same blank 10-box default as before
    // when the water body has never had one saved yet.
    const remembered = parseSectorsConfig(wb.default_sectors_config);
    const n = 10;
    // v6.063 — a box that already has a place on the map of the water starts on it
    const savedPins = geoPinsOf(wb.box_map);
    const pinOf = (label) => {
      const p = savedPins.find((x) => normBoxLabel(x.label) === normBoxLabel(label));
      return p ? { lat: p.lat, lng: p.lng } : null;
    };
    const sectors = RB.rowsFromGroups(
      remembered.length > 0 ? remembered : [{ name: "", boxes: Array.from({ length: n }, (_, i) => String(i + 1)) }],
      { pinOf },
    );
    const view = startViewFor(wb);
    mapViewRef.current = view;
    setMapView(view);
    setMapOldScheme(!!parseBoxMap(wb.box_map) && !isGeoMap(parseBoxMap(wb.box_map)));
    setMapKey((k) => k + 1);
    setSectorForm({
      date: "",
      end_date: "",
      fee_per_person: wb.fee_per_person ? String(wb.fee_per_person) : "",
      // v3.06 — pre-filled from the water body's own working hours, editable
      // per period below.
      working_hours: wb.working_hours || "",
      // v6.124 - the rule of prepayment used last time (past single dates are dropped)
      prepay: (() => { const p = parsePrepay(wb.default_prepay_config); return { ...p, dates: p.dates.filter((d) => d >= RB.todayLocal()) }; })(),
      sectors,
    });
    setShowSectorForm(true);
  }

  // v3.04 — same row-editing behavior as the competition form's
  // addSectorRow/updateSectorRow/updateBoxLabel/removeSectorRow above, just
  // operating on sectorForm.sectors instead of compForm.sectors (kept as
  // separate functions rather than shared, since the two forms' state lives
  // in different pieces of state and this is simpler than threading a setter
  // through).
  function addResSectorRow() {
    setSectorForm((f) => ({ ...f, sectors: [...f.sectors, { ...EMPTY_SECTOR_ROW }] }));
  }

  // v6.063 — the rows keep two more arrays next to `boxes`: orig (the label a box had when the dialog was opened) and
  // pos (its place on the map); lib/reservationBoxes.js keeps them in step
  function updateResSectorRow(index, field, value) {
    setSectorForm((f) => {
      if (field === "boxCount") return { ...f, sectors: RB.setBoxCount(f.sectors, index, value) };
      const sectors = f.sectors.slice();
      sectors[index] = { ...sectors[index], [field]: value };
      return { ...f, sectors };
    });
  }

  function updateResBoxLabel(sectorIndex, boxIndex, value) {
    setSectorForm((f) => ({ ...f, sectors: RB.setBoxLabel(f.sectors, sectorIndex, boxIndex, value) }));
  }

  function removeResSectorRow(index) {
    setSectorForm((f) => ({ ...f, sectors: f.sectors.filter((_, i) => i !== index) }));
  }

  // v2.96 — uploaded once per water body and reused for every future sector
  // declaration; saves straight onto WaterBody.scheme_image_url (Postgres-
  // backed storage via UploadFile, same mechanism as ad logos/catch photos).
  async function uploadSchemeImage(file) {
    if (!file || !sectorFor) return;
    setUploadingSchemeImage(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      await base44.entities.WaterBody.update(sectorFor.id, { scheme_image_url: file_url });
      setSectorFor((f) => (f ? { ...f, scheme_image_url: file_url } : f));
      toast({ title: t("wb.schemeImageUploaded") });
      await load();
    } catch (err) {
      toast({ title: t("wb.errorSaving"), description: err.message, variant: "destructive" });
    } finally {
      setUploadingSchemeImage(false);
    }
  }

  async function removeSchemeImage() {
    if (!sectorFor) return;
    try {
      await base44.entities.WaterBody.update(sectorFor.id, { scheme_image_url: "" });
      setSectorFor((f) => (f ? { ...f, scheme_image_url: "" } : f));
      await load();
    } catch (err) {
      toast({ title: t("wb.errorSaving"), description: err.message, variant: "destructive" });
    }
  }

  async function createSectorAvailability(e) {
    e.preventDefault();
    if (!sectorFor) return;
    // v3.04 — total_sectors is now DERIVED from the sector rows (it still
    // drives the free/taken count everywhere that reads it, e.g.
    // SectorReservations.jsx), not typed in directly.
    const total = totalBoxes(sectorForm.sectors);
    if (total < 1) {
      toast({ title: t("wb.errorCreating"), description: t("wb.needAtLeastOneBox"), variant: "destructive" });
      return;
    }
    const createdList = RB.formBoxes(sectorForm.sectors);
    if (RB.duplicateLabels(createdList).length > 0) {
      toast({ title: t("wb.errorCreating"), description: t("rb.duplicate"), variant: "destructive" });
      return;
    }
    const ppBad = prepayProblem(sectorForm);
    if (ppBad) {
      toast({ title: t("wb.errorCreating"), description: t(ppBad), variant: "destructive" });
      return;
    }
    try {
      const createdAvail = await base44.entities.SectorAvailability.create({
        water_body_id: sectorFor.id,
        water_body_name: sectorFor.name,
        date: sectorForm.date,
        end_date: sectorForm.end_date || sectorForm.date,
        total_sectors: total,
        fee_per_person: sectorForm.fee_per_person ? Number(sectorForm.fee_per_person) : 0,
        sectors_config: stringifySectorsConfig(sectorForm.sectors),
        working_hours: sectorForm.working_hours || "",
        prepay_config: stringifyPrepay(sectorForm.prepay),
        status: "open",
      });
      // v6.124 - the column of the rule is added by the migration v6.124: without it the rule is not saved, and the owner is told
      if (sectorForm.prepay.mode !== "none" && createdAvail && !("prepay_config" in createdAvail)) {
        toast({ title: t("pp.notSaved"), variant: "destructive" });
      }
      // v3.06 — best-effort: remember this layout on the water body itself
      // so the next time reservations are opened for it, openSectorForm
      // above pre-fills from it instead of resetting to a blank default.
      // Never blocks/fails the actual opening above if this write can't go
      // through yet (e.g. the v3.06 migration not applied on this DB yet).
      // v6.063 — also the places of the boxes on the map of the water (and the people who reserved a box that was moved on the
      // map are told); the server does both. When it cannot, the layout is at least remembered the old way.
      try {
        await base44.functions.invoke("save-reservation-period", {
          water_body_id: sectorFor.id,
          today: RB.todayLocal(),
          box_map: mapToSave(sectorFor, createdList, [], "", RB.todayLocal()),
          default_sectors_config: stringifySectorsConfig(sectorForm.sectors),
          default_prepay_config: stringifyPrepay(sectorForm.prepay),
        });
      } catch (err) {
        console.error("Failed to save the map / sector layout on the water body:", err);
        try {
          await base44.entities.WaterBody.update(sectorFor.id, {
            default_sectors_config: stringifySectorsConfig(sectorForm.sectors),
            default_prepay_config: stringifyPrepay(sectorForm.prepay),
          });
        } catch (err2) {
          console.error("Failed to remember sector layout on water body:", err2);
        }
      }
      toast({ title: t("wb.sectorsOpened") });
      setShowSectorForm(false);
      await load();
    } catch (e) {
      toast({ title: t("wb.errorCreating"), description: e.message, variant: "destructive" });
    }
  }

  // v3.142 — edit a declared period: dates, number/labels of boxes (sectors),
  // fee per person, working hours. A change is refused when it would orphan an
  // existing reservation (its day outside the new dates, or its box missing
  // from the new list) — the owner first changes/moves that reservation.
  function openEditAvail(a, wb) {
    setEditingAvail(a);
    setSectorFor(wb);
    const savedPins = geoPinsOf(wb.box_map);
    const pinOf = (label) => {
      const p = savedPins.find((x) => normBoxLabel(x.label) === normBoxLabel(label));
      return p ? { lat: p.lat, lng: p.lng } : null;
    };
    const view = startViewFor(wb);
    mapViewRef.current = view;
    setMapView(view);
    setMapOldScheme(!!parseBoxMap(wb.box_map) && !isGeoMap(parseBoxMap(wb.box_map)));
    setMapKey((k) => k + 1);
    setSectorForm({
      date: a.date || "",
      end_date: a.end_date || "",
      fee_per_person: a.fee_per_person ? String(a.fee_per_person) : "",
      working_hours: a.working_hours || "",
      prepay: parsePrepay(a.prepay_config),
      // v6.063 — orig = the label every box has now (to tell renamed and removed boxes after the change), pos = its place on the map
      sectors: RB.rowsFromGroups(sectorGroupsFor(a), { markOrig: true, pinOf }),
    });
    setShowSectorForm(true);
  }

  // v6.063 — the boxes can be changed at any time (also on the map). A renamed box gives its new label to its reservations; a removed
  // box that is reserved for today or later first asks the owner for a new box (or a cancellation) for every such reservation;
  // everything is saved by the server in one go and the people who reserved an edited box are told (functions: save-reservation-period).
  async function saveSectorAvailability(e) {
    e.preventDefault();
    if (!editingAvail) return;
    const total = totalBoxes(sectorForm.sectors);
    if (total < 1) {
      toast({ title: t("wb.errorSaving"), description: t("wb.needAtLeastOneBox"), variant: "destructive" });
      return;
    }
    const diff = RB.diffPeriod(editingAvail, sectorForm.sectors);
    if (RB.duplicateLabels(diff.list).length > 0) {
      toast({ title: t("wb.errorSaving"), description: t("rb.duplicate"), variant: "destructive" });
      return;
    }
    const ppBad = prepayProblem(sectorForm);
    if (ppBad) {
      toast({ title: t("wb.errorSaving"), description: t(ppBad), variant: "destructive" });
      return;
    }
    const cfg = stringifySectorsConfig(sectorForm.sectors);
    const flat = sectorForm.sectors.flatMap((s) => (s.boxes || []).map((b, i) => String(b ?? "").trim() || String(i + 1)));
    const patch = {
      date: sectorForm.date,
      end_date: sectorForm.end_date || sectorForm.date,
      total_sectors: total,
      fee_per_person: sectorForm.fee_per_person ? Number(sectorForm.fee_per_person) : 0,
      sectors_config: cfg,
      // unnamed boxes are kept as a flat label list (named sectors live in sectors_config)
      box_labels: cfg ? "" : stringifyBoxLabels(flat),
      working_hours: sectorForm.working_hours || "",
      prepay_config: stringifyPrepay(sectorForm.prepay),
    };
    if (patch.end_date < patch.date) {
      toast({ title: t("wb.errorSaving"), description: t("wb.periodEndBeforeStart"), variant: "destructive" });
      return;
    }
    const active = sectResFor(editingAvail.id);
    const outside = active.filter((r) => r.date < patch.date || r.date > patch.end_date);
    if (outside.length > 0) {
      toast({ title: t("wb.errorSaving"), description: `${t("wb.periodConflictDates")}: ${[...new Set(outside.map((r) => formatDateOnly(r.date, lang)))].join(", ")}`, variant: "destructive" });
      return;
    }
    const today = RB.todayLocal();
    const affected = RB.affectedReservations(diff.removed, active, today).map((r) => ({
      id: r.id, name: r.reserved_by_name || "", phone: r.reserved_by_phone || "", date: r.date, label: String(r.sector_number),
    }));
    const ctx = { patch, diff, today, active, affected };
    if (affected.length > 0) {
      setResolveChoices({});
      setPendingSave(ctx);
      return;
    }
    await commitPeriod(ctx, {});
  }

  // the box map to store with the period: the placed boxes + the pins of everything else (undefined = nothing changed)
  function mapToSave(wb, list, oldLabels, exceptAvailId, today) {
    const savedPins = geoPinsOf(wb.box_map);
    const used = RB.labelsUsedElsewhere(sectorAvail, wb.id, exceptAvailId, today);
    const pins = RB.mergePins({ savedPins, list, oldLabels, usedElsewhere: used });
    const key = (ps) => ps.map((p) => `${normBoxLabel(p.label)}@${Number(p.lat).toFixed(6)},${Number(p.lng).toFixed(6)}`).sort().join("|");
    if (key(pins) === key(savedPins)) return undefined;
    const v = mapViewRef.current || startViewFor(wb);
    return stringifyBoxMap({ v: 2, center: v.center, zoom: v.zoom, pins });
  }

  // the free boxes for one reservation that has to move: the boxes of the new list that nobody has that day (after the renames and
  // the other choices of the owner) and that no competition takes that day
  function resolveOptionsFor(ctx, r, choices) {
    const renameMap = new Map(ctx.diff.renames.map((x) => [x.from, x.to]));
    const blocked = RB.blockedKeysOn(RB.competitionBlocks(competitions, sectorFor ? sectorFor.id : ""), r.date);
    const taken = new Set();
    for (const x of ctx.active) {
      if (x.date !== r.date) continue;
      if (ctx.affected.some((a) => a.id === x.id)) continue;
      const lab = String(x.sector_number);
      taken.add(renameMap.has(lab) ? renameMap.get(lab) : lab);
    }
    for (const a of ctx.affected) {
      if (a.id !== r.id && a.date === r.date && choices[a.id] && choices[a.id] !== CANCEL_CHOICE) taken.add(choices[a.id]);
    }
    return ctx.diff.newLabels.filter((l) => !taken.has(l) && !RB.isLabelBlocked(l, blocked));
  }

  async function commitPeriod(ctx, choices) {
    if (!editingAvail || !sectorFor) return;
    setSavingPeriod(true);
    try {
      const reassign = ctx.affected.map((r) => ({ reservation_id: r.id, to: choices[r.id] === CANCEL_CHOICE ? null : choices[r.id] }));
      const res = await base44.functions.invoke("save-reservation-period", {
        availability_id: editingAvail.id,
        today: ctx.today,
        patch: ctx.patch,
        renames: ctx.diff.renames,
        reassign,
        box_map: mapToSave(sectorFor, ctx.diff.list, ctx.diff.oldLabels, editingAvail.id, ctx.today),
        default_prepay_config: ctx.patch.prepay_config,
      });
      if (sectorForm.prepay.mode !== "none" && res && res.prepay_saved === false) toast({ title: t("pp.notSaved"), variant: "destructive" });
      toast({
        title: t("wb.periodUpdated"),
        description: res && res.notified > 0 ? `${t("rb.notified")}: ${res.notified}` : undefined,
      });
      setPendingSave(null);
      setShowSectorForm(false);
      setEditingAvail(null);
      await load();
    } catch (err) {
      if (err && err.status === 409 && err.data && err.data.error === "unresolved") {
        // somebody reserved a box that is being removed while the dialog was open: refresh and ask again
        toast({ title: t("wb.errorSaving"), description: t("rb.staleReservations"), variant: "destructive" });
        setPendingSave(null);
        await load();
      } else if (err && err.status === 409 && err.data && err.data.error === "outside_dates") {
        toast({ title: t("wb.errorSaving"), description: `${t("wb.periodConflictDates")}: ${(err.data.dates || []).join(", ")}`, variant: "destructive" });
        setPendingSave(null);
      } else {
        toast({ title: t("wb.errorSaving"), description: periodErrorText(err, t), variant: "destructive" });
      }
    } finally {
      setSavingPeriod(false);
    }
  }

  // v3.142 — the water body owner corrects a made reservation: name, phone,
  // approximate arrival time, day (inside the period) and box (free that day).
  function openEditRes(r, a) {
    setEditRes({ r, a });
    setEditResForm({
      name: r.reserved_by_name || "",
      phone: r.reserved_by_phone || "",
      arrival: r.arrival_time || "",
      date: r.date || a.date || "",
      box: String(r.sector_number ?? ""),
    });
  }

  async function saveReservation(e) {
    e.preventDefault();
    if (!editRes) return;
    const { r, a } = editRes;
    const f = editResForm;
    if (!f.name.trim() || !f.arrival.trim() || !f.date || !f.box) {
      toast({ title: t("wb.errorSaving"), description: t("wb.reservationFieldsRequired"), variant: "destructive" });
      return;
    }
    if (f.date < a.date || f.date > (a.end_date || a.date)) {
      toast({ title: t("wb.errorSaving"), description: t("wb.reservationDayOutside"), variant: "destructive" });
      return;
    }
    if (!boxLabelsFor(a).includes(f.box)) {
      toast({ title: t("wb.errorSaving"), description: t("wb.reservationBoxMissing"), variant: "destructive" });
      return;
    }
    if (sectResFor(a.id).some((x) => x.id !== r.id && x.date === f.date && String(x.sector_number) === f.box)) {
      toast({ title: t("wb.errorSaving"), description: t("wb.boxTakenThatDay"), variant: "destructive" });
      return;
    }
    setSavingRes(true);
    try {
      await base44.entities.SectorReservation.update(r.id, {
        reserved_by_name: f.name.trim(),
        reserved_by_phone: f.phone.trim(),
        arrival_time: f.arrival.trim(),
        date: f.date,
        sector_number: f.box,
      });
      // v6.064 — a changed box / day: the person who reserved is told (inbox + push + e-mail). A failure here never loses the change.
      let notified = 0;
      if (String(r.sector_number) !== f.box || String(r.date || "").slice(0, 10) !== f.date) {
        try {
          const res = await base44.functions.invoke("notify-reservation-edit", {
            reservation_id: r.id, from_box: String(r.sector_number ?? ""), from_date: String(r.date || "").slice(0, 10),
          });
          notified = (res && res.notified) || 0;
        } catch (notifyErr) {
          console.warn("[notify-reservation-edit]", notifyErr);
        }
      }
      toast({ title: t("wb.reservationUpdated"), description: notified > 0 ? `${t("rb.notified")}: ${notified}` : undefined });
      setEditRes(null);
      await load();
    } catch (err) {
      toast({ title: t("wb.errorSaving"), description: err.message, variant: "destructive" });
    } finally {
      setSavingRes(false);
    }
  }

  // v6.124 - the owner marks that the person paid him (outside the app) - or takes the mark back
  async function setReservationPaid(r, paid) {
    try {
      await base44.entities.SectorReservation.update(r.id, { payment_status: paid ? "paid" : "pending" });
      toast({ title: t(paid ? "pp.paidSet" : "pp.unpaidSet") });
      await load();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: e.message, variant: "destructive" });
    }
  }

  async function closeSectorAvailability(avail) {
    try {
      await base44.entities.SectorAvailability.update(avail.id, { status: "closed" });
      toast({ title: t("wb.reservationsClosed") });
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    }
  }

  // v3.14 — delete a CLOSED reservation period (the site owner's own
  // request, for exactly the case shown in the screenshot: an old closed
  // period with 0 reservations left cluttering the list). Only offered
  // once status is "closed" (same "closed only" safety rule as
  // deleteClosedCompetition above — a live/open period can't be destroyed
  // by mistake) AND only when it has zero active reservations left (see
  // the button's own visibility condition below, gated on sectResFor(a.id)
  // being empty). Deliberately does NOT try to cascade-delete reservations
  // first the way deleteClosedCompetition does for registrations:
  // SectorReservation's delete rule is `owner` (the customer who made it),
  // not owner_or_relation to the water body — the water body owner has no
  // permission to delete someone else's reservation row, so this is never
  // attempted against a period that still has bookings on it.
  async function deleteSectorAvailability(avail) {
    if (!window.confirm(t("wb.confirmDeletePeriod"))) return;
    setDeletingAvailId(avail.id);
    try {
      await base44.entities.SectorAvailability.delete(avail.id);
      toast({ title: t("wb.periodDeleted") });
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setDeletingAvailId("");
    }
  }

  function sectAvailFor(wbId) {
    return sectorAvail.filter((a) => a.water_body_id === wbId);
  }

  function sectResFor(availId) {
    return sectorRes.filter((r) => r.availability_id === availId);
  }

  // v2.83 — handles both create (compEditing === null) and edit
  // (compEditing === the competition being changed) through the one dialog.
  //
  // v2.85 — the draw is meant to be one-shot (see drawLotsFor), and editing
  // the competition is the one deliberate escape hatch: saving an edit to a
  // competition that already has a draw clears every participant's
  // assigned_sector/assigned_box, which both un-blocks drawLotsFor and makes
  // sure no one is left with a box assignment that no longer matches a
  // possibly-changed sectors/boxes config. Confirmed first since it's
  // destructive to existing assignments.
  //
  // v6.026 — the draw is tied to the sectors / boxes: saving a CHANGE of the sectors or of their boxes of a
  // competition that already has a draw makes the system draw again AT ONCE (the old places and the results typed
  // against them go, the participants get the new places by e-mail). Saving anything else (title, fee, dates ...)
  // no longer touches the draw.
  async function saveCompetition(e) {
    e.preventDefault();
    const payload = {
      title: compForm.title,
      fishing_type: compForm.fishing_type,
      max_participants: Number(compForm.max_participants),
      max_reserves: Number(compForm.max_reserves),
      conditions: compForm.conditions,
      prize_fund: compForm.prize_fund,
      fee: compForm.fee ? Number(compForm.fee) : 0,
      date: compForm.date ? new Date(compForm.date).toISOString() : null,
      registration_deadline: compForm.registration_deadline ? new Date(compForm.registration_deadline).toISOString() : null,
      sectors_config: stringifySectorsConfig(compForm.sectors),
      rounds_count: Math.max(1, Number(compForm.rounds_count) || 1),
      // v6.038 — who sees the competition / may open its live view (besides the organizer, the administrator and the participants)
      visible_all: compForm.visible_all !== false,
      live_all: compForm.live_all === true,
      // v7.051 — "the device by the rules of FIPS": during the race a participant sees no results of the others and no advice (src/lib/fipsDevice.js)
      fips_device: compForm.fips_device === true,
      // v6.039 — the system of scoring: "classic" or "french" (see src/lib/frenchScoring.js)
      scoring_system: normalizeScoring(compForm.scoring_system),
      // v6.045 — a team competition: the size of a team + the teams (the teams of an edited competition are kept)
      team_config: compForm.team_mode
        ? stringifyTeamConfig({ size: Math.min(MAX_TEAM_SIZE, Math.max(MIN_TEAM_SIZE, Number(compForm.team_size) || 3)), teams: compEditing ? (parseTeamConfig(compEditing.team_config)?.teams || []) : [], ...teamRulesOf(compEditing ? compEditing.team_config : null) })
        : "",
    };
    // v6.005 — the times of the race: they become the timers of every participant ("" = none set).
    // v6.008 — set when the competition is created; afterwards they are changed with the "Часове" button
    // (saving this form resets the draw, the times must not depend on it)
    if (!compEditing) payload.race_times = stringifyRaceTimes(compForm.race_times);
    // v6.091 — approval of every registration by the organizer + the list of his members (the columns are written only when used)
    if (compForm.approval_mode === "manual") {
      payload.approval_mode = "manual";
      payload.member_list = membersFromText(compForm.member_text);
    } else if (compEditing && compEditing.approval_mode) {
      payload.approval_mode = "";
    }
    // v7.048 — the sponsor banners of the competition ("" = none; the column is written only when used)
    const sponsorText = stringifySponsors(compForm.sponsors);
    if (sponsorText) payload.sponsor_banners = sponsorText;
    else if (compEditing && compEditing.sponsor_banners) payload.sponsor_banners = "";
    try {
      if (compEditing) {
        const drawnRegs = regsFor(compEditing.id).filter((r) => r.assigned_box != null);
        const mainRegs = regsFor(compEditing.id).filter((r) => r.slot_type !== "reserve");
        const newSectors = parseSectorsConfig(payload.sectors_config);
        const newBoxCount = totalBoxes(newSectors);
        // v6.045 — after the draw a competition cannot become a team one (or the other way round, or change the size of the teams)
        if (drawnRegs.length > 0 && stringifyTeamConfig({ ...parseTeamConfig(payload.team_config), teams: [] }) !== stringifyTeamConfig({ ...parseTeamConfig(compEditing.team_config), teams: [] })) {
          toast({ title: t("team.lockedMode"), variant: "destructive" });
          return;
        }
        const redraw = drawnRegs.length > 0 && sectorsSignature(payload.sectors_config) !== sectorsSignature(compEditing.sectors_config);
        if (redraw) {
          // not enough boxes for the main participants: nothing is saved (no half-done state)
          if (newBoxCount > 0 && mainRegs.length > newBoxCount) {
            toast({ title: t("wb.notEnoughBoxes"), description: `${mainRegs.length} / ${newBoxCount}`, variant: "destructive" });
            return;
          }
          if (!window.confirm(t("wb.confirmSectorsRedraw"))) return;
        }
        // v6.039 — a change of the scoring system changes the standings: ask when there are results already
        if (normalizeScoring(compEditing.scoring_system) !== payload.scoring_system
          && regsFor(compEditing.id).some((r) => [r.catch_results, r.catch_results_scale].some((j) => parseCatchResults(j).some((w) => typeof w === "number")))
          && !window.confirm(t("sc.confirmChange"))) return;
        await base44.entities.Competition.update(compEditing.id, payload);
        if (redraw) {
          const drawn = newBoxCount > 0 && mainRegs.length > 0 && (await runDraw({ ...compEditing, ...payload }, newSectors, mainRegs));
          if (!drawn) {
            // nothing to draw from (no boxes left) or the draw failed: the old places do not fit the new sectors, so they go
            await base44.entities.CompetitionRegistration.bulkUpdate(
              // v3.69 — box_manual reset alongside assigned_sector/box
              drawnRegs.map((r) => ({ id: r.id, assigned_sector: null, assigned_box: null, box_manual: false }))
            );
          }
          toast({ title: drawn ? t("wb.sectorsRedrawn") : t("wb.competitionUpdated") });
        } else {
          toast({ title: t("wb.competitionUpdated") });
        }
      } else {
        if (!compFor) return;
        const created = await base44.entities.Competition.create({
          water_body_id: compFor.id,
          water_body_name: compFor.name,
          ...payload,
          status: "open",
        });
        toast({ title: t("wb.competitionCreated") });
        // v3.165 — optional announcement to all users (e-mail + in-app notice),
        // except those who switched competition notifications off in their
        // Профил or via the unsubscribe link in the e-mail. Done after the
        // competition is saved, so a notification failure never loses it.
        if (compForm.notify_users && created?.id) {
          try {
            const res = await base44.functions.invoke("notify-competition-users", { competition_id: created.id });
            toast({
              title: `${t("comp.notifiedUsers")} ${res.notified} ${t("comp.users")}`,
              description: res.country === "all" ? t("comp.allCountriesLabel") : res.country,
            });
          } catch (notifyErr) {
            toast({ title: t("comp.errorNotifying"), description: notifyErr.message, variant: "destructive" });
          }
        }
      }
      setShowCompForm(false);
      setCompEditing(null);
      await load();
    } catch (err) {
      toast({ title: compEditing ? t("wb.errorSaving") : t("wb.errorCreating"), description: err.message, variant: "destructive" });
    }
  }

  // v2.83 — random box-per-participant draw. Only MAIN-slot registrations
  // are drawn (reserves aren't guaranteed a spot until promoted), and only
  // when the competition has at least one sector/box configured.
  //
  // v2.85 — the draw is now one-shot: once any main participant has a box
  // assigned, this refuses to run again outright (no more "confirm to
  // overwrite"). The only way to draw again is to edit the competition
  // (openEditCompForm/saveCompetition), which explicitly clears the old
  // assignments as part of saving — see saveCompetition above.
  async function drawLotsFor(comp) {
    const sectors = parseSectorsConfig(comp.sectors_config);
    const boxCount = totalBoxes(sectors);
    if (boxCount === 0) {
      toast({ title: t("wb.noBoxesConfigured"), variant: "destructive" });
      return;
    }
    const mainRegs = regsFor(comp.id).filter((r) => r.slot_type !== "reserve");
    if (mainRegs.length === 0) {
      toast({ title: t("wb.noMainParticipants"), variant: "destructive" });
      return;
    }
    const alreadyDrawn = mainRegs.some((r) => r.assigned_box != null);
    if (alreadyDrawn) {
      toast({ title: t("wb.drawAlreadyDone"), variant: "destructive" });
      return;
    }
    await runDraw(comp, sectors, mainRegs);
  }

  // v6.123 — cancel the draw of the lots ("Анулирай жребия") and/or start a new draw at once ("Ново теглене"), without editing the competition.
  // Cancelling clears the sector / box (and the round draw of a team competition) of every participant and the results typed against them - the
  // sectors of the old draw no longer mean anything. A new draw is refused up front (nothing is deleted) when it cannot be made. A finished
  // competition keeps its draw: its results and standings must not change after the end.
  function isDrawnComp(compId) {
    return regsFor(compId).some((r) => r.assigned_box != null && r.assigned_box !== "");
  }
  async function cancelDrawFor(comp, thenRedraw = false) {
    if (competitionFinished(comp)) {
      toast({ title: t("dc.finished"), variant: "destructive" });
      return;
    }
    const allRegs = regsFor(comp.id);
    if (!allRegs.some((r) => (r.assigned_box != null && r.assigned_box !== "") || (r.assigned_sector != null && r.assigned_sector !== ""))) return;
    const sectors = parseSectorsConfig(comp.sectors_config);
    const boxCount = totalBoxes(sectors);
    const mainRegs = allRegs.filter((r) => r.slot_type !== "reserve");
    if (thenRedraw) {
      if (boxCount === 0) { toast({ title: t("wb.noBoxesConfigured"), variant: "destructive" }); return; }
      if (mainRegs.length === 0) { toast({ title: t("wb.noMainParticipants"), variant: "destructive" }); return; }
      if (mainRegs.length > boxCount) { toast({ title: t("wb.notEnoughBoxes"), description: `${mainRegs.length} / ${boxCount}`, variant: "destructive" }); return; }
    }
    if (!window.confirm(t(thenRedraw ? "dc.confirmRedo" : "dc.confirmCancel"))) return;
    const startMs = comp.date ? new Date(comp.date).getTime() : NaN;
    if (Number.isFinite(startMs) && startMs <= Date.now() && !window.confirm(t("dc.confirmStarted"))) return;
    if (thenRedraw) {
      // the new draw replaces the places and wipes the results itself (runDraw); if it fails the old draw stays as it was
      await runDraw(comp, sectors, mainRegs);
      return;
    }
    try {
      await base44.entities.CompetitionRegistration.bulkUpdate(
        allRegs.map((r) => ({
          id: r.id, assigned_sector: null, assigned_box: null, box_manual: false,
          catch_results: null, catch_results_scale: null,
          ...(r.round_status ? { round_status: null } : {}), // v7.050
          ...(isTeamComp(comp) || r.round_draw ? { round_draw: null } : {}),
        }))
      );
      if (participantsFor?.id === comp.id) {
        const blank = Array.from({ length: Math.max(1, comp.rounds_count || 1) }, () => "");
        setResultsDraft((d) => { const next = { ...d }; for (const r of allRegs) next[r.id] = blank.slice(); return next; });
        setScaleDraft((d) => { const next = { ...d }; for (const r of allRegs) next[r.id] = blank.slice(); return next; });
        setStatusDraft((d) => { const next = { ...d }; for (const r of allRegs) next[r.id] = blank.slice(); return next; }); // v7.050
      }
      toast({ title: t("dc.cancelled") });
      await load();
    } catch (err) {
      toast({ title: t("common.couldNotLoad"), description: err.message, variant: "destructive" });
    }
  }

  // v6.026 — the draw itself (the button "Тегли жребий" and the automatic new draw after a change of the sectors).
  // Returns true when the draw was made.
  async function runDraw(comp, sectors, mainRegs) {
    const boxCount = totalBoxes(sectors);
    try {
      // v6.045 — a team competition: the draw of EVERY round at once (rotation + balance, see lib/teamDraw.js)
      let assignments;
      let roundDraws = null;
      if (isTeamComp(comp)) {
        const cfg = parseTeamConfig(comp.team_config);
        if (mainRegs.some((r) => !cfg.teams.some((x) => x.id === r.team_id))) throw new Error(ERR_UNASSIGNED);
        const plan = drawTeamRounds({
          teams: cfg.teams.map((x) => ({ id: x.id, members: mainRegs.filter((r) => r.team_id === x.id).map((r) => r.id) })).filter((x) => x.members.length > 0),
          sectors,
          rounds: Math.max(1, comp.rounds_count || 1),
        });
        roundDraws = plan.byReg;
        assignments = mainRegs.map((r) => ({ id: r.id, sector: roundDraws.get(r.id)[0].sector, box: roundDraws.get(r.id)[0].box }));
      } else {
        assignments = drawBoxes(mainRegs, sectors);
      }
      const assignedIds = new Set(assignments.map((a) => a.id));
      // v3.09 — a (re)draw always wipes every participant's already-entered
      // catch results, main AND reserve — the organizer's own request: once
      // boxes are drawn again, whatever weights were typed in against the
      // OLD sector layout no longer mean anything (sector penalty points
      // are computed from assigned_sector, which just changed under them),
      // so nothing stale should survive into the new draw. mainRegs get it
      // bundled with their new assigned_sector/box; anyone else (reserves,
      // or in principle any regs not in this draw) only gets touched if
      // they actually have a result to clear.
      const allRegs = regsFor(comp.id);
      // v3.69 — a fresh draw also wipes the parallel "Кантарни риби" field
      // (catch_results_scale) and resets box_manual back to false: the new
      // boxes were just assigned by the system draw itself, not an import.
      const statusById = new Map(allRegs.map((r) => [r.id, r.round_status])); // v7.050 — a new draw wipes the statuses of the rounds as well
      const updates = [
        ...assignments.map((a) => ({
          id: a.id, assigned_sector: a.sector, assigned_box: a.box, box_manual: false,
          catch_results: null, catch_results_scale: null,
          ...(statusById.get(a.id) ? { round_status: null } : {}),
          ...(roundDraws ? { round_draw: stringifyRoundDraw(roundDraws.get(a.id)) } : {}),
        })),
        ...allRegs
          .filter((r) => !assignedIds.has(r.id) && (r.catch_results || r.catch_results_scale || r.round_status))
          .map((r) => ({ id: r.id, catch_results: null, catch_results_scale: null, ...(r.round_status ? { round_status: null } : {}) })),
      ];
      await base44.entities.CompetitionRegistration.bulkUpdate(updates);
      // Keep the inline results draft (see resultsDraft/openParticipants)
      // in sync immediately if the participants dialog happens to be open
      // for this same competition — otherwise its fields would keep
      // showing the just-cleared old weights until the next full reopen.
      if (participantsFor?.id === comp.id) {
        const roundsCount = Math.max(1, comp.rounds_count || 1);
        const blank = Array.from({ length: roundsCount }, () => "");
        setResultsDraft((d) => {
          const next = { ...d };
          for (const r of allRegs) next[r.id] = blank.slice();
          return next;
        });
        setScaleDraft((d) => {
          const next = { ...d };
          for (const r of allRegs) next[r.id] = blank.slice();
          return next;
        });
        setStatusDraft((d) => { const next = { ...d }; for (const r of allRegs) next[r.id] = blank.slice(); return next; }); // v7.050
      }
      toast({ title: t("wb.drawSuccess") });
      // v6.039 — French system: tell the organizer at once when the draw leaves the sectors unequal
      if (comp.scoring_system === "french") {
        const byId = new Map(assignments.map((a) => [a.id, a]));
        const lines = frenchWarningLines(sectors, allRegs.map((r) => (byId.has(r.id) ? { ...r, assigned_sector: byId.get(r.id).sector, assigned_box: byId.get(r.id).box } : r)), t);
        if (lines.length > 0) toast({ title: t("sc.warn.title"), description: lines.join(" "), variant: "destructive" });
      }
      await load();
      // v3.07 — sent automatically, every time a draw runs (first draw AND
      // any re-draw after an edit) — see server/routes/functions.ts's
      // "notify-draw-results" for the full rationale. Deliberately AFTER
      // the success toast/reload above and in its own try/catch: an email
      // hiccup must never make the draw itself look like it failed, since
      // the draw already fully succeeded by this point.
      try {
        const res = await base44.functions.invoke("notify-draw-results", { competition_id: comp.id });
        if (res?.notified > 0) {
          toast({ title: t("wb.drawResultsEmailed") });
        }
      } catch { /* best-effort — the draw itself already succeeded */ }
      return true;
    } catch (err) {
      if (err.message === NOT_ENOUGH_BOXES) {
        toast({ title: t("wb.notEnoughBoxes"), description: `${mainRegs.length} / ${boxCount}`, variant: "destructive" });
      } else if ([ERR_FEW_TEAMS, ERR_MEMBERS, ERR_BOXES, ERR_UNASSIGNED].includes(err.message)) {
        // v6.045 — the teams / sectors do not fit each other: the organizer is told exactly what to change
        toast({ title: t("team.drawFailed"), description: t(`team.err.${err.message}`), variant: "destructive" });
      } else {
        toast({ title: t("common.couldNotLoad"), description: err.message, variant: "destructive" });
      }
      return false;
    }
  }

  // v3.09 — no longer takes/uses roundsCount or touches catch_results at
  // all (see resultsDraft/updateResultDraft/saveParticipantsResults above) —
  // this is purely name/phone/slot/payment status now.
  function openEditReg(r) {
    setEditingReg(r);
    setRegEditForm({
      participant_name: r.participant_name || "",
      participant_phone: r.participant_phone || "",
      slot_type: r.slot_type || "main",
      payment_status: r.payment_status || "pending",
      // v3.85 — pre-filled from whatever is already assigned (system draw,
      // a prior manual edit, or xlsx import) so opening this dialog never
      // looks like it's clearing an existing placement.
      assigned_sector: r.assigned_sector || "",
      assigned_box: r.assigned_box || "",
    });
    setRegBoxTouched(false);
    setReassignEmail("");
  }

  async function saveRegEdit() {
    if (!editingReg) return;
    try {
      const payload = {
        participant_name: regEditForm.participant_name,
        participant_phone: regEditForm.participant_phone,
        slot_type: regEditForm.slot_type,
        payment_status: regEditForm.payment_status,
        // v2.94 — editing a participant used to also bump list_order_at,
        // pushing them to the end of the list (v2.90's original behavior).
        // The organizer asked for that to stop: editing name/phone/status
        // no longer touches their position — list_order_at is now ONLY
        // ever set by the manual drag-and-drop reorder below
        // (saveManualOrder), so a participant's spot in the list stays put
        // through any number of edits.
      };
      // v3.85 — manual sector/box entry, for competitions whose actual draw
      // happened physically at the venue rather than through "Тегли
      // жребий" here. Only included when the organizer actually used the
      // new selects (regBoxTouched) — see its declaration above for why.
      // Clearing both back to "not assigned" sends null/null and resets
      // box_manual, same as a fresh, undrawn registration.
      if (regBoxTouched) {
        payload.assigned_sector = regEditForm.assigned_sector || null;
        payload.assigned_box = regEditForm.assigned_box || null;
        payload.box_manual = !!(regEditForm.assigned_sector && regEditForm.assigned_box);
      }
      await base44.entities.CompetitionRegistration.update(editingReg.id, payload);
      toast({ title: t("wb.participantUpdated") });
      setEditingReg(null);
      await load();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: e.message, variant: "destructive" });
    }
  }

  // v2.90 — "assign this registration to a real system account": looks up
  // a user by the typed email and moves the registration's created_by_id to
  // them (server/routes/competitionRegistrations.ts) — from then on that
  // account, not whoever originally registered them, owns this registration
  // (can edit/cancel it, see the server's owner_or_relation rule). Doesn't
  // touch list_order_at itself — that's saveRegEdit's job, so reassigning
  // alone (without changing name/phone/etc.) still doesn't reorder the list
  // unless the organizer also presses "Запази".
  async function reassignParticipant() {
    if (!editingReg || !reassignEmail.trim()) return;
    setReassigning(true);
    try {
      const res = await base44.competitionRegistrations.reassign(editingReg.id, reassignEmail.trim());
      toast({ title: t("wb.reassignSuccess"), description: res.user?.email });
      setReassignEmail("");
      setEditingReg((prev) => (prev ? { ...prev, ...res.item } : prev));
      await load();
    } catch (e) {
      toast({ title: t("wb.reassignError"), description: e.message, variant: "destructive" });
    } finally {
      setReassigning(false);
    }
  }

  async function cancelRegistrationAsOrganizer(r) {
    if (!window.confirm(t("wb.confirmCancelRegistration"))) return;
    try {
      await base44.entities.CompetitionRegistration.update(r.id, { status: "cancelled" });
      toast({ title: t("wb.registrationCancelled") });
      setEditingReg(null);
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    }
  }

  async function closeCompetition(comp) {
    try {
      await base44.entities.Competition.update(comp.id, { status: "closed" });
      toast({ title: t("wb.registrationClosed") });
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    }
  }

  // v2.85 — undo of closeCompetition: reopens registration on a competition
  // the organizer closed too early or wants to accept more entries for.
  async function reopenCompetition(comp) {
    try {
      await base44.entities.Competition.update(comp.id, { status: "open" });
      toast({ title: t("wb.registrationReopened") });
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    }
  }

  // v6.091 — a registration that still waits for the approval of the organizer takes no place and is not a participant yet
  function regsFor(compId) {
    return registrations.filter((r) => r.competition_id === compId && r.status === "active" && r.approval !== "pending");
  }
  function pendingFor(compId) {
    return registrations.filter((r) => r.competition_id === compId && r.status === "active" && r.approval === "pending");
  }
  // the places still held for the listed members (members without an approved registration yet)
  function heldFor(comp) {
    const regs = regsFor(comp.id);
    return parseMembers(comp.member_list).filter((m) => !regs.some((r) => isMemberOf([m], r.participant_name, r.participant_phone))).length;
  }

  // v2.91 — organizer's request: permanently delete a competition that's no
  // longer accepting registrations (registration already closed — a
  // competition that's still "open" has no delete option, only close/
  // reopen, to avoid accidentally destroying a live event). Also cleans up
  // every registration under it first — competition_id on
  // competition_registrations is a plain TEXT column, not a real foreign
  // key (see schema.sql), so nothing does this automatically and an
  // orphaned participant list would otherwise be left behind with no
  // competition to belong to. Both deletes go through the existing generic
  // entity rules (Competition.delete = owner; CompetitionRegistration.delete
  // = owner_or_relation, which already covers "the competition's own
  // organizer") — no new endpoint needed.
  async function deleteClosedCompetition(comp) {
    if (!window.confirm(t("wb.confirmDeleteCompetition"))) return;
    setDeletingCompId(comp.id);
    try {
      const allRegs = registrations.filter((r) => r.competition_id === comp.id);
      for (const r of allRegs) {
        await base44.entities.CompetitionRegistration.delete(r.id);
      }
      await base44.entities.Competition.delete(comp.id);
      toast({ title: t("wb.competitionDeleted") });
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setDeletingCompId("");
    }
  }

  // v3.54 — permanent delete for a water body itself (server side already
  // allowed this — owner or admin, see the "owner" delete rule on the
  // WaterBody entity in entities.generated.ts — it just had no button in
  // this UI before now, only the ability to leave it approved/pending).
  //
  // Unlike deleteVenue in TraderVenues.jsx, this one is guarded: a water
  // body still has competitions/sector_availabilities pointing at it by a
  // plain `water_body_id` column (not a real foreign key — see
  // schema.sql), so deleting it wouldn't fail loudly, it would just make
  // those rows silently vanish from THIS page's own competitions/sectorAvail
  // state (both are filtered down to water bodies still present in `mine` —
  // see load() above) while leaving them as orphaned rows in the database
  // — confusing, and needlessly destructive for something recoverable by
  // just closing/removing those first. So this blocks with a clear message
  // instead of guessing at a cascade. An unused water body (created by
  // mistake, a duplicate, or one nobody ever ran anything on) has neither
  // and deletes immediately.
  async function deleteWaterBody(wb) {
    const hasComps = competitions.some((c) => c.water_body_id === wb.id);
    const hasSectors = sectAvailFor(wb.id).length > 0;
    if (hasComps || hasSectors) {
      toast({ title: t("wb.cannotDeleteHasData"), variant: "destructive" });
      return;
    }
    if (!window.confirm(t("wb.confirmDeleteWaterBody"))) return;
    setDeletingWbId(wb.id);
    try {
      await base44.entities.WaterBody.delete(wb.id);
      toast({ title: t("wb.waterBodyDeleted") });
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setDeletingWbId("");
    }
  }

  // v3.71 — the plain "Изтегли CSV" export (name/phone/slot/box list)
  // was removed here: the xlsx export added in v3.69/v3.70
  // (exportCompetitionResultsExcel) already covers everything this one
  // did and more, so the site owner asked to drop the now-redundant
  // button.

  // v3.69 — "Импорт *.xlsx": reads a previously-exported (or hand-filled,
  // same column layout) results file and fills in only what it actually
  // carries — see src/lib/competitionExcel.js's own comment for exactly
  // what is and isn't importable (Общ улов/Наказателни точки/Класиране
  // never are; Място only when the system draw hasn't run yet). Always
  // reads against the CURRENT saved registrations, not any open draft, so
  // an organizer mid-way through typing inline results doesn't have that
  // draft silently clobbered by an unrelated import.
  async function handleImportResultsExcel(e) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same filename next time
    if (!file || !participantsFor) return;
    setImportingResults(true);
    try {
      const rows = await parseCompetitionResultsExcelFile(file);
      const { updates, skipped, touchedCount } = buildCompetitionResultsImport(
        rows, participantsFor, regsFor(participantsFor.id)
      );
      if (updates.length > 0) {
        await base44.entities.CompetitionRegistration.bulkUpdate(updates);
        await load();
        // Re-seed the inline drafts from the freshly-imported data, so the
        // dialog (if still open) immediately reflects what was just
        // imported instead of the pre-import values.
        openParticipants(participantsFor);
      }
      const skippedNote = skipped > 0 ? ` · ${t("wb.importResultsSkipped").replace("{count}", skipped)}` : "";
      toast({ title: t("wb.importResultsSuccess"), description: `${touchedCount}${skippedNote}` });
    } catch (err) {
      toast({ title: t("wb.importResultsError"), description: err.message, variant: "destructive" });
    } finally {
      setImportingResults(false);
    }
  }

  // v3.03 — one email per registering account for this competition, listing
  // every participant that account registered, plus the organizer's own
  // free-text message — see server/routes/functions.ts's
  // "message-competition-participants" for the actual grouping/sending.
  async function sendParticipantsMessage() {
    if (!messagingFor || !messageText.trim()) return;
    setSendingMessage(true);
    try {
      const res = await base44.functions.invoke("message-competition-participants", {
        competition_id: messagingFor.id,
        message: messageText.trim(),
      });
      // v3.16 — surface `skipped` (previously silently dropped — see
      // functions.ts's own v3.16 comment on message-competition-participants
      // for why a registration could end up here even after that fix: an
      // account whose created_by_id no longer resolves to a user at all,
      // e.g. a deleted account). The organizer sending a message now always
      // knows if someone in the list didn't actually get it, instead of a
      // plain success toast that hid the gap.
      const skippedNote = res.skipped > 0 ? ` · ${t("wb.someSkippedNoEmail").replace("{count}", res.skipped)}` : "";
      toast({ title: t("wb.messageSent"), description: `${res.notified} ${t("comp.users")}${skippedNote}` });
      setMessagingFor(null);
      setMessageText("");
    } catch (e) {
      toast({ title: t("wb.errorSending"), description: e.message, variant: "destructive" });
    } finally {
      setSendingMessage(false);
    }
  }

  // v2.94 — manual drag-and-drop reordering of the participants list. The
  // organizer's own numbers used to shift on every edit (v2.90); now the
  // ONLY way list_order_at ever changes is this explicit reorder — turning
  // the switch on drafts the current order, dragging rearranges the draft,
  // and turning the switch back off is itself the save (same "switch off =
  // save" pattern as AdminSetup.jsx's menu reorder, v2.88), writing fresh,
  // strictly increasing list_order_at timestamps (1s apart, so they always
  // sort in the intended order regardless of clock resolution) for every
  // registration via a single bulk update.
  function startParticipantsReorder(orderedRegs) {
    setParticipantsOrderDraft(orderedRegs.map((r) => r.id));
    setReorderParticipants(true);
  }

  async function finishParticipantsReorder() {
    setReorderParticipants(false);
    const toSave = participantsOrderDraft;
    setParticipantsOrderDraft(null);
    if (!toSave || toSave.length === 0) return;
    setSavingParticipantsOrder(true);
    try {
      const base = Date.now();
      const records = toSave.map((id, i) => ({ id, list_order_at: new Date(base + i * 1000).toISOString() }));
      await base44.entities.CompetitionRegistration.bulkUpdate(records);
      toast({ title: t("wb.participantsOrderSaved") });
      await load();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: e.message, variant: "destructive" });
    } finally {
      setSavingParticipantsOrder(false);
    }
  }

  function onParticipantsDragEnd(result) {
    const { source, destination } = result;
    if (!destination || source.index === destination.index) return;
    setParticipantsOrderDraft((prev) => {
      if (!prev) return prev;
      const next = prev.slice();
      const [moved] = next.splice(source.index, 1);
      next.splice(destination.index, 0, moved);
      return next;
    });
  }

  // v2.94 — opening the dialog for a (possibly different) competition
  // always starts with reorder mode off and no leftover draft, so a draft
  // built for one competition's registrations can never be saved against
  // another's.
  function openParticipants(comp) {
    setParticipantsFor(comp);
    setReorderParticipants(false);
    setParticipantsOrderDraft(null);
    // v3.09 — seed the inline results draft from what's actually saved,
    // one weight-string array per registration (blank = not weighed in
    // yet), same shape openEditReg used to build for the old per-participant
    // dialog.
    const roundsCount = Math.max(1, comp.rounds_count || 1);
    const draft = {};
    const scale = {};
    const status = {};
    regsFor(comp.id).forEach((r) => {
      const results = parseCatchResults(r.catch_results);
      status[r.id] = Array.from({ length: roundsCount }, (_, i) => parseRoundStatus(r.round_status)[i] || ""); // v7.050
      draft[r.id] = Array.from({ length: roundsCount }, (_, i) => (
        results[i] != null ? String(results[i]) : ""
      ));
      // v3.69 — same seeding, for the parallel "Кантарни риби" field.
      const scaleResults = parseCatchResults(r.catch_results_scale);
      scale[r.id] = Array.from({ length: roundsCount }, (_, i) => (
        scaleResults[i] != null ? String(scaleResults[i]) : ""
      ));
    });
    setResultsDraft(draft);
    setScaleDraft(scale);
    setStatusDraft(status);
  }

  function closeParticipants() {
    setParticipantsFor(null);
    setReorderParticipants(false);
    setParticipantsOrderDraft(null);
    setResultsDraft({});
    setScaleDraft({});
    setStatusDraft({});
    // v3.25 — these two dialogs stack on top of the participants dialog
    // (see the buttons/handlers above); clear them too so a stale target
    // never lingers if the participants dialog itself gets closed first.
    setParticipantsImageTarget(null);
    setDrawResultsImageTarget(null);
  }

  // v3.09 — one round's weight input for one participant, edited in place
  // in the participants list (see ParticipantRow below). Purely local until
  // "Запази" (saveParticipantsResults) actually writes it.
  function updateResultDraft(regId, index, value) {
    setResultsDraft((d) => {
      const arr = (d[regId] || []).slice();
      arr[index] = value;
      return { ...d, [regId]: arr };
    });
  }

  // v3.69 — same as updateResultDraft above, for the parallel "Кантарни
  // риби" field (scaleDraft).
  function updateScaleDraft(regId, index, value) {
    setScaleDraft((d) => {
      const arr = (d[regId] || []).slice();
      arr[index] = value;
      return { ...d, [regId]: arr };
    });
  }

  // v7.050 — the status of one participant in one round (see competitionResults.js, parseRoundStatus)
  function updateStatusDraft(regId, index, value) {
    setStatusDraft((d) => {
      const arr = (d[regId] || []).slice();
      arr[index] = value;
      return { ...d, [regId]: arr };
    });
  }

  // v3.09 — commits every changed inline result in one bulk call (only
  // registrations whose draft actually differs from what's saved, so an
  // organizer who only touched one participant's weight doesn't churn
  // updated_at on everyone else's row too), then closes the dialog — same
  // "Запази"/"Отказ" pair, both of which close it, since it no longer closes
  // on outside click/Escape (see the DialogContent props below).
  async function saveParticipantsResults() {
    if (!participantsFor) return;
    setSavingResults(true);
    try {
      const regs = regsFor(participantsFor.id);
      const updates = [];
      for (const r of regs) {
        const draft = resultsDraft[r.id];
        const scale = scaleDraft[r.id];
        const statuses = statusDraft[r.id];
        if (!draft && !scale && !statuses) continue;
        const update = { id: r.id };
        let changed = false;
        if (draft) {
          const newStr = stringifyCatchResults(draft);
          const oldStr = JSON.stringify(parseCatchResults(r.catch_results));
          if (newStr !== oldStr) { update.catch_results = newStr; changed = true; }
        }
        // v3.69 — same diff-and-only-write-if-changed logic, for the
        // parallel "Кантарни риби" field.
        if (scale) {
          const newScaleStr = stringifyCatchResults(scale);
          const oldScaleStr = JSON.stringify(parseCatchResults(r.catch_results_scale));
          if (newScaleStr !== oldScaleStr) { update.catch_results_scale = newScaleStr; changed = true; }
        }
        // v7.050 — the status of the rounds: written only when it changed (null clears it)
        if (statuses) {
          const newStatus = stringifyRoundStatus(statuses);
          const oldStatus = stringifyRoundStatus(parseRoundStatus(r.round_status));
          if (newStatus !== oldStatus) { update.round_status = newStatus; changed = true; }
        }
        if (changed) updates.push(update);
      }
      if (updates.length > 0) {
        await base44.entities.CompetitionRegistration.bulkUpdate(updates);
        toast({ title: t("wb.resultsSaved") });
        await load();
      }
      closeParticipants();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: e.message, variant: "destructive" });
    } finally {
      setSavingResults(false);
    }
  }

  // v2.89 — "generate on request" image export for the standings dialog,
  // nothing pre-rendered or stored server-side. v2.91/v2.92 — now drawn
  // entirely by the shared src/lib/standingsImage.js (own canvas rendering
  // of the ranked list, the water body's REAL brochure embedded unchanged
  // at the bottom) instead of an html2canvas screenshot of the dialog — see
  // that module's own comment for the full design rationale.
  async function handleDownloadStandingsImage(comp) {
    setGeneratingImage(true);
    try {
      const roundsCount = Math.max(1, comp.rounds_count || 1);
      await downloadStandingsImage({
        ranked: rankByPenaltyAndWeight(regsFor(comp.id), roundsCount, comp),
        title: comp.title,
        competition: comp,
        waterBody: wbMap[comp.water_body_id],
        filename: `klasirane-${(comp.title || "sastezanie").toLowerCase().replace(/[^a-z0-9а-я]+/gi, "-")}.png`,
        t,
        lang,
      });
    } catch (e) {
      toast({ title: t("comp.errorGeneratingImage"), description: e.message, variant: "destructive" });
    } finally {
      setGeneratingImage(false);
    }
  }

  // v2.94 — "who's registered so far" image, downloadable during
  // registration (independent of whether the competition has a draw or any
  // results yet) so a participant/organizer can show how many people have
  // joined and share it, along with the water body's own brochure, to help
  // promote the competition and the app. Same shared canvas renderer as
  // handleDownloadStandingsImage above (see standingsImage.js), just fed
  // the raw registrations instead of a ranked list — ordering/numbering by
  // registration order happens inside downloadParticipantsImage itself.
  // v3.25 — now takes the same optional contact-text line the brochure
  // download offers (collected by BrochureContactDialog, see the button's
  // onClick below and the dialog render near the end of this component) —
  // it's passed straight through to the brochure embedded at the bottom of
  // this image.
  async function handleDownloadParticipantsImage(comp, contactText) {
    setGeneratingParticipantsImage(true);
    try {
      await downloadParticipantsImage({
        registrations: regsFor(comp.id),
        title: comp.title,
        competition: comp,
        waterBody: wbMap[comp.water_body_id],
        filename: `uchastnici-${(comp.title || "sastezanie").toLowerCase().replace(/[^a-z0-9а-я]+/gi, "-")}.png`,
        t,
        lang,
        contactText,
      });
      setParticipantsImageTarget(null);
    } catch (e) {
      toast({ title: t("comp.errorGeneratingImage"), description: e.message, variant: "destructive" });
    } finally {
      setGeneratingParticipantsImage(false);
    }
  }

  // v3.07 — "who drew which box" image, downloadable once drawLotsFor has
  // run — see this module's own request/rationale on that function. Shown
  // right next to "Изтегли CSV" in the participants dialog footer, only
  // once at least one registration has a drawn box (see the button's own
  // conditional render below), so there's never an empty/pointless image.
  // v3.25 — same contactText addition as handleDownloadParticipantsImage
  // above, same reasoning.
  async function handleDownloadDrawResultsImage(comp, contactText) {
    setGeneratingDrawResultsImage(true);
    try {
      await downloadDrawResultsImage({
        registrations: regsFor(comp.id),
        title: comp.title,
        competition: comp,
        waterBody: wbMap[comp.water_body_id],
        filename: `zhrebiy-${(comp.title || "sastezanie").toLowerCase().replace(/[^a-z0-9а-я]+/gi, "-")}.png`,
        t,
        lang,
        contactText,
      });
      setDrawResultsImageTarget(null);
    } catch (e) {
      toast({ title: t("comp.errorGeneratingImage"), description: e.message, variant: "destructive" });
    } finally {
      setGeneratingDrawResultsImage(false);
    }
  }

  // v2.94 — "assign an owner to a water body the admin created/still owns"
  // — same pattern as AdminTraders.jsx's own reassignOwner/grantMerchantRole
  // (look a registered user up by email, PATCH created_by_id through the
  // dedicated admin-only endpoint since it's excluded from the generic
  // entity-update path, then fold "water_owner" into their roles), just
  // reachable from here too since admin already manages every water body
  // from this page (v2.78) — see this file's own isAdmin comment above.
  async function grantMerchantRole(userId) {
    if (!userId) return;
    try {
      const users = await base44.asServiceRole.entities.User.filter({ id: userId });
      const u = users && users[0];
      if (!u) return;
      const currentRoles = effectiveRoles(u);
      const newRoles = currentRoles.includes("water_owner") ? currentRoles : [...currentRoles, "water_owner"];
      const newRole = highestRole(newRoles);
      await base44.asServiceRole.entities.User.update(u.id, { roles: newRoles, role: newRole });
    } catch (e) {
      console.error("Failed to grant merchant role:", e);
    }
  }

  async function reassignWaterBodyOwner(wb) {
    const email = (reassignOwnerEmail[wb.id] || "").trim();
    if (!email) return;
    setReassigningOwnerId(wb.id);
    try {
      const users = await base44.entities.User.filter({ email });
      const target = users && users[0];
      if (!target) {
        toast({ title: t("at.userNotFound"), variant: "destructive" });
        return;
      }
      await base44.admin.merchants.reassignOwner("water_body", wb.id, target.id);
      await grantMerchantRole(target.id);
      toast({ title: t("at.ownerChanged") });
      setReassignOwnerEmail((f) => ({ ...f, [wb.id]: "" }));
      await load();
    } catch (e) {
      toast({ title: t("wb.errorLoading"), description: e.message, variant: "destructive" });
    } finally {
      setReassigningOwnerId("");
    }
  }

  async function markTransferred(regId, type) {
    try {
      if (type === "competition") {
        await base44.entities.CompetitionRegistration.update(regId, { payment_status: "transferred" });
      } else {
        await base44.entities.SectorReservation.update(regId, { payment_status: "transferred" });
      }
      toast({ title: t("wb.markedTransferred") });
      await load();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-cyan-600 rounded-full animate-spin" />
      </div>
    );
  }

  const pendingWb = waterBodies.filter((w) => w.status === "pending");
  // v4.027 — every merchant is listed (approved, pending, rejected), the ones
  // waiting for approval first.
  const selectedWb = waterBodies.find((w) => w.id === selectedWbId) || null;
  const filteredWb = sortPendingFirst(
    waterBodies.filter((w) => (!countryFilter || w.country === countryFilter) && matchesSearch(w, wbSearch, ["location"]))
  );

  const wbMap = {};
  waterBodies.forEach((w) => { wbMap[w.id] = w; });
  const compMap = {};
  competitions.forEach((c) => { compMap[c.id] = c; });
  const pendingTransfers = [];
  registrations.forEach((r) => {
    if (r.payment_status === "paid" && r.status === "active") {
      const comp = compMap[r.competition_id];
      const wb = comp ? wbMap[comp.water_body_id] : null;
      if (wb && comp) {
        pendingTransfers.push({
          type: "competition",
          id: r.id,
          title: comp.title,
          wbName: wb.name,
          payer: r.participant_name,
          amount: comp.fee || 0,
          iban: wb.iban,
        });
      }
    }
  });
  // v2.77 — sector-reservation entries removed from this list: reservations
  // no longer go through any in-app payment step (see SectorReservations.jsx
  // and payment.js), so payment_status on a SectorReservation never becomes
  // "paid" anymore and this branch would never match going forward. Left
  // only for competition entry fees below, which still use their own
  // separate Revolut payment step in Competitions.jsx (out of scope for
  // this change).

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Settings2 className="w-6 h-6 text-cyan-600 shrink-0" />
          <h1 className="text-xl font-bold text-slate-800 dark:text-foreground truncate">{t("wb.myWaterBodies")}</h1>
        </div>
        <Link
          to="/merchant-request?type=water_body&auto=1"
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 text-white text-sm font-medium hover:bg-cyan-700 min-h-[44px] shrink-0"
        >
          <PlusCircle className="w-4 h-4" /> {t("mr.register")}
        </Link>
      </div>

      {pendingTransfers.length > 0 && (
        <div className="rounded-2xl bg-cyan-50 border-2 border-cyan-300 dark:bg-cyan-900/20 dark:border-cyan-700 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-5 h-5 text-cyan-600" />
            <h2 className="font-bold text-cyan-800 dark:text-cyan-400">{t("wb.pendingTransfers")} ({pendingTransfers.length})</h2>
          </div>
          <p className="text-xs text-cyan-700 dark:text-cyan-300">{t("wb.pendingTransfersDesc")}</p>
          <div className="space-y-2">
            {pendingTransfers.map((tr) => (
              <div key={tr.type + tr.id} className="rounded-xl bg-white dark:bg-card border border-cyan-200 dark:border-cyan-800 p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-slate-800 dark:text-foreground">{tr.title}</p>
                    <p className="text-xs text-slate-500 dark:text-muted-foreground">{tr.wbName} • {tr.payer}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-emerald-600">{tr.amount} €</p>
                  </div>
                </div>
                {tr.iban && (
                  <div className="flex items-center gap-2 rounded-lg bg-slate-50 dark:bg-accent p-2">
                    <Landmark className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <code className="flex-1 text-xs font-mono break-all">{tr.iban}</code>
                    <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(tr.iban); toast({ title: t("wb.ibanCopied") }); }} className="min-h-[36px] text-xs">{t("wb.copy")}</Button>
                  </div>
                )}
                <Button size="sm" onClick={() => markTransferred(tr.id, tr.type)} className="w-full bg-cyan-600 hover:bg-cyan-700 min-h-[40px] text-xs">
                  <ArrowRightLeft className="w-3.5 h-3.5 mr-1" /> {t("wb.markTransferred")}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {isAdmin && <PendingMerchantApprovals type="water_body" onChanged={load} />}

      {!isAdmin && pendingWb.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 dark:bg-amber-900/20 dark:border-amber-800 p-4 space-y-2">
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-400">{t("wb.pendingApproval")}</p>
          {pendingWb.map((w) => (
            <div key={w.id} className="text-sm text-amber-700 dark:text-amber-300">
              {w.name} — {w.location}
            </div>
          ))}
        </div>
      )}

      {waterBodies.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Waves className="w-12 h-12 text-slate-200 mb-3" />
          <p className="text-slate-400 text-sm">{t("wb.noWaterBodies")}</p>
        </div>
      ) : !selectedWb ? (
        <div className="space-y-3">
          <MerchantSearchInput value={wbSearch} onChange={setWbSearch} />
          <CountryFilterSelect value={countryFilter} onChange={setCountryFilter} />
          {filteredWb.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6">{t("mbe.noResults")}</p>
          ) : (
            filteredWb.map((w) => (
              <MerchantRow
                key={w.id}
                name={w.name}
                logoUrl={w.logo_url}
                subtitle={w.location}
                onClick={() => setSelectedWbId(w.id)}
                badges={<MerchantStatusBadge status={w.status} isActive />}
              />
            ))
          )}
        </div>
      ) : (
        [selectedWb].map((wb) => {
          const wbComps = competitions.filter((c) => c.water_body_id === wb.id);
          return (
            <div key={wb.id} className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm space-y-3">
              <button
                type="button"
                onClick={() => setSelectedWbId("")}
                className="inline-flex items-center gap-1 text-sm text-cyan-600 hover:underline"
              >
                <ArrowLeft className="w-4 h-4" /> {t("common.back")}
              </button>
              <MerchantBanner
                name={wb.name}
                description={wb.ad_description}
                logoUrl={wb.logo_url}
                logoSize={wb.logo_size || "auto"}
                bg={wb.banner_bg}
              />
              {/* v2.86 — name/location on its own full-width row, action
                  buttons in a SEPARATE row right below it (not beside the
                  name). Previously this was one "justify-between" row with
                  name on the left and buttons on the right, which squeezed
                  the buttons into whatever narrow space was left next to the
                  name — on a phone that meant 4 buttons fighting for ~120px,
                  wrapping into a cramped, hard-to-tap column. Stacking them
                  gives the button row the FULL card width to wrap in, same
                  pattern already used for each competition card's own button
                  row below. */}
              <div className="space-y-2">
                <div className="min-w-0">
                  <h2 className="font-bold text-slate-800 dark:text-foreground break-words">{wb.name}</h2>
                  <p className="text-xs text-slate-400">{wb.location}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => openEditForm(wb)} size="sm" variant="outline" className="min-h-[40px]">
                    <Pencil className="w-4 h-4 mr-1" /> {t("wb.edit")}
                  </Button>
                  <Button onClick={() => openCompForm(wb)} size="sm" className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]">
                    <PlusCircle className="w-4 h-4 mr-1" /> {t("wb.competition")}
                  </Button>
                  <Button onClick={() => openSectorForm(wb)} size="sm" variant="outline" className="min-h-[40px]">
                    <CalendarCheck className="w-4 h-4 mr-1" /> {t("wb.sectors")}
                  </Button>
                  <Button onClick={() => setCardsFor(wb)} size="sm" variant="outline" className="min-h-[40px]" data-testid={`cards-btn-${wb.id}`}>
                    <Ticket className="w-4 h-4 mr-1" /> {t("cd.manage")}
                  </Button>
                  <Button onClick={() => setBoxMapFor(wb)} size="sm" variant="outline" className="min-h-[40px]">
                    <MapIcon className="w-4 h-4 mr-1" /> {t("bm.open")}
                  </Button>
                  <Button
                    onClick={() => setBrochureTarget(wb)}
                    size="sm"
                    variant="outline"
                    disabled={downloadingId === wb.id}
                    className="min-h-[40px]"
                  >
                    {downloadingId === wb.id ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}
                    {t("tv.downloadBrochure")}
                  </Button>
                  <Button onClick={() => setRegistrationsTarget(wb)} size="sm" variant="outline" className="min-h-[40px]">
                    <Users className="w-4 h-4 mr-1" />
                    {t("mr.registrations")}
                    {Number.isFinite(merchantRegCounts[wb.id]) && (
                      <span className="ml-1 text-slate-400">({merchantRegCounts[wb.id]})</span>
                    )}
                  </Button>
                  <Button
                    onClick={() => deleteWaterBody(wb)}
                    size="sm"
                    variant="outline"
                    disabled={deletingWbId === wb.id}
                    className="min-h-[40px] text-red-600 hover:text-red-700 border-red-200 hover:border-red-300 dark:text-red-400 dark:border-red-900/40"
                  >
                    {deletingWbId === wb.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  </Button>
                </div>
                {/* v2.94 — admin-only "assign an owner" control, e.g. for a
                    water body the admin created/still owns in advance
                    (before the real trader signs up) — same email-lookup +
                    reassign endpoint AdminTraders.jsx already uses, just
                    reachable here too since admin already manages every
                    water body from this page (v2.78). Not shown to a
                    non-admin owner viewing their own water body. */}
                {isAdmin && (
                  <div className="rounded-xl bg-slate-50 dark:bg-accent p-3 space-y-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-muted-foreground flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5" /> {t("at.reassignOwner")}
                    </p>
                    <div className="flex gap-2">
                      <Input
                        type="email"
                        placeholder={t("at.ownerEmailPlaceholder")}
                        value={reassignOwnerEmail[wb.id] || ""}
                        onChange={(e) => setReassignOwnerEmail((f) => ({ ...f, [wb.id]: e.target.value }))}
                        className="min-h-[40px] text-sm"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reassigningOwnerId === wb.id || !reassignOwnerEmail[wb.id]}
                        onClick={() => reassignWaterBodyOwner(wb)}
                        className="min-h-[40px] shrink-0"
                      >
                        {reassigningOwnerId === wb.id ? <Loader2 className="w-4 h-4 animate-spin" /> : t("at.change")}
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {wbComps.length === 0 ? (
                <p className="text-xs text-slate-400">{t("wb.noActiveCompetitions")}</p>
              ) : (
                <div className="space-y-2">
                  {wbComps.map((c) => {
                    const regs = regsFor(c.id);
                    // v6.093 — a round of a league that this user does not organize (the owner of the water body): a summary only
                    const restricted = !canDrawLots(c, leaguesList, user, hasRole(user, "admin"));
                    return (
                      <div key={c.id} className="rounded-xl bg-slate-50 dark:bg-accent p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-sm text-slate-800 dark:text-foreground truncate">{c.title}</p>
                            <p className="text-xs text-slate-400">{formatDate(c.date, lang)}</p>
                          </div>
                          <span className={`text-xs px-2 py-0.5 rounded-full ${
                            c.status === "open"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                              : "bg-slate-200 text-slate-600 dark:bg-accent dark:text-muted-foreground"
                          }`}>
                            {c.status === "open" ? t("wb.open") : t("wb.closed")}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 mt-2 text-xs text-slate-500 dark:text-muted-foreground">
                          <span className="flex items-center gap-1"><Users className="w-3 h-3" /> {regs.filter((r) => r.slot_type === "main").length}/{c.max_participants}</span>
                          <span className="flex items-center gap-1"><Medal className="w-3 h-3" /> {regs.filter((r) => r.slot_type === "reserve").length}/{c.max_reserves}</span>
                          {needsApproval(c) && pendingFor(c.id).length > 0 && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" data-testid="pending-badge">{t("ap.badge")} · {pendingFor(c.id).length}</span>}
                          {c.scoring_system === "fipsed" && <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400" data-testid="fipsed-badge">{t("sc.fipsed")}</span>}
                          {c.scoring_system === "french" && <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400" data-testid="french-badge">{t("sc.badge")}</span>}
                          {isTeamComp(c) && <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" data-testid="team-badge">{t("team.badge")} · {parseTeamConfig(c.team_config).size}</span>}
                          {c.league_id && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" data-testid="league-badge">{t("lg.badge")} · {t("lg.roundShort")}{c.league_round || "?"}</span>}
                        </div>
                        {!restricted && <FrenchSectorWarning comp={c} sectors={parseSectorsConfig(c.sectors_config)} regs={regs} className="mt-2" />}
                        {restricted ? (
                          /* v6.093 — a round of a league: the participants, the draw and the settings belong to the organizer of the league; the owner of the
                             water body sees only how many people are coming, on which boxes and when */
                          <div className="mt-2 rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50/60 dark:bg-amber-900/10 p-2.5 space-y-1 text-xs text-slate-600 dark:text-muted-foreground" data-testid="league-round-summary">
                            <p className="font-medium text-amber-900 dark:text-amber-300">{(leaguesList.find((l) => l.id === c.league_id) || {}).name || t("lg.badge")} · {t("lg.roundShort")}{c.league_round || "?"}</p>
                            <p>{t("lgd.registered")}: <b>{regs.length}</b> · {t("lgd.period")}: {formatDate(c.date, lang)}</p>
                            {parseSectorsConfig(c.sectors_config).length > 0 && (
                              <p>{t("lgd.boxesOfRound")}: {parseSectorsConfig(c.sectors_config).map((s) => `${s.name} (${s.boxes.length})`).join(" · ")}</p>
                            )}
                            {regs.some((r) => r.assigned_box != null && r.assigned_box !== "") && (
                              <p data-testid="occupied-boxes">{t("lgd.occupied")}: {Object.entries(regs.filter((r) => r.assigned_box != null && r.assigned_box !== "").reduce((m, r) => { const k = r.assigned_sector || "—"; (m[k] = m[k] || []).push(r.assigned_box); return m; }, {})).map(([s, b]) => `${s}: ${b.join(", ")}`).join(" · ")}</p>
                            )}
                            <p className="text-slate-400">{t("lgd.ownerNote")}</p>
                          </div>
                        ) : (
                        <div className="flex flex-wrap gap-2 mt-2">
                          <Button variant="outline" size="sm" onClick={() => openEditCompForm(c)} className="min-h-[36px] text-xs">
                            <Pencil className="w-3.5 h-3.5 mr-1" /> {t("wb.edit")}
                          </Button>
                          {/* v6.008 — the times (timers) of the race, apart from the form: the draw stays as it is */}
                          <Button variant="outline" size="sm" onClick={() => openTimersForm(c)} className="min-h-[36px] text-xs" data-testid="timers-btn">
                            <Clock className="w-3.5 h-3.5 mr-1" /> {t("ct.editBtn")}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openParticipants(c)}
                            disabled={regs.length === 0}
                            className="min-h-[36px] text-xs"
                          >
                            <ClipboardList className="w-3.5 h-3.5 mr-1" /> {t("wb.participants")} ({regs.length})
                          </Button>
                          {isTeamComp(c) && (
                            <Button variant="outline" size="sm" onClick={() => setTeamsFor(c)} className="min-h-[36px] text-xs" data-testid="teams-btn">
                              <Users className="w-3.5 h-3.5 mr-1" /> {t("team.manage")} ({parseTeamConfig(c.team_config).teams.length})
                            </Button>
                          )}
                          <Button variant="outline" size="sm" onClick={() => drawLotsFor(c)} className="min-h-[36px] text-xs">
                            <Shuffle className="w-3.5 h-3.5 mr-1" /> {t("wb.drawLots")}
                          </Button>
                          {isDrawnComp(c.id) && (
                            <>
                              <Button variant="outline" size="sm" onClick={() => cancelDrawFor(c, true)} className="min-h-[36px] text-xs" data-testid="redraw-btn">
                                <RotateCcw className="w-3.5 h-3.5 mr-1" /> {t("dc.redo")}
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => cancelDrawFor(c)} className="min-h-[36px] text-xs text-red-600 dark:text-red-400" data-testid="cancel-draw-btn">
                                <X className="w-3.5 h-3.5 mr-1" /> {t("dc.cancel")}
                              </Button>
                            </>
                          )}
                          <Button variant="outline" size="sm" onClick={() => openCloneCompForm(wb, c)} className="min-h-[36px] text-xs">
                            <Copy className="w-3.5 h-3.5 mr-1" /> {t("wb.cloneCompetition")}
                          </Button>
                          {c.status === "open" ? (
                            <Button variant="outline" size="sm" onClick={() => closeCompetition(c)} className="min-h-[36px] text-xs">
                              {t("wb.closeRegistration")}
                            </Button>
                          ) : (
                            <Button variant="outline" size="sm" onClick={() => reopenCompetition(c)} className="min-h-[36px] text-xs">
                              <RotateCcw className="w-3.5 h-3.5 mr-1" /> {t("wb.reopenCompetition")}
                            </Button>
                          )}
                          {/* v2.91 — only offered once registration is
                              closed, so a live/open competition can't be
                              destroyed by mistake with one click. */}
                          {c.status === "closed" && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => deleteClosedCompetition(c)}
                              disabled={deletingCompId === c.id}
                              className="min-h-[36px] text-xs text-red-600 hover:text-red-700 border-red-200 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-900/20"
                            >
                              {deletingCompId === c.id ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Trash2 className="w-3.5 h-3.5 mr-1" />}
                              {t("wb.deleteCompetition")}
                            </Button>
                          )}
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {(() => {
                const wbSectAvail = sectAvailFor(wb.id);
                // v3.143 — local calendar "today" (toISOString would be UTC
                // and flip the day a few hours early/late in Bulgaria).
                const nowD = new Date();
                const todayIso = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, "0")}-${String(nowD.getDate()).padStart(2, "0")}`;
                const periodEnd = (x) => x.end_date || x.date;
                const filterOn = !!(periodFrom || periodTo);
                const pastCount = wbSectAvail.filter((x) => periodEnd(x) < todayIso).length;
                const visibleAvail = filterOn
                  ? wbSectAvail.filter((x) => (!periodFrom || periodEnd(x) >= periodFrom) && (!periodTo || x.date <= periodTo))
                  : wbSectAvail.filter((x) => periodEnd(x) >= todayIso);
                return wbSectAvail.length === 0 ? (
                  <p className="text-xs text-slate-400">{t("wb.noOpenSectors")}</p>
                ) : (
                  <div className="space-y-2">
                    {(pastCount > 0 || filterOn) && (
                      <div className="rounded-xl border border-slate-200 dark:border-border p-2 space-y-1.5">
                        <div className="flex flex-wrap items-end gap-2">
                          <div>
                            <Label className="text-[11px] text-slate-500">{t("wb.periodFrom")}</Label>
                            <DatePicker value={periodFrom} max={periodTo || undefined} onChange={setPeriodFrom} className="min-h-[36px] h-9 text-xs w-[9.5rem]" />
                          </div>
                          <div>
                            <Label className="text-[11px] text-slate-500">{t("wb.periodTo")}</Label>
                            <DatePicker value={periodTo} min={periodFrom || undefined} onChange={setPeriodTo} className="min-h-[36px] h-9 text-xs w-[9.5rem]" />
                          </div>
                          {filterOn && (
                            <Button type="button" variant="outline" size="sm" className="min-h-[36px] text-xs" onClick={() => { setPeriodFrom(""); setPeriodTo(""); }}>
                              <X className="w-3.5 h-3.5 mr-1" />{t("wb.periodClear")}
                            </Button>
                          )}
                        </div>
                        {!filterOn && pastCount > 0 && (
                          <p className="text-[11px] text-slate-400">{t("wb.pastHidden").replace("{count}", pastCount)}</p>
                        )}
                      </div>
                    )}
                    {visibleAvail.length === 0 && (
                      <p className="text-xs text-slate-400">{filterOn ? t("wb.noPeriodsInRange") : t("wb.noCurrentPeriods")}</p>
                    )}
                    {visibleAvail.map((a) => {
                      const sRes = sectResFor(a.id);
                      // v3.14 — was formatDate (always appended a bogus
                      // hour:minute — see formatDateOnly's own comment
                      // above for why). This card's date range is a pure
                      // calendar range with no time of its own; the water
                      // body's REAL hours are a.working_hours, shown below.
                      const isMultiDay = a.end_date && a.end_date !== a.date;
                      const showCalendar = isMultiDay && calendarView[a.id];
                      return (
                        <div key={a.id} className="rounded-xl bg-slate-50 dark:bg-accent p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-medium text-sm text-slate-800 dark:text-foreground">{isMultiDay ? `${formatDateOnly(a.date, lang)} – ${formatDateOnly(a.end_date, lang)}` : formatDateOnly(a.date, lang)}</p>
                              <div className="flex items-center gap-3 mt-1 text-xs text-slate-500 dark:text-muted-foreground">
                                <span className="flex items-center gap-1"><Users className="w-3 h-3" /> {sRes.length}/{a.total_sectors} {t("wb.reserved")}</span>
                                {a.fee_per_person > 0 && <span className="text-emerald-600 dark:text-emerald-400 font-medium">{a.fee_per_person} €</span>}
                              </div>
                              {/* v3.14 — the period's own working hours
                                  (pre-filled from the water body's default
                                  when opened, editable per period), not
                                  shown anywhere on this owner-facing card
                                  before — only the customer-facing
                                  SectorReservations.jsx had it. */}
                              {a.working_hours && (
                                <div className="flex items-center gap-1 mt-1 text-xs text-slate-500 dark:text-muted-foreground">
                                  <Clock className="w-3 h-3" /> {a.working_hours}
                                </div>
                              )}
                              {/* v6.124 - the rule of prepayment of this period */}
                              {parsePrepay(a.prepay_config).mode !== "none" && (
                                <div className="flex items-center gap-1 mt-1 text-xs text-amber-700 dark:text-amber-400" data-testid="prepay-summary">
                                  {t("pp.summary").replace("{what}", prepaySummary(parsePrepay(a.prepay_config), lang, t)).replace("{n}", String(parsePrepay(a.prepay_config).hours))}
                                </div>
                              )}
                            </div>
                            <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${
                              a.status === "open"
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                                : "bg-slate-200 text-slate-600 dark:bg-accent dark:text-muted-foreground"
                            }`}>
                              {a.status === "open" ? t("wb.open") : t("wb.closed")}
                            </span>
                          </div>
                          {/* v3.14 — list/calendar toggle, multi-day periods
                              only (a single day already IS one "day view";
                              a calendar grid for it would just be one cell). */}
                          {isMultiDay && (
                            <div className="flex items-center gap-1 mt-2">
                              <Button
                                type="button"
                                variant={showCalendar ? "outline" : "secondary"}
                                size="sm"
                                onClick={() => setCalendarView((m) => ({ ...m, [a.id]: false }))}
                                className="h-7 px-2 text-xs"
                              >
                                <ListIcon className="w-3.5 h-3.5 mr-1" /> {t("wb.viewList")}
                              </Button>
                              <Button
                                type="button"
                                variant={showCalendar ? "secondary" : "outline"}
                                size="sm"
                                onClick={() => setCalendarView((m) => ({ ...m, [a.id]: true }))}
                                className="h-7 px-2 text-xs"
                              >
                                <CalendarIcon className="w-3.5 h-3.5 mr-1" /> {t("wb.viewCalendar")}
                              </Button>
                            </div>
                          )}
                          {sRes.length > 0 && !showCalendar && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {/* v3.07 — the same box number can now legitimately
                                  belong to different people on different days
                                  within a multi-day opening (see
                                  SectorReservations.jsx) — show each
                                  reservation's own date so this doesn't read
                                  as a double-booking of the same box.
                                  v3.11 — phone and approximate arrival time
                                  added: the owner's own explicit ask, so a
                                  no-show in the early hours doesn't get
                                  mistaken for a cancelled reservation when
                                  the customer simply plans to come later. */}
                              {sRes.map((r) => (
                                <span key={r.id} className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400 inline-flex items-center gap-1">
                                  {isMultiDay ? `${formatDateOnly(r.date, lang)} · ` : ""}{t("wb.sector")}.{r.sector_number} — {r.reserved_by_name}{r.reserved_by_phone ? ` · ${r.reserved_by_phone}` : ""}{r.arrival_time ? ` · 🕐 ${r.arrival_time}` : ""}{r.payment_status === "paid" ? " ✓" : " ⏳"}
                                  {r.card_id && <span className="text-emerald-700 dark:text-emerald-400 font-medium" data-testid={`by-card-${r.id}`}>{t("cd.byCard")}</span>}
                                  {r.pay_required && (
                                    <span className={r.payment_status === "paid" ? "text-emerald-700 dark:text-emerald-400 font-medium" : "text-amber-700 dark:text-amber-400 font-medium"} data-testid={`pay-state-${r.id}`}>
                                      {r.payment_status === "paid" ? t("pp.paid") : t("pp.pendingUntil").replace("{when}", formatWhen(r.pay_due_at, lang))}
                                    </span>
                                  )}
                                  {r.pay_required && (
                                    <button type="button" onClick={() => setReservationPaid(r, r.payment_status !== "paid")} data-testid={`pay-toggle-${r.id}`} className="px-1.5 py-0.5 rounded border border-cyan-300 dark:border-cyan-700 hover:bg-cyan-200 dark:hover:bg-cyan-800/40">
                                      {r.payment_status === "paid" ? t("pp.unmarkPaid") : t("pp.markPaid")}
                                    </button>
                                  )}
                                  <button type="button" onClick={() => openEditRes(r, a)} title={t("wb.edit")} className="ml-0.5 p-0.5 rounded hover:bg-cyan-200 dark:hover:bg-cyan-800/40">
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          {showCalendar && (
                            <AvailabilityCalendar avail={a} reservations={sRes} t={t} lang={lang} />
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            <Button variant="outline" size="sm" onClick={() => openEditAvail(a, wb)} className="min-h-[36px] text-xs">
                              <Pencil className="w-3.5 h-3.5 mr-1" /> {t("wb.edit")}
                            </Button>
                            {a.status === "open" && (
                              <Button variant="outline" size="sm" onClick={() => closeSectorAvailability(a)} className="min-h-[36px] text-xs">
                                {t("wb.closeReservations")}
                              </Button>
                            )}
                            {/* v3.14 — delete an old closed period (the site
                                owner's own request) — only once it's closed
                                AND has zero active reservations left; see
                                deleteSectorAvailability's own comment for why
                                a non-empty period can't be offered this. */}
                            {a.status === "closed" && (
                              sRes.length === 0 ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => deleteSectorAvailability(a)}
                                  disabled={deletingAvailId === a.id}
                                  className="min-h-[36px] text-xs text-red-600 hover:text-red-700 border-red-200 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-900/20"
                                >
                                  {deletingAvailId === a.id ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Trash2 className="w-3.5 h-3.5 mr-1" />}
                                  {t("wb.deletePeriod")}
                                </Button>
                              ) : (
                                <span className="text-xs text-slate-400 dark:text-muted-foreground">{t("wb.cannotDeleteHasReservations")}</span>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          );
        })
      )}

      <WaterBodyEditDialog
        wb={editWb}
        open={showEditForm}
        onOpenChange={setShowEditForm}
        onSaved={saveWaterBody}
      />

      <MerchantRegistrationsDialog
        merchantType="water_body"
        merchantId={registrationsTarget?.id}
        merchantName={registrationsTarget?.name}
        open={!!registrationsTarget}
        onOpenChange={(open) => { if (!open) setRegistrationsTarget(null); }}
        onLoaded={(count) => {
          if (registrationsTarget) {
            setMerchantRegCounts((prev) => ({ ...prev, [registrationsTarget.id]: count }));
          }
        }}
      />

      {/* v6.008 — the times of the race only (never touches the draw) */}
      <Dialog open={!!timersFor} onOpenChange={(o) => { if (!o) setTimersFor(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogSaveBar
            title={<>{t("ct.title")} — {timersFor?.title}</>}
            formId="race-times-form"
            saving={timersSaving}
            onCancel={() => setTimersFor(null)}
          />
          <form id="race-times-form" onSubmit={saveTimers} className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("ct.hint")}</p>
            <div className="grid grid-cols-2 gap-3">
              {COMP_KEYS.map((k) => {
                const label = t({ settle: "sesscomp.inputSettle", heavy: "sesscomp.inputHeavy", start: "sesscomp.inputStart", end: "sesscomp.inputEnd" }[k]);
                return (
                  <div key={k} className="space-y-1">
                    <Label className="text-xs text-slate-600 dark:text-muted-foreground">{label}</Label>
                    <TimeField
                      value={timersForm[k] || ""}
                      label={label}
                      className="h-11 text-lg px-3 tabular-nums"
                      onCommit={(v) => setTimersForm((f) => ({ ...f, [k]: v }))}
                    />
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-emerald-700 dark:text-emerald-400">{t("ct.noDrawImpact")}</p>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showCompForm} onOpenChange={(o) => { setShowCompForm(o); if (!o) setCompEditing(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogSaveBar
            title={<>{compEditing ? t("wb.editCompetition") : t("wb.newCompetition")} — {compEditing?.water_body_name || compFor?.name}</>}
            formId="competition-form"
            saveLabel={compEditing ? t("common.save") : t("wb.create")}
            onCancel={() => { setShowCompForm(false); setCompEditing(null); }}
          />
          <form id="competition-form" onSubmit={saveCompetition} className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("wb.titleLabel")} *</Label>
              <Input value={compForm.title} onChange={(e) => setCompForm((f) => ({ ...f, title: e.target.value }))} required className="min-h-[44px]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("wb.fishingType")}</Label>
                <Input
                  value={compForm.fishing_type}
                  onChange={(e) => setCompForm((f) => ({ ...f, fishing_type: e.target.value }))}
                  placeholder={t("wb.fishingTypePlaceholder")}
                  required
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("wb.prizeFund")}</Label>
                <Input value={compForm.prize_fund} onChange={(e) => setCompForm((f) => ({ ...f, prize_fund: e.target.value }))} className="min-h-[44px]" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("wb.participationFee")}</Label>
                <Input type="number" step="any" value={compForm.fee} onChange={(e) => setCompForm((f) => ({ ...f, fee: e.target.value }))} className="min-h-[44px]" />
              </div>
              <div className="space-y-1.5">
                <Label>{t("wb.maxParticipants")}</Label>
                <Input type="number" value={compForm.max_participants} onChange={(e) => setCompForm((f) => ({ ...f, max_participants: e.target.value }))} className="min-h-[44px]" />
              </div>
              <div className="space-y-1.5">
                <Label>{t("wb.maxReserves")}</Label>
                <Input type="number" value={compForm.max_reserves} onChange={(e) => setCompForm((f) => ({ ...f, max_reserves: e.target.value }))} className="min-h-[44px]" />
              </div>
              <div className="space-y-1.5">
                <Label>{t("wb.roundsCount")}</Label>
                <Input type="number" min="1" value={compForm.rounds_count} onChange={(e) => setCompForm((f) => ({ ...f, rounds_count: e.target.value }))} className="min-h-[44px]" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("wb.dateAndTime")} *</Label>
                <DatePicker withTime required value={compForm.date} onChange={(v) => setCompForm((f) => ({ ...f, date: v }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("wb.registrationDeadline")}</Label>
                <DatePicker withTime value={compForm.registration_deadline} onChange={(v) => setCompForm((f) => ({ ...f, registration_deadline: v }))} />
              </div>
            </div>
            {/* v6.005 — the times of the race: every participant gets them as his timers, without typing them */}
            {!compEditing && (
            <div className="space-y-2 rounded-xl border border-slate-200 dark:border-border p-3" data-testid="race-times">
              <div>
                <Label>{t("ct.title")}</Label>
                <p className="text-xs text-slate-500 dark:text-muted-foreground mt-0.5">{t("ct.hint")}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {COMP_KEYS.map((k) => {
                  const label = t({ settle: "sesscomp.inputSettle", heavy: "sesscomp.inputHeavy", start: "sesscomp.inputStart", end: "sesscomp.inputEnd" }[k]);
                  return (
                    <div key={k} className="space-y-1">
                      <Label className="text-xs text-slate-600 dark:text-muted-foreground">{label}</Label>
                      <TimeField
                        value={(compForm.race_times && compForm.race_times[k]) || ""}
                        label={label}
                        className="h-11 text-lg px-3 tabular-nums"
                        onCommit={(v) => setCompForm((f) => ({ ...f, race_times: { ...(f.race_times || {}), [k]: v } }))}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
            )}
            <div className="space-y-1.5">
              <Label>{t("wb.conditions")}</Label>
              <Textarea value={compForm.conditions} onChange={(e) => setCompForm((f) => ({ ...f, conditions: e.target.value }))} rows={3} />
            </div>

            {/* v6.039 — the system of scoring: classic or French (see src/lib/frenchScoring.js) */}
            <div className="space-y-2 rounded-xl border border-slate-200 dark:border-border p-3" data-testid="scoring-system">
              <Label>{t("sc.label")}</Label>
              <div className="grid grid-cols-3 gap-2">
                {["classic", "french", "fipsed"].map((k) => (
                  <label key={k} className={`flex items-center gap-2 min-h-[44px] px-3 rounded-lg border cursor-pointer text-sm ${compForm.scoring_system === k ? "border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-900/20 dark:text-cyan-300" : "border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground"}`}>
                    <input type="checkbox" checked={compForm.scoring_system === k} onChange={() => setCompForm((f) => ({ ...f, scoring_system: k }))} className="h-4 w-4 accent-cyan-600" data-testid={`scoring-${k}`} />
                    {t(`sc.${k}`)}
                  </label>
                ))}
              </div>
              <p className="text-xs text-slate-400 dark:text-muted-foreground">{compForm.scoring_system === "french" ? t("sc.hintFrench") : compForm.scoring_system === "fipsed" ? t("sc.hintFipsed") : t("sc.hintClassic")}</p>
            </div>

            {/* v6.045 — a team competition: teams of N members, the draw of every round (rotation + balance) */}
            <div className="space-y-2 rounded-xl border border-slate-200 dark:border-border p-3" data-testid="team-mode">
              <div className="flex items-center justify-between gap-3">
                <Label className="text-sm text-slate-700 dark:text-foreground cursor-pointer" htmlFor="comp-team-mode">{t("team.mode")}</Label>
                <Switch id="comp-team-mode" checked={!!compForm.team_mode} onCheckedChange={(checked) => setCompForm((f) => ({ ...f, team_mode: checked }))} />
              </div>
              {compForm.team_mode && (
                <>
                  <div className="flex items-center gap-2">
                    <Label className="text-xs text-slate-600 dark:text-muted-foreground">{t("team.size")}</Label>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={MIN_TEAM_SIZE}
                      max={MAX_TEAM_SIZE}
                      step={1}
                      value={compForm.team_size}
                      onChange={(e) => setCompForm((f) => ({ ...f, team_size: e.target.value }))}
                      onBlur={() => setCompForm((f) => ({ ...f, team_size: String(Math.min(MAX_TEAM_SIZE, Math.max(MIN_TEAM_SIZE, Math.round(Number(f.team_size)) || 3))) }))}
                      className="w-24 min-h-[44px] text-base"
                      data-testid="team-size"
                    />
                  </div>
                  <p className="text-xs text-slate-400 dark:text-muted-foreground">{t("team.hintMode")}</p>
                  {compForm.sectors.filter((x) => x.name && x.name.trim()).length !== Math.round(Number(compForm.team_size)) && (
                    <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="team-size-warn">{t("team.sectorsWarn").replace("{n}", String(compForm.team_size))}</p>
                  )}
                </>
              )}
            </div>

            {/* v6.038 — visibility of the competition and of its live view for all the users of the app */}
            <div className="space-y-2" data-testid="comp-visibility">
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50">
                <Label className="text-sm text-slate-700 dark:text-foreground cursor-pointer" htmlFor="comp-visible-all">{t("wb.visibleAll")}</Label>
                <Switch id="comp-visible-all" checked={compForm.visible_all !== false} onCheckedChange={(checked) => setCompForm((f) => ({ ...f, visible_all: checked }))} />
              </div>
              <p className="text-xs text-slate-400 dark:text-muted-foreground">{t("wb.visibleAllHint")}</p>
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50">
                <Label className="text-sm text-slate-700 dark:text-foreground cursor-pointer" htmlFor="comp-live-all">{t("wb.liveAll")}</Label>
                <Switch id="comp-live-all" checked={compForm.live_all === true} onCheckedChange={(checked) => setCompForm((f) => ({ ...f, live_all: checked }))} />
              </div>
              <p className="text-xs text-slate-400 dark:text-muted-foreground">{t("wb.liveAllHint")}</p>
              {/* v7.051 — the device of a participant by the rules of FIPS */}
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50" data-testid="comp-fips-device">
                <Label className="text-sm text-slate-700 dark:text-foreground cursor-pointer" htmlFor="comp-fips-device">{t("fips.label")}</Label>
                <Switch id="comp-fips-device" checked={compForm.fips_device === true} onCheckedChange={(checked) => setCompForm((f) => ({ ...f, fips_device: checked }))} />
              </div>
              <p className="text-xs text-slate-400 dark:text-muted-foreground">{t("fips.hint")}</p>
            </div>

            {/* v6.091 — every registration waits for the approval of the organizer; a club / an association lists its own members */}
            <div className="space-y-2" data-testid="comp-approval">
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50">
                <Label className="text-sm text-slate-700 dark:text-foreground cursor-pointer" htmlFor="comp-approval-mode">{t("ap.toggle")}</Label>
                <Switch id="comp-approval-mode" checked={compForm.approval_mode === "manual"} onCheckedChange={(checked) => setCompForm((f) => ({ ...f, approval_mode: checked ? "manual" : "" }))} />
              </div>
              <p className="text-xs text-slate-400 dark:text-muted-foreground">{t("ap.hint")}</p>
              {compForm.approval_mode === "manual" && (
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-700 dark:text-foreground">{t("ap.members")}</Label>
                  <Textarea value={compForm.member_text} onChange={(e) => setCompForm((f) => ({ ...f, member_text: e.target.value }))} rows={4} data-testid="member-list-input" />
                  <p className="text-xs text-slate-400 dark:text-muted-foreground">{t("ap.membersHint")}</p>
                </div>
              )}
            </div>

            {/* v7.048 — the sponsor banners of this competition (several change every few seconds; not charged for now) */}
            <SponsorBannersEditor value={compForm.sponsors} onChange={(v) => setCompForm((f) => ({ ...f, sponsors: v }))} testid="comp-sponsors" />

            {/* v3.165 — announce the new competition to all users. Only when
                creating (editing never re-sends); users who switched
                competition notifications off are skipped server-side. */}
            {!compEditing && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50">
                  <Label className="text-sm text-slate-700 dark:text-foreground cursor-pointer" htmlFor="comp-notify-users">
                    {t("wb.notifyAllUsers")}
                  </Label>
                  <Switch
                    id="comp-notify-users"
                    checked={!!compForm.notify_users}
                    onCheckedChange={(checked) => setCompForm((f) => ({ ...f, notify_users: checked }))}
                  />
                </div>
                <p className="text-xs text-slate-400 dark:text-muted-foreground">{t("wb.notifyAllUsersHint")}</p>
              </div>
            )}

            {/* v2.83/2.84 — named sectors, each holding a list of
                INDIVIDUALLY labeled boxes. Stored as JSON on
                Competition.sectors_config (see
                src/lib/competitionSectors.js). Blank rows are silently
                dropped on save, so an unused trailing row is harmless.
                boxCount just drives how many label cells appear below each
                sector — the labels themselves (not the count) are what's
                saved, so the organizer can rename any cell to a custom
                number/name, or leave gaps, before drawing lots. */}
            <div className="space-y-1.5">
              <Label>{t("wb.sectorsBoxesConfig")}</Label>
              <div className="space-y-3">
                {compForm.sectors.map((s, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 dark:border-border p-2 space-y-2">
                    <div className="flex gap-2 items-center">
                      <Input
                        value={s.name}
                        onChange={(e) => updateSectorRow(i, "name", e.target.value)}
                        placeholder={t("wb.sectorNameLabel")}
                        className="min-h-[44px] flex-1"
                      />
                      <Input
                        type="number"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        min="1"
                        value={s.boxCount}
                        onChange={(e) => updateSectorRow(i, "boxCount", e.target.value)}
                        placeholder={t("wb.boxCountLabel")}
                        className="min-h-[44px] w-24"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeSectorRow(i)}
                        disabled={compForm.sectors.length === 1}
                        className="min-h-[44px] shrink-0 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                    {s.boxes.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {s.boxes.map((label, bi) => (
                          <Input
                            key={bi}
                            value={label}
                            onChange={(e) => updateBoxLabel(i, bi, e.target.value)}
                            title={`${t("wb.boxLabel")} ${bi + 1}`}
                            inputMode="numeric"
                            className="min-h-[40px] w-12 text-center px-1"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <Button type="button" variant="outline" size="sm" onClick={addSectorRow} className="min-h-[36px] text-xs">
                  <PlusCircle className="w-3.5 h-3.5 mr-1" /> {t("wb.addSector")}
                </Button>
                <span className="text-xs text-slate-400">
                  {t("wb.totalBoxes")}: {totalBoxes(compForm.sectors)}
                </span>
              </div>
            </div>

            {/* v6.039 — French system: the organizer is told when the sectors do not give equal conditions */}
            <FrenchSectorWarning
              comp={{ scoring_system: compForm.scoring_system }}
              sectors={parseSectorsConfig(stringifySectorsConfig(compForm.sectors))}
              regs={compEditing ? regsFor(compEditing.id) : []}
            />
          </form>
        </DialogContent>
      </Dialog>

      {/* v6.125 - subscription cards of the water: the kinds, the requests, the approval */}
      {cardsFor && <CardsManager wb={cardsFor} onClose={() => { setCardsFor(null); load(); }} />}

      {/* v6.001 — the interactive map of the boxes (owner of the water body / administrator) */}
      <BoxMapEditorDialog
        waterBody={boxMapFor}
        availabilities={sectorAvail}
        competitions={competitions}
        onClose={() => setBoxMapFor(null)}
        onSaved={(patch) => { setBoxMapFor((w) => (w ? { ...w, ...patch } : w)); load(); }}
      />

      {/* v6.063 — removed boxes that are reserved: a new box or a cancellation for every such reservation before anything is saved */}
      <ReservationChangesDialog
        open={!!pendingSave}
        affected={pendingSave ? pendingSave.affected : []}
        choices={resolveChoices}
        optionsFor={(r) => (pendingSave ? resolveOptionsFor(pendingSave, r, resolveChoices) : [])}
        onChoose={(id, value) => setResolveChoices((c) => ({ ...c, [id]: value }))}
        onConfirm={() => { if (pendingSave) commitPeriod(pendingSave, resolveChoices); }}
        onClose={() => setPendingSave(null)}
        saving={savingPeriod}
        formatDate={(d) => formatDateOnly(d, lang)}
        notifyCount={pendingSave ? new Set([
          ...pendingSave.affected.map((r) => (pendingSave.active.find((x) => x.id === r.id) || {}).created_by_id),
          ...RB.renamedReservations(pendingSave.diff.renames, pendingSave.active, pendingSave.today).map((r) => r.created_by_id),
        ].filter(Boolean)).size : 0}
      />

      <Dialog open={showSectorForm} onOpenChange={setShowSectorForm}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogSaveBar
            title={<>{editingAvail ? `${t("wb.editPeriod")} — ` : `${t("wb.sectorsForReservation")} — `}{sectorFor?.name}</>}
            formId="sector-availability-form"
            saveLabel={editingAvail ? t("wb.saveChanges") : t("wb.openBtn")}
            onCancel={() => setShowSectorForm(false)}
          />
          <form id="sector-availability-form" onSubmit={editingAvail ? saveSectorAvailability : createSectorAvailability} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("wb.startDate")} *</Label>
                <DatePicker required value={sectorForm.date} onChange={(v) => setSectorForm((f) => ({ ...f, date: v }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("wb.endDate")}</Label>
                <DatePicker value={sectorForm.end_date} min={sectorForm.date} onChange={(v) => setSectorForm((f) => ({ ...f, end_date: v }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t("wb.feePerPerson")}</Label>
              <Input type="number" step="any" value={sectorForm.fee_per_person} onChange={(e) => setSectorForm((f) => ({ ...f, fee_per_person: e.target.value }))} className="min-h-[44px]" />
            </div>
            {/* v3.06 — pre-filled from the water body's own working_hours
                (see openSectorForm) but editable per period, since a
                specific opening (a holiday, a competition weekend) can run
                different hours than usual. Shown to whoever reserves this
                period — see SectorReservations.jsx. */}
            <div className="space-y-1.5">
              <Label>{t("common.workingHours")}</Label>
              <Input
                value={sectorForm.working_hours}
                onChange={(e) => setSectorForm((f) => ({ ...f, working_hours: e.target.value }))}
                placeholder={t("common.workingHoursPlaceholder")}
                className="min-h-[44px]"
              />
            </div>
            {/* v6.124 - prepayment of the reservations of this period (none / always / by a schedule of days) */}
            <PrepayEditor value={sectorForm.prepay} onChange={(p) => setSectorForm((f) => ({ ...f, prepay: p }))} feeMissing={sectorForm.prepay.mode !== "none" && !(Number(sectorForm.fee_per_person) > 0)} />

            {/* v3.04 — was a single flat count + flat label list; now the
                same named-sectors editor the competition form uses (see
                compForm.sectors above): each sector has its own name and its
                own individually-labeled boxes. A water body that doesn't
                need groups just keeps the one default unnamed sector
                (openSectorForm's default) — nothing new to configure for
                the common case. */}
            <div className="space-y-1.5">
              <Label>{t("wb.sectorsBoxesConfig")}</Label>
              <div className="space-y-3">
                {sectorForm.sectors.map((s, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 dark:border-border p-2 space-y-2">
                    <div className="flex gap-2 items-center">
                      <Input
                        value={s.name}
                        onChange={(e) => updateResSectorRow(i, "name", e.target.value)}
                        placeholder={t("wb.sectorNameLabel")}
                        className="min-h-[44px] flex-1"
                      />
                      <Input
                        type="number"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        min="1"
                        value={s.boxCount}
                        onChange={(e) => updateResSectorRow(i, "boxCount", e.target.value)}
                        placeholder={t("wb.boxCountLabel")}
                        className="min-h-[44px] w-24"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeResSectorRow(i)}
                        disabled={sectorForm.sectors.length === 1}
                        className="min-h-[44px] shrink-0 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                    {s.boxes.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {s.boxes.map((label, bi) => (
                          <Input
                            key={bi}
                            value={label}
                            onChange={(e) => updateResBoxLabel(i, bi, e.target.value)}
                            title={`${t("wb.boxLabel")} ${bi + 1}`}
                            inputMode="numeric"
                            className="min-h-[40px] w-12 text-center px-1"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <Button type="button" variant="outline" size="sm" onClick={addResSectorRow} className="min-h-[36px] text-xs">
                  <PlusCircle className="w-3.5 h-3.5 mr-1" /> {t("wb.addSector")}
                </Button>
                <span className="text-xs text-slate-400">
                  {t("wb.totalBoxes")}: {totalBoxes(sectorForm.sectors)}
                </span>
              </div>
            </div>

            {/* v6.063 — the boxes on the interactive map of the water: the same thing as the list above (adding a box on the map
                adds its number to the sector, a number typed above can be put on the map). Everything can be changed at any time;
                the people who reserved a changed box are told. */}
            {sectorFor && showSectorForm && (() => {
              const list = RB.formBoxes(sectorForm.sectors);
              const extra = RB.extraPinsOf(geoPinsOf(sectorFor.box_map), list);
              return (
                <ReservationBoxMapEditor
                  key={`${sectorFor.id}-${mapKey}`}
                  waterBody={sectorFor}
                  sectors={sectorForm.sectors}
                  onChange={(rows) => setSectorForm((f) => ({ ...f, sectors: rows }))}
                  extraPins={extra}
                  startView={mapView}
                  onViewChange={(v) => { mapViewRef.current = v; }}
                  oldScheme={mapOldScheme}
                />
              );
            })()}

            {/* v2.96 — water body layout scheme, a purely visual reference
                photo/map, uploaded once and reused across every future
                sector declaration for this water body (see
                uploadSchemeImage — saves onto WaterBody.scheme_image_url,
                not this SectorAvailability). Shown to customers in
                SectorReservations.jsx alongside the box picker. */}
            <div className="space-y-1.5">
              <Label>{t("wb.schemeImage")}</Label>
              <div className="flex items-center gap-3">
                <div className="w-16 h-16 rounded-lg bg-white border border-slate-200 dark:bg-card dark:border-border flex items-center justify-center overflow-hidden shrink-0">
                  {sectorFor?.scheme_image_url ? (
                    <ZoomableImage src={sectorFor.scheme_image_url} alt={t("wb.schemeImage")} className="w-full h-full object-contain p-1" />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-slate-300" />
                  )}
                </div>
                <label className="flex-1 cursor-pointer">
                  <span className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full rounded-md border border-input bg-transparent text-sm font-medium hover:bg-accent hover:text-accent-foreground transition-colors">
                    {uploadingSchemeImage ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> {t("wb.uploading")}</>
                    ) : (
                      <><Upload className="w-4 h-4" /> {sectorFor?.scheme_image_url ? t("wb.changeSchemeImage") : t("wb.uploadSchemeImage")}</>
                    )}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingSchemeImage}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) uploadSchemeImage(file);
                    }}
                  />
                </label>
                {sectorFor?.scheme_image_url && (
                  <button type="button" onClick={removeSchemeImage} className="text-slate-400 hover:text-red-600 shrink-0">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

          </form>
        </DialogContent>
      </Dialog>

      {/* v3.142 — the water body owner edits a made reservation. */}
      <Dialog open={!!editRes} onOpenChange={(o) => { if (!o) setEditRes(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogSaveBar
            title={t("wb.editReservation")}
            formId="reservation-edit-form"
            saving={savingRes}
            saveLabel={t("wb.saveChanges")}
            onCancel={() => setEditRes(null)}
          />
          {editRes && (() => {
            const a = editRes.a;
            const labels = boxLabelsFor(a);
            const takenOn = new Set(
              sectResFor(a.id)
                .filter((x) => x.id !== editRes.r.id && x.date === editResForm.date)
                .map((x) => String(x.sector_number))
            );
            return (
              <form id="reservation-edit-form" onSubmit={saveReservation} className="space-y-3">
                <div className="space-y-1.5">
                  <Label>{t("wb.resName")} *</Label>
                  <Input value={editResForm.name} onChange={(e) => setEditResForm((f) => ({ ...f, name: e.target.value }))} required className="min-h-[44px]" />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("wb.resPhone")}</Label>
                  <Input type="tel" value={editResForm.phone} onChange={(e) => setEditResForm((f) => ({ ...f, phone: e.target.value }))} className="min-h-[44px]" />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("wb.resArrival")} *</Label>
                  <Input value={editResForm.arrival} onChange={(e) => setEditResForm((f) => ({ ...f, arrival: e.target.value }))} required className="min-h-[44px]" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("wb.resDate")} *</Label>
                    <DatePicker
                      required
                      value={editResForm.date}
                      min={a.date}
                      max={a.end_date || a.date}
                      onChange={(v) => setEditResForm((f) => ({ ...f, date: v }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("wb.resBox")} *</Label>
                    <Select value={editResForm.box} onValueChange={(v) => setEditResForm((f) => ({ ...f, box: v }))}>
                      <SelectTrigger className="min-h-[44px]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {labels.map((b) => (
                          <SelectItem key={b} value={b} disabled={takenOn.has(b)}>
                            {b}{takenOn.has(b) ? ` (${t("wb.taken")})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </form>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* v2.80 — full participant list for one competition + CSV export.
          Each row shows the name the participant entered AND the account
          (email) that actually submitted the registration — useful when
          someone registers a family member/friend under a different name
          than their own account, so the organizer can still tell who to
          contact. */}
      {/* v3.09 — deliberately does NOT close on outside click/Escape/the
          usual corner "X" (onInteractionOutside/onEscapeKeyDown both
          preventDefault, hideCloseButton on DialogContent — see
          src/components/ui/dialog.jsx) now that this dialog holds unsaved
          inline catch-results edits (resultsDraft): a stray click used to
          silently discard whatever was just typed in. "Запази"/"Отказ" in
          the footer below are now the only way out, and onOpenChange itself
          is a no-op for the same reason — nothing should be able to close
          this from outside those two explicit actions. */}
      <Dialog open={!!participantsFor} onOpenChange={() => {}}>
        <DialogContent
          className="max-h-[85vh] overflow-y-auto"
          hideCloseButton
          onInteractionOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogSaveBar
            title={<span className="inline-flex items-center gap-2"><ClipboardList className="w-5 h-5 text-cyan-600 shrink-0" /> <span className="truncate">{t("wb.participants")} — {participantsFor?.title}</span></span>}
            onSave={saveParticipantsResults}
            onCancel={() => closeParticipants()}
            saving={savingResults}
          />
          {participantsFor && needsApproval(participantsFor) && (
            <PendingApprovals
              comp={participantsFor}
              pending={pendingFor(participantsFor.id)}
              mainCount={regsFor(participantsFor.id).filter((r) => r.slot_type !== "reserve").length}
              reserveCount={regsFor(participantsFor.id).filter((r) => r.slot_type === "reserve").length}
              held={heldFor(participantsFor)}
              onChanged={load}
            />
          )}
          {participantsFor && (() => {
            const regs = regsFor(participantsFor.id);
            // v2.90 — display order: whoever hasn't been manually reordered
            // yet is ordered by created_at (first to register = #1, top of
            // the list). v2.94 — editing a participant no longer bumps
            // list_order_at (that used to push them to the end on every
            // edit); the ONLY way this order changes now is the manual
            // drag-and-drop reorder below (startParticipantsReorder/
            // finishParticipantsReorder), which writes fresh list_order_at
            // values for everyone at once. Purely a display/numbering
            // concern either way — never read by
            // roundSectorPoints/rankByPenaltyAndWeight below, which only
            // ever look at assigned_sector/box/catch_results.
            const orderedRegs = regs.slice().sort((a, b) =>
              new Date(a.list_order_at || a.created_at) - new Date(b.list_order_at || b.created_at)
            );
            const seqById = new Map(orderedRegs.map((r, i) => [r.id, i + 1]));
            const regsById = new Map(regs.map((r) => [r.id, r]));
            const main = orderedRegs.filter((r) => r.slot_type !== "reserve");
            const reserve = orderedRegs.filter((r) => r.slot_type === "reserve");
            const roundsCount = Math.max(1, participantsFor.rounds_count || 1);
            // v3.09 — same live-preview trick the old per-participant editor
            // used to have (its own draftRegs, now removed along with that
            // dialog): substitute each registration's catch_results with
            // whatever's currently typed into resultsDraft (see
            // ParticipantRow's inline inputs below), falling back to the
            // saved value for anything not touched yet this session — so
            // round points and standings below update live as the organizer
            // types, not only after pressing "Запази".
            const regsWithDraft = regs.map((r) => {
              // v3.69 — same live-preview substitution as before, now for
              // BOTH catch fields, so round points/standings below update
              // live for either input, not just "Улов".
              const withCatch = resultsDraft[r.id] ? { ...r, catch_results: stringifyCatchResults(resultsDraft[r.id]) } : r;
              const withScale = scaleDraft[r.id]
                ? { ...withCatch, catch_results_scale: stringifyCatchResults(scaleDraft[r.id]) }
                : withCatch;
              return statusDraft[r.id] ? { ...withScale, round_status: stringifyRoundStatus(statusDraft[r.id]) } : withScale; // v7.050
            });
            // v2.89 — per-round sector points (one Map per round index) and
            // the overall penalty-points ranking, both computed once here
            // from the SAME regs list every ParticipantRow reads from below,
            // so every row's numbers are always consistent with each other.
            const roundPointsMatrix = Array.from({ length: roundsCount }, (_, i) => roundSectorPoints(regsWithDraft, i, participantsFor));
            const rankedMap = new Map(rankByPenaltyAndWeight(regsWithDraft, roundsCount, participantsFor).map((x) => [x.id, x]));
            // v3.14 — ParticipantRow itself moved to module scope (see its
            // own comment there for why) — this closure only assembles the
            // per-render data it needs as props now.
            return (
              <div className="space-y-4">
                {/* v2.94 — manual drag-and-drop reordering: same
                    "switch off = save" pattern as AdminSetup.jsx's menu
                    reorder (v2.88). Only worth showing once there's more
                    than one participant to reorder. */}
                {orderedRegs.length > 1 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50">
                      <div className="text-sm text-slate-600 dark:text-muted-foreground flex items-center gap-2">
                        {savingParticipantsOrder && <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />}
                        {t("wb.reorderParticipants")}
                      </div>
                      <Switch
                        checked={reorderParticipants}
                        onCheckedChange={(checked) => (checked ? startParticipantsReorder(orderedRegs) : finishParticipantsReorder())}
                        disabled={savingParticipantsOrder}
                      />
                    </div>
                    <p className="text-xs text-slate-400 dark:text-muted-foreground">
                      {reorderParticipants ? t("wb.reorderParticipantsHintOn") : t("wb.reorderParticipantsHintOff")}
                    </p>
                  </div>
                )}
                {reorderParticipants && participantsOrderDraft ? (
                  <DragDropContext onDragEnd={onParticipantsDragEnd}>
                    <Droppable droppableId="participants">
                      {(provided) => (
                        <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-1.5">
                          {participantsOrderDraft.map((id, index) => {
                            const r = regsById.get(id);
                            if (!r) return null;
                            return (
                              <Draggable key={id} draggableId={id} index={index}>
                                {(dragProvided, snapshot) => (
                                  <div
                                    ref={dragProvided.innerRef}
                                    {...dragProvided.draggableProps}
                                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm ${
                                      snapshot.isDragging
                                        ? "border-cyan-400 shadow-lg bg-white dark:bg-card"
                                        : "border-slate-100 dark:border-border bg-white dark:bg-card"
                                    }`}
                                  >
                                    <span
                                      {...dragProvided.dragHandleProps}
                                      className="cursor-grab active:cursor-grabbing text-slate-300 dark:text-muted-foreground flex-shrink-0"
                                    >
                                      <GripVertical className="w-4 h-4" />
                                    </span>
                                    <span className="text-slate-400 dark:text-muted-foreground font-normal shrink-0">#{index + 1}</span>
                                    <span className="flex-1 min-w-0 break-words text-slate-700 dark:text-foreground">{r.participant_name}</span>
                                    {r.slot_type === "reserve" && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 shrink-0">
                                        {t("comp.reserves")}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </Draggable>
                            );
                          })}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </DragDropContext>
                ) : (
                  <>
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                        {t("comp.participants")} ({main.length}/{participantsFor.max_participants})
                      </h3>
                      {main.length === 0 ? (
                        <p className="text-xs text-slate-400">{t("wb.noParticipantsYet")}</p>
                      ) : (
                        <div className="space-y-2">
                          {main.map((r) => (
                            <ParticipantRow
                              key={r.id}
                              r={r}
                              seqById={seqById}
                              rankedMap={rankedMap}
                              roundPointsMatrix={roundPointsMatrix}
                              roundsCount={roundsCount}
                              resultsDraft={resultsDraft}
                              updateResultDraft={updateResultDraft}
                              scaleDraft={scaleDraft}
                              updateScaleDraft={updateScaleDraft}
                              statusDraft={statusDraft}
                              updateStatusDraft={updateStatusDraft}
                              openEditReg={openEditReg}
                              comp={participantsFor}
                              t={t}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                    {reserve.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                          {t("comp.reserves")} ({reserve.length}/{participantsFor.max_reserves})
                        </h3>
                        <div className="space-y-2">
                          {reserve.map((r) => (
                            <ParticipantRow
                              key={r.id}
                              r={r}
                              seqById={seqById}
                              rankedMap={rankedMap}
                              roundPointsMatrix={roundPointsMatrix}
                              roundsCount={roundsCount}
                              resultsDraft={resultsDraft}
                              updateResultDraft={updateResultDraft}
                              scaleDraft={scaleDraft}
                              updateScaleDraft={updateScaleDraft}
                              statusDraft={statusDraft}
                              updateStatusDraft={updateStatusDraft}
                              openEditReg={openEditReg}
                              comp={participantsFor}
                              t={t}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                    {/* v3.69 — see the matching legend in the "Класиране"
                        dialog above; shown here too since box assignments
                        are visible on this list independent of standings. */}
                    {regs.some((r) => r.box_manual) && (
                      <p className="text-[10px] text-slate-400 italic">{t("wb.manualPlacementHint")}</p>
                    )}
                  </>
                )}
              </div>
            );
          })()}
          <DialogFooter className="flex-wrap gap-2">
            {/* v3.09 — replaces the old plain "Затвори": since the dialog no
                longer closes on outside click (see the Dialog/DialogContent
                props above), these two are now the only way to leave it.
                "Отказ" discards resultsDraft outright (closeParticipants
                clears it); "Запази" is last in DOM order/rightmost, the
                dialog's primary action. */}
            {/* v3.03 — one email per registering account, listing every
                participant they registered — see sendParticipantsMessage. */}
            <Button
              variant="outline"
              onClick={() => setMessagingFor(participantsFor)}
              className="min-h-[44px]"
            >
              <Send className="w-4 h-4 mr-1" /> {t("wb.messageParticipants")}
            </Button>
            {canDrawLots(participantsFor, leaguesList, user, hasRole(user, "admin")) && (
              <Button
                variant="outline"
                onClick={() => drawLotsFor(participantsFor)}
                className="min-h-[44px]"
              >
                <Shuffle className="w-4 h-4 mr-1" /> {t("wb.drawLots")}
              </Button>
            )}
            {canDrawLots(participantsFor, leaguesList, user, hasRole(user, "admin")) && isDrawnComp(participantsFor.id) && (
              <>
                <Button variant="outline" onClick={() => cancelDrawFor(participantsFor, true)} className="min-h-[44px]" data-testid="redraw-btn-dlg">
                  <RotateCcw className="w-4 h-4 mr-1" /> {t("dc.redo")}
                </Button>
                <Button variant="outline" onClick={() => cancelDrawFor(participantsFor)} className="min-h-[44px] text-red-600 dark:text-red-400" data-testid="cancel-draw-btn-dlg">
                  <X className="w-4 h-4 mr-1" /> {t("dc.cancel")}
                </Button>
              </>
            )}
            <Button
              variant="outline"
              onClick={() => setStandingsFor(participantsFor)}
              className="min-h-[44px]"
            >
              <Trophy className="w-4 h-4 mr-1" /> {t("wb.standings")}
            </Button>
            {/* v2.94 — "who's registered so far" image, next to "Класиране"
                per the organizer's request — downloadable during
                registration, independent of any draw/results. */}
            <Button
              variant="outline"
              onClick={() => setParticipantsImageTarget(participantsFor)}
              disabled={generatingParticipantsImage}
              className="min-h-[44px]"
            >
              {generatingParticipantsImage ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}
              {t("comp.downloadParticipantsImage")}
            </Button>
            {/* v3.69/v3.70 — the results table (both catch categories) as
                xlsx — see src/lib/competitionExcel.js. v3.71 — now the
                primary export action in this footer (bg-cyan-600, same
                styling the removed plain-CSV button used to have) since
                that CSV export was dropped as redundant. */}
            <Button
              onClick={() => exportCompetitionResultsExcel(participantsFor, regsFor(participantsFor.id))}
              className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px]"
            >
              <FileDown className="w-4 h-4 mr-1" /> {t("wb.exportResultsExcel")}
            </Button>
            <input
              ref={resultsFileInputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => handleImportResultsExcel(e)}
            />
            <Button
              variant="outline"
              onClick={() => resultsFileInputRef.current?.click()}
              disabled={importingResults}
              className="min-h-[44px]"
            >
              {importingResults ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}
              {t("wb.importResultsExcel")}
            </Button>
            {/* v3.07 — only once a draw has actually happened (at least one
                registration carries a drawn box) — no point offering an
                image that would just show everyone with no box yet.
                `participantsFor &&` guard is required here (not redundant
                with the surrounding IIFE above, which closes before this
                DialogFooter) — this whole footer renders on every page load
                regardless of whether the dialog is open, since only the
                onClick handlers above are deferred; participantsFor is null
                until a dialog is actually opened. */}
            {participantsFor && regsFor(participantsFor.id).some((r) => r.assigned_box != null) && (
              <Button
                variant="outline"
                onClick={() => setDrawResultsImageTarget(participantsFor)}
                disabled={generatingDrawResultsImage}
                className="min-h-[44px]"
              >
                {generatingDrawResultsImage ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}
                {t("wb.exportDrawResults")}
              </Button>
            )}
            {/* v3.09 — commits every inline catch-result edit at once (see
                resultsDraft/saveParticipantsResults) and closes the dialog.
                Last/rightmost — this dialog's actual primary action now that
                it can't be dismissed any other way. */}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* v3.03 — "Съобщение до участниците": one free-text message, emailed
          to every account that registered a participant for this
          competition (grouped — see sendParticipantsMessage/
          message-competition-participants). */}
      <Dialog open={!!messagingFor} onOpenChange={(o) => !o && setMessagingFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="break-words">{t("wb.messageParticipants")} — {messagingFor?.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-slate-400">{t("wb.messageParticipantsHint")}</p>
            <Textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              rows={5}
              className="min-h-[120px]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMessagingFor(null)} className="min-h-[44px]">{t("wb.cancel")}</Button>
            <Button
              onClick={sendParticipantsMessage}
              disabled={sendingMessage || !messageText.trim()}
              className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px]"
            >
              {sendingMessage ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Send className="w-4 h-4 mr-1" />}
              {t("wb.send")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* v6.045 — the teams of a team competition */}
      <TeamsDialog open={!!teamsFor} onClose={() => setTeamsFor(null)} comp={teamsFor ? competitions.find((x) => x.id === teamsFor.id) || teamsFor : null} regs={teamsFor ? regsFor(teamsFor.id) : []} onSaved={load} />

      {/* v2.87 — standings for one competition; v2.89 — ranked by penalty
          points first (fewer is better — see rankByPenaltyAndWeight),
          total catch weight only the tie-break. Read-only — weights are
          entered via the pencil icon on each ParticipantRow above
          (organizer/admin). v2.92 — this dialog is now purely for on-screen
          viewing; the downloaded PNG (see downloadStandingsImage) is drawn
          separately, straight onto a canvas, not screenshotted from here. */}
      <Dialog open={!!standingsFor} onOpenChange={(o) => !o && setStandingsFor(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-500 shrink-0" /> <span className="break-words">{t("wb.standings")} — {standingsFor?.title}</span>
            </DialogTitle>
          </DialogHeader>
          {standingsFor && (() => {
            const roundsCount = Math.max(1, standingsFor.rounds_count || 1);
            const ranked = rankByPenaltyAndWeight(regsFor(standingsFor.id), roundsCount, standingsFor);
            return (
              <div className="bg-white p-3 rounded-xl space-y-3">
                <div className="flex items-center gap-2 pb-1 border-b border-slate-100">
                  <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
                  <p className="text-sm font-bold text-slate-800 break-words">{standingsFor.title}</p>
                </div>
                {isTeamComp(standingsFor) && <TeamStandings comp={standingsFor} regs={regsFor(standingsFor.id)} plain />}
                {ranked.length === 0 ? (
                  <p className="text-sm text-slate-400">{t("wb.noResultsYet")}</p>
                ) : (
                  <div className="space-y-2">
                    {ranked.map((r) => (
                      <div key={r.id} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
                        <span className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                          r.rank === 1
                            ? "bg-amber-400 text-white"
                            : r.rank === 2
                            ? "bg-slate-300 text-slate-700"
                            : r.rank === 3
                            ? "bg-amber-700 text-white"
                            : "bg-slate-200 text-slate-500"
                        }`}>
                          {r.rank}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-medium text-slate-800">{r.participant_name}</p>
                          {r.assigned_box != null && (
                            <p className="text-[10px] text-slate-400">
                              {t("wb.competitionSector")} {r.assigned_sector} — {t("wb.assignedBox")} {r.assigned_box}{r.box_manual ? " *" : ""}
                            </p>
                          )}
                          <TeamPlaces reg={r} comp={standingsFor} />
                          {/* v7.050 — the rounds in which the participant did not start / was disqualified */}
                          {(r.statuses || []).some(Boolean) && (
                            <p className="text-[10px] text-red-600" data-testid="status-note">
                              {r.statuses.map((x, i) => (x ? `${(standingsFor.rounds_count || 1) > 1 ? `${t("wb.roundLabel")} ${i + 1}: ` : ""}${t(x === "dsq" ? "rs.dsq" : "rs.dns")}` : null)).filter(Boolean).join(" · ")}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-xs font-bold text-indigo-700">{r.penalty} {t("comp.pointsUnit")}</p>
                          <p className="text-[10px] text-amber-700">{r.total} {t("wb.kg")}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {/* v3.69 — shown once per dialog, only when relevant, rather
                    than repeating the explanation on every asterisked row. */}
                {ranked.some((r) => r.box_manual) && (
                  <p className="text-[10px] text-slate-400 italic">{t("wb.manualPlacementHint")}</p>
                )}
                <p className="text-[10px] text-slate-300 text-right">{t("app.name")} · CatchCount</p>
              </div>
            );
          })()}
          <DialogFooter className="flex-wrap gap-2">
            <Button variant="outline" onClick={() => setStandingsFor(null)} className="min-h-[44px]">{t("comp.close")}</Button>
            <Button
              variant="outline"
              onClick={() => handleDownloadStandingsImage(standingsFor)}
              disabled={generatingImage}
              className="min-h-[44px]"
            >
              {generatingImage ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}
              {generatingImage ? t("comp.generatingImage") : t("comp.downloadImage")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* v2.83 — edit one registration's name/phone/slot/payment status, or
          cancel it outright. Reachable from the pencil icon on each
          ParticipantRow above. */}
      <Dialog open={!!editingReg} onOpenChange={(o) => !o && setEditingReg(null)}>
        <DialogContent>
          <DialogSaveBar title={t("wb.editParticipant")} onSave={saveRegEdit} onCancel={() => setEditingReg(null)} />
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("comp.fullName")} *</Label>
              <Input value={regEditForm.participant_name} onChange={(e) => setRegEditForm((f) => ({ ...f, participant_name: e.target.value }))} className="min-h-[44px]" />
            </div>
            <div className="space-y-1.5">
              <Label>{t("comp.phone")}</Label>
              <Input value={regEditForm.participant_phone} onChange={(e) => setRegEditForm((f) => ({ ...f, participant_phone: e.target.value }))} className="min-h-[44px]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("wb.slotTypeLabel")}</Label>
                <Select value={regEditForm.slot_type} onValueChange={(v) => setRegEditForm((f) => ({ ...f, slot_type: v }))}>
                  <SelectTrigger className="min-h-[44px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="main">{t("comp.participants")}</SelectItem>
                    <SelectItem value="reserve">{t("comp.reserves")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("wb.paymentStatus")}</Label>
                <Select value={regEditForm.payment_status} onValueChange={(v) => setRegEditForm((f) => ({ ...f, payment_status: v }))}>
                  <SelectTrigger className="min-h-[44px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">{t("wb.paymentStatusPending")}</SelectItem>
                    <SelectItem value="paid">{t("wb.paymentStatusPaid")}</SelectItem>
                    <SelectItem value="transferred">{t("wb.paymentStatusTransferred")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {/* v3.85 — manual sector/box entry: for the closing-day case
                where the actual draw happened physically at the venue (a
                bag of numbered boxes, a printed sheet, etc.) rather than
                through the "Тегли жребий" button here — the organizer can
                just record each participant's real placement directly,
                without the system running its own random draw first. Only
                shown once the competition actually has sectors/boxes
                configured (nothing to pick from otherwise). The box list is
                restricted to boxes not already taken by another active
                registration IN THIS COMPETITION (plus whatever this
                participant already has, so their own current box always
                stays selectable) — see regBoxTouched above for why saving
                only touches assigned_sector/box when this section was
                actually used. */}
            {editingReg && participantsFor && (() => {
              const sectors = parseSectorsConfig(participantsFor.sectors_config);
              if (sectors.length === 0) return null;
              const selectedSector = sectors.find((s) => s.name === regEditForm.assigned_sector);
              const takenKeys = new Set(
                regsFor(participantsFor.id)
                  .filter((r) => r.id !== editingReg.id && r.assigned_box != null)
                  .map((r) => `${r.assigned_sector}::${r.assigned_box}`)
              );
              const availableBoxes = selectedSector
                ? selectedSector.boxes.filter((b) => !takenKeys.has(`${selectedSector.name}::${b}`))
                : [];
              return (
                <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-border">
                  <Label className="flex items-center gap-1.5">
                    <Shuffle className="w-3.5 h-3.5 text-slate-400" /> {t("wb.manualBoxAssign")}
                  </Label>
                  <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("wb.manualBoxAssignHint")}</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">{t("wb.competitionSector")}</Label>
                      <Select
                        value={regEditForm.assigned_sector || "__none"}
                        onValueChange={(v) => {
                          setRegBoxTouched(true);
                          setRegEditForm((f) => ({ ...f, assigned_sector: v === "__none" ? "" : v, assigned_box: "" }));
                        }}
                      >
                        <SelectTrigger className="min-h-[44px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none">{t("wb.notAssignedOption")}</SelectItem>
                          {sectors.map((s) => (
                            <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">{t("wb.assignedBox")}</Label>
                      <Select
                        value={regEditForm.assigned_box || "__none"}
                        onValueChange={(v) => {
                          setRegBoxTouched(true);
                          setRegEditForm((f) => ({ ...f, assigned_box: v === "__none" ? "" : v }));
                        }}
                        disabled={!selectedSector}
                      >
                        <SelectTrigger className="min-h-[44px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none">{t("wb.notAssignedOption")}</SelectItem>
                          {availableBoxes.map((b) => (
                            <SelectItem key={b} value={b}>{b}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              );
            })()}
            {/* v2.90 — assign this registration to a real system account
                (reassignParticipant): typing an existing account's email and
                pressing "Назначи" moves created_by_id to them, so that
                account (not whoever originally registered this participant)
                owns the registration from then on. Shown separately from
                the fields above/the main "Запази" button since it takes
                effect immediately, on its own. */}
            {editingReg && (
              <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-border">
                <Label className="flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-slate-400" /> {t("wb.reassignToUser")}
                </Label>
                {editingReg.assigned_user_email && (
                  <p className="text-xs text-cyan-700 dark:text-cyan-400">
                    {t("wb.assignedToAccount")}: {maskEmail(editingReg.assigned_user_email)}
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <Input
                    type="email"
                    value={reassignEmail}
                    onChange={(e) => setReassignEmail(e.target.value)}
                    placeholder={t("wb.reassignEmailPlaceholder")}
                    className="min-h-[44px]"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={reassignParticipant}
                    disabled={reassigning || !reassignEmail.trim()}
                    className="min-h-[44px] shrink-0"
                  >
                    {reassigning ? <Loader2 className="w-4 h-4 animate-spin" /> : t("wb.reassign")}
                  </Button>
                </div>
              </div>
            )}
          </div>
          <DialogFooter className="flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => cancelRegistrationAsOrganizer(editingReg)}
              className="min-h-[44px] text-red-600 hover:text-red-700 border-red-200 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-900/20"
            >
              <X className="w-4 h-4 mr-1" /> {t("wb.cancelRegistration")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BrochureContactDialog
        open={!!brochureTarget}
        onOpenChange={(open) => { if (!open) setBrochureTarget(null); }}
        defaultValue=""
        downloading={!!brochureTarget && downloadingId === brochureTarget.id}
        onConfirm={(text, format, kind) => handleDownloadBrochure(brochureTarget, text, format, kind)}
      />

      {/* v3.25 — same dialog, reused for the two other exports that embed
          this water body's brochure (see the handlers/buttons above).
          showFormat=false: both exports are always PNG. v3.84 —
          allowPoster=false too: both always embed the actual brochure
          specifically (table on top, brochure at the bottom), a poster
          doesn't fit that composition. */}
      <BrochureContactDialog
        open={!!participantsImageTarget}
        onOpenChange={(open) => { if (!open) setParticipantsImageTarget(null); }}
        defaultValue=""
        showFormat={false}
        allowPoster={false}
        title={t("comp.downloadParticipantsImage")}
        confirmLabel={t("comp.downloadParticipantsImage")}
        downloading={generatingParticipantsImage}
        onConfirm={(text) => handleDownloadParticipantsImage(participantsImageTarget, text)}
      />
      <BrochureContactDialog
        open={!!drawResultsImageTarget}
        onOpenChange={(open) => { if (!open) setDrawResultsImageTarget(null); }}
        defaultValue=""
        showFormat={false}
        allowPoster={false}
        title={t("wb.exportDrawResults")}
        confirmLabel={t("wb.exportDrawResults")}
        downloading={generatingDrawResultsImage}
        onConfirm={(text) => handleDownloadDrawResultsImage(drawResultsImageTarget, text)}
      />
    </div>
  );
}