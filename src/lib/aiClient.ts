import type {
  AttemptTraceEntry,
  ChatMessage,
  DiagnosticErrorInfo,
  ImageAspectRatio,
  InputMode,
  MessageAttachment,
  ProviderConfig,
  ProviderId,
} from '../types';
import { ASPECT_RATIO_OPTIONS, clampFalStrength } from './providers';
import {
  closestFalAspectPreset,
  computeFalImageSizeForAspect,
  extractVideoKeyframes,
  getImageDimensionsFromDataUrl,
  parseDataUrl,
} from './mediaUtils';
import {
  applyDiscoveryToProvider,
  discoverProviderModels,
  type DiscoveryResult,
  needsModelScan,
  resolveModelQueue,
} from './modelDiscovery';

export interface RouteDecision {
  intent: 'chat' | 'image';
  imagePrompt?: string;
}

export interface ExecutionResult {
  intent: 'chat' | 'image';
  text: string;
  imageDataUrl?: string;
  imagePrompt?: string;
  imageEndpoint?: string;
  imageStrength?: number;
  imageSizeLabel?: string;
  promptTranslatedBy?: string;
  modelId: string;
  effectiveProviderId: ProviderId;
  fellBack: boolean;
  fallbackFromModel?: string;
  attemptTrace: AttemptTraceEntry[];
}

export class ProviderDiagnosticError extends Error {
  readonly info: DiagnosticErrorInfo;
  readonly shouldFallback: boolean;

  constructor(info: DiagnosticErrorInfo, shouldFallback: boolean) {
    super(info.title);
    this.name = 'ProviderDiagnosticError';
    this.info = info;
    this.shouldFallback = shouldFallback;
  }
}

const FAST_IMAGE_PREFIX_REGEX = /^(?:\/img|vẽ|tạo\s+ảnh|draw|imagine)(?:[\s:,-]+(.*))?$/i;

const GEMINI_BLOCK_FINISH_REASONS = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'IMAGE_SAFETY',
  'RECITATION',
  'SPII',
  'IMAGE_PROHIBITED_CONTENT',
]);

export function checkFastImagePrefix(input: string): { matched: boolean; cleanedPrompt: string } {
  const trimmed = input.trim();
  const match = trimmed.match(FAST_IMAGE_PREFIX_REGEX);
  if (!match) {
    return { matched: false, cleanedPrompt: trimmed };
  }
  const remainder = (match[1] || '').trim();
  return {
    matched: true,
    cleanedPrompt: remainder || trimmed,
  };
}

function buildHeaders(provider: ProviderConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (provider.id === 'fal') {
    headers['Authorization'] = `Key ${provider.apiKey.trim()}`;
  } else if (provider.id !== 'gemini') {
    headers['Authorization'] = `Bearer ${provider.apiKey.trim()}`;
  }
  if (provider.id === 'openrouter') {
    if (typeof window !== 'undefined' && window.location?.origin) {
      headers['HTTP-Referer'] = window.location.origin;
    }
    headers['X-Title'] = 'Lumina AI';
  }
  return headers;
}

function getAspectOption(aspectRatio: ImageAspectRatio) {
  return (
    ASPECT_RATIO_OPTIONS.find((opt) => opt.id === aspectRatio) || ASPECT_RATIO_OPTIONS[0]
  );
}

/**
 * Fetches a remote image URL as a Blob and encodes it to a permanent Base64 data URL for offline IndexedDB storage.
 */
async function fetchImageUrlAsBase64(url: string, signal?: AbortSignal): Promise<string> {
  if (!url || url.startsWith('data:')) return url;
  try {
    const res = await fetch(url, { mode: 'cors', signal });
    if (!res.ok) return url;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
          resolve(reader.result);
        } else {
          resolve(url);
        }
      };
      reader.onerror = () => resolve(url);
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return url;
  }
}

const CHAT_FALLBACK_PROVIDER_ORDER: ProviderId[] = [
  'gemini',
  'grok',
  'openai',
  'openrouter',
  'venice',
];

function findConfiguredChatProviders(
  allProviders?: Record<ProviderId, ProviderConfig>
): ProviderConfig[] {
  if (!allProviders) return [];
  const results: ProviderConfig[] = [];
  for (const id of CHAT_FALLBACK_PROVIDER_ORDER) {
    const candidate = allProviders[id];
    if (candidate && !candidate.imageOnly && candidate.apiKey.trim()) {
      results.push(candidate);
    }
  }
  return results;
}

function findConfiguredChatProvider(
  allProviders?: Record<ProviderId, ProviderConfig>
): ProviderConfig | null {
  return findConfiguredChatProviders(allProviders)[0] ?? null;
}

interface ParsedApiErrorBody {
  rawMessage: string;
  errorCode: string;
  errorType: string;
  errorStatus: string;
}

async function parseApiErrorBody(response: Response): Promise<ParsedApiErrorBody> {
  try {
    const text = await response.text();
    try {
      const json = JSON.parse(text);
      const errObj = json?.error && typeof json.error === 'object' ? json.error : null;

      // Support FastAPI / Pydantic / Fal.ai error shape: { detail: string | Array<{ msg, type, loc }> }
      let detailMessage = '';
      let detailCode = '';
      if (typeof json?.detail === 'string') {
        detailMessage = json.detail;
      } else if (Array.isArray(json?.detail) && json.detail.length > 0) {
        detailMessage = json.detail
          .map((item: { msg?: string; type?: string; loc?: unknown[] }) => {
            const loc = Array.isArray(item?.loc) ? `${item.loc.join('.')}: ` : '';
            const typePrefix = item?.type ? `[${item.type}] ` : '';
            return `${typePrefix}${loc}${item?.msg || JSON.stringify(item)}`;
          })
          .join(' | ');
        const firstType = json.detail[0]?.type;
        if (typeof firstType === 'string') detailCode = firstType;
      } else if (json?.detail && typeof json.detail === 'object') {
        detailMessage =
          typeof json.detail.message === 'string'
            ? json.detail.message
            : typeof json.detail.msg === 'string'
              ? json.detail.msg
              : JSON.stringify(json.detail);
        if (typeof json.detail.type === 'string') detailCode = json.detail.type;
      }

      const rawMessage =
        (typeof errObj?.message === 'string' && errObj.message) ||
        detailMessage ||
        (typeof json?.message === 'string' && json.message) ||
        (typeof json?.error === 'string' && json.error) ||
        text;
      const errorCode =
        (typeof errObj?.code === 'string' || typeof errObj?.code === 'number'
          ? String(errObj.code)
          : '') ||
        detailCode ||
        (typeof json?.code === 'string' ? json.code : '');
      const errorType =
        (typeof errObj?.type === 'string' ? errObj.type : '') || detailCode;
      const errorStatus = typeof errObj?.status === 'string' ? errObj.status : '';
      return { rawMessage: rawMessage.trim(), errorCode, errorType, errorStatus };
    } catch {
      return { rawMessage: text.trim(), errorCode: '', errorType: '', errorStatus: '' };
    }
  } catch {
    return { rawMessage: '', errorCode: '', errorType: '', errorStatus: '' };
  }
}

function extractGeminiSafetyCategories(payload: unknown): string[] {
  const categories = new Set<string>();
  const data = payload as {
    promptFeedback?: { safetyRatings?: Array<{ category?: string; probability?: string; blocked?: boolean }> };
    candidates?: Array<{
      safetyRatings?: Array<{ category?: string; probability?: string; blocked?: boolean }>;
    }>;
  };

  const ratings = [
    ...(data?.promptFeedback?.safetyRatings || []),
    ...(data?.candidates?.[0]?.safetyRatings || []),
  ];

  for (const r of ratings) {
    if (
      r?.category &&
      (r.blocked || r.probability === 'HIGH' || r.probability === 'MEDIUM')
    ) {
      categories.add(r.category.replace(/^HARM_CATEGORY_/, ''));
    }
  }
  return Array.from(categories);
}

function classifyHttpDiagnostic(params: {
  status: number;
  body: ParsedApiErrorBody;
  provider: ProviderConfig;
  modelId: string;
  endpointUrl?: string;
  kind: 'chat' | 'image';
}): { info: DiagnosticErrorInfo; shouldFallback: boolean; shortReason: string } {
  const { status, body, provider, modelId, endpointUrl, kind } = params;
  const combined = `${body.errorCode} ${body.errorType} ${body.errorStatus} ${body.rawMessage}`.toLowerCase();

  // 1. Safety / Content Policy Block — CRITICAL ANTI-WASTE RULE: NEVER retry or fall back!
  if (
    /content_policy_violation|content_filter|content_checker|moderation|safety|prohibited_content|policy_violation|unsafe|nsfw|has_nsfw_concepts|blocked.*policy|rejected.*safety|rejected.*content|inappropriate/i.test(
      combined
    )
  ) {
    return {
      shouldFallback: false,
      shortReason: `${status} Bị chặn kiểm duyệt`,
      info: {
        category: 'safety',
        title: `Bị chặn bởi bộ lọc an toàn của ${provider.shortName}`,
        explanation:
          kind === 'image'
            ? 'Prompt chứa từ khóa nhạy cảm hoặc vi phạm chính sách tạo ảnh. Hệ thống đã dừng thử lại ngay để tránh tốn credit.'
            : 'Nội dung yêu cầu vi phạm chính sách kiểm duyệt an toàn của nhà cung cấp. Hệ thống đã dừng thử lại tự động.',
        providerName: provider.name,
        modelId,
        endpointUrl,
        httpStatus: status,
        blockReason: body.errorCode || body.errorType || 'content_policy_violation',
        rawMessage: body.rawMessage || `HTTP ${status} (${body.errorCode || 'content_policy_violation'})`,
        stoppedToSaveCredits: true,
        attempts: [],
      },
    };
  }

  // 2. Billing / Credits exhausted — HTTP 402 or explicit billing message
  if (
    status === 402 ||
    /insufficient_credits|insufficient_balance|credit|billing|payment\s*required|add\s*funds|out\s*of\s*credits|balance\s*is\s*too\s*low/i.test(
      combined
    )
  ) {
    return {
      shouldFallback: false,
      shortReason: `${status} Hết số dư`,
      info: {
        category: 'billing',
        title: `Hết số dư hoặc chưa bật thanh toán (${provider.shortName})`,
        explanation:
          'Tài khoản API đã hết credit hoặc chưa kích hoạt phương thức thanh toán. Hãy nạp thêm số dư hoặc kiểm tra mục Billing của nhà cung cấp.',
        providerName: provider.name,
        modelId,
        httpStatus: status,
        rawMessage: body.rawMessage || `HTTP ${status} Payment / Billing Required`,
        attempts: [],
      },
    };
  }

  // 3. Rate Limit / Quota Exceeded — HTTP 429 (trigger tiered fallback!)
  if (status === 429 || /resource_exhausted|rate_limit|too_many_requests|quota/i.test(combined)) {
    const isQuotaExhausted = /resource_exhausted|insufficient_quota|exceeded.*quota|daily.*limit|quota/i.test(
      combined
    );
    return {
      shouldFallback: true,
      shortReason: isQuotaExhausted ? `${status} Hết quota` : `${status} Quá tải tốc độ`,
      info: {
        category: 'rate_limit',
        title: isQuotaExhausted
          ? `Hết hạn mức sử dụng trên ${provider.shortName}`
          : `Đang quá tải tốc độ trên ${provider.shortName}`,
        explanation: isQuotaExhausted
          ? 'Hạn mức miễn phí hoặc hạn mức ngày (quota) cho model này đã hết. Hãy thử chuyển nhà cung cấp khác hoặc chờ hạn mức được làm mới.'
          : 'Bạn đang gửi yêu cầu quá nhanh vượt giới hạn tốc độ (RPM/TPM). Hãy chờ vài giây rồi nhấn Thử lại.',
        providerName: provider.name,
        modelId,
        httpStatus: status,
        rawMessage: body.rawMessage || `HTTP 429 (${body.errorStatus || 'RATE_LIMIT'})`,
        attempts: [],
      },
    };
  }

  // 4. Auth / API Key Invalid or Region Restricted — HTTP 401 or key-invalid 403
  const isInvalidKeyOrRegion =
    status === 401 ||
    /api[_\s-]*key.*invalid|invalid[_\s-]*api[_\s-]*key|incorrect\s*api\s*key|expired|revoked|unauthenticated|user\s*location\s*is\s*not\s*supported|region|country/i.test(
      combined
    );

  if (isInvalidKeyOrRegion) {
    const isRegion = /location\s*is\s*not\s*supported|region|country/i.test(combined);
    return {
      shouldFallback: false,
      shortReason: isRegion ? `${status} Giới hạn vùng` : `${status} Sai API Key`,
      info: {
        category: 'auth',
        title: isRegion
          ? `Khu vực hiện tại chưa được ${provider.shortName} hỗ trợ`
          : `Lỗi API Key hoặc quyền truy cập (${provider.shortName})`,
        explanation: isRegion
          ? 'Nhà cung cấp hạn chế truy cập từ khu vực địa lý hiện tại. Hãy thử đổi nhà cung cấp khác (ví dụ OpenRouter) hoặc kiểm tra kết nối.'
          : 'API Key không chính xác, đã hết hạn hoặc bị thu hồi. Hãy mở Cài đặt & Sao lưu để kiểm tra và cập nhật lại khóa.',
        providerName: provider.name,
        modelId,
        httpStatus: status,
        rawMessage: body.rawMessage || `HTTP ${status} Authentication Error`,
        attempts: [],
      },
    };
  }

  // 5. HTTP 403 permission denied on a specific model tier -> try stepping down to lower-tier model!
  if (status === 403) {
    return {
      shouldFallback: true,
      shortReason: `403 Không có quyền model`,
      info: {
        category: 'auth',
        title: `Không có quyền dùng model trên ${provider.shortName}`,
        explanation:
          'API Key hiện tại không được mở khóa cho cấp model này (hoặc chỉ hỗ trợ gói trả phí). Hãy quét lại danh sách model trong Cài đặt.',
        providerName: provider.name,
        modelId,
        httpStatus: status,
        rawMessage: body.rawMessage || 'HTTP 403 Forbidden',
        attempts: [],
      },
    };
  }

  // 6. Model Not Found / Unsupported Model — HTTP 404 or 400 -> automatically step down!
  if (status === 404 || status === 400) {
    return {
      shouldFallback: true,
      shortReason: status === 404 ? `404 Model không tồn tại` : `400 Model không hỗ trợ`,
      info: {
        category: 'model_unavailable',
        title: `Model không khả dụng trên ${provider.shortName}`,
        explanation:
          'Model ID không tồn tại, chưa được mở cho khóa API này, hoặc không hỗ trợ chế độ tạo văn bản/hình ảnh đã chọn. Hãy bấm "Quét model" trong Cài đặt.',
        providerName: provider.name,
        modelId,
        httpStatus: status,
        rawMessage: body.rawMessage || `HTTP ${status} Model Unavailable`,
        attempts: [],
      },
    };
  }

  // 7. Server / Other HTTP errors
  return {
    shouldFallback: status >= 500,
    shortReason: `HTTP ${status}`,
    info: {
      category: 'unknown',
      title: `Máy chủ ${provider.shortName} gặp sự cố (HTTP ${status})`,
      explanation: 'Nhà cung cấp AI đang gặp lỗi tạm thời phía máy chủ. Vui lòng thử lại sau ít phút.',
      providerName: provider.name,
      modelId,
      httpStatus: status,
      rawMessage: body.rawMessage || `HTTP ${status}`,
      attempts: [],
    },
  };
}

function classifyNetworkError(
  err: unknown,
  provider: ProviderConfig,
  modelId: string
): ProviderDiagnosticError {
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const rawMessage = err instanceof Error ? err.message : String(err);
  return new ProviderDiagnosticError(
    {
      category: 'network',
      title: isOffline ? 'Thiết bị đang ngoại tuyến' : `Lỗi kết nối mạng / CORS tới ${provider.shortName}`,
      explanation: isOffline
        ? 'Trình duyệt hiện không có kết nối Internet. Lịch sử cũ vẫn xem được ngoại tuyến, nhưng cần có mạng để gửi yêu cầu AI.'
        : 'Không thể kết nối trực tiếp tới máy chủ API (có thể do mất mạng, tường lửa, VPN hoặc chính sách CORS của trình duyệt).',
      providerName: provider.name,
      modelId,
      rawMessage,
      attempts: [],
    },
    false
  );
}

function inspectGeminiBlockIn200(
  data: unknown,
  provider: ProviderConfig,
  modelId: string,
  kind: 'chat' | 'image'
): ProviderDiagnosticError | null {
  const payload = data as {
    promptFeedback?: { blockReason?: string; blockReasonMessage?: string };
    candidates?: Array<{ finishReason?: string; finishMessage?: string }>;
  };

  const blockReason = payload?.promptFeedback?.blockReason;
  const finishReason = payload?.candidates?.[0]?.finishReason;
  const safetyCategories = extractGeminiSafetyCategories(payload);

  const isPromptBlocked = Boolean(blockReason && blockReason !== 'BLOCK_REASON_UNSPECIFIED');
  const isFinishBlocked = Boolean(finishReason && GEMINI_BLOCK_FINISH_REASONS.has(finishReason));

  if (!isPromptBlocked && !isFinishBlocked) {
    return null;
  }

  const reasonCode = blockReason || finishReason || 'SAFETY';
  const detailText =
    payload?.promptFeedback?.blockReasonMessage ||
    payload?.candidates?.[0]?.finishMessage ||
    `Gemini blocked response (${reasonCode}${
      safetyCategories.length ? `: ${safetyCategories.join(', ')}` : ''
    })`;

  return new ProviderDiagnosticError(
    {
      category: 'safety',
      title: `Bị chặn bởi bộ lọc an toàn của ${provider.shortName}`,
      explanation:
        kind === 'image'
          ? 'Yêu cầu tạo ảnh chứa nội dung nhạy cảm hoặc bị chính sách an toàn của Gemini chặn. Hệ thống đã dừng thử lại để tránh tốn hạn mức.'
          : 'Yêu cầu hoặc phản hồi đã bị bộ lọc kiểm duyệt nội dung của Gemini chặn. Hãy diễn đạt lại câu hỏi trung tính hơn.',
      providerName: provider.name,
      modelId,
      httpStatus: 200,
      finishReason: finishReason || undefined,
      blockReason: blockReason || undefined,
      safetyCategories: safetyCategories.length > 0 ? safetyCategories : undefined,
      rawMessage: detailText,
      stoppedToSaveCredits: true,
      attempts: [],
    },
    false // CRITICAL ANTI-WASTE RULE: NEVER retry or fall back on safety block!
  );
}

function parseJsonObjectFromText(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const obj = JSON.parse(cleaned);
    return obj && typeof obj === 'object' ? (obj as Record<string, unknown>) : null;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const obj = JSON.parse(match[0]);
      return obj && typeof obj === 'object' ? (obj as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}

async function callSingleJsonPromptWithModel(
  systemInstruction: string,
  userPrompt: string,
  provider: ProviderConfig,
  modelId: string,
  signal?: AbortSignal
): Promise<Record<string, unknown> | null> {
  if (provider.id === 'gemini') {
    const url = `${provider.baseUrl}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(provider.apiKey.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('') || '';
    return parseJsonObjectFromText(text);
  }

  const url = `${provider.baseUrl}/chat/completions`;
  const headers = buildHeaders(provider);
  const isReasoningModel = /^(?:o[134]|gpt-5|openai\/o[134])/i.test(modelId);
  const baseBody: Record<string, unknown> = {
    model: modelId,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: userPrompt },
    ],
  };
  if (!isReasoningModel) {
    baseBody.temperature = 0.1;
  }

  let res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({ ...baseBody, response_format: { type: 'json_object' } }),
  });

  if (!res.ok && res.status === 400) {
    const plainBody = { model: modelId, messages: baseBody.messages };
    res = await fetch(url, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify(plainBody),
    });
  }

  if (!res.ok) return null;
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') return null;
  return parseJsonObjectFromText(content);
}

async function callSingleJsonPrompt(
  systemInstruction: string,
  userPrompt: string,
  provider: ProviderConfig,
  signal?: AbortSignal
): Promise<Record<string, unknown> | null> {
  const chatQueue = resolveModelQueue(provider, 'chat').slice(0, 3);
  for (const modelId of chatQueue) {
    try {
      const result = await callSingleJsonPromptWithModel(
        systemInstruction,
        userPrompt,
        provider,
        modelId,
        signal
      );
      if (result) return result;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
    }
  }
  return null;
}

const UNACCENTED_VIETNAMESE_HINT_REGEX =
  /\b(?:anh|em|co\s+gai|chang\s+trai|nguoi\s+mau|mac|coi|thay|doi|chinh|sua|ve|tao\s+anh|tao\s+hinh|hinh\s+anh|phong\s+canh|toc\s+(?:dai|ngan|den|vang|do)|ao\s+(?:dai|so\s+mi|thun|khoac|tam)|vay|quan|giu\s+nguyen|xoa|them|thanh|tu\s+the|anh\s+sang|phong\s+cach|chat\s+luong|mat\s+dep|khong\s+gian|ban\s+dem|ban\s+ngay|hoang\s+hon|bai\s+bien|ngoai\s+troi|trong\s+nha)\b/i;

const TRANSLATION_REFUSAL_REGEX =
  /^(?:i(?:'m|\s+am)?\s+sorry|i\s+cannot|i\s+can't|i\s+am\s+unable|sorry,\s+i|as\s+an\s+ai|xin\s+lỗi,\s+tôi\s+không\s+thể)/i;

function needsEnglishTranslation(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/[^\x00-\x7F]/.test(trimmed)) return true;
  return UNACCENTED_VIETNAMESE_HINT_REGEX.test(trimmed);
}

function pickFastChatModels(provider: ProviderConfig): string[] {
  const queue = resolveModelQueue(provider, 'chat');
  const fast: string[] = [];
  const rest: string[] = [];
  for (const id of queue) {
    if (/(?:flash|mini|fast|lite|haiku|3b|8b)/i.test(id)) {
      fast.push(id);
    } else {
      rest.push(id);
    }
  }
  return [...fast, ...rest].slice(0, 3);
}

function cleanTranslatedPromptText(raw: string): string {
  let cleaned = raw
    .trim()
    .replace(/^```(?:text|markdown|prompt)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/^(?:english\s+prompt|flux\s+prompt|prompt|translated\s+prompt)\s*:\s*/i, '')
    .trim();

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

async function callFastPlainTextPromptWithModel(
  systemInstruction: string,
  userPrompt: string,
  provider: ProviderConfig,
  modelId: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (provider.id === 'gemini') {
    const url = `${provider.baseUrl}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(provider.apiKey.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 320,
        },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
        ],
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('') || '';
    const cleaned = cleanTranslatedPromptText(text);
    if (!cleaned || TRANSLATION_REFUSAL_REGEX.test(cleaned)) return null;
    return cleaned;
  }

  const url = `${provider.baseUrl}/chat/completions`;
  const headers = buildHeaders(provider);
  const isReasoningModel = /^(?:o[134]|gpt-5|openai\/o[134])/i.test(modelId);
  const body: Record<string, unknown> = {
    model: modelId,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: userPrompt },
    ],
  };
  if (!isReasoningModel) {
    body.temperature = 0.2;
    body.max_tokens = 320;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(body),
  });

  if (!res.ok) return null;
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') return null;
  const cleaned = cleanTranslatedPromptText(content);
  if (!cleaned || TRANSLATION_REFUSAL_REGEX.test(cleaned)) return null;
  return cleaned;
}

const FAL_I2I_TRANSLATION_SYSTEM_PROMPT =
  'Translate and rewrite this image generation/editing request into a descriptive English visual prompt suitable for FLUX image-to-image, describing the desired final appearance, clothing/figure, pose, lighting, and art style clearly. Return ONLY the English prompt.';

const FAL_T2I_TRANSLATION_SYSTEM_PROMPT =
  'Translate and rewrite this image generation/editing request into a descriptive English visual prompt suitable for FLUX, describing the desired final appearance, clothing/figure, pose, lighting, and art style clearly. Return ONLY the English prompt.';

async function translatePromptForFal(
  prompt: string,
  allProviders: Record<ProviderId, ProviderConfig> | undefined,
  isI2I: boolean,
  signal?: AbortSignal,
  onStatusChange?: (label: string) => void
): Promise<{ prompt: string; translatedBy?: string }> {
  const trimmed = prompt.trim();
  if (!needsEnglishTranslation(trimmed)) {
    return { prompt: trimmed };
  }

  const candidates = findConfiguredChatProviders(allProviders);
  if (candidates.length === 0) {
    return { prompt: trimmed };
  }

  const systemInstruction = isI2I
    ? FAL_I2I_TRANSLATION_SYSTEM_PROMPT
    : FAL_T2I_TRANSLATION_SYSTEM_PROMPT;

  for (const translator of candidates) {
    onStatusChange?.(`Đang dịch prompt sang tiếng Anh (${translator.shortName})...`);
    const fastModels = pickFastChatModels(translator);
    for (const modelId of fastModels) {
      try {
        const translated = await callFastPlainTextPromptWithModel(
          systemInstruction,
          trimmed,
          translator,
          modelId,
          signal
        );
        if (translated) {
          return { prompt: translated, translatedBy: translator.shortName };
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
      }
    }
  }

  return { prompt: trimmed };
}

async function translateImagePromptIfNeeded(
  prompt: string,
  provider: ProviderConfig,
  signal?: AbortSignal
): Promise<string> {
  const trimmed = prompt.trim();
  if (!needsEnglishTranslation(trimmed)) {
    return trimmed;
  }

  const systemPrompt = `Translate the user's image description into a clear, detailed English visual prompt suitable for modern AI image generation models. Preserve all details, style, lighting, and subject.
Reply ONLY with valid JSON: {"imagePrompt": "your detailed English prompt"}`;

  try {
    const result = await callSingleJsonPrompt(systemPrompt, trimmed, provider, signal);
    if (result && typeof result.imagePrompt === 'string' && result.imagePrompt.trim()) {
      return result.imagePrompt.trim();
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
  }

  return trimmed;
}

const POSSIBLE_IMAGE_INTENT_HINT_REGEX =
  /(?:vẽ|tạo\s+ảnh|tạo\s+hình|tạo\s+tranh|tạo\s+logo|tạo\s+poster|tạo\s+banner|tạo\s+avatar|hình\s+ảnh|bức\s+tranh|minh\s+họa|thiết\s+kế\s+logo|hình\s+nền|draw|paint|sketch|illustrat|generate\s+(?:an?\s+)?(?:image|photo|picture|art|logo|poster|wallpaper)|create\s+(?:an?\s+)?(?:image|photo|picture|art|logo|poster|wallpaper)|make\s+(?:an?\s+)?(?:image|photo|picture|logo|wallpaper)|render\s+(?:an?\s+)?(?:image|3d|scene)|\/img)/i;

export async function routeAutoIntent(
  userInput: string,
  provider: ProviderConfig,
  signal?: AbortSignal
): Promise<RouteDecision> {
  const fastPrefix = checkFastImagePrefix(userInput);
  if (fastPrefix.matched) {
    const translated = await translateImagePromptIfNeeded(
      fastPrefix.cleanedPrompt,
      provider,
      signal
    );
    return { intent: 'image', imagePrompt: translated };
  }

  // Fast-path pure chat queries with zero image keywords -> saves 1 full LLM round-trip & 50% quota!
  if (!POSSIBLE_IMAGE_INTENT_HINT_REGEX.test(userInput)) {
    return { intent: 'chat' };
  }

  const systemPrompt = `You are a strict intent router for an AI chat and image generation app.
Determine whether the user wants to generate/draw/create an image ("image") or have a text conversation ("chat").
Reply ONLY with a valid JSON object matching this exact schema:
{"intent": "chat" | "image", "imagePrompt": "detailed English visual prompt if intent is image, otherwise empty string"}
If the user writes in Vietnamese asking to draw, paint, illustrate, or generate a picture/photo/logo/artwork, set intent to "image" and translate + enrich their request into a crisp, vivid English visual prompt in "imagePrompt". Otherwise set intent to "chat".`;

  try {
    const result = await callSingleJsonPrompt(systemPrompt, userInput, provider, signal);
    if (result && result.intent === 'image') {
      const englishPrompt =
        typeof result.imagePrompt === 'string' && result.imagePrompt.trim()
          ? result.imagePrompt.trim()
          : userInput.trim();
      return { intent: 'image', imagePrompt: englishPrompt };
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
  }

  return { intent: 'chat' };
}

/**
 * Single-model Chat execution with detailed diagnostic classification.
 */
async function sendChatWithModel(
  messages: ChatMessage[],
  provider: ProviderConfig,
  modelId: string,
  extractedVideoFramesMap?: Map<string, string[]>,
  signal?: AbortSignal
): Promise<string> {
  const cleanHistory = messages.filter(
    (m) =>
      !m.error &&
      (m.content.trim() || m.imagePrompt || (m.attachments && m.attachments.length > 0))
  );

  if (provider.id === 'gemini') {
    const url = `${provider.baseUrl}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(provider.apiKey.trim())}`;

    // Build Gemini contents with non-empty parts and merged consecutive same-role turns
    const rawContents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
    for (const m of cleanHistory) {
      const parts: Array<Record<string, unknown>> = [];

      if (m.attachments && m.attachments.length > 0) {
        for (const att of m.attachments) {
          const parsed = parseDataUrl(att.dataUrl);
          if (parsed.base64) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType || parsed.mimeType,
                data: parsed.base64,
              },
            });
          }
        }
      }

      const textBody =
        m.content.trim() ||
        (m.imagePrompt
          ? `[Đã tạo hình ảnh: ${m.imagePrompt}]`
          : m.attachments && m.attachments.length > 0
            ? 'Hãy mô tả và phân tích nội dung tệp đính kèm này bằng tiếng Việt.'
            : '');

      if (textBody) {
        parts.push({ text: textBody });
      }

      if (parts.length === 0) continue;

      const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
      const prev = rawContents[rawContents.length - 1];
      if (prev && prev.role === role) {
        prev.parts.push(...parts);
      } else {
        rawContents.push({ role, parts });
      }
    }

    // Gemini requires the first turn to be 'user'
    while (rawContents.length > 0 && rawContents[0].role !== 'user') {
      rawContents.shift();
    }
    const contents = rawContents;

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ contents }),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw classifyNetworkError(err, provider, modelId);
    }

    if (!response.ok) {
      const body = await parseApiErrorBody(response);
      const { info, shouldFallback } = classifyHttpDiagnostic({
        status: response.status,
        body,
        provider,
        modelId,
        kind: 'chat',
      });
      throw new ProviderDiagnosticError(info, shouldFallback);
    }

    const data = await response.json();
    const blockError = inspectGeminiBlockIn200(data, provider, modelId, 'chat');
    if (blockError) throw blockError;

    const parts = data?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      const text = parts
        .map((p: { text?: string }) => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim();
      if (text) return text;
    }

    throw new ProviderDiagnosticError(
      {
        category: 'unknown',
        title: `Phản hồi trống từ ${provider.shortName}`,
        explanation: 'API trả về 200 OK nhưng không có nội dung văn bản.',
        providerName: provider.name,
        modelId,
        httpStatus: 200,
        finishReason: data?.candidates?.[0]?.finishReason,
        rawMessage: JSON.stringify(data).slice(0, 400),
        attempts: [],
      },
      true
    );
  }

  // Grok / OpenAI / OpenRouter / Venice: /chat/completions with multimodal content array
  const url = `${provider.baseUrl}/chat/completions`;
  const apiMessages = cleanHistory.map((m) => {
    const hasAttachments = m.role === 'user' && Boolean(m.attachments && m.attachments.length > 0);
    if (!hasAttachments) {
      return {
        role: m.role,
        content: m.content.trim() || (m.imagePrompt ? `[Đã tạo hình ảnh: ${m.imagePrompt}]` : ''),
      };
    }

    const contentParts: Array<Record<string, unknown>> = [];
    let extractedVideoCount = 0;
    let totalFramesAdded = 0;

    for (const att of m.attachments!) {
      if (att.type === 'image') {
        contentParts.push({
          type: 'image_url',
          image_url: { url: att.dataUrl },
        });
      } else if (att.type === 'video') {
        const frames = extractedVideoFramesMap?.get(att.id) || [];
        if (frames.length > 0) {
          extractedVideoCount += 1;
          totalFramesAdded += frames.length;
          for (const frameUrl of frames) {
            contentParts.push({
              type: 'image_url',
              image_url: { url: frameUrl },
            });
          }
        } else if (att.posterDataUrl) {
          extractedVideoCount += 1;
          totalFramesAdded += 1;
          contentParts.push({
            type: 'image_url',
            image_url: { url: att.posterDataUrl },
          });
        }
      }
    }

    const baseText =
      m.content.trim() || 'Hãy mô tả và phân tích chi tiết nội dung hình ảnh/video đính kèm này bằng tiếng Việt.';
    const videoNote =
      extractedVideoCount > 0
        ? `\n\n[Lưu ý hệ thống: Người dùng đã đính kèm ${extractedVideoCount} video. ${totalFramesAdded} khung hình đại diện cách đều nhau đã được trích xuất tự động từ video để phân tích thị giác.]`
        : '';

    contentParts.unshift({
      type: 'text',
      text: `${baseText}${videoNote}`,
    });

    return {
      role: m.role,
      content: contentParts,
    };
  });

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(provider),
      signal,
      body: JSON.stringify({ model: modelId, messages: apiMessages }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw classifyNetworkError(err, provider, modelId);
  }

  if (!response.ok) {
    const body = await parseApiErrorBody(response);
    const { info, shouldFallback } = classifyHttpDiagnostic({
      status: response.status,
      body,
      provider,
      modelId,
      kind: 'chat',
    });
    throw new ProviderDiagnosticError(info, shouldFallback);
  }

  const data = await response.json();
  const choice = data?.choices?.[0];
  const finishReason = choice?.finish_reason;
  if (finishReason === 'content_filter' || finishReason === 'safety') {
    throw new ProviderDiagnosticError(
      {
        category: 'safety',
        title: `Bị chặn bởi bộ lọc an toàn của ${provider.shortName}`,
        explanation:
          'Nội dung phản hồi đã bị bộ lọc kiểm duyệt của nhà cung cấp chặn. Hệ thống đã dừng thử lại tự động.',
        providerName: provider.name,
        modelId,
        httpStatus: 200,
        finishReason,
        rawMessage: `finish_reason: ${finishReason}`,
        stoppedToSaveCredits: true,
        attempts: [],
      },
      false
    );
  }

  const content = choice?.message?.content;
  if (typeof content === 'string' && content.trim()) {
    return content.trim();
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part: { type?: string; text?: string }) => (part.type === 'text' ? part.text || '' : ''))
      .join('')
      .trim();
    if (joined) return joined;
  }

  throw new ProviderDiagnosticError(
    {
      category: 'unknown',
      title: `Phản hồi trống từ ${provider.shortName}`,
      explanation: 'API không trả về nội dung văn bản hợp lệ.',
      providerName: provider.name,
      modelId,
      httpStatus: 200,
      finishReason,
      rawMessage: JSON.stringify(data).slice(0, 400),
      attempts: [],
    },
    true
  );
}

/**
 * Single-model Image execution with detailed diagnostic classification.
 */
async function sendImageWithModel(
  prompt: string,
  provider: ProviderConfig,
  modelId: string,
  aspectRatio: ImageAspectRatio,
  referenceImage?: MessageAttachment,
  signal?: AbortSignal,
  falStrength?: number
): Promise<{
  imageDataUrl: string;
  caption?: string;
  effectiveModelId?: string;
  endpointUrl?: string;
  appliedStrength?: number;
  appliedImageSizeLabel?: string;
}> {
  const aspectOpt = getAspectOption(aspectRatio);

  // 0A. Fal.ai (FLUX Text-to-Image, Image-to-Image, and LoRA endpoints)
  if (provider.id === 'fal') {
    const rawCleanPath = modelId.replace(/^\/+/, '').trim();
    const isI2I = Boolean(referenceImage);
    const isLoraEndpoint = /lora/i.test(rawCleanPath);
    const clampedStrength = clampFalStrength(falStrength);

    // Force strict Fal.ai Image-to-Image routing whenever a reference image is attached:
    // - LoRA enabled -> fal-ai/flux-lora/image-to-image
    // - Default -> fal-ai/flux/dev/image-to-image
    const effectiveFalPath = isI2I
      ? isLoraEndpoint
        ? 'fal-ai/flux-lora/image-to-image'
        : 'fal-ai/flux/dev/image-to-image'
      : rawCleanPath;

    const url = `${provider.baseUrl}/${effectiveFalPath}`;
    const headers = buildHeaders(provider);
    const defaultSteps = isI2I ? 28 : /schnell/i.test(effectiveFalPath) ? 4 : 28;
    const isMinimalFalSchema = !isI2I && /flux-pro|kontext|ultra/i.test(effectiveFalPath);

    // Verify reference image data URL & match output image_size to the uploaded image's aspect ratio
    let i2iCustomSize: { width: number; height: number } | null = null;
    let i2iPresetSize:
      | 'square_hd'
      | 'portrait_4_3'
      | 'portrait_16_9'
      | 'landscape_4_3'
      | 'landscape_16_9' = aspectOpt.falImageSize;

    if (isI2I && referenceImage) {
      if (!referenceImage.dataUrl || !referenceImage.dataUrl.trim()) {
        throw new ProviderDiagnosticError(
          {
            category: 'unknown',
            title: 'Thiếu dữ liệu ảnh tham chiếu (image_url)',
            explanation:
              'Không đọc được dữ liệu Data URL của ảnh đính kèm để gửi tới Fal.ai Image-to-Image. Hãy xoá ảnh đính kèm và tải lại.',
            providerName: provider.name,
            modelId: effectiveFalPath,
            endpointUrl: url,
            rawMessage: 'referenceImage.dataUrl is empty',
            attempts: [],
          },
          false
        );
      }

      let refW = referenceImage.width;
      let refH = referenceImage.height;
      if (!refW || !refH) {
        const measured = await getImageDimensionsFromDataUrl(referenceImage.dataUrl);
        if (measured) {
          refW = measured.width;
          refH = measured.height;
        }
      }

      if (refW && refH) {
        i2iCustomSize = computeFalImageSizeForAspect(refW, refH);
        i2iPresetSize = closestFalAspectPreset(refW, refH);
      } else {
        i2iCustomSize = { width: aspectOpt.width, height: aspectOpt.height };
      }
    }

    const appliedImageSizeLabel = isI2I
      ? i2iCustomSize
        ? `${i2iCustomSize.width}×${i2iCustomSize.height}`
        : i2iPresetSize
      : `${aspectOpt.width}×${aspectOpt.height}`;

    // Guaranteed strict boolean `enable_safety_checker: false` on EVERY Fal.ai request (T2I, I2I, LoRA)
    const buildFalRequestBody = (
      steps: number,
      options?: {
        minimalT2I?: boolean;
        i2iSizeMode?: 'custom' | 'preset' | 'omit';
      }
    ): Record<string, unknown> => {
      if (isI2I && referenceImage) {
        const sizeMode = options?.i2iSizeMode ?? 'custom';
        const payload: Record<string, unknown> = {
          prompt,
          image_url: referenceImage.dataUrl,
          strength: clampedStrength,
          num_inference_steps: steps,
          guidance_scale: 3.5,
          num_images: 1,
          output_format: 'png',
        };
        if (sizeMode === 'custom' && i2iCustomSize) {
          payload.image_size = i2iCustomSize;
        } else if (sizeMode === 'preset') {
          payload.image_size = i2iPresetSize;
        }
        // Always explicitly enforce strict boolean `false`
        payload.enable_safety_checker = false;
        return payload;
      }

      const payload: Record<string, unknown> = options?.minimalT2I
        ? {
            prompt,
            image_size: aspectOpt.falImageSize,
            output_format: 'png',
          }
        : {
            prompt,
            image_size: aspectOpt.falImageSize,
            num_inference_steps: steps,
            guidance_scale: 3.5,
            num_images: 1,
            output_format: 'png',
          };

      // Always explicitly enforce strict boolean `false`
      payload.enable_safety_checker = false;
      return payload;
    };

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify(
          buildFalRequestBody(defaultSteps, {
            minimalT2I: isMinimalFalSchema,
            i2iSizeMode: 'custom',
          })
        ),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw classifyNetworkError(err, provider, effectiveFalPath);
    }

    // Retry cleanly on schema parameter mismatch (never retrying content/safety blocks)
    if (!response.ok && (response.status === 422 || response.status === 400)) {
      const body = await parseApiErrorBody(response);
      const isPolicyOrSafety =
        /content_policy_violation|content_checker|nsfw|safety|moderation|prohibited/i.test(
          `${body.errorCode} ${body.errorType} ${body.rawMessage}`
        );

      if (isPolicyOrSafety) {
        const { info, shouldFallback } = classifyHttpDiagnostic({
          status: response.status,
          body,
          provider,
          modelId: effectiveFalPath,
          endpointUrl: url,
          kind: 'image',
        });
        info.endpointUrl = url;
        throw new ProviderDiagnosticError(info, shouldFallback);
      }

      if (isI2I && /image_size|extra_forbidden|unexpected/i.test(body.rawMessage)) {
        // Retry I2I with aspect-matched preset string first, keeping image_url, strength, steps, guidance_scale & enable_safety_checker: false
        try {
          response = await fetch(url, {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify(buildFalRequestBody(defaultSteps, { i2iSizeMode: 'preset' })),
          });
          if (!response.ok && (response.status === 422 || response.status === 400)) {
            const presetErr = await parseApiErrorBody(response);
            if (/image_size|extra_forbidden|unexpected/i.test(presetErr.rawMessage)) {
              response = await fetch(url, {
                method: 'POST',
                headers,
                signal,
                body: JSON.stringify(buildFalRequestBody(defaultSteps, { i2iSizeMode: 'omit' })),
              });
            } else {
              const { info, shouldFallback } = classifyHttpDiagnostic({
                status: response.status,
                body: presetErr,
                provider,
                modelId: effectiveFalPath,
                endpointUrl: url,
                kind: 'image',
              });
              info.endpointUrl = url;
              throw new ProviderDiagnosticError(info, shouldFallback);
            }
          }
        } catch (err) {
          if (err instanceof ProviderDiagnosticError) throw err;
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          throw classifyNetworkError(err, provider, effectiveFalPath);
        }
      } else if (!isI2I && /num_inference_steps|less_than_equal|max.*step/i.test(body.rawMessage)) {
        try {
          response = await fetch(url, {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify(buildFalRequestBody(4, { minimalT2I: false })),
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          throw classifyNetworkError(err, provider, effectiveFalPath);
        }
      } else if (
        !isI2I &&
        !isMinimalFalSchema &&
        /extra_forbidden|unexpected|validation|guidance_scale|strength|image_size/i.test(
          body.rawMessage
        )
      ) {
        try {
          response = await fetch(url, {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify(buildFalRequestBody(defaultSteps, { minimalT2I: true })),
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          throw classifyNetworkError(err, provider, effectiveFalPath);
        }
      } else {
        const { info, shouldFallback } = classifyHttpDiagnostic({
          status: response.status,
          body,
          provider,
          modelId: effectiveFalPath,
          endpointUrl: url,
          kind: 'image',
        });
        info.endpointUrl = url;
        throw new ProviderDiagnosticError(info, shouldFallback);
      }
    }

    if (!response.ok) {
      const body = await parseApiErrorBody(response);
      const { info, shouldFallback } = classifyHttpDiagnostic({
        status: response.status,
        body,
        provider,
        modelId: effectiveFalPath,
        endpointUrl: url,
        kind: 'image',
      });
      info.endpointUrl = url;
      throw new ProviderDiagnosticError(info, shouldFallback);
    }

    const data = await response.json();

    // Explicitly detect Fal.ai `has_nsfw_concepts` flag in HTTP 200 JSON responses
    const nsfwFlags = Array.isArray(data?.has_nsfw_concepts)
      ? data.has_nsfw_concepts
      : typeof data?.has_nsfw_concepts === 'boolean'
        ? [data.has_nsfw_concepts]
        : [];
    if (nsfwFlags.some(Boolean)) {
      throw new ProviderDiagnosticError(
        {
          category: 'safety',
          title: `Fal.ai gắn cờ kiểm duyệt (has_nsfw_concepts)`,
          explanation: `Endpoint "${effectiveFalPath}" trả về has_nsfw_concepts: ${JSON.stringify(data.has_nsfw_concepts)} dù đã gửi "enable_safety_checker": false. Một số model thương mại (như flux-pro) vẫn bật bộ lọc bắt buộc ở phía máy chủ — hãy chuyển sang "fal-ai/flux/dev", "fal-ai/flux/schnell" hoặc "fal-ai/flux-lora".`,
          providerName: provider.name,
          modelId: effectiveFalPath,
          endpointUrl: url,
          httpStatus: 200,
          blockReason: `has_nsfw_concepts: ${JSON.stringify(data.has_nsfw_concepts)}`,
          rawMessage: `Endpoint: ${url}\nhas_nsfw_concepts: ${JSON.stringify(data.has_nsfw_concepts)}\nRequest sent: enable_safety_checker: false`,
          stoppedToSaveCredits: true,
          attempts: [],
        },
        false
      );
    }

    const firstImage = Array.isArray(data?.images) ? data.images[0] : data?.image;
    const rawUrl = typeof firstImage?.url === 'string' ? firstImage.url : '';
    if (rawUrl) {
      const base64DataUrl = await fetchImageUrlAsBase64(rawUrl, signal);
      return {
        imageDataUrl: base64DataUrl,
        effectiveModelId: effectiveFalPath,
        endpointUrl: url,
        appliedStrength: isI2I ? clampedStrength : undefined,
        appliedImageSizeLabel,
      };
    }

    throw new ProviderDiagnosticError(
      {
        category: 'unknown',
        title: `Không nhận được ảnh từ ${provider.shortName}`,
        explanation: `API Fal.ai (${effectiveFalPath}) đã phản hồi nhưng không chứa đường dẫn hình ảnh hợp lệ.`,
        providerName: provider.name,
        modelId: effectiveFalPath,
        endpointUrl: url,
        httpStatus: 200,
        rawMessage: JSON.stringify(data).slice(0, 400),
        attempts: [],
      },
      true
    );
  }

  // 0B. Venice AI (native /image/generate with safe_mode: false, fallback to /images/generations)
  if (provider.id === 'venice') {
    const headers = buildHeaders(provider);
    const nativeUrl = `${provider.baseUrl}/image/generate`;
    const compatUrl = `${provider.baseUrl}/images/generations`;

    let response: Response;
    try {
      response = await fetch(nativeUrl, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          model: modelId,
          prompt,
          width: aspectOpt.width,
          height: aspectOpt.height,
          safe_mode: false,
          return_binary: false,
          hide_watermark: true,
        }),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw classifyNetworkError(err, provider, modelId);
    }

    // Fallback to OpenAI-compatible /images/generations if native /image/generate is unavailable
    if (!response.ok && (response.status === 404 || response.status === 405)) {
      try {
        response = await fetch(compatUrl, {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({
            model: modelId,
            prompt,
            safe_mode: false,
            return_binary: false,
          }),
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        throw classifyNetworkError(err, provider, modelId);
      }
    } else if (!response.ok && (response.status === 400 || response.status === 422)) {
      const body = await parseApiErrorBody(response);
      if (/width|height|dimension|size|hide_watermark/i.test(body.rawMessage)) {
        try {
          response = await fetch(nativeUrl, {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify({
              model: modelId,
              prompt,
              safe_mode: false,
              return_binary: false,
            }),
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          throw classifyNetworkError(err, provider, modelId);
        }
      } else {
        const { info, shouldFallback } = classifyHttpDiagnostic({
          status: response.status,
          body,
          provider,
          modelId,
          kind: 'image',
        });
        throw new ProviderDiagnosticError(info, shouldFallback);
      }
    }

    if (!response.ok) {
      const body = await parseApiErrorBody(response);
      const { info, shouldFallback } = classifyHttpDiagnostic({
        status: response.status,
        body,
        provider,
        modelId,
        kind: 'image',
      });
      throw new ProviderDiagnosticError(info, shouldFallback);
    }

    const data = await response.json();
    const item = Array.isArray(data?.data) ? data.data[0] : null;
    if (item?.b64_json && typeof item.b64_json === 'string') {
      const raw = item.b64_json;
      return {
        imageDataUrl: raw.startsWith('data:image/') ? raw : `data:image/png;base64,${raw}`,
        caption: item.revised_prompt,
      };
    }
    if (item?.url && typeof item.url === 'string') {
      const base64DataUrl = await fetchImageUrlAsBase64(item.url, signal);
      return { imageDataUrl: base64DataUrl, caption: item.revised_prompt };
    }
    if (Array.isArray(data?.images) && typeof data.images[0] === 'string' && data.images[0]) {
      const raw = data.images[0];
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        const base64DataUrl = await fetchImageUrlAsBase64(raw, signal);
        return { imageDataUrl: base64DataUrl };
      }
      return {
        imageDataUrl: raw.startsWith('data:image/') ? raw : `data:image/png;base64,${raw}`,
      };
    }

    throw new ProviderDiagnosticError(
      {
        category: 'unknown',
        title: `Không nhận được dữ liệu hình ảnh từ ${provider.shortName}`,
        explanation: 'Venice AI đã phản hồi nhưng không chứa ảnh Base64 hoặc URL hợp lệ.',
        providerName: provider.name,
        modelId,
        httpStatus: 200,
        rawMessage: JSON.stringify(data).slice(0, 400),
        attempts: [],
      },
      true
    );
  }

  // 1. Google Gemini Image Generation (supports both :generateContent & Imagen :predict)
  if (provider.id === 'gemini') {
    const isImagenPredict = modelId.toLowerCase().startsWith('imagen');

    if (isImagenPredict) {
      const url = `${provider.baseUrl}/models/${encodeURIComponent(modelId)}:predict?key=${encodeURIComponent(provider.apiKey.trim())}`;
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            instances: [{ prompt }],
            parameters: { sampleCount: 1, aspectRatio },
          }),
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        throw classifyNetworkError(err, provider, modelId);
      }

      if (!response.ok) {
        const body = await parseApiErrorBody(response);
        const { info, shouldFallback } = classifyHttpDiagnostic({
          status: response.status,
          body,
          provider,
          modelId,
          kind: 'image',
        });
        throw new ProviderDiagnosticError(info, shouldFallback);
      }

      const data = await response.json();
      const pred = data?.predictions?.[0];
      if (pred?.bytesBase64Encoded) {
        const mime = pred.mimeType || 'image/png';
        return { imageDataUrl: `data:${mime};base64,${pred.bytesBase64Encoded}` };
      }
      if (pred?.raiFilteredReason) {
        throw new ProviderDiagnosticError(
          {
            category: 'safety',
            title: `Bị chặn bởi bộ lọc an toàn của ${provider.shortName}`,
            explanation:
              'Prompt chứa nội dung nhạy cảm hoặc vi phạm chính sách tạo ảnh của Imagen. Hệ thống đã dừng thử lại để tránh tốn credit.',
            providerName: provider.name,
            modelId,
            httpStatus: 200,
            blockReason: 'IMAGE_SAFETY',
            rawMessage: String(pred.raiFilteredReason),
            stoppedToSaveCredits: true,
            attempts: [],
          },
          false
        );
      }
      throw new ProviderDiagnosticError(
        {
          category: 'model_unavailable',
          title: `Không nhận được dữ liệu ảnh từ ${modelId}`,
          explanation: 'Model Imagen không trả về dữ liệu hình ảnh.',
          providerName: provider.name,
          modelId,
          httpStatus: 200,
          rawMessage: JSON.stringify(data).slice(0, 400),
          attempts: [],
        },
        true
      );
    }

    // Standard Gemini image generation & image editing via :generateContent
    // Always request ['TEXT', 'IMAGE'] since Gemini image models require both modalities
    const url = `${provider.baseUrl}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(provider.apiKey.trim())}`;
    const geminiParts: Array<Record<string, unknown>> = [];
    if (referenceImage) {
      const parsedRef = parseDataUrl(referenceImage.dataUrl);
      geminiParts.push({
        inlineData: {
          mimeType: referenceImage.mimeType || parsedRef.mimeType,
          data: parsedRef.base64,
        },
      });
    }
    geminiParts.push({ text: prompt });

    const makeGeminiImageBody = (withAspectConfig: boolean) => ({
      contents: [{ parts: geminiParts }],
      generationConfig: withAspectConfig
        ? {
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig: { aspectRatio },
          }
        : {
            responseModalities: ['TEXT', 'IMAGE'],
          },
    });

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify(makeGeminiImageBody(true)),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw classifyNetworkError(err, provider, modelId);
    }

    // Older Gemini preview models may not recognize imageConfig; retry once without imageConfig
    if (!response.ok && response.status === 400) {
      const body = await parseApiErrorBody(response);
      if (/imageConfig|aspectRatio|Unknown name/i.test(body.rawMessage)) {
        try {
          response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify(makeGeminiImageBody(false)),
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          throw classifyNetworkError(err, provider, modelId);
        }
      } else {
        const { info, shouldFallback } = classifyHttpDiagnostic({
          status: response.status,
          body,
          provider,
          modelId,
          kind: 'image',
        });
        throw new ProviderDiagnosticError(info, shouldFallback);
      }
    }

    if (!response.ok) {
      const body = await parseApiErrorBody(response);
      const { info, shouldFallback } = classifyHttpDiagnostic({
        status: response.status,
        body,
        provider,
        modelId,
        kind: 'image',
      });
      throw new ProviderDiagnosticError(info, shouldFallback);
    }

    const data = await response.json();
    const blockError = inspectGeminiBlockIn200(data, provider, modelId, 'image');
    if (blockError) throw blockError;

    const parts = data?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      let captionText = '';
      for (const part of parts) {
        const inline = part.inlineData || part.inline_data;
        if (inline && typeof inline.data === 'string') {
          const mimeType = inline.mimeType || inline.mime_type || 'image/png';
          return {
            imageDataUrl: `data:${mimeType};base64,${inline.data}`,
            caption: captionText || undefined,
          };
        }
        if (typeof part.text === 'string') {
          captionText += part.text;
        }
      }
    }

    throw new ProviderDiagnosticError(
      {
        category: 'model_unavailable',
        title: `Model ${modelId} không trả về hình ảnh`,
        explanation:
          'Model đã phản hồi 200 OK nhưng không xuất dữ liệu ảnh (có thể model chỉ hỗ trợ văn bản hoặc từ chối yêu cầu).',
        providerName: provider.name,
        modelId,
        httpStatus: 200,
        finishReason: data?.candidates?.[0]?.finishReason,
        rawMessage: JSON.stringify(data).slice(0, 400),
        attempts: [],
      },
      true
    );
  }

  // 2. OpenRouter Image Generation & Editing (chat/completions modalities with fallback to /images/generations)
  if (provider.id === 'openrouter') {
    const chatUrl = `${provider.baseUrl}/chat/completions`;
    const userContent = referenceImage
      ? [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: referenceImage.dataUrl } },
        ]
      : prompt;
    let response: Response;
    try {
      response = await fetch(chatUrl, {
        method: 'POST',
        headers: buildHeaders(provider),
        signal,
        body: JSON.stringify({
          model: modelId,
          messages: [{ role: 'user', content: userContent }],
          modalities: ['image', 'text'],
        }),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw classifyNetworkError(err, provider, modelId);
    }

    if (response.ok) {
      const data = await response.json();
      const choice = data?.choices?.[0];
      if (choice?.finish_reason === 'content_filter' || choice?.finish_reason === 'safety') {
        throw new ProviderDiagnosticError(
          {
            category: 'safety',
            title: `Bị chặn bởi bộ lọc an toàn của ${provider.shortName}`,
            explanation:
              'Prompt chứa nội dung nhạy cảm hoặc vi phạm chính sách tạo ảnh. Hệ thống đã dừng thử lại để tránh tốn credit.',
            providerName: provider.name,
            modelId,
            httpStatus: 200,
            finishReason: choice.finish_reason,
            rawMessage: `finish_reason: ${choice.finish_reason}`,
            stoppedToSaveCredits: true,
            attempts: [],
          },
          false
        );
      }

      const message = choice?.message;
      if (Array.isArray(message?.images) && message.images.length > 0) {
        const firstImg = message.images[0];
        const imgUrl = firstImg?.image_url?.url || firstImg?.url;
        if (typeof imgUrl === 'string' && imgUrl) {
          const permanentUrl = await fetchImageUrlAsBase64(imgUrl, signal);
          return {
            imageDataUrl: permanentUrl,
            caption: typeof message.content === 'string' ? message.content.trim() : undefined,
          };
        }
      }
      if (typeof message?.content === 'string') {
        const dataUriMatch = message.content.match(
          /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/
        );
        if (dataUriMatch) return { imageDataUrl: dataUriMatch[0] };
        const mdUrlMatch = message.content.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/);
        if (mdUrlMatch) {
          const permanentUrl = await fetchImageUrlAsBase64(mdUrlMatch[1], signal);
          return { imageDataUrl: permanentUrl };
        }
      }
    } else {
      const body = await parseApiErrorBody(response);
      const { info, shouldFallback } = classifyHttpDiagnostic({
        status: response.status,
        body,
        provider,
        modelId,
        kind: 'image',
      });
      // Immediately propagate non-fallback errors (safety, billing, auth)
      if (!shouldFallback || response.status === 429 || response.status === 404) {
        throw new ProviderDiagnosticError(info, shouldFallback);
      }
    }
  }

  // 3A. OpenAI Image Editing (/images/edits) when a reference image is attached
  if (provider.id === 'openai' && referenceImage) {
    try {
      const refBlob = await (await fetch(referenceImage.dataUrl)).blob();
      const formData = new FormData();
      formData.append('model', modelId);
      formData.append('prompt', prompt);
      formData.append('n', '1');
      formData.append('image', refBlob, referenceImage.name || 'reference.png');

      const editRes = await fetch(`${provider.baseUrl}/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${provider.apiKey.trim()}` },
        signal,
        body: formData,
      });

      if (editRes.ok) {
        const editData = await editRes.json();
        const editItem = Array.isArray(editData?.data) ? editData.data[0] : null;
        if (editItem?.b64_json && typeof editItem.b64_json === 'string') {
          const raw = editItem.b64_json;
          return {
            imageDataUrl: raw.startsWith('data:image/') ? raw : `data:image/png;base64,${raw}`,
            caption: editItem.revised_prompt,
          };
        }
        if (editItem?.url && typeof editItem.url === 'string') {
          const base64DataUrl = await fetchImageUrlAsBase64(editItem.url, signal);
          return { imageDataUrl: base64DataUrl, caption: editItem.revised_prompt };
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Fall through cleanly to /images/generations if model does not support /images/edits
    }
  }

  // 3. Grok / OpenAI (and OpenRouter fallback): POST /images/generations
  const url = `${provider.baseUrl}/images/generations`;
  const headers = buildHeaders(provider);
  const isGptImage = /gpt-image/i.test(modelId);
  const isDalle3 = /dall-e-3/i.test(modelId);

  const initialPayload: Record<string, unknown> = {
    model: modelId,
    prompt,
    n: 1,
  };
  if (!isGptImage) {
    initialPayload.response_format = 'b64_json';
  }
  if (isGptImage) {
    initialPayload.size =
      aspectRatio === '3:4' || aspectRatio === '9:16'
        ? '1024x1536'
        : aspectRatio === '4:3' || aspectRatio === '16:9'
          ? '1536x1024'
          : '1024x1024';
  } else if (isDalle3) {
    initialPayload.size =
      aspectRatio === '3:4' || aspectRatio === '9:16'
        ? '1024x1792'
        : aspectRatio === '4:3' || aspectRatio === '16:9'
          ? '1792x1024'
          : '1024x1024';
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify(initialPayload),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw classifyNetworkError(err, provider, modelId);
  }

  if (!response.ok && response.status === 400) {
    const body = await parseApiErrorBody(response);
    if (/response_format|unknown parameter|size|not supported/i.test(body.rawMessage)) {
      try {
        response = await fetch(url, {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({ model: modelId, prompt, n: 1 }),
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        throw classifyNetworkError(err, provider, modelId);
      }
    } else {
      const { info, shouldFallback } = classifyHttpDiagnostic({
        status: response.status,
        body,
        provider,
        modelId,
        kind: 'image',
      });
      throw new ProviderDiagnosticError(info, shouldFallback);
    }
  }

  if (!response.ok) {
    const body = await parseApiErrorBody(response);
    const { info, shouldFallback } = classifyHttpDiagnostic({
      status: response.status,
      body,
      provider,
      modelId,
      kind: 'image',
    });
    throw new ProviderDiagnosticError(info, shouldFallback);
  }

  const data = await response.json();
  const item = Array.isArray(data?.data) ? data.data[0] : null;
  if (item?.b64_json && typeof item.b64_json === 'string') {
    const raw = item.b64_json;
    return {
      imageDataUrl: raw.startsWith('data:image/') ? raw : `data:image/png;base64,${raw}`,
      caption: item.revised_prompt,
    };
  }
  if (item?.url && typeof item.url === 'string') {
    const base64DataUrl = await fetchImageUrlAsBase64(item.url, signal);
    return { imageDataUrl: base64DataUrl, caption: item.revised_prompt };
  }

  throw new ProviderDiagnosticError(
    {
      category: 'unknown',
      title: `Không nhận được dữ liệu hình ảnh từ ${provider.shortName}`,
      explanation: 'API đã phản hồi nhưng không chứa ảnh Base64 hoặc URL hợp lệ.',
      providerName: provider.name,
      modelId,
      httpStatus: 200,
      rawMessage: JSON.stringify(data).slice(0, 400),
      attempts: [],
    },
    true
  );
}

function summarizeShortReason(info: DiagnosticErrorInfo): string {
  const codePrefix = info.httpStatus ? `${info.httpStatus} ` : '';
  switch (info.category) {
    case 'safety':
      return `${codePrefix}Bị chặn an toàn`.trim();
    case 'rate_limit':
      return `${codePrefix}Hết quota/429`.trim();
    case 'billing':
      return `${codePrefix}Hết số dư`.trim();
    case 'auth':
      return `${codePrefix}Lỗi quyền/Key`.trim();
    case 'model_unavailable':
      return `${codePrefix}Không khả dụng`.trim();
    case 'network':
      return 'Lỗi mạng';
    default:
      return `${codePrefix}Lỗi`.trim();
  }
}

/**
 * Orchestrates auto-discovery (if unscanned), smart Fal.ai routing, intent routing,
 * and automatic high-to-low tiered fallback with strict anti-waste safety stopping.
 */
export async function executeUserPrompt(params: {
  userInput: string;
  mode: InputMode;
  aspectRatio: ImageAspectRatio;
  falStrength?: number;
  historyWithUserMessage: ChatMessage[];
  provider: ProviderConfig;
  allProviders?: Record<ProviderId, ProviderConfig>;
  signal?: AbortSignal;
  onStatusChange?: (label: string) => void;
  onModelsDiscovered?: (providerId: ProviderId, discovery: DiscoveryResult) => void;
}): Promise<ExecutionResult> {
  const {
    userInput,
    mode,
    aspectRatio,
    falStrength,
    historyWithUserMessage,
    provider,
    allProviders,
    signal,
    onStatusChange,
    onModelsDiscovered,
  } = params;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ProviderDiagnosticError(
      {
        category: 'network',
        title: 'Thiết bị đang ngoại tuyến',
        explanation:
          'Không có kết nối Internet. Các đoạn chat và hình ảnh cũ vẫn khả dụng ngoại tuyến, vui lòng kết nối mạng để gửi yêu cầu mới.',
        providerName: provider.name,
        rawMessage: 'navigator.onLine === false',
        attempts: [],
      },
      false
    );
  }

  // Identify attachments on the latest user message BEFORE provider routing so Fal.ai I2I is NEVER bypassed
  const lastUserMessage = [...historyWithUserMessage].reverse().find((m) => m.role === 'user');
  const latestAttachments = lastUserMessage?.attachments || [];
  const referenceImage = latestAttachments.find((a) => a.type === 'image');

  // Smart Chat Routing when Fal.ai (image-only provider) is active in Chat mode WITHOUT an attached image.
  // If an image IS attached while Fal.ai is selected, ALWAYS keep Fal.ai and force Image-to-Image!
  let effectiveProvider = provider;
  if (provider.imageOnly && mode === 'chat' && !referenceImage) {
    const chatHelper = findConfiguredChatProvider(allProviders);
    if (chatHelper) {
      effectiveProvider = chatHelper;
      onStatusChange?.(`Đang chuyển chat sang ${chatHelper.shortName}...`);
    } else {
      throw new ProviderDiagnosticError(
        {
          category: 'model_unavailable',
          title: `${provider.name} chỉ hỗ trợ tạo hình ảnh`,
          explanation:
            'Fal.ai là nhà cung cấp chuyên tạo ảnh (FLUX) và không hỗ trợ trả lời văn bản. Hãy chuyển chế độ sang "Auto" hoặc "Tạo ảnh", hoặc thêm API Key Gemini / Grok / OpenAI trong Cài đặt để tự động điều phối phần trò chuyện.',
          providerName: provider.name,
          rawMessage: 'Fal.ai is an image-only provider and no chat provider key is configured.',
          attempts: [],
        },
        false
      );
    }
  }

  if (!effectiveProvider.apiKey.trim()) {
    throw new ProviderDiagnosticError(
      {
        category: 'auth',
        title: `Chưa có API Key cho ${effectiveProvider.name}`,
        explanation:
          'Vui lòng mở "Cài đặt & Sao lưu", dán API Key của bạn để hệ thống tự nhận diện nhà cung cấp và cấu hình model.',
        providerName: effectiveProvider.name,
        rawMessage: 'Missing API Key',
        attempts: [],
      },
      false
    );
  }

  // Step 0: If key has never been scanned (or changed), run a quick model scan first
  if (needsModelScan(effectiveProvider)) {
    try {
      onStatusChange?.('Đang quét model khả dụng...');
      const discovery = await discoverProviderModels(effectiveProvider, signal);
      effectiveProvider = applyDiscoveryToProvider(effectiveProvider, discovery);
      onModelsDiscovered?.(effectiveProvider.id, discovery);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Non-fatal: continue gracefully using default tier fallback list
    }
  }

  // Step 1: Determine intent (Auto / Chat / Image) + Vietnamese->English prompt translation
  let finalIntent: 'chat' | 'image' = mode === 'image' ? 'image' : 'chat';
  let imagePrompt =
    userInput.trim() ||
    (referenceImage ? 'Enhance and creatively restyle this reference image in high quality' : '');
  let promptTranslatedBy: string | undefined;

  if (effectiveProvider.imageOnly) {
    // Fal.ai ALWAYS runs image generation (or forced Image-to-Image when an image is attached)
    finalIntent = 'image';
    const stripped = checkFastImagePrefix(userInput).cleanedPrompt || imagePrompt;
    const translated = await translatePromptForFal(
      stripped,
      allProviders,
      Boolean(referenceImage),
      signal,
      onStatusChange
    );
    imagePrompt = translated.prompt;
    promptTranslatedBy = translated.translatedBy;
  } else if (mode === 'auto') {
    const fastCheck = checkFastImagePrefix(userInput);
    if (latestAttachments.length > 0 && !fastCheck.matched) {
      // When user uploads media without explicit image-gen command, default to multimodal visual Q&A
      finalIntent = 'chat';
    } else {
      onStatusChange?.(fastCheck.matched ? 'Đang chuẩn bị tạo ảnh...' : 'Đang phân tích yêu cầu...');
      const decision = await routeAutoIntent(userInput, effectiveProvider, signal);
      finalIntent = decision.intent;
      if (decision.imagePrompt) imagePrompt = decision.imagePrompt;
    }
  } else if (mode === 'image') {
    onStatusChange?.(referenceImage ? 'Đang chuẩn bị chỉnh sửa ảnh...' : 'Đang chuẩn bị tạo ảnh...');
    const stripped = checkFastImagePrefix(userInput).cleanedPrompt || imagePrompt;
    imagePrompt = await translateImagePromptIfNeeded(stripped, effectiveProvider, signal);
  }

  // Step 1.5: For non-Gemini chat providers, extract 4 keyframes from any attached videos once
  const extractedVideoFramesMap = new Map<string, string[]>();
  if (finalIntent === 'chat' && effectiveProvider.id !== 'gemini') {
    const videoAttachments: MessageAttachment[] = [];
    for (const msg of historyWithUserMessage) {
      if (msg.role === 'user' && msg.attachments) {
        for (const att of msg.attachments) {
          if (att.type === 'video' && !extractedVideoFramesMap.has(att.id)) {
            videoAttachments.push(att);
          }
        }
      }
    }
    if (videoAttachments.length > 0) {
      onStatusChange?.('Đang trích xuất 4 khung hình từ video...');
      for (const vid of videoAttachments) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const frames = await extractVideoKeyframes(vid.dataUrl, 4);
        extractedVideoFramesMap.set(vid.id, frames);
      }
    }
  }

  // Step 2: Resolve high-to-low tiered model queue and execute with automatic fallback
  let modelQueue = resolveModelQueue(effectiveProvider, finalIntent);
  // If Gemini is editing a reference image, prioritize native :generateContent models over Imagen :predict
  if (finalIntent === 'image' && referenceImage && effectiveProvider.id === 'gemini') {
    const nonImagen = modelQueue.filter((m) => !m.toLowerCase().startsWith('imagen'));
    const imagen = modelQueue.filter((m) => m.toLowerCase().startsWith('imagen'));
    modelQueue = [...nonImagen, ...imagen];
  }
  // If Fal.ai is running Image-to-Image, route strictly to the exact I2I endpoint (no duplicate retries)
  if (finalIntent === 'image' && referenceImage && effectiveProvider.id === 'fal') {
    const primaryChoice = modelQueue[0] || effectiveProvider.imageModel || 'fal-ai/flux/dev';
    const isLora = /lora/i.test(primaryChoice);
    modelQueue = isLora
      ? ['fal-ai/flux-lora/image-to-image']
      : ['fal-ai/flux/dev/image-to-image'];
  }

  const attempts: AttemptTraceEntry[] = [];
  let lastDiagnostic: DiagnosticErrorInfo | null = null;

  for (let i = 0; i < modelQueue.length; i++) {
    const modelId = modelQueue[i];
    const isFallbackAttempt = i > 0;

    onStatusChange?.(
      isFallbackAttempt
        ? `Tự động hạ cấp sang ${modelId}...`
        : finalIntent === 'image'
          ? referenceImage
            ? `Đang chỉnh sửa ảnh (${modelId})...`
            : `Đang tạo ảnh (${modelId})...`
          : `Đang trả lời (${modelId})...`
    );

    try {
      if (finalIntent === 'image') {
        const {
          imageDataUrl,
          effectiveModelId,
          endpointUrl,
          appliedStrength,
          appliedImageSizeLabel,
        } = await sendImageWithModel(
          imagePrompt,
          effectiveProvider,
          modelId,
          aspectRatio,
          referenceImage,
          signal,
          falStrength
        );
        const resolvedModelId = effectiveModelId || modelId;
        attempts.push({
          modelId: resolvedModelId,
          outcome: 'success',
          shortReason: 'Thành công',
        });
        return {
          intent: 'image',
          text: '',
          imageDataUrl,
          imagePrompt,
          imageEndpoint: endpointUrl,
          imageStrength: appliedStrength,
          imageSizeLabel: appliedImageSizeLabel,
          promptTranslatedBy,
          modelId: resolvedModelId,
          effectiveProviderId: effectiveProvider.id,
          fellBack: isFallbackAttempt,
          fallbackFromModel: isFallbackAttempt ? modelQueue[0] : undefined,
          attemptTrace: attempts,
        };
      }

      const replyText = await sendChatWithModel(
        historyWithUserMessage,
        effectiveProvider,
        modelId,
        extractedVideoFramesMap,
        signal
      );
      attempts.push({
        modelId,
        outcome: 'success',
        shortReason: 'Thành công',
      });
      return {
        intent: 'chat',
        text: replyText,
        modelId,
        effectiveProviderId: effectiveProvider.id,
        fellBack: isFallbackAttempt,
        fallbackFromModel: isFallbackAttempt ? modelQueue[0] : undefined,
        attemptTrace: attempts,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;

      if (err instanceof ProviderDiagnosticError) {
        attempts.push({
          modelId: err.info.modelId || modelId,
          outcome: 'error',
          httpStatus: err.info.httpStatus,
          shortReason: summarizeShortReason(err.info),
          category: err.info.category,
        });

        lastDiagnostic = {
          ...err.info,
          attempts: [...attempts],
        };

        // CRITICAL ANTI-WASTE RULE: Stop immediately on safety/moderation, billing, auth, or network errors!
        if (!err.shouldFallback) {
          throw new ProviderDiagnosticError(lastDiagnostic, false);
        }
      } else {
        const raw = err instanceof Error ? err.message : String(err);
        attempts.push({
          modelId,
          outcome: 'error',
          shortReason: 'Lỗi không xác định',
          category: 'unknown',
        });
        lastDiagnostic = {
          category: 'unknown',
          title: `Không thể hoàn tất yêu cầu (${effectiveProvider.shortName})`,
          explanation: 'Đã xảy ra lỗi không xác định trong quá trình gọi API.',
          providerName: effectiveProvider.name,
          modelId,
          rawMessage: raw,
          attempts: [...attempts],
        };
      }
    }
  }

  if (lastDiagnostic) {
    throw new ProviderDiagnosticError(
      {
        ...lastDiagnostic,
        explanation:
          attempts.length > 1
            ? `${lastDiagnostic.explanation} Đã thử lần lượt ${attempts.length} model từ cao xuống thấp nhưng đều thất bại.`
            : lastDiagnostic.explanation,
        attempts: [...attempts],
      },
      false
    );
  }

  throw new ProviderDiagnosticError(
    {
      category: 'model_unavailable',
      title: `Không tìm thấy model khả dụng cho ${effectiveProvider.shortName}`,
      explanation:
        'Hãy mở Cài đặt & Sao lưu để kiểm tra lại khóa API hoặc chọn model tạo ảnh phù hợp.',
      providerName: effectiveProvider.name,
      rawMessage: 'Empty model queue',
      attempts,
    },
    false
  );
}
