import React, { useEffect, useRef, useState } from 'react';
import { Link2, Trash2, Upload } from 'lucide-react';

const MAX_RESIZE_WIDTH = 500;
const JPEG_QUALITY = 0.82;

function isSafeImageSrc(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  );
}

function resizeImageFileToDataUrl(
  file: File,
  maxWidth = MAX_RESIZE_WIDTH,
  quality = JPEG_QUALITY
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('이미지 파일을 읽을 수 없습니다.'));
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          const origWidth = img.naturalWidth || img.width;
          const origHeight = img.naturalHeight || img.height;
          if (!origWidth || !origHeight) {
            reject(new Error('유효하지 않은 이미지 크기입니다.'));
            return;
          }

          let targetWidth = origWidth;
          let targetHeight = origHeight;
          if (origWidth > maxWidth) {
            targetWidth = maxWidth;
            targetHeight = Math.max(1, Math.round((origHeight * maxWidth) / origWidth));
          }

          const canvas = document.createElement('canvas');
          canvas.width = targetWidth;
          canvas.height = targetHeight;

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('이미지 리사이즈 캔버스를 초기화할 수 없습니다.'));
            return;
          }

          // Fill white background so transparent PNG/WebP shoes render cleanly in JPEG
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetWidth, targetHeight);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

          const resizedDataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(resizedDataUrl);
        } catch {
          reject(new Error('이미지 변환 중 오류가 발생했습니다.'));
        }
      };
      img.onerror = () => reject(new Error('지원하지 않거나 손상된 이미지 파일입니다.'));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('파일을 읽는 중 오류가 발생했습니다.'));
    reader.readAsDataURL(file);
  });
}

function RunningShoePlaceholderSvg() {
  return (
    <svg
      viewBox="0 0 120 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-16 h-9 text-slate-300 dark:text-slate-600"
      aria-hidden="true"
    >
      {/* Outsole / Midsole */}
      <path
        d="M12 46C12 49.5 15 52 20 52H98C105.5 52 110 48.5 110 44.5C110 41.5 107.5 39.5 103.5 39L90 38.5C75 38 62 39 48 40.5L18 41.5C14.2 41.7 12 43.4 12 46Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Upper body */}
      <path
        d="M16 41.5L22 20.5C23 17.5 25.5 16.5 28 18C32.5 21 38.5 22.5 44.5 21.5C48.5 20.8 51.5 18 54 14.5C55.2 12.8 57.5 12.8 59 14.2L73.5 28C79.5 31.8 88 33.5 98 34.5C103.5 35 107 37 108 39.8"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Laces detail */}
      <path
        d="M59 20L64 17.5M63.5 24.5L68.5 22M68.5 28.5L73.5 26"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Midsole accent line */}
      <path
        d="M18 46.8H99"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray="4 4"
      />
    </svg>
  );
}

export interface ShoePhotoThumbProps {
  imageUrl?: string;
  alt?: string;
  className?: string;
}

export const ShoePhotoThumb: React.FC<ShoePhotoThumbProps> = ({
  imageUrl,
  alt = '러닝화 사진',
  className = '',
}) => {
  const [hasError, setHasError] = useState(false);
  const trimmedUrl = imageUrl?.trim();

  useEffect(() => {
    setHasError(false);
  }, [trimmedUrl]);

  const showImage = Boolean(trimmedUrl && isSafeImageSrc(trimmedUrl) && !hasError);

  return (
    <div
      className={`w-full aspect-[16/10] rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 overflow-hidden flex items-center justify-center select-none ${className}`}
    >
      {showImage ? (
        <img
          src={trimmedUrl}
          alt={alt}
          loading="lazy"
          onError={() => setHasError(true)}
          className="w-full h-full object-contain p-2"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 px-3 text-center">
          <RunningShoePlaceholderSvg />
          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
            {trimmedUrl && hasError ? '이미지를 불러올 수 없음' : '상품 사진 미등록'}
          </span>
        </div>
      )}
    </div>
  );
};

export interface ShoePhotoPickerProps {
  imageUrl?: string;
  onChange: (v: string | undefined) => void;
}

export const ShoePhotoPicker: React.FC<ShoePhotoPickerProps> = ({
  imageUrl,
  onChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const trimmedUrl = imageUrl?.trim() || '';
  const isDataUrl = trimmedUrl.startsWith('data:image/');
  const hasPhoto = Boolean(trimmedUrl);

  const handleUrlInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    const val = e.target.value;
    onChange(val.trim() ? val : undefined);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setErrorMessage('이미지 파일만 선택할 수 있습니다.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);
    try {
      const resizedDataUrl = await resizeImageFileToDataUrl(file);
      onChange(resizedDataUrl);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '이미지 처리에 실패했습니다.');
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = () => {
    setErrorMessage(null);
    onChange(undefined);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-stone-850 border border-stone-200 dark:border-stone-750 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
          러닝화 상품 사진 (선택)
        </label>
        {isDataUrl && (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            파일 업로드됨
          </span>
        )}
      </div>

      {/* Live Preview */}
      <ShoePhotoThumb
        imageUrl={trimmedUrl || undefined}
        alt="러닝화 사진 미리보기"
        className="max-h-40"
      />

      {/* Image URL Input */}
      <div className="relative min-w-0">
        <Link2 className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          inputMode="url"
          value={isDataUrl ? '' : imageUrl || ''}
          onChange={handleUrlInputChange}
          placeholder={
            isDataUrl
              ? '업로드된 사진 사용 중 (새 이미지 URL 입력 시 교체)'
              : '이미지 URL 붙여넣기 (https://...)'
          }
          className="w-full pl-8 pr-3 py-2 glass-input rounded-xl text-xs text-stone-800 dark:text-stone-100 placeholder:text-stone-400"
        />
      </div>

      {/* File Upload & Delete Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isProcessing}
          className="flex-1 min-w-[130px] px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-750 text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-stone-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <Upload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>{isProcessing ? '리사이즈 중...' : hasPhoto ? '사진 파일 변경' : '사진 파일 선택'}</span>
        </button>

        {hasPhoto && (
          <button
            type="button"
            onClick={handleRemovePhoto}
            disabled={isProcessing}
            className="px-3 py-2 rounded-xl text-xs font-semibold bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>사진 삭제</span>
          </button>
        )}
      </div>

      {errorMessage && (
        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
          {errorMessage}
        </p>
      )}
    </div>
  );
};
