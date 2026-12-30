import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Loader2, ChevronLeft, MapPin, Clock, Tag, Ruler, Weight, Fish, Trash2, Calendar, Anchor, Thermometer, Cloud, Wind, Gauge, Droplets, Compass, Activity, Waves, Pencil, ImageIcon } from "lucide-react";
import { compassKey } from "@/lib/fishActivity";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import CatchMap from "@/components/CatchMap";
import { getCatch, deleteCatch } from "@/lib/catchRepository";
import { getPendingPhotosByCatch, uploadPendingPhoto } from "@/lib/pendingPhotos";
import { parseCatchDate } from "@/lib/dateUtils";
import { translateSpecies } from "@/lib/speciesUtils";
import { catchOriginFor } from "@/lib/backNavigation";

const formatDuration = (s) => {
  if (!s && s !== 0) return "—";
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}m ${sec}s`;
};

export default function CatchDetails() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const id = new URLSearchParams(window.location.search).get("id");
  // v7.046 — the "Назад" arrow returns to the page the catch was opened from (Сесии, История, Табло …), not always to "История"
  const backTo = catchOriginFor(window.location.search) || "/catch-history";
  const [catchItem, setCatchItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pendingPhotos, setPendingPhotos] = useState([]);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState(null);
  const [syncingPhoto, setSyncingPhoto] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (!id) { setLoading(false); return; }
    getCatch(id)
      .then((item) => {
        setCatchItem(item);
        getPendingPhotosByCatch(id).then(setPendingPhotos);
      })
      .catch(() => toast({ title: t("details.notFoundMsg"), variant: "destructive" }))
      .finally(() => setLoading(false));
  }, [id, toast, t]);

  // Show the locally-saved photo immediately (no need to wait for the
  // upload) so opening a catch never looks like the photo is missing.
  useEffect(() => {
    if (pendingPhotos.length === 0) {
      setPendingPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(pendingPhotos[0].blob);
    setPendingPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingPhotos]);

  // Finish uploading it automatically in the background — same local-first
  // flow used everywhere a catch photo is saved (SaveCatchDialog / LogCatch /
  // EditCatch). Nothing here requires the user to tap anything; opening the
  // catch is enough to kick the sync off.
  useEffect(() => {
    if (pendingPhotos.length === 0 || catchItem?.photo_url) return;
    let cancelled = false;
    setSyncingPhoto(true);
    (async () => {
      for (const p of pendingPhotos) {
        const url = await uploadPendingPhoto(p);
        if (cancelled) return;
        if (url) {
          setCatchItem((prev) => (prev ? { ...prev, photo_url: url } : prev));
        }
      }
      if (!cancelled) {
        setPendingPhotos([]);
        setSyncingPhoto(false);
      }
    })();
    return () => { cancelled = true; };
  }, [pendingPhotos, catchItem?.photo_url]);

  const handleDelete = async () => {
    if (!catchItem) return;
    try {
      await deleteCatch(catchItem.id);
      toast({ title: t("details.deleted") });
      window.history.back();
    } catch {
      toast({ title: t("details.deleteFailed"), variant: "destructive" });
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
      </div>
    );
  }

  if (!catchItem) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <Fish className="w-12 h-12 text-slate-200 mx-auto mb-3" />
        <p className="text-slate-400 font-medium">{t("details.notFound")}</p>
        <Link to={backTo} className="text-cyan-600 text-sm mt-2 inline-block hover:underline">
          {t("details.backToHistory")}
        </Link>
      </div>
    );
  }

  const formattedDate = (catchItem.date || catchItem.created_date)
    ? parseCatchDate(catchItem).toLocaleDateString(undefined, {
        weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
      })
    : "—";

  const InfoRow = ({ icon: Icon, label, value }) => (
    <div className="flex items-center gap-3 py-2.5 border-b border-slate-50 last:border-0">
      <div className="w-8 h-8 rounded-lg bg-slate-50 flex items-center justify-center flex-shrink-0">
        <Icon className="w-4 h-4 text-slate-400" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-xs text-slate-400">{label}</div>
        <div className="text-sm font-medium text-slate-700 truncate">{value}</div>
      </div>
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <Link to={backTo} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-700">
        <ChevronLeft className="w-4 h-4" /> {t("common.back")}
      </Link>

      {(catchItem.photo_url || pendingPreviewUrl) && (
        <div className="relative">
          {/* object-contain (not object-cover) — a fixed-height cropped box
              was cutting off the top/bottom of portrait photos. This shows
              the whole photo, letterboxed on a neutral background instead. */}
          <img
            src={catchItem.photo_url || pendingPreviewUrl}
            alt="catch"
            className="w-full max-h-[70vh] rounded-2xl object-contain bg-slate-100"
          />
          {!catchItem.photo_url && pendingPreviewUrl && (
            <div className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-black/60 text-white text-xs px-2.5 py-1 rounded-full">
              {syncingPhoto ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" /> Синхронизиране...
                </>
              ) : (
                <>
                  <ImageIcon className="w-3 h-3" /> Изчаква интернет
                </>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <h1 className="text-2xl font-bold text-slate-800">{translateSpecies(catchItem.species, t) || t("common.unknown")}</h1>
        <p className="text-sm text-slate-400 mt-1 flex items-center gap-1">
          <Calendar className="w-3.5 h-3.5" /> {formattedDate}
        </p>
      </div>

      <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-sm">
        {/* v6.119 - the order: the fight, the weight, the distance / the spot, the groundbait, the bait, the hook, the feeder, the weather, the rod, the line, the place */}
        <InfoRow icon={Clock} label={t("details.fightDuration")} value={formatDuration(catchItem.duration)} />
        <InfoRow icon={Weight} label={t("details.weight")} value={catchItem.weight ? `${catchItem.weight} kg` : "—"} />
        {catchItem.scale_fish && <InfoRow icon={Weight} label={t("saveCatch.scaleFish")} value={t("bi.yes")} />}
        <InfoRow icon={Ruler} label={t("details.castDistance")} value={catchItem.distance || "—"} />
        <InfoRow icon={Fish} label={t("details.fishingRod")} value={`${t("spot.spot")} ${catchItem.rod || 1}`} />
        <InfoRow icon={Waves} label={catchItem.feeder2 ? t("rod.groundbait1") : t("tackle.cat.groundbait")} value={catchItem.feeder || "—"} />
        {catchItem.feeder2 && <InfoRow icon={Waves} label={t("rod.groundbait2")} value={catchItem.feeder2} />}
        <InfoRow icon={Tag} label={t("details.bait")} value={catchItem.bait || "—"} />
        <InfoRow icon={Anchor} label={t("details.hook")} value={catchItem.hook_size || "—"} />
        <InfoRow icon={Waves} label={t("tackle.cat.feeder")} value={catchItem.feeder_basket || "—"} />
        <InfoRow icon={Thermometer} label={t("details.airTemp")} value={catchItem.air_temperature != null ? `${catchItem.air_temperature} °C` : "—"} />
        <InfoRow icon={Gauge} label={t("weather.airPressure")} value={catchItem.air_pressure != null ? `${catchItem.air_pressure} hPa` : "—"} />
        <InfoRow icon={Wind} label={t("details.windSpeed")} value={catchItem.wind_speed != null ? `${catchItem.wind_speed} m/s` : "—"} />
        <InfoRow icon={Activity} label={t("weather.pressureTrend")} value={catchItem.pressure_trend != null ? `${catchItem.pressure_trend > 0 ? "+" : ""}${catchItem.pressure_trend} hPa` : "—"} />
        <InfoRow icon={Droplets} label={t("weather.waterTemp")} value={catchItem.water_temperature != null ? `${catchItem.water_temperature} °C` : "—"} />
        <InfoRow icon={Compass} label={t("weather.windDirection")} value={catchItem.wind_direction != null ? `${t("compass." + compassKey(catchItem.wind_direction))} (${catchItem.wind_direction}°)` : "—"} />
        {catchItem.cloudiness && <InfoRow icon={Cloud} label={t("details.cloudiness")} value={t(`cloudiness.${catchItem.cloudiness}`)} />}
        <InfoRow icon={Fish} label={t("details.rodModel")} value={catchItem.rod_model || "—"} />
        <InfoRow icon={Ruler} label={t("details.line")} value={catchItem.line || "—"} />
        <InfoRow icon={MapPin} label={t("details.location")} value={catchItem.location || "—"} />
        {((catchItem.latitude != null && catchItem.longitude != null) || (catchItem.stand_lat != null && catchItem.stand_lng != null)) && (
          <div className="pt-3">
            <CatchMap latitude={catchItem.latitude} longitude={catchItem.longitude} label={catchItem.location} castLat={catchItem.cast_lat} castLng={catchItem.cast_lng} standLat={catchItem.stand_lat} standLng={catchItem.stand_lng} rod={catchItem.rod} />
          </div>
        )}
        {catchItem.notes && (
          <div className="pt-3">
            <div className="text-xs text-slate-400 mb-1">{t("details.notes")}</div>
            <p className="text-sm text-slate-600">{catchItem.notes}</p>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Button
          variant="outline"
          className="w-full text-cyan-600 hover:text-cyan-700 hover:bg-cyan-50 h-11"
          onClick={() => navigate(`/edit-catch?id=${catchItem.id}`)}
        >
          <Pencil className="w-4 h-4 mr-2" /> {t("details.editCatch")}
        </Button>
        <Button variant="outline" className="w-full text-rose-500 hover:text-rose-600 hover:bg-rose-50 h-11" onClick={handleDelete}>
          <Trash2 className="w-4 h-4 mr-2" /> {t("details.deleteCatch")}
        </Button>
      </div>
    </div>
  );
}