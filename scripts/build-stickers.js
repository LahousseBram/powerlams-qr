// Builds the print files for the QR stickers from documents.json (see scripts/build-manifest.js):
// per group a PDF with one sticker per page at its real size, the ID list (Excel) and an explanation (PDF).
// Run with: node scripts/build-stickers.js  (writes to stickers/)
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'fs';
import { once } from 'events';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

// Same link as the QR codes on the site (app.js): the redirect page for the id.
const BASE_URL = process.env.QR_BASE_URL || 'https://powerlams-qr.vercel.app';
const OUT = 'stickers';
const MM = 72 / 25.4;
const CAP_HEIGHT = 0.72; // of Arial/Helvetica, in em

// Sticker sizes in mm: the text band "Keuringsbewijs" on top, the square QR field (width × width) below it.
const LARGE = { width: 100, height: 130, band: 30 };
const SMALL = { width: 50, height: 70, band: 20 };
const GROUPS = [
    {
        group: 'stroomgroep', name: 'Stroomgroepen', layout: LARGE,
        where: 'Elke stroomgroep heeft een eigen keuringsverslag. Onder "Keuringsbewijs" staat in kleine letters voor welke stroomgroep de sticker is: kleef hem op precies die stroomgroep.'
    },
    {
        group: 'verwarming', name: 'Verwarmingen', layout: LARGE,
        where: 'Voor de verwarmingstoestellen is er nog geen keuringsattest. Kleef 1 sticker op elk verwarmingstoestel en schrijf in de ID-lijst hieronder op welk toestel elk nummer hangt. Zodra een attest binnen is, wordt het aan dat nummer gekoppeld: de sticker blijft gewoon hangen.'
    },
    {
        group: 'lichtmast', name: 'Lichtmast', layout: LARGE,
        where: 'Kleef deze sticker op de lichtmast met ingebouwde generator.'
    },
    {
        group: 'verdeelkast', name: 'Verdeelkasten en paddenstoelen', layout: SMALL,
        where: 'Alle verdeelkasten en paddenstoelen staan in hetzelfde keuringsverslag (ET 386/2026/6/9/4). Het maakt dus niet uit welke sticker op welke kast komt.'
    },
    {
        group: 'reserve', name: 'Reserve', layout: LARGE,
        where: 'Reservestickers zonder keuringsdocument. Hou ze bij voor later en schrijf in de ID-lijst op welk toestel elk nummer komt. Het document wordt daarna aan dat nummer gekoppeld: de sticker blijft gewoon hangen.'
    }
];

// Arial is embedded when available (Windows), so the print shop gets exactly this font.
const FONTS = existsSync('C:/Windows/Fonts/arialbd.ttf')
    ? { bold: 'C:/Windows/Fonts/arialbd.ttf', regular: 'C:/Windows/Fonts/arial.ttf' }
    : { bold: 'Helvetica-Bold', regular: 'Helvetica' };

const cm = mm => String(mm / 10).replace('.', ',');
const sizeLabel = (height, width) => `${cm(height)} × ${cm(width)} cm`;
const qrUrl = entry => `${BASE_URL}/qr.html?id=${entry.id}`;

async function writePdf(path, title, options, draw) {
    const doc = new PDFDocument({ ...options, autoFirstPage: false, info: { Title: title, Author: 'Powerlams' } });
    doc.registerFont('bold', FONTS.bold);
    doc.registerFont('regular', FONTS.regular);
    const finished = once(doc.pipe(createWriteStream(path)), 'finish');
    draw(doc);
    doc.end();
    await finished;
}

// Largest font size (up to max) at which text fits in width.
function fitSize(doc, font, text, width, max) {
    doc.font(font, 10);
    return Math.min(max, 10 * width / doc.widthOfString(text));
}

function centeredText(doc, font, size, text, x, width, baseline) {
    doc.font(font, size).fillColor('black');
    doc.text(text, x + (width - doc.widthOfString(text)) / 2, baseline, { lineBreak: false, baseline: 'alphabetic' });
}

// Fills a size × size field with the QR code, keeping a white margin of QUIET modules inside the field.
function drawQR(doc, text, x, y, size) {
    const QUIET = 2;
    const { modules } = QRCode.create(text, { errorCorrectionLevel: 'H' });
    const cell = size / (modules.size + 2 * QUIET);
    for (let row = 0; row < modules.size; row++) {
        for (let col = 0; col < modules.size; col++) {
            if (!modules.get(row, col)) continue;
            // One rectangle per horizontal run of dark modules
            const start = col;
            while (col + 1 < modules.size && modules.get(row, col + 1)) col++;
            doc.rect(x + (QUIET + start) * cell, y + (QUIET + row) * cell, (col - start + 1) * cell, cell);
        }
    }
    doc.fill('black');
}

// "Keuringsbewijs" with the id (and on large stickers the device) in small print below it, then the QR code.
function drawSticker(doc, entry, layout, x = 0, y = 0, scale = 1) {
    const width = layout.width * MM * scale;
    const band = layout.band * MM * scale;
    const title = 'Keuringsbewijs';
    const detail = layout === LARGE ? `${entry.title} · ${entry.id}` : entry.id;
    const titleSize = fitSize(doc, 'bold', title, width * 0.8, Infinity);
    const detailSize = fitSize(doc, 'regular', detail, width * 0.92, (layout === LARGE ? 9 : 6.5) * scale);
    const gap = titleSize * CAP_HEIGHT * 0.45;
    const top = y + (band - (titleSize + detailSize) * CAP_HEIGHT - gap) / 2;
    centeredText(doc, 'bold', titleSize, title, x, width, top + titleSize * CAP_HEIGHT);
    centeredText(doc, 'regular', detailSize, detail, x, width, top + (titleSize + detailSize) * CAP_HEIGHT + gap);
    drawQR(doc, qrUrl(entry), x, y + band, width);
}

async function writeStickers(sheet) {
    const { name, layout, codes, file } = sheet;
    await writePdf(`${OUT}/${file}`, `Keuringsbewijs – ${name}`, { margin: 0 }, doc => {
        for (const entry of codes) {
            doc.addPage({ size: [layout.width * MM, layout.height * MM], margin: 0 });
            drawSticker(doc, entry, layout);
        }
    });
    console.log(`${OUT}/${file}: ${codes.length} stickers`);
}

async function writeIdList(sheets) {
    const workbook = new ExcelJS.Workbook();
    const header = row => {
        row.font = { bold: true };
        row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }; });
    };

    const sizes = workbook.addWorksheet('Stickers');
    sizes.columns = [{ width: 32 }, { width: 10 }, { width: 18 }, { width: 14 }, { width: 26 }, { width: 46 }];
    sizes.addRow(['Stickers Keuringsbewijs']).font = { bold: true, size: 14 };
    sizes.addRow(['Witte sticker met zwarte tekst en zwarte QR code. Bovenaan staat de tekst "Keuringsbewijs", daaronder de QR code.']);
    sizes.addRow(['Elke pagina in een stickerbestand is 1 sticker op ware grootte. De ID-lijst staat op het tabblad "ID-lijst".']);
    sizes.addRow([]);
    header(sizes.addRow(['Groep', 'Aantal', 'Sticker (H × B)', 'QR code', 'Tekst "Keuringsbewijs" (H × B)', 'Stickerbestand']));
    for (const { name, layout, codes, file } of sheets) {
        sizes.addRow([name, codes.length, sizeLabel(layout.height, layout.width), sizeLabel(layout.width, layout.width),
            sizeLabel(layout.band, layout.width), file]);
    }
    sizes.addRow(['Totaal', sheets.reduce((n, s) => n + s.codes.length, 0)]).font = { bold: true };

    const list = workbook.addWorksheet('ID-lijst', { views: [{ state: 'frozen', ySplit: 1 }] });
    list.columns = [
        { header: 'QR-ID', key: 'id', width: 24 },
        { header: 'Groep', key: 'group', width: 28 },
        { header: 'Toestel', key: 'title', width: 38 },
        { header: 'Keuringsdocument', key: 'document', width: 105 },
        { header: 'Sticker (H × B)', key: 'size', width: 15 },
        { header: 'Stickerbestand', key: 'file', width: 44 },
        { header: 'Link in de QR code', key: 'url', width: 58 },
        { header: 'Geplaatst op (toestel / locatie)', key: 'placed', width: 34 }
    ];
    header(list.getRow(1));
    list.autoFilter = { from: 'A1', to: 'H1' };
    for (const { name, layout, codes, file } of sheets) {
        for (const entry of codes) {
            list.addRow({
                id: entry.id,
                group: name,
                title: entry.title,
                document: entry.documentTitle || 'Nog te koppelen',
                size: sizeLabel(layout.height, layout.width),
                file,
                url: { text: qrUrl(entry), hyperlink: qrUrl(entry) }
            });
        }
    }

    await workbook.xlsx.writeFile(`${OUT}/ID-lijst Keuringsbewijs.xlsx`);
    console.log(`${OUT}/ID-lijst Keuringsbewijs.xlsx`);
}

// Draws a measurement line from (x1, y1) to (x2, y2) with end ticks and its label beside it.
function dimension(doc, x1, y1, x2, y2, label) {
    const vertical = x1 === x2;
    const tick = 3;
    doc.lineWidth(0.6).strokeColor('#444444');
    doc.moveTo(x1, y1).lineTo(x2, y2).stroke();
    for (const [x, y] of [[x1, y1], [x2, y2]]) {
        if (vertical) doc.moveTo(x - tick, y).lineTo(x + tick, y).stroke();
        else doc.moveTo(x, y - tick).lineTo(x, y + tick).stroke();
    }
    doc.font('regular', 8).fillColor('#444444');
    if (vertical) doc.text(label, x1 + 5, (y1 + y2) / 2 - 4, { lineBreak: false });
    else doc.text(label, (x1 + x2) / 2 - doc.widthOfString(label) / 2, y1 + 5, { lineBreak: false });
}

// Scaled-down sticker with its measurements; returns the height used.
function stickerPreview(doc, sheet, x, y, scale) {
    const { layout, codes } = sheet;
    const width = layout.width * MM * scale;
    const height = layout.height * MM * scale;
    const band = layout.band * MM * scale;
    drawSticker(doc, codes[0], layout, x, y, scale);
    doc.lineWidth(0.8).strokeColor('#9ca3af').rect(x, y, width, height).stroke();
    doc.lineWidth(0.5).dash(2, { space: 2 }).moveTo(x, y + band).lineTo(x + width, y + band).stroke().undash();
    dimension(doc, x + width + 8, y, x + width + 8, y + band, `${cm(layout.band)} cm`);
    dimension(doc, x + width + 8, y + band, x + width + 8, y + height, `${cm(layout.width)} cm`);
    dimension(doc, x, y + height + 8, x + width, y + height + 8, `${cm(layout.width)} cm`);
    return height + 22;
}

// Simple table: columns [{ label, width }], rows of cell texts or { section } for a bold group line.
function table(doc, columns, rows) {
    const left = doc.page.margins.left;
    const total = columns.reduce((sum, c) => sum + c.width, 0);
    const pad = 4;

    const drawRow = (cells, { font = 'regular', fill = null, onNewPage = true } = {}) => {
        doc.font(font, 8.5);
        const height = Math.max(...cells.map((text, i) =>
            doc.heightOfString(text, { width: (cells.length === 1 ? total : columns[i].width) - 2 * pad }))) + 2 * pad;
        if (doc.y + height > doc.page.height - doc.page.margins.bottom) {
            doc.addPage();
            if (onNewPage) drawRow(columns.map(c => c.label), { font: 'bold', fill: '#e5e7eb', onNewPage: false });
            doc.font(font, 8.5);
        }
        const y = doc.y;
        if (fill) doc.rect(left, y, total, height).fill(fill);
        doc.fillColor('black');
        let x = left;
        cells.forEach((text, i) => {
            const width = cells.length === 1 ? total : columns[i].width;
            doc.text(text, x + pad, y + pad, { width: width - 2 * pad });
            x += width;
        });
        doc.lineWidth(0.5).strokeColor('#d1d5db').moveTo(left, y + height).lineTo(left + total, y + height).stroke();
        doc.x = left;
        doc.y = y + height;
    };

    drawRow(columns.map(c => c.label), { font: 'bold', fill: '#e5e7eb', onNewPage: false });
    for (const row of rows) {
        if (row.section) drawRow([row.section], { font: 'bold', fill: '#f3f4f6' });
        else drawRow(row);
    }
    doc.moveDown();
}

async function writeExplanation(sheets) {
    const total = sheets.reduce((n, s) => n + s.codes.length, 0);
    const today = new Date().toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' });

    await writePdf(`${OUT}/Uitleg stickers Keuringsbewijs.pdf`, 'Stickers Keuringsbewijs – uitleg', { size: 'A4', margin: 50 }, doc => {
        const heading = text => doc.moveDown(0.6).font('bold', 13).fillColor('black').text(text).moveDown(0.3);
        const paragraph = text => doc.font('regular', 10).fillColor('black').text(text, { lineGap: 2 }).moveDown(0.4);
        doc.addPage();
        const left = doc.page.margins.left;
        const width = doc.page.width - left - doc.page.margins.right;

        doc.font('bold', 22).text('Stickers Keuringsbewijs');
        doc.font('regular', 10).fillColor('#6b7280').text(`Uitleg voor Tony · Powerlams · ${today}`).moveDown(0.8);
        paragraph(`Er zijn ${total} verschillende stickers met een QR code. Wie de QR code scant met een gsm, krijgt meteen het keuringsverslag van dat toestel te zien.`);

        heading('Zo ga je te werk');
        [
            `Laat de ${sheets.length} stickerbestanden uit de tabel hieronder drukken. Elke pagina is 1 sticker, al op de juiste maat.`,
            'Witte sticker, zwarte tekst en zwarte QR code. Druk je zelf af: kies 100 % (werkelijke grootte), niet "aanpassen aan pagina".',
            'Kleef elke sticker op het juiste toestel: zie "Waar komt welke sticker?" verderop.',
            'Scan elke sticker na het kleven met de camera van je gsm. Het keuringsverslag moet openen (behalve bij de verwarmingen en de reservestickers: daar is nog geen document gekoppeld).'
        ].forEach((step, i) => {
            const y = doc.y;
            doc.font('bold', 10).text(`${i + 1}.`, left, y, { lineBreak: false });
            doc.font('regular', 10).text(step, left + 16, y, { width: width - 16, lineGap: 2 }).moveDown(0.3);
            doc.x = left;
        });

        heading('Welke stickers?');
        table(doc, [
            { label: 'Stickerbestand', width: 192 },
            { label: 'Voor', width: 86 },
            { label: 'Aantal', width: 36 },
            { label: 'Sticker (H × B)', width: 68 },
            { label: 'QR code', width: 56 },
            { label: 'Tekst bovenaan', width: width - 438 }
        ], [
            ...sheets.map(({ name, layout, codes, file }) => [file, name, String(codes.length),
                sizeLabel(layout.height, layout.width), sizeLabel(layout.width, layout.width), sizeLabel(layout.band, layout.width)]),
            ['Totaal', '', String(total), '', '', '']
        ]);

        // Large and small sticker side by side, at the same scale
        const scale = 0.55;
        const large = sheets.find(s => s.layout === LARGE && s.codes.length);
        const small = sheets.find(s => s.layout === SMALL && s.codes.length);
        doc.font('bold', 10).text('Zo zien de stickers eruit (verkleind):').moveDown(0.5);
        const y = doc.y;
        const used = stickerPreview(doc, large, left, y, scale);
        stickerPreview(doc, small, left + LARGE.width * MM * scale + 70, y, scale);
        doc.font('regular', 8.5).fillColor('#444444')
            .text('Groot: stroomgroepen, verwarmingen, lichtmast en reserve', left, y + used, { lineBreak: false })
            .text('Klein: verdeelkasten en paddenstoelen', left + LARGE.width * MM * scale + 70, y + used, { lineBreak: false });
        doc.x = left;
        doc.y = y + used + 14;

        doc.addPage();
        heading('Waar komt welke sticker?');
        for (const { name, layout, codes, where } of sheets) {
            doc.font('bold', 10.5).fillColor('black')
                .text(`${name} · ${codes.length} ${codes.length === 1 ? 'sticker' : 'stickers'} · ${sizeLabel(layout.height, layout.width)}`);
            paragraph(where);
        }
        paragraph('Kleef de stickers op een propere, droge en vlakke plek, waar je er met een gsm makkelijk bij kan.');

        heading('ID-lijst');
        paragraph('Welk keuringsdocument hoort bij welke QR code. De volledige lijst, met alle stickers apart en de link in elke QR code, staat in "ID-lijst Keuringsbewijs.xlsx".');
        const rows = sheets.flatMap(({ name, layout, codes }) => {
            const section = { section: `${name} · ${codes.length} ${codes.length === 1 ? 'sticker' : 'stickers'} · ${sizeLabel(layout.height, layout.width)}` };
            const device = c => c.title.replace(/ \d+$/, '');
            const same = codes[0].documentTitle && codes.every(c => device(c) === device(codes[0]) && c.documentTitle === codes[0].documentTitle);
            if (codes.length > 1 && same) {
                return [section, [`${codes[0].id} t/m ${codes.at(-1).id}`, device(codes[0]), codes[0].documentTitle || '']];
            }
            return [section, ...codes.map(c => [c.id, c.title,
                c.documentTitle || 'Nog geen document gekoppeld.\nGeplaatst op: ______________________________'])];
        });
        table(doc, [
            { label: 'QR-ID', width: 120 },
            { label: 'Toestel', width: 150 },
            { label: 'Keuringsdocument', width: width - 270 }
        ], rows);
    });
    console.log(`${OUT}/Uitleg stickers Keuringsbewijs.pdf`);
}

const entries = JSON.parse(readFileSync('documents.json', 'utf-8'));
const sheets = GROUPS.map((group, i) => ({
    ...group,
    codes: entries.filter(entry => entry.group === group.group),
    file: `${i + 1}_${group.name.replaceAll(' ', '_')}_${cm(group.layout.height)}x${cm(group.layout.width)}cm.pdf`
})).filter(sheet => sheet.codes.length);

const ungrouped = entries.filter(entry => !GROUPS.some(group => group.group === entry.group));
if (ungrouped.length) console.warn(`No sticker size for (not printed): ${ungrouped.map(entry => entry.id).join(', ')}`);

mkdirSync(OUT, { recursive: true });
for (const sheet of sheets) await writeStickers(sheet);
await writeIdList(sheets);
await writeExplanation(sheets);
