import React, { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import CatchTackleFields from "@/components/CatchTackleFields";
import CastPointField from "@/components/CastPointField";
import { anglerPoints, parseCast, castToString } from "@/lib/castPoint";
import { useLanguage } from "@/lib/i18n";
import { listBait } from "@/lib/baitRepository";
import { saveCatch } from "@/lib/catchRepository";
import { spotNumbers, prefillSpot, planSpotFill, CAST_KEY, STAND_KEY } from "@/lib/catchTackle";
import { CHANGED_TEXT } from "@/components/TackleField";
import SpotShape from "@/components/SpotShape";
import { ROD_COLORS, spotColorIndex, spotShape } from "@/lib/rodColors";

// v7.055 — "Допълни стръв и захранки" of a session: for every spot of the session the angler picks (from the
// inventory, or types once) the groundbait 1/2, bait, hook, line, feeder, rod and the distance that were used
// there; the values are written into ALL catches of that spot where the field is still empty (or into all of
// them with "overwrite"). The location of the catches is never touched. The dialog starts from what the spot's
// catches already say (the most frequent value), so a half-filled spot only needs a tap on "Запиши".
export default function SessionTackleDialog({ open, session, onClose, onSaved }) {
  const { t } = useLanguage();
  const [tackle, setTackle] = useState([]);
  const [values, setValues] = useState({}); // spot number -> { field: value }
  const [base, setBase] = useState({}); // spot number -> the values the dialog started from (v7.058: what counts as a change)
  const [overwrite, setOverwrite] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(false); // v7.058 - write only the fields that were changed
  const [saving, setSaving] = useState(false);
  const spots = useMemo(() => spotNumbers(session), [session]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listBait().then((l) => { if (!cancelled) setTackle(l || []); }).catch(() => {});
    const init = {};
    for (const n of spotNumbers(session)) init[n] = prefillSpot(session, n);
    setValues(init);
    setBase(init);
    setOverwrite(false);
    setOnlyChanges(false);
    return () => { cancelled = true; };
  }, [open, session]);

  const plans = useMemo(
    () => spots.flatMap((n) => planSpotFill(session, n, values[n] || {}, overwrite, onlyChanges ? (base[n] || {}) : null)),
    [spots, session, values, overwrite, onlyChanges, base],
  );
  const fieldCount = plans.reduce((s, p) => s + Object.keys(p.patch).filter((k) => k !== "cast_lng" && k !== "stand_lng").length, 0); // the cast point (cast_lat + cast_lng) counts once

  const setValue = (n, key, v) => setValues((all) => ({ ...all, [n]: { ...(all[n] || {}), [key]: v } }));

  const save = async () => {
    setSaving(true);
    try {
      for (const p of plans) await saveCatch({ ...p.catch, ...p.patch });
      onSaved && onSaved(plans.length);
    } catch {
      onSaved && onSaved(-1);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="session-tackle-dialog">
        <DialogHeader>
          <DialogTitle>{t("tk.fillTitle")}</DialogTitle>
          <DialogDescription>{t("tk.fillHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {spots.map((n) => {
            const count = (session || []).filter((c) => (Number(c.rod) || 1) === n).length;
            return (
              <div key={n} className="rounded-xl border border-slate-200 dark:border-border p-3 space-y-3" data-testid={`spot-block-${n}`}>
                <div className="text-sm font-semibold text-slate-700 dark:text-foreground flex items-center gap-1.5" data-testid={`spot-title-${n}`} data-shape={spotShape(n)}>
                  <SpotShape shape={spotShape(n)} color={ROD_COLORS[spotColorIndex({ id: n })].hex} size={18} />
                  <span>{t("spot.spot")} {n} <span className="font-normal text-slate-400">· {count} {t("sessions.catches").toLowerCase()}</span></span>
                </div>
                <CatchTackleFields tackle={tackle} values={values[n] || {}} onChange={(k, v) => setValue(n, k, v)} idPrefix={`st${n}`} baseline={base[n] || {}} />
                {/* v7.060 - the place of the cast, marked on the map once for the spot: goes into all its catches */}
                <CastPointField
                  idPrefix={`st${n}`}
                  spot={n}
                  cast={parseCast((values[n] || {})[CAST_KEY] || "")}
                  onCast={(p) => setValue(n, CAST_KEY, p ? castToString(p.lat, p.lng) : "")}
                  stand={parseCast((values[n] || {})[STAND_KEY] || "")}
                  onStand={(p) => setValue(n, STAND_KEY, p ? castToString(p.lat, p.lng) : "")}
                  gps={anglerPoints((session || []).filter((c) => (Number(c.rod) || 1) === n))}
                  changedCast={!!(values[n] || {})[CAST_KEY] && (values[n] || {})[CAST_KEY] !== (base[n] || {})[CAST_KEY]}
                  changedStand={!!(values[n] || {})[STAND_KEY] && (values[n] || {})[STAND_KEY] !== (base[n] || {})[STAND_KEY]}
                />
              </div>
            );
          })}
          <p className="text-xs"><span className={CHANGED_TEXT}>{t("tk.changedHint")}</span></p>
          <label className="flex items-start gap-2 text-sm text-slate-600 dark:text-muted-foreground cursor-pointer select-none">
            <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} className="w-4 h-4 mt-0.5 accent-cyan-600" data-testid="fill-only-changes" />
            <span>{t("tk.onlyChanges")}</span>
          </label>
          <label className={`flex items-start gap-2 text-sm text-slate-600 dark:text-muted-foreground select-none ${onlyChanges ? "opacity-40" : "cursor-pointer"}`}>
            <input type="checkbox" checked={overwrite && !onlyChanges} disabled={onlyChanges} onChange={(e) => setOverwrite(e.target.checked)} className="w-4 h-4 mt-0.5 accent-cyan-600" data-testid="fill-overwrite" />
            <span>{t("tk.overwrite")}</span>
          </label>
          <p className="text-xs text-slate-500" data-testid="fill-summary">
            {plans.length > 0 ? t("tk.willFill").replace("{fields}", String(fieldCount)).replace("{catches}", String(plans.length)) : (onlyChanges ? t("tk.noChanges") : t("tk.nothingToFill"))}
          </p>
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving} className="min-h-[44px]">{t("common.cancel")}</Button>
            <Button type="button" onClick={save} disabled={saving || plans.length === 0} className="min-h-[44px] bg-cyan-600 hover:bg-cyan-700" data-testid="fill-save">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t("common.save")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
