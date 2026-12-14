export function buildImageFilename(timestamp?: number, mimeType?: string): string {
  const date = new Date(timestamp || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());

  const ext =
    mimeType === 'image/jpeg' || mimeType === 'image/jpg'
      ? 'jpg'
      : mimeType === 'image/webp'
        ? 'webp'
        : 'png';

  return `lumina-ai-${y}${m}${d}-${hh}${mm}.${ext}`;
}

export function formatImageTimestamp(timestamp?: number): string {
  if (!timestamp) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString('vi-VN');
  }
}

/**
 * Reliably converts a Base64 data URI or remote image URL into a binary Blob.
 */
export async function imageSourceToBlob(src: string): Promise<Blob> {
  if (src.startsWith('data:')) {
    const commaIdx = src.indexOf(',');
    if (commaIdx === -1) {
      throw new Error('Dữ liệu ảnh Base64 không hợp lệ.');
    }
    const header = src.slice(5, commaIdx);
    const mimeMatch = header.match(/^([^;]+)/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
    const base64 = src.slice(commaIdx + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  const response = await fetch(src, { mode: 'cors' });
  if (!response.ok) {
    throw new Error(`Không thể tải dữ liệu ảnh (HTTP ${response.status}).`);
  }
  return response.blob();
}

/**
 * Converts any image Blob into an image/png Blob via an offscreen canvas (required for ClipboardItem).
 */
export async function blobToPngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể giải mã ảnh để chuyển đổi PNG.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.');
    ctx.drawImage(img, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (pngBlob) => {
          if (pngBlob) resolve(pngBlob);
          else reject(new Error('Không thể chuyển ảnh sang định dạng PNG.'));
        },
        'image/png',
        1.0
      );
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Downloads an image cleanly as a Blob with timestamp filename (reliable on Android/iOS PWAs & desktop).
 */
export async function downloadImageBlob(
  src: string,
  timestamp?: number
): Promise<{ ok: boolean; filename: string }> {
  try {
    const blob = await imageSourceToBlob(src);
    const filename = buildImageFilename(timestamp, blob.type);
    const blobUrl = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Delay revocation slightly so mobile PWA download managers finish reading the blob
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
    return { ok: true, filename };
  } catch {
    // Graceful fallback for CORS-restricted external URLs
    const filename = buildImageFilename(timestamp, 'image/png');
    const link = document.createElement('a');
    link.href = src;
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return { ok: true, filename };
  }
}

/**
 * Copies an image directly to the OS clipboard as image/png.
 */
export async function copyImageToClipboard(
  src: string
): Promise<{ ok: boolean; message: string }> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return {
      ok: false,
      message: 'Trình duyệt di động này chưa hỗ trợ sao chép ảnh trực tiếp. Hãy dùng Lưu ảnh hoặc Chia sẻ.',
    };
  }

  try {
    const blob = await imageSourceToBlob(src);
    const pngBlob = await blobToPngBlob(blob);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return { ok: true, message: 'Đã sao chép ảnh vào bộ nhớ tạm' };
  } catch {
    return {
      ok: false,
      message: 'Không thể sao chép ảnh trên trình duyệt này. Hãy dùng nút Lưu ảnh hoặc Chia sẻ.',
    };
  }
}

export function canShareImageFiles(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/**
 * Shares an image file via the native Web Share API (Zalo, Messenger, Telegram, Photos, etc.).
 */
export async function shareImageFile(
  src: string,
  prompt?: string,
  timestamp?: number
): Promise<{ ok: boolean; cancelled?: boolean; message: string }> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return {
      ok: false,
      message: 'Trình duyệt này chưa hỗ trợ chia sẻ trực tiếp. Hãy dùng nút Lưu ảnh.',
    };
  }

  try {
    const blob = await imageSourceToBlob(src);
    const mimeType = blob.type || 'image/png';
    const filename = buildImageFilename(timestamp, mimeType);
    const file = new File([blob], filename, { type: mimeType });

    const shareData: ShareData = {
      files: [file],
      title: 'Lumina AI',
      text: prompt ? prompt.slice(0, 200) : undefined,
    };

    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      return {
        ok: false,
        message: 'Thiết bị chưa hỗ trợ chia sẻ tệp ảnh qua Web Share. Hãy dùng nút Lưu ảnh.',
      };
    }

    await navigator.share(shareData);
    return { ok: true, message: 'Đã mở bảng chia sẻ' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: true, cancelled: true, message: '' };
    }
    return {
      ok: false,
      message: 'Không thể chia sẻ ảnh lúc này. Hãy dùng nút Lưu ảnh về máy.',
    };
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      return true;
    } catch {
      return false;
    }
  }
}
