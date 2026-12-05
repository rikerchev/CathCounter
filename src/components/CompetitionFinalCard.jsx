import React, { useMemo, useRef, useState } from "react";
import { Trophy, Scale, Loader2, FileSpreadsheet, FileText, Image as ImageIcon, Save, ChevronDown, ChevronUp, Pencil, Plus } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { parseCatchResults, hasAnyResult, combinedResults } from "@/lib/competitionResults";
import { parseLiveCatch } from "@/lib/competitionLink";
import { sanitizeWeightInput } from "@/lib/weightInput";
import { fmtKg } from "@/lib/competitionLive";
import { finalStandings, scaleDeclared, scaleListOf, weighingUpdates } from "@/lib/competitionFinal";
import { buildFinalTable, exportFinalExcel, exportFinalPdf, exportFinalImage } from "@/lib/competitionFinalExport";

// v6.028 — after the end of the race: the REAL weighing. The organizer / the administrator enters the weighed catch of
// every participant (the keep-net catch, the scale fish - released after the weighing whatever its weight - and the
// biggest fish); the final ranking is built from these results and can be exported (Excel, PDF, JPEG, PNG).
// at most 3 digits before the decimal mark and 3 after it (999.999)
export function clampWeight(raw) {
  const s = sanitizeWeightInput(raw);
  const m = s.search(/[.,]/);
  if (m < 0) return s.slice(0, 3);
  return `${s.slice(0, m).slice(0, 3)}${s[m]}${s.slice(m + 1, m + 4)}`;
}
const num = (v) => (typeof v === "number" ? String(v) : "");
const storedAt = (reg, field, round) => num(parseCatchResults(reg[field])[round]);

function placeSort(a, b) {
  const sa = String(a.assigned_sector || "");
  const sb = String(b.assigned_sector || "");
  if (sa !== sb) return sa.localeCompare(sb);
  const ba = Number(a.assigned_box);
  const bb = Number(b.assigned_box);
  if (Number.isFinite(ba) && Number.isFinite(bb) && ba !== bb) return ba - bb;
  return String(a.participant_name || "").localeCompare(String(b.participant_name || ""));
}

export default function CompetitionFinalCard({ comp, waterBody, regs, canManage, t, lang, onSaved }) {
  const { toast } = useToast();
  const data = useMemo(() => finalStandings(comp, regs), [comp, regs]);
  const roundsCount = data.roundsCount;
  const [open, setOpen] = useState(null); // null = open while nothing has been entered yet
  const [round, setRound] = useState(0);
  const [drafts, setDrafts] = useState({});
  const [showScale, setShowScale] = useState({});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [editId, setEditId] = useState(null); // one participant opened for correction from the table
  const entryRef = useRef(null);

  const active = useMemo(
    () => (regs || []).filter((r) => r.competition_id === comp.id && r.status === "active"),
    [regs, comp.id],
  );
  const entryList = useMemo(() => active.filter((r) => r.slot_type !== "reserve" || hasAnyResult(combinedResults(r))).sort(placeSort), [active]);
  const entryOpen = canManage && (open === null ? data.weighed === 0 : open);
  const visibleList = editId ? entryList.filter((r) => r.id === editId) : entryList;
  const changed = useMemo(() => weighingUpdates(entryList, drafts, round, roundsCount).length, [entryList, drafts, round, roundsCount]);

  const val = (reg, field, key) => {
    const d = drafts[reg.id];
    return d && key in d ? d[key] : storedAt(reg, field, round);
  };
  // the scale fish of one participant: one field for each (the first is there from the start), "+" adds one more
  const scaleVals = (reg) => {
    const d = drafts[reg.id];
    if (d && Array.isArray(d.scale)) return d.scale;
    const list = scaleListOf(reg, round).map(num);
    return list.length > 0 ? list : [""];
  };
  const setScaleAt = (reg, i, raw) => setDrafts((p) => {
    const cur = p[reg.id] && Array.isArray(p[reg.id].scale) ? p[reg.id].scale.slice() : scaleVals(reg).slice();
    cur[i] = clampWeight(raw);
    return { ...p, [reg.id]: { ...(p[reg.id] || {}), scale: cur } };
  });
  const addScaleFish = (reg) => setDrafts((p) => {
    const cur = p[reg.id] && Array.isArray(p[reg.id].scale) ? p[reg.id].scale.slice() : scaleVals(reg).slice();
    cur.push("");
    return { ...p, [reg.id]: { ...(p[reg.id] || {}), scale: cur } };
  });
  const setVal = (reg, key, raw) => setDrafts((p) => ({ ...p, [reg.id]: { ...(p[reg.id] || {}), [key]: clampWeight(raw) } }));

  const save = async () => {
    const updates = weighingUpdates(entryList, drafts, round, roundsCount);
    if (updates.length === 0) { toast({ title: t("fin.nothingToSave") }); return; }
    setSaving(true);
    try {
      await base44.entities.CompetitionRegistration.bulkUpdate(updates);
      toast({ title: t("wb.resultsSaved") });
      setDrafts({});
      setOpen(false);
      setEditId(null);
      if (onSaved) await onSaved();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const doExport = async (kind) => {
    setBusy(kind);
    try {
      const table = buildFinalTable({ comp, waterBody, data, t, lang });
      if (kind === "xlsx") await exportFinalExcel(table);
      else if (kind === "pdf") await exportFinalPdf(table);
      else await exportFinalImage(table, kind);
    } catch (e) {
      toast({ title: t("fin.exportError"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const expBtn = (kind, Icon, label) => (
    <button
      key={kind}
      type="button"
      onClick={() => doExport(kind)}
      disabled={!!busy || data.weighed === 0}
      className="flex-1 min-h-[36px] px-2 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card text-xs font-semibold text-slate-700 dark:text-foreground inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
      data-testid={`fin-export-${kind}`}
    >
      {busy === kind ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5" />}{label}
    </button>
  );

  if (!canManage && data.weighed === 0) return null;

  return (
    <div className="rounded-xl bg-white border border-amber-200 dark:bg-card dark:border-amber-900/40 p-3 shadow-sm space-y-2" data-testid="final-card">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-bold text-sm text-slate-800 dark:text-foreground flex items-center gap-1.5">
          <Trophy className="w-4 h-4 text-amber-500" /> {t("fin.title")}
        </h2>
        {canManage && (
          <button type="button" onClick={() => { setEditId(null); setOpen(!entryOpen); }} className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-700 dark:text-cyan-400" data-testid="fin-toggle">
            {data.weighed > 0 ? t("fin.edit") : t("fin.enter")} {entryOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {/* ---- entry of the real results */}
      {entryOpen && (
        <div className="space-y-2" data-testid="fin-entry" ref={entryRef}>
          <p className="text-[11px] leading-snug text-slate-500 dark:text-muted-foreground">{t("fin.hint")}</p>
          {editId && (
            <p className="text-[12px] text-slate-700 dark:text-foreground" data-testid="fin-editing">
              {t("fin.editing")}: <b>{(entryList.find((r) => r.id === editId) || {}).participant_name}</b>{" "}
              <button type="button" onClick={() => setEditId(null)} className="text-cyan-700 dark:text-cyan-400 underline" data-testid="fin-show-all">{t("fin.showAll")}</button>
            </p>
          )}
          {roundsCount > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: roundsCount }, (_, i) => (
                <button key={i} type="button" onClick={() => setRound(i)} className={`px-2.5 min-h-[30px] rounded-lg text-xs font-semibold border ${round === i ? "bg-cyan-600 text-white border-cyan-600" : "bg-white dark:bg-card text-slate-600 dark:text-foreground border-slate-200 dark:border-border"}`} data-testid={`fin-round-${i + 1}`}>
                  {t("comp.round")} {i + 1}
                </button>
              ))}
            </div>
          )}
          <div className="divide-y divide-slate-100 dark:divide-border rounded-lg border border-slate-100 dark:border-border">
            {visibleList.map((r) => {
              const declared = scaleDeclared(r);
              const withScale = declared || showScale[r.id] || scaleVals(r).some((v) => v !== "");
              const live = parseLiveCatch(r.live_catch);
              const place = [r.assigned_sector, r.assigned_box].filter((x) => x != null && x !== "").join("·");
              const inp = "mt-0.5 block w-[4.75rem] h-8 rounded-md border bg-white dark:bg-background px-1.5 text-[15px] leading-none tabular-nums text-right text-slate-800 dark:text-foreground";
              return (
                <div key={r.id} className={`px-2 py-1.5 flex flex-wrap items-end gap-x-2 gap-y-1 ${declared ? "bg-red-50/60 dark:bg-red-900/10" : ""}`} data-testid="fin-row">
                  <div className="min-w-[4.5rem] flex-1 basis-0 self-center">
                    <span className="text-[14px] font-semibold text-slate-800 dark:text-foreground break-words">
                      {r.participant_name || "—"}{place ? <span className="ml-1.5 text-[11px] font-normal text-slate-400">{place}</span> : null}
                    </span>
                    {declared && (
                      <span className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-red-700 dark:text-red-400 whitespace-nowrap align-middle" title={t("fin.declared")} data-testid="fin-declared">
                        <Scale className="w-3.5 h-3.5" /><span className="hidden sm:inline">{t("fin.declared")}</span>
                      </span>
                    )}
                  </div>
                  <label className="text-[11px] leading-tight text-slate-500 dark:text-muted-foreground">
                    {t("fin.keepS")}
                    <input inputMode="decimal" maxLength={7} value={val(r, "catch_results", "keep")} onChange={(e) => setVal(r, "keep", e.target.value)} className={`${inp} border-slate-200 dark:border-border`} data-testid="fin-keep" />
                  </label>
                  {withScale ? (
                    <div className="text-[11px] leading-tight text-red-700 dark:text-red-400" data-testid="fin-scale-group">
                      {t("fin.scaleS")}
                      <div className="flex items-center gap-1">
                        {scaleVals(r).map((v, i) => (
                          <input key={i} inputMode="decimal" maxLength={7} value={v} onChange={(e) => setScaleAt(r, i, e.target.value)} aria-label={`${t("fin.scale")} ${i + 1}`} className={`${inp} border-red-300 dark:border-red-900/50`} data-testid="fin-scale" />
                        ))}
                        <button type="button" onClick={() => addScaleFish(r)} title={t("fin.addScaleFish")} aria-label={t("fin.addScaleFish")} className="mt-0.5 h-8 w-8 shrink-0 rounded-md border border-red-300 dark:border-red-900/50 text-red-700 dark:text-red-400 inline-flex items-center justify-center" data-testid="fin-scale-plus">
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setShowScale((p) => ({ ...p, [r.id]: true }))} className="w-[4.75rem] h-8 text-[11px] leading-tight text-left text-cyan-700 dark:text-cyan-400 underline" data-testid="fin-add-scale">{t("fin.addScale")}</button>
                  )}
                  <label className="text-[11px] leading-tight text-slate-500 dark:text-muted-foreground">
                    {t("fin.bigS")}
                    <input inputMode="decimal" maxLength={7} value={val(r, "catch_big", "big")} onChange={(e) => setVal(r, "big", e.target.value)} className={`${inp} border-slate-200 dark:border-border`} data-testid="fin-big" />
                  </label>
                  {live && live.fish > 0 && (
                    <p className="basis-full lg:basis-auto text-[11px] leading-tight text-rose-600 dark:text-rose-400 self-center" data-testid="fin-live-hint">
                      {t("fin.liveHint")}: {fmtKg(live.keep)} + {fmtKg(live.scale)} {t("comp.kg")} · {live.fish} {t("cmpl.fish")}{live.big > 0 ? ` · ${t("cl.liveBig")} ${fmtKg(live.big)} ${t("comp.kg")}` : ""}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" onClick={save} disabled={saving} className="w-full min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60" data-testid="fin-save">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{t("fin.save")}{changed > 0 ? ` (${changed})` : ""}
          </button>
        </div>
      )}

      {/* ---- the final table */}
      {data.weighed === 0 ? (
        <p className="text-xs text-slate-400" data-testid="fin-none">{t("fin.noResults")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-100 dark:border-border">
          <table className="w-full text-xs" data-testid="fin-table">
            <thead className="bg-slate-50 dark:bg-accent text-slate-600 dark:text-muted-foreground">
              <tr>
                <th className="px-1.5 py-1 text-center">{t("fin.col.place")}</th>
                <th className="px-1.5 py-1 text-left">{t("fin.col.name")}</th>
                <th className="px-1.5 py-1 text-center">{t("fin.col.box")}</th>
                {data.hasPenalty && <th className="px-1.5 py-1 text-center">{t("fin.col.points")}</th>}
                <th className="px-1.5 py-1 text-right">{t("fin.col.keep")}</th>
                <th className="px-1.5 py-1 text-right">{t("fin.col.scale")}</th>
                <th className="px-1.5 py-1 text-right">{t("fin.col.total")}</th>
                <th className="px-1.5 py-1 text-right">{t("fin.col.big")}</th>
                {canManage && <th className="px-1 py-1" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-border">
              {data.rows.map((r) => (
                <tr key={r.id} data-testid="fin-trow">
                  <td className="px-1.5 py-1 text-center font-bold text-slate-700 dark:text-foreground">{r.rank == null ? "—" : r.rank}</td>
                  <td className="px-1.5 py-1 text-slate-800 dark:text-foreground">{r.name}{r.reserve ? ` (${t("cl.reserve")})` : ""}</td>
                  <td className="px-1.5 py-1 text-center text-slate-500">{r.place}</td>
                  {data.hasPenalty && <td className="px-1.5 py-1 text-center text-indigo-700 dark:text-indigo-400">{r.penalty == null ? "" : r.penalty}</td>}
                  <td className="px-1.5 py-1 text-right tabular-nums">{r.keep == null ? "" : fmtKg(r.keep)}</td>
                  <td className="px-1.5 py-1 text-right tabular-nums">{r.scale == null ? "" : fmtKg(r.scale)}</td>
                  <td className="px-1.5 py-1 text-right tabular-nums font-bold text-amber-700 dark:text-amber-400" data-testid="fin-total">{r.total == null ? "" : fmtKg(r.total)}</td>
                  <td className="px-1.5 py-1 text-right tabular-nums text-cyan-700 dark:text-cyan-400" data-testid="fin-bigcell">{r.big == null ? "" : fmtKg(r.big)}</td>
                  {canManage && (
                    <td className="px-1 py-1 text-right">
                      <button type="button" onClick={() => { setEditId(r.id); setOpen(true); setTimeout(() => { if (entryRef.current && entryRef.current.scrollIntoView) entryRef.current.scrollIntoView({ block: "center", behavior: "smooth" }); }, 50); }} title={t("fin.editRow")} aria-label={t("fin.editRow")} className="p-1 rounded-md text-slate-500 hover:text-cyan-700" data-testid="fin-edit-row">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.biggest && (
        <p className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-400" data-testid="fin-biggest">
          {t("fin.biggestOverall")}: {data.biggest.name} — {fmtKg(data.biggest.kg)} {t("comp.kg")}
        </p>
      )}

      {/* ---- the export */}
      <div className="space-y-1">
        <p className="text-[11px] font-semibold text-slate-500 dark:text-muted-foreground">{t("fin.export")}</p>
        <div className="flex gap-1.5">
          {expBtn("xlsx", FileSpreadsheet, "Excel")}
          {expBtn("pdf", FileText, "PDF")}
          {expBtn("jpeg", ImageIcon, "JPEG")}
          {expBtn("png", ImageIcon, "PNG")}
        </div>
      </div>
    </div>
  );
}
