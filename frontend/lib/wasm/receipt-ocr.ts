/**
 * receipt-ocr.ts
 *
 * 100% client-side, lazy-loaded WebAssembly OCR powered by `tesseract.js`.
 * Never included in the initial app bundle — only dynamically imported when
 * the user scans a receipt photo or order screenshot.
 *
 * Includes lightweight Canvas preprocessing tuned for:
 *   - Thermal paper receipts (contrast stretch + grayscale)
 *   - Dark-mode app screenshots (auto-inversion to dark text on white)
 *   - High-resolution phone photos (downscaled to max 1800px for mobile speed)
 */

export interface OcrProgress {
  status: string;
  progress: number; // 0..1
}

export interface OcrResult {
  rawText: string;
  confidence: number; // 0..100
}

const MAX_DIMENSION = 1800;

async function preprocessReceiptImage(file: File | Blob): Promise<Blob | File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return file;
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = objectUrl!;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const totalPixels = width * height;

    // 1. Convert to grayscale and measure average luminance + range
    let sumLum = 0;
    let minLum = 255;
    let maxLum = 0;
    const lums = new Uint8Array(totalPixels);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      lums[p] = lum;
      sumLum += lum;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }

    const avgLum = sumLum / Math.max(1, totalPixels);
    // Dark-mode app screenshot? Invert so OCR sees dark text on light background
    const invert = avgLum < 115;
    const range = Math.max(1, maxLum - minLum);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      let v = lums[p];
      if (invert) v = 255 - v;
      // Gentle contrast stretch to sharpen faded thermal receipts
      const stretched = invert
        ? Math.max(0, Math.min(255, Math.round(((v - (255 - maxLum)) / range) * 255)))
        : Math.max(0, Math.min(255, Math.round(((v - minLum) / range) * 255)));
      // Boost mid-tone contrast slightly without harsh binarization
      const boosted = Math.max(0, Math.min(255, Math.round((stretched - 128) * 1.25 + 128)));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
      data[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);

    const processed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
    return processed || file;
  } catch {
    return file;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function formatOcrStatus(rawStatus: string): string {
  const s = rawStatus.toLowerCase();
  if (s.includes('loading tesseract core')) return 'Loading Wasm OCR engine…';
  if (s.includes('initializing tesseract')) return 'Initializing OCR engine…';
  if (s.includes('loading language')) return 'Downloading English OCR model…';
  if (s.includes('initializing api')) return 'Preparing image scanner…';
  if (s.includes('recognizing text')) return 'Scanning receipt text…';
  return rawStatus ? `${rawStatus.charAt(0).toUpperCase()}${rawStatus.slice(1)}…` : 'Scanning…';
}

export async function runReceiptOcrWasm(
  imageFile: File | Blob,
  onProgress?: (update: OcrProgress) => void,
): Promise<OcrResult> {
  onProgress?.({ status: 'Enhancing image for OCR…', progress: 0.05 });
  const prepared = await preprocessReceiptImage(imageFile);

  onProgress?.({ status: 'Loading Wasm OCR engine…', progress: 0.1 });
  const { createWorker } = await import('tesseract.js');

  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (!onProgress) return;
      const pct = typeof m.progress === 'number' ? m.progress : 0;
      const weighted = m.status === 'recognizing text' ? 0.35 + pct * 0.65 : 0.1 + pct * 0.25;
      onProgress({
        status: formatOcrStatus(m.status || ''),
        progress: Math.max(0.05, Math.min(1, weighted)),
      });
    },
  });

  try {
    const result = await worker.recognize(prepared);
    const rawText = (result?.data?.text || '').trim();
    const confidence = Math.round(result?.data?.confidence || 0);
    return { rawText, confidence };
  } finally {
    await worker.terminate();
  }
}
