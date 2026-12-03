import React, { useState, useEffect, useCallback, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, Pencil, Check, X, Boxes, Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { listBait, saveBait, deleteBait } from "@/lib/baitRepository";
import { findCatchesUsing, replaceInCatches } from "@/lib/tackleUsage";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import SortSelect from "@/components/SortSelect";
import { getSort, setSort, getHiddenSet, setHidden, sortItems, TACKLE_CATEGORIES } from "@/lib/tacklePrefs";

// v5.007 — the tick before an item / above a group: ticked = shown in the drop-down lists
// of "Активна сесия"; the group tick is half-filled when only a part of the group is shown.
function GroupCheck({ checked, indeterminate, onChange, label }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate, checked]);
  return (
    <label className="flex items-center justify-center w-8 h-8 -m-1.5 cursor-pointer flex-shrink-0">
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        title={label}
        className="w-[18px] h-[18px] accent-cyan-600 cursor-pointer"
      />
    </label>
  );
}

export default function BaitInventory() {
  const { t } = useLanguage();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("bait");
  const [newBrand, setNewBrand] = useState("");
  const [editBrand, setEditBrand] = useState("");
  const [hidden, setHiddenState] = useState(() => getHiddenSet());
  const [sorts, setSorts] = useState(() => Object.fromEntries(TACKLE_CATEGORIES.map((c) => [c, getSort(c)])));
  const [filter, setFilter] = useState("all");
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState("bait");
  const [deleteInfo, setDeleteInfo] = useState(null); // { item, count, alternatives }
  const [replacementId, setReplacementId] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      setItems(await listBait());
    } catch {
      toast({ title: t("tackle.couldNotLoad"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast, t]);

  useEffect(() => {
    load();
  }, [load]);

  const categoryLabel = (cat) => t(`tackle.cat.${cat}`);

  const addItem = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const created = await saveBait({
        name: newName.trim(),
        category: newCategory,
        brand: newBrand.trim(),
      });
      setItems((prev) => [...prev, created]);
      setNewName("");
      setNewBrand("");
    } catch {
      toast({ title: t("tackle.couldNotAdd"), variant: "destructive" });
    }
  };

  const startEdit = (item) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditCategory(item.category || "bait");
    setEditBrand(item.brand || "");
  };

  const saveEdit = async (item) => {
    if (!editName.trim()) return;
    try {
      // _synced:false — an edited item must be pushed again. Without it
      // saveBaitLocal kept the old _synced:true, the edit never reached the
      // server and the next pull overwrote the new name with the old one.
      await saveBait({ ...item, name: editName.trim(), category: editCategory, brand: editBrand.trim(), _synced: false });
      setItems((prev) =>
        prev.map((b) =>
          b.id === item.id ? { ...b, name: editName.trim(), category: editCategory, brand: editBrand.trim() } : b
        )
      );
      setEditingId(null);

      // v3.157 — catches store tackle by name, so a rename must be applied to
      // them too. Skipped if the category changed, or if another item with the
      // old name+category is still there (a duplicate — the catches still
      // point to a name that exists).
      const oldCat = item.category || "bait";
      const newName = editName.trim();
      const duplicateRemains = items.some(
        (b) => b.id !== item.id && (b.category || "bait") === oldCat && b.name === item.name
      );
      if (newName !== item.name && editCategory === oldCat && !duplicateRemains) {
        try {
          const n = await replaceInCatches(item.name, newName, oldCat);
          if (n > 0) {
            toast({ title: t("tackle.renamedInCatches").replace("{count}", String(n)) });
          }
        } catch (e) {
          console.error("Failed to apply inventory rename to catches:", e);
        }
      }
    } catch {
      toast({ title: t("tackle.couldNotUpdate"), variant: "destructive" });
    }
  };

  const doDelete = async (item) => {
    try {
      await deleteBait(item.id);
      setItems((prev) => prev.filter((b) => b.id !== item.id));
    } catch {
      toast({ title: t("tackle.couldNotRemove"), variant: "destructive" });
    }
  };

  // v3.157 — an item used by catches can't just disappear: ask for a
  // replacement of the same category and rewrite those catches first. If a
  // duplicate with the same name+category remains, nothing is orphaned.
  const removeItem = async (item) => {
    const cat = item.category || "bait";
    const duplicateRemains = items.some(
      (b) => b.id !== item.id && (b.category || "bait") === cat && b.name === item.name
    );
    if (!duplicateRemains) {
      let used = [];
      try {
        used = await findCatchesUsing(item.name, cat);
      } catch {
        used = [];
      }
      if (used.length > 0) {
        const alternatives = items.filter(
          (b) => b.id !== item.id && (b.category || "bait") === cat && b.name !== item.name
        );
        setReplacementId("");
        setDeleteInfo({ item, count: used.length, alternatives });
        return;
      }
    }
    await doDelete(item);
  };

  const confirmReplaceAndDelete = async () => {
    if (!deleteInfo) return;
    const replacement = deleteInfo.alternatives.find((b) => b.id === replacementId);
    if (!replacement) return;
    setBusy(true);
    try {
      await replaceInCatches(deleteInfo.item.name, replacement.name, deleteInfo.item.category || "bait");
      await doDelete(deleteInfo.item);
      setDeleteInfo(null);
    } catch {
      toast({ title: t("tackle.couldNotRemove"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const categories = TACKLE_CATEGORIES;

  // v5.007 — the list is grouped by category; every group has its own order and its own
  // tick for "all" (what is ticked is shown in the lists of "Активна сесия").
  const changeSort = (cat, mode) => {
    setSort(cat, mode);
    setSorts((prev) => ({ ...prev, [cat]: mode }));
  };
  const toggleItem = (item) => {
    setHidden([item.id], !hidden.has(item.id));
    setHiddenState(getHiddenSet());
  };
  const toggleGroup = (groupItems) => {
    const allShown = groupItems.every((it) => !hidden.has(it.id));
    setHidden(groupItems.map((it) => it.id), allShown);
    setHiddenState(getHiddenSet());
  };
  const groups = (filter === "all" ? categories : [filter])
    .map((cat) => ({
      cat,
      items: sortItems(items.filter((it) => (it.category || "bait") === cat), sorts[cat] || "recent"),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-800">{t("tackle.title")}</h1>
        <p className="text-sm text-slate-400">{t("tackle.subtitle")}</p>
        <p className="text-xs text-slate-400 mt-1">{t("inv.sessionHint")}</p>
      </div>

      {/* Add form */}
      <form onSubmit={addItem} className="space-y-2">
        <div className="flex gap-2">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("tackle.addPlaceholder")}
            className="h-9"
          />
          <Select value={newCategory} onValueChange={setNewCategory}>
            <SelectTrigger className="h-9 w-32 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {categories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {categoryLabel(cat)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2">
          <Input
            value={newBrand}
            onChange={(e) => setNewBrand(e.target.value)}
            placeholder={t("inv.brandPlaceholder")}
            className="h-9"
          />
          <Button type="submit" className="bg-cyan-600 hover:bg-cyan-700">
            <Plus className="w-4 h-4 mr-1" /> {t("common.add")}
          </Button>
        </div>
      </form>

      {/* Category filter */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setFilter("all")}
          className={`px-3 py-1 rounded-full text-xs font-medium ${
            filter === "all" ? "bg-cyan-100 text-cyan-700" : "bg-slate-100 text-slate-500"
          }`}
        >
          {t("tackle.all")}
        </button>
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`px-3 py-1 rounded-full text-xs font-medium ${
              filter === cat ? "bg-cyan-100 text-cyan-700" : "bg-slate-100 text-slate-500"
            }`}
          >
            {categoryLabel(cat)}
          </button>
        ))}
      </div>

      {/* Items list */}
      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Boxes className="w-12 h-12 text-slate-200 mb-3" />
          <p className="text-slate-400 font-medium">{t("tackle.empty")}</p>
          <p className="text-slate-300 text-sm mt-1">{t("tackle.emptyHint")}</p>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map(({ cat, items: groupItems }) => {
            const shown = groupItems.filter((it) => !hidden.has(it.id)).length;
            return (
              <div key={cat} className="space-y-2">
                <div className="flex items-center gap-2 px-1">
                  <GroupCheck
                    checked={shown === groupItems.length}
                    indeterminate={shown > 0 && shown < groupItems.length}
                    onChange={() => toggleGroup(groupItems)}
                    label={t("inv.selectAll")}
                  />
                  <span className="text-sm font-semibold text-slate-700 dark:text-foreground">{categoryLabel(cat)}</span>
                  <span className="text-xs text-slate-400">{shown}/{groupItems.length}</span>
                  <div className="ml-auto">
                    <SortSelect value={sorts[cat] || "recent"} onChange={(m) => changeSort(cat, m)} />
                  </div>
                </div>
                {groupItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 p-3 rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm"
                  >
                    {editingId === item.id ? (
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex gap-2">
                          <Input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="h-8 text-sm"
                            autoFocus
                          />
                          <Select value={editCategory} onValueChange={setEditCategory}>
                            <SelectTrigger className="h-8 w-28 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {categories.map((c) => (
                                <SelectItem key={c} value={c}>
                                  {categoryLabel(c)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex gap-2 items-center">
                          <Input
                            value={editBrand}
                            onChange={(e) => setEditBrand(e.target.value)}
                            placeholder={t("inv.brandPlaceholder")}
                            className="h-8 text-sm"
                          />
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-emerald-600" onClick={() => saveEdit(item)}>
                            <Check className="w-4 h-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400" onClick={() => setEditingId(null)}>
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <GroupCheck
                          checked={!hidden.has(item.id)}
                          onChange={() => toggleItem(item)}
                          label={t("inv.showInSession")}
                        />
                        <div className={`flex-1 min-w-0 ${hidden.has(item.id) ? "opacity-50" : ""}`}>
                          <span className="font-medium text-slate-700 dark:text-foreground break-words">{item.name}</span>
                          {item.brand ? (
                            <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-accent text-slate-500 dark:text-muted-foreground">
                              {item.brand}
                            </span>
                          ) : null}
                        </div>
                        <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400 hover:text-slate-700" onClick={() => startEdit(item)}>
                          <Pencil className="w-4 h-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8 text-rose-400 hover:text-rose-600" onClick={() => removeItem(item)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!deleteInfo} onOpenChange={(open) => { if (!open && !busy) setDeleteInfo(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("tackle.inUseTitle")}</DialogTitle>
          </DialogHeader>
          {deleteInfo && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                {t("tackle.inUseText")
                  .replace("{name}", deleteInfo.item.name)
                  .replace("{count}", String(deleteInfo.count))}
              </p>
              {deleteInfo.alternatives.length === 0 ? (
                <p className="text-sm text-amber-600">{t("tackle.inUseNoAlt")}</p>
              ) : (
                <Select value={replacementId} onValueChange={setReplacementId}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder={t("tackle.replaceWith")} />
                  </SelectTrigger>
                  <SelectContent>
                    {deleteInfo.alternatives.map((alt) => (
                      <SelectItem key={alt.id} value={alt.id}>
                        {alt.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteInfo(null)} disabled={busy}>
              {t("common.cancel")}
            </Button>
            {deleteInfo && deleteInfo.alternatives.length > 0 && (
              <Button
                className="bg-rose-600 hover:bg-rose-700"
                disabled={!replacementId || busy}
                onClick={confirmReplaceAndDelete}
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : t("tackle.replaceAndDelete")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}