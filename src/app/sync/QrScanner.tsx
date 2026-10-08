/**
 * Scan the "add a device" QR code with the camera, using the browser's
 * built-in BarcodeDetector (Chrome on Android). Where it is missing the
 * caller offers typing the code instead. The camera stops as soon as a code
 * is read, the scanner is closed, or the component unmounts.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Button } from '../../components/ui';

interface DetectedBarcode {
  readonly rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

function detectorCtor(): BarcodeDetectorCtor | null {
  const ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' && typeof navigator.mediaDevices?.getUserMedia === 'function' ? ctor : null;
}

/** Whether this browser can scan QR codes. */
export function canScanQr(): boolean {
  return detectorCtor() !== null;
}

export function QrScanner({ onCode, onClose }: { readonly onCode: (text: string) => void; readonly onClose: () => void }): ReactElement {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const Ctor = detectorCtor();
    if (Ctor === null) {
      setError('This browser cannot scan QR codes. Type the recovery code instead.');
      return;
    }
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const stop = (): void => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped || video.current === null) {
          stop();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new Ctor({ formats: ['qr_code'] });
        const scan = async (): Promise<void> => {
          if (stopped || video.current === null) return;
          try {
            const codes = await detector.detect(video.current);
            const found = codes.find((c) => c.rawValue.length > 0);
            if (found !== undefined) {
              stop();
              onCode(found.rawValue);
              return;
            }
          } catch {
            /* a frame that could not be read; keep scanning */
          }
          timer = setTimeout(() => void scan(), 250);
        };
        void scan();
      } catch {
        stop();
        setError('The camera could not be opened. Allow camera access, or type the recovery code instead.');
      }
    })();
    return stop;
  }, [onCode]);

  return (
    <div className="sync-scanner">
      {error === null ? (
        <video ref={video} className="sync-scanner__video" muted playsInline aria-label="Camera preview for scanning the QR code" />
      ) : (
        <p role="alert">{error}</p>
      )}
      <Button size="sm" onClick={onClose}>
        Stop scanning
      </Button>
    </div>
  );
}
