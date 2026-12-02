import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";

// v4.026 — fixed bar at the top of a page-level form: title on the left and
// "Запази" on the right, sticking right below the app header / top banners
// (--top-stack-h is set by Layout.jsx). Use it as the page header instead of
// the plain <h1> row. With `formId` the button submits that <form>.
export default function PageSaveBar({ icon: Icon, title, formId, onSave, saving = false, disabled = false, saveLabel, extra = null }) {
  const { t } = useLanguage();
  return (
    <div
      className="sticky z-20 -mx-4 px-4 py-2 bg-background/95 backdrop-blur border-b flex items-center gap-3"
      style={{ top: "var(--top-stack-h, 0px)" }}
    >
      <div className="flex items-center gap-2 flex-1 min-w-0">
        {Icon ? <Icon className="w-5 h-5 text-cyan-600 shrink-0" /> : null}
        <h1 className="text-lg font-bold text-slate-800 dark:text-foreground truncate">{title}</h1>
      </div>
      {extra}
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
