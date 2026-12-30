import JSZip from 'jszip';

import { languages, type Language } from '@/i18n/languages';
import type { ExportData } from '@/repositories/backup-repository';
import type { Row } from '@/services/budget-backup';
import { currencyFractionDigits } from '@/utils/money';

const xml = (s: string) => s.replace(/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}\t\n\r]/gu, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
type Cell = string | number | null | undefined;
const ns = 'http://schemas.openxmlformats.org/';
const sheet = ns + 'spreadsheetml/2006/main';
const rel = ns + 'officeDocument/2006/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const relationships = (body: string) => `<Relationships xmlns="${ns}package/2006/relationships">${body}</Relationships>`;

export function categoryLabel(row: Row, language: Language): string {
  const names: Record<string, string> = languages[language].messages.categories.defaultCategories;
  return JSON.parse(String(row.name_overrides_json))[language] ?? names[String(row.default_key)] ?? String(row.name);
}

export async function workbook(file: ExportData, language: Language) {
  const t = languages[language].messages;
  const d = t.dataManagement;
  const e = t.synchronization.entry;
  const tr = t.transfers;
  const files: Record<string, string | Uint8Array> = {};
  const names: string[] = [];
  const widths = [30, 30, 27, 24, 23, 24, 26, 22, 42, 26];
  type Table = { header: string[]; rows: Iterable<Cell[]> };
  function* project<T>(source: readonly T[], cells: (value: T) => Cell[]) {
    for (const value of source) yield cells(value);
  }
  async function add(name: string, sections: Table[], group = false) {
    const base = name.replaceAll('[', ' ').replaceAll(']', ' ').replace(/[\\/?*:']/g, ' ').trim() || t.groups.title;
    function candidate(n: number) {
      const prefix = group ? d.groupLabel + ' "' : '';
      const suffix = (group ? '"' : '') + (n > 1 ? ' ' + n : '');
      let result = prefix;
      for (const ch of base) {
        if (result.length + ch.length + suffix.length > 31) break;
        result += ch;
      }
      return result + suffix;
    }
    let unique = candidate(1);
    for (let n = 2; names.some(s => s.toLowerCase() === unique.toLowerCase()); n++) unique = candidate(n);
    names.push(unique);
    const cols = widths.map((width, i) => `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('');
    function line(values: Cell[], style: number) {
      return '<row>' + values.map(value => {
        if (value == null) return `<c s="${style}"/>`;
        if (typeof value === 'number' && Number.isFinite(value)) return `<c s="${style}"><v>${value}</v></c>`;
        return `<c s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(String(value))}</t></is></c>`;
      }).join('') + '</row>';
    }
    // Encode small batches so the full XML and all row strings never coexist.
    const encoder = new TextEncoder();
    const parts: Uint8Array[] = [];
    let batch = `<worksheet xmlns="${sheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>`;
    let count = 0;
    for (const [index, { header, rows }] of sections.entries()) {
      if (index) batch += '<row/>';
      batch += line(header, 2);
      const before = count;
      for (const row of rows) {
        batch += line(row, 1);
        if (++count % 256 === 0 || batch.length >= 262144) {
          parts.push(encoder.encode(batch));
          batch = '';
        }
        if (count % 2048 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
      if (before === count) batch += line(Array<Cell>(header.length).fill(null), 1);
    }
    parts.push(encoder.encode(batch + '</sheetData></worksheet>'));
    const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    files[`xl/worksheets/sheet${names.length}.xml`] = bytes;
  }

  const digits = new Map<string, number>();
  function major(minor: Cell, currency: Cell) {
    const code = String(currency);
    const places = digits.get(code) ?? currencyFractionDigits(code);
    digits.set(code, places);
    return Number(minor) / 10 ** places;
  }
  function rate(sent: Cell, received: Cell) {
    const value = Number(received) / Number(sent);
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  const accounts = new Map(file.accounts.map(a => [a.sync_id, a]));
  const categories = new Map(file.categories.map(c => [c.sync_id, categoryLabel(c, language)]));
  const types = (type: Cell) => type === 'INCOME' ? t.entries.typeLabels.INCOME : t.entries.typeLabels.EXPENSE;
  const header = [e.dateTime, e.title, d.type, e.amountMinor, t.common.currency, e.accountSyncId, e.categorySyncId, e.description];
  const transfers = [e.dateTime, tr.transferFrom, tr.transferTo, tr.transferDebit, t.common.currency,
    tr.transferCredit, t.common.currency, tr.transferRate, e.description];
  await add(t.navigation.accounts, [{
    header: [e.accountSyncId, t.common.currency, t.accounts.openingBalance, t.sharing.balanceHeading, d.hidden,
      t.synchronization.entity.archived_at, e.description],
    rows: file.accounts.map(a => [a.name, a.currency_code, major(a.opening_balance_minor, a.currency_code),
      major(file.balances[a.sync_id], a.currency_code), a.is_hidden ? d.yes : d.no,
      a.archived_at ? t.synchronization.entity.archived : t.synchronization.entity.active, a.description]),
  }]);
  await add(t.navigation.categories, [{ header: [e.categorySyncId, d.type],
    rows: file.categories.map(c => [categories.get(c.sync_id), types(c.type)]) }]);
  await add(d.personal, [{ header, rows: project(file.entries, r => {
    const a = accounts.get(String(r.account_sync_id));
    return [r.date_time, r.title, types(r.type), major(r.amount_minor, a?.currency_code), a?.currency_code,
      a?.name, categories.get(String(r.category_sync_id)), r.description];
  }) }]);
  await add(tr.transferHistory, [{ header: transfers, rows: project(file.transfers, r => {
    const sent = major(r.amount_minor, r.source_currency_code);
    const received = major(r.target_amount_minor, r.target_currency_code);
    return [r.date_time, accounts.get(String(r.from_account_sync_id))?.name, accounts.get(String(r.to_account_sync_id))?.name,
      sent, r.source_currency_code, received, r.target_currency_code, rate(sent, received), r.description];
  }) }]);
  await add(d.external, [{ header: [e.dateTime, e.accountSyncId, e.amountMinor, t.common.currency, e.description],
    rows: project(file.external, r => {
      const a = accounts.get(r.account_sync_id);
      return [r.date_time, a?.name, major(r.delta_minor, a?.currency_code), a?.currency_code, r.description];
    }) }]);
  for (const g of file.groups) {
    const byId = new Map(g.accounts.map(a => [a.id, a]));
    const entries: Cell[][] = g.entries.map(r => [r.dateTime, r.title, types(r.type), r.amount,
      byId.get(r.accountId)?.currencyCode, byId.get(r.accountId)?.name, r.categoryName, r.description, r.author || '—']);
    for (const a of g.shared) for (const r of a.entries) {
      entries.push([r.dateTime, r.title, r.direction ?? types(r.type), r.amount, a.currencyCode, a.name,
        r.categoryName, r.description, r.author || '—']);
    }
    const cross: Cell[][] = [];
    for (const r of g.cross) {
      const sent = r.legs.filter(l => l.direction === 'OUTGOING');
      const received = r.legs.filter(l => l.direction === 'INCOMING');
      const fx = sent.length === 1 && received.length === 1 ? rate(sent[0].amount, received[0].amount) : null;
      for (const leg of r.legs) cross.push([r.dateTime, leg.name, leg.direction, leg.amount, leg.currencyCode,
        fx, r.description, r.author || '—']);
    }
    await add(g.name, [
      { header: [e.accountSyncId, t.common.currency, t.sharing.balanceHeading],
        rows: [...g.accounts, ...g.shared].map(a => [a.name, a.currencyCode, a.balance]) },
      { header: [...header, d.author], rows: entries },
      { header: [...transfers, d.author], rows: g.transfers.map(r => {
        const from = byId.get(r.fromAccountId);
        const to = byId.get(r.toAccountId);
        return [r.dateTime, from?.name, to?.name, r.amount, from?.currencyCode, r.targetAmount, to?.currencyCode,
          rate(r.amount, r.targetAmount), r.description, r.author || '—'];
      }) },
      { header: [e.dateTime, e.accountSyncId, d.type, e.amountMinor, t.common.currency, tr.transferRate, e.description, d.author],
        rows: cross },
    ], true);
  }
  files['xl/styles.xml'] = `<styleSheet xmlns="${sheet}">
    <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FF16483E"/><sz val="11"/><name val="Calibri"/></font></fonts>
    <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDF3EB"/><bgColor indexed="64"/></patternFill></fill></fills>
    <borders count="2"><border/><border>${['left','right','top','bottom'].map(side =>
      `<${side} style="thin"><color rgb="FF99B5AE"/></${side}>`).join('')}<diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
      <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
      <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
    </cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  files['[Content_Types].xml'] = (`<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/styles.xml" ContentType="${mime}styles+xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/>` +
    names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${mime}worksheet+xml"/>`).join('') + '</Types>');
  files['_rels/.rels'] = (relationships(`<Relationship Id="r1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/>`));
  files['xl/workbook.xml'] = (`<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets>` +
    names.map((s, i) => `<sheet name="${xml(s)}" sheetId="${i+1}" r:id="r${i+1}"/>`).join('') + '</sheets></workbook>');
  files['xl/_rels/workbook.xml.rels'] = (relationships(`<Relationship Id="styles" Type="${rel}/styles" Target="styles.xml"/>` + names.map((_, i) =>
    `<Relationship Id="r${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')));
  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) zip.file(path, content);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 1 } });
}
