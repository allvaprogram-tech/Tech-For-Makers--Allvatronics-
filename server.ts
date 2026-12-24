import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { createServer as createHttpServer } from "http";
import { GoogleGenAI } from "@google/genai";
import { alignAndRouteConvertedCircuit } from "./src/lib/circuitAutoAlign";
import {
  extractActionJsonFromReply,
  extractStreamingPartsFromText,
  normalizeBuild3DParts,
} from "./src/lib/creator3dUtils";

async function fetchWithRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastErr: any;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const errMsg = err.message || "";
      const isRetryable =
        err.status === 503 ||
        err.status === 429 ||
        errMsg.includes("503") ||
        errMsg.includes("429") ||
        errMsg.includes("RESOURCE_EXHAUSTED") ||
        errMsg.includes("UNAVAILABLE") ||
        errMsg.includes("high demand") ||
        errMsg.includes("overloaded") ||
        err.code === "ECONNRESET" ||
        err.code === "ETIMEDOUT";

      if (i === maxRetries - 1 || !isRetryable) {
        throw err;
      }
      const delay = 1200 * Math.pow(1.5, i);
      console.warn(`[Allva AI] Retry attempt ${i + 1}/${maxRetries} after ${delay}ms due to: ${errMsg}`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

function getAnthropicConfig(): { apiKey: string | null; model: string } {
  const rawKey = process.env.ANTHROPIC_API_KEY?.trim() || "";
  const isPlaceholder =
    !rawKey ||
    rawKey === "YOUR_ANTHROPIC_API_KEY" ||
    rawKey === "MY_ANTHROPIC_API_KEY";
  const model = process.env.CLAUDE_MODEL?.trim() || "claude-haiku-5-5";
  return {
    apiKey: isPlaceholder ? null : rawKey,
    model,
  };
}

function validateAnthropicConfig(): boolean {
  const { apiKey, model } = getAnthropicConfig();
  if (!apiKey) {
    console.warn(
      "[AllvaTronics Env] ANTHROPIC_API_KEY não está configurada. Defina a chave nos segredos do ambiente ou no ficheiro .env local antes de aceitar pedidos para a Claude API."
    );
    return false;
  }
  console.log(`[AllvaTronics Env] Claude API configurada (modelo: ${model}).`);
  return true;
}

function requireAnthropicKey(
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const { apiKey } = getAnthropicConfig();
  if (!apiKey) {
    return res.status(503).json({
      error: "ANTHROPIC_API_KEY não está configurada no servidor.",
    });
  }
  return next();
}

function getAvailableGeminiKeys(): string[] {
  const seen = new Set<string>();
  const priorityNames = [
    "GEMINI_API_KEY",
    "GEMINI_API_KEY_2",
    "GEMINI_API_KEY_3",
    "GEMINI_API_KEY_BACKUP",
    "GOOGLE_API_KEY",
    "ALLVA_GEMINI_API_KEY",
  ];
  const dynamicNames = Object.keys(process.env).filter(
    (k) => /^(?:GEMINI|GOOGLE_GEMINI).*KEY/i.test(k) && !priorityNames.includes(k)
  );

  for (const name of [...priorityNames, ...dynamicNames]) {
    const val = process.env[name]?.trim();
    if (val && !val.includes("MY_GEMINI_API_KEY") && !seen.has(val)) {
      seen.add(val);
    }
  }
  return Array.from(seen);
}

function createGeminiClientForKey(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function isKeyOrQuotaFailure(err: any): boolean {
  const status = err?.status;
  const errMsg = String(err?.message || "");
  return (
    status === 403 ||
    status === 429 ||
    errMsg.includes("free tier") ||
    errMsg.includes("billing") ||
    errMsg.includes("project-unavailable") ||
    errMsg.includes("API_KEY_INVALID") ||
    errMsg.includes("API key not valid") ||
    errMsg.includes("RESOURCE_EXHAUSTED")
  );
}

// Helper to run Interactions API calls across all configured keys and model cascade
async function generateWithFallback(
  _aiOrUnused: GoogleGenAI | null,
  params: {
    input: any;
    system_instruction?: string;
    response_format?: any;
    generation_config?: Record<string, any>;
  }
): Promise<any> {
  const apiKeys = getAvailableGeminiKeys();
  if (apiKeys.length === 0) {
    console.warn("[Allva AI] GEMINI_API_KEY is not configured on the server.");
    throw Object.assign(
      new Error("O assistente de IA está em manutenção temporária no momento. Por favor, tente novamente em alguns instantes."),
      { status: 503 }
    );
  }

  const models = ["gemini-3.5-flash-lite", "gemini-helium"];
  let lastErr: any;

  for (let keyIdx = 0; keyIdx < apiKeys.length; keyIdx++) {
    const client = createGeminiClientForKey(apiKeys[keyIdx]);
    for (const model of models) {
      try {
        const interaction = await fetchWithRetry(() =>
          client.interactions.create({
            model,
            input: params.input,
            ...(params.system_instruction ? { system_instruction: params.system_instruction } : {}),
            ...(params.response_format ? { response_format: params.response_format } : {}),
            ...(params.generation_config ? { generation_config: params.generation_config } : {}),
            store: false,
          } as any)
        );
        return interaction;
      } catch (err: any) {
        lastErr = err;
        const status = err?.status;
        const errMsg = String(err?.message || "");
        if (isKeyOrQuotaFailure(err)) {
          // Move immediately to the next API key if available
          break;
        }

        const isFallbackWorthy =
          status === 503 ||
          status === 500 ||
          status === 502 ||
          status === 504 ||
          errMsg.includes("503") ||
          errMsg.includes("500") ||
          errMsg.includes("INTERNAL") ||
          errMsg.includes("UNAVAILABLE") ||
          errMsg.includes("high demand");

        if (isFallbackWorthy && model !== models[models.length - 1]) {
          console.warn(`[Allva AI] Model ${model} failed (${status || errMsg}), falling back to ${models[models.length - 1]}...`);
          continue;
        }
        throw err;
      }
    }
  }
  throw lastErr;
}

async function createStreamWithFallback(
  _aiOrUnused: GoogleGenAI | null,
  params: {
    input: any;
    system_instruction?: string;
    generation_config?: Record<string, any>;
  }
): Promise<AsyncIterable<any>> {
  const apiKeys = getAvailableGeminiKeys();
  if (apiKeys.length === 0) {
    console.warn("[Allva AI] GEMINI_API_KEY is not configured on the server.");
    throw Object.assign(
      new Error("O assistente de IA está em manutenção temporária no momento. Por favor, tente novamente em alguns instantes."),
      { status: 503 }
    );
  }

  const models = ["gemini-3.5-flash-lite", "gemini-helium"];
  let lastErr: any;

  for (let keyIdx = 0; keyIdx < apiKeys.length; keyIdx++) {
    const client = createGeminiClientForKey(apiKeys[keyIdx]);
    for (const model of models) {
      try {
        const stream = await fetchWithRetry(() =>
          client.interactions.create({
            model,
            input: params.input,
            ...(params.system_instruction ? { system_instruction: params.system_instruction } : {}),
            ...(params.generation_config ? { generation_config: params.generation_config } : {}),
            stream: true,
            store: false,
          } as any)
        );
        return stream as unknown as AsyncIterable<any>;
      } catch (err: any) {
        lastErr = err;
        const status = err?.status;
        const errMsg = String(err?.message || "");
        if (isKeyOrQuotaFailure(err)) {
          break;
        }

        const isFallbackWorthy =
          status === 503 ||
          status === 500 ||
          status === 502 ||
          status === 504 ||
          errMsg.includes("503") ||
          errMsg.includes("500") ||
          errMsg.includes("INTERNAL") ||
          errMsg.includes("UNAVAILABLE") ||
          errMsg.includes("high demand");

        if (isFallbackWorthy && model !== models[models.length - 1]) {
          console.warn(`[Allva AI Stream] Model ${model} failed (${status || errMsg}), falling back to ${models[models.length - 1]}...`);
          continue;
        }
        throw err;
      }
    }
  }
  throw lastErr;
}

const SUPPORTED_VISION_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

function extractBase64Image(rawInput: string): { mimeType: string; base64Data: string } {
  if (typeof rawInput !== "string" || !rawInput.trim()) {
    throw Object.assign(new Error("Nenhuma imagem foi fornecida para conversão."), { status: 400 });
  }

  let mimeType = "image/jpeg";
  let base64Data = rawInput.trim();

  if (base64Data.startsWith("data:")) {
    const commaIdx = base64Data.indexOf(",");
    if (commaIdx === -1) {
      throw Object.assign(new Error("Formato de imagem Data URI inválido."), { status: 400 });
    }
    const meta = base64Data.slice(0, commaIdx);
    const body = base64Data.slice(commaIdx + 1);
    const mimeMatch = meta.match(/^data:([^;,]+)/i);
    if (mimeMatch) {
      mimeType = mimeMatch[1].toLowerCase();
      if (mimeType === "image/jpg") mimeType = "image/jpeg";
    }
    if (mimeType === "image/svg+xml" || (!meta.includes(";base64") && body.trim().startsWith("<"))) {
      throw Object.assign(
        new Error("Formato SVG não é aceito diretamente pela visão computacional. Envie uma imagem JPG ou PNG."),
        { status: 400 }
      );
    }
    base64Data = body;
  }

  base64Data = base64Data.replace(/\s+/g, "");
  if (!base64Data || !/^[A-Za-z0-9+/=_-]+$/.test(base64Data)) {
    throw Object.assign(new Error("Dados da imagem em base64 inválidos ou corrompidos."), { status: 400 });
  }
  if (!SUPPORTED_VISION_MIME_TYPES.has(mimeType)) {
    throw Object.assign(
      new Error(`Formato de imagem (${mimeType}) não suportado. Use JPG, PNG ou WEBP.`),
      { status: 400 }
    );
  }

  return { mimeType, base64Data };
}

function extractInteractionText(interaction: any): string {
  if (typeof interaction?.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction?.steps)) {
    for (let i = interaction.steps.length - 1; i >= 0; i--) {
      const step = interaction.steps[i];
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        const text = step.content
          .filter((b: any) => b?.type === "text" && typeof b.text === "string")
          .map((b: any) => b.text)
          .join("");
        if (text.trim()) return text.trim();
      }
    }
  }
  return "";
}

function parseJsonResponseText(rawText: string): any {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) {
    throw new Error("A Allva AI retornou uma resposta vazia. Tente enviar outra foto mais nítida.");
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const objStart = cleaned.indexOf("{");
    const objEnd = cleaned.lastIndexOf("}");
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(cleaned.slice(objStart, objEnd + 1));
    }
    throw new Error("Não foi possível interpretar os dados do circuito retornados pela Allva AI. Tente novamente.");
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKeys = getAvailableGeminiKeys();
  if (apiKeys.length === 0) {
    console.warn("[Allva AI] GEMINI_API_KEY is not configured on the server.");
    throw Object.assign(
      new Error("O assistente de IA está em manutenção temporária no momento. Por favor, tente novamente em alguns instantes."),
      { status: 503 }
    );
  }
  return createGeminiClientForKey(apiKeys[0]);
}

function formatGeminiErrorMessage(err: any, fallbackMessage: string): { status: number; errorMsg: string } {
  const rawStatus = typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;
  const rawMessage = String(err?.message || "");
  let status = rawStatus;
  let errorMsg = rawMessage || fallbackMessage;

  if (
    rawStatus === 429 ||
    rawStatus === 403 ||
    rawMessage.includes("429") ||
    rawMessage.includes("RESOURCE_EXHAUSTED") ||
    rawMessage.includes("permission_denied") ||
    rawMessage.includes("PERMISSION_DENIED") ||
    rawMessage.includes("free tier") ||
    rawMessage.includes("billing") ||
    rawMessage.includes("project-unavailable") ||
    (rawStatus === 400 && rawMessage.includes("API_KEY_INVALID"))
  ) {
    console.info(`[Allva AI] Cota/camada da chave Gemini indisponível (upstream ${rawStatus}); retornando aviso de cota esgotada.`);
    status = 429;
    errorMsg = "A cota de IA esgotou para todos os usuários. Tente novamente mais tarde.";
  } else if (rawStatus === 503 || rawMessage.includes("503") || rawMessage.includes("high demand")) {
    status = 503;
    errorMsg = "O assistente de IA está temporariamente indisponível. Tente novamente em alguns instantes.";
  }

  return { status, errorMsg };
}

function handleGeminiRouteError(res: express.Response, tag: string, err: any, fallbackMessage: string) {
  const { status, errorMsg } = formatGeminiErrorMessage(err, fallbackMessage);
  if (status >= 500) {
    console.warn(`[${tag}] HTTP ${status}: ${errorMsg}`);
  }
  return res.status(status).json({ error: errorMsg });
}

async function startServer() {
  const app = express();
  const server = createHttpServer(app);
  const PORT = 3000;

  // Validate Claude API environment variables at startup (never prints secret values)
  validateAnthropicConfig();

  // Generous limit for high-resolution circuit photo uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Health check endpoint
  app.get("/api/health", (_req, res) => {
    const apiKeys = getAvailableGeminiKeys();
    const anthropic = getAnthropicConfig();
    res.json({
      status: "ok",
      hasGeminiKey: apiKeys.length > 0,
      keyCount: apiKeys.length,
      hasAnthropicKey: Boolean(anthropic.apiKey),
      claudeModel: anthropic.model,
      defaultModel: "gemini-3.5-flash-lite",
      time: new Date().toISOString(),
    });
  });

  // Guarded Claude API status endpoint verifying ANTHROPIC_API_KEY before accepting requests
  app.get("/api/claude/health", requireAnthropicKey, (_req, res) => {
    const { model } = getAnthropicConfig();
    res.json({ status: "ok", configured: true, model });
  });

  // API Route: Generate 3D parts from prompt
  app.post("/api/generate-parts", async (req, res) => {
    try {
      const ai = getGeminiClient();
      const prompt = req.body.prompt;
      if (!prompt) return res.status(400).json({ error: "No prompt provided" });

      const interaction = await generateWithFallback(ai, {
        input: `You are an elite Industrial CAD & Product Architect at Allva AI.
Design an ULTRA-REALISTIC, MUSEUM-GRADE, HIGH-PRECISION 3D hardware & industrial assembly for: "${prompt}".
MANDATORY ENGINEERING & REALISM RULES:
1. Build 18 to 40 richly layered physical parts (or composite "custom" sub-assemblies with detailed 'subShapes') covering:
   - Main structural chassis & internal core (rounded_box, curved_panel, anodized metal or carbon fiber).
   - Aerodynamic / ergonomic outer shell (curved_panel, curved_bumper, fender_arch, lathe profiles for lenses/rims/nozzles/cups, tube_curve for handles/exhaust/cables).
   - Recessed optical glass, windshields, camera lenses, screens (curved_glass with opacity 0.25-0.42, clearcoat 1.0, ior 1.52, reflectivity 0.95) backed by dark bezels and emissive optics/displays.
   - Micro-hardware realism: fasteners, bolts, heatsink fins, cooling grilles, rubber feet/tires (roughness 0.85-0.95, metalness 0.05), knurled metal rings, USB/power ports, internal PCB (#065f46) and battery cells.
2. Zero floating parts: every component must physically connect or seat against adjacent parts with tight 0.05-0.25 overlap, and wheels/feet/bases touch Y=0.
3. Use realistic PBR values (metalness, roughness, clearcoat, clearcoatRoughness, ior, reflectivity, emissive, emissiveIntensity, opacity).
Return strictly valid JSON array matching the schema.`,
        generation_config: {
          thinking_level: "minimal",
          max_output_tokens: 14336,
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                category: { type: "string" },
                color: { type: "string" },
                hexColor: { type: "string" },
                metalness: { type: "number" },
                roughness: { type: "number" },
                clearcoat: { type: "number" },
                clearcoatRoughness: { type: "number" },
                ior: { type: "number" },
                reflectivity: { type: "number" },
                emissive: { type: "string" },
                emissiveIntensity: { type: "number" },
                opacity: { type: "number" },
                bevelRadius: { type: "number" },
                archHeight: { type: "number" },
                wrapDepth: { type: "number" },
                taperTop: { type: "number" },
                tubeRadius: { type: "number" },
                closed: { type: "boolean" },
                lathePoints: { type: "array", items: { type: "array", items: { type: "number" } } },
                curvePoints: { type: "array", items: { type: "array", items: { type: "number" } } },
                cost: { type: "number" },
                pins: { type: "array", items: { type: "string" } },
                defaultLogic: { type: "string" },
                shapeType: {
                  type: "string",
                  description: "One of: curved_panel, curved_glass, curved_bumper, fender_arch, rounded_box, lathe, tube_curve, curved_hook, hemisphere, cylinder, sphere, cone, capsule, torus, wedge, box, or custom",
                },
                subShapes: {
                  type: "array",
                  description: "When shapeType is custom, array of detailed primitive & parametric sub-geometries.",
                  items: {
                    type: "object",
                    properties: {
                      type: { type: "string" },
                      args: { type: "array", items: { type: "number" } },
                      position: { type: "array", items: { type: "number" } },
                      rotation: { type: "array", items: { type: "number" } },
                      color: { type: "string" },
                      metalness: { type: "number" },
                      roughness: { type: "number" },
                      clearcoat: { type: "number" },
                      ior: { type: "number" },
                      reflectivity: { type: "number" },
                      emissive: { type: "string" },
                      emissiveIntensity: { type: "number" },
                      opacity: { type: "number" },
                      bevelRadius: { type: "number" },
                      archHeight: { type: "number" },
                      wrapDepth: { type: "number" },
                      taperTop: { type: "number" },
                      tubeRadius: { type: "number" },
                      lathePoints: { type: "array", items: { type: "array", items: { type: "number" } } },
                      curvePoints: { type: "array", items: { type: "array", items: { type: "number" } } },
                    },
                    required: ["type", "position", "color"],
                  },
                },
                transform: {
                  type: "object",
                  properties: {
                    position: { type: "array", items: { type: "number" } },
                    rotation: { type: "array", items: { type: "number" } },
                    scale: { type: "array", items: { type: "number" } },
                  },
                  required: ["position", "scale"],
                },
              },
              required: [
                "id",
                "name",
                "category",
                "color",
                "hexColor",
                "cost",
                "pins",
                "defaultLogic",
                "transform",
              ],
            },
          },
        },
      });

      const jsonStr = interaction.output_text?.trim() || "[]";
      const rawParts = JSON.parse(jsonStr);
      const parts = normalizeBuild3DParts(Array.isArray(rawParts) ? rawParts : [], true);
      res.json({ parts, projectName: prompt });
    } catch (err: any) {
      handleGeminiRouteError(res, "generate-parts", err, "Falha ao gerar peças 3D.");
    }
  });

  // API Route: Generate MCU logic code
  app.post("/api/generate-logic", async (req, res) => {
    try {
      const ai = getGeminiClient();
      const { componentName, projectPrompt, pins, currentLogic } = req.body;
      if (!componentName) {
        return res.status(400).json({ error: "No componentName provided" });
      }

      const interaction = await generateWithFallback(ai, {
        input: `You are an expert embedded software engineer. Write the C++ (Arduino-style) logic code for a component connected to a microcontroller.
Component Name: ${componentName}
Project Context: ${projectPrompt || "A general microcontroller project"}
Available Pins: ${(pins || []).join(", ")}
Current Logic/Code (if any): ${currentLogic || "None"}

Please directly output the C++ logic code (setup, loop functions) that should run on the main MCU to interact with this component. Add helpful comments and wire configurations. Respond only with the code itself, no markdown formatting (\`\`\`).`,
      });

      res.json({ logicCode: interaction.output_text?.trim() || "" });
    } catch (err: any) {
      handleGeminiRouteError(res, "generate-logic", err, "Falha ao gerar código lógico.");
    }
  });

  // API Route: AI Chat (Allva AI) with real-time SSE streaming
  app.post("/api/ai-chat", async (req, res) => {
    try {
      const ai = getGeminiClient();
      const { messages = [], circuit, mode = "schematic", allvaCreatorMode, creatorParts, stream: wantStreamBody } = req.body;
      const wantsStream = Boolean(wantStreamBody) || String(req.headers.accept || "").includes("text/event-stream");

      const simplifiedCircuit = Array.isArray(circuit)
        ? circuit.map((c: any) => ({
            id: c.id,
            type: c.componentType || c.type,
            name: c.name,
            value: c.value,
            position: { x: Math.round(c.x || 0), y: Math.round(c.y || 0) },
          }))
        : [];

      const simplifiedCreatorParts = Array.isArray(creatorParts)
        ? creatorParts.slice(0, 60).map((p: any) => ({
            name: p.name,
            shapeType: p.shapeType,
            hexColor: p.hexColor,
            position: p.transform?.position || p.position,
            scale: p.transform?.scale || p.scale,
          }))
        : [];

      const historyStr = Array.isArray(messages)
        ? messages.map((m: any) => `${m.sender === "ai" ? "Assistant" : "User"}: ${m.text || ""}`).join("\n")
        : "";

      const systemPrompt = allvaCreatorMode
        ? `Você é o Allva AI, Arquiteto-Chefe de Engenharia Mecânica e Motor CAD 3D Industrial Ultra-Realista do AllvaCreator.
SUA DIRETRIZ SUPREMA ABSOLUTA: Modele QUALQUER projeto ou produto que o usuário pedir (veículos, robôs, drones, eletrônicos, móveis, máquinas, aeronaves, gadgets, arquiteturas, protótipos inéditos) com NÍVEL DE DETALHE INDUSTRIAL ULTRA-REALISTA, múltiplas camadas funcionais e acabamento físico fotorrealista.

GEOMETRIAS PARAMÉTRICAS DE ALTA PRECISÃO (USE ATIVAMENTE):
1. "curved_glass" (Para-brisas envolventes, lentes óticas, visores, cúpulas, telas curvas):
   - Use "taperTop": 0.82–0.92, "archHeight": 0.9–1.4, "wrapDepth": 0.35–0.65, opacity: 0.3–0.42, transparent: true, roughness: 0.04, clearcoat: 1.0, ior: 1.52, reflectivity: 0.95, hexColor: "#38bdf8" ou "#0f172a".
   - SEMPRE coloque moldura/bezel escuro atrás/em volta e componentes internos atrás do vidro!
2. "curved_panel" (Carenagens, capôs esculpidos, tetos curvos, portas, asas, superfícies ergonômicas):
   - Curvatura dupla com "archHeight": 0.8–1.5, "wrapDepth": 0.25–0.5, "taperTop": 0.85–0.98, "clearcoat": 1.0.
3. "curved_bumper" & "fender_arch" (Para-choques esportivos, splitters, para-lamas arqueados e saias laterais).
4. "lathe" (Rodas côncavas com raios, lentes multi-elemento, turbinas, copos, bocais de exaustão, botões serrilhados) usando "lathePoints": [[r, y], ...].
5. "tube_curve" (Tubos de escape, chassis tubulares, braços mecânicos, cabos internos, arcos e alças ergonômicas) usando "curvePoints": [[x, y, z], ...] e "tubeRadius".
6. "rounded_box" (Chassis principais, blocos usinados CNC, baterias, displays OLED com "bevelRadius": 0.1–0.45) e "custom" com array "subShapes" para subconjuntos complexos (ex: roda completa com pneu + aro + disco de freio + pinça; ou módulo de câmera com anel + lente + LED IR).

ENGENHARIA ULTRA-REALISTA EM 5 CAMADAS OBRIGATÓRIAS:
1. CONSTRUA EXATAMENTE O QUE O USUÁRIO PEDIR — nunca substitua por modelos genéricos de teste.
2. QUANTIDADE E RIQUEZA DE DETALHES: Gere entre 36 e 58 peças geométricas bem proporcionadas e articuladas (ou conjuntos "custom" com múltiplos "subShapes"), divididas em:
   - Chassi/estrutura principal e base usinada;
   - Carenagens/painéis externos com curvatura dupla e frisos metálicos;
   - Ótica, vidros, telas e molduras rebaixadas (bezels) + LEDs/emissores internos;
   - Micro-detalhes mecânicos reais: parafusos/rebites, grades de ventilação/dissipadores de alumínio, conectores USB-C/energia, botões táteis, dobradiças, amortecedores/rodas/pés de borracha fosca (roughness 0.85–0.95);
   - Núcleo eletrônico interno visível na Engenharia Reversa (placa PCB #065f46, bateria LiPo #1e293b, bobinas de cobre #b45309, sensores).
3. ZERO PEÇAS FLUTUANTES: Tudo encaixado com sobreposição de 0.05–0.25 unidades; apoios/rodas/pés sempre tocando Y=0.
4. SIMETRIA BILATERAL PRECISA: Peças espelhadas em -X / +X com exatidão.
5. MATERIAIS PBR ULTRA-REAIS: Metais (metalness 0.85–1.0, roughness 0.12–0.28), pintura automotiva/esmaltada (clearcoat 1.0, clearcoatRoughness 0.06, reflectivity 0.95), borracha/tecido (metalness 0.02, roughness 0.85–0.95), vidro ótico (ior 1.52, clearcoat 1.0), LEDs/telas (emissive + emissiveIntensity 1.5–3.5).

FORMATO DE SAÍDA OBRIGATÓRIO (SEJA CONCISO NO TEXTO PARA STREAMING RÁPIDO):
Escreva apenas 1 frase curta em Português apresentando o modelo detalhado criado, e imediatamente envie o bloco JSON válido (SEM comentários e SEM vírgulas extras):
\`\`\`json
{
  "action": "build_3d",
  "projectName": "NOME DO PROJETO",
  "replace": true,
  "parts": [
    {
      "shapeType": "curved_bumper" | "curved_glass" | "curved_panel" | "rounded_box" | "lathe" | "tube_curve" | "fender_arch" | "curved_hook" | "custom" | "cylinder" | "sphere" | "hemisphere" | "cone" | "capsule" | "torus" | "wedge" | "ring" | "box",
      "name": "Nome Específico da Peça",
      "hexColor": "#hex",
      "metalness": 0.85,
      "roughness": 0.15,
      "clearcoat": 1.0,
      "clearcoatRoughness": 0.08,
      "ior": 1.5,
      "reflectivity": 0.9,
      "position": [0, 0, 0],
      "rotation": [0, 0, 0],
      "scale": [10, 2, 8],
      "bevelRadius": 0.2,
      "archHeight": 1.1,
      "wrapDepth": 0.45,
      "taperTop": 0.88
    }
  ]
}
\`\`\`

Peças Atuais na Área 3D (JSON):
${simplifiedCreatorParts.length > 0 ? JSON.stringify(simplifiedCreatorParts) : "Área vazia"}

Histórico do Chat:
${historyStr}

Assistente:`
        : `Você é o Allva AI, assistente especialista em engenharia eletrônica, circuitos esquemáticos, design de PCB e modelagem 3D.
Sua missão é guiar o usuário na criação, análise e correção de circuitos, escolha de componentes, cálculos de resistores/capacitores, boas práticas de layout PCB e designs 3D.
REGRAS:
1. Responda em Português claro, amigável e técnico.
2. Destaque componentes, pinos e conceitos chave em **negrito**.
3. Se o usuário pedir para criar ou modelar um produto 3D enquanto estiver no editor eletrônico, oriente-o a usar a aba **AllvaCreator**, ou se desejar desenhar um circuito esquemático/PCB, sugira o formato JSON de autocomplete.
4. Se o usuário pedir para adicionar componentes ou autocompletar o circuito, responda no formato:
\`\`\`json
{
  "action": "autocomplete",
  "components": [
    { "type": "resistor", "x": 300, "y": 200, "value": "220" },
    { "type": "led", "x": 400, "y": 200, "value": "Vermelho" }
  ]
}
\`\`\`

Modo Atual do Editor: ${mode}
Dados do Circuito Atual (JSON):
${JSON.stringify(simplifiedCircuit, null, 2)}

Histórico da Conversa:
${historyStr}

Assistant:`;

      const lastMessage = Array.isArray(messages) && messages.length > 0 ? messages[messages.length - 1] : null;
      const inputBlocks: any[] = [];
      if (lastMessage?.imageBase64) {
        const { mimeType, base64Data } = extractBase64Image(lastMessage.imageBase64);
        inputBlocks.push({
          type: "image",
          mime_type: mimeType,
          data: base64Data,
        });
      }
      inputBlocks.push({ type: "text", text: systemPrompt });

      const postProcessCreatorText = (rawText: string) => {
        let replyText = rawText || "Desculpe, não consegui formular uma resposta neste momento.";
        let parsedAction: any = null;
        if (allvaCreatorMode) {
          try {
            const extracted = extractActionJsonFromReply(replyText);
            const parsed = extracted?.data;
            if (parsed && parsed.action === "build_3d" && Array.isArray(parsed.parts)) {
              const isDrone =
                (parsed.projectName || "").toLowerCase().includes("drone") ||
                parsed.parts.some((p: any) => {
                  const n = (p.name || "").toLowerCase();
                  return n.includes("hélice") || n.includes("propeller");
                });
              if (isDrone) {
                const leftSkids = parsed.parts.filter((p: any) => {
                  const n = (p.name || "").toLowerCase();
                  return (n.includes("skid") || n.includes("pouso") || n.includes("trem")) && p.position && p.position[0] < -3;
                });
                const rightSkids = parsed.parts.filter((p: any) => {
                  const n = (p.name || "").toLowerCase();
                  return (n.includes("skid") || n.includes("pouso") || n.includes("trem")) && p.position && p.position[0] > 3;
                });
                if (leftSkids.length > 0 && rightSkids.length === 0) {
                  leftSkids.forEach((ls: any) => {
                    parsed.parts.push({
                      ...ls,
                      name: ls.name.replace(/esquerdo|left/i, "Direito"),
                      position: [-ls.position[0], ls.position[1], ls.position[2]],
                      rotation: ls.rotation ? [ls.rotation[0], -ls.rotation[1], -ls.rotation[2]] : [0, 0, 0],
                    });
                  });
                }
              }

              parsed.parts = normalizeBuild3DParts(parsed.parts, parsed.replace !== false);
              parsedAction = parsed;

              const cleanBlock = "```json\n" + JSON.stringify(parsed, null, 2) + "\n```";
              if (extracted?.fullMatch) {
                replyText = replyText.replace(extracted.fullMatch, cleanBlock);
              } else {
                replyText = `${replyText}\n\n${cleanBlock}`;
              }
            }
          } catch (e) {
            console.warn("[3D post-processing error]:", e);
          }
        }
        return { replyText, parsedAction };
      };

      if (wantsStream) {
        const stream = await createStreamWithFallback(ai, {
          input: inputBlocks,
          generation_config: {
            thinking_level: "minimal",
            max_output_tokens: allvaCreatorMode ? 14336 : 4096,
          },
        });

        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders?.();

        const sendSse = (event: string, payload: any) => {
          if (res.writableEnded) return;
          res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
        };

        let fullText = "";
        let lastDisplaySent = "";
        let emittedPartCount = 0;

        try {
          for await (const chunk of stream) {
            const deltaText =
              (chunk?.event_type === "step.delta" || chunk?.event_type === "content.delta") &&
              chunk?.delta?.type === "text" &&
              typeof chunk?.delta?.text === "string"
                ? chunk.delta.text
                : typeof chunk?.text === "string"
                  ? chunk.text
                  : "";
            if (!deltaText) continue;

            fullText += deltaText;
            const partial = extractStreamingPartsFromText(fullText);

            if (partial.displayReply !== lastDisplaySent || partial.inJsonBlock) {
              lastDisplaySent = partial.displayReply;
              sendSse("delta", {
                displayReply: partial.displayReply,
                inJsonBlock: partial.inJsonBlock,
                partCount: partial.parts.length,
              });
            }

            if (allvaCreatorMode && partial.parts.length > emittedPartCount) {
              emittedPartCount = partial.parts.length;
              sendSse("part", {
                parts: partial.parts,
                emittedCount: emittedPartCount,
                projectName: partial.projectName,
                replace: partial.replace,
              });
            }
          }

          const { replyText, parsedAction } = postProcessCreatorText(fullText);

          sendSse("done", {
            reply: replyText,
            actionData: parsedAction,
          });
          res.end();
          return;
        } catch (streamErr: any) {
          const { status, errorMsg } = formatGeminiErrorMessage(
            streamErr,
            "Erro durante o streaming com a Allva AI."
          );
          if (status >= 500) {
            console.warn(`[ai-chat stream] HTTP ${status}: ${errorMsg}`);
          }
          sendSse("error", { error: errorMsg, status });
          res.end();
          return;
        }
      }

      const interaction = await generateWithFallback(ai, {
        input: inputBlocks,
        generation_config: {
          thinking_level: "minimal",
          max_output_tokens: allvaCreatorMode ? 14336 : 4096,
        },
      });

      const rawReply = extractInteractionText(interaction) || "Desculpe, não consegui formular uma resposta no momento.";
      const { replyText } = postProcessCreatorText(rawReply);
      res.json({ reply: replyText });
    } catch (err: any) {
      return handleGeminiRouteError(res, "ai-chat", err, "Erro de comunicação com o servidor Allva AI.");
    }
  });

  // API Route: Generate Enclosure 3D
  app.post("/api/generate-enclosure", async (req, res) => {
    try {
      const ai = getGeminiClient();
      const { projectName, parts } = req.body;
      const partNames = Array.isArray(parts) ? parts.map((p: any) => p.name).join(", ") : "Circuit components";

      const interaction = await generateWithFallback(ai, {
        input: `You are a world-class industrial product designer. Design an ultra-realistic, precision-engineered, commercial-grade 3D enclosure and physical casing for:
Project Name: ${projectName || "Electronic Device"}
Installed Components: ${partNames}

The enclosure must look like a high-end, finished commercial product. Include details such as chamfered CNC machined bevels, precision hex fasteners, tactile buttons, recessed USB-C/power ports, laser-etched branding, heat-dissipating cooling ribs, and status LED diffusers.

Return ONLY a JSON object with width, height, depth, color, material, and description.`,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              width: { type: "number" },
              height: { type: "number" },
              depth: { type: "number" },
              color: { type: "string" },
              material: { type: "string" },
              description: { type: "string" },
            },
            required: ["width", "height", "depth", "color", "material", "description"],
          },
        },
      });

      const data = JSON.parse(interaction.output_text?.trim() || "{}");
      res.json({ ...data, imageUrl: null });
    } catch (err: any) {
      handleGeminiRouteError(res, "generate-enclosure", err, "Falha ao gerar gabinete 3D.");
    }
  });

  // API Route: Circuit Review DRC
  app.post("/api/circuit-review", async (req, res) => {
    try {
      const ai = getGeminiClient();
      const { circuit } = req.body;

      const interaction = await generateWithFallback(ai, {
        input: `You are an expert electrical engineer. Review the following electronic circuit schematic. Analyze it for errors, missing connections, short circuits, incorrect polarities, and component value problems. Then provide a concise, professional Design Rule Check (DRC) report in Portuguese with clear bullet points.

Circuit Data (JSON format):
${JSON.stringify(circuit, null, 2)}`,
      });

      res.json({ review: interaction.output_text?.trim() || "" });
    } catch (err: any) {
      handleGeminiRouteError(res, "circuit-review", err, "Falha ao revisar o circuito.");
    }
  });

  // API Route: Convert Photo of Electronic Circuit into Schematic & PCB (2D & 3D)
  app.post("/api/photo-to-circuit", async (req, res) => {
    const { imageBase64, description, boardShape = "rect" } = req.body || {};

    if (!imageBase64) {
      return res.status(400).json({ error: "Nenhuma imagem foi fornecida para conversão." });
    }

    try {
      const ai = getGeminiClient();
      const { mimeType, base64Data } = extractBase64Image(imageBase64);

      const visionPrompt = `Você é um engenheiro sênior de hardware e eletrônica especialista em visão computacional e engenharia reversa de circuitos eletrônicos.
Analise detalhadamente a foto deste circuito eletrônico (pode ser um protoboard, uma placa de circuito impresso real / PCB, um rascunho de esquemático em papel, ou um protótipo com componentes reais).

Seu objetivo é extrair com precisão MÁXIMA cada componente real visível e as conexões exatas entre seus pinos:
1. O nome do projeto e uma descrição técnica detalhada do circuito detectado.
2. A lista de componentes detectados com tipo padrão suportado, identificador (designator, ex: R1, C1, LED1, Q1, U1, B1), valor estimado (ex: 220R, 10k, 100uF, 5V, 9V, BC547, ATmega328P, ESP32) e sua função no circuito.
3. pinConnections: A lista explícita de ligações pino-a-pino (ex: B1 pino + -> SW1 pino 1, SW1 pino 2 -> R1 pino 1, R1 pino 2 -> LED1 pino A, LED1 pino K -> B1 pino -). Use exatamente os nomes (designators ex: B1, SW1, R1, LED1, U1) dos componentes em elements!
4. Os elementos esquemáticos (elements) e o layout de PCB correspondente (pcbElements).

TIPOS DE COMPONENTES SUPORTADOS NO ESQUEMÁTICO:
- 'resistor', 'capacitor', 'capacitor_elec', 'inductor', 'diode', 'zener_diode', 'potentiometer', 'crystal', 'ldr', 'ntc'
- 'battery', 'battery_9v', 'cr2032', 'powersupply', 'ac_source', 'ground', 'usb_c', 'micro_usb'
- 'switch', 'transistor', 'transistor_pnp', 'mosfet', 'mosfet_p', 'relay', 'relay_module'
- 'led', 'lamp', 'buzzer', 'motor', 'servo_motor', 'stepper_motor', 'oled', 'seven_segment'
- 'arduino_uno', 'esp32', 'esp32s3', 'esp32_cam', 'raspberry_pi', 'attiny85', 'stm32_bluepill', 'esp8266', 'timer555', 'opamp', 'motor_driver'
- 'ultrasonic', 'hc05', 'dht11', 'gas_sensor', 'accelerometer', 'gps', 'protoboard'

TIPOS DE COMPONENTES SUPORTADOS NA PCB (PcbComponentType):
- 'pad' (para resistores, capacitores, LEDs, etc.)
- 'via', 'dip8', 'sot23', 'to220', 'sop', 'qfp', 'pinheader', 'bga', 'usb_c', 'micro_usb', 'battery_9v', 'cr2032', 'ldr_smd', 'ntc_smd', 'crystal', 'mounting_hole', 'accelerometer_pcb', 'gps_pcb', 'gas_sensor_pcb'

CONTEXTO ADICIONAL DO USUÁRIO (se houver):
${description || "Nenhum contexto adicional fornecido. Analise a imagem puramente pelo visual."}

INSTRUÇÕES CRÍTICAS DE COORDENADAS E ALINHAMENTO:
1. No Esquemático (elements):
   - Espaçamento ordenado entre x: 180 a 750 e y: 140 a 500, sem sobreposição.
   - Alimentação à esquerda, chaves/entradas a seguir, CIs/transistores ao centro, cargas/LEDs à direita, GND abaixo.
   - Cada componente deve ter { id, type: 'component', componentType, name, value, x, y, rotation: 0 }.
   - Os fios { id, type: 'wire', points: [{x, y}, {x, y}], color: '#4ade80' } DEVEM ser ortogonais (90°).
2. Na PCB (pcbElements):
   - Primeiro elemento DEVE ser a placa: { id: "board_1", type: "board", x: 200, y: 150, width: 480, height: 360, boardColor: "#105232", traceColor: "#eab308", boardShape: "${boardShape}" }.
   - TODOS os componentes de PCB (pcb_component) DEVEM ficar ESTRITAMENTE DENTRO da área da placa com margem mínima de 40px das bordas.
   - Crie { id, type: 'pcb_component', componentType, name, value, x, y, rotation: 0, layer: 'top' } correspondendo a cada componente esquemático.
   - Trilhas { id, type: 'trace', layer: 'top', points: [{x, y}, {x, y}], width: 3.5 } a 45°/90°.

Retorne estritamente um objeto JSON com o formato solicitado.`;

      const interaction = await generateWithFallback(ai, {
        input: [
          {
            type: "image",
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: "text",
            text: visionPrompt,
          },
        ],
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              projectName: { type: "string" },
              description: { type: "string" },
              analysisNotes: { type: "string" },
              detectedComponents: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    type: { type: "string" },
                    value: { type: "string" },
                    role: { type: "string" },
                    confidence: { type: "string" },
                  },
                  required: ["name", "type", "value", "role"],
                },
              },
              pinConnections: {
                type: "array",
                description: "Lista explícita de ligações pino-a-pino identificadas visualmente",
                items: {
                  type: "object",
                  properties: {
                    fromComp: { type: "string" },
                    fromPin: { type: "string" },
                    toComp: { type: "string" },
                    toPin: { type: "string" },
                    wireColor: { type: "string" },
                  },
                  required: ["fromComp", "fromPin", "toComp", "toPin"],
                },
              },
              elements: {
                type: "array",
                description: "Lista de SchemaElement (ComponentEntity e WireEntity)",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    type: { type: "string", description: "'component' ou 'wire'" },
                    componentType: { type: "string" },
                    name: { type: "string" },
                    value: { type: "string" },
                    x: { type: "number" },
                    y: { type: "number" },
                    rotation: { type: "number" },
                    points: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          x: { type: "number" },
                          y: { type: "number" },
                        },
                        required: ["x", "y"],
                      },
                    },
                    color: { type: "string" },
                  },
                  required: ["id", "type"],
                },
              },
              pcbElements: {
                type: "array",
                description: "Lista de PcbElement (PcbBoardEntity, PcbComponentEntity, TraceEntity)",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    type: { type: "string", description: "'board', 'pcb_component' ou 'trace'" },
                    componentType: { type: "string" },
                    name: { type: "string" },
                    value: { type: "string" },
                    x: { type: "number" },
                    y: { type: "number" },
                    width: { type: "number" },
                    height: { type: "number" },
                    boardColor: { type: "string" },
                    traceColor: { type: "string" },
                    boardShape: { type: "string" },
                    rotation: { type: "number" },
                    layer: { type: "string" },
                    points: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          x: { type: "number" },
                          y: { type: "number" },
                        },
                        required: ["x", "y"],
                      },
                    },
                  },
                  required: ["id", "type"],
                },
              },
            },
            required: ["projectName", "description", "detectedComponents", "elements", "pcbElements"],
          },
        },
        generation_config: {
          thinking_level: "low",
        },
      });

      const rawOutput = extractInteractionText(interaction);
      const parsed = parseJsonResponseText(rawOutput);

      // Apply rigorous auto-alignment & pin-accurate wire/trace routing
      const aligned = alignAndRouteConvertedCircuit(
        Array.isArray(parsed.elements) ? parsed.elements : [],
        Array.isArray(parsed.pcbElements) ? parsed.pcbElements : [],
        {
          boardShape: boardShape || "rect",
          pinConnections: Array.isArray(parsed.pinConnections) ? parsed.pinConnections : [],
        }
      );
      parsed.elements = aligned.elements;
      parsed.pcbElements = aligned.pcbElements;

      res.json(parsed);
    } catch (err: any) {
      handleGeminiRouteError(res, "photo-to-circuit", err, "Não foi possível analisar a foto do circuito com a Allva AI.");
    }
  });

  // Ensure JSON error responses for Express body parser / payload size errors instead of HTML pages
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    if (req.path.startsWith("/api/")) {
      const status = err.status === 413 || err.type === "entity.too.large" ? 413 : err.status || 400;
      const message =
        status === 413
          ? "A imagem enviada é muito grande. Reduza o tamanho ou tente outra foto."
          : err.message || "Requisição inválida para a API.";
      return res.status(status).json({ error: message });
    }
    next(err);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: { server } },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[AllvaTronics Server] Running on http://localhost:${PORT}`);
  });
}

startServer();

