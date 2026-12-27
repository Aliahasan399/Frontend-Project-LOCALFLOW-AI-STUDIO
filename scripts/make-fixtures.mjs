/**
 * Generates the sample documents used by the QA suite, benchmarks and the
 * screenshots. Zero dependencies on purpose: the PDF is assembled by hand
 * (valid xref table) and the DOCX is a minimal store-method ZIP, so the script
 * runs anywhere Node runs and the outputs are reproducible.
 *
 * Usage: node scripts/make-fixtures.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '..', 'samples');
fs.mkdirSync(outDir, { recursive: true });

/* ------------------------------------------------------------------ content */

const REPORT_PARAGRAPHS = [
  'Quarterly Business Review — Q3 2026. This document summarises the performance of the company across revenue, retention, support operations and enterprise pipeline for the third quarter.',
  'Revenue grew 14 percent quarter over quarter, driven primarily by the mid-market segment. New bookings totalled 3.2 million dollars, of which 2.1 million came from expansions of existing accounts. The average contract value rose from 11,400 dollars to 12,900 dollars.',
  'Retention remained strong. Net revenue retention was 112 percent, and gross logo retention was 94 percent. Churn concentrated in the starter tier, where 31 accounts cancelled citing budget constraints rather than product issues.',
  'Support volume rose faster than headcount. Ticket volume increased 22 percent while the support team grew 6 percent. Median first-response time slipped from 3.1 hours to 4.4 hours, and two enterprise escalations breached the contractual response window.',
  'Two enterprise renewals slipped into the next period. Meridian Group moved its renewal decision to October and Northwind Systems requested a security review before committing. Both accounts remain active and no data has been offboarded.',
  'The engineering organisation shipped the scheduled items: the new export pipeline, the SSO hardening work and the migration to the new billing provider. Two planned items — the audit log API and the usage-based pricing engine — were deferred to Q4.',
  'Headcount ended the quarter at 148 people, up from 139. The open roles are four engineers, two support specialists and one enterprise account executive. Hiring plan for Q4 assumes no additional requisitions beyond the approved list.',
  'Risks. The support backlog is the largest operational risk going into Q4. The Meridian renewal is the largest revenue risk. A third risk is the pending migration of the analytics warehouse, which is now scheduled for November 15.',
  'Recommendations. Approve two contract support specialists for October, fast-track the audit log API because three enterprise deals depend on it, and hold the warehouse migration date only if the support backlog is cleared first.',
];

const REVISED_CHANGES = [
  [ 'Revenue grew 14 percent quarter over quarter', 'Revenue grew 16 percent quarter over quarter' ],
  [ 'Net revenue retention was 112 percent', 'Net revenue retention was 108 percent' ],
  [ 'Headcount ended the quarter at 148 people, up from 139.', 'Headcount ended the quarter at 152 people, up from 139.' ],
  [ 'scheduled for November 15', 'scheduled for November 1' ],
];

const MEETING_NOTES = `Weekly product sync — Monday 14:00, attended by Priya, Sam, Dana and Leo.

We discussed the launch checklist and the support backlog.

Decisions:
- We decided to keep the launch date at October 14.
- Dana agreed that the audit log API ships before the Meridian renewal.
- The team approved a budget for two contract support specialists.

Actions:
- Priya will write the release notes by Friday.
- Sam needs to follow up with Northwind Systems about the security review.
- Leo will prepare the warehouse migration plan for November 15.

Open questions:
- Who owns the usage-based pricing engine in Q4?
- Do we need a press release for the launch?`;

const SALES_CSV = `month,region,units,revenue
2026-07,north,412,48200
2026-07,south,287,31900
2026-07,east,355,40100
2026-08,north,438,51400
2026-08,south,301,33750
2026-08,east,349,39800
2026-09,north,470,55900
2026-09,south,322,36100
2026-09,east,361,41250`;

function revisedReport() {
  let text = REPORT_PARAGRAPHS.join('\n\n');
  for (const [from, to] of REVISED_CHANGES) {
    if (!text.includes(from)) throw new Error(`Revised-change anchor missing: ${from}`);
    text = text.replace(from, to);
  }
  return text;
}

/* ---------------------------------------------------------------------- PDF */

function pdfEscape(text) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Builds a valid multi-page PDF (Helvetica, US Letter) from an array of
 * paragraphs. The xref table offsets are computed from the assembled bytes.
 */
function buildPdf(paragraphs, { linesPerPage = 34 } = {}) {
  // Wrap paragraphs into display lines at ~92 characters.
  const lines = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.split(' ');
    let current = '';
    for (const word of words) {
      if ((current + ' ' + word).trim().length > 92) {
        lines.push(current.trim());
        current = word;
      } else {
        current = `${current} ${word}`;
      }
    }
    if (current.trim()) lines.push(current.trim());
    lines.push(''); // blank line between paragraphs
  }

  // A trailing blank line would spill onto an otherwise-empty final page.
  while (lines.length && lines[lines.length - 1] === '') lines.pop();

  const pages = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (!pages.length) pages.push([]);

  // Object layout: 1 catalog, 2 pages, 3 font, then per page: page + content.
  const objects = new Map(); // number -> body string (without "n 0 obj")
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objects.set(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');

  pages.forEach((pageLines, pageIndex) => {
    const pageNum = 4 + pageIndex * 2;
    const contentNum = pageNum + 1;
    let stream = 'BT\n/F1 10.5 Tf\n15 TL\n56 742 Td\n';
    for (const line of pageLines) {
      if (line === '') {
        stream += 'T*\n';
      } else {
        stream += `(${pdfEscape(line)}) Tj T*\n`;
      }
    }
    stream += 'ET\n';
    objects.set(
      pageNum,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNum} 0 R >>`,
    );
    objects.set(contentNum, `<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  });

  const numbers = [...objects.keys()].sort((a, b) => a - b);
  let pdf = '%PDF-1.4\n';
  const offsets = new Map();
  for (const num of numbers) {
    offsets.set(num, pdf.length);
    const body = objects.get(num);
    pdf += `${num} 0 obj\n${body}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${numbers.length + 1}\n0000000000 65535 f \n`;
  for (const num of numbers) {
    pdf += `${String(offsets.get(num)).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${numbers.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/* --------------------------------------------------------------------- DOCX */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Minimal store-method (uncompressed) ZIP writer — enough for a DOCX. */
function buildZip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names flag
    local.writeUInt16LE(0, 8); // method: store
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x2821, 12); // date: 2026-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x2821, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42);
    central.push(centralHeader, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...chunks, centralBuf, end]);
}

function xmlEscape(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildDocx(paragraphs) {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const body = paragraphs
    .map((p) => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(p)}</w:t></w:r></w:p>`)
    .join('');
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;

  return buildZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rels, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(document, 'utf8') },
  ]);
}

/* --------------------------------------------------------------------- main */

const reportText = REPORT_PARAGRAPHS.join('\n\n');

const written = [];
const write = (name, data) => {
  fs.writeFileSync(path.join(outDir, name), data);
  written.push(name);
};

write('quarterly-report.txt', `${reportText}\n`);
write('quarterly-report-revised.txt', `${revisedReport()}\n`);
write('meeting-notes.md', `${MEETING_NOTES}\n`);
write('sales.csv', `${SALES_CSV}\n`);
write('quarterly-report.pdf', buildPdf(REPORT_PARAGRAPHS, { linesPerPage: 20 }));
write('quarterly-report.docx', buildDocx(REPORT_PARAGRAPHS));
write('empty.txt', Buffer.alloc(0));
write('invalid.pdf', Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, ...Buffer.alloc(64, 0x30)])); // truncated, broken xref

for (const name of written) {
  const size = fs.statSync(path.join(outDir, name)).size;
  console.log(`wrote samples/${name} (${size} bytes)`);
}
console.log('DONE');