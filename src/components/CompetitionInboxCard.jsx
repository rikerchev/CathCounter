import React from "react";
import { Scale, MessageSquare, CheckCheck, Check, Reply, Loader2 } from "lucide-react";
import { fmtKg } from "@/lib/competitionLive";

// v6.020 - "Съобщения от участници": for the organizer / the administrator. What the participants wrote to him and the
// automatic alerts "a scale fish (кантарна риба) was landed - it has to be weighed and released". An item stays here
// until the organizer presses "Готово" (it is marked on the registration of the participant, see compInbox.markOutDone).
const hm = (ts) => (ts ? new Date(ts).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" }) : "");

export function pendingInbox(rows) {
  const items = [];
  for (const r of rows || []) {
    for (const it of r.out || []) {
      if (!it.done) items.push({ ...it, regId: r.id, name: r.name, sector: r.sector, box: r.box });
    }
  }
  return items.sort((a, b) => b.at - a.at);
}

export default function CompetitionInboxCard({ rows, t, busyId, onDone, onReply, onSeen }) {
  const items = pendingInbox(rows);
  if (items.length === 0) return null;
  const hasScale = items.some((i) => i.k === "scale");
  return (
    <div className={`rounded-xl border-2 p-2 shadow-sm space-y-1.5 ${hasScale ? "border-red-400 bg-red-50 dark:bg-red-900/10" : "border-cyan-300 bg-cyan-50/60 dark:bg-cyan-900/10"}`} data-testid="inbox-card">
      <h2 className="font-bold text-[13px] text-slate-800 dark:text-foreground flex items-center gap-1.5">
        <MessageSquare className="w-3.5 h-3.5 text-cyan-700" /> {t("ib.title")} ({items.length})
      </h2>
      <div className="space-y-1.5">
        {items.map((it) => {
          const place = [it.sector, it.box].filter(Boolean).join("·");
          const scale = it.k === "scale";
          return (
            <div key={`${it.regId}-${it.id}`} className={`rounded-lg px-2 py-1.5 flex items-start gap-2 ${scale ? "bg-white dark:bg-card border border-red-300" : "bg-white dark:bg-card border border-slate-200 dark:border-border"}`} data-testid={scale ? "inbox-scale" : "inbox-msg"}>
              {scale ? <Scale className="w-5 h-5 shrink-0 mt-0.5 text-red-600" /> : <MessageSquare className="w-4 h-4 shrink-0 mt-0.5 text-cyan-700" />}
              <div className="min-w-0 flex-1 leading-tight">
                <p className="text-[13px] font-semibold text-slate-800 dark:text-foreground break-words">
                  {it.name}{place ? ` · ${place}` : ""} <span className="text-[10px] font-normal text-slate-400">{hm(it.at)}</span>
                  {/* v6.023 - the organizer has pressed "Получих": the participant sees it */}
                  {it.seen > 0 && <span className="ml-1.5 text-[10px] font-semibold px-1 py-0.5 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-300" data-testid="inbox-seen">{t("ib.seenAt")} {hm(it.seen)}</span>}
                </p>
                {scale ? (
                  <p className="text-[12px] text-red-700 dark:text-red-400 font-semibold break-words">
                    {t("ib.scale")}{it.w > 0 ? ` ${fmtKg(it.w)} ${t("comp.kg")}` : ""} — {t("ib.scaleText")}
                  </p>
                ) : (
                  <p className="text-[12px] text-slate-700 dark:text-foreground whitespace-pre-wrap break-words">{it.t}</p>
                )}
                <div className="flex gap-1.5 mt-1">
                  {!it.seen && onSeen && (
                    <button type="button" onClick={() => onSeen(it)} disabled={busyId === it.id} className="min-h-[32px] px-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-60" data-testid="inbox-got">
                      {busyId === it.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}{t("ib.got")}
                    </button>
                  )}
                  <button type="button" onClick={() => onDone(it)} disabled={busyId === it.id} className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-60" data-testid="inbox-done">
                    {busyId === it.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCheck className="w-3.5 h-3.5" />}{t("ib.done")}
                  </button>
                  {!scale && (
                    <button type="button" onClick={() => onReply(it)} className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 dark:border-border text-slate-700 dark:text-foreground text-xs font-semibold inline-flex items-center gap-1" data-testid="inbox-reply">
                      <Reply className="w-3.5 h-3.5" />{t("ib.reply")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
