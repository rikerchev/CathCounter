import React, { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Camera, Fish, Loader2, Thermometer, Wind, Gauge, Compass, Scale } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { getWeatherForCatch, getLastKnownWeather } from "@/lib/weather";
import { COMPASS, nearestOctant } from "@/lib/fishActivity";
import { saveCatch } from "@/lib/catchRepository";
import { savePendingPhoto } from "@/lib/pendingPhotos";
import { syncAll } from "@/lib/syncEngine";
import SpeciesSelector from "@/components/SpeciesSelector";
import SpotShape from "@/components/SpotShape";
import { sanitizeWeightInput, parseWeight } from "@/lib/weightInput";

// v4.005 — the fixed weights (kg) offered under the weight field in the competition: one row
const FIXED_WEIGHTS = [0.5, 1, 1.5, 2, 2.5, 3];

const formatDuration = (s) => {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}m ${sec}s`;
};

// v4.001 — `fast` (competition mode): the weight field takes the focus when the
// dialog opens; `spot` ({ id, shape, hex }): the catch belongs to a spot, not to a rod.
// In every case the title and the Save button sit in a bar fixed to the top of the
// dialog, so saving never needs a scroll, and the weight starts empty.
// v4.004 — in the competition (`fast`) the species chosen last is chosen again when the
// dialog opens: the bait is usually for one species, so most of the time it is one
// tap less. Kept in localStorage (best effort).
const LAST_SPECIES_KEY = "catchcount_last_species";
function readLastSpecies() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_SPECIES_KEY) || "null");
    return v && typeof v.species === "string" ? v : null;
  } catch {
    return null;
  }
}
function writeLastSpecies(species, custom) {
  try {
    localStorage.setItem(LAST_SPECIES_KEY, JSON.stringify({ species, custom: custom || "" }));
  } catch {
    // ignore
  }
}

export default function SaveCatchDialog({ open, onOpenChange, catchData, onSave, spot = null, fast = false }) {
  const { t, lang } = useLanguage();
  const [species, setSpecies] = useState("");
  const [customSpecies, setCustomSpecies] = useState("");
  const [notes, setNotes] = useState("");
  const [weight, setWeight] = useState("");
  const [airTemp, setAirTemp] = useState("");
  const [cloudiness, setCloudiness] = useState("");
  const [windSpeed, setWindSpeed] = useState("");
  const [airPressure, setAirPressure] = useState("");
  // v3.174 — water temperature (estimated or measured), wind direction (degrees of the
  // nearest of 8 compass points) and the 3 h pressure change (from the reading).
  // v3.176 — the water temperature is no longer typed in (nobody measures it): the
  // estimate from the last days' air temperature is saved with the catch as it is.
  const [waterTemp, setWaterTemp] = useState("");
  const [windDir, setWindDir] = useState("");
  const [scaleFish, setScaleFish] = useState(false); // v5.009 — weighed at once and put back / into a carp sack
  const weatherExtrasRef = useRef({});
  const prefilledWaterRef = useRef("");
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fetchingWeather, setFetchingWeather] = useState(false);
  const fileInputRef = useRef(null);
  const weightRef = useRef(null);

  useEffect(() => {
    if (open) {
      const last = fast ? readLastSpecies() : null;
      setSpecies(last ? last.species : "");
      setCustomSpecies(last ? last.custom || "" : "");
      setNotes("");
      setWeight(""); // v4.001 — empty: quicker to type
      setAirTemp("");
      setCloudiness("");
      setWindSpeed("");
      setAirPressure("");
      setWaterTemp("");
      setWindDir("");
      setScaleFish(false);
      weatherExtrasRef.current = {};
      prefilledWaterRef.current = "";
      setPhotoPreview(null);
      setPhotoFile(null);
    }
  }, [open]);

  // v3.171 — live weather when online; when the device is offline (or the
  // request fails / is slow) the last known reading, from the moment the device
  // was last online. Never overwrites something the user already typed.
  useEffect(() => {
    if (!open) return;
    const lat = catchData?.lat ?? null;
    const lng = catchData?.lng ?? null;
    let cancelled = false;
    setFetchingWeather(true);
    getWeatherForCatch(lat, lng)
      .then((w) => {
        if (cancelled || !w) return;
        setAirTemp((v) => v || String(w.air_temperature));
        setCloudiness((v) => v || w.cloudiness);
        setWindSpeed((v) => v || String(w.wind_speed));
        if (w.air_pressure != null) setAirPressure((v) => v || String(w.air_pressure));
        weatherExtrasRef.current = { pressure_trend: w.pressure_trend };
        if (w.water_temperature != null) {
          prefilledWaterRef.current = String(w.water_temperature);
          setWaterTemp((v) => v || String(w.water_temperature));
        }
        const oct = nearestOctant(w.wind_direction);
        if (oct != null) setWindDir((v) => v || String(oct));
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setFetchingWeather(false); });
    return () => { cancelled = true; };
  }, [open, catchData]);

  const handlePhotoClick = () => {
    fileInputRef.current?.click();
  };

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Show the local preview immediately — no network involved at all. The
    // photo itself is only compressed and written to the local pending-
    // photos gallery (see handleSave), then uploaded in the background by
    // the sync engine (src/lib/syncEngine.js) whenever the device has a
    // connection — never something the "Save" tap has to wait on.
    setPhotoPreview(URL.createObjectURL(file));
    setProcessingPhoto(true);
    try {
      const { compressImage } = await import("@/lib/imageCompression");
      setPhotoFile(await compressImage(file));
    } catch {
      setPhotoFile(file); // never lose the photo — fall back to the original
    } finally {
      setProcessingPhoto(false);
    }
  };

  // v5.009 — "Кантарна риба": weighed at once and put back (or into a separate carp sack), so it
  // does not go into the keepnet — it is not added to the weight of the keepnet reminder
  // v5.010 — in the quick window the tick is the first cell of the species buttons (two rows of four)
  const scaleFishCell = (
    <label
      title={t("saveCatch.scaleFishHint")}
      className={`flex items-center justify-center gap-1 rounded-lg border px-1 min-h-[36px] cursor-pointer select-none text-xs font-medium ${
        scaleFish
          ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
          : "border-slate-300 dark:border-border text-slate-600"
      }`}
    >
      <input
        type="checkbox"
        checked={scaleFish}
        onChange={(e) => setScaleFish(e.target.checked)}
        className="w-4 h-4 accent-amber-600 flex-shrink-0"
      />
      <span className="truncate">{t("saveCatch.scaleFishShort")}</span>
    </label>
  );
  const scaleFishRow = (
    <label className="flex items-start gap-2 rounded-xl border border-slate-200 dark:border-border px-3 py-2 cursor-pointer select-none">
      <input
        type="checkbox"
        checked={scaleFish}
        onChange={(e) => setScaleFish(e.target.checked)}
        className="w-5 h-5 mt-0.5 accent-cyan-600 flex-shrink-0"
      />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-foreground">
          <Scale className="w-4 h-4 text-cyan-600" /> {t("saveCatch.scaleFish")}
        </span>
        <span className="block text-xs text-slate-500 dark:text-muted-foreground">{t("saveCatch.scaleFishHint")}</span>
      </span>
    </label>
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      // v3.171 — Save tapped before the weather arrived (slow/no connection):
      // use the last known reading instead of saving the catch without weather.
      let airTempV = airTemp;
      let cloudinessV = cloudiness;
      let windSpeedV = windSpeed;
      let airPressureV = airPressure;
      let waterTempV = waterTemp;
      let windDirV = windDir;
      let pressureTrendV = weatherExtrasRef.current.pressure_trend;
      if (!airTempV && !cloudinessV && !windSpeedV && !airPressureV) {
        const known = getLastKnownWeather(catchData?.lat ?? null, catchData?.lng ?? null);
        if (known) {
          airTempV = String(known.air_temperature);
          cloudinessV = known.cloudiness;
          windSpeedV = String(known.wind_speed);
          if (known.air_pressure != null) airPressureV = String(known.air_pressure);
          if (known.water_temperature != null && !waterTempV) waterTempV = String(known.water_temperature);
          if (nearestOctant(known.wind_direction) != null && !windDirV) windDirV = String(nearestOctant(known.wind_direction));
          if (pressureTrendV == null) pressureTrendV = known.pressure_trend;
        }
      }
      const payload = {
        ...catchData,
        species: species === "other" ? (customSpecies.trim() || undefined) : (species || undefined),
        notes: notes.trim() || undefined,
        weight: parseWeight(weight),
        air_temperature: airTempV ? parseFloat(airTempV) : undefined,
        cloudiness: cloudinessV || undefined,
        wind_speed: windSpeedV ? parseFloat(windSpeedV) : undefined,
        air_pressure: airPressureV ? parseFloat(airPressureV) : undefined,
        water_temperature: waterTempV ? parseFloat(waterTempV) : undefined,
        wind_direction: windDirV !== "" ? parseInt(windDirV, 10) : undefined,
        pressure_trend: pressureTrendV != null ? pressureTrendV : undefined,
        scale_fish: scaleFish ? true : undefined,
        // photo_url intentionally left unset — the photo (if any) is saved
        // locally below, linked to the catch's id, and gets its photo_url
        // filled in once the background upload completes.
        latitude: catchData.lat != null ? catchData.lat : undefined,
        longitude: catchData.lng != null ? catchData.lng : undefined,
        date: new Date().toISOString(),
      };

      if (fast && species) writeLastSpecies(species, customSpecies);
      const created = onSave ? await onSave(payload) : await saveCatch(payload);

      if (photoFile && created?.id) {
        // Local write only (IndexedDB) — fast and works offline. Never
        // awaited past this point, so it can't slow down or block Save. The
        // background sync wakes up right after and picks up the upload
        // whenever there's a connection.
        savePendingPhoto(photoFile, null, created.id)
          .then(() => syncAll({ light: true }))
          .catch(() => {});
      }

      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  if (!catchData) return null;

  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md max-h-[90vh] overflow-y-auto"
        onOpenAutoFocus={(e) => {
          if (fast) {
            e.preventDefault();
            weightRef.current?.focus();
          }
        }}
      >
        {/* v4.001 — fixed bar: the title and "Save" stay in view while the form scrolls */}
        <div className="sticky top-0 z-10 -mx-6 -mt-6 px-6 pr-12 pt-5 pb-3 bg-background border-b flex items-center gap-3">
          <DialogHeader className="flex-1 min-w-0">
            <DialogTitle className="flex items-center gap-2">
              {fast && spot ? (
                <>
                  <SpotShape shape={spot.shape} color={spot.hex} size={20} />
                  <span className="truncate">{spot.label || `${t("spot.spot")} ${catchData.rod}`}</span>
                  {spot.weight > 0 && (
                    <span className="text-cyan-600 tabular-nums whitespace-nowrap">· {Math.round(spot.weight * 100) / 100} kg</span>
                  )}
                </>
              ) : (
                <>
                  <Fish className="w-5 h-5 text-cyan-600 flex-shrink-0" /> <span className="truncate">{t("saveCatch.title")}</span>
                </>
              )}
            </DialogTitle>
          </DialogHeader>
          <Button
            onClick={handleSave}
            disabled={saving || processingPhoto}
            className="bg-cyan-600 hover:bg-cyan-700 h-10 px-5 flex-shrink-0"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t("saveCatch.save")}
          </Button>
        </div>

        <div className="space-y-4">
          {fast ? (
            <>
          {/* v4.004 — competition: weight (empty, big) and species first, then the photo,
              then the details that matter less (spot, fight time, distance, location) */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="weight" className="text-xs text-slate-500">
                {t("saveCatch.weight")}
              </Label>
              <Input
                id="weight"
                ref={weightRef}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={weight}
                onChange={(e) => setWeight(sanitizeWeightInput(e.target.value))}
                className="h-14 text-2xl font-semibold"
              />
              <div className="flex gap-1">
                {FIXED_WEIGHTS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWeight(String(w))}
                    className={`flex-1 text-xs font-semibold px-0.5 py-1 rounded-md min-h-[40px] ${
                      parseWeight(weight) === w ? "bg-cyan-600 text-white" : "bg-slate-100 hover:bg-cyan-50 text-slate-600"
                    }`}
                  >
                    {w.toLocaleString(lang)}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="species" className="text-xs text-slate-500">
                {t("saveCatch.species")}
              </Label>
              <SpeciesSelector
                value={species}
                customValue={customSpecies}
                onChange={setSpecies}
                onCustomChange={setCustomSpecies}
                compact
                leading={scaleFishCell}
              />
            </div>
          </div>

          {/* Photo */}
          <div className="space-y-2">
            <Label className="text-sm">{t("saveCatch.photo")}</Label>
            <button
              type="button"
              onClick={handlePhotoClick}
              className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-xl p-4 cursor-pointer hover:border-cyan-400 transition-colors w-full"
            >
              {photoPreview ? (
                <img src={photoPreview} alt="catch" className="max-h-40 rounded-lg" />
              ) : (
                <div className="text-center text-slate-400">
                  <Camera className="w-8 h-8 mx-auto mb-1" />
                  <span className="text-xs">
                    {processingPhoto ? t("saveCatch.uploading") : t("saveCatch.tapToUpload")}
                  </span>
                </div>
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="absolute opacity-0 w-0 h-0 overflow-hidden"
              onChange={handlePhoto}
            />
          </div>

          {/* Summary */}
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg bg-slate-50 p-2">
              <div className="text-slate-400 text-xs">{spot ? t("spot.spot") : t("saveCatch.rod")}</div>
              <div className="font-semibold flex items-center gap-1.5">
                {spot ? (
                  <>
                    <SpotShape shape={spot.shape} color={spot.hex} size={16} /> {spot.label || `${t("spot.spot")} ${catchData.rod}`}
                  </>
                ) : (
                  <>{t("spot.spot")} {catchData.rod}</>
                )}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2">
              <div className="text-slate-400 text-xs">{t("saveCatch.fightTime")}</div>
              <div className="font-semibold">{formatDuration(catchData.duration || 0)}</div>
            </div>
            {catchData.bait && (
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-slate-400 text-xs">{t("saveCatch.bait")}</div>
                <div className="font-semibold">{catchData.bait}</div>
              </div>
            )}
            {catchData.distance && (
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-slate-400 text-xs">{t("saveCatch.distance")}</div>
                <div className="font-semibold">{catchData.distance}</div>
              </div>
            )}
          </div>

            </>
          ) : (
            <>
          {/* Summary */}
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg bg-slate-50 p-2">
              <div className="text-slate-400 text-xs">{spot ? t("spot.spot") : t("saveCatch.rod")}</div>
              <div className="font-semibold flex items-center gap-1.5">
                {spot ? (
                  <>
                    <SpotShape shape={spot.shape} color={spot.hex} size={16} /> {spot.label || `${t("spot.spot")} ${catchData.rod}`}
                  </>
                ) : (
                  <>{t("spot.spot")} {catchData.rod}</>
                )}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2">
              <div className="text-slate-400 text-xs">{t("saveCatch.fightTime")}</div>
              <div className="font-semibold">{formatDuration(catchData.duration || 0)}</div>
            </div>
            {catchData.bait && (
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-slate-400 text-xs">{t("saveCatch.bait")}</div>
                <div className="font-semibold">{catchData.bait}</div>
              </div>
            )}
            {catchData.distance && (
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-slate-400 text-xs">{t("saveCatch.distance")}</div>
                <div className="font-semibold">{catchData.distance}</div>
              </div>
            )}
            {catchData.location && (
              <div className="rounded-lg bg-slate-50 p-2 col-span-2">
                <div className="text-slate-400 text-xs">{t("saveCatch.location")}</div>
                <div className="font-semibold">{catchData.location}</div>
              </div>
            )}
          </div>

          {/* Photo */}
          <div className="space-y-2">
            <Label className="text-sm">{t("saveCatch.photo")}</Label>
            <button
              type="button"
              onClick={handlePhotoClick}
              className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-xl p-4 cursor-pointer hover:border-cyan-400 transition-colors w-full"
            >
              {photoPreview ? (
                <img src={photoPreview} alt="catch" className="max-h-40 rounded-lg" />
              ) : (
                <div className="text-center text-slate-400">
                  <Camera className="w-8 h-8 mx-auto mb-1" />
                  <span className="text-xs">
                    {processingPhoto ? t("saveCatch.uploading") : t("saveCatch.tapToUpload")}
                  </span>
                </div>
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="absolute opacity-0 w-0 h-0 overflow-hidden"
              onChange={handlePhoto}
            />
          </div>

          {/* Weight + Species */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="weight" className="text-xs text-slate-500">
                {t("saveCatch.weight")}
              </Label>
              <Input
                id="weight"
                ref={weightRef}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={weight}
                onChange={(e) => setWeight(sanitizeWeightInput(e.target.value))}
                placeholder="0.5"
                className="h-9 text-sm"
              />
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setWeight("0.2")}
                  className="flex-1 text-xs px-1.5 py-1 rounded-md bg-slate-100 hover:bg-cyan-50 text-slate-600 min-h-[36px]"
                >
                  {t("saveCatch.feederCompare")}
                </button>
                <button
                  type="button"
                  onClick={() => setWeight("1")}
                  className="flex-1 text-xs px-1.5 py-1 rounded-md bg-slate-100 hover:bg-cyan-50 text-slate-600 min-h-[36px]"
                >
                  {t("saveCatch.palmCompare")}
                </button>
                <button
                  type="button"
                  onClick={() => setWeight("0.5")}
                  className="flex-1 text-xs px-1.5 py-1 rounded-md bg-slate-100 hover:bg-cyan-50 text-slate-600 min-h-[36px]"
                >
                  {t("saveCatch.defaultWeight")}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="species" className="text-xs text-slate-500">
                {t("saveCatch.species")}
              </Label>
              <SpeciesSelector
                value={species}
                customValue={customSpecies}
                onChange={setSpecies}
                onCustomChange={setCustomSpecies}
              />
            </div>
          </div>

              {scaleFishRow}
            </>
          )}

          {/* Weather */}
          <div className="rounded-xl bg-sky-50/50 border border-sky-100 p-3 space-y-2">
            <Label className="text-sm font-medium text-sky-700">{t("saveCatch.weather")}</Label>
            {fetchingWeather && (
              <div className="flex items-center gap-1 text-xs text-sky-500">
                <Loader2 className="w-3 h-3 animate-spin" /> {t("saveCatch.fetchingWeather")}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Thermometer className="w-3 h-3" /> {t("saveCatch.airTemp")}
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  value={airTemp}
                  onChange={(e) => setAirTemp(e.target.value)}
                  placeholder="22"
                  className="h-9 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Gauge className="w-3 h-3" /> {t("weather.airPressure")} (hPa)
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  value={airPressure}
                  onChange={(e) => setAirPressure(e.target.value)}
                  placeholder="1013"
                  className="h-9 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Wind className="w-3 h-3" /> {t("saveCatch.windSpeed")}
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  value={windSpeed}
                  onChange={(e) => setWindSpeed(e.target.value)}
                  placeholder="3.5"
                  className="h-9 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Compass className="w-3 h-3" /> {t("weather.windDirection")}
                </Label>
                <Select value={windDir} onValueChange={setWindDir}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder={t("weather.windDirection")} />
                  </SelectTrigger>
                  <SelectContent>
                    {COMPASS.map((k, i) => (
                      <SelectItem key={k} value={String(i * 45)}>{t(`compass.${k}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">{t("saveCatch.notes")}</Label>
            <Input
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("saveCatch.notesPlaceholder")}
            />
          </div>

          {/* v4.006 — competition: the location is the last thing in the dialog */}
          {fast && catchData.location && (
            <div className="rounded-lg bg-slate-50 p-2">
              <div className="text-slate-400 text-xs">{t("saveCatch.location")}</div>
              <div className="font-semibold">{catchData.location}</div>
            </div>
          )}
        </div>

        {/* v4.004 — in the competition the Save button of the top bar is the only one */}
        {!fast && (
          <DialogFooter>
            <Button
              onClick={handleSave}
              disabled={saving || processingPhoto}
              className="w-full bg-cyan-600 hover:bg-cyan-700 h-11"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t("saveCatch.save")}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}