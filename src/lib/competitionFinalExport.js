// v6.028 — export of the final results of a competition: Excel (.xlsx), PDF, JPEG and PNG. The table is the same in
// all of them (built by buildFinalTable from competitionFinal.finalStandings): place, participant, sector/box,
// penalty points, the REAL weighed catch (the keep-net, the scale fish and the total) and the biggest fish.
// v6.031 — every export also carries the information about the application and the water body: the logo of the
// water body in the header; at the end the QR code of the application for THIS water body (the registration link
// with the code of the water body, so that a new user who registers through it is counted for the water body -
// the same link as on the brochures, see referral.getMerchantBrochureLink), the name, the version, the site and the
// contacts of CatchCount and the data of the water body. In Excel: the sheet "Информация".
import { fmtKg } from "./competitionLive";
import { APP_VERSION } from "./version";
import {
  APP_ICON_URL, loadImage, loadImageSafe, roundRectPath,
  CATCHCOUNT_APP_LABEL, CATCHCOUNT_PHONE, CATCHCOUNT_EMAIL, CATCHCOUNT_MOTTO_PREFIX, CATCHCOUNT_MOTTO_BRAND, CATCHCOUNT_MOTTO_SUFFIX,
} from "./brochure";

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

const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

// the information that goes with the results: { link, app: [[label, value]], water: [[label, value]], comp: [[label, value]],
// appName, motto, waterName, logoUrl, scan, bonus }
export function buildFinalInfo({ comp, waterBody, data, t, lang, origin }) {
  const wb = waterBody || {};
  const waterName = clean(wb.name || (comp && comp.water_body_name));
  const base = origin != null ? origin : (typeof window !== "undefined" ? window.location.origin : "");
  const link = comp && comp.water_body_id ? `${base}/register?merchant=water_body:${comp.water_body_id}` : "";
  const place = [wb.location, wb.region, wb.country].map(clean).filter(Boolean).join(", ");
  const water = [
    [t("fin.info.name"), waterName],
    [t("fin.info.location"), place],
    [t("fin.info.owner"), clean(wb.owner_name)],
    [t("fin.info.phone"), clean(wb.contact_phone)],
    [t("fin.info.email"), clean(wb.contact_email)],
    [t("fin.info.site"), clean(wb.website)],
    [t("fin.info.hours"), clean(wb.working_hours)],
  ].filter(([, v]) => v);
  const app = [
    [t("fin.info.name"), `CatchCount — ${t("app.name")}`],
    [t("fin.info.version"), APP_VERSION],
    [t("fin.info.site"), CATCHCOUNT_APP_LABEL],
    [t("fin.info.phone"), CATCHCOUNT_PHONE],
    [t("fin.info.email"), CATCHCOUNT_EMAIL],
    ...(link ? [[t("fin.info.link"), link]] : []),
  ];
  const compInfo = [
    [t("fin.info.competition"), clean(comp && comp.title)],
    [t("fin.info.date"), fmtDate(comp && comp.date, lang)],
    [t("fin.info.rounds"), String(data.roundsCount)],
    [t("fin.info.participants"), String(data.rows.length)],
    [t("fin.info.weighed"), String(data.weighed)],
    [t("fin.info.totalKg"), fmtKg(data.totalKg)],
  ].filter(([, v]) => v);
  return {
    link,
    app,
    water,
    comp: compInfo,
    waterName,
    logoUrl: wb.logo_url || "",
    appName: `CatchCount — ${t("app.name")}`,
    motto: `${CATCHCOUNT_MOTTO_PREFIX}${CATCHCOUNT_MOTTO_BRAND}${CATCHCOUNT_MOTTO_SUFFIX}`,
    scan: t("fin.info.scan"),
    bonus: t("fin.info.bonus"),
    version: APP_VERSION,
    contact: `${CATCHCOUNT_APP_LABEL} · ${CATCHCOUNT_PHONE} · ${CATCHCOUNT_EMAIL}`,
    generated: `${t("fin.info.generated")}: ${fmtDate(new Date(), lang)}`,
  };
}

// { title, subtitle, columns:[{key,label,align,w}], rows:[[text...]], roundCols, footer, info, base }
export function buildFinalTable({ comp, waterBody, data, t, lang, origin }) {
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
  const info = buildFinalInfo({ comp, waterBody, data, t, lang, origin });
  const water = info.waterName;
  const date = fmtDate(comp && comp.date, lang);
  return {
    title: `${t("fin.title")} — ${(comp && comp.title) || ""}`,
    subtitle: [water, date].filter(Boolean).join(" · "),
    columns,
    rows,
    roundCols,
    footer: data.biggest ? `${t("fin.biggestOverall")}: ${data.biggest.name} — ${fmtKg(data.biggest.kg)} ${t("comp.kg")}` : "",
    info,
    infoTitle: t("fin.info.title"),
    groups: [[t("fin.info.competition"), info.comp], [t("fin.info.water"), info.water], [t("fin.info.app"), info.app]],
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
    // the water body and the application under the results, too (one row per attribute)
    for (const [title, list] of table.groups) {
      if (!list || list.length === 0) continue;
      aoa.push([], [title]);
      for (const [k, v] of list) aoa.push([k, v]);
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = header.map((h, i) => ({ wch: i === 1 ? 30 : Math.max(String(h).length + 2, 12) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Резултати");
    // the second sheet: the information about the competition, the water body and the application
    const info = [[table.infoTitle], [table.info.motto], []];
    for (const [title, list] of table.groups) {
      if (!list || list.length === 0) continue;
      info.push([title]);
      for (const [k, v] of list) info.push([k, v]);
      info.push([]);
    }
    info.push([table.info.scan], [table.info.bonus], [table.info.generated]);
    const wi = XLSX.utils.aoa_to_sheet(info);
    wi["!cols"] = [{ wch: 28 }, { wch: 70 }];
    XLSX.utils.book_append_sheet(wb, wi, table.infoTitle.slice(0, 31));
    XLSX.writeFile(wb, `${table.base}.xlsx`);
  });
}

// ---- the picture (PNG / JPEG and the pages of the PDF) -------------------------------------------------------------
const W = 1240;
const PAGE_H = 1754; // one A4 page at this width
const PAD = 40;
const HEAD_H = 120;
const ROW_H = 46;
const TH_H = 52;
const NOTE_H = 56; // the line with the biggest fish
const FOOT_H = 350; // the block with the QR code and the information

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

function fitText(ctx, text, maxW, font) {
  ctx.font = font;
  let s = String(text);
  if (ctx.measureText(s).width <= maxW) return s;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
}

// which rows go on which page. pageH 0 = one page as high as everything needs. The header (title) is only on the
// first page, the titles of the columns are on every page, a row is never cut, the block with the QR code is never
// cut (it goes to the next page when it does not fit).
export function layoutPages(rowsN, hasNote, pageH) {
  const pages = [];
  const noteH = hasNote ? NOTE_H : 0;
  let cur = { first: true, bare: false, from: 0, to: 0, y: PAD + HEAD_H + TH_H, note: false, foot: false };
  const limit = pageH ? pageH - PAD : Infinity;
  // bare = a page without the table (only the note and the block with the QR code follow the last rows)
  const newPage = (bare) => { pages.push(cur); cur = { first: false, bare: !!bare, from: cur.to, to: cur.to, y: bare ? PAD : PAD + TH_H, note: false, foot: false }; };
  for (let i = 0; i < rowsN; i++) {
    if (cur.y + ROW_H > limit) newPage();
    cur.y += ROW_H;
    cur.to = i + 1;
  }
  if (noteH) {
    if (cur.y + noteH > limit) newPage(true);
    cur.y += noteH;
    cur.note = true;
  }
  if (cur.y + FOOT_H > limit) newPage(true);
  cur.foot = true;
  cur.footY = cur.y + 10;
  cur.y += FOOT_H;
  pages.push(cur);
  return pages;
}

async function loadQr(link) {
  if (!link) return null;
  try {
    const QRCode = (await import("qrcode")).default;
    const url = await QRCode.toDataURL(link, { width: 600, margin: 2, errorCorrectionLevel: "H", color: { dark: "#0b3554", light: "#ffffff" } });
    return await loadImage(url);
  } catch {
    return null;
  }
}

async function loadAssets(table) {
  const [qr, icon, logo] = await Promise.all([
    loadQr(table.info.link),
    loadImage(APP_ICON_URL).catch(() => null),
    loadImageSafe(table.info.logoUrl),
  ]);
  return { qr, icon, logo };
}

function drawHeader(ctx, table, assets) {
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, "#0b1f33");
  g.addColorStop(1, "#0e3a52");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, PAD + HEAD_H - 20);
  // the logo of the water body on a white card, on the right
  let rightEdge = W - PAD;
  if (assets.logo) {
    const box = 96;
    const x = W - PAD - box;
    const y = (PAD + HEAD_H - 20 - box) / 2;
    ctx.fillStyle = "#ffffff";
    roundRectPath(ctx, x, y, box, box, 14);
    ctx.fill();
    const k = Math.min((box - 16) / assets.logo.width, (box - 16) / assets.logo.height);
    const w = assets.logo.width * k;
    const h = assets.logo.height * k;
    ctx.drawImage(assets.logo, x + (box - w) / 2, y + (box - h) / 2, w, h);
    rightEdge = x - 24;
  }
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  let size = 34;
  ctx.font = `700 ${size}px Arial, sans-serif`;
  while (size > 20 && ctx.measureText(table.title).width > rightEdge - PAD) { size -= 1; ctx.font = `700 ${size}px Arial, sans-serif`; }
  ctx.fillText(fitText(ctx, table.title, rightEdge - PAD, `700 ${size}px Arial, sans-serif`), PAD, PAD + 36);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText(fitText(ctx, table.subtitle || "", rightEdge - PAD, "400 20px Arial, sans-serif"), PAD, PAD + 72);
}

function drawFooterBlock(ctx, table, assets, y) {
  const x0 = PAD;
  const w = W - PAD * 2;
  const h = FOOT_H - 20;
  ctx.fillStyle = "#f1f5f9";
  roundRectPath(ctx, x0, y, w, h, 16);
  ctx.fill();
  // the QR code
  const q = 230;
  const qx = x0 + 24;
  const qy = y + 24;
  ctx.fillStyle = "#ffffff";
  roundRectPath(ctx, qx - 8, qy - 8, q + 16, q + 16, 12);
  ctx.fill();
  if (assets.qr) {
    ctx.drawImage(assets.qr, qx, qy, q, q);
    if (assets.icon) {
      const s = 52;
      ctx.fillStyle = "#ffffff";
      roundRectPath(ctx, qx + (q - s - 8) / 2, qy + (q - s - 8) / 2, s + 8, s + 8, 10);
      ctx.fill();
      ctx.drawImage(assets.icon, qx + (q - s) / 2, qy + (q - s) / 2, s, s);
    }
  }
  ctx.textAlign = "center";
  ctx.fillStyle = "#475569";
  ctx.font = "600 13px Arial, sans-serif";
  const scan = wrapTwo(ctx, table.info.scan, q + 30, "600 13px Arial, sans-serif");
  scan.forEach((ln, i) => ctx.fillText(ln, qx + q / 2, qy + q + 24 + i * 16));
  // the text: the application, then the water body
  const tx = qx + q + 40;
  const tw = x0 + w - tx - 24;
  ctx.textAlign = "left";
  let ty = y + 40;
  if (assets.icon) {
    ctx.drawImage(assets.icon, tx, ty - 28, 40, 40);
  }
  const nx = tx + (assets.icon ? 52 : 0);
  ctx.fillStyle = "#0b3554";
  ctx.fillText(fitText(ctx, table.info.appName, tw - (nx - tx), "700 24px Arial, sans-serif"), nx, ty);
  ctx.fillStyle = "#0e7490";
  ctx.fillText(fitText(ctx, table.info.motto, tw - (nx - tx), "italic 400 15px Arial, sans-serif"), nx, ty + 22);
  ty += 52;
  // two columns under the name of the application: the application (left) and the water body (right)
  const colW = (tw - 24) / 2;
  const line = (cx, y0, label, value) => {
    if (!value) return y0;
    ctx.textAlign = "left";
    ctx.font = "700 14px Arial, sans-serif";
    ctx.fillStyle = "#475569";
    const lw = ctx.measureText(`${label}: `).width;
    ctx.fillText(`${label}: `, cx, y0);
    ctx.font = "400 14px Arial, sans-serif";
    ctx.fillStyle = "#1e293b";
    ctx.fillText(fitText(ctx, value, colW - lw, "400 14px Arial, sans-serif"), cx + lw, y0);
    return y0 + 21;
  };
  // the registration link is long (and is what the QR code holds): it is not repeated here
  let ly = ty;
  for (const [k, v] of table.info.app) if (v !== table.info.link && v !== table.info.appName) ly = line(tx, ly, k, v);
  const rx = tx + colW + 24;
  let ry = ty;
  if (table.info.water.length > 0) {
    ctx.textAlign = "left";
    ctx.font = "700 15px Arial, sans-serif";
    ctx.fillStyle = "#0e7490";
    ctx.fillText(fitText(ctx, table.info.waterName, colW, "700 15px Arial, sans-serif"), rx, ry);
    ry += 22;
    for (const [k, v] of table.info.water) if (v !== table.info.waterName) ry = line(rx, ry, k, v);
  }
  // the bonus note and the link at the bottom of the block
  ctx.textAlign = "left";
  ctx.fillStyle = "#64748b";
  ctx.font = "400 12px Arial, sans-serif";
  ctx.fillText(fitText(ctx, table.info.bonus, w - 48, "400 12px Arial, sans-serif"), x0 + 24, y + h - 14);
}

// draws the page `pg` (from layoutPages) of the table on a new canvas of the given height
function drawPage(table, pg, assets, height, doc) {
  const cols = table.columns;
  const canvas = doc.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, height);
  if (pg.first) drawHeader(ctx, table, assets);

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

  const top = pg.first ? PAD + HEAD_H : PAD;
  if (!pg.bare) {
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(PAD, top, W - PAD * 2, TH_H);
    ctx.fillStyle = "#334155";
  }
  (pg.bare ? [] : cols).forEach((c, i) => {
    ctx.textAlign = c.align;
    const lines = wrapTwo(ctx, c.label, xs[i].w - 20, "700 15px Arial, sans-serif");
    ctx.font = "700 15px Arial, sans-serif";
    if (lines.length === 1) ctx.fillText(lines[0], cellX(i), top + TH_H / 2 + 5);
    else { ctx.fillText(lines[0], cellX(i), top + TH_H / 2 - 4); ctx.fillText(lines[1], cellX(i), top + TH_H / 2 + 14); }
  });
  for (let ri = pg.from; ri < pg.to; ri++) {
    const row = table.rows[ri];
    const y = top + TH_H + (ri - pg.from) * ROW_H;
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
      const txt = fitText(ctx, cell, xs[ci].w - 24, font);
      ctx.font = font;
      ctx.fillText(txt, cellX(ci), y + ROW_H / 2 + 6);
    });
  }
  const afterRows = pg.bare ? top : top + TH_H + (pg.to - pg.from) * ROW_H;
  if (pg.note && table.footer) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#0e7490";
    ctx.font = "700 20px Arial, sans-serif";
    ctx.fillText(table.footer, PAD, afterRows + 38);
  }
  if (pg.foot) {
    drawFooterBlock(ctx, table, assets, pg.footY);
  }
  return canvas;
}

// pdf: false -> ONE canvas as high as the table needs (PNG / JPEG); true -> the A4 pages (PDF)
export async function renderFinalCanvases(table, { pdf = false, doc = document } = {}) {
  const assets = await loadAssets(table);
  const pages = layoutPages(table.rows.length, !!table.footer, pdf ? PAGE_H : 0);
  if (pdf) return pages.map((pg) => drawPage(table, pg, assets, PAGE_H, doc));
  const pg = pages[0];
  return [drawPage(table, pg, assets, pg.y + PAD, doc)];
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

export async function exportFinalImage(table, type) {
  const [canvas] = await renderFinalCanvases(table);
  const mime = type === "jpeg" ? "image/jpeg" : "image/png";
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error("image")); return; }
      saveBlob(blob, `${table.base}.${type === "jpeg" ? "jpg" : "png"}`);
      resolve();
    }, mime, 0.92);
  });
}

// the A4 pages (the canvas is 1240 px wide = A4 width, one page is 1754 px high), rows are never cut
export async function exportFinalPdf(table) {
  const { jsPDF } = await import("jspdf");
  const canvases = await renderFinalCanvases(table, { pdf: true });
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  canvases.forEach((c, p) => {
    if (p > 0) pdf.addPage();
    pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
  });
  pdf.save(`${table.base}.pdf`);
}
