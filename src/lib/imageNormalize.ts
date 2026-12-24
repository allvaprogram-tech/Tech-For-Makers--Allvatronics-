/**
 * Normalizes any uploaded/attached image (File or Data URI, including SVG, WebP, transparent PNG,
 * or huge smartphone camera photos) into a compressed JPEG Data URI (max 1400px longest edge)
 * so Gemini Vision always receives a valid, fast-uploading base64 image.
 */
export async function normalizeCircuitImage(
  source: File | string,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<string> {
  const maxDimension = options.maxDimension ?? 1400;
  const quality = options.quality ?? 0.86;

  const rawDataUrl =
    typeof source === "string"
      ? source
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(new Error("Não foi possível ler o arquivo de imagem."));
          reader.readAsDataURL(source);
        });

  if (!rawDataUrl || typeof rawDataUrl !== "string") {
    throw new Error("Imagem inválida ou vazia.");
  }

  // Convert SVG utf8/base64 data URIs cleanly via Blob URL so browser renders them reliably onto Canvas
  let objectUrlToRevoke: string | null = null;
  let loadSrc = rawDataUrl;

  if (rawDataUrl.startsWith("data:image/svg+xml")) {
    try {
      const commaIdx = rawDataUrl.indexOf(",");
      const meta = rawDataUrl.slice(0, commaIdx);
      const body = rawDataUrl.slice(commaIdx + 1);
      const svgText = meta.includes(";base64")
        ? atob(body)
        : decodeURIComponent(body.replace(/#(?!([0-9a-fA-F]{3,8}|[a-zA-Z]+);)/g, "%23"));
      const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      objectUrlToRevoke = URL.createObjectURL(blob);
      loadSrc = objectUrlToRevoke;
    } catch {
      loadSrc = rawDataUrl;
    }
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            "Não foi possível decodificar esta imagem. Tente enviar uma foto JPG ou PNG."
          )
        );
      el.src = loadSrc;
    });

    const naturalW = img.naturalWidth || img.width || 800;
    const naturalH = img.naturalHeight || img.height || 600;
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Erro interno ao processar a imagem no navegador.");
    }

    // Neutral dark slate background ensures transparent schematic PNGs stay legible
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const normalized = canvas.toDataURL("image/jpeg", quality);
    if (!normalized.startsWith("data:image/jpeg;base64,")) {
      throw new Error("Falha ao converter a imagem para JPEG.");
    }
    return normalized;
  } finally {
    if (objectUrlToRevoke) {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }
}

/**
 * Reads an HTTP error response safely even when reverse proxies return HTML (413, 502, 504)
 * instead of JSON, avoiding silent generic fallback messages.
 */
export async function parseApiErrorResponse(
  response: Response,
  fallbackMessage: string
): Promise<string> {
  const rawText = await response.text().catch(() => "");
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed.error === "string" && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (parsed && typeof parsed.message === "string" && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Response was non-JSON (e.g. HTML from proxy)
    }
  }

  if (response.status === 413) {
    return "A imagem é muito grande para envio. Tente uma foto menor ou recortada.";
  }
  if (response.status === 502 || response.status === 504) {
    return "O servidor demorou para responder ao analisar a imagem. Tente novamente.";
  }
  if (response.status === 429) {
    return "Limite temporário de requisições atingido. Aguarde alguns segundos e tente novamente.";
  }
  if (response.status >= 500) {
    return `${fallbackMessage} (Erro interno HTTP ${response.status}).`;
  }
  return `${fallbackMessage} (HTTP ${response.status}).`;
}
