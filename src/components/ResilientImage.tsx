import { useEffect, useState } from 'react';

interface ResilientImageProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  containerClassName?: string;
  fallbackTitle?: string;
  isLogo?: boolean;
  eager?: boolean;
}

const LEGACY_OPTIMIZED_IMAGE_MAP: Record<string, string> = {
  'https://i.imgur.com/HBIGJGu.png': '/src/assets/images/logo_jer_prime.webp',
  'https://i.imgur.com/Si0m2LI.png': '/src/assets/images/picanha_black_primary.webp',
  'https://i.imgur.com/i052usF.png': '/src/assets/images/contrafile_1953_primary.webp',
  '/src/assets/images/hero_jer_prime_cuts_1796588045382.jpg': '/src/assets/images/hero_jer_prime_cuts.webp',
  '/src/assets/images/cut_picanha_black_1796588044951.jpg': '/src/assets/images/cut_picanha_black.webp',
  '/src/assets/images/cut_contrafile_1953_1796588045809.jpg': '/src/assets/images/cut_contrafile_1953.webp',
};

export function sanitizeImageSrc(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (LEGACY_OPTIMIZED_IMAGE_MAP[trimmed]) {
    return LEGACY_OPTIMIZED_IMAGE_MAP[trimmed];
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

export function ResilientImage({
  src,
  fallbackSrc,
  alt,
  className = 'w-full h-full object-cover',
  containerClassName = '',
  fallbackTitle,
  isLogo = false,
  eager = false,
}: ResilientImageProps) {
  const safePrimary = sanitizeImageSrc(src);
  const safeFallback = sanitizeImageSrc(fallbackSrc);
  const [activeSrc, setActiveSrc] = useState(safePrimary || safeFallback);
  const [failedAll, setFailedAll] = useState(!safePrimary && !safeFallback);

  useEffect(() => {
    const nextPrimary = sanitizeImageSrc(src);
    const nextFallback = sanitizeImageSrc(fallbackSrc);
    const initial = nextPrimary || nextFallback;
    setActiveSrc(initial);
    setFailedAll(!initial);
  }, [src, fallbackSrc]);

  const handleError = () => {
    if (safeFallback && activeSrc !== safeFallback) {
      setActiveSrc(safeFallback);
    } else {
      setFailedAll(true);
    }
  };

  if (failedAll || !activeSrc) {
    if (isLogo) {
      return (
        <div
          className={`flex items-center justify-center rounded-md bg-stone-900 border border-stone-700 px-2.5 py-1.5 text-stone-100 ${containerClassName}`}
          aria-label={alt}
        >
          <span className="font-display text-sm font-bold tracking-wider">JER</span>
        </div>
      );
    }

    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-stone-900 via-stone-800 to-red-950/70 p-6 text-center text-stone-200 ${containerClassName}`}
        role="img"
        aria-label={alt}
      >
        <svg
          className="h-9 w-9 text-amber-500/80 mb-2"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M12 3L4 8.5V15.5L12 21L20 15.5V8.5L12 3Z" />
          <path d="M8.5 12H15.5" />
          <path d="M12 8.5V15.5" />
        </svg>
        <span className="font-display text-lg font-semibold tracking-wide text-stone-100">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={eager ? 'high' : 'auto'}
      referrerPolicy="no-referrer"
      onError={handleError}
      className={className}
    />
  );
}
