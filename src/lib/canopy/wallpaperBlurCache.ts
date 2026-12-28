import { useEffect, useState } from "react";
import type { WindowsWallpaperInfo } from "./types.ts";

const MAX_BLUR_CACHE = 6;
const blobCache = new Map<string, string>();
const inflightMap = new Map<string, Promise<string | null>>();

function makeCacheKey(info: WindowsWallpaperInfo, blurPx: number): string {
  const url = info.dataUrl ?? "";
  return `${url.length}:${url.slice(0, 40)}:${url.slice(-24)}:${Math.round(blurPx)}:${info.fit}:${info.backgroundColor}:${Math.round(info.screenWidth)}x${Math.round(info.screenHeight)}`;
}

function evictIfNeeded() {
  while (blobCache.size > MAX_BLUR_CACHE) {
    const oldest = blobCache.keys().next().value;
    if (!oldest) break;
    const url = blobCache.get(oldest);
    blobCache.delete(oldest);
    if (url) URL.revokeObjectURL(url);
  }
}

function renderBlurredWallpaper(info: WindowsWallpaperInfo, blurPx: number): Promise<string | null> {
  if (typeof document === "undefined" || !info.dataUrl || blurPx <= 0) {
    return Promise.resolve(null);
  }
  const key = makeCacheKey(info, blurPx);
  const cached = blobCache.get(key);
  if (cached) {
    // refresh insertion order
    blobCache.delete(key);
    blobCache.set(key, cached);
    return Promise.resolve(cached);
  }
  const existing = inflightMap.get(key);
  if (existing) return existing;

  const task = new Promise<string | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const sw = Math.max(1, info.screenWidth);
        const sh = Math.max(1, info.screenHeight);
        const maxW = 1600;
        const scale = Math.min(1, maxW / sw);
        const cw = Math.max(64, Math.round(sw * scale));
        const ch = Math.max(64, Math.round(sh * scale));

        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        if (!ctx || typeof ctx.filter !== "string") {
          resolve(null);
          return;
        }

        // First paint unblurred image to a scratch canvas matching Windows fit so blurred edges never bleed transparent.
        const raw = document.createElement("canvas");
        raw.width = cw;
        raw.height = ch;
        const rctx = raw.getContext("2d");
        if (!rctx) {
          resolve(null);
          return;
        }
        rctx.fillStyle = info.backgroundColor || "#10120e";
        rctx.fillRect(0, 0, cw, ch);

        const iw = Math.max(1, img.naturalWidth);
        const ih = Math.max(1, img.naturalHeight);
        if (info.fit === "stretch") {
          rctx.drawImage(img, 0, 0, cw, ch);
        } else if (info.fit === "fit") {
          const s = Math.min(cw / iw, ch / ih);
          const dw = iw * s;
          const dh = ih * s;
          rctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
        } else if (info.fit === "center") {
          const dw = iw * scale;
          const dh = ih * scale;
          rctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
        } else if (info.fit === "tile") {
          const dw = Math.max(1, Math.round(iw * scale));
          const dh = Math.max(1, Math.round(ih * scale));
          for (let y = 0; y < ch; y += dh) {
            for (let x = 0; x < cw; x += dw) {
              rctx.drawImage(img, x, y, dw, dh);
            }
          }
        } else {
          // fill / span -> cover
          const s = Math.max(cw / iw, ch / ih);
          const dw = iw * s;
          const dh = ih * s;
          rctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
        }

        ctx.fillStyle = info.backgroundColor || "#10120e";
        ctx.fillRect(0, 0, cw, ch);
        const scaledBlur = Math.max(0.5, blurPx * scale);
        ctx.filter = `blur(${scaledBlur.toFixed(2)}px) saturate(130%)`;
        const pad = Math.ceil(scaledBlur * 2);
        ctx.drawImage(raw, -pad, -pad, cw + pad * 2, ch + pad * 2);
        ctx.filter = "none";

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(null);
              return;
            }
            const objUrl = URL.createObjectURL(blob);
            blobCache.set(key, objUrl);
            evictIfNeeded();
            resolve(objUrl);
          },
          "image/jpeg",
          0.9,
        );
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = info.dataUrl!;
  }).finally(() => {
    inflightMap.delete(key);
  });

  inflightMap.set(key, task);
  return task;
}

export function useBlurredWallpaper(
  info: WindowsWallpaperInfo | null | undefined,
  blurPx: number,
  enabled: boolean,
): string | null {
  const [url, setUrl] = useState<string | null>(() => {
    if (!enabled || !info?.dataUrl || blurPx <= 0) return null;
    return blobCache.get(makeCacheKey(info, blurPx)) ?? null;
  });

  useEffect(() => {
    if (!enabled || !info?.dataUrl || blurPx <= 0) {
      setUrl(null);
      return;
    }
    const key = makeCacheKey(info, blurPx);
    const hit = blobCache.get(key);
    if (hit) {
      setUrl(hit);
      return;
    }
    let cancelled = false;
    void renderBlurredWallpaper(info, blurPx).then((next) => {
      if (!cancelled) setUrl(next);
    });
    return () => {
      cancelled = true;
    };
  }, [info, blurPx, enabled]);

  return url;
}
