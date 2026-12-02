import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/lib/i18n";

// v4.026 — the fixed bar at the top of every form dialog: title on the left and
// the "Запази" button on the right, always in view while the form scrolls (the
// same layout as the catch-saving dialog in Competition mode). Put it as the
// first child of <DialogContent>. With `formId` the button submits that <form>;
// otherwise it calls `onSave`.
export default function DialogSaveBar({ title, formId, onSave, saving = false, disabled = false, saveLabel }) {
  const { t } = useLanguage();
  return (
    <div className="sticky top-0 z-10 -mx-6 -mt-6 px-6 pr-12 pt-5 pb-3 bg-background border-b flex items-center gap-3">
      <DialogHeader className="flex-1 min-w-0">
        <DialogTitle className="truncate">{title}</DialogTitle>
      </DialogHeader>
      <Button
        type={formId ? "submit" : "button"}
        form={formId || undefined}
        onClick={formId ? undefined : onSave}
        disabled={saving || disabled}
        className="bg-cyan-600 hover:bg-cyan-700 h-10 px-5 flex-shrink-0"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : (saveLabel || t("common.save"))}
      </Button>
    </div>
  );
}
