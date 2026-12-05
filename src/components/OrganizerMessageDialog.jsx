import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { sendToOrganizer, MSG_MAX } from "@/lib/compInbox";
import { liveSyncDeps } from "@/hooks/useCompetitionLiveSync";

// v6.020 - the participant writes to the organizer / the administrator of the competition his session is linked to.
// The message goes to his own registration (CompetitionRegistration.msg_out), the organizer sees it at once in
// "Състезание в реално време" and gets a notification on the phone; with no signal it waits and is sent later.
export default function OrganizerMessageDialog({ open, onOpenChange }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const ok = await sendToOrganizer(liveSyncDeps, "msg", { text });
      if (ok) {
        toast({ title: t("mo.sent") });
        setText("");
        onOpenChange(false);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("mo.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("mo.hint")}</p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MSG_MAX}
            rows={4}
            placeholder={t("mo.placeholder")}
            className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            data-testid="mo-input"
          />
          <p className="text-[11px] text-slate-400 text-right">{text.length}/{MSG_MAX}</p>
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => onOpenChange(false)} disabled={busy}>{t("common.cancel")}</Button>
          <Button type="button" className="min-h-[44px] bg-cyan-600 hover:bg-cyan-700 text-white" onClick={send} disabled={busy || !text.trim()} data-testid="mo-send">
            {busy && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}{t("mo.send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
