import React, { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useLanguage } from "@/lib/i18n";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { ListTree } from "lucide-react";
import { GROUP_DEFS, normalizeMenuOrder, applyOrder } from "@/lib/menuOrder";
import { MENU_ITEMS, VIS_LABELS } from "@/lib/menuCatalog";

// v7.001 — "Карта на менюто": which menu is where and who sees it, from the SAME catalogue the menu
// itself is drawn from (menuCatalog.js), in the order the users really see (the saved order of the
// administrator, or the default one). Read only — the order is changed in "Режим на подреждане на менюто".
export default function AdminMenuMap() {
  const { t } = useLanguage();
  const [order, setOrder] = useState(() => normalizeMenuOrder(null));

  useEffect(() => {
    let cancelled = false;
    base44.settings.getMenuOrder()
      .then((data) => { if (!cancelled) setOrder(normalizeMenuOrder(data?.order)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const rows = useMemo(() => {
    const out = [];
    const topItems = MENU_ITEMS.filter((it) => !it.group && !it.profileItem);
    for (const key of order.top) {
      if (key.startsWith("group:")) {
        const gid = key.slice("group:".length);
        const def = GROUP_DEFS.find((g) => g.id === gid);
        if (!def) continue;
        out.push({ kind: "group", key, label: t(def.labelKey) });
        const items = applyOrder(MENU_ITEMS.filter((it) => it.group === gid), order.groups[gid], (it) => it.to);
        for (const it of items) out.push({ kind: "item", key: `${gid}:${it.to}`, item: it, inGroup: true });
      } else {
        const it = topItems.find((x) => x.to === key);
        if (it) out.push({ kind: "item", key, item: it, inGroup: false });
      }
    }
    for (const it of MENU_ITEMS.filter((x) => x.profileItem)) out.push({ kind: "item", key: it.to, item: it, inGroup: false, pinned: true });
    return out;
  }, [order, t]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ListTree className="w-4 h-4" /> Карта на менюто
        </CardTitle>
        <CardDescription>
          Кое меню къде е и кой го вижда. Редът е точно този, който потребителите виждат сега. Подредбата се променя от
          „Режим на подреждане на менюто“ по-горе. Освен това на потребителите, на които е зададена група от менюта,
          им се показват само избраните страници (освен „Състезание в реално време“ и „Настройки и известия“).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 dark:text-muted-foreground border-b border-slate-100 dark:border-border">
                <th className="py-1.5 pr-3 font-medium">Меню</th>
                <th className="py-1.5 pr-3 font-medium">Страница</th>
                <th className="py-1.5 font-medium">Кой го вижда</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) =>
                r.kind === "group" ? (
                  <tr key={r.key} className="bg-slate-50 dark:bg-accent">
                    <td colSpan={3} className="py-1.5 px-2 font-semibold text-slate-700 dark:text-foreground">{r.label}</td>
                  </tr>
                ) : (
                  <tr key={r.key} className="border-b border-slate-50 dark:border-border">
                    <td className={`py-1.5 pr-3 ${r.inGroup ? "pl-6" : "pl-2 font-medium"}`}>
                      {t(r.item.labelKey)}{r.pinned ? " (най-долу)" : ""}
                    </td>
                    <td className="py-1.5 pr-3 text-xs text-slate-500 dark:text-muted-foreground font-mono">{r.item.to}</td>
                    <td className="py-1.5 text-xs">{VIS_LABELS[r.item.vis]}</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
