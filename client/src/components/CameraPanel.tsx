import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Camera } from 'lucide-react';

type Capture = () => string | undefined;

/** Live camera. While it is on, each message is sent with the current frame. */
export function CameraPanel({ captureRef }: { captureRef: MutableRefObject<Capture | null> }) {
  const [on, setOn] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [error, setError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    setError('');
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const video = videoRef.current!;
        video.srcObject = s;
        await video.play();
        captureRef.current = () => {
          if (!video.videoWidth) return undefined;
          const scale = Math.min(1, 768 / video.videoWidth);
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth * scale;
          canvas.height = video.videoHeight * scale;
          canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
        };
      } catch {
        if (!cancelled) {
          setError('Camera blocked or not found. Allow it from the icon beside the address bar.');
          setOn(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      captureRef.current = null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, facing, captureRef]);

  const button =
    'inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-sm text-white';
  return (
    <div className="my-3 flex flex-col items-center gap-2">
      {on && <video ref={videoRef} muted playsInline className="w-full max-w-sm rounded-2xl" />}
      <div className="flex gap-2">
        <button type="button" className={button} onClick={() => setOn(!on)}>
          {on ? (
            'Turn camera off'
          ) : (
            <>
              <Camera className="h-4 w-4" />
              <span>Camera</span>
            </>
          )}
        </button>
        {on && (
          <button type="button" className={button} onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}>
            Flip
          </button>
        )}
      </div>
      {error && <p className="text-sm text-red-300">{error}</p>}
    </div>
  );
}
