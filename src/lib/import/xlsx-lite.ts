/**
 * Minimaler XLSX-Leser ohne Abhängigkeiten: liest das erste Tabellenblatt als Text-Tabelle.
 * Ausreichend für Listen-Exporte (Odoo, Excel, LibreOffice). Keine Formeln/Formate: es zählt
 * der gespeicherte Zellwert. Bool-Zellen werden zu "TRUE"/"FALSE".
 */
import { inflateRawSync } from "node:zlib";

const MAX_ENTRIES = 2000;
const MAX_UNCOMPRESSED = 50 * 1024 * 1024; // Schutz vor Zip-Bomben

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function readZip(buf: Buffer): Map<string, Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Keine gültige XLSX-Datei (ZIP-Struktur nicht gefunden).");
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES) throw new Error("XLSX-Datei hat zu viele Einträge.");
  const out = new Map<string, Buffer>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error("Beschädigte XLSX-Datei.");
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOff = buf.readUInt32LE(pos + 42);
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error("Beschädigte XLSX-Datei.");
    const dataStart = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
    const raw = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_UNCOMPRESSED }) : null;
    if (!data) throw new Error("Nicht unterstützte Komprimierung in der XLSX-Datei.");
    total += data.length;
    if (total > MAX_UNCOMPRESSED) throw new Error("XLSX-Datei ist entpackt zu groß.");
    out.set(name, data);
  }
  return out;
}

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    // Phonetik-Läufe (<rPh>) nicht mitzählen
    const body = si[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
    let text = "";
    for (const t of body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) text += t[1];
    out.push(decodeXml(text));
  }
  return out;
}

function firstSheetPath(files: Map<string, Buffer>): string {
  const wb = files.get("xl/workbook.xml")?.toString("utf8");
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8");
  if (wb && rels) {
    const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb)?.[1];
    if (rid) {
      for (const rel of rels.matchAll(/<Relationship\b[^>]*>/g)) {
        const tag = rel[0];
        if (new RegExp(`\\bId="${rid}"`).test(tag)) {
          const target = /\bTarget="([^"]+)"/.exec(tag)?.[1];
          if (target) return target.startsWith("/") ? target.slice(1) : `xl/${target}`;
        }
      }
    }
  }
  return "xl/worksheets/sheet1.xml";
}

/** Liest das erste Blatt; Zeilen sind auf gleiche Länge aufgefüllt, leere Zeilen entfallen. */
export function readXlsx(buf: Buffer): string[][] {
  const files = readZip(buf);
  const shared = files.has("xl/sharedStrings.xml") ? parseSharedStrings(files.get("xl/sharedStrings.xml")!.toString("utf8")) : [];
  const sheetXml = files.get(firstSheetPath(files))?.toString("utf8");
  if (!sheetXml) throw new Error("Kein Tabellenblatt in der XLSX-Datei gefunden.");

  const rows: string[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const c of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const inner = c[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      let value = "";
      if (type === "inlineStr") {
        for (const t of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) value += decodeXml(t[1]);
      } else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        if (v !== undefined) {
          if (type === "s") value = shared[Number(v)] ?? "";
          else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
          else value = decodeXml(v);
        }
      }
      const idx = ref ? colIndex(ref) : cells.length;
      while (cells.length < idx) cells.push("");
      cells[idx] = value;
    }
    if (cells.some((v) => v.trim() !== "")) rows.push(cells);
  }
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
}
