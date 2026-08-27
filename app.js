// Config pdf.js worker CDN
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js';

// Global App State
let uploadedFile = null;
let originalPdfDoc = null;
let originalPdfBytes = null;
let selectedIndices = [];
let canvasCache = {}; // Cache for rendered PDF.js pages: { pageIndex: Canvas }

let currentPreset = '2x2';
let currentCols = 2;
let currentRows = 2;
let currentOrientation = 'portrait';
let currentOrder = 'horizontal';
let currentMargin = 15; // in points
let currentGap = 8;     // in points
let showBorder = true;
let pageRangeStr = 'Tất cả';

let activeSheetIndex = 0;
let zoomScale = 1.0;
let totalSheets = 0;

// DOM Elements
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const fileInfoContainer = document.getElementById('file-info-container');
const infoFileName = document.getElementById('info-file-name');
const infoFileSize = document.getElementById('info-file-size');
const infoFilePages = document.getElementById('info-file-pages');
const removeFileBtn = document.getElementById('remove-file-btn');

const settingsForm = document.getElementById('settings-form');
const orientationSelect = document.getElementById('orientation-select');
const orderSelect = document.getElementById('order-select');
const marginRange = document.getElementById('margin-range');
const marginVal = document.getElementById('margin-val');
const gapRange = document.getElementById('gap-range');
const gapVal = document.getElementById('gap-val');
const pageRangeInput = document.getElementById('page-range-input');
const borderToggle = document.getElementById('border-toggle');

const processBtn = document.getElementById('process-btn');
const progressContainer = document.getElementById('progress-container');
const progressStatus = document.getElementById('progress-status');
const progressPct = document.getElementById('progress-pct');
const progressFill = document.getElementById('progress-fill');

const emptyState = document.getElementById('empty-state');
const sheetsContainer = document.getElementById('sheets-container');
const simulatedA4Sheet = document.getElementById('simulated-a4-sheet');
const sheetCounter = document.getElementById('sheet-counter');

const zoomInBtn = document.getElementById('zoom-in-btn');
const zoomOutBtn = document.getElementById('zoom-out-btn');
const prevSheetBtn = document.getElementById('prev-sheet-btn');
const nextSheetBtn = document.getElementById('next-sheet-btn');

const toastNotification = document.getElementById('toast-notification');
const toastText = document.getElementById('toast-text');

// Initialize Preset Listeners
document.querySelectorAll('input[name="grid-preset"]').forEach(radio => {
  radio.addEventListener('change', (e) => {
    currentPreset = e.target.value;
    const [cols, rows] = currentPreset.split('x').map(Number);
    currentCols = cols;
    currentRows = rows;
    updateWorkspacePreview();
  });
});

// Setup drag and drop
['dragenter', 'dragover'].forEach(eventName => {
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  }, false);
});

['dragleave', 'drop'].forEach(eventName => {
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
  }, false);
});

dropzone.addEventListener('drop', (e) => {
  const dt = e.dataTransfer;
  const files = dt.files;
  if (files.length > 0) {
    handleFileSelect(files[0]);
  }
});

fileInput.addEventListener('change', (e) => {
  if (e.target.files.length > 0) {
    handleFileSelect(e.target.files[0]);
  }
});

removeFileBtn.addEventListener('click', (e) => {
  e.preventDefault();
  resetState();
});

// Control Options Listeners
orientationSelect.addEventListener('change', (e) => {
  currentOrientation = e.target.value;
  updateWorkspacePreview();
});

orderSelect.addEventListener('change', (e) => {
  currentOrder = e.target.value;
  updateWorkspacePreview();
});

marginRange.addEventListener('input', (e) => {
  currentMargin = parseInt(e.target.value, 10);
  marginVal.textContent = `${currentMargin}pt`;
  updateWorkspacePreview();
});

gapRange.addEventListener('input', (e) => {
  currentGap = parseInt(e.target.value, 10);
  gapVal.textContent = `${currentGap}pt`;
  updateWorkspacePreview();
});

borderToggle.addEventListener('change', (e) => {
  showBorder = e.target.checked;
  updateWorkspacePreview();
});

pageRangeInput.addEventListener('input', (e) => {
  pageRangeStr = e.target.value;
  if (originalPdfDoc) {
    selectedIndices = parsePageRange(pageRangeStr, originalPdfDoc.numPages);
    activeSheetIndex = 0;
    updateWorkspacePreview();
  }
});

// Zoom Controls
zoomInBtn.addEventListener('click', () => {
  zoomScale = Math.min(1.8, zoomScale + 0.15);
  sheetsContainer.style.transform = `scale(${zoomScale})`;
});

zoomOutBtn.addEventListener('click', () => {
  zoomScale = Math.max(0.4, zoomScale - 0.15);
  sheetsContainer.style.transform = `scale(${zoomScale})`;
});

// Navigation Controls
prevSheetBtn.addEventListener('click', () => {
  if (activeSheetIndex > 0) {
    activeSheetIndex--;
    updateWorkspacePreview();
  }
});

nextSheetBtn.addEventListener('click', () => {
  if (activeSheetIndex < totalSheets - 1) {
    activeSheetIndex++;
    updateWorkspacePreview();
  }
});

processBtn.addEventListener('click', generateOutputPDF);

// Main File Uploader Handler
async function handleFileSelect(file) {
  if (file.type !== 'application/pdf') {
    showToast('Vui lòng chọn tệp tin PDF hợp lệ.', 'error');
    return;
  }

  uploadedFile = file;
  canvasCache = {}; // Reset render cache
  
  // Show Loading Spinner or Toast
  showToast('Đang tải file và phân tích...', 'info');
  
  try {
    // Store as Uint8Array so .slice() always produces a fresh independent copy
    // (ArrayBuffer gets permanently detached when transferred to PDF.js web worker)
    originalPdfBytes = new Uint8Array(await file.arrayBuffer());
    
    // Load document using pdfjs — pass a copy so the worker doesn't detach our master copy
    const loadingTask = pdfjsLib.getDocument({ data: originalPdfBytes.slice(0) });
    originalPdfDoc = await loadingTask.promise;
    
    // Set UI Details
    infoFileName.textContent = file.name;
    infoFileSize.textContent = formatBytes(file.size);
    infoFilePages.textContent = `${originalPdfDoc.numPages} trang`;
    
    fileInfoContainer.style.display = 'flex';
    dropzone.style.display = 'none';
    processBtn.disabled = false;
    
    // Parse page range
    selectedIndices = parsePageRange(pageRangeStr, originalPdfDoc.numPages);
    activeSheetIndex = 0;
    
    // Hide empty state and show preview
    emptyState.style.display = 'none';
    sheetsContainer.style.display = 'flex';
    
    showToast('Tải tài liệu PDF thành công!', 'success');
    updateWorkspacePreview();
  } catch (error) {
    console.error(error);
    showToast('Lỗi khi đọc file PDF: ' + error.message, 'error');
    resetState();
  }
}

// Reset state
function resetState() {
  uploadedFile = null;
  originalPdfDoc = null;
  originalPdfBytes = null;
  selectedIndices = [];
  canvasCache = {};
  
  fileInput.value = '';
  fileInfoContainer.style.display = 'none';
  dropzone.style.display = 'block';
  processBtn.disabled = true;
  
  // Reset preview grid
  emptyState.style.display = 'flex';
  sheetsContainer.style.display = 'none';
  simulatedA4Sheet.innerHTML = '';
  sheetCounter.textContent = 'Trang 0 / 0';
  activeSheetIndex = 0;
  totalSheets = 0;
  
  progressContainer.style.display = 'none';
}

// Render dynamic preview
async function updateWorkspacePreview() {
  simulatedA4Sheet.innerHTML = '';
  
  // Apply visual layout classes
  if (currentOrientation === 'landscape') {
    simulatedA4Sheet.classList.add('landscape');
  } else {
    simulatedA4Sheet.classList.remove('landscape');
  }
  
  simulatedA4Sheet.style.gridTemplateColumns = `repeat(${currentCols}, 1fr)`;
  simulatedA4Sheet.style.gridTemplateRows = `repeat(${currentRows}, 1fr)`;
  
  // Calculate responsive preview layout padding and gap matching point values
  const baseWidth = currentOrientation === 'portrait' ? 595.28 : 841.89;
  const previewWidth = currentOrientation === 'portrait' ? 320 : 495;
  const scaleFactor = previewWidth / baseWidth;
  
  simulatedA4Sheet.style.padding = `${currentMargin * scaleFactor}px`;
  simulatedA4Sheet.style.gap = `${currentGap * scaleFactor}px`;
  
  const N = currentCols * currentRows;
  
  if (!uploadedFile) {
    // Show placeholder static mock grid
    sheetCounter.textContent = `Xem mẫu (Lưới ${currentCols}x${currentRows})`;
    
    for (let k = 0; k < N; k++) {
      const cell = document.createElement('div');
      cell.className = 'sheet-grid-cell';
      if (showBorder) cell.classList.add('has-border');
      
      const col = k % currentCols;
      const row = Math.floor(k / currentCols);
      
      let pageOffset;
      if (currentOrder === 'horizontal') {
        pageOffset = k;
      } else {
        pageOffset = col * currentRows + row;
      }
      
      const placeholderNum = pageOffset + 1;
      
      const numLabel = document.createElement('div');
      numLabel.className = 'placeholder-page-num';
      numLabel.innerHTML = `${placeholderNum}<span>Trang mẫu</span>`;
      
      cell.appendChild(numLabel);
      simulatedA4Sheet.appendChild(cell);
    }
    return;
  }
  
  // If file uploaded:
  totalSheets = Math.ceil(selectedIndices.length / N);
  if (totalSheets === 0) {
    sheetCounter.textContent = 'Trang 0 / 0';
    return;
  }
  
  // Enforce boundary check
  if (activeSheetIndex >= totalSheets) {
    activeSheetIndex = totalSheets - 1;
  }
  if (activeSheetIndex < 0) {
    activeSheetIndex = 0;
  }
  
  sheetCounter.textContent = `Trang ${activeSheetIndex + 1} / ${totalSheets}`;
  
  // Populate the active sheet cells
  for (let k = 0; k < N; k++) {
    const cell = document.createElement('div');
    cell.className = 'sheet-grid-cell';
    if (showBorder) cell.classList.add('has-border');
    
    const col = k % currentCols;
    const row = Math.floor(k / currentCols);
    
    let pageOffset;
    if (currentOrder === 'horizontal') {
      pageOffset = k;
    } else {
      pageOffset = col * currentRows + row;
    }
    
    const pageIndexInArray = activeSheetIndex * N + pageOffset;
    
    if (pageIndexInArray < selectedIndices.length) {
      const srcPageIndex = selectedIndices[pageIndexInArray];
      
      // Loading state
      cell.innerHTML = `
        <div style="color: var(--text-muted); font-size: 0.75rem; text-align:center;">
          <svg class="spinner" viewBox="0 0 50 50" style="width: 24px; height: 24px; margin: 0 auto 0.5rem; display:block; color: var(--primary);">
            <circle class="path" cx="25" cy="25" r="20" fill="none" stroke-width="5"></circle>
          </svg>
          Trang ${srcPageIndex + 1}
        </div>
      `;
      
      // Append cell first, then load the canvas async
      simulatedA4Sheet.appendChild(cell);
      
      // Execute off-screen canvas fetch
      loadPageThumbnail(srcPageIndex).then(canvas => {
        if (!cell.parentNode) return; // Cell was removed in the meantime
        cell.innerHTML = '';
        
        const wrapper = document.createElement('div');
        wrapper.className = 'cell-content-wrapper';
        
        // Clone canvas from cache so we can render it multiple times if needed
        const clone = document.createElement('canvas');
        clone.width = canvas.width;
        clone.height = canvas.height;
        const ctx = clone.getContext('2d');
        ctx.drawImage(canvas, 0, 0);
        
        wrapper.appendChild(clone);
        cell.appendChild(wrapper);
      }).catch(err => {
        cell.innerHTML = `<span style="font-size:0.75rem; color:#ef4444;">Lỗi: ${srcPageIndex + 1}</span>`;
      });
      
    } else {
      // Empty slot cell
      const emptyIndicator = document.createElement('div');
      emptyIndicator.className = 'empty-cell-placeholder';
      emptyIndicator.textContent = 'Trống';
      cell.appendChild(emptyIndicator);
      simulatedA4Sheet.appendChild(cell);
    }
  }
}

// Get Page thumbnail canvas using cache
async function loadPageThumbnail(pageIndex) {
  if (canvasCache[pageIndex]) {
    return canvasCache[pageIndex];
  }
  
  const page = await originalPdfDoc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 0.6 }); // Fast scale rendering
  
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const context = canvas.getContext('2d');
  
  const renderContext = {
    canvasContext: context,
    viewport: viewport
  };
  
  await page.render(renderContext).promise;
  canvasCache[pageIndex] = canvas;
  return canvas;
}

// Generate PDF using pdf-lib
async function generateOutputPDF() {
  if (!originalPdfBytes || !uploadedFile) return;
  
  // UI setup
  processBtn.disabled = true;
  progressContainer.style.display = 'block';
  updateProgress(5, 'Đang phân tích cấu trúc file nguồn...');
  
  try {
    const { PDFDocument, rgb } = PDFLib;
    
    // Create output document
    const outputDoc = await PDFDocument.create();
    // Pass a fresh Uint8Array copy so pdf-lib cannot detach our master buffer
    const sourceDoc = await PDFDocument.load(originalPdfBytes.slice(0));
    
    const N = currentCols * currentRows;
    const numSheets = Math.ceil(selectedIndices.length / N);
    
    const baseWidth = currentOrientation === 'portrait' ? 595.28 : 841.89;
    const baseHeight = currentOrientation === 'portrait' ? 841.89 : 595.28;
    
    for (let s = 0; s < numSheets; s++) {
      const pct = Math.round(10 + (s / numSheets) * 80);
      updateProgress(pct, `Đang xử lý trang kết quả ${s + 1} trên tổng số ${numSheets} trang...`);
      
      // Add sheet A4
      const newPage = outputDoc.addPage([baseWidth, baseHeight]);
      
      // Calculate available bounds
      const usableWidth = baseWidth - 2 * currentMargin;
      const usableHeight = baseHeight - 2 * currentMargin;
      const cellWidth = (usableWidth - (currentCols - 1) * currentGap) / currentCols;
      const cellHeight = (usableHeight - (currentRows - 1) * currentGap) / currentRows;
      
      for (let k = 0; k < N; k++) {
        const col = k % currentCols;
        const row = Math.floor(k / currentCols);
        
        let pageOffset;
        if (currentOrder === 'horizontal') {
          pageOffset = k;
        } else {
          pageOffset = col * currentRows + row;
        }
        
        const pageIdxInArray = s * N + pageOffset;
        if (pageIdxInArray < selectedIndices.length) {
          const srcPageIndex = selectedIndices[pageIdxInArray];
          const srcPage = sourceDoc.getPages()[srcPageIndex];
          
          // Embed the original page
          const embeddedPage = await outputDoc.embedPage(srcPage);
          
          // Math coordinates
          const x = currentMargin + col * (cellWidth + currentGap);
          const rowTop = baseHeight - currentMargin - row * (cellHeight + currentGap);
          const y = rowTop - cellHeight;
          
          // Scaling calculation maintaining original page aspect ratio inside the cell bounds
          const srcWidth = srcPage.getWidth();
          const srcHeight = srcPage.getHeight();
          const srcRatio = srcWidth / srcHeight;
          const cellRatio = cellWidth / cellHeight;
          
          let drawWidth, drawHeight;
          let offsetX = 0;
          let offsetY = 0;
          
          if (srcRatio > cellRatio) {
            // Source page is wider than cell bounds
            drawWidth = cellWidth;
            drawHeight = cellWidth / srcRatio;
            offsetY = (cellHeight - drawHeight) / 2;
          } else {
            // Source page is taller than cell bounds
            drawHeight = cellHeight;
            drawWidth = cellHeight * srcRatio;
            offsetX = (cellWidth - drawWidth) / 2;
          }
          
          const drawX = x + offsetX;
          const drawY = y + offsetY;
          
          // Draw the page XObject onto the sheet
          newPage.drawPage(embeddedPage, {
            x: drawX,
            y: drawY,
            width: drawWidth,
            height: drawHeight,
          });
          
          // Draw thin outline if selected
          if (showBorder) {
            newPage.drawRectangle({
              x: drawX,
              y: drawY,
              width: drawWidth,
              height: drawHeight,
              borderColor: rgb(0.7, 0.7, 0.7),
              borderWidth: 0.5,
            });
          }
        }
      }
    }
    
    updateProgress(92, 'Đang mã hóa và đóng gói tệp tin PDF...');
    const pdfBytes = await outputDoc.save();
    
    // Download File Blob
    updateProgress(98, 'Đang chuẩn bị lưu file...');
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    
    const originalBaseName = uploadedFile.name.replace(/\.[^/.]+$/, "");
    link.download = `${originalBaseName}_${currentPreset}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    updateProgress(100, 'Hoàn thành ghép trang!');
    showToast('Tạo file thành công! Trình tải đã bắt đầu.', 'success');
    
    // Hide progress bar slowly
    setTimeout(() => {
      progressContainer.style.display = 'none';
      processBtn.disabled = false;
    }, 3000);
    
  } catch (error) {
    console.error(error);
    showToast('Lỗi khi ghép trang PDF: ' + error.message, 'error');
    progressContainer.style.display = 'none';
    processBtn.disabled = false;
  }
}

// Progress bar updater helper
function updateProgress(pct, statusText) {
  progressFill.style.width = `${pct}%`;
  progressPct.textContent = `${pct}%`;
  progressStatus.textContent = statusText;
}

// Page Range Parser
function parsePageRange(rangeStr, maxPages) {
  if (!rangeStr || rangeStr.trim() === '' || rangeStr.trim().toLowerCase() === 'tất cả' || rangeStr.trim().toLowerCase() === 'all') {
    return Array.from({ length: maxPages }, (_, i) => i);
  }
  
  const indices = [];
  const parts = rangeStr.split(',');
  
  for (let part of parts) {
    part = part.trim();
    if (part === '') continue;
    
    if (part.includes('-')) {
      const bounds = part.split('-');
      if (bounds.length === 2) {
        const start = parseInt(bounds[0], 10);
        const end = parseInt(bounds[1], 10);
        if (!isNaN(start) && !isNaN(end)) {
          const s = Math.max(1, Math.min(start, maxPages));
          const e = Math.max(1, Math.min(end, maxPages));
          const min = Math.min(s, e);
          const max = Math.max(s, e);
          for (let i = min; i <= max; i++) {
            indices.push(i - 1);
          }
        }
      }
    } else {
      const idx = parseInt(part, 10);
      if (!isNaN(idx)) {
        if (idx >= 1 && idx <= maxPages) {
          indices.push(idx - 1);
        }
      }
    }
  }
  
  if (indices.length === 0) {
    return Array.from({ length: maxPages }, (_, i) => i);
  }
  
  // Deduplicate and sort to ensure page logical flow order
  return [...new Set(indices)].sort((a, b) => a - b);
}

// Show feedback toasts
function showToast(message, type = 'info') {
  toastText.textContent = message;
  toastNotification.className = `toast-msg show toast-${type}`;
  
  setTimeout(() => {
    toastNotification.classList.remove('show');
  }, 4000);
}

// Format file size
function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

// Trigger initial preview loading state
updateWorkspacePreview();

// Autoload demo/test PDF if query parameter is present (useful for testing)
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.has('demo') || urlParams.has('test')) {
  const testFileUrl = urlParams.get('demo') || 'test_6pages.pdf';
  autoloadTestPdf(testFileUrl);
}

async function autoloadTestPdf(url) {
  showToast('Đang tự động nạp tệp PDF mẫu để kiểm thử...', 'info');
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Không thể tải tệp mẫu');
    const blob = await response.blob();
    const file = new File([blob], url.split('/').pop(), { type: 'application/pdf' });
    await handleFileSelect(file);
  } catch (error) {
    console.error('Autoload error:', error);
    showToast('Không thể nạp tệp mẫu tự động: ' + error.message, 'error');
  }
}
