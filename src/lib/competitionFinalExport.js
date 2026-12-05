// v6.028 — export of the final results of a competition: Excel (.xlsx), PDF, JPEG and PNG. The table is the same in
// all of them (built by buildFinalTable from competitionFinal.finalStandings): place, participant, sector/box,
// penalty points, the REAL weighed catch (the keep-net, the scale fish and the total) and the biggest fish.
import { fmtKg } from "./competitionLive";

const kg = (n) => (n == null ? "" : fmtKg(n));

// file names stay Latin (a Cyrillic name is lost by some browsers / phones when a file is saved)
const CYR = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya" };
export function slug(s) {
  const lat = String(s || "").toLowerCase().replace(/[а-я]/g, (c) => CYR[c] || "");
  return lat.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "rezultati";
}

function fmtDate(d, lang) {
  if (!d) return "";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "";
  return x.toLocaleDateString(lang === "bg" ? "bg-BG" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// { title, subtitle, columns:[{key,label,align,w}], rows:[[text...]], footer, filename }
export function buildFinalTable({ comp, waterBody, data, t, lang }) {
  const multi = data.roundsCount > 1;
  const columns = [
    { key: "rank", label: t("fin.col.place"), align: "center", w: 70 },
    { key: "name", label: t("fin.col.name"), align: "left", w: 0 },
    { key: "place", label: t("fin.col.box"), align: "center", w: 100 },
  ];
  if (data.hasPenalty) columns.push({ key: "penalty", label: t("fin.col.points"), align: "center", w: 90 });
  columns.push(
    { key: "keep", label: t("fin.col.keep"), align: "right", w: 120 },
    { key: "scale", label: t("fin.col.scale"), align: "right", w: 130 },
    { key: "total", label: t("fin.col.total"), align: "right", w: 150 },
    { key: "big", label: t("fin.col.big"), align: "right", w: 140 },
  );
  const rows = data.rows.map((r) => columns.map((c) => {
    if (c.key === "rank") return r.rank == null ? "—" : String(r.rank);
    if (c.key === "name") return `${r.name}${r.reserve ? ` (${t("cl.reserve")})` : ""}`;
    if (c.key === "place") return r.place || "";
    if (c.key === "penalty") return r.penalty == null ? "" : String(r.penalty);
    return kg(r[c.key]);
  }));
  const roundCols = multi
    ? Array.from({ length: data.roundsCount }, (_, i) => ({ label: `${t("comp.round")} ${i + 1} (${t("comp.kg")})`, vals: data.rows.map((r) => kg(r.rounds[i])) }))
    : [];
  const water = (waterBody && waterBody.name) || (comp && comp.water_body_name) || "";
  const date = fmtDate(comp && comp.date, lang);
  return {
    title: `${t("fin.title")} — ${(comp && comp.title) || ""}`,
    subtitle: [water, date].filter(Boolean).join(" · "),
    columns,
    rows,
    roundCols,
    footer: data.biggest ? `${t("fin.biggestOverall")}: ${data.biggest.name} — ${fmtKg(data.biggest.kg)} ${t("comp.kg")}` : "",
    base: `rezultati-${slug(comp && comp.title)}`,
  };
}

export function exportFinalExcel(table) {
  return import("xlsx").then((XLSX) => {
    const head = table.columns.map((c) => c.label);
    // the per-round weights go after the place columns and before the totals (only for several rounds)
    const keepAt = table.columns.findIndex((c) => c.key === "keep");
    const header = [...head.slice(0, keepAt), ...table.roundCols.map((c) => c.label), ...head.slice(keepAt)];
    const num = (s) => (s === "" || s == null ? "" : Number(s));
    const body = table.rows.map((row, i) => {
      const cells = row.map((v, ci) => {
        const key = table.columns[ci].key;
        return ["rank", "penalty", "keep", "scale", "total", "big"].includes(key) ? (v === "—" ? "" : num(v)) : v;
      });
      return [...cells.slice(0, keepAt), ...table.roundCols.map((c) => num(c.vals[i])), ...cells.slice(keepAt)];
    });
    const aoa = [[table.title], [table.subtitle], [], header, ...body];
    if (table.footer) aoa.push([], [table.footer]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = header.map((h, i) => ({ wch: i === 1 ? 30 : Math.max(String(h).length + 2, 12) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Резултати");
    XLSX.writeFile(wb, `${table.base}.xlsx`);
  });
}

// ---- the picture (PNG / JPEG and the pages of the PDF) -------------------------------------------------------------
const W = 1240;
const PAD = 40;
const HEAD_H = 120;
const ROW_H = 46;
const TH_H = 52;

// a column title in one line, or in two when it is too wide (the second line is ellipsized if it still does not fit)
function wrapTwo(ctx, text, maxW, font) {
  ctx.font = font;
  const s = String(text);
  if (ctx.measureText(s).width <= maxW) return [s];
  const words = s.split(" ");
  let first = "";
  let i = 0;
  while (i < words.length - 1 && ctx.measureText(`${first} ${words[i]}`.trim()).width <= maxW) { first = `${first} ${words[i]}`.trim(); i++; }
  if (!first) { first = words[0]; i = 1; }
  let rest = words.slice(i).join(" ");
  while (rest.length > 1 && ctx.measureText(rest).width > maxW) rest = `${rest.slice(0, -2)}…`;
  return rest ? [first, rest] : [first];
}

// minH: the picture is at least that high (an A4 page for the PDF); the PNG / JPEG are as high as the table
export function renderFinalCanvas(table, doc = document, minH = 0) {
  const cols = table.columns;
  const rowsN = table.rows.length;
  const footerH = table.footer ? 70 : 24;
  const H = Math.max(minH, PAD + HEAD_H + TH_H + rowsN * ROW_H + footerH + PAD);
  const canvas = doc.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  // header band
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, "#0b1f33");
  g.addColorStop(1, "#0e3a52");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, PAD + HEAD_H - 20);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  let size = 34;
  ctx.font = `700 ${size}px Arial, sans-serif`;
  while (size > 20 && ctx.measureText(table.title).width > W - PAD * 2) { size -= 1; ctx.font = `700 ${size}px Arial, sans-serif`; }
  ctx.fillText(table.title, PAD, PAD + 36);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "400 20px Arial, sans-serif";
  ctx.fillText(table.subtitle || "", PAD, PAD + 72);

  // column geometry: the name column takes what is left
  const fixed = cols.reduce((s, c) => s + (c.w || 0), 0);
  const nameW = W - PAD * 2 - fixed;
  const xs = [];
  let x = PAD;
  for (const c of cols) {
    const w = c.w || nameW;
    xs.push({ x, w });
    x += w;
  }
  const cellX = (i) => {
    const { x: cx, w } = xs[i];
    const a = cols[i].align;
    return a === "center" ? cx + w / 2 : a === "right" ? cx + w - 14 : cx + 14;
  };
  const fit = (text, maxW, font) => {
    ctx.font = font;
    let s = String(text);
    if (ctx.measureText(s).width <= maxW) return s;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
    return `${s}…`;
  };

  // column titles
  const top = PAD + HEAD_H;
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(PAD, top, W - PAD * 2, TH_H);
  ctx.fillStyle = "#334155";
  cols.forEach((c, i) => {
    ctx.textAlign = c.align;
    const lines = wrapTwo(ctx, c.label, xs[i].w - 20, "700 15px Arial, sans-serif");
    ctx.font = "700 15px Arial, sans-serif";
    if (lines.length === 1) ctx.fillText(lines[0], cellX(i), top + TH_H / 2 + 5);
    else { ctx.fillText(lines[0], cellX(i), top + TH_H / 2 - 4); ctx.fillText(lines[1], cellX(i), top + TH_H / 2 + 14); }
  });
  // rows
  table.rows.forEach((row, ri) => {
    const y = top + TH_H + ri * ROW_H;
    ctx.fillStyle = ri % 2 === 0 ? "#ffffff" : "#f8fafc";
    ctx.fillRect(PAD, y, W - PAD * 2, ROW_H);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(PAD, y + ROW_H - 1, W - PAD * 2, 1);
    row.forEach((cell, ci) => {
      const c = cols[ci];
      ctx.textAlign = c.align;
      const strong = c.key === "total" || c.key === "name";
      const font = `${strong ? 700 : 400} ${c.key === "name" ? 18 : 17}px Arial, sans-serif`;
      ctx.fillStyle = c.key === "total" ? "#b45309" : c.key === "big" ? "#0e7490" : c.key === "penalty" ? "#4338ca" : "#1e293b";
      if (c.key === "rank" && row[0] !== "—" && Number(row[0]) <= 3) ctx.fillStyle = Number(row[0]) === 1 ? "#d97706" : Number(row[0]) === 2 ? "#64748b" : "#b45309";
      const txt = fit(cell, xs[ci].w - 24, font);
      ctx.font = font;
      ctx.fillText(txt, cellX(ci), y + ROW_H / 2 + 6);
    });
  });
  if (table.footer) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#0e7490";
    ctx.font = "700 20px Arial, sans-serif";
    ctx.fillText(table.footer, PAD, top + TH_H + rowsN * ROW_H + 44);
  }
  return canvas;
}

function saveBlob(blob, filename, doc = document) {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = url;
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function exportFinalImage(table, type) {
  const canvas = renderFinalCanvas(table);
  const mime = type === "jpeg" ? "image/jpeg" : "image/png";
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error("image")); return; }
      saveBlob(blob, `${table.base}.${type === "jpeg" ? "jpg" : "png"}`);
      resolve();
    }, mime, 0.92);
  });
}

// the picture is cut into A4 pages (the canvas is 1240 px wide = A4 width, one page is 1754 px high)
export async function exportFinalPdf(table) {
  const { jsPDF } = await import("jspdf");
  const pageH = 1754;
  const canvas = renderFinalCanvas(table, document, pageH);
  const pages = Math.max(1, Math.ceil(canvas.height / pageH));
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  for (let p = 0; p < pages; p++) {
    const part = document.createElement("canvas");
    part.width = W;
    part.height = pageH;
    const pctx = part.getContext("2d");
    pctx.fillStyle = "#ffffff";
    pctx.fillRect(0, 0, W, pageH);
    pctx.drawImage(canvas, 0, p * pageH, W, pageH, 0, 0, W, pageH);
    if (p > 0) pdf.addPage();
    pdf.addImage(part.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
  }
  pdf.save(`${table.base}.pdf`);
}
