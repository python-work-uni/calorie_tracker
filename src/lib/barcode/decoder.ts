// Cross-browser barcode decoder wrapper (P3-T7, AC-12; U4).
// Always uses the barcode-detector WASM ponyfill (backed by zxing-wasm),
// never the Firefox-missing native BarcodeDetector implementation.

import { BarcodeDetector } from "barcode-detector/ponyfill";

const SUPPORTED_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "itf",
  "qr_code",
] as const;

let detector: InstanceType<typeof BarcodeDetector> | null = null;

function getDetector(): InstanceType<typeof BarcodeDetector> {
  if (!detector) {
    detector = new BarcodeDetector({
      formats: [...SUPPORTED_FORMATS],
    });
  }
  return detector;
}

export async function detectBarcodesFromImage(
  source: Blob | ImageBitmap | HTMLCanvasElement | HTMLImageElement | HTMLVideoElement,
): Promise<string[]> {
  const found = await getDetector().detect(source);
  const values: string[] = [];
  for (const result of found) {
    const raw = typeof result.rawValue === "string" ? result.rawValue.trim() : "";
    if (raw && !values.includes(raw)) values.push(raw);
  }
  return values;
}

export async function detectFirstBarcodeFromImage(
  source: Blob | ImageBitmap | HTMLCanvasElement | HTMLImageElement | HTMLVideoElement,
): Promise<string | null> {
  const values = await detectBarcodesFromImage(source);
  return values[0] ?? null;
}
