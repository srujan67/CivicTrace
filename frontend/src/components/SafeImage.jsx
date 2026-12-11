import { useState } from 'react';
import { ImageOff } from 'lucide-react';

export default function SafeImage({
  src,
  alt = '',
  className = '',
  fallbackClassName = '',
  fallbackText = 'Photo unavailable',
  loading = 'lazy',
}) {
  const [failedSrc, setFailedSrc] = useState(null);

  if (!src || failedSrc === src) {
    return (
      <div
        role="img"
        aria-label={alt || fallbackText}
        className={`flex flex-col items-center justify-center gap-1.5 bg-[#10151d] p-3 text-center text-xs text-slate-500 ${fallbackClassName || className}`}
      >
        <ImageOff size={18} className="text-slate-600" />
        <span>{fallbackText}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}
