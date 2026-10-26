// Builds documents.json (the QR manifest) from scripts/qr-codes.json and the PDFs in documents/.
// Run with: node scripts/build-manifest.js
//
// scripts/qr-codes.json lists the QR codes per group. "file" is a PDF filename under documents/,
// or null while the document is not there yet: fill it in and rerun to link it.
// PDFs that no QR code refers to still get one QR code each.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { join, basename, extname, sep } from 'path';

const ROOT = 'documents';
// Descriptive titles per filename (scripts/titles.json); falls back to the filename.
const titles = JSON.parse(readFileSync('scripts/titles.json', 'utf-8'));
const groups = JSON.parse(readFileSync('scripts/qr-codes.json', 'utf-8'));

function findPdfs(dir) {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return findPdfs(path);
        return extname(name).toLowerCase() === '.pdf' ? [path] : [];
    });
}

const pdfs = new Map(findPdfs(ROOT).sort().map(path => [basename(path), path]));

function documentFields(file) {
    if (!file) return { documentTitle: null, documentUrl: null, documentType: null, createdAt: null };
    const path = pdfs.get(file);
    if (!path) throw new Error(`${file} (scripts/qr-codes.json) not found under ${ROOT}/`);
    return {
        documentTitle: titles[file] || file,
        documentUrl: '/' + path.split(sep).join('/').split('/').map(encodeURIComponent).join('/'),
        documentType: 'application/pdf',
        createdAt: statSync(path).mtime.toISOString()
    };
}

const listed = Object.entries(groups).flatMap(([group, codes]) =>
    codes.map(({ id, label, file }) => ({ id, title: label, group, ...documentFields(file) })));

const linkedFiles = new Set(Object.values(groups).flat().map(code => code.file));
const unlisted = [...pdfs.keys()].filter(file => !linkedFiles.has(file)).map(file => ({
    id: 'QR-' + basename(file, extname(file)).replace(/\W+/g, '-').toUpperCase(),
    title: titles[file] || file,
    group: null,
    ...documentFields(file)
}));

const entries = [...listed, ...unlisted];
const ids = entries.map(entry => entry.id);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
if (duplicates.length) throw new Error(`Duplicate QR ids: ${[...new Set(duplicates)].join(', ')}`);

writeFileSync('documents.json', JSON.stringify(entries, null, 2) + '\n');
console.log(`Wrote documents.json with ${entries.length} entries`);
