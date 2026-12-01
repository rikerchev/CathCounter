import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Waves, Tag, Anchor, Fish, Ruler, Package, Settings2, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import * as sessionStore from "@/lib/sessionStore";
import TackleSelect from "@/components/TackleSelect";
import SpotShape from "@/components/SpotShape";
import { ROD_COLORS, rodColorIndex, spotShape } from "@/lib/rodColors";
import { MAX_COMPETITION_RODS, MIN_COMPETITION_SPOTS } from "@/lib/competition";

// v4.001 — the preparation of the spots, kept out of the way (lower on the
// page): how many spots, the name/distance and colour of each, the groundbait,
// bait and hook. It is open at the start (no cast yet) and folded afterwards, so
// it cannot get in the way of the quick work with the countdown.
const COPY_KEYS = ["feeder", "feeder2", "bait", "hook_size", "rod_model", "line", "feeder_basket", "rig_details"];

export default function SpotSetup({ competition, rods, tackle, mixedGroundbaits, onConfigChange }) {
  const { t } = useLanguage();
  const [openPref, setOpenPref] = useState(null); // null = automatic
  const [selId, setSelId] = useState(null);
  const [advanced, setAdvanced] = useState(false);

  const open = openPref === null ? competition.casts.length === 0 : openPref;
  const sel = rods.find((r) => r.id === selId) || rods.find((r) => r.id === competition.activeRodId) || rods[0];
  const config = (sel && sel.config) || {};
  const change = (patch) => sel && onConfigChange(sel.id, { ...config, ...patch });

  const mixedNames = (mixedGroundbaits || []).map((g) => g.name);
  const groundbaits = (tackle || []).filter((it) => it.category === "groundbait");
  const baits = (tackle || []).filter((it) => !it.category || it.category === "bait");
  const hooks = (tackle || []).filter((it) => it.category === "hook");
  const lines = (tackle || []).filter((it) => it.category === "line");
  const others = (tackle || []).filter((it) => it.category === "other");
  const feederBaskets = (tackle || []).filter((it) => it.category === "feeder");
  const rodModels = (tackle || []).filter((it) => it.category === "rod");

  const applyToAll = () => {
    if (!sel) return;
    for (const r of rods) {
      if (r.id === sel.id) continue;
      const patch = {};
      for (const k of COPY_KEYS) patch[k] = config[k] || "";
      onConfigChange(r.id, { ...(r.config || {}), ...patch });
    }
  };

  return (
    <div className="rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpenPref(!open)}
        className="w-full flex items-center justify-between px-3 py-2 text-sm font-semibold text-slate-800 dark:text-foreground"
      >
        <span className="flex items-center gap-1.5">
          <Waves className="w-4 h-4 text-cyan-600" /> {t("spot.setup")}
        </span>
        {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>

      {open && sel && (
        <div className="px-3 pb-3 space-y-3">
          {/* how many spots */}
          <div className="flex items-center gap-2">
            <Label className="text-xs text-slate-600 dark:text-muted-foreground flex-shrink-0">{t("spot.count")}</Label>
            <div className="flex gap-1.5">
              {Array.from({ length: MAX_COMPETITION_RODS - MIN_COMPETITION_SPOTS + 1 }, (_, i) => MIN_COMPETITION_SPOTS + i).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => sessionStore.setCompetitionRodCount(n)}
                  className={`w-12 h-9 rounded-lg text-sm font-semibold ${
                    rods.length === n ? "bg-cyan-600 text-white" : "bg-slate-100 dark:bg-accent text-slate-600 dark:text-foreground"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          {/* the spot being prepared */}
          <div className="flex gap-1.5">
            {rods.map((r) => {
              const c = ROD_COLORS[rodColorIndex(r)];
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelId(r.id)}
                  className={`flex-1 h-10 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border-2 ${
                    sel.id === r.id ? "border-slate-700 dark:border-white" : "border-transparent bg-slate-100 dark:bg-accent"
                  }`}
                >
                  <SpotShape shape={spotShape(r.id)} color={c.hex} size={16} />
                  <span className="text-slate-800 dark:text-foreground">{t("spot.spot")} {r.id}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-2.5 rounded-xl bg-slate-900 p-3">
            <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
              <div className="space-y-1">
                <Label className="text-xs text-white flex items-center gap-1">
                  <Ruler className="w-3 h-3" /> {t("spot.nameDistance")}
                </Label>
                <Input
                  value={config.distance || ""}
                  onChange={(e) => change({ distance: e.target.value })}
                  placeholder="30m"
                  maxLength={30}
                  className="h-9 text-sm"
                />
              </div>
              <Select value={String(rodColorIndex(sel))} onValueChange={(v) => change({ rodColor: parseInt(v, 10) })}>
                <SelectTrigger className="h-9 w-auto gap-1 text-sm px-2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROD_COLORS.map((c, i) => (
                    <SelectItem key={i} value={String(i)}>
                      <div className="flex items-center gap-2">
                        <div className={`w-3.5 h-3.5 rounded-full ${c.bar}`} />
                        <span>{t(c.nameKey)}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <TackleSelect
                icon={Waves}
                label={t("rod.groundbait1")}
                placeholder={t("rod.selectGroundbait")}
                items={[...groundbaits, ...mixedNames.map((n) => ({ id: n, name: n }))]}
                value={config.feeder}
                onChange={(v) => change({ feeder: v })}
              />
              <TackleSelect
                icon={Waves}
                label={t("rod.groundbait2")}
                placeholder={t("rod.groundbait2Placeholder")}
                clearLabel={t("rod.noGroundbait2")}
                items={[...groundbaits, ...mixedNames.map((n) => ({ id: n, name: n }))]}
                value={config.feeder2}
                onChange={(v) => change({ feeder2: v })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <TackleSelect
                icon={Tag}
                label={t("rod.bait")}
                placeholder={t("rod.selectBait")}
                items={baits}
                value={config.bait}
                onChange={(v) => change({ bait: v })}
              />
              <TackleSelect
                icon={Anchor}
                label={t("rod.hook")}
                placeholder={t("rod.selectHook")}
                items={hooks}
                value={config.hook_size}
                onChange={(v) => change({ hook_size: v })}
              />
            </div>

            <button
              type="button"
              onClick={() => setAdvanced(!advanced)}
              className="flex items-center gap-1 text-xs text-white hover:text-white/80"
            >
              <Settings2 className="w-3 h-3" />
              {advanced ? t("rod.basicMode") : t("rod.advancedMode")}
            </button>

            {advanced && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <TackleSelect
                    icon={Fish}
                    label={t("rod.model")}
                    placeholder={t("rod.selectRod")}
                    items={rodModels}
                    value={config.rod_model}
                    onChange={(v) => change({ rod_model: v })}
                  />
                  <TackleSelect
                    icon={Ruler}
                    label={t("rod.line")}
                    placeholder={t("rod.selectLine")}
                    items={lines}
                    value={config.line}
                    onChange={(v) => change({ line: v })}
                  />
                </div>
                <TackleSelect
                  icon={Waves}
                  label={t("rod.feeder")}
                  placeholder={t("rod.selectFeeder")}
                  clearLabel={t("rod.noFeeder")}
                  items={feederBaskets}
                  value={config.feeder_basket}
                  onChange={(v) => change({ feeder_basket: v })}
                />
                <TackleSelect
                  icon={Package}
                  label={t("rod.other")}
                  placeholder={t("rod.selectOther")}
                  items={others}
                  value={config.rig_details}
                  onChange={(v) => change({ rig_details: v })}
                />
              </>
            )}
          </div>

          <Button type="button" variant="outline" onClick={applyToAll} className="w-full h-9 text-xs">
            <Copy className="w-3.5 h-3.5 mr-1.5" /> {t("spot.applyAll")}
          </Button>
        </div>
      )}
    </div>
  );
}
