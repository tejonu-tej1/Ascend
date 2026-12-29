import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';

export interface ExtractedTable {
  name: string;
  headers: string[];
  rows: string[][];
}

export interface ParsedDocument {
  extractedText: string;
  tables: ExtractedTable[];
  pageCount: number | null;
  metadata: Record<string, unknown>;
}

const SUPPORTED_EXTS = new Set(['pdf', 'docx', 'xlsx', 'xls', 'pptx', 'csv', 'tsv', 'txt', 'md', 'json', 'py', 'js', 'ts', 'tsx', 'jsx', 'sql', 'yaml', 'yml']);

export function isSupportedExtension(ext: string): boolean {
  return SUPPORTED_EXTS.has(ext.toLowerCase().replace(/^\./, ''));
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function extractXmlText(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function parseCsvRows(text: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export async function parseUploadedDocument(filePath: string, extRaw: string): Promise<ParsedDocument> {
  const ext = extRaw.toLowerCase().replace(/^\./, '');
  const buffer = fs.readFileSync(filePath);

  if (ext === 'pdf') {
    const mod = await import('pdf-parse/lib/pdf-parse.js' as string).catch(() => import('pdf-parse'));
    const pdfParse = (mod as { default?: (b: Buffer) => Promise<{ text: string; numpages: number; info?: unknown }> }).default || (mod as unknown as (b: Buffer) => Promise<{ text: string; numpages: number; info?: unknown }>);
    const data = await pdfParse(buffer);
    return {
      extractedText: (data.text || '').trim(),
      tables: [],
      pageCount: data.numpages || null,
      metadata: { info: data.info || {} },
    };
  }

  if (ext === 'docx') {
    const textResult = await mammoth.extractRawText({ buffer });
    const tables: ExtractedTable[] = [];
    try {
      const zip = await JSZip.loadAsync(buffer);
      const docXml = await zip.file('word/document.xml')?.async('string');
      if (docXml) {
        const tblMatches = docXml.match(/<w:tbl[\s\S]*?<\/w:tbl>/g) || [];
        tblMatches.slice(0, 20).forEach((tblXml, idx) => {
          const trMatches = tblXml.match(/<w:tr[\s\S]*?<\/w:tr>/g) || [];
          const parsedRows: string[][] = trMatches.map((tr) => {
            const tcMatches = tr.match(/<w:tc[\s\S]*?<\/w:tc>/g) || [];
            return tcMatches.map((tc) => extractXmlText(tc));
          });
          if (parsedRows.length > 0) {
            tables.push({
              name: `Table ${idx + 1}`,
              headers: parsedRows[0] || [],
              rows: parsedRows.slice(1),
            });
          }
        });
      }
    } catch {
      // non-fatal XML table parse issue
    }
    return {
      extractedText: (textResult.value || '').trim(),
      tables,
      pageCount: null,
      metadata: { tableCount: tables.length },
    };
  }

  if (ext === 'xlsx' || ext === 'xls') {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const tables: ExtractedTable[] = [];
    const textSections: string[] = [];

    for (const sheetName of wb.SheetNames) {
      const sheet = wb.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      const cleaned = matrix
        .map((r) => (Array.isArray(r) ? r.map((v) => String(v ?? '')) : []))
        .filter((r) => r.some((c) => c.trim() !== ''));
      if (cleaned.length > 0) {
        const headers = cleaned[0];
        const rows = cleaned.slice(1, 5000);
        tables.push({ name: sheetName, headers, rows });
        const previewLines = [
          `## Sheet: ${sheetName} (${rows.length} rows, ${headers.length} columns)`,
          headers.join(' | '),
          ...rows.slice(0, 40).map((r) => r.join(' | ')),
        ];
        if (rows.length > 40) previewLines.push(`... (${rows.length - 40} more rows available in table view)`);
        textSections.push(previewLines.join('\n'));
      }
    }
    return {
      extractedText: textSections.join('\n\n'),
      tables,
      pageCount: wb.SheetNames.length,
      metadata: { sheets: wb.SheetNames },
    };
  }

  if (ext === 'pptx') {
    const zip = await JSZip.loadAsync(buffer);
    const slideFiles = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)/i)?.[1] || 0);
        return na - nb;
      });
    const slideTexts: string[] = [];
    const tables: ExtractedTable[] = [];
    for (let i = 0; i < slideFiles.length; i++) {
      const xml = await zip.file(slideFiles[i])?.async('string');
      if (!xml) continue;
      const paragraphs = (xml.match(/<a:p[\s\S]*?<\/a:p>/g) || [])
        .map((p) => extractXmlText(p))
        .filter(Boolean);
      slideTexts.push(`## Slide ${i + 1}\n${paragraphs.join('\n')}`);
      const tblMatches = xml.match(/<a:tbl[\s\S]*?<\/a:tbl>/g) || [];
      tblMatches.forEach((tblXml, tIdx) => {
        const trMatches = tblXml.match(/<a:tr[\s\S]*?<\/a:tr>/g) || [];
        const rows = trMatches.map((tr) =>
          (tr.match(/<a:tc[\s\S]*?<\/a:tc>/g) || []).map((tc) => extractXmlText(tc))
        );
        if (rows.length > 0) {
          tables.push({
            name: `Slide ${i + 1} Table ${tIdx + 1}`,
            headers: rows[0],
            rows: rows.slice(1),
          });
        }
      });
    }
    return {
      extractedText: slideTexts.join('\n\n'),
      tables,
      pageCount: slideFiles.length,
      metadata: { slides: slideFiles.length, tableCount: tables.length },
    };
  }

  if (ext === 'csv' || ext === 'tsv') {
    const raw = buffer.toString('utf8');
    const delimiter = ext === 'tsv' ? '\t' : ',';
    const matrix = parseCsvRows(raw, delimiter);
    const headers = matrix[0] || [];
    const rows = matrix.slice(1, 5000);
    const tables: ExtractedTable[] = headers.length > 0 ? [{ name: path.basename(filePath), headers, rows }] : [];
    const preview = [
      `Columns (${headers.length}): ${headers.join(', ')}`,
      `Rows: ${rows.length}`,
      '',
      headers.join(' | '),
      ...rows.slice(0, 60).map((r) => r.join(' | ')),
    ].join('\n');
    return {
      extractedText: preview,
      tables,
      pageCount: 1,
      metadata: { columns: headers.length, rowCount: rows.length },
    };
  }

  // Plain text / markdown / JSON / code
  const text = buffer.toString('utf8').slice(0, 250000);
  return {
    extractedText: text,
    tables: [],
    pageCount: 1,
    metadata: { charCount: text.length, lineCount: text.split(/\r?\n/).length },
  };
}
