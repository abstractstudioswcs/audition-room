"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** A QR code for a link, drawn on this device. */
export function Qr({ link, size = 220, alt }: { link: string; size?: number; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(link, { margin: 1, width: size * 2 })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [link, size]);
  if (!src) return <div style={{ width: size, height: size }} aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element -- generated data URL
  return <img className="qr" src={src} alt={alt} width={size} height={size} style={{ width: size, height: size }} />;
}
