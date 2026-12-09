import { Loader2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/lib/i18n";

// v4.026 — the fixed bar at the top of every form dialog: title on the left and
// the save button on the right, always in view while the form scrolls (the
// same layout as the catch-saving dialog in Competition mode). Put it as the
// first child of <DialogContent>. With `formId` the button submits that <form>;
// otherwise it calls `onSave`.
// v4.027 — the buttons are icon-only: a floppy disk (save) and, right next to
// it, a cancel (X) that closes the dialog (or calls `onCancel`). The text label
// stays as the tooltip / screen-reader name.
export default function DialogSaveBar({ title, formId, onSave, onCancel, saving = false, disabled = false, saveLabel, cancelLabel }) {
  const { t } = useLanguage();
  const saveText = saveLabel || t("common.save");
  const cancelText = cancelLabel || t("common.cancel");
  // v4.028 — -top-6: the dialog has p-6 and a sticky bar stops at the content edge,
  // which left a 24px strip of the form visible ABOVE the bar while scrolling.
  return (
    <div className="sticky -top-6 z-10 -mx-6 -mt-6 px-6 pr-12 pt-5 pb-3 bg-background border-b flex items-center gap-2">
      <DialogHeader className="flex-1 min-w-0">
        {/* v6.086 — a long title (the competition name) wraps onto up to three lines instead of being cut off at the
            first one; anything beyond three lines is clipped. min-w-0 on the header keeps it from widening the bar. */}
        <DialogTitle className="leading-snug break-words overflow-hidden [display:-webkit-box] [-webkit-line-clamp:3] [-webkit-box-orient:vertical]">{title}</DialogTitle>
      </DialogHeader>
      <Button
        type={formId ? "submit" : "button"}
        form={formId || undefined}
        onClick={formId ? undefined : onSave}
        disabled={saving || disabled}
        title={saveText}
        aria-label={saveText}
        className="bg-cyan-600 hover:bg-cyan-700 h-10 w-10 p-0 flex-shrink-0"
      >
        {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
      </Button>
      {onCancel ? (
        <Button type="button" variant="outline" onClick={onCancel} title={cancelText} aria-label={cancelText} className="h-10 w-10 p-0 flex-shrink-0">
          <X className="w-5 h-5" />
        </Button>
      ) : (
        <DialogClose asChild>
          <Button type="button" variant="outline" title={cancelText} aria-label={cancelText} className="h-10 w-10 p-0 flex-shrink-0">
            <X className="w-5 h-5" />
          </Button>
        </DialogClose>
      )}
    </div>
  );
}
