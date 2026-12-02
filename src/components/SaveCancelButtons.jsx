import { Loader2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";

// v4.034 — the icon-only pair used in every top save bar: a floppy disk (save)
// and, right next to it, a cancel (X). For places that are not a Radix dialog
// or a plain page header (custom overlays, inline editors); DialogSaveBar /
// PageSaveBar have the same two buttons built in. With `formId` the save button
// submits that <form>; otherwise it calls `onSave`.
export default function SaveCancelButtons({ onSave, onCancel, formId, saving = false, disabled = false, saveLabel, cancelLabel, size = "h-10 w-10" }) {
  const { t } = useLanguage();
  const saveText = saveLabel || t("common.save");
  const cancelText = cancelLabel || t("common.cancel");
  return (
    <div className="flex items-center gap-2 shrink-0">
      <Button
        type={formId ? "submit" : "button"}
        form={formId || undefined}
        onClick={formId ? undefined : onSave}
        disabled={saving || disabled}
        title={saveText}
        aria-label={saveText}
        className={`bg-cyan-600 hover:bg-cyan-700 p-0 ${size}`}
      >
        {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
      </Button>
      {onCancel ? (
        <Button type="button" variant="outline" onClick={onCancel} title={cancelText} aria-label={cancelText} className={`p-0 ${size}`}>
          <X className="w-5 h-5" />
        </Button>
      ) : null}
    </div>
  );
}
