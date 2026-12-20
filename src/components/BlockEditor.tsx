import React, { useEffect, useMemo, useState } from 'react';
import { useEditor, DEFAULT_BLOCKS } from '../store';
import { BlockNode, BlockType } from '../types';
import {
  Play,
  Square,
  Trash2,
  ArrowUp,
  ArrowDown,
  Plus,
  Terminal,
  Code2,
  Sparkles,
  RotateCcw,
} from 'lucide-react';

const PIN_OPTIONS = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
];

const ANALOG_PINS = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', '32', '33', '34', '35'];
const PWM_PINS = ['3', '5', '6', '9', '10', '11', '13'];

export function compileBlocksToCpp(blocks: BlockNode[]): string {
  const outputPins = new Set<string>();
  const inputPins = new Set<string>();
  const declaredVars = new Map<string, string>();

  blocks.forEach((b) => {
    if ((b.type === 'set_pin' || b.type === 'pwm_pin') && b.pin !== undefined) {
      outputPins.add(String(b.pin));
    }
    if (b.type === 'if_condition' && (b.sensorType === 'digital' || b.sensorType === 'analog') && b.pin !== undefined) {
      const p = String(b.pin);
      if (!outputPins.has(p)) {
        inputPins.add(p);
      }
    }
    if (b.type === 'set_var' && b.varName) {
      const safeVar = b.varName.replace(/[^a-zA-Z0-9_]/g, '') || 'valor';
      if (!declaredVars.has(safeVar)) {
        declaredVars.set(safeVar, '0');
      }
    }
  });

  const needsSerial = blocks.some((b) => b.type === 'serial_print');
  const formatPinArg = (pin: number | string | undefined) => {
    const p = String(pin ?? 13).trim();
    return /^A\d+$/i.test(p) ? p.toUpperCase() : p;
  };

  let globals = '';
  declaredVars.forEach((initVal, name) => {
    globals += `int ${name} = ${initVal};\n`;
  });

  let setupBody = '';
  if (needsSerial) {
    setupBody += '  Serial.begin(9600);\n';
  }
  outputPins.forEach((p) => {
    setupBody += `  pinMode(${formatPinArg(p)}, OUTPUT);\n`;
  });
  inputPins.forEach((p) => {
    setupBody += `  pinMode(${formatPinArg(p)}, INPUT);\n`;
  });

  let loopBody = '';
  const hasForever = blocks.some((b) => b.type === 'forever');
  let inLoopSection = !hasForever;

  let setupDepth = 0;
  let loopDepth = 0;
  let repCounter = 0;

  const appendLine = (line: string, target: 'setup' | 'loop', depth: number) => {
    const pad = '  '.repeat(depth + 1);
    if (target === 'setup') setupBody += `${pad}${line}\n`;
    else loopBody += `${pad}${line}\n`;
  };

  blocks.forEach((b) => {
    if (b.type === 'start') {
      return;
    }
    if (b.type === 'forever') {
      while (setupDepth > 0) {
        setupDepth--;
        appendLine('}', 'setup', setupDepth);
      }
      inLoopSection = true;
      return;
    }

    const target: 'setup' | 'loop' = inLoopSection ? 'loop' : 'setup';
    const currentDepth = target === 'setup' ? setupDepth : loopDepth;

    switch (b.type) {
      case 'set_pin': {
        const pinArg = formatPinArg(b.pin);
        const val = b.value === 'LOW' ? 'LOW' : 'HIGH';
        appendLine(`digitalWrite(${pinArg}, ${val});`, target, currentDepth);
        break;
      }
      case 'pwm_pin': {
        const pinArg = formatPinArg(b.pin ?? 9);
        const pwm = Math.max(0, Math.min(255, Number(b.value ?? 128) || 0));
        appendLine(`analogWrite(${pinArg}, ${pwm});`, target, currentDepth);
        break;
      }
      case 'delay': {
        const ms = Math.max(0, Number(b.value ?? 500) || 0);
        appendLine(`delay(${ms});`, target, currentDepth);
        break;
      }
      case 'set_var': {
        const safeVar = (b.varName || 'contador').replace(/[^a-zA-Z0-9_]/g, '') || 'contador';
        const expr = (b.value || '0').trim();
        appendLine(`${safeVar} = ${expr};`, target, currentDepth);
        break;
      }
      case 'serial_print': {
        const raw = (b.text ?? '').trim();
        const isNumericOrIdent =
          /^-?\d+(\.\d+)?$/.test(raw) ||
          declaredVars.has(raw) ||
          raw.startsWith('digitalRead(') ||
          raw.startsWith('analogRead(');
        const arg = isNumericOrIdent
          ? raw
          : `"${raw.replace(/^["']|["']$/g, '').replace(/"/g, '\\"')}"`;
        appendLine(`Serial.println(${arg || '""'});`, target, currentDepth);
        break;
      }
      case 'comment': {
        const msg = (b.text || 'Nota').replace(/\n/g, ' ');
        appendLine(`// ${msg}`, target, currentDepth);
        break;
      }
      case 'repeat': {
        const cnt = Math.max(1, Number(b.count ?? 3) || 1);
        const varIdx = `_rep_${++repCounter}`;
        appendLine(`for (int ${varIdx} = 0; ${varIdx} < ${cnt}; ${varIdx}++) {`, target, currentDepth);
        if (target === 'setup') setupDepth++;
        else loopDepth++;
        break;
      }
      case 'if_condition': {
        const op = b.operator || '==';
        let cond = '';
        if (b.sensorType === 'analog') {
          const pinArg = formatPinArg(b.pin ?? 'A0');
          const cmp = Number(b.compareValue ?? 512) || 0;
          cond = `analogRead(${pinArg}) ${op} ${cmp}`;
        } else if (b.sensorType === 'variable') {
          const vn = (b.varName || 'contador').replace(/[^a-zA-Z0-9_]/g, '') || 'contador';
          const cmp = (b.compareValue ?? '10').trim() || '0';
          cond = `${vn} ${op} ${cmp}`;
        } else {
          const pinArg = formatPinArg(b.pin ?? 2);
          const cmp = b.compareValue === 'LOW' || b.compareValue === '0' ? 'LOW' : 'HIGH';
          cond = `digitalRead(${pinArg}) ${op} ${cmp}`;
        }
        appendLine(`if (${cond}) {`, target, currentDepth);
        if (target === 'setup') setupDepth++;
        else loopDepth++;
        break;
      }
      case 'else_branch': {
        if (currentDepth > 0) {
          const nextD = currentDepth - 1;
          appendLine('} else {', target, nextD);
        }
        break;
      }
      case 'end_block': {
        if (currentDepth > 0) {
          if (target === 'setup') {
            setupDepth--;
            appendLine('}', 'setup', setupDepth);
          } else {
            loopDepth--;
            appendLine('}', 'loop', loopDepth);
          }
        }
        break;
      }
    }
  });

  while (setupDepth > 0) {
    setupDepth--;
    appendLine('}', 'setup', setupDepth);
  }
  while (loopDepth > 0) {
    loopDepth--;
    appendLine('}', 'loop', loopDepth);
  }

  return `${globals ? globals + '\n' : ''}void setup() {\n${setupBody}}\n\nvoid loop() {\n${loopBody}}\n`;
}

const TEMPLATES: Record<string, { label: string; blocks: BlockNode[] }> = {
  blink: {
    label: 'Pisca LED (D13)',
    blocks: DEFAULT_BLOCKS,
  },
  button_led: {
    label: 'Botão + LED',
    blocks: [
      { id: 't-start', type: 'start' },
      { id: 't-forever', type: 'forever' },
      { id: 't-if', type: 'if_condition', sensorType: 'digital', pin: 2, operator: '==', compareValue: 'HIGH' },
      { id: 't-on', type: 'set_pin', pin: 13, value: 'HIGH' },
      { id: 't-s1', type: 'serial_print', text: 'Botão pressionado: LED ligado' },
      { id: 't-else', type: 'else_branch' },
      { id: 't-off', type: 'set_pin', pin: 13, value: 'LOW' },
      { id: 't-end', type: 'end_block' },
      { id: 't-delay', type: 'delay', value: '80' },
    ],
  },
  pwm_fade: {
    label: 'Pulso PWM (D9)',
    blocks: [
      { id: 'p-start', type: 'start' },
      { id: 'p-forever', type: 'forever' },
      { id: 'p-low', type: 'pwm_pin', pin: 9, value: '40' },
      { id: 'p-d1', type: 'delay', value: '350' },
      { id: 'p-mid', type: 'pwm_pin', pin: 9, value: '140' },
      { id: 'p-d2', type: 'delay', value: '350' },
      { id: 'p-hi', type: 'pwm_pin', pin: 9, value: '255' },
      { id: 'p-d3', type: 'delay', value: '450' },
    ],
  },
  repeat_serial: {
    label: 'Repetição + Serial',
    blocks: [
      { id: 'r-start', type: 'start' },
      { id: 'r-var', type: 'set_var', varName: 'ciclo', value: '0' },
      { id: 'r-forever', type: 'forever' },
      { id: 'r-rep', type: 'repeat', count: 3 },
      { id: 'r-on', type: 'set_pin', pin: 13, value: 'HIGH' },
      { id: 'r-d1', type: 'delay', value: '200' },
      { id: 'r-off', type: 'set_pin', pin: 13, value: 'LOW' },
      { id: 'r-d2', type: 'delay', value: '200' },
      { id: 'r-end', type: 'end_block' },
      { id: 'r-inc', type: 'set_var', varName: 'ciclo', value: 'ciclo + 1' },
      { id: 'r-ser', type: 'serial_print', text: 'ciclo' },
      { id: 'r-wait', type: 'delay', value: '800' },
    ],
  },
};

export function BlockEditor({ code, setCode }: { code: string; setCode: (c: string) => void }) {
  const {
    blocks,
    setBlocks,
    isSimulating,
    setIsSimulating,
    serialLogs,
    clearSerialLogs,
  } = useEditor();

  const [showCppPreview, setShowCppPreview] = useState(false);
  const [showSerial, setShowSerial] = useState(false);

  // Sync generated C++ on mount only when code is empty; block edits call applyBlocks
  useEffect(() => {
    if (!code || !code.trim()) {
      setCode(compileBlocksToCpp(blocks));
    }
  }, []);

  const applyBlocks = (next: BlockNode[]) => {
    setBlocks(next);
    setCode(compileBlocksToCpp(next));
  };

  const addBlock = (type: BlockType) => {
    const id = `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let newBlock: BlockNode = { id, type };
    if (type === 'set_pin') {
      newBlock = { id, type, pin: 13, value: 'HIGH' };
    } else if (type === 'pwm_pin') {
      newBlock = { id, type, pin: 9, value: '128' };
    } else if (type === 'delay') {
      newBlock = { id, type, value: '500' };
    } else if (type === 'repeat') {
      newBlock = { id, type, count: 3 };
    } else if (type === 'if_condition') {
      newBlock = { id, type, sensorType: 'digital', pin: 2, operator: '==', compareValue: 'HIGH' };
    } else if (type === 'set_var') {
      newBlock = { id, type, varName: 'contador', value: 'contador + 1' };
    } else if (type === 'serial_print') {
      newBlock = { id, type, text: 'AllvaTronics OK' };
    } else if (type === 'comment') {
      newBlock = { id, type, text: 'Minha lógica' };
    }
    applyBlocks([...blocks, newBlock]);
  };

  const removeBlock = (id: string) => {
    applyBlocks(blocks.filter((b) => b.id !== id));
  };

  const updateBlock = (id: string, updates: Partial<BlockNode>) => {
    applyBlocks(blocks.map((b) => (b.id === id ? { ...b, ...updates } : b)));
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target <= 0 || target >= blocks.length) return;
    if (blocks[index].type === 'start' || blocks[target].type === 'start') return;
    const copy = [...blocks];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    applyBlocks(copy);
  };

  const computedRows = useMemo(() => {
    let depth = 0;
    return blocks.map((b) => {
      if (b.type === 'start') {
        depth = 0;
        return { block: b, indent: 0 };
      }
      if (b.type === 'forever') {
        depth = 0;
        return { block: b, indent: 0 };
      }
      if (b.type === 'else_branch') {
        const d = Math.max(0, depth - 1);
        return { block: b, indent: d };
      }
      if (b.type === 'end_block') {
        depth = Math.max(0, depth - 1);
        return { block: b, indent: depth };
      }
      const rowIndent = depth;
      if (b.type === 'repeat' || b.type === 'if_condition') {
        depth += 1;
      }
      return { block: b, indent: rowIndent };
    });
  }, [blocks]);

  return (
    <div className="w-full h-full flex flex-col bg-[#16161a]">
      {/* Top Action & Templates Strip */}
      <div className="px-3 py-2 border-b border-[#2d2d33] bg-[#121215] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {Object.entries(TEMPLATES).map(([key, tpl]) => (
            <button
              key={key}
              type="button"
              onClick={() => applyBlocks(tpl.blocks.map((b, i) => ({ ...b, id: `${key}_${i}_${Date.now()}` })))}
              className="px-2 py-1 text-[11px] font-medium bg-[#1e1e24] hover:bg-[#2a2a33] text-gray-200 border border-[#2d2d33] rounded-md transition-colors"
            >
              {tpl.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCppPreview((v) => !v)}
            className={`flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
              showCppPreview
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-[#1e1e24] text-gray-300 border-[#2d2d33] hover:bg-[#2a2a33]'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            C++
          </button>
          <button
            type="button"
            onClick={() => setShowSerial((v) => !v)}
            className={`flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
              showSerial
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-[#1e1e24] text-gray-300 border-[#2d2d33] hover:bg-[#2a2a33]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Serial {serialLogs.length > 0 ? `(${serialLogs.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setCode(compileBlocksToCpp(blocks));
              setIsSimulating(!isSimulating);
            }}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-md border transition-colors ${
              isSimulating
                ? 'bg-red-600 hover:bg-red-500 text-white border-red-400/50'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/50'
            }`}
          >
            {isSimulating ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
            {isSimulating ? 'Parar Circuito' : 'Simular Circuito'}
          </button>
        </div>
      </div>

      {/* Main Workspace: Blocks + Optional C++ Preview */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 custom-scrollbar">
          {computedRows.map(({ block: b, indent }, index) => {
            const marginLeftPx = (b.type === 'start' || b.type === 'forever' ? 0 : 12) + indent * 20;

            return (
              <div
                key={b.id}
                style={{ marginLeft: `${marginLeftPx}px` }}
                className="flex items-center gap-1.5 transition-all"
              >
                {b.type === 'start' && (
                  <div className="min-h-[40px] bg-amber-500/20 border border-amber-500/50 rounded-lg flex items-center justify-between px-3.5 py-1.5 w-full text-amber-200 font-bold text-xs shadow-sm">
                    <span>Ao Iniciar (Setup)</span>
                    <span className="text-[10px] font-normal text-amber-300/70">Executa 1 vez ao ligar</span>
                  </div>
                )}

                {b.type === 'forever' && (
                  <div className="min-h-[40px] bg-emerald-500/20 border border-emerald-500/50 rounded-lg flex items-center justify-between px-3.5 py-1.5 w-full text-emerald-200 font-bold text-xs shadow-sm">
                    <span>Sempre (Loop Contínuo)</span>
                    <span className="text-[10px] font-normal text-emerald-300/70">Repete continuamente</span>
                  </div>
                )}

                {b.type === 'set_pin' && (
                  <div className="min-h-[42px] bg-blue-500/20 border border-blue-500/50 rounded-lg flex flex-wrap items-center gap-2 px-3 py-1.5 w-full text-blue-100 text-xs">
                    <span className="font-semibold">Definir Pino</span>
                    <select
                      className="bg-[#0f0f13] text-white px-2 py-1 rounded border border-blue-500/40 outline-none font-mono text-xs"
                      value={String(b.pin ?? 13)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateBlock(b.id, { pin: /^A\d+$/i.test(raw) ? raw : parseInt(raw, 10) });
                      }}
                    >
                      {PIN_OPTIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <span>para</span>
                    <select
                      className="bg-[#0f0f13] text-white px-2 py-1 rounded border border-blue-500/40 outline-none text-xs font-semibold"
                      value={b.value || 'HIGH'}
                      onChange={(e) => updateBlock(b.id, { value: e.target.value })}
                    >
                      <option value="HIGH">ALTO (5V / Ligar)</option>
                      <option value="LOW">BAIXO (0V / Desligar)</option>
                    </select>
                  </div>
                )}

                {b.type === 'pwm_pin' && (
                  <div className="min-h-[42px] bg-cyan-500/20 border border-cyan-500/50 rounded-lg flex flex-wrap items-center gap-2 px-3 py-1.5 w-full text-cyan-100 text-xs">
                    <span className="font-semibold">PWM Pino</span>
                    <select
                      className="bg-[#0f0f13] text-white px-2 py-1 rounded border border-cyan-500/40 outline-none font-mono text-xs"
                      value={String(b.pin ?? 9)}
                      onChange={(e) => updateBlock(b.id, { pin: parseInt(e.target.value, 10) })}
                    >
                      {PWM_PINS.map((p) => (
                        <option key={p} value={p}>
                          D{p}
                        </option>
                      ))}
                    </select>
                    <span>intensidade</span>
                    <input
                      type="number"
                      min={0}
                      max={255}
                      className="w-16 bg-[#0f0f13] text-white px-2 py-1 rounded border border-cyan-500/40 outline-none text-center font-mono text-xs"
                      value={b.value ?? '128'}
                      onChange={(e) => updateBlock(b.id, { value: e.target.value })}
                    />
                    <span className="text-[10px] text-cyan-300/70">(0–255)</span>
                  </div>
                )}

                {b.type === 'delay' && (
                  <div className="min-h-[42px] bg-purple-500/20 border border-purple-500/50 rounded-lg flex items-center gap-2 px-3 py-1.5 w-full text-purple-100 text-xs">
                    <span className="font-semibold">Esperar</span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      className="w-20 bg-[#0f0f13] text-white px-2 py-1 rounded border border-purple-500/40 outline-none text-center font-mono text-xs"
                      value={b.value ?? '500'}
                      onChange={(e) => updateBlock(b.id, { value: e.target.value })}
                    />
                    <span>ms</span>
                  </div>
                )}

                {b.type === 'repeat' && (
                  <div className="min-h-[42px] bg-orange-500/20 border border-orange-500/50 rounded-lg flex items-center gap-2 px-3 py-1.5 w-full text-orange-100 text-xs">
                    <span className="font-bold">Repetir</span>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      className="w-16 bg-[#0f0f13] text-white px-2 py-1 rounded border border-orange-500/40 outline-none text-center font-mono text-xs"
                      value={b.count ?? 3}
                      onChange={(e) => updateBlock(b.id, { count: parseInt(e.target.value, 10) || 1 })}
                    />
                    <span>vezes {'{'}</span>
                  </div>
                )}

                {b.type === 'if_condition' && (
                  <div className="min-h-[42px] bg-teal-500/20 border border-teal-500/50 rounded-lg flex flex-wrap items-center gap-1.5 px-3 py-1.5 w-full text-teal-100 text-xs">
                    <span className="font-bold">Se</span>
                    <select
                      className="bg-[#0f0f13] text-white px-2 py-1 rounded border border-teal-500/40 outline-none text-xs"
                      value={b.sensorType || 'digital'}
                      onChange={(e) => {
                        const st = e.target.value as 'digital' | 'analog' | 'variable';
                        updateBlock(b.id, {
                          sensorType: st,
                          pin: st === 'analog' ? 'A0' : 2,
                          compareValue: st === 'analog' ? '512' : st === 'variable' ? '5' : 'HIGH',
                          operator: st === 'digital' ? '==' : '>',
                        });
                      }}
                    >
                      <option value="digital">Ler Pino Digital</option>
                      <option value="analog">Ler Pino Analógico</option>
                      <option value="variable">Variável</option>
                    </select>

                    {b.sensorType === 'variable' ? (
                      <input
                        type="text"
                        className="w-24 bg-[#0f0f13] text-white px-2 py-1 rounded border border-teal-500/40 outline-none font-mono text-xs"
                        value={b.varName ?? 'contador'}
                        onChange={(e) => updateBlock(b.id, { varName: e.target.value })}
                      />
                    ) : (
                      <select
                        className="bg-[#0f0f13] text-white px-2 py-1 rounded border border-teal-500/40 outline-none font-mono text-xs"
                        value={String(b.pin ?? (b.sensorType === 'analog' ? 'A0' : '2'))}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateBlock(b.id, { pin: /^A\d+$/i.test(raw) ? raw : parseInt(raw, 10) });
                        }}
                      >
                        {(b.sensorType === 'analog' ? ANALOG_PINS : PIN_OPTIONS).map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    )}

                    <select
                      className="bg-[#0f0f13] text-white px-1.5 py-1 rounded border border-teal-500/40 outline-none font-mono text-xs"
                      value={b.operator || '=='}
                      onChange={(e) => updateBlock(b.id, { operator: e.target.value as BlockNode['operator'] })}
                    >
                      <option value="==">==</option>
                      <option value="!=">!=</option>
                      <option value=">">&gt;</option>
                      <option value="<">&lt;</option>
                      <option value=">=">&gt;=</option>
                      <option value="<=">&lt;=</option>
                    </select>

                    {b.sensorType === 'digital' || !b.sensorType ? (
                      <select
                        className="bg-[#0f0f13] text-white px-2 py-1 rounded border border-teal-500/40 outline-none text-xs font-semibold"
                        value={b.compareValue || 'HIGH'}
                        onChange={(e) => updateBlock(b.id, { compareValue: e.target.value })}
                      >
                        <option value="HIGH">ALTO (1)</option>
                        <option value="LOW">BAIXO (0)</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        className="w-16 bg-[#0f0f13] text-white px-2 py-1 rounded border border-teal-500/40 outline-none text-center font-mono text-xs"
                        value={b.compareValue ?? '512'}
                        onChange={(e) => updateBlock(b.id, { compareValue: e.target.value })}
                      />
                    )}
                    <span>então {'{'}</span>
                  </div>
                )}

                {b.type === 'else_branch' && (
                  <div className="min-h-[36px] bg-teal-600/20 border border-teal-500/40 rounded-lg flex items-center px-3 py-1 w-full text-teal-200 text-xs font-bold">
                    {'} Senão {'}
                  </div>
                )}

                {b.type === 'end_block' && (
                  <div className="min-h-[34px] bg-slate-700/30 border border-slate-600/50 rounded-lg flex items-center px-3 py-1 w-full text-gray-300 text-xs font-mono">
                    {'}'} Fim do Bloco
                  </div>
                )}

                {b.type === 'set_var' && (
                  <div className="min-h-[42px] bg-rose-500/20 border border-rose-500/50 rounded-lg flex flex-wrap items-center gap-2 px-3 py-1.5 w-full text-rose-100 text-xs">
                    <span className="font-semibold">Variável</span>
                    <input
                      type="text"
                      className="w-24 bg-[#0f0f13] text-white px-2 py-1 rounded border border-rose-500/40 outline-none font-mono text-xs"
                      value={b.varName ?? 'contador'}
                      onChange={(e) => updateBlock(b.id, { varName: e.target.value })}
                    />
                    <span>=</span>
                    <input
                      type="text"
                      className="flex-1 min-w-[90px] bg-[#0f0f13] text-white px-2 py-1 rounded border border-rose-500/40 outline-none font-mono text-xs"
                      value={b.value ?? '0'}
                      onChange={(e) => updateBlock(b.id, { value: e.target.value })}
                    />
                  </div>
                )}

                {b.type === 'serial_print' && (
                  <div className="min-h-[42px] bg-amber-600/20 border border-amber-500/50 rounded-lg flex flex-wrap items-center gap-2 px-3 py-1.5 w-full text-amber-100 text-xs">
                    <span className="font-semibold">Monitor Serial:</span>
                    <input
                      type="text"
                      className="flex-1 min-w-[120px] bg-[#0f0f13] text-white px-2 py-1 rounded border border-amber-500/40 outline-none font-mono text-xs"
                      placeholder="Texto ou variável"
                      value={b.text ?? ''}
                      onChange={(e) => updateBlock(b.id, { text: e.target.value })}
                    />
                  </div>
                )}

                {b.type === 'comment' && (
                  <div className="min-h-[38px] bg-zinc-700/30 border border-zinc-600/40 rounded-lg flex items-center gap-2 px-3 py-1 w-full text-zinc-300 text-xs">
                    <span className="font-mono text-zinc-400">//</span>
                    <input
                      type="text"
                      className="flex-1 bg-transparent text-zinc-200 outline-none text-xs italic"
                      value={b.text ?? ''}
                      onChange={(e) => updateBlock(b.id, { text: e.target.value })}
                    />
                  </div>
                )}

                {/* Reorder / Remove controls */}
                {b.type !== 'start' && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveBlock(index, -1)}
                      disabled={index <= 1}
                      className="p-1.5 rounded bg-[#1e1e24] hover:bg-[#2d2d36] text-gray-400 hover:text-white disabled:opacity-30 transition-colors"
                      title="Mover para cima"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveBlock(index, 1)}
                      disabled={index >= blocks.length - 1}
                      className="p-1.5 rounded bg-[#1e1e24] hover:bg-[#2d2d36] text-gray-400 hover:text-white disabled:opacity-30 transition-colors"
                      title="Mover para baixo"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBlock(b.id)}
                      className="p-1.5 rounded bg-[#1e1e24] hover:bg-red-900/50 text-red-400 hover:text-red-300 transition-colors"
                      title="Remover bloco"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Optional Live C++ Preview Pane */}
        {showCppPreview && (
          <div className="w-72 md:w-80 border-l border-[#2d2d33] bg-[#0f0f13] flex flex-col shrink-0">
            <div className="px-3 py-2 border-b border-[#2d2d33] flex items-center justify-between text-[11px] font-bold text-sky-300">
              <span>C++ Gerado pelos Blocos</span>
            </div>
            <pre className="flex-1 p-3 text-[11px] font-mono text-gray-300 overflow-auto custom-scrollbar whitespace-pre">
              {code}
            </pre>
          </div>
        )}
      </div>

      {/* Optional Serial Monitor Drawer */}
      {showSerial && (
        <div className="h-32 border-t border-[#2d2d33] bg-[#0b0b0e] flex flex-col shrink-0">
          <div className="px-3 py-1.5 border-b border-[#2d2d33] flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" /> Monitor Serial (9600 baud)
            </span>
            <button
              type="button"
              onClick={clearSerialLogs}
              className="flex items-center gap-1 text-[10px] text-gray-400 hover:text-white px-2 py-0.5 rounded bg-[#1e1e24]"
            >
              <RotateCcw className="w-3 h-3" /> Limpar
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 font-mono text-[11px] text-emerald-300 space-y-0.5 custom-scrollbar">
            {serialLogs.length === 0 ? (
              <div className="text-gray-500 italic">Aguardando saída Serial (inicie a simulação)...</div>
            ) : (
              serialLogs.map((line, i) => (
                <div key={i} className="leading-tight">
                  <span className="text-gray-600 mr-2">&gt;</span>
                  {line}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Bottom Block Palette */}
      <div className="p-3 border-t border-[#2d2d33] bg-[#121215] flex flex-wrap gap-1.5 shrink-0">
        {!blocks.some((b) => b.type === 'forever') && (
          <button
            type="button"
            onClick={() => addBlock('forever')}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-lg hover:bg-emerald-500/30 transition-colors"
          >
            <Plus className="w-3 h-3" /> Sempre
          </button>
        )}
        <button
          type="button"
          onClick={() => addBlock('set_pin')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-blue-500/20 text-blue-300 border border-blue-500/40 rounded-lg hover:bg-blue-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" /> Pino Digital
        </button>
        <button
          type="button"
          onClick={() => addBlock('pwm_pin')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 rounded-lg hover:bg-cyan-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" /> PWM
        </button>
        <button
          type="button"
          onClick={() => addBlock('delay')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40 rounded-lg hover:bg-purple-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" /> Esperar
        </button>
        <button
          type="button"
          onClick={() => addBlock('if_condition')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-teal-500/20 text-teal-300 border border-teal-500/40 rounded-lg hover:bg-teal-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" /> Se (Condição)
        </button>
        <button
          type="button"
          onClick={() => addBlock('else_branch')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-teal-700/30 text-teal-200 border border-teal-500/40 rounded-lg hover:bg-teal-700/40 transition-colors"
        >
          <Plus className="w-3 h-3" /> Senão
        </button>
        <button
          type="button"
          onClick={() => addBlock('repeat')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-orange-500/20 text-orange-300 border border-orange-500/40 rounded-lg hover:bg-orange-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" /> Repetir
        </button>
        <button
          type="button"
          onClick={() => addBlock('end_block')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-slate-700/40 text-gray-200 border border-slate-500/40 rounded-lg hover:bg-slate-700/60 transition-colors"
        >
          <Plus className="w-3 h-3" /> Fim {'}'}
        </button>
        <button
          type="button"
          onClick={() => addBlock('set_var')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 rounded-lg hover:bg-rose-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" /> Variável
        </button>
        <button
          type="button"
          onClick={() => addBlock('serial_print')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded-lg hover:bg-amber-500/30 transition-colors"
        >
          <Plus className="w-3 h-3" /> Serial
        </button>
        <button
          type="button"
          onClick={() => addBlock('comment')}
          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-zinc-700/40 text-zinc-300 border border-zinc-500/40 rounded-lg hover:bg-zinc-700/60 transition-colors"
        >
          <Plus className="w-3 h-3" /> Nota
        </button>
      </div>
    </div>
  );
}
