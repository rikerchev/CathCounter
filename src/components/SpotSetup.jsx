import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Waves, Tag, Anchor, Fish, Ruler, Package, Settings2, ChevronDown, ChevronUp, Copy, Pencil, Check, RotateCcw, MapPin, Navigation, Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useToast } from "@/components/ui/use-toast";
import { getCurrentLocation } from "@/lib/geolocation";
import * as sessionStore from "@/lib/sessionStore";
import TackleSelect from "@/components/TackleSelect";
import SpotShape from "@/components/SpotShape";
import { ROD_COLORS, SPOT_COLOR_ORDER, spotColorIndex, spotShape } from "@/lib/rodColors";
import { MAX_COMPETITION_RODS, MIN_COMPETITION_SPOTS } from "@/lib/competition";

// v4.001 — the preparation of the spots, kept out of the way (lower on the
// page): how many spots, the name/distance and colour of each, the groundbait,
// bait and hook. It is open at the start (no cast yet) and folded afterwards, so
// it cannot get in the way of the quick work with the countdown.
// v5.001 — the same setup serves the normal session (1..5 spots, location field in the
// advanced part): the number range, the way the number is changed and whether a cast was
// already made come from the props; without them it is the competition's (2..3).
const COPY_KEYS = ["feeder", "feeder2", "bait", "hook_size", "rod_model", "line", "feeder_basket", "rig_details"];

export default function SpotSetup({
  competition,
  rods,
  tackle,
  mixedGroundbaits,
  onConfigChange,
  minSpots = MIN_COMPETITION_SPOTS,
  maxSpots = MAX_COMPETITION_RODS,
  onSetCount = (n) => sessionStore.setCompetitionRodCount(n),
  hasCasts = competition ? competition.casts.length > 0 : false,
  activeRodId = competition ? competition.activeRodId : null,
  showLocation = false,
}) {
  const { t, lang } = useLanguage();
  const { toast } = useToast();
  const [locating, setLocating] = useState(false);
  const [openPref, setOpenPref] = useState(null); // null = automatic
  const [selId, setSelId] = useState(null);
  const [advanced, setAdvanced] = useState(false);
  const [renaming, setRenaming] = useState(false); // v4.005 — pencil: the name of the selected spot

  const open = openPref === null ? !hasCasts : openPref;
  const sel = rods.find((r) => r.id === selId) || rods.find((r) => r.id === activeRodId) || rods[0];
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

  const getLocation = async () => {
    setLocating(true);
    try {
      const { name, latitude, longitude } = await getCurrentLocation(lang);
      change({ location: name, lat: latitude, lng: longitude });
      toast({ title: t("session.locationSet") });
    } catch (err) {
      const msg = err?.message === "not_supported"
        ? t("session.geolocationNotSupported")
        : err?.code === 1
          ? t("session.locationPermissionDenied")
          : t("session.couldNotGetLocation");
      toast({ title: msg, variant: "destructive" });
    } finally {
      setLocating(false);
    }
  };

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
              {Array.from({ length: maxSpots - minSpots + 1 }, (_, i) => minSpots + i).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onSetCount(n)}
                  className={`${maxSpots > 3 ? "w-10" : "w-12"} h-9 rounded-lg text-sm font-semibold ${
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
              const c = ROD_COLORS[spotColorIndex(r)];
              const custom = (r.config && r.config.spotName) || "";
              return (
                <div key={r.id} className="relative flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelId(r.id);
                      setRenaming(false);
                    }}
                    className={`w-full h-10 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border-2 pl-1 pr-7 ${
                      sel.id === r.id ? "border-slate-700 dark:border-white" : "border-transparent bg-slate-100 dark:bg-accent"
                    }`}
                  >
                    <SpotShape shape={spotShape(r.id)} color={c.hex} size={16} />
                    <span className="text-slate-800 dark:text-foreground truncate">{custom || `${t("spot.spot")} ${r.id}`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelId(r.id);
                      setRenaming(true);
                    }}
                    aria-label={t("spot.rename")}
                    title={t("spot.rename")}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
          {renaming && (
            <div className="flex items-center gap-2">
              <Input
                value={config.spotName || ""}
                onChange={(e) => change({ spotName: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setRenaming(false);
                }}
                placeholder={`${t("spot.spot")} ${sel.id}`}
                aria-label={t("spot.rename")}
                maxLength={30}
                autoFocus
                className="h-9 text-sm"
              />
              {/* v4.009 — back to the default name ("Spot N"), which follows the app language */}
              {!!config.spotName && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => change({ spotName: "" })}
                  aria-label={t("spot.renameReset")}
                  title={t("spot.renameReset")}
                  className="h-9 px-3"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
              )}
              <Button type="button" onClick={() => setRenaming(false)} className="h-9 px-3 bg-cyan-600 hover:bg-cyan-700 text-white">
                <Check className="w-4 h-4" />
              </Button>
            </div>
          )}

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
              <Select value={String(spotColorIndex(sel))} onValueChange={(v) => change({ rodColor: parseInt(v, 10) })}>
                <SelectTrigger className="h-9 w-auto gap-1 text-sm px-2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SPOT_COLOR_ORDER.map((i) => [ROD_COLORS[i], i]).map(([c, i]) => (
                    <SelectItem key={i} value={String(i)}>
                      <div className="flex items-center gap-2">
                        <div className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: c.hex }} />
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
                {showLocation && (
                  <div className="space-y-1">
                    <Label className="text-xs text-white flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {t("rod.location")}
                    </Label>
                    <div className="flex gap-1">
                      <Input
                        value={config.location || ""}
                        onChange={(e) => change({ location: e.target.value })}
                        placeholder={t("rod.location")}
                        className="h-9 text-sm"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-9 w-10 flex-shrink-0"
                        onClick={getLocation}
                        disabled={locating}
                      >
                        {locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Navigation className="w-4 h-4" />}
                      </Button>
                    </div>
                  </div>
                )}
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
