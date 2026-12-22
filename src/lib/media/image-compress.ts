// Client-side photo resizing/compression budget helpers (P3-T2, U5).
// Pure budget math is safe to import from Node tests; browser globals are
// only touched inside preparePhotoUploads().

export const PHOTO_MAX_COUNT = 4;
export const PHOTO_MAX_LONG_EDGE = 1600;
export const PHOTO_MAX_BYTES = 1_048_576;
export const PHOTO_MAX_TOTAL_BYTES = 3_670_016;
export const PHOTO_UPLOAD_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export interface ResizeDimensions {
  width: number;
  height: number;
}

export function computeResizeDimensions(
  width: number,
  height: number,
  maxLongEdge: number = PHOTO_MAX_LONG_EDGE,
): ResizeDimensions {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(maxLongEdge) ||
    maxLongEdge <= 0
  ) {
    throw new Error("Image dimensions and max long edge must be positive.");
  }
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface PhotoBatchBudgetResult {
  ok: boolean;
  reason?: string;
}

export function validatePhotoBatchBudget(byteSizes: number[]): PhotoBatchBudgetResult {
  if (!Array.isArray(byteSizes) || byteSizes.length === 0) {
    return { ok: false, reason: "Select at least one photo." };
  }
  if (byteSizes.length > PHOTO_MAX_COUNT) {
    return { ok: false, reason: `At most ${PHOTO_MAX_COUNT} photos can be submitted (U5).` };
  }
  let total = 0;
  for (const size of byteSizes) {
    if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) {
      return { ok: false, reason: "Each photo must be non-empty." };
    }
    if (size > PHOTO_MAX_BYTES) {
      return { ok: false, reason: "Each photo must be at most 1 MB after compression (U5)." };
    }
    total += size;
  }
  if (total > PHOTO_MAX_TOTAL_BYTES) {
    return { ok: false, reason: "Combined photos must be at most 3.5 MB (U5)." };
  }
  return { ok: true };
}

export interface PreparedPhoto {
  mimeType: "image/jpeg";
  dataBase64: string;
  sizeBytes: number;
  previewUrl: string;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image."));
    reader.readAsDataURL(blob);
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not compress image."))),
      "image/jpeg",
      quality,
    );
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The source image could not be decoded."));
    };
    img.src = url;
  });
}

export async function preparePhotoUpload(file: File): Promise<PreparedPhoto> {
  if (!(PHOTO_UPLOAD_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error("Photos must be JPEG, PNG, or WebP images.");
  }
  let bitmap: ImageBitmap | null = null;
  let imageEl: HTMLImageElement | null = null;
  try {
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      imageEl = await loadImageElement(file);
    }
    const source: CanvasImageSource = bitmap ?? imageEl!;
    const sourceWidth = bitmap ? bitmap.width : imageEl!.naturalWidth;
    const sourceHeight = bitmap ? bitmap.height : imageEl!.naturalHeight;
    if (sourceWidth <= 0 || sourceHeight <= 0) {
      throw new Error("The source image has no dimensions.");
    }
    let dims = computeResizeDimensions(sourceWidth, sourceHeight, PHOTO_MAX_LONG_EDGE);
    let quality = 0.85;
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not prepare image for upload.");
      ctx.drawImage(source, 0, 0, dims.width, dims.height);
      blob = await canvasToJpegBlob(canvas, quality);
      if (blob.size <= PHOTO_MAX_BYTES) break;
      if (attempt < 3) {
        quality = Math.max(0.4, quality - 0.15);
      } else {
        dims = computeResizeDimensions(
          Math.round(dims.width * 0.8),
          Math.round(dims.height * 0.8),
          PHOTO_MAX_LONG_EDGE,
        );
      }
    }
    if (!blob || blob.size > PHOTO_MAX_BYTES) {
      throw new Error("Could not compress this photo to 1 MB or less.");
    }
    const dataBase64 = await blobToBase64(blob);
    return {
      mimeType: "image/jpeg",
      dataBase64,
      sizeBytes: blob.size,
      previewUrl: URL.createObjectURL(blob),
    };
  } finally {
    bitmap?.close();
  }
}

export async function preparePhotoBatch(files: File[]): Promise<PreparedPhoto[]> {
  if (files.length > PHOTO_MAX_COUNT) {
    throw new Error(`At most ${PHOTO_MAX_COUNT} photos can be submitted (U5).`);
  }
  const prepared: PreparedPhoto[] = [];
  for (const file of files) {
    prepared.push(await preparePhotoUpload(file));
  }
  const budget = validatePhotoBatchBudget(prepared.map((p) => p.sizeBytes));
  if (!budget.ok) {
    for (const p of prepared) URL.revokeObjectURL(p.previewUrl);
    throw new Error(budget.reason ?? "Photos exceed the upload budget.");
  }
  return prepared;
}
