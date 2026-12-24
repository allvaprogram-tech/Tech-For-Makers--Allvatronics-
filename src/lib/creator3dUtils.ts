export const VALID_SHAPE_TYPES = new Set([
  "box",
  "rounded_box",
  "cylinder",
  "sphere",
  "torus",
  "cone",
  "plane",
  "pyramid",
  "prism",
  "capsule",
  "ring",
  "curved_line",
  "curved_hook",
  "bent_tube",
  "curved_panel",
  "curved_glass",
  "curved_bumper",
  "fender_arch",
  "elbow_90",
  "elbow_45",
  "u_bend",
  "s_bend",
  "wedge",
  "hemisphere",
  "dodecahedron",
  "icosahedron",
  "octahedron",
  "tetrahedron",
  "torusKnot",
  "lathe",
  "tube_curve",
  "custom",
]);

const SHAPE_ALIASES: Record<string, string> = {
  cube: "box",
  rect: "box",
  rectangular: "box",
  roundedbox: "rounded_box",
  "rounded-box": "rounded_box",
  bevel_box: "rounded_box",
  chamfer_box: "rounded_box",
  revolve: "lathe",
  turned: "lathe",
  lathe_profile: "lathe",
  tube: "tube_curve",
  curved_tube: "tube_curve",
  spline: "tube_curve",
  pipe: "tube_curve",
  dome: "hemisphere",
  half_sphere: "hemisphere",
  arch: "fender_arch",
  wheel_arch: "fender_arch",
  hook: "curved_hook",
  ear_hook: "curved_hook",
  shell: "curved_panel",
  panel: "curved_panel",
  roof: "curved_panel",
  curved_roof: "curved_panel",
  aerodynamic_roof: "curved_panel",
  hood: "curved_panel",
  curved_hood: "curved_panel",
  door_panel: "curved_panel",
  windshield: "curved_glass",
  curved_windshield: "curved_glass",
  canopy: "curved_glass",
  panoramic_glass: "curved_glass",
  visor: "curved_glass",
  rear_glass: "curved_glass",
  "curved-glass": "curved_glass",
  bumper: "curved_bumper",
  front_bumper: "curved_bumper",
  rear_bumper: "curved_bumper",
  sport_bumper: "curved_bumper",
  diffuser_bumper: "curved_bumper",
  "curved-bumper": "curved_bumper",
  ramp: "wedge",
  triangle_prism: "wedge",
  torus_knot: "torusKnot",
};

export function normalizeShapeType(raw: any): string {
  if (typeof raw !== "string" || !raw.trim()) return "box";
  const key = raw.trim();
  if (VALID_SHAPE_TYPES.has(key)) return key;
  const lower = key.toLowerCase();
  if (VALID_SHAPE_TYPES.has(lower)) return lower;
  if (SHAPE_ALIASES[lower]) return SHAPE_ALIASES[lower];
  return "box";
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function toVec3(val: any, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(val) || val.length < 3) return fallback;
  const x = Number(val[0]);
  const y = Number(val[1]);
  const z = Number(val[2]);
  return [
    Number.isFinite(x) ? x : fallback[0],
    Number.isFinite(y) ? y : fallback[1],
    Number.isFinite(z) ? z : fallback[2],
  ];
}

function toSafeHex(val: any, fallback = "#cbd5e1"): string {
  if (typeof val !== "string") return fallback;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return fallback;
}

function normalizeLathePoints(raw: any): Array<[number, number]> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pts: Array<[number, number]> = [];
  for (const pt of raw) {
    if (Array.isArray(pt) && pt.length >= 2) {
      const r = Number(pt[0]);
      const y = Number(pt[1]);
      if (Number.isFinite(r) && Number.isFinite(y)) {
        pts.push([Math.max(0, r), y]);
      }
    } else if (pt && typeof pt === "object") {
      const r = Number(pt.r ?? pt.x ?? pt.radius);
      const y = Number(pt.y ?? pt.h ?? pt.height);
      if (Number.isFinite(r) && Number.isFinite(y)) {
        pts.push([Math.max(0, r), y]);
      }
    }
  }
  return pts.length >= 2 ? pts : undefined;
}

function normalizeCurvePoints(raw: any): Array<[number, number, number]> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pts: Array<[number, number, number]> = [];
  for (const pt of raw) {
    if (Array.isArray(pt) && pt.length >= 3) {
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      const z = Number(pt[2]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        pts.push([x, y, z]);
      }
    } else if (pt && typeof pt === "object") {
      const x = Number(pt.x);
      const y = Number(pt.y);
      const z = Number(pt.z);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        pts.push([x, y, z]);
      }
    }
  }
  return pts.length >= 2 ? pts : undefined;
}

function normalizeSubShape(sub: any): any | null {
  if (!sub || typeof sub !== "object") return null;
  let type = normalizeShapeType(sub.type || sub.shapeType);
  const lathePoints = normalizeLathePoints(sub.lathePoints || sub.profile);
  const curvePoints = normalizeCurvePoints(sub.curvePoints || sub.points);
  if (type === "lathe" && !lathePoints) type = "cylinder";
  if (type === "tube_curve" && !curvePoints) type = "capsule";

  const out: any = {
    type,
    position: toVec3(sub.position, [0, 0, 0]),
    rotation: toVec3(sub.rotation, [0, 0, 0]),
    color: toSafeHex(sub.color || sub.hexColor, "#cbd5e1"),
  };
  if (Array.isArray(sub.args) && sub.args.length > 0) {
    out.args = sub.args.map((n: any) => (Number.isFinite(Number(n)) ? Number(n) : 1));
  }
  if (lathePoints) out.lathePoints = lathePoints;
  if (curvePoints) out.curvePoints = curvePoints;
  if (Number.isFinite(Number(sub.tubeRadius))) {
    out.tubeRadius = Math.max(0.04, Number(sub.tubeRadius));
  }
  if (Number.isFinite(Number(sub.bevelRadius))) {
    out.bevelRadius = Math.max(0.02, Number(sub.bevelRadius));
  }
  if (Number.isFinite(Number(sub.archHeight))) {
    out.archHeight = clamp(Number(sub.archHeight), -5, 5);
  }
  if (Number.isFinite(Number(sub.wrapDepth))) {
    out.wrapDepth = clamp(Number(sub.wrapDepth), 0, 1.5);
  }
  if (Number.isFinite(Number(sub.taperTop))) {
    out.taperTop = clamp(Number(sub.taperTop), 0.35, 1.15);
  }
  if (Number.isFinite(Number(sub.wrapAngle))) {
    out.wrapAngle = clamp(Number(sub.wrapAngle), 0.1, Math.PI);
  }
  if (sub.closed !== undefined) out.closed = Boolean(sub.closed);
  if (sub.metalness !== undefined) out.metalness = clamp(Number(sub.metalness) || 0, 0, 1);
  if (sub.roughness !== undefined) out.roughness = clamp(Number(sub.roughness) || 0.4, 0.04, 1);
  if (sub.clearcoat !== undefined) out.clearcoat = clamp(Number(sub.clearcoat) || 0, 0, 1);
  if (sub.clearcoatRoughness !== undefined) out.clearcoatRoughness = clamp(Number(sub.clearcoatRoughness) || 0.15, 0.04, 1);
  if (sub.ior !== undefined) out.ior = clamp(Number(sub.ior) || 1.45, 1.0, 2.33);
  if (sub.reflectivity !== undefined) out.reflectivity = clamp(Number(sub.reflectivity) || 0.6, 0, 1);
  if (sub.envMapIntensity !== undefined) out.envMapIntensity = clamp(Number(sub.envMapIntensity) || 1.2, 0.2, 3);
  if (sub.sheen !== undefined) out.sheen = clamp(Number(sub.sheen) || 0, 0, 1);
  if (sub.opacity !== undefined) {
    out.opacity = clamp(Number(sub.opacity) || 1, 0.08, 1);
    if (out.opacity < 1) out.transparent = true;
  }
  if (sub.transparent !== undefined) out.transparent = Boolean(sub.transparent);
  if (sub.emissive) {
    out.emissive = toSafeHex(sub.emissive, "#000000");
    out.emissiveIntensity = clamp(Number(sub.emissiveIntensity ?? 1.5), 0, 6);
  }
  return out;
}

// Rotated half-extent in world Y for axis-aligned bounding box [hx, hy, hz] rotated by Euler XYZ
function computeRotatedHalfY(hx: number, hy: number, hz: number, rot: [number, number, number]): number {
  const [rx, ry, rz] = rot;
  if (Math.abs(rx) < 1e-4 && Math.abs(ry) < 1e-4 && Math.abs(rz) < 1e-4) {
    return hy;
  }
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  let maxAbsY = 0;
  for (const ix of [-1, 1]) {
    for (const iy of [-1, 1]) {
      for (const iz of [-1, 1]) {
        const px = ix * hx;
        const py = iy * hy;
        const pz = iz * hz;
        const x1 = px * cz - py * sz;
        const y1 = px * sz + py * cz;
        const z1 = pz;
        const y2 = y1;
        const z2 = -x1 * sy + z1 * cy;
        const y3 = y2 * cx - z2 * sx;
        if (Math.abs(y3) > maxAbsY) maxAbsY = Math.abs(y3);
      }
    }
  }
  return maxAbsY;
}

export function normalizeBuild3DParts(
  rawParts: any[],
  shouldGround = true
): any[] {
  if (!Array.isArray(rawParts)) return [];

  const normalized = rawParts
    .filter((p) => p && typeof p === "object")
    .map((p: any, idx: number) => {
      let shapeType = normalizeShapeType(p.shapeType || p.type);
      const lathePoints = normalizeLathePoints(p.lathePoints || p.profile);
      const curvePoints = normalizeCurvePoints(p.curvePoints || p.points);
      const subShapes = Array.isArray(p.subShapes)
        ? p.subShapes.map(normalizeSubShape).filter(Boolean)
        : undefined;

      if (shapeType === "custom" && (!subShapes || subShapes.length === 0)) {
        shapeType = "box";
      }
      if (shapeType === "lathe" && !lathePoints) {
        shapeType = "cylinder";
      }
      if (shapeType === "tube_curve" && !curvePoints) {
        shapeType = "capsule";
      }

      const pos = toVec3(p.position || p.transform?.position, [0, 0, 0]);
      const rot = toVec3(p.rotation || p.transform?.rotation, [0, 0, 0]);
      const rawScale = toVec3(p.scale || p.transform?.scale, [2, 2, 2]);
      const scale: [number, number, number] = [
        Math.max(0.06, Math.abs(rawScale[0]) || 1),
        Math.max(0.06, Math.abs(rawScale[1]) || 1),
        Math.max(0.06, Math.abs(rawScale[2]) || 1),
      ];

      // Auto-derive scale bounding hints for tube_curve if default
      let finalScale = scale;
      const tubeRadius = Number.isFinite(Number(p.tubeRadius))
        ? Math.max(0.05, Number(p.tubeRadius))
        : Math.max(0.08, Math.min(scale[0], scale[1]) * 0.45);

      if (shapeType === "tube_curve" && curvePoints && (!p.scale || (rawScale[0] === 2 && rawScale[1] === 2))) {
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        curvePoints.forEach(([cx, cy, cz]) => {
          minX = Math.min(minX, cx); maxX = Math.max(maxX, cx);
          minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
          minZ = Math.min(minZ, cz); maxZ = Math.max(maxZ, cz);
        });
        finalScale = [
          Math.max(tubeRadius * 2, maxX - minX + tubeRadius * 2),
          Math.max(tubeRadius * 2, maxY - minY + tubeRadius * 2),
          Math.max(tubeRadius * 2, maxZ - minZ + tubeRadius * 2),
        ];
      }

      const metalness = clamp(
        Number.isFinite(Number(p.metalness))
          ? Number(p.metalness)
          : shapeType === "curved_glass"
            ? 0.1
            : 0.45,
        0,
        1
      );
      const roughness = clamp(
        Number.isFinite(Number(p.roughness))
          ? Number(p.roughness)
          : shapeType === "curved_glass"
            ? 0.05
            : 0.4,
        0.04,
        1
      );
      const opacity =
        p.opacity !== undefined
          ? clamp(Number(p.opacity) || 1, 0.08, 1)
          : p.transparent || shapeType === "curved_glass"
            ? 0.35
            : 1;
      const transparent = Boolean(p.transparent || opacity < 0.99);
      const clearcoat = clamp(
        Number.isFinite(Number(p.clearcoat))
          ? Number(p.clearcoat)
          : shapeType === "curved_glass" || shapeType === "curved_bumper" || metalness > 0.65
            ? 0.9
            : 0.15,
        0,
        1
      );

      const out: any = {
        ...p,
        name: typeof p.name === "string" && p.name.trim() ? p.name.trim() : `Peça 3D ${idx + 1}`,
        shapeType,
        hexColor: toSafeHex(p.hexColor || p.color, shapeType === "curved_glass" ? "#38bdf8" : "#cbd5e1"),
        metalness,
        roughness,
        clearcoat,
        clearcoatRoughness: clamp(Number(p.clearcoatRoughness ?? 0.1), 0.04, 1),
        ior: clamp(Number(p.ior ?? (transparent ? 1.52 : 1.45)), 1.0, 2.33),
        reflectivity: clamp(Number(p.reflectivity ?? (clearcoat > 0.5 ? 0.95 : 0.65)), 0, 1),
        envMapIntensity: clamp(Number(p.envMapIntensity ?? (metalness > 0.5 ? 1.45 : 1.15)), 0.2, 3),
        sheen: clamp(Number(p.sheen ?? 0), 0, 1),
        opacity,
        transparent,
        position: pos,
        rotation: rot,
        scale: finalScale,
      };

      if (p.emissive && p.emissive !== "#000000") {
        out.emissive = toSafeHex(p.emissive, "#38bdf8");
        out.emissiveIntensity = clamp(Number(p.emissiveIntensity ?? 1.5), 0, 6);
      } else {
        out.emissive = "#000000";
        out.emissiveIntensity = 0;
      }

      if (lathePoints) out.lathePoints = lathePoints;
      if (curvePoints) {
        out.curvePoints = curvePoints;
        out.tubeRadius = tubeRadius;
        out.closed = Boolean(p.closed);
      }
      if (Number.isFinite(Number(p.bevelRadius))) {
        out.bevelRadius = Math.max(0.02, Number(p.bevelRadius));
      }
      if (Number.isFinite(Number(p.archHeight))) {
        out.archHeight = clamp(Number(p.archHeight), -5, 5);
      }
      if (Number.isFinite(Number(p.wrapDepth))) {
        out.wrapDepth = clamp(Number(p.wrapDepth), 0, 1.5);
      }
      if (Number.isFinite(Number(p.taperTop))) {
        out.taperTop = clamp(Number(p.taperTop), 0.35, 1.15);
      }
      if (Number.isFinite(Number(p.wrapAngle))) {
        out.wrapAngle = clamp(Number(p.wrapAngle), 0.1, Math.PI);
      }
      if (subShapes && subShapes.length > 0) {
        out.subShapes = subShapes;
      }
      return out;
    });

  if (shouldGround && normalized.length > 0) {
    let minY = Infinity;
    for (const p of normalized) {
      const py = p.position[1];
      if (p.shapeType === "tube_curve" && Array.isArray(p.curvePoints)) {
        const r = p.tubeRadius || 0.2;
        for (const pt of p.curvePoints) {
          minY = Math.min(minY, py + pt[1] - r);
        }
      } else if (p.shapeType === "curved_hook") {
        minY = Math.min(minY, py - p.scale[1]);
      } else {
        const halfY = computeRotatedHalfY(p.scale[0] / 2, p.scale[1] / 2, p.scale[2] / 2, p.rotation);
        minY = Math.min(minY, py - halfY);
      }
    }
    if (Number.isFinite(minY) && Math.abs(minY) > 0.05 && Math.abs(minY) < 80) {
      const shiftY = -minY;
      for (const p of normalized) {
        p.position = [
          p.position[0],
          Number((p.position[1] + shiftY).toFixed(3)),
          p.position[2],
        ];
      }
    }
  }

  return normalized;
}

function stripJsonNoise(raw: string): string {
  // Remove trailing commas before } or ] without disturbing strings
  let out = "";
  let inString = false;
  let escape = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escape) {
      out += ch;
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      out += ch;
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (!inString && ch === ",") {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j])) j++;
      if (raw[j] === "]" || raw[j] === "}") {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function repairTruncatedPartsJson(jsonCandidate: string): any | null {
  const partsMatch = jsonCandidate.match(/"parts"\s*:\s*\[/);
  if (!partsMatch || partsMatch.index === undefined) return null;

  const prefix = jsonCandidate.slice(0, partsMatch.index + partsMatch[0].length);
  const rest = jsonCandidate.slice(partsMatch.index + partsMatch[0].length);

  let inString = false;
  let escape = false;
  let depth = 0;
  let lastCompletePartEnd = -1;

  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        lastCompletePartEnd = i;
      } else if (depth < 0) {
        break;
      }
    } else if (ch === "]" && depth === 0) {
      break;
    }
  }

  if (lastCompletePartEnd === -1) return null;
  const repaired = stripJsonNoise(`${prefix}${rest.slice(0, lastCompletePartEnd + 1)}\n  ]\n}`);
  try {
    return JSON.parse(repaired);
  } catch {
    return null;
  }
}

export interface StreamingPartsExtraction {
  displayReply: string;
  parts: any[];
  projectName?: string;
  replace: boolean;
  inJsonBlock: boolean;
}

export function extractStreamingPartsFromText(rawText: string): StreamingPartsExtraction {
  if (!rawText || typeof rawText !== "string") {
    return { displayReply: "", parts: [], replace: true, inJsonBlock: false };
  }

  const fenceIdx = rawText.search(/```(?:json)?/i);
  const bareJsonIdx = fenceIdx === -1 ? rawText.search(/\{\s*"(?:action|projectName|parts)"/) : -1;
  const splitIdx = fenceIdx !== -1 ? fenceIdx : bareJsonIdx;

  const displayReply = splitIdx !== -1 ? rawText.slice(0, splitIdx).trim() : rawText.trim();
  if (splitIdx === -1) {
    return { displayReply, parts: [], replace: true, inJsonBlock: false };
  }

  const jsonSection = rawText.slice(splitIdx);
  const projectMatch = jsonSection.match(/"projectName"\s*:\s*"([^"]+)"/);
  const replaceMatch = jsonSection.match(/"replace"\s*:\s*(true|false)/);
  const projectName = projectMatch?.[1]?.trim();
  const replace = replaceMatch ? replaceMatch[1] === "true" : true;

  const partsKeyMatch = jsonSection.match(/"parts"\s*:\s*\[/);
  if (!partsKeyMatch || partsKeyMatch.index === undefined) {
    return { displayReply, parts: [], projectName, replace, inJsonBlock: true };
  }

  const rest = jsonSection.slice(partsKeyMatch.index + partsKeyMatch[0].length);
  const rawObjects: any[] = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let objStart = -1;

  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && objStart !== -1) {
        const chunk = stripJsonNoise(rest.slice(objStart, i + 1));
        try {
          const parsedObj = JSON.parse(chunk);
          if (parsedObj && typeof parsedObj === "object") {
            rawObjects.push(parsedObj);
          }
        } catch {
          // Ignore malformed partial chunk
        }
        objStart = -1;
      } else if (depth < 0) {
        break;
      }
    } else if (ch === "]" && depth === 0) {
      break;
    }
  }

  return {
    displayReply,
    parts: normalizeBuild3DParts(rawObjects, false),
    projectName,
    replace,
    inJsonBlock: true,
  };
}

export interface ExtractedActionJson {
  data: any;
  fullMatch?: string;
}

export function extractActionJsonFromReply(replyText: string): ExtractedActionJson | null {
  if (!replyText || typeof replyText !== "string") return null;

  const fenceMatch = replyText.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  let jsonStr = "";
  let fullMatch: string | undefined;

  if (fenceMatch && fenceMatch[1].trim().startsWith("{")) {
    jsonStr = fenceMatch[1].trim();
    fullMatch = fenceMatch[0];
  } else {
    const actionIdx = replyText.search(/\{\s*"(?:action|projectName|parts)"/);
    if (actionIdx !== -1) {
      jsonStr = replyText.slice(actionIdx).trim();
      fullMatch = jsonStr;
    }
  }

  if (!jsonStr) return null;

  const cleaned = stripJsonNoise(jsonStr);
  try {
    return { data: JSON.parse(cleaned), fullMatch };
  } catch {
    const repaired = repairTruncatedPartsJson(cleaned);
    if (repaired) {
      return { data: repaired, fullMatch };
    }
    const lastBrace = cleaned.lastIndexOf("}");
    if (lastBrace > 0) {
      try {
        return { data: JSON.parse(cleaned.slice(0, lastBrace + 1)), fullMatch };
      } catch {
        return null;
      }
    }
  }

  return null;
}
