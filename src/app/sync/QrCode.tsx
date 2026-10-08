/** A QR code drawn as SVG paths from `uqr` (no innerHTML, no canvas). */

import { useMemo, type ReactElement } from 'react';
import { encode } from 'uqr';

export function QrCode({ text, label, size = 220 }: { readonly text: string; readonly label: string; readonly size?: number }): ReactElement {
  const { path, modules } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 2 });
    let d = '';
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { path: d, modules: qr.size };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${modules} ${modules}`}
      shapeRendering="crispEdges"
      className="sync-qr"
    >
      {/* Always dark on light, whatever the theme: scanners expect it. */}
      <rect width={modules} height={modules} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
