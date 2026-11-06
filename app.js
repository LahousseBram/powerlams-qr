// QR Code Manager Application
const SECURITY_CODE = "admin123"; // Change this to your desired security code
let qrCodes = [];

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
    loadQRCodes();
    setupEventListeners();
});

// Load QR codes from API
async function loadQRCodes() {
    try {
        const response = await fetch('/api/qr-codes');
        if (response.ok) {
            qrCodes = await response.json();
        } else {
            console.error('Failed to load QR codes');
        }
    } catch (error) {
        console.error('Error loading QR codes:', error);
    }
    await mergeDocumentManifest();
    renderQRGrid();
}

// Add QR codes for documents listed in documents.json (built by scripts/build-manifest.js).
// Entries already saved in the API win, matched by id. Saved manifest entries (the ones with a group)
// that are no longer in the manifest were removed on purpose, so they are dropped here.
async function mergeDocumentManifest() {
    try {
        const response = await fetch('/documents.json');
        if (!response.ok) return;
        const manifest = await response.json();
        const manifestIds = new Set(manifest.map(entry => entry.id));
        qrCodes = qrCodes.filter(qr => !qr.group || manifestIds.has(qr.id));
        const known = new Set(qrCodes.map(qr => qr.id));
        qrCodes.push(...manifest.filter(entry => !known.has(entry.id)));
    } catch (error) {
        console.error('Error loading document manifest:', error);
    }
}

// Save QR codes to API
async function saveQRCodes(securityCode = SECURITY_CODE) {
    try {
        const response = await fetch('/api/qr-codes', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ qrCodes, securityCode })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Failed to save');
        }

        return true;
    } catch (error) {
        console.error('Error saving QR codes:', error);
        alert('Failed to save QR codes: ' + error.message);
        return false;
    }
}

// Generate random ID
function generateRandomId() {
    return 'QR-' + Math.random().toString(36).substr(2, 9).toUpperCase();
}

// Add new QR code
async function addQRCode() {
    const newQR = {
        id: generateRandomId(),
        title: '',
        documentUrl: null,
        documentType: null,
        createdAt: new Date().toISOString()
    };
    qrCodes.push(newQR);
    await saveQRCodes();
    renderQRGrid();
}

// Remove QR code
async function removeQRCode(id) {
    if (confirm('Are you sure you want to delete this QR code?')) {
        qrCodes = qrCodes.filter(qr => qr.id !== id);
        await saveQRCodes();
        renderQRGrid();
    }
}

// Render QR code grid
function renderQRGrid() {
    const grid = document.getElementById('qrGrid');
    grid.innerHTML = '';

    if (qrCodes.length === 0) {
        grid.innerHTML = '<p style="color: white; text-align: center; width: 100%; font-size: 18px;">No QR codes yet. Click "Add QR Code" to get started!</p>';
        return;
    }

    qrCodes.forEach(qr => {
        const card = createQRCard(qr);
        grid.appendChild(card);
    });
}

// Create QR code card
function createQRCard(qr) {
    const card = document.createElement('div');
    card.className = 'qr-card';

    // QR Code container
    const qrContainer = document.createElement('div');
    qrContainer.className = 'qr-code-container';

    // Generate QR code with link to redirect page
    const qrUrl = `${window.location.origin}/qr.html?id=${qr.id}`;
    new QRCode(qrContainer, {
        text: qrUrl,
        width: 200,
        height: 200,
        colorDark: '#000000',
        colorLight: '#FFFFFF',
        correctLevel: QRCode.CorrectLevel.H
    });

    // QR Info
    const info = document.createElement('div');
    info.className = 'qr-info';

    const nameLabel = document.createElement('div');
    nameLabel.className = 'qr-name';
    nameLabel.textContent = qr.title || `ID: ${qr.id}`;

    const docLabel = document.createElement('div');
    docLabel.className = 'qr-document';
    docLabel.textContent = qr.documentUrl ? `Document: ${qr.documentUrl.substring(0, 30)}...` : 'No document linked';

    info.appendChild(nameLabel);
    info.appendChild(docLabel);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'qr-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'btn btn-edit';
    editBtn.textContent = 'Edit';
    editBtn.onclick = () => openEditModal(qr.id);

    const printBtn = document.createElement('button');
    printBtn.className = 'btn btn-print';
    printBtn.textContent = 'Print';
    printBtn.onclick = () => printQRCode(qr.id);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-danger';
    deleteBtn.textContent = 'Delete';
    deleteBtn.onclick = () => removeQRCode(qr.id);

    actions.appendChild(editBtn);
    actions.appendChild(printBtn);
    actions.appendChild(deleteBtn);

    card.appendChild(qrContainer);
    card.appendChild(info);
    card.appendChild(actions);

    return card;
}

// Open edit modal
function openEditModal(id) {
    const qr = qrCodes.find(q => q.id === id);
    if (!qr) return;

    document.getElementById('qrId').value = qr.id;
    document.getElementById('qrTitle').value = qr.title || '';
    document.getElementById('documentUrl').value = qr.documentUrl || '';
    document.getElementById('documentFile').value = '';
    document.getElementById('securityCode').value = '';

    // Clear preview
    const preview = document.getElementById('documentPreview');
    preview.innerHTML = '';
    preview.classList.remove('active');

    // Show existing document preview if available
    if (qr.documentUrl) {
        showDocumentPreview(qr.documentUrl, qr.documentType);
    }

    const modal = document.getElementById('editModal');
    modal.style.display = 'block';
}

// Close edit modal
function closeEditModal() {
    const modal = document.getElementById('editModal');
    modal.style.display = 'none';

    // Clear preview
    const preview = document.getElementById('documentPreview');
    preview.innerHTML = '';
    preview.classList.remove('active');
}

// Show document preview
function showDocumentPreview(url, type) {
    const preview = document.getElementById('documentPreview');
    preview.classList.add('active');

    if (type && type.startsWith('image/')) {
        preview.innerHTML = `
            <div class="preview-label">Image Preview</div>
            <img src="${url}" alt="Document preview">
        `;
    } else if (type === 'application/pdf') {
        preview.innerHTML = `
            <div class="preview-label">PDF Preview</div>
            <iframe src="${url}"></iframe>
        `;
    } else if (type === 'url') {
        preview.innerHTML = `
            <div class="preview-label">External URL: ${url}</div>
        `;
    } else {
        preview.innerHTML = `
            <div class="preview-label">Document: ${url.substring(0, 50)}...</div>
        `;
    }
}

// Handle edit form submission
async function handleEditSubmit(e) {
    e.preventDefault();

    const qrId = document.getElementById('qrId').value;
    const qrTitle = document.getElementById('qrTitle').value;
    const documentUrl = document.getElementById('documentUrl').value;
    const documentFile = document.getElementById('documentFile').files[0];
    const securityCode = document.getElementById('securityCode').value;

    // Validate security code
    if (securityCode !== SECURITY_CODE) {
        alert('Invalid security code!');
        return;
    }

    const qr = qrCodes.find(q => q.id === qrId);
    if (!qr) return;

    // Update title
    qr.title = qrTitle;

    // Handle file upload (convert to base64 for storage)
    if (documentFile) {
        const reader = new FileReader();
        reader.onload = async function(event) {
            qr.documentUrl = event.target.result;
            qr.documentType = documentFile.type;
            const success = await saveQRCodes(securityCode);
            if (success) {
                renderQRGrid();
                closeEditModal();
                alert('QR code updated successfully!');
            }
        };
        reader.readAsDataURL(documentFile);
    } else if (documentUrl) {
        qr.documentUrl = documentUrl;
        qr.documentType = 'url';
        const success = await saveQRCodes(securityCode);
        if (success) {
            renderQRGrid();
            closeEditModal();
            alert('QR code updated successfully!');
        }
    } else {
        // Just save title without document
        const success = await saveQRCodes(securityCode);
        if (success) {
            renderQRGrid();
            closeEditModal();
            alert('QR code updated successfully!');
        }
    }
}

// Sticker sizes in mm (same as scripts/build-stickers.js): the title band on top, the square QR field
// (width × width) below it, with a white margin of `margin` mm around the QR code inside that field.
const LARGE_STICKER = { width: 100, band: 30, margin: 7.5 };
const SMALL_STICKER = { width: 50, band: 20, margin: 5 };
const STICKER_FORMATS = {
    stroomgroep: LARGE_STICKER,
    verwarming: LARGE_STICKER,
    lichtmast: LARGE_STICKER,
    verdeelkast: SMALL_STICKER,
    reserve: LARGE_STICKER
};
const STICKER_TITLE = 'Keuringsbewijs';

// Print QR code as a sticker: one page at the real sticker size
function printQRCode(id) {
    const qr = qrCodes.find(q => q.id === id);
    if (!qr) return;

    // Open print page in new window
    const printWindow = window.open('', '_blank', 'width=800,height=600');

    const qrUrl = `${window.location.origin}/qr.html?id=${qr.id}`;
    const { width, band, margin } = STICKER_FORMATS[qr.group] || LARGE_STICKER;
    const height = band + width;

    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>${STICKER_TITLE} ${qr.id}</title>
            <style>
                * {
                    margin: 0;
                    padding: 0;
                    box-sizing: border-box;
                }

                @page {
                    size: ${width}mm ${height}mm;
                    margin: 0;
                }

                body {
                    background: white;
                }

                .sticker {
                    width: ${width}mm;
                    height: ${height}mm;
                    overflow: hidden;
                    background: white;
                }

                .title {
                    height: ${band}mm;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-family: Arial, Helvetica, sans-serif;
                    font-size: ${width * 0.11}mm;
                    font-weight: 700;
                    color: #000;
                    white-space: nowrap;
                }

                .qr-field {
                    width: ${width}mm;
                    height: ${width}mm;
                    padding: ${margin}mm;
                }

                #qrcode,
                #qrcode canvas,
                #qrcode img {
                    display: block;
                    width: 100%;
                    height: 100%;
                }

                @media screen {
                    body {
                        background: #e5e7eb;
                        padding: 20px;
                    }

                    .sticker {
                        margin: 0 auto;
                        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
                    }
                }

                @media print {
                    html,
                    body {
                        overflow: hidden;
                    }
                }
            </style>
        </head>
        <body>
            <div class="sticker">
                <h1 class="title">${STICKER_TITLE}</h1>
                <div class="qr-field">
                    <div id="qrcode"></div>
                </div>
            </div>
            <script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
            <script>
                // Rendered large and scaled down by CSS, so the code stays sharp at print resolution
                new QRCode(document.getElementById("qrcode"), {
                    text: "${qrUrl}",
                    width: 1600,
                    height: 1600,
                    colorDark: "#000000",
                    colorLight: "#ffffff",
                    correctLevel: QRCode.CorrectLevel.H
                });

                // Auto print after QR code is generated
                setTimeout(() => {
                    window.print();
                }, 500);
            </script>
        </body>
        </html>
    `);

    printWindow.document.close();
}

// Setup event listeners
function setupEventListeners() {
    document.getElementById('addQRBtn').addEventListener('click', addQRCode);
    document.getElementById('editForm').addEventListener('submit', handleEditSubmit);
    document.getElementById('cancelBtn').addEventListener('click', closeEditModal);

    // File input change listener for preview
    document.getElementById('documentFile').addEventListener('change', function(e) {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = function(event) {
                showDocumentPreview(event.target.result, file.type);
            };
            reader.readAsDataURL(file);
        }
    });

    const modal = document.getElementById('editModal');
    const closeBtn = document.querySelector('.close');

    closeBtn.addEventListener('click', closeEditModal);

    window.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeEditModal();
        }
    });
}
