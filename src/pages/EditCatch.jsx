import React, { useState, useEffect, useRef, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Image } from "@/components/ui/image";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Camera, Loader2, Thermometer, Wind, Gauge, Compass, Fish, Navigation, ChevronLeft, Trash2 } from "lucide-react";
import { COMPASS, nearestOctant } from "@/lib/fishActivity";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import PageSaveBar from "@/components/PageSaveBar";
import { getCurrentLocation } from "@/lib/geolocation";
import { listBait, saveBait } from "@/lib/baitRepository";
import { getCatch, saveCatch } from "@/lib/catchRepository";
import { savePendingPhoto, getPendingPhotosByCatch, uploadPendingPhoto } from "@/lib/pendingPhotos";
import { syncAll } from "@/lib/syncEngine";
import SpeciesSelector from "@/components/SpeciesSelector";
import CatchTackleFields from "@/components/CatchTackleFields";
import CastPointField from "@/components/CastPointField";
import { castOf, standOf } from "@/lib/castPoint";
import FightDuration from "@/components/FightDuration";

const SPECIES_LIST = ["Шаран", "Каракуда", "Амур", "Платика", "Есетра", "Сом"];

export default function EditCatch() {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const { toast } = useToast();
  const id = new URLSearchParams(window.location.search).get("id");

  const [loading, setLoading] = useState(true);
  const [tackle, setTackle] = useState([]);
  const [rod, setRod] = useState("1");
  const [rodModel, setRodModel] = useState("");
  const [bait, setBait] = useState("");
  const [hookSize, setHookSize] = useState("");
  const [line, setLine] = useState("");
  const [feeder, setFeeder] = useState("");
  const [feeder2, setFeeder2] = useState(""); // v7.055 — groundbait 2
  const [feederBasket, setFeederBasket] = useState(""); // v7.055 — the feeder (хранилка)
  const [distance, setDistance] = useState("");
  const [castPoint, setCastPoint] = useState(null); // v7.060 — where the bait landed {lat,lng}
  const [standPoint, setStandPoint] = useState(null); // v7.062 — where the angler stood, marked by hand (more exact than the GPS)
  const [location, setLocation] = useState("");
  const [lat, setLat] = useState(null);
  const [lng, setLng] = useState(null);
  const [locating, setLocating] = useState(false);
  const [weight, setWeight] = useState("");
  const [duration, setDuration] = useState("");
  const [species, setSpecies] = useState("");
  const [customSpecies, setCustomSpecies] = useState("");
  const [airTemp, setAirTemp] = useState("");
  const [cloudiness, setCloudiness] = useState("");
  const [windSpeed, setWindSpeed] = useState("");
  const [airPressure, setAirPressure] = useState("");
  const [waterTemp, setWaterTemp] = useState("");
  const [windDir, setWindDir] = useState("");
  const [notes, setNotes] = useState("");
  const [scaleFish, setScaleFish] = useState(false); // v5.009 — kantarna riba
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef(null);
  const pendingPhotoIdRef = useRef(null);

  useEffect(() => {
    if (!id) { setLoading(false); return; }
    (async () => {
      try {
        const c = await getCatch(id);
        setRod(String(c.rod || 1));
        setRodModel(c.rod_model || "");
        setBait(c.bait || "");
        setHookSize(c.hook_size || "");
        setLine(c.line || "");
        setFeeder(c.feeder || "");
        setFeeder2(c.feeder2 || "");
        setFeederBasket(c.feeder_basket || "");
        setDistance(c.distance || "");
        setCastPoint(castOf(c));
        setStandPoint(standOf(c));
        setLocation(c.location || "");
        setLat(c.latitude ?? null);
        setLng(c.longitude ?? null);
        setWeight(c.weight != null ? String(c.weight) : "");
        setDuration(c.duration != null ? String(c.duration) : "");
        const sp = c.species || "";
        if (SPECIES_LIST.includes(sp)) {
          setSpecies(sp);
        } else if (sp) {
          setSpecies("other");
          setCustomSpecies(sp);
        }
        setAirTemp(c.air_temperature != null ? String(c.air_temperature) : "");
        setCloudiness(c.cloudiness || "");
        setWindSpeed(c.wind_speed != null ? String(c.wind_speed) : "");
        setAirPressure(c.air_pressure != null ? String(c.air_pressure) : "");
        setWaterTemp(c.water_temperature != null ? String(c.water_temperature) : "");
        setWindDir(c.wind_direction != null ? String(nearestOctant(c.wind_direction)) : "");
        setNotes(c.notes || "");
        setScaleFish(!!c.scale_fish);
        setPhotoUrl(c.photo_url || null);
        setPhotoPreview(c.photo_url || null);

        if (!c.photo_url) {
          // The photo may still be sitting locally, waiting for the
          // background sync to upload it (src/lib/pendingPhotos.js) — show
          // it from the local copy right away and finish the upload
          // automatically here, no extra tap needed.
          const pending = await getPendingPhotosByCatch(id);
          if (pending.length > 0) {
            setPhotoPreview(URL.createObjectURL(pending[0].blob));
            setUploading(true);
            for (const p of pending) {
              const url = await uploadPendingPhoto(p);
              if (url) {
                setPhotoUrl(url);
                setPhotoPreview(url);
              }
            }
            setUploading(false);
          }
        }
      } catch {
        toast({ title: t("editCatch.notFound"), variant: "destructive" });
      } finally {
        setLoading(false);
      }
    })();
  }, [id, toast, t]);

  const loadTackle = useCallback(async () => {
    try {
      setTackle(await listBait());
    } catch {
      // non-blocking
    }
  }, []);

  useEffect(() => { loadTackle(); }, [loadTackle]);

  // v7.055 — the tackle drop-downs are in CatchTackleFields: each lists only its own inventory category
  const tackleValues = { feeder, feeder2, bait, hook_size: hookSize, line, feeder_basket: feederBasket, rod_model: rodModel, distance };
  const setTackleValue = (key, v) => {
    ({ feeder: setFeeder, feeder2: setFeeder2, bait: setBait, hook_size: setHookSize, line: setLine, feeder_basket: setFeederBasket, rod_model: setRodModel, distance: setDistance })[key](v);
  };

  const handlePhotoClick = () => fileInputRef.current?.click();

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Local-first, same as logging a new catch: no network call here. The
    // photo is compressed and written straight to the local pending-photos
    // gallery, linked to this catch's id — the background sync engine
    // (src/lib/syncEngine.js) uploads it whenever the device is online, and
    // photo_url updates itself once that finishes (see updateCatchPhoto in
    // src/lib/catchRepository.js). The existing photo_url (if any) is left
    // untouched here on purpose, so nothing is lost if Save happens before
    // the new photo finishes uploading in the background.
    setPhotoPreview(URL.createObjectURL(file));
    setUploading(true);
    try {
      pendingPhotoIdRef.current = await savePendingPhoto(file, null, id);
      syncAll({ light: true }).catch(() => {}); // wake the background sync up sooner (v6.089 - without pulling the lists again)
    } finally {
      setUploading(false);
    }
  };

  const handleGetLocation = async () => {
    setLocating(true);
    try {
      const { name, latitude, longitude } = await getCurrentLocation(lang);
      setLocation(name);
      setLat(latitude);
      setLng(longitude);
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

  const handleRemovePhoto = () => {
    setPhotoPreview(null);
    setPhotoUrl(null);
    pendingPhotoIdRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const finalSpecies = species === "other" ? (customSpecies || undefined) : (species || undefined);
      const existing = await getCatch(id);
      await saveCatch({
        ...existing,
        rod: parseInt(rod),
        rod_model: rodModel || undefined,
        bait: bait || undefined,
        hook_size: hookSize || undefined,
        line: line || undefined,
        feeder: feeder || undefined,
        feeder2: feeder2 || undefined,
        feeder_basket: feederBasket || undefined,
        distance: distance || undefined,
        cast_lat: castPoint ? castPoint.lat : null,
        cast_lng: castPoint ? castPoint.lng : null,
        stand_lat: standPoint ? standPoint.lat : null,
        stand_lng: standPoint ? standPoint.lng : null,
        location: location || undefined,
        latitude: lat != null ? lat : undefined,
        longitude: lng != null ? lng : undefined,
        weight: weight ? parseFloat(weight) : undefined,
        duration: duration ? parseInt(duration) : 0,
        species: finalSpecies,
        air_temperature: airTemp ? parseFloat(airTemp) : undefined,
        cloudiness: cloudiness || undefined,
        wind_speed: windSpeed ? parseFloat(windSpeed) : undefined,
        air_pressure: airPressure ? parseFloat(airPressure) : undefined,
        water_temperature: waterTemp ? parseFloat(waterTemp) : undefined,
        wind_direction: windDir !== "" ? parseInt(windDir, 10) : undefined,
        notes: notes || undefined,
        scale_fish: scaleFish,
        photo_url: photoUrl || undefined,
      });
      // Photo is already linked to the catch by ID at save time — no post-hoc linking needed
      pendingPhotoIdRef.current = null;
      toast({ title: t("editCatch.saved") });
      navigate(`/catch-details?id=${id}`);
    } catch {
      toast({ title: t("editCatch.couldNotSave"), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <Link to={`/catch-details?id=${id}`} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-700">
        <ChevronLeft className="w-4 h-4" /> {t("common.back")}
      </Link>

      <PageSaveBar
        title={t("editCatch.title")}
        formId="edit-catch-form"
        saving={saving}
        saveLabel={t("editCatch.save")}
        onCancel={() => navigate(`/catch-details?id=${id}`)}
      />
      <p className="text-sm text-slate-400 -mt-3">{t("editCatch.subtitle")}</p>

      <form id="edit-catch-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-sm space-y-4">
          <div className="space-y-1.5">
            <Label className="text-sm">{t("logCatch.fishingRod")}</Label>
            <Select value={rod} onValueChange={setRod}>
              <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[1,2,3,4,5].concat(Number(rod) > 5 ? [Number(rod)] : []).map((n) => (
                  <SelectItem key={n} value={String(n)}>{t("spot.spot")} {n}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm">{t("logCatch.species")}</Label>
            <SpeciesSelector
              value={species}
              customValue={customSpecies}
              onChange={setSpecies}
              onCustomChange={setCustomSpecies}
            />
          </div>

          <CatchTackleFields tackle={tackle} values={tackleValues} onChange={setTackleValue} idPrefix="ec" />
          <CastPointField idPrefix="ec" spot={Number(rod) || 1} cast={castPoint} onCast={setCastPoint} stand={standPoint} onStand={setStandPoint} gps={lat != null && lng != null ? [{ lat: Number(lat), lng: Number(lng) }] : []} />

          <div className="grid grid-cols-1 gap-3">
            <div className="space-y-1.5">
              <Label className="text-sm">{t("logCatch.location")}</Label>
              <div className="flex gap-1">
                <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t("logCatch.location")} className="h-9 text-sm" />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-10 flex-shrink-0"
                  onClick={handleGetLocation}
                  disabled={locating}
                >
                  {locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Navigation className="w-4 h-4" />}
                </Button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-sm">{t("logCatch.weight")}</Label>
              <Input type="number" step="0.01" min="0" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="2.5" className="h-9 text-sm" />
            </div>
            <FightDuration value={duration} onChange={setDuration} />
          </div>

          {/* v5.009 — weighed at once and put back / into a carp sack (not part of the keepnet) */}
          <label className="flex items-start gap-2 rounded-xl border border-slate-200 dark:border-border px-3 py-2 cursor-pointer select-none">
            <input type="checkbox" checked={scaleFish} onChange={(e) => setScaleFish(e.target.checked)} className="w-5 h-5 mt-0.5 accent-cyan-600 flex-shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-800 dark:text-foreground">{t("saveCatch.scaleFish")}</span>
              <span className="block text-xs text-slate-500 dark:text-muted-foreground">{t("saveCatch.scaleFishHint")}</span>
            </span>
          </label>

          {/* Weather */}
          <div className="rounded-xl bg-sky-50/50 border border-sky-100 p-3 space-y-2">
            <Label className="text-sm font-medium text-sky-700">{t("saveCatch.weather")}</Label>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Thermometer className="w-3 h-3" /> {t("logCatch.airTemp")}
                </Label>
                <Input type="number" step="0.1" value={airTemp} onChange={(e) => setAirTemp(e.target.value)} placeholder="22" className="h-9 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Gauge className="w-3 h-3" /> {t("weather.airPressure")} (hPa)
                </Label>
                <Input type="number" step="0.1" value={airPressure} onChange={(e) => setAirPressure(e.target.value)} placeholder="1013" className="h-9 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Wind className="w-3 h-3" /> {t("logCatch.windSpeed")}
                </Label>
                <Input type="number" step="0.1" value={windSpeed} onChange={(e) => setWindSpeed(e.target.value)} placeholder="3.5" className="h-9 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 flex items-center gap-1">
                  <Compass className="w-3 h-3" /> {t("weather.windDirection")}
                </Label>
                <Select value={windDir} onValueChange={setWindDir}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue placeholder={t("weather.windDirection")} /></SelectTrigger>
                  <SelectContent>
                    {COMPASS.map((k, i) => (
                      <SelectItem key={k} value={String(i * 45)}>{t(`compass.${k}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm">{t("logCatch.notes")}</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("saveCatch.notesPlaceholder")} className="h-9 text-sm" />
          </div>
        </div>

        {/* Photo */}
        <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <Label className="text-sm">{t("logCatch.photo")}</Label>
            {photoPreview && (
              <button type="button" onClick={handleRemovePhoto} className="text-xs text-rose-500 hover:text-rose-600">
                {t("common.delete")}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handlePhotoClick}
            className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-xl p-4 cursor-pointer hover:border-cyan-400 transition-colors w-full"
          >
            {photoPreview ? (
              <img src={photoPreview} alt="catch" className="max-h-48 rounded-lg" />
            ) : (
              <div className="text-center text-slate-400">
                <Camera className="w-8 h-8 mx-auto mb-1" />
                <span className="text-xs">
                  {uploading ? t("saveCatch.uploading") : t("saveCatch.tapToUpload")}
                </span>
              </div>
            )}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="absolute opacity-0 w-0 h-0 overflow-hidden"
            onChange={handlePhoto}
          />
        </div>
      </form>
    </div>
  );
}