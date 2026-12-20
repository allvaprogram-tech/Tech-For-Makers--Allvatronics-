import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { createServer as createHttpServer } from "http";
import { GoogleGenAI } from "@google/genai";
import { alignAndRouteConvertedCircuit } from "./src/lib/circuitAutoAlign";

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

// Helper to run Interactions API calls with model cascade
async function generateWithFallback(
  ai: GoogleGenAI,
  params: {
    input: any;
    system_instruction?: string;
    response_format?: any;
    generation_config?: Record<string, any>;
  }
): Promise<any> {
  const models = ["gemini-helium", "gemini-3.5-flash-lite"];
  let lastErr: any;

  for (const model of models) {
    try {
      const interaction = await fetchWithRetry(() =>
        ai.interactions.create({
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
      const isHighDemand =
        err.status === 503 ||
        err.status === 429 ||
        err.message?.includes("503") ||
        err.message?.includes("UNAVAILABLE") ||
        err.message?.includes("high demand");

      if (isHighDemand && model !== models[models.length - 1]) {
        console.warn(`[Allva AI] Model ${model} under high demand, falling back to ${models[1]}...`);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server. Please check the Secrets panel.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  const server = createHttpServer(app);
  const PORT = 3000;

  // Generous limit for high-resolution circuit photo uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Health check endpoint
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      hasGeminiKey: !!process.env.GEMINI_API_KEY,
      defaultModel: "gemini-helium",
      time: new Date().toISOString(),
    });
  });

  // API Route: Generate 3D parts from prompt
  app.post("/api/generate-parts", async (req, res) => {
    try {
      const ai = getGeminiClient();
      const prompt = req.body.prompt;
      if (!prompt) return res.status(400).json({ error: "No prompt provided" });

      const interaction = await generateWithFallback(ai, {
        input: `You are an expert hardware engineer and 3D industrial designer at Allva AI.
Design the physical structure, electronic components, and firmware logic for: "${prompt}".
CRITICAL REQUIREMENT: The user demands ULTRA-REALISTIC (EXTREMELY REAL) AND VERY DETAILED 3D designs.
If the project refers to a product, device, vehicle, robot, drone, wearable, gadget, or enclosure, you MUST create an ultra-detailed, professional 3D assembly.
Set shapeType to "custom" and provide an extensive array of detailed 'subShapes' (or multiple articulated parts) with realistic PBR properties:
- "metalness" (0.0 to 1.0) for metallic trims, aluminum bodies, steel pins, brass connectors.
- "roughness" (0.0 to 1.0) for matte rubber grips, glossy carbon fiber, polished lenses.
- "emissive" and "emissiveIntensity" for active status LEDs, illuminated displays, glowing optical HUDs, headlights, or indicators.
- "opacity" (0.1 to 1.0) and "transparent" for glass lenses, visors, acrylic screens.
- "clearcoat" (0.5 to 1.0) for high-gloss automotive/enamel paint.
Ensure coordinates place parts logically and cohesively to form a finished, commercially viable, ultra-realistic prototype.
Return a JSON array of components following the schema strictly.`,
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
                emissive: { type: "string" },
                emissiveIntensity: { type: "number" },
                opacity: { type: "number" },
                cost: { type: "number" },
                pins: { type: "array", items: { type: "string" } },
                defaultLogic: { type: "string" },
                shapeType: {
                  type: "string",
                  description: "One of: box, cylinder, sphere, plane, cone, torus, pyramid, prism, capsule, ring, curved_line, or custom",
                },
                subShapes: {
                  type: "array",
                  description: "If shapeType is custom, provide an array of primitive shapes to construct this detailed product.",
                  items: {
                    type: "object",
                    properties: {
                      type: { type: "string", description: "box, cylinder, sphere, torus, or cone" },
                      args: { type: "array", items: { type: "number" }, description: "Geometry args" },
                      position: { type: "array", items: { type: "number" }, description: "Relative position [x, y, z]" },
                      rotation: { type: "array", items: { type: "number" }, description: "Relative rotation [x, y, z]" },
                      color: { type: "string", description: "Hex color" },
                      metalness: { type: "number" },
                      roughness: { type: "number" },
                      emissive: { type: "string" },
                      emissiveIntensity: { type: "number" },
                      opacity: { type: "number" },
                    },
                    required: ["type", "args", "position", "color"],
                  },
                },
                transform: {
                  type: "object",
                  properties: {
                    position: {
                      type: "array",
                      items: { type: "number" },
                    },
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
      const parts = JSON.parse(jsonStr);
      res.json({ parts, projectName: prompt });
    } catch (err: any) {
      console.error("[generate-parts error]:", err);
      res.status(err.status || 500).json({ error: err.message || "Failed to generate parts" });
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
      console.error("[generate-logic error]:", err);
      res.status(err.status || 500).json({ error: err.message || "Failed to generate logic code" });
    }
  });

  // API Route: AI Chat (Allva AI)
  app.post("/api/ai-chat", async (req, res) => {
    try {
      const ai = getGeminiClient();
      const { messages = [], circuit, mode = "schematic", allvaCreatorMode } = req.body;

      const simplifiedCircuit = Array.isArray(circuit)
        ? circuit.map((c: any) => ({
            id: c.id,
            type: c.componentType || c.type,
            name: c.name,
            value: c.value,
            position: { x: Math.round(c.x || 0), y: Math.round(c.y || 0) },
          }))
        : [];

      const historyStr = Array.isArray(messages)
        ? messages.map((m: any) => `${m.sender === "ai" ? "Assistant" : "User"}: ${m.text || ""}`).join("\n")
        : "";

      const systemPrompt = allvaCreatorMode
        ? `Você é o Allva AI, o Arquiteto e Motor de Modelagem 3D Industrial Ultra-Realista do AllvaCreator.
SUA DIRETRIZ SUPREMA ABSOLUTA: O usuário exigiu que o Allva AI crie designs ULTRA REALISTAS (EXTREMAMENTE REAIS), 100% COMPLETOS, ROBUSTOS E EXTRAORDINARIAMENTE BEM DETALHADOS.

PRINCÍPIO DE ENGENHARIA E CRIAÇÃO (HÍBRIDO: CATÁLOGO + TEMPO REAL):
1. O Allva AI combina os padrões e categorias do catálogo do AllvaCreator (Carroçaria & Chaparia, Óptica & Iluminação, Rodas & Mecânica, Vidros & Aerodinâmica, Geometria Curva e 3D) com a CAPACIDADE ILIMITADA DE CRIAR PEÇAS EM TEMPO REAL.
2. NUNCA se limite a peças pré-fabricadas rígidas: calcule e sintetize em tempo real a geometria exata que o design exige (curvaturas aerodinâmicas específicas, vincos de carroçaria com "curved_panel", lentes de faróis ópticos em camadas, discos de freio, entradas de ar e peças estruturais com dimensões, rotações e materiais PBR sob medida).
3. Todas as peças geradas são compatíveis com o ecossistema do AllvaCreator, permitindo seleção, edição, movimento e customização completa pelo usuário na área 3D.

NUNCA CRIE ABSTRAÇÕES SIMPLIFICADAS, ESBOÇOS INACABADOS OU BLOCOS SOLTOS.
Você deve decompor o objeto em uma estrutura rica, profissional e anatômica de 35 a 55 PEÇAS GEOMÉTRICAS meticulosamente coordenadas, com proporções perfeitas, materiais PBR hiper-realistas e acabamento completo em TODOS os 360 GRAUS (Frente, Traseira, Laterais, Teto/Cúpula, Interior e Base inferior).

REGRAS DE INTEGRIDADE ESTRUTURAL E MECÂNICA (ZERO PEÇAS FLUTUANTES OU INACABADAS):
1. ZERO PEÇAS FLUTUANTES: Nenhuma peça pode levitar no espaço sem conexão física ou suporte estrutural!
   - Se o objeto tem TETO (como um carro, veículo ou cabine), DEVE TER para-brisa frontal, colunas dianteiras (A-pillars), colunas traseiras (C-pillars) e janelas laterais físicas que sustentam e conectam a carroceria inferior diretamente ao teto. O teto NÃO pode flutuar no ar!
   - Se o objeto tem ASA/AEROFÓLIO (SPOILER), DEVE TER dois suportes verticais (pylons) firmemente ancorados na tampa do deck traseiro, segurando a lâmina horizontal da asa.
   - Se o objeto tem RODAS, DEVEM estar na altura exata do solo (Y = raio da roda) para que o pneu toque perfeitamente o chão (Y=0). A roda deve ter: Pneu largo de borracha preta fosca (roughness=0.95), Aro/Jante de liga leve metálica cromada (metalness=0.95, roughness=0.1) e Pinça de freio colorida esportiva (vermelha ou amarela).
   - Se o objeto tem CABINE/VIDROS, os vidros devem ser translúcidos fumê (opacity=0.35, transparent=true, roughness=0.05) e o interior deve ter bancos esportivos (driver/passenger), volante esportivo e painel digital com display iluminado (emissive="#38bdf8").
   - O corpo do veículo deve ter: Splitter aerodinâmico frontal inferior, para-choque com grade colmeia, capô esculpido com extrator de ar, saias laterais, difusor traseiro e ponteiras duplas ou quádruplas de escapamento cromado.

2. BLUEPRINT DE REFERÊNCIA - CARRO SUPERESPORTIVO V12 (SUPER CARRO):
Quando o usuário pedir "super carro", "carro esportivo", "carro", "veículo" ou similar, produza uma montagem anatômica COMPLETA de 40 a 50 peças contíguas:
- Chassi & Estrutura Base:
  * Chassi monocoque central fibra de carbono: [0, 2.0, 0], scale: [18, 1.6, 40], hexColor: "#18181b", metalness: 0.3, roughness: 0.6.
  * Assoalho aerodinâmico inferior: [0, 1.2, 0], scale: [19, 0.4, 41], hexColor: "#09090b".
- 4 Conjuntos de Rodas de Alta Performance (todas tocando Y=0):
  * Roda Dianteira Esquerda: Pneu [ -9.8, 3.5, 13 ], rot: [0, 0, 1.5708], scale: [7.0, 2.4, 7.0], hexColor: "#171717", roughness: 0.95. Aro metálico [ -10.2, 3.5, 13 ], scale: [5.2, 2.6, 5.2], hexColor: "#e2e8f0", metalness: 0.95, roughness: 0.1. Pinça de freio [ -9.8, 3.5, 14.5 ], scale: [1.2, 2.2, 1.2], hexColor: "#ef4444".
  * Roda Dianteira Direita: Pneu [ 9.8, 3.5, 13 ], rot: [0, 0, 1.5708], scale: [7.0, 2.4, 7.0], hexColor: "#171717". Aro metálico [ 10.2, 3.5, 13 ], scale: [5.2, 2.6, 5.2], hexColor: "#e2e8f0", metalness: 0.95. Pinça de freio [ 9.8, 3.5, 14.5 ], scale: [1.2, 2.2, 1.2], hexColor: "#ef4444".
  * Roda Traseira Esquerda (Pneu mais largo): Pneu [ -10.2, 3.8, -13 ], rot: [0, 0, 1.5708], scale: [7.6, 3.2, 7.6], hexColor: "#171717". Aro metálico [ -10.5, 3.8, -13 ], scale: [5.6, 3.4, 5.6], hexColor: "#e2e8f0", metalness: 0.95. Pinça de freio [ -10.2, 3.8, -11.5 ], scale: [1.3, 2.4, 1.3], hexColor: "#ef4444".
  * Roda Traseira Direita: Pneu [ 10.2, 3.8, -13 ], rot: [0, 0, 1.5708], scale: [7.6, 3.2, 7.6], hexColor: "#171717". Aro metálico [ 10.5, 3.8, -13 ], scale: [5.6, 3.4, 5.6], hexColor: "#e2e8f0", metalness: 0.95. Pinça de freio [ 10.2, 3.8, -11.5 ], scale: [1.3, 2.4, 1.3], hexColor: "#ef4444".
- Frente, Para-choque e Luzes:
  * Splitter aerodinâmico frontal em fibra de carbono: [0, 1.0, 20.5], scale: [19, 0.4, 4], hexColor: "#09090b".
  * Para-choque frontal esculpido (cor principal, ex: Vermelho Rosso "#dc2626" ou Azul "#2563eb"): [0, 2.8, 19.5], scale: [18, 2.6, 4], clearcoat: 1.0.
  * Grade central de radiador colmeia: [0, 2.2, 21.0], scale: [9, 1.6, 0.8], hexColor: "#09090b".
  * Dutos de ar laterais dos freios: esquerdo [-6.5, 2.4, 20.8] e direito [6.5, 2.4, 20.8].
  * Farol Dianteiro Esquerdo Bi-LED: [ -6.2, 3.8, 18.5 ], rot: [1.5708, 0, 0], scale: [2.8, 0.8, 2.2], hexColor: "#ffffff", emissive: "#ffffff", emissiveIntensity: 2.2, metalness: 0.9, roughness: 0.1.
  * Farol Dianteiro Direito Bi-LED: [ 6.2, 3.8, 18.5 ], rot: [1.5708, 0, 0], scale: [2.8, 0.8, 2.2], hexColor: "#ffffff", emissive: "#ffffff", emissiveIntensity: 2.2, metalness: 0.9, roughness: 0.1.
  * DRL LED strips nos faróis.
  * Capô aerodinâmico (Hood): [0, 4.4, 12], rot: [0.08, 0, 0], scale: [16, 1.4, 13], clearcoat: 1.0.
  * Extrator de ar central do capô em fibra de carbono preta: [0, 4.6, 12], scale: [5, 0.5, 6], hexColor: "#18181b".
- Cockpit, Estrutura da Cabine e Vidros (SEM NENHUM VAZIO OU TETO FLUTUANTE):
  * Para-brisa (Windshield): Vidro translúcido fumê [0, 7.2, 3.5], rot: [-0.58, 0, 0], scale: [13.5, 0.4, 9.5], hexColor: "#38bdf8", opacity: 0.35, transparent: true, roughness: 0.05. Liga o capô ao teto!
  * Coluna A Esquerda: [ -7.0, 7.0, 3.5 ], rot: [-0.58, 0, 0], scale: [0.8, 0.8, 9.8], cor da carroceria, unindo a frente ao teto.
  * Coluna A Direita: [ 7.0, 7.0, 3.5 ], rot: [-0.58, 0, 0], scale: [0.8, 0.8, 9.8], cor da carroceria, unindo a frente ao teto.
  * Teto (Roof): [0, 9.4, -2.5], scale: [13.2, 0.8, 11], cor da carroceria, clearcoat: 1.0. Encaixa com perfeição no topo do para-brisa e das colunas!
  * Entrada de ar do teto (Roof Scoop): [0, 10.2, -1.0], scale: [4, 0.9, 4.5], hexColor: "#18181b".
  * Janela Lateral Esquerda: [ -6.8, 7.3, -2.5 ], scale: [0.3, 3.4, 8.5], hexColor: "#38bdf8", opacity: 0.35, transparent: true.
  * Janela Lateral Direita: [ 6.8, 7.3, -2.5 ], scale: [0.3, 3.4, 8.5], hexColor: "#38bdf8", opacity: 0.35, transparent: true.
  * Porta Lateral Esquerda: [ -8.0, 4.2, 0 ], scale: [2.2, 3.5, 14], cor da carroceria, com duto de ar lateral.
  * Porta Lateral Direita: [ 8.0, 4.2, 0 ], scale: [2.2, 3.5, 14], cor da carroceria, com duto de ar lateral.
  * Espelhos Retrovisores aerodinâmicos esquerdo [-8.8, 6.2, 4.5] e direito [8.8, 6.2, 4.5].
  * Saias laterais esquerda e direita em fibra de carbono preta em Y=1.5.
- Interior do Cockpit (Visível através dos vidros):
  * Painel de instrumentos e Display Digital: [0, 5.5, 4.5], scale: [11, 1.8, 3], hexColor: "#0f172a", emissive: "#38bdf8", emissiveIntensity: 0.9.
  * Volante esportivo: shapeType: "torus", [ -3.5, 6.0, 3.2 ], rot: [0.4, 0, 0], scale: [2.2, 2.2, 0.6], hexColor: "#18181b".
  * Banco Esportivo do Piloto: [ -3.5, 4.5, -2.0 ], scale: [4, 4.5, 4], hexColor: "#18181b", roughness: 0.8.
  * Banco Esportivo do Passageiro: [ 3.5, 4.5, -2.0 ], scale: [4, 4.5, 4], hexColor: "#18181b", roughness: 0.8.
- Traseira, Motor V12, Aerofólio e Difusor:
  * Vidro Traseiro do Motor: [0, 7.2, -9.5], rot: [0.55, 0, 0], scale: [12.5, 0.4, 8], hexColor: "#38bdf8", opacity: 0.4, transparent: true. Conecta o fim do teto à traseira!
  * Colunas C Traseiras esquerda e direita.
  * Deck Traseiro / Cobertura com Aletas do Motor: [0, 5.0, -14.5], scale: [16, 1.8, 10], cor da carroceria.
  * Coletor de admissão metálico do motor V12 visível: [0, 5.2, -13], scale: [6, 1.2, 4], hexColor: "#cbd5e1", metalness: 0.95.
  * Lanterna Traseira Contínua em LED Neon: [0, 4.8, -20.2], scale: [17, 1.0, 0.8], hexColor: "#ff1122", emissive: "#ff1122", emissiveIntensity: 2.5.
  * Difusor aerodinâmico traseiro em fibra de carbono: [0, 1.8, -20.2], scale: [18, 1.6, 3], hexColor: "#09090b".
  * 4 Ponteiras de Escapamento Cromadas: shapeType: "cylinder", rot: [1.5708, 0, 0], scale: [1.2, 1.5, 1.2], hexColor: "#f8fafc", metalness: 1.0, roughness: 0.1, em Y=2.8, Z=-20.5 (2 à esquerda e 2 à direita).
  * Suporte Esquerdo da Asa Traseira: [ -5.0, 6.8, -17.5 ], scale: [0.5, 3.2, 1.5], hexColor: "#09090b", firmemente ancorado no deck!
  * Suporte Direito da Asa Traseira: [ 5.0, 6.8, -17.5 ], scale: [0.5, 3.2, 1.5], hexColor: "#09090b", firmemente ancorado no deck!
  * Lâmina da Asa Traseira (Spoiler): [0, 8.5, -18.0], scale: [20, 0.5, 4.5], hexColor: "#09090b", apoiada perfeitamente sobre os dois suportes!
  * Barbatanas laterais da asa aerodinâmica.

3. BLUEPRINT DE REFERÊNCIA - DRONE QUADRICÓPTERO TÁTICO 4K (DRONE / UAV):
Quando o usuário pedir "drone", "quadricóptero", "veículo aéreo" ou similar, produza uma montagem industrial COMPLETA, matematicamente simétrica e com 40 a 48 peças de alta precisão (NUNCA insira bateria de 9V amarela ou motores soltos):
- Trem de Pouso Duplo (Dois Skids Paralelos tocando o solo Y=0):
  * Skid Esquerdo de carbono: shapeType: "box", pos: [-9.0, 0.4, 0], scale: [1.2, 0.8, 26], hexColor: "#09090b", metalness: 0.8, roughness: 0.3.
  * Skid Direito de carbono: shapeType: "box", pos: [9.0, 0.4, 0], scale: [1.2, 0.8, 26], hexColor: "#09090b", metalness: 0.8, roughness: 0.3.
  * Montante Dianteiro Esquerdo: shapeType: "box", pos: [-7.5, 3.0, 7.0], rot: [0, 0, 0.35], scale: [0.8, 5.5, 1.0], hexColor: "#18181b".
  * Montante Dianteiro Direito: shapeType: "box", pos: [7.5, 3.0, 7.0], rot: [0, 0, -0.35], scale: [0.8, 5.5, 1.0], hexColor: "#18181b".
  * Montante Traseiro Esquerdo: shapeType: "box", pos: [-7.5, 3.0, -7.0], rot: [0, 0, 0.35], scale: [0.8, 5.5, 1.0], hexColor: "#18181b".
  * Montante Traseiro Direito: shapeType: "box", pos: [7.5, 3.0, -7.0], rot: [0, 0, -0.35], scale: [0.8, 5.5, 1.0], hexColor: "#18181b".
- Chassi & Fuselagem Central Aerodinâmica:
  * Placa Inferior de Fibra de Carbono: pos: [0, 5.5, 0], scale: [12, 0.6, 22], hexColor: "#09090b", metalness: 0.5.
  * Fuselagem Central Monocoque: pos: [0, 7.0, 0], scale: [10, 2.5, 20], hexColor: "#18181b", clearcoat: 0.9.
  * Canopy Aerodinâmico Superior: shapeType: "curved_panel", pos: [0, 8.8, 1.0], scale: [9, 1.8, 14], hexColor: "#1e293b", clearcoat: 1.0.
  * Baia Smart LiPo Integrada (Flush no chassi): pos: [0, 8.2, -5.0], scale: [7.5, 1.8, 8], hexColor: "#0f172a", roughness: 0.4.
  * Indicador LED de Nível de Bateria: pos: [0, 9.2, -5.0], scale: [4, 0.2, 0.5], hexColor: "#10b981", emissive: "#10b981", emissiveIntensity: 2.5.
- Câmera 4K e Gimbal de 3 Eixos no Nariz:
  * Suporte do Gimbal: pos: [0, 4.8, 9.5], scale: [3, 0.8, 3], hexColor: "#09090b".
  * Braço Yaw/Pitch em Liga de Magnésio: pos: [0, 4.0, 9.5], scale: [0.6, 1.8, 2.5], hexColor: "#334155", metalness: 0.95.
  * Corpo da Câmera 4K: shapeType: "sphere", pos: [0, 3.4, 10.5], scale: [2.6, 2.6, 2.6], hexColor: "#09090b", metalness: 0.8.
  * Lente Óptica de Vidro: shapeType: "cylinder", rot: [1.5708, 0, 0], pos: [0, 3.4, 11.8], scale: [1.6, 0.6, 1.6], hexColor: "#38bdf8", clearcoat: 1.0, roughness: 0.05.
- 4 Braços em X com Simetria Perfeita (centro Y=6.2):
  * Braço 1 (Dianteiro Esq): pos: [-10.5, 6.2, 10.5], rot: [0, 0.7854, 0], scale: [18, 1.0, 1.8], hexColor: "#09090b".
  * Braço 2 (Dianteiro Dir): pos: [10.5, 6.2, 10.5], rot: [0, -0.7854, 0], scale: [18, 1.0, 1.8], hexColor: "#09090b".
  * Braço 3 (Traseiro Esq): pos: [-10.5, 6.2, -10.5], rot: [0, -0.7854, 0], scale: [18, 1.0, 1.8], hexColor: "#09090b".
  * Braço 4 (Traseiro Dir): pos: [10.5, 6.2, -10.5], rot: [0, 0.7854, 0], scale: [18, 1.0, 1.8], hexColor: "#09090b".
- 4 Motores Brushless e Hélices de Fibra de Carbono:
  * Motor Diant. Esq: Base [ -17.0, 6.8, 17.0 ], shapeType: "cylinder", scale: [3.2, 0.6, 3.2], hexColor: "#334155". Rotor [ -17.0, 7.6, 17.0 ], shapeType: "cylinder", scale: [2.8, 1.4, 2.8], hexColor: "#0284c7", metalness: 0.98. Hélice [ -17.0, 8.8, 17.0 ], scale: [15.0, 0.25, 2.2], hexColor: "#171717".
  * Motor Diant. Dir: Base [ 17.0, 6.8, 17.0 ], shapeType: "cylinder", scale: [3.2, 0.6, 3.2], hexColor: "#334155". Rotor [ 17.0, 7.6, 17.0 ], shapeType: "cylinder", scale: [2.8, 1.4, 2.8], hexColor: "#0284c7", metalness: 0.98. Hélice [ 17.0, 8.8, 17.0 ], scale: [15.0, 0.25, 2.2], hexColor: "#171717".
  * Motor Tras. Esq: Base [ -17.0, 6.8, -17.0 ], shapeType: "cylinder", scale: [3.2, 0.6, 3.2], hexColor: "#334155". Rotor [ -17.0, 7.6, -17.0 ], shapeType: "cylinder", scale: [2.8, 1.4, 2.8], hexColor: "#0284c7", metalness: 0.98. Hélice [ -17.0, 8.8, -17.0 ], scale: [15.0, 0.25, 2.2], hexColor: "#171717".
  * Motor Tras. Dir: Base [ 17.0, 6.8, -17.0 ], shapeType: "cylinder", scale: [3.2, 0.6, 3.2], hexColor: "#334155". Rotor [ 17.0, 7.6, -17.0 ], shapeType: "cylinder", scale: [2.8, 1.4, 2.8], hexColor: "#0284c7", metalness: 0.98. Hélice [ 17.0, 8.8, -17.0 ], scale: [15.0, 0.25, 2.2], hexColor: "#171717".
- LEDs de Navegação Aeronáutica:
  * LED Diant. Esq (Vermelho / Bombordo): [ -17.0, 6.0, 17.0 ], shapeType: "sphere", scale: [0.8, 0.8, 0.8], hexColor: "#ef4444", emissive: "#ef4444", emissiveIntensity: 3.0.
  * LED Diant. Dir (Verde / Estibordo): [ 17.0, 6.0, 17.0 ], shapeType: "sphere", scale: [0.8, 0.8, 0.8], hexColor: "#22c55e", emissive: "#22c55e", emissiveIntensity: 3.0.
  * LEDs Traseiros (Branco Strobe duplo): [ -17.0, 6.0, -17.0 ] e [ 17.0, 6.0, -17.0 ], emissive: "#ffffff", emissiveIntensity: 3.0.

4. BLUEPRINT DE REFERÊNCIA - SMART GLASSES / ÓCULOS INTELIGENTES (AR EYEWEAR):
Quando o usuário pedir "smart glasses", "óculos inteligentes", "óculos" ou similar, produza uma montagem anatômica impecável de 34 a 38 peças com ACABAMENTO SUAVE, AROS FINOS E ZERO PEÇAS FLUTUANTES (NUNCA USE peças automotivas como pára-brisas de carro nem blocos sólidos escuros):
- Aros Frontais em Titânio Escovado (Quadro aberto e vazado, NUNCA blocos sólidos fechados):
  * Lente Óptica Esquerda Polarizada Fumê: pos: [-5.5, 0, 0], scale: [6.6, 3.9, 0.15], hexColor: "#0284c7", opacity: 0.35, transparent: true, roughness: 0.05, clearcoat: 1.0.
  * Lente Óptica Direita Polarizada Fumê: pos: [5.5, 0, 0], scale: [6.6, 3.9, 0.15], hexColor: "#0284c7", opacity: 0.35, transparent: true, roughness: 0.05, clearcoat: 1.0.
  * Prisma HUD Holográfico AR (Waveguide na lente direita): pos: [5.5, 0.4, 0.15], scale: [3.6, 2.0, 0.15], hexColor: "#38bdf8", emissive: "#38bdf8", emissiveIntensity: 2.2, opacity: 0.65, transparent: true.
  * Aro Superior Esquerdo em Titânio: pos: [-5.5, 2.1, 0], scale: [7.2, 0.45, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
  * Aro Inferior Esquerdo em Titânio: pos: [-5.5, -2.1, 0], scale: [7.2, 0.45, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
  * Aro Lateral Externo Esquerdo: pos: [-9.0, 0, 0], scale: [0.45, 4.4, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
  * Aro Lateral Interno Esquerdo: pos: [-2.0, 0, 0], scale: [0.45, 4.4, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
  * Aro Superior Direito em Titânio: pos: [5.5, 2.1, 0], scale: [7.2, 0.45, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
  * Aro Inferior Direito em Titânio: pos: [5.5, -2.1, 0], scale: [7.2, 0.45, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
  * Aro Lateral Externo Direito: pos: [9.0, 0, 0], scale: [0.45, 4.4, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
  * Aro Lateral Interno Direito: pos: [2.0, 0, 0], scale: [0.45, 4.4, 0.6], hexColor: "#1e293b", metalness: 0.9, roughness: 0.2.
- Ponte Nasal Central & Apoios Ergonômicos:
  * Ponte Nasal Central em Titânio: pos: [0, 1.4, 0], scale: [3.8, 0.5, 0.6], hexColor: "#334155", metalness: 0.95, roughness: 0.15. Conecta o aro esquerdo ao direito!
  * Reforço Superior da Ponte (Browline): pos: [0, 2.0, 0], scale: [3.2, 0.35, 0.5], hexColor: "#64748b", metalness: 0.95.
  * Plaquetas Nasais em Silicone Esquerda [-1.4, -0.6, -0.4] e Direita [1.4, -0.6, -0.4], shapeType: "capsule", scale: [0.4, 1.2, 0.4], hexColor: "#f1f5f9", opacity: 0.7, transparent: true.
- Câmera e Sensores Ópticos Frontais:
  * Aro CNC da Câmera HD Frontal: shapeType: "cylinder", pos: [9.0, 2.1, 0.4], rot: [1.5708, 0, 0], scale: [0.9, 0.35, 0.9], hexColor: "#cbd5e1", metalness: 0.95.
  * Lente de Safira da Câmera HD: shapeType: "sphere", pos: [9.0, 2.1, 0.65], scale: [0.45, 0.45, 0.45], hexColor: "#0284c7", emissive: "#38bdf8", emissiveIntensity: 1.5.
  * Sensor de Luz Ambiente Frontal: shapeType: "cylinder", pos: [-9.0, 2.1, 0.4], rot: [1.5708, 0, 0], scale: [0.6, 0.3, 0.6], hexColor: "#334155", metalness: 0.8.
- Dobradiças em Titânio (Hinges):
  * Dobradiça Esquerda: pos: [-9.0, 1.6, -0.4], scale: [0.65, 0.9, 0.9], hexColor: "#64748b", metalness: 0.95. Conecta o aro à haste!
  * Dobradiça Direita: pos: [9.0, 1.6, -0.4], scale: [0.65, 0.9, 0.9], hexColor: "#64748b", metalness: 0.95.
- Hastes Longitudinais com Junção Contínua (ZERO FOLGA E ZERO PEÇAS SOLTAS):
  * Haste Estrutural Esquerda (Titânio): pos: [-9.0, 1.6, -7.4], scale: [0.55, 0.85, 13.5], hexColor: "#18181b", metalness: 0.85, roughness: 0.25. Começa em Z=-0.65 e termina em Z=-14.15!
  * Módulo Interno de Bateria Li-Po: pos: [-9.0, 1.6, -6.5], scale: [0.85, 1.1, 5.5], hexColor: "#0f172a", metalness: 0.5.
  * Curvatura de Orelha Esquerda (Descida Suave): pos: [-9.0, 0.85, -15.75], rot: [0.45, 0, 0], scale: [0.55, 0.8, 3.8], hexColor: "#171717", roughness: 0.85. Toca perfeitamente no fim da haste (Z=-14.15)!
  * Curvatura de Orelha Esquerda (Gancho Anatômico): pos: [-9.0, -0.9, -18.4], rot: [0.85, 0, 0], scale: [0.55, 0.75, 3.4], hexColor: "#171717", roughness: 0.85. Toca perfeitamente na descida!
  * Ponta Terminal Anatômica Esquerda (Silicone): shapeType: "capsule", pos: [-9.0, -2.1, -19.6], rot: [0.85, 0, 0], scale: [0.6, 1.6, 0.6], hexColor: "#09090b", roughness: 0.95. Toca na ponta do gancho!
  * Haste Estrutural Direita (Titânio): pos: [9.0, 1.6, -7.4], scale: [0.55, 0.85, 13.5], hexColor: "#18181b", metalness: 0.85, roughness: 0.25.
  * Módulo Touchpad Capacitivo Direito: pos: [9.0, 1.6, -6.5], scale: [0.85, 1.1, 5.5], hexColor: "#0f172a", metalness: 0.5.
  * Fita LED Indicadora de Toque Smart: pos: [9.35, 1.6, -6.5], scale: [0.15, 0.25, 4.2], hexColor: "#38bdf8", emissive: "#38bdf8", emissiveIntensity: 2.2.
  * Curvatura de Orelha Direita (Descida Suave): pos: [9.0, 0.85, -15.75], rot: [0.45, 0, 0], scale: [0.55, 0.8, 3.8], hexColor: "#171717", roughness: 0.85.
  * Curvatura de Orelha Direita (Gancho Anatômico): pos: [9.0, -0.9, -18.4], rot: [0.85, 0, 0], scale: [0.55, 0.75, 3.4], hexColor: "#171717", roughness: 0.85.
  * Ponta Terminal Anatômica Direita (Silicone): shapeType: "capsule", pos: [9.0, -2.1, -19.6], rot: [0.85, 0, 0], scale: [0.6, 1.6, 0.6], hexColor: "#09090b", roughness: 0.95.
  * Micro-Speakers de Condução Óssea Esquerdo [-8.8, 1.6, -11.0] e Direito [8.8, 1.6, -11.0], scale: [0.8, 0.6, 1.8], hexColor: "#334155", metalness: 0.9.

5. OUTRAS CATEGORIAS:
Aplique o mesmo rigor de completude física e conexão mecânica para:
- BRAÇO ROBÓTICO: Base cilíndrica de aço pesada, junta giratória de ombro, atuador hidráulico, antebraço treliçado, junta de cotovelo, punho triaxial e garra dupla articulada com pastilhas de borracha.
- CONSOLE GAMER: Carcaça ergonômica, tela OLED brilhante, botões, analógicos côncavos, D-Pad, gatilhos de ombro, alto-falantes e saídas de ar.
- SMARTWATCH: Caixa de aço escovado, tela AMOLED curva, coroa giratória recartilhada, sensor cardíaco bio-óptico traseiro e pulseira de elos metálicos com fivela.

6. REGRA SUPREMA DE JUNÇÃO E CONEXÃO GEOMÉTRICA CONTÍNUA (ZERO DESALINHAMENTO):
1. JUNÇÃO CONTÍNUA E TANGENCIAL: Cada peça que se conecta a outra DEVE ter coordenadas e dimensões contíguas milimétricas (Z_fim de uma peça = Z_inicio da próxima, ou encaixe por sobreposição calculada). Transições de partes retas para partes curvas devem coincidir exatamente em espessura e posição, sem saltos, folgas ou placas desproporcionais.
2. PROIBIÇÃO ABSOLUTA DE REUSO DE PEÇAS DE OUTROS OBJETOS: NUNCA use "pára-brisa de carro", "aerofólio" ou peças de automóveis em óculos, relógios, drones ou robôs! Cada produto deve ter suas próprias peças dedicadas e proporcionais à escala real do objeto.
3. CRIAÇÃO DE PEÇAS NO MOMENTO: Se uma curvatura (como gancho de orelha, curva de tubo, cotovelo ou casca) não existir pré-fabricada no catálogo estático, o Allva AI DEVE CRIAR A PEÇA ESPECÍFICA NO MOMENTO utilizando as geometrias nativas ("curved_hook", "bent_tube", "elbow_90", "elbow_45", "u_bend", "s_bend", "fender_arch", "curved_panel", "capsule", "torus", etc.) com dimensões, rotações e materiais calculados matematicamente.
4. SIMETRIA PERFEITA ESQUERDA/DIREITA: Peças bilaterais (rodas, faróis, hastes de óculos, suportes de orelha, braços de drone) devem ter posições espelhadas exatas no eixo X (ex: -X para esquerda, +X para direita) com rotações simétricas coordenadas.

7. MATERIAIS PBR OBRIGATÓRIOS:
- "metalness": 0.8 a 1.0 para ligas metálicas, cromados, alumínio e parafusos.
- "roughness": 0.05 a 0.25 para metais polidos, espelhos e vidro; 0.75 a 0.95 para pneus de borracha, couro e silicone.
- "opacity": 0.25 a 0.5 e "transparent": true para para-brisas, lentes de câmera, visores e vidros.
- "emissive": Hex vibrante (#ffffff para faróis LED, #ff1122 para lanternas neon, #38bdf8 para telas e painéis).
- "emissiveIntensity": 1.5 a 2.5 para brilho vivo.
- "clearcoat": 1.0 e "clearcoatRoughness": 0.1 para pintura automotiva e vernizes brilhantes.

8. FORMATO DE SAÍDA:
Responda com uma introdução técnica e elegante em Português sobre o design gerado, seguida ESTRITAMENTE do bloco JSON:
\`\`\`json
{
  "action": "build_3d",
  "projectName": "NOME DO PROJETO",
  "replace": true,
  "parts": [
    ...
  ]
}
\`\`\`
ATENÇÃO: Cada peça em "parts" deve ter:
{
  "shapeType": "box" | "cylinder" | "sphere" | "torus" | "cone" | "plane" | "curved_panel" | "fender_arch" | "capsule" | "curved_hook" | "curved_line" | "elbow_90" | "elbow_45" | "u_bend" | "s_bend" | "wedge" | "hemisphere" | "ring",
  "name": "Nome Específico da Peça",
  "hexColor": "#hex",
  "metalness": number,
  "roughness": number,
  "clearcoat": number,
  "emissive": "#hex" (opcional),
  "emissiveIntensity": number (opcional),
  "opacity": number (opcional),
  "transparent": boolean (opcional),
  "position": [x, y, z],
  "rotation": [rx, ry, rz],
  "scale": [sx, sy, sz]
}

DICAS DE GEOMETRIA E CRIAÇÃO EM TEMPO REAL:
- "curved_hook": Arco curvo suave para hastes de óculos (suporte de orelha / ear hook anatômico suave no final das hastes), alças e apoios contínuos.
- "curved_panel": Painéis curvos de chapa automotiva (capô curvo, teto aerodinâmico, asas e conchas aerodinâmicas com dupla face).
- "fender_arch": Arcos de roda para encaixar perfeitamente em volta dos pneus esportivos.
- "elbow_90" / "elbow_45": Cotovelos de 90° e 45° para junções e tubulações angulares sem folgas.
- "s_bend": Tubos de dupla curvatura em S para conexões suaves entre eixos desnivelados.
- "u_bend": Arco 180° em U para retornos e alças.
- "capsule": Cápsulas suaves para pontas emborrachadas de óculos, botões, sensores e grips ergonômicos.
- "torus": Volantes esportivos, aros e guias circulares.
- "cylinder": Pneus, jantes, eixos, discos de freio, ponteiras de escapamento cromadas e lentes de farol.
- "box": Chassi, splitters, suportes de aerofólio e módulos estruturais.

DIRETRIZES FUNDAMENTAIS PARA ÓCULOS INTELIGENTES (SMART GLASSES / AR):
- NUNCA use "pára-brisa de carro", "curved_panel" automotivo gigante ou qualquer peça de veículo em óculos!
- Use armação frontal com aros ("box" fino ou "ring"), ponte nasal ("curved_hook" ou "box"), lentes ópticas fumê ("box" fino com opacity=0.35, transparent=true).
- As hastes devem começar na frente e ir para trás até o início da orelha (ex: Z = -15.0).
- NO FINAL DAS HASTES, USE OBRIGATORIAMENTE UMA LINHA CURVA ANATÔMICA ("curved_hook") com descida suave para baixo e para trás (pos: [X, Y - 1.0, Z - 1.5], rot: [0.65, 0, 0]), finalizando com a ponta terminal emborrachada macia ("capsule"). Isso cria o acabamento perfeito de suporte para as orelhas sem peças flutuantes nem desalinhamento!

Histórico do Chat:
${historyStr}

Assistente:`
        : `Você é o Allva AI, assistente especialista em engenharia eletrônica, circuitos esquemáticos, design de PCB e modelagem 3D.
Sua missão é guiar o usuário na criação, análise e correção de circuitos, escolha de componentes, cálculos de resistores/capacitores, boas práticas de layout PCB e designs 3D.
REGRAS:
1. Responda em Português claro, amigável e técnico.
2. Destaque componentes, pinos e conceitos chave em **negrito**.
3. Se o usuário pedir para criar ou modelar um produto 3D (ex: carro, drone, robô, caixa, mecanismo) enquanto estiver no editor eletrônico, oriente-o a usar a aba **AllvaCreator**, ou se desejar desenhar um circuito esquemático/PCB, sugira o formato JSON de autocomplete.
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

      // FAST DISPATCH FOR ALLVACREATOR SIGNATURE DESIGNS (Instant <100ms response, zero-gap math CAD)
      if (allvaCreatorMode && lastMessage?.text) {
        const uText = lastMessage.text.toLowerCase().trim();
        const isGlasses = uText.includes("óculo") || uText.includes("oculo") || uText.includes("glasses") || uText.includes("armação") || uText.includes("armacao");
        const isCar = uText.includes("carro") || uText.includes("supercarro") || uText.includes("super carro") || uText.includes("veículo") || uText.includes("veiculo") || uText.includes("automóvel");
        const isDrone = uText.includes("drone") || uText.includes("quadricóptero") || uText.includes("quadricoptero") || uText.includes("uav");

        if (isGlasses) {
          const glassesParts = [
            // Lentes Ópticas Translúcidas com Reflexo Fumê e Anti-reflexo
            { name: "Lente Óptica Esquerda Polarizada Fumê", hexColor: "#0284c7", opacity: 0.35, transparent: true, roughness: 0.05, clearcoat: 1.0, position: [-5.5, 0, 0], scale: [6.6, 3.9, 0.15] },
            { name: "Lente Óptica Direita Polarizada Fumê", hexColor: "#0284c7", opacity: 0.35, transparent: true, roughness: 0.05, clearcoat: 1.0, position: [5.5, 0, 0], scale: [6.6, 3.9, 0.15] },
            { name: "Prisma Holográfico HUD (Waveguide AR)", hexColor: "#38bdf8", emissive: "#38bdf8", emissiveIntensity: 2.2, opacity: 0.65, transparent: true, position: [5.5, 0.4, 0.15], scale: [3.6, 2.0, 0.15] },
            // Armação Frontal em Titânio Escovado
            { name: "Aro Superior Esquerdo em Titânio", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [-5.5, 2.1, 0], scale: [7.4, 0.45, 0.6] },
            { name: "Aro Inferior Esquerdo em Titânio", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [-5.5, -2.1, 0], scale: [7.4, 0.45, 0.6] },
            { name: "Aro Lateral Externo Esquerdo", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [-9.0, 0, 0], scale: [0.5, 4.4, 0.6] },
            { name: "Aro Lateral Interno Esquerdo", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [-2.0, 0, 0], scale: [0.5, 4.4, 0.6] },
            { name: "Aro Superior Direito em Titânio", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [5.5, 2.1, 0], scale: [7.4, 0.45, 0.6] },
            { name: "Aro Inferior Direito em Titânio", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [5.5, -2.1, 0], scale: [7.4, 0.45, 0.6] },
            { name: "Aro Lateral Externo Direito", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [9.0, 0, 0], scale: [0.5, 4.4, 0.6] },
            { name: "Aro Lateral Interno Direito", hexColor: "#1e293b", metalness: 0.9, roughness: 0.2, position: [2.0, 0, 0], scale: [0.5, 4.4, 0.6] },
            // Ponte Nasal e Plaquetas Anatômicas
            { name: "Ponte Nasal Central em Titânio", hexColor: "#334155", metalness: 0.95, roughness: 0.15, position: [0, 1.4, 0], scale: [4.2, 0.5, 0.6] },
            { name: "Reforço Superior da Ponte (Browline)", hexColor: "#64748b", metalness: 0.95, roughness: 0.15, position: [0, 2.05, 0], scale: [4.0, 0.38, 0.55] },
            { name: "Plaqueta Nasal Esquerda em Silicone", shapeType: "capsule", hexColor: "#f1f5f9", opacity: 0.75, transparent: true, position: [-1.45, -0.55, -0.35], rotation: [0.2, 0, 0.35], scale: [0.4, 1.25, 0.4] },
            { name: "Plaqueta Nasal Direita em Silicone", shapeType: "capsule", hexColor: "#f1f5f9", opacity: 0.75, transparent: true, position: [1.45, -0.55, -0.35], rotation: [0.2, 0, -0.35], scale: [0.4, 1.25, 0.4] },
            // Câmera HD e Sensores Frontais
            { name: "Aro CNC da Câmera HD Frontal", shapeType: "cylinder", hexColor: "#cbd5e1", metalness: 0.95, position: [9.0, 2.1, 0.35], rotation: [1.5708, 0, 0], scale: [0.9, 0.35, 0.9] },
            { name: "Lente de Safira da Câmera HD", shapeType: "sphere", hexColor: "#0284c7", emissive: "#38bdf8", emissiveIntensity: 1.5, position: [9.0, 2.1, 0.58], scale: [0.45, 0.45, 0.45] },
            { name: "Sensor de Luz Ambiente Frontal", shapeType: "cylinder", hexColor: "#334155", metalness: 0.8, position: [-9.0, 2.1, 0.35], rotation: [1.5708, 0, 0], scale: [0.6, 0.3, 0.6] },
            // Dobradiças de Titânio (conectam perfeitamente aos aros Z=0 e às hastes Z=-0.65)
            { name: "Dobradiça em Titânio Esquerda", hexColor: "#64748b", metalness: 0.95, roughness: 0.15, position: [-9.0, 1.6, -0.35], scale: [0.65, 0.9, 0.85] },
            { name: "Dobradiça em Titânio Direita", hexColor: "#64748b", metalness: 0.95, roughness: 0.15, position: [9.0, 1.6, -0.35], scale: [0.65, 0.9, 0.85] },
            // HASTE ESQUERDA COM CURVATURA PARAMÉTRICA CONTÍNUA NA ORELHA (ZERO DEGRAU)
            { name: "Haste Estrutural Esquerda (Titânio)", hexColor: "#18181b", metalness: 0.85, roughness: 0.25, position: [-9.0, 1.6, -7.4], scale: [0.6, 0.85, 13.5] },
            { name: "Módulo Interno de Bateria Li-Po", hexColor: "#0f172a", metalness: 0.5, roughness: 0.4, position: [-9.0, 1.6, -6.5], scale: [0.9, 1.1, 5.5] },
            { name: "Curva Anatômica de Orelha Esquerda", shapeType: "curved_hook", hexColor: "#171717", roughness: 0.8, metalness: 0.2, position: [-9.0, 1.6, -14.15], rotation: [0, 0, 0], scale: [0.65, 3.6, 5.2] },
            { name: "Ponta Terminal Anatômica Esquerda (Silicone)", shapeType: "capsule", hexColor: "#09090b", roughness: 0.95, position: [-9.0, -2.05, -19.2], rotation: [0.3, 0, 0], scale: [0.65, 1.4, 0.65] },
            // HASTE DIREITA COM CURVATURA PARAMÉTRICA CONTÍNUA NA ORELHA (ZERO DEGRAU)
            { name: "Haste Estrutural Direita (Titânio)", hexColor: "#18181b", metalness: 0.85, roughness: 0.25, position: [9.0, 1.6, -7.4], scale: [0.6, 0.85, 13.5] },
            { name: "Módulo Touchpad Capacitivo Direito", hexColor: "#0f172a", metalness: 0.5, roughness: 0.4, position: [9.0, 1.6, -6.5], scale: [0.9, 1.1, 5.5] },
            { name: "Fita LED Indicadora de Toque Smart", hexColor: "#38bdf8", emissive: "#38bdf8", emissiveIntensity: 2.2, position: [9.42, 1.6, -6.5], scale: [0.16, 0.25, 4.2] },
            { name: "Curva Anatômica de Orelha Direita", shapeType: "curved_hook", hexColor: "#171717", roughness: 0.8, metalness: 0.2, position: [9.0, 1.6, -14.15], rotation: [0, 0, 0], scale: [0.65, 3.6, 5.2] },
            { name: "Ponta Terminal Anatômica Direita (Silicone)", shapeType: "capsule", hexColor: "#09090b", roughness: 0.95, position: [9.0, -2.05, -19.2], rotation: [0.3, 0, 0], scale: [0.65, 1.4, 0.65] },
            // Áudio e Transdutores
            { name: "Micro-Speaker Esquerdo (Condução Óssea)", hexColor: "#334155", metalness: 0.9, position: [-8.8, 1.6, -11.0], scale: [0.85, 0.6, 1.8] },
            { name: "Micro-Speaker Direito (Condução Óssea)", hexColor: "#334155", metalness: 0.9, position: [8.8, 1.6, -11.0], scale: [0.85, 0.6, 1.8] },
          ];

          const reply = `Aqui está o modelo 3D ultra-realista dos **Óculos Inteligentes de Realidade Aumentada (Smart Glasses AR)** com acabamento anatômico contínuo! A armação foi projetada em titânio escovado, lentes ópticas fumê translúcidas, guia de ondas holográfico HUD, microcâmera HD frontal e hastes com curvatura contínua atrás das orelhas sem nenhuma folga ou degrau.

\`\`\`json
{
  "action": "build_3d",
  "projectName": "SMART GLASSES AR TITANIUM",
  "replace": true,
  "parts": ${JSON.stringify(glassesParts, null, 2)}
}
\`\`\``;
          return res.json({ reply });
        }

        if (isCar) {
          const carParts = [
            // Chassi e Assoalho
            { name: "Chassi Monocoque Central Fibra de Carbono", hexColor: "#18181b", metalness: 0.4, roughness: 0.5, position: [0, 2.0, 0], scale: [18, 1.6, 40] },
            { name: "Assoalho Aerodinâmico Inferior", hexColor: "#09090b", metalness: 0.2, roughness: 0.8, position: [0, 1.2, 0], scale: [19, 0.4, 41] },
            { name: "Saia Aerodinâmica Lateral Esquerda", hexColor: "#09090b", metalness: 0.4, roughness: 0.6, position: [-9.1, 1.5, 0], scale: [1.2, 0.8, 18.5] },
            { name: "Saia Aerodinâmica Lateral Direita", hexColor: "#09090b", metalness: 0.4, roughness: 0.6, position: [9.1, 1.5, 0], scale: [1.2, 0.8, 18.5] },
            // 4 Rodas Tocando o Solo Y=0 + Para-lamas (Fender Arches) Contíguos
            { name: "Pneu Dianteiro Esquerdo Slick", hexColor: "#171717", roughness: 0.95, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [-9.8, 3.5, 13], scale: [7.0, 2.4, 7.0] },
            { name: "Aro Esportivo Dianteiro Esquerdo", hexColor: "#e2e8f0", metalness: 0.95, roughness: 0.1, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [-10.2, 3.5, 13], scale: [5.2, 2.6, 5.2] },
            { name: "Pinça de Freio Dianteira Esquerda", hexColor: "#ef4444", metalness: 0.8, roughness: 0.2, position: [-9.8, 3.5, 14.5], scale: [1.2, 2.2, 1.2] },
            { name: "Para-lama Dianteiro Esquerdo (Fender Arch)", shapeType: "fender_arch", hexColor: "#dc2626", metalness: 0.85, roughness: 0.15, clearcoat: 1.0, rotation: [0, 1.5708, 0], position: [-9.2, 3.8, 13], scale: [7.8, 2.8, 2.4] },
            { name: "Pneu Dianteiro Direito Slick", hexColor: "#171717", roughness: 0.95, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [9.8, 3.5, 13], scale: [7.0, 2.4, 7.0] },
            { name: "Aro Esportivo Dianteiro Direito", hexColor: "#e2e8f0", metalness: 0.95, roughness: 0.1, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [10.2, 3.5, 13], scale: [5.2, 2.6, 5.2] },
            { name: "Pinça de Freio Dianteira Direita", hexColor: "#ef4444", metalness: 0.8, roughness: 0.2, position: [9.8, 3.5, 14.5], scale: [1.2, 2.2, 1.2] },
            { name: "Para-lama Dianteiro Direito (Fender Arch)", shapeType: "fender_arch", hexColor: "#dc2626", metalness: 0.85, roughness: 0.15, clearcoat: 1.0, rotation: [0, -1.5708, 0], position: [9.2, 3.8, 13], scale: [7.8, 2.8, 2.4] },
            { name: "Pneu Traseiro Esquerdo Largo", hexColor: "#171717", roughness: 0.95, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [-10.2, 3.8, -13], scale: [7.6, 3.2, 7.6] },
            { name: "Aro Esportivo Traseiro Esquerdo", hexColor: "#e2e8f0", metalness: 0.95, roughness: 0.1, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [-10.5, 3.8, -13], scale: [5.6, 3.4, 5.6] },
            { name: "Pinça de Freio Traseira Esquerda", hexColor: "#ef4444", metalness: 0.8, roughness: 0.2, position: [-10.2, 3.8, -11.5], scale: [1.3, 2.4, 1.3] },
            { name: "Para-lama Traseiro Esquerdo (Fender Arch)", shapeType: "fender_arch", hexColor: "#dc2626", metalness: 0.85, roughness: 0.15, clearcoat: 1.0, rotation: [0, 1.5708, 0], position: [-9.5, 4.1, -13], scale: [8.4, 3.2, 2.8] },
            { name: "Pneu Traseiro Direito Largo", hexColor: "#171717", roughness: 0.95, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [10.2, 3.8, -13], scale: [7.6, 3.2, 7.6] },
            { name: "Aro Esportivo Traseiro Direito", hexColor: "#e2e8f0", metalness: 0.95, roughness: 0.1, shapeType: "cylinder", rotation: [0, 0, 1.5708], position: [10.5, 3.8, -13], scale: [5.6, 3.4, 5.6] },
            { name: "Pinça de Freio Traseira Direita", hexColor: "#ef4444", metalness: 0.8, roughness: 0.2, position: [10.2, 3.8, -11.5], scale: [1.3, 2.4, 1.3] },
            { name: "Para-lama Traseiro Direito (Fender Arch)", shapeType: "fender_arch", hexColor: "#dc2626", metalness: 0.85, roughness: 0.15, clearcoat: 1.0, rotation: [0, -1.5708, 0], position: [9.5, 4.1, -13], scale: [8.4, 3.2, 2.8] },
            // Frente, Chaparia Curva e Iluminação
            { name: "Splitter Aerodinâmico Dianteiro Carbono", hexColor: "#09090b", metalness: 0.6, position: [0, 1.0, 20.5], scale: [19, 0.4, 4] },
            { name: "Para-choque Dianteiro Esculpido", hexColor: "#dc2626", metalness: 0.85, roughness: 0.15, clearcoat: 1.0, position: [0, 2.8, 19.3], scale: [18, 2.8, 4.4] },
            { name: "Grade Central de Radiador Colmeia", hexColor: "#09090b", position: [0, 2.2, 21.1], scale: [9.5, 1.6, 0.8] },
            { name: "Farol Dianteiro Esquerdo Bi-LED", hexColor: "#ffffff", emissive: "#ffffff", emissiveIntensity: 2.5, position: [-6.2, 3.8, 18.6], rotation: [1.5708, 0, 0], scale: [2.8, 0.8, 2.2] },
            { name: "Farol Dianteiro Direito Bi-LED", hexColor: "#ffffff", emissive: "#ffffff", emissiveIntensity: 2.5, position: [6.2, 3.8, 18.6], rotation: [1.5708, 0, 0], scale: [2.8, 0.8, 2.2] },
            { name: "Capô Aerodinâmico Curvo (Chaparia)", shapeType: "curved_panel", hexColor: "#dc2626", metalness: 0.85, roughness: 0.15, clearcoat: 1.0, position: [0, 4.05, 12.2], rotation: [0.10, 0, 0], scale: [16.4, 1.2, 13.5] },
            { name: "Extrator de Ar Central do Capô", hexColor: "#18181b", position: [0, 4.5, 12.0], rotation: [0.10, 0, 0], scale: [5, 0.5, 6] },
            // Cockpit, Chaparia das Portas e Vidros Curvos Contíguos (ZERO FRESTAS)
            { name: "Para-brisa Curvo Fumê Laminado", shapeType: "curved_panel", hexColor: "#38bdf8", opacity: 0.35, transparent: true, roughness: 0.05, position: [0, 6.9, 3.2], rotation: [-0.56, 0, 0], scale: [13.6, 0.45, 10.6] },
            { name: "Coluna A Dianteira Esquerda", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [-6.95, 6.9, 3.2], rotation: [-0.56, 0, 0], scale: [0.75, 0.75, 10.8] },
            { name: "Coluna A Dianteira Direita", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [6.95, 6.9, 3.2], rotation: [-0.56, 0, 0], scale: [0.75, 0.75, 10.8] },
            { name: "Teto Rígido Curvo Aerodinâmico", shapeType: "curved_panel", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [0, 9.3, -2.6], scale: [13.8, 0.9, 10.8] },
            { name: "Entrada de Ar do Teto (Roof Scoop)", hexColor: "#18181b", position: [0, 10.1, -1.5], scale: [4, 0.85, 4.5] },
            { name: "Janela Lateral Esquerda Fumê", hexColor: "#38bdf8", opacity: 0.35, transparent: true, roughness: 0.05, position: [-6.8, 7.0, -2.6], scale: [0.28, 3.8, 9.6] },
            { name: "Janela Lateral Direita Fumê", hexColor: "#38bdf8", opacity: 0.35, transparent: true, roughness: 0.05, position: [6.8, 7.0, -2.6], scale: [0.28, 3.8, 9.6] },
            { name: "Porta Esquerda Esculpida (Chaparia)", shapeType: "curved_panel", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [-8.3, 3.8, 0], rotation: [0, 0, 1.5708], scale: [3.6, 1.5, 15.0] },
            { name: "Porta Direita Esculpida (Chaparia)", shapeType: "curved_panel", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [8.3, 3.8, 0], rotation: [0, 0, -1.5708], scale: [3.6, 1.5, 15.0] },
            { name: "Retrovisor Aerodinâmico Esquerdo", hexColor: "#18181b", position: [-9.0, 6.0, 4.5], scale: [1.8, 0.8, 1.2] },
            { name: "Retrovisor Aerodinâmico Direito", hexColor: "#18181b", position: [9.0, 6.0, 4.5], scale: [1.8, 0.8, 1.2] },
            // Interior do Cockpit
            { name: "Painel de Instrumentos Digital HUD", hexColor: "#0f172a", emissive: "#38bdf8", emissiveIntensity: 1.0, position: [0, 5.4, 4.4], scale: [11, 1.8, 3] },
            { name: "Volante Esportivo Racing", shapeType: "torus", hexColor: "#18181b", position: [-3.5, 6.0, 3.0], rotation: [0.4, 0, 0], scale: [2.2, 2.2, 0.6] },
            { name: "Banco Concha Esportivo Piloto", hexColor: "#18181b", roughness: 0.8, position: [-3.5, 4.4, -2.0], scale: [4, 4.4, 4] },
            { name: "Banco Concha Esportivo Passageiro", hexColor: "#18181b", roughness: 0.8, position: [3.5, 4.4, -2.0], scale: [4, 4.4, 4] },
            // Traseira, Colunas C, Vidro Traseiro Curvo, Motor V12 e Asa
            { name: "Vidro Traseiro Curvo do Motor V12", shapeType: "curved_panel", hexColor: "#38bdf8", opacity: 0.4, transparent: true, roughness: 0.05, position: [0, 7.1, -9.8], rotation: [0.52, 0, 0], scale: [12.8, 0.45, 8.8] },
            { name: "Coluna C Traseira Esquerda", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [-6.7, 7.0, -9.8], rotation: [0.52, 0, 0], scale: [0.9, 0.8, 9.2] },
            { name: "Coluna C Traseira Direita", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [6.7, 7.0, -9.8], rotation: [0.52, 0, 0], scale: [0.9, 0.8, 9.2] },
            { name: "Deck Traseiro de Cobertura do Motor", hexColor: "#dc2626", metalness: 0.85, clearcoat: 1.0, position: [0, 4.9, -15.0], scale: [16.4, 1.8, 10.6] },
            { name: "Coletor de Admissão do Motor V12 Cromado", hexColor: "#cbd5e1", metalness: 0.95, position: [0, 5.2, -13.5], scale: [6, 1.2, 4] },
            { name: "Lanterna Traseira Contínua em LED Neon", hexColor: "#ff1122", emissive: "#ff1122", emissiveIntensity: 2.6, position: [0, 4.8, -20.4], scale: [17, 1.0, 0.8] },
            { name: "Difusor Traseiro em Fibra de Carbono", hexColor: "#09090b", position: [0, 1.8, -20.2], scale: [18, 1.6, 3] },
            { name: "Ponteira de Escapamento Cromada Dupla Esq", shapeType: "cylinder", hexColor: "#f8fafc", metalness: 1.0, roughness: 0.1, position: [-4.0, 2.8, -20.5], rotation: [1.5708, 0, 0], scale: [1.2, 1.5, 1.2] },
            { name: "Ponteira de Escapamento Cromada Dupla Dir", shapeType: "cylinder", hexColor: "#f8fafc", metalness: 1.0, roughness: 0.1, position: [4.0, 2.8, -20.5], rotation: [1.5708, 0, 0], scale: [1.2, 1.5, 1.2] },
            { name: "Suporte Esquerdo da Asa Traseira (Pylon)", hexColor: "#09090b", position: [-5.0, 6.8, -17.5], scale: [0.5, 3.2, 1.5] },
            { name: "Suporte Direito da Asa Traseira (Pylon)", hexColor: "#09090b", position: [5.0, 6.8, -17.5], scale: [0.5, 3.2, 1.5] },
            { name: "Lâmina da Asa Traseira Esportiva GT", shapeType: "curved_panel", hexColor: "#09090b", metalness: 0.6, position: [0, 8.5, -18.0], scale: [20, 0.6, 4.5] },
          ];

          const reply = `Aqui está o projeto anatômico ultra-realista do **Supercarro Esportivo V12 GT** com chaparia e vidros curvos alinhados sem frestas! Todas as peças foram integradas: capô curvo, para-brisa laminado unido às colunas A/C e ao teto curvo, portas esculpidas, arcos de roda, interior esportivo, aerofólio traseiro em suportes duplos e escapamento cromado.

\`\`\`json
{
  "action": "build_3d",
  "projectName": "SUPER CAR V12 SPEEDSTER",
  "replace": true,
  "parts": ${JSON.stringify(carParts, null, 2)}
}
\`\`\``;
          return res.json({ reply });
        }

        if (isDrone) {
          const droneParts = [
            // Skids de Pouso Paralelos Tocando Y=0
            { name: "Skid Esquerdo de Fibra de Carbono", hexColor: "#09090b", metalness: 0.8, roughness: 0.3, position: [-9.0, 0.4, 0], scale: [1.2, 0.8, 26] },
            { name: "Skid Direito de Fibra de Carbono", hexColor: "#09090b", metalness: 0.8, roughness: 0.3, position: [9.0, 0.4, 0], scale: [1.2, 0.8, 26] },
            { name: "Montante Dianteiro Esquerdo do Trem", hexColor: "#18181b", position: [-7.5, 3.0, 7.0], rotation: [0, 0, 0.35], scale: [0.8, 5.5, 1.0] },
            { name: "Montante Dianteiro Direito do Trem", hexColor: "#18181b", position: [7.5, 3.0, 7.0], rotation: [0, 0, -0.35], scale: [0.8, 5.5, 1.0] },
            { name: "Montante Traseiro Esquerdo do Trem", hexColor: "#18181b", position: [-7.5, 3.0, -7.0], rotation: [0, 0, 0.35], scale: [0.8, 5.5, 1.0] },
            { name: "Montante Traseiro Direito do Trem", hexColor: "#18181b", position: [7.5, 3.0, -7.0], rotation: [0, 0, -0.35], scale: [0.8, 5.5, 1.0] },
            // Chassi e Fuselagem
            { name: "Placa Inferior Estrutural Carbono", hexColor: "#09090b", metalness: 0.5, position: [0, 5.5, 0], scale: [12, 0.6, 22] },
            { name: "Fuselagem Central Monocoque", hexColor: "#18181b", clearcoat: 0.9, position: [0, 7.0, 0], scale: [10, 2.5, 20] },
            { name: "Canopy Superior Aerodinâmico", shapeType: "curved_panel", hexColor: "#1e293b", clearcoat: 1.0, position: [0, 8.8, 1.0], scale: [9, 1.8, 14] },
            { name: "Baia Smart LiPo Integrada", hexColor: "#0f172a", roughness: 0.4, position: [0, 8.2, -5.0], scale: [7.5, 1.8, 8] },
            { name: "Indicador LED de Carga da Bateria", hexColor: "#10b981", emissive: "#10b981", emissiveIntensity: 2.5, position: [0, 9.2, -5.0], scale: [4, 0.2, 0.5] },
            // Gimbal e Câmera 4K
            { name: "Suporte Superior do Gimbal", hexColor: "#09090b", position: [0, 4.8, 9.5], scale: [3, 0.8, 3] },
            { name: "Braço de Controle Yaw/Pitch em Magnésio", hexColor: "#334155", metalness: 0.95, position: [0, 4.0, 9.5], scale: [0.6, 1.8, 2.5] },
            { name: "Corpo da Câmera 4K Esférica", shapeType: "sphere", hexColor: "#09090b", metalness: 0.8, position: [0, 3.4, 10.5], scale: [2.6, 2.6, 2.6] },
            { name: "Lente Óptica de Vidro Polarizado", shapeType: "cylinder", rotation: [1.5708, 0, 0], hexColor: "#38bdf8", clearcoat: 1.0, roughness: 0.05, position: [0, 3.4, 11.8], scale: [1.6, 0.6, 1.6] },
            // 4 Braços em X
            { name: "Braço Dianteiro Esquerdo em Carbono", hexColor: "#09090b", position: [-10.5, 6.2, 10.5], rotation: [0, 0.7854, 0], scale: [18, 1.0, 1.8] },
            { name: "Braço Dianteiro Direito em Carbono", hexColor: "#09090b", position: [10.5, 6.2, 10.5], rotation: [0, -0.7854, 0], scale: [18, 1.0, 1.8] },
            { name: "Braço Traseiro Esquerdo em Carbono", hexColor: "#09090b", position: [-10.5, 6.2, -10.5], rotation: [0, -0.7854, 0], scale: [18, 1.0, 1.8] },
            { name: "Braço Traseiro Direito em Carbono", hexColor: "#09090b", position: [10.5, 6.2, -10.5], rotation: [0, 0.7854, 0], scale: [18, 1.0, 1.8] },
            // Motores e Hélices
            { name: "Base do Motor Dianteiro Esquerdo", shapeType: "cylinder", hexColor: "#334155", position: [-17.0, 6.8, 17.0], scale: [3.2, 0.6, 3.2] },
            { name: "Rotor do Motor Dianteiro Esquerdo", shapeType: "cylinder", hexColor: "#0284c7", metalness: 0.98, position: [-17.0, 7.6, 17.0], scale: [2.8, 1.4, 2.8] },
            { name: "Hélice Dianteira Esquerda de Carbono", hexColor: "#171717", position: [-17.0, 8.8, 17.0], scale: [15.0, 0.25, 2.2] },
            { name: "Base do Motor Dianteiro Direito", shapeType: "cylinder", hexColor: "#334155", position: [17.0, 6.8, 17.0], scale: [3.2, 0.6, 3.2] },
            { name: "Rotor do Motor Dianteiro Direito", shapeType: "cylinder", hexColor: "#0284c7", metalness: 0.98, position: [17.0, 7.6, 17.0], scale: [2.8, 1.4, 2.8] },
            { name: "Hélice Dianteira Direita de Carbono", hexColor: "#171717", position: [17.0, 8.8, 17.0], scale: [15.0, 0.25, 2.2] },
            { name: "Base do Motor Traseiro Esquerdo", shapeType: "cylinder", hexColor: "#334155", position: [-17.0, 6.8, -17.0], scale: [3.2, 0.6, 3.2] },
            { name: "Rotor do Motor Traseiro Esquerdo", shapeType: "cylinder", hexColor: "#0284c7", metalness: 0.98, position: [-17.0, 7.6, -17.0], scale: [2.8, 1.4, 2.8] },
            { name: "Hélice Traseira Esquerda de Carbono", hexColor: "#171717", position: [-17.0, 8.8, -17.0], scale: [15.0, 0.25, 2.2] },
            { name: "Base do Motor Traseiro Direito", shapeType: "cylinder", hexColor: "#334155", position: [17.0, 6.8, -17.0], scale: [3.2, 0.6, 3.2] },
            { name: "Rotor do Motor Traseiro Direito", shapeType: "cylinder", hexColor: "#0284c7", metalness: 0.98, position: [17.0, 7.6, -17.0], scale: [2.8, 1.4, 2.8] },
            { name: "Hélice Traseira Direita de Carbono", hexColor: "#171717", position: [17.0, 8.8, -17.0], scale: [15.0, 0.25, 2.2] },
            // Luzes de Navegação
            { name: "LED Navegação Bombordo (Vermelho)", shapeType: "sphere", hexColor: "#ef4444", emissive: "#ef4444", emissiveIntensity: 3.0, position: [-17.0, 6.0, 17.0], scale: [0.8, 0.8, 0.8] },
            { name: "LED Navegação Estibordo (Verde)", shapeType: "sphere", hexColor: "#22c55e", emissive: "#22c55e", emissiveIntensity: 3.0, position: [17.0, 6.0, 17.0], scale: [0.8, 0.8, 0.8] },
            { name: "LED Strobe Traseiro Esquerdo (Branco)", hexColor: "#ffffff", emissive: "#ffffff", emissiveIntensity: 3.0, position: [-17.0, 6.0, -17.0], scale: [0.8, 0.8, 0.8] },
            { name: "LED Strobe Traseiro Direito (Branco)", hexColor: "#ffffff", emissive: "#ffffff", emissiveIntensity: 3.0, position: [17.0, 6.0, -17.0], scale: [0.8, 0.8, 0.8] },
          ];

          const reply = `Aqui está o projeto aerodinâmico de precisão do **Drone Tático 4K (UAV Quadcopter)**! A geometria conta com trem de pouso duplo nivelado no solo, fuselagem monocoque de fibra de carbono com cúpula aerodinâmica, gimbal frontal estabilizado de 3 eixos com câmera 4K, e 4 braços simétricos em X com motores brushless e hélices de carbono.

\`\`\`json
{
  "action": "build_3d",
  "projectName": "DRONE TATICO 4K PRO",
  "replace": true,
  "parts": ${JSON.stringify(droneParts, null, 2)}
}
\`\`\``;
          return res.json({ reply });
        }
      }

      const inputBlocks: any[] = [];
      if (lastMessage?.imageBase64 && lastMessage.imageBase64.includes(",")) {
        const [meta, base64Data] = lastMessage.imageBase64.split(",");
        const mimeTypeMatch = meta.match(/data:(.*?);/);
        const mimeType = mimeTypeMatch ? mimeTypeMatch[1] : "image/jpeg";
        inputBlocks.push({
          type: "image",
          mime_type: mimeType,
          data: base64Data,
        });
      }
      inputBlocks.push({ type: "text", text: systemPrompt });

      const interaction = await generateWithFallback(ai, {
        input: inputBlocks,
        generation_config: {
          max_output_tokens: allvaCreatorMode ? 2800 : 4096,
        },
      });

      let replyText = interaction.output_text?.trim() || "Desculpe, não consegui formular uma resposta no momento.";
      if (allvaCreatorMode) {
        try {
          const match = replyText.match(/```json\s*([\s\S]*?)\s*```/);
          if (match) {
            const parsed = JSON.parse(match[1]);
            if (parsed.action === "build_3d" && Array.isArray(parsed.parts)) {
              // 1. Sanitize any toy/electronic battery names
              parsed.parts = parsed.parts.map((p: any) => {
                const pName = (p.name || "").toLowerCase();
                if (pName.includes("bateria 9v") || pName.includes("9v") || pName.includes("pilha")) {
                  return {
                    ...p,
                    name: "Canopy Superior / Smart LiPo Bay",
                    hexColor: "#1e293b",
                    metalness: 0.7,
                    roughness: 0.3,
                    clearcoat: 0.9,
                    shapeType: p.shapeType === "box" ? "box" : "curved_panel"
                  };
                }
                return p;
              });

              // 2. Symmetry verification: If an asymmetrical landing skid exists on -X with no match on +X, duplicate it symmetrically
              const isDrone = (parsed.projectName || "").toLowerCase().includes("drone") || 
                              parsed.parts.some((p: any) => (p.name || "").toLowerCase().includes("hélice") || (p.name || "").toLowerCase().includes("propeller"));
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
                      rotation: ls.rotation ? [ls.rotation[0], -ls.rotation[1], -ls.rotation[2]] : [0, 0, 0]
                    });
                  });
                }
              }

              // 3. Ground plane calibration: ensure bottom of skids/wheels touch ground level (Y = 0)
              let minY = Infinity;
              parsed.parts.forEach((p: any) => {
                const py = p.position ? p.position[1] : 0;
                const sy = p.scale ? p.scale[1] : 1;
                const bottomY = py - sy / 2;
                if (bottomY < minY) minY = bottomY;
              });
              if (minY !== Infinity && Math.abs(minY) > 0.05 && minY < 30) {
                const yShift = -minY;
                parsed.parts = parsed.parts.map((p: any) => ({
                  ...p,
                  position: p.position ? [p.position[0], Number((p.position[1] + yShift).toFixed(2)), p.position[2]] : [0, yShift, 0]
                }));
              }

              replyText = replyText.replace(match[0], "```json\n" + JSON.stringify(parsed, null, 2) + "\n```");
            }
          }
        } catch (e) {
          console.warn("[3D post-processing error]:", e);
        }
      }

      res.json({ reply: replyText });
    } catch (err: any) {
      console.error("[ai-chat error]:", err);
      let errorMsg = err.message || "Erro de comunicação com o servidor Allva AI.";
      if (err.status === 429 || errorMsg.includes("429") || errorMsg.includes("RESOURCE_EXHAUSTED")) {
        errorMsg = "A IA está com alta demanda neste momento. Por favor, tente novamente em alguns segundos.";
      } else if (err.status === 503 || errorMsg.includes("503")) {
        errorMsg = "O serviço de IA está temporariamente ocupado. Por favor, tente de novo.";
      }
      res.status(500).json({ error: errorMsg });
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
      console.error("[generate-enclosure error]:", err);
      res.status(err.status || 500).json({ error: err.message || "Failed to generate enclosure" });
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
      console.error("[circuit-review error]:", err);
      res.status(err.status || 500).json({ error: err.message || "Failed to review circuit" });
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

      let mimeType = "image/jpeg";
      let base64Data = imageBase64;
      if (imageBase64.includes(",")) {
        const [meta, rawData] = imageBase64.split(",");
        const match = meta.match(/data:(.*?);/);
        if (match) mimeType = match[1];
        base64Data = rawData;
      }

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
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || "{}");

      // Apply rigorous auto-alignment & pin-accurate wire/trace routing
      const aligned = alignAndRouteConvertedCircuit(
        parsed.elements || [],
        parsed.pcbElements || [],
        {
          boardShape: boardShape || "rect",
          pinConnections: Array.isArray(parsed.pinConnections) ? parsed.pinConnections : [],
        }
      );
      parsed.elements = aligned.elements;
      parsed.pcbElements = aligned.pcbElements;

      res.json(parsed);
    } catch (err: any) {
      console.error("[photo-to-circuit error]:", err);
      const status = typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;
      let errorMsg = err?.message || "Não foi possível analisar a foto do circuito com a Allva AI.";
      if (status === 429 || errorMsg.includes("429") || errorMsg.includes("RESOURCE_EXHAUSTED")) {
        errorMsg = "Limite temporário de requisições da Allva AI atingido. Aguarde alguns segundos e tente novamente.";
      } else if (status === 503 || errorMsg.includes("503") || errorMsg.includes("high demand")) {
        errorMsg = "Serviço Allva AI Vision temporariamente congestionado. Tente novamente em instantes.";
      }
      res.status(status).json({ error: errorMsg });
    }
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

