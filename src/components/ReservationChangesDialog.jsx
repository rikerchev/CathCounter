import React from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import DialogSaveBar from "@/components/DialogSaveBar";
import { useLanguage } from "@/lib/i18n";

export const CANCEL_CHOICE = "__cancel";

// v6.063 — the owner removed boxes that are reserved: every such reservation (today or later) gets a new free box for the same
// day or is cancelled; the person who reserved is told either way. Nothing is saved until every reservation has an answer.
//   affected   [{ id, name, phone, date, label }]
//   choices    { [reservation id]: "<new label>" | CANCEL_CHOICE }
//   optionsFor (reservation) => the free labels of its day
export default function ReservationChangesDialog({ open, affected = [], choices = {}, optionsFor, onChoose, onConfirm, onClose, saving = false, notifyCount = 0, formatDate }) {
  const { t } = useLanguage();
  const complete = affected.every((r) => choices[r.id]);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogSaveBar
          title={t("rb.resolveTitle")}
          onSave={onConfirm}
          onCancel={onClose}
          saving={saving}
          saveLabel={t("rb.confirmChanges")}
          disabled={!complete}
        />
        <div className="space-y-3" data-testid="rb-resolve">
          <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("rb.resolveHint")}</p>
          {affected.map((r) => {
            const opts = optionsFor ? optionsFor(r) : [];
            return (
              <div key={r.id} className="rounded-xl border border-slate-200 dark:border-border p-3 space-y-2" data-testid="rb-resolve-row">
                <p className="text-sm font-medium text-slate-800 dark:text-foreground">
                  {r.name || "—"}{r.phone ? ` · ${r.phone}` : ""}
                </p>
                <p className="text-xs text-slate-500 dark:text-muted-foreground">
                  {formatDate ? formatDate(r.date) : r.date} · {t("sr.sector")} {r.label}
                </p>
                <select
                  value={choices[r.id] || ""}
                  onChange={(e) => onChoose(r.id, e.target.value)}
                  className="w-full min-h-[44px] rounded-md border border-input bg-transparent px-3 text-sm"
                  data-testid="rb-resolve-select"
                >
                  <option value="">{t("rb.pickNew")}</option>
                  {opts.map((l) => (
                    <option key={l} value={l}>{`${t("sr.sector")} ${l}`}</option>
                  ))}
                  <option value={CANCEL_CHOICE}>{t("rb.cancelRes")}</option>
                </select>
                {opts.length === 0 && <p className="text-xs text-amber-600 dark:text-amber-400">{t("rb.noFree")}</p>}
              </div>
            );
          })}
          {notifyCount > 0 && <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("rb.willNotify")}: {notifyCount}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
