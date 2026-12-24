import React, { createContext, useContext, useState, ReactNode, useCallback, useEffect, useRef } from 'react';
import {
  SchemaElement,
  ToolType,
  Point,
  WireEntity,
  ComponentEntity,
  PcbElement,
  TraceEntity,
  PcbComponentEntity,
  PcbBoardEntity,
  EditorMode,
  PcbToolType,
  AnyElement,
  BlockNode
} from './types';
import { v4 as uuidv4 } from 'uuid';
import { db, auth, isGoogleCloudReady } from './firebase';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { normalizeCircuitImage, parseApiErrorResponse } from './lib/imageNormalize';
import { extractActionJsonFromReply, normalizeBuild3DParts } from './lib/creator3dUtils';

export type AppLanguage = 'pt' | 'en';
const LS_APP_LANG = 'allvatronics_lang';

type AddElementPayload = Omit<WireEntity, 'id'> | Omit<ComponentEntity, 'id'> | Omit<TraceEntity, 'id'> | Omit<PcbComponentEntity, 'id'> | Omit<PcbBoardEntity, 'id'>;

export type ChatContextType = 'electronics' | 'creator';

export interface ChatMessage {
  id: string;
  sender: 'ai' | 'user';
  text: string;
  imageBase64?: string;
}

export interface ToastMessage {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

export type CreatorPartsHandler = (
  parts: any[],
  replace?: boolean,
  projectName?: string,
  isPartial?: boolean
) => void;

export const DEFAULT_BLOCKS: BlockNode[] = [
  { id: 'b-start', type: 'start' },
  { id: 'b-forever', type: 'forever' },
  { id: 'b-pin-on', type: 'set_pin', pin: 13, value: 'HIGH' },
  { id: 'b-wait-1', type: 'delay', value: '500' },
  { id: 'b-pin-off', type: 'set_pin', pin: 13, value: 'LOW' },
  { id: 'b-wait-2', type: 'delay', value: '500' },
];

export const DEFAULT_CODE = `void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n`;

const LS_CHAT_ELECTRONICS = 'ai_chat_history_electronics';
const LS_CHAT_CREATOR = 'ai_chat_history_creator';
const LS_CHAT_LEGACY = 'ai_chat_history';

function readStoredMessages(key: string, fallbackKey?: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(key) || (fallbackKey ? localStorage.getItem(fallbackKey) : null);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {}
  return [];
}

interface EditorContextType {
  mode: EditorMode;
  setMode: (m: EditorMode) => void;
  elements: SchemaElement[];
  setElements: React.Dispatch<React.SetStateAction<SchemaElement[]>>;
  pcbElements: PcbElement[];
  setPcbElements: React.Dispatch<React.SetStateAction<PcbElement[]>>;
  activePcbLayer: 'top' | 'bottom';
  setActivePcbLayer: (layer: 'top' | 'bottom') => void;
  tool: ToolType;
  setTool: (tool: ToolType) => void;
  pcbTool: PcbToolType;
  setPcbTool: (tool: PcbToolType) => void;
  zoom: number;
  setZoom: (z: number) => void;
  pan: Point;
  setPan: (p: Point) => void;
  selectedIds: string[];
  setSelectedIds: (ids: string[]) => void;
  addElement: (el: AddElementPayload) => void;
  updateElement: (id: string, updates: Partial<AnyElement>) => void;
  updateElements: (updates: {id: string, updates: Partial<AnyElement>}[]) => void;
  removeElement: (id: string) => void;
  clearElements: () => void;
  currentProjectId: string | null;
  setCurrentProjectId: (id: string | null) => void;
  currentProjectName: string;
  setCurrentProjectName: (name: string) => void;
  boardTheme: 'dark' | 'light';
  setBoardTheme: (theme: 'dark' | 'light') => void;
  showPcbComponents: boolean;
  diffPairActive: boolean;
  setDiffPairActive: (v: boolean) => void;
  setShowPcbComponents: (s: boolean) => void;
  isSimulating: boolean;
  setIsSimulating: (s: boolean) => void;
  activeWireColor: string;
  setActiveWireColor: (c: string) => void;
  is3DView: boolean;
  setIs3DView: (s: boolean) => void;
  code: string;
  setCode: (c: string) => void;
  blocks: BlockNode[];
  setBlocks: React.Dispatch<React.SetStateAction<BlockNode[]>>;
  isCodePanelOpen: boolean;
  setIsCodePanelOpen: (s: boolean) => void;
  undo: () => void;
  takeSnapshot: () => void;
  userMode: 'beginner' | 'pro';
  setUserMode: (m: 'beginner' | 'pro') => void;
  hasSeenTutorial: boolean;
  setHasSeenTutorial: (v: boolean) => void;
  smartWiring: boolean;
  setSmartWiring: (v: boolean) => void;
  isBlockMode: boolean;
  wireDirection: "auto" | "h-first" | "v-first";
  setWireDirection: (d: "auto" | "h-first" | "v-first") => void;
  setIsBlockMode: (v: boolean) => void;
  activeTutorialId: string | null;
  setActiveTutorialId: (id: string | null) => void;
  isAIChatOpen: boolean;
  setIsAIChatOpen: (s: boolean) => void;
  customComponents: any[];
  setCustomComponents: (components: any[]) => void;
  addCustomComponent: (component: any) => void;
  chatMessages: ChatMessage[];
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  creatorChatMessages: ChatMessage[];
  setCreatorChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  aiWorking: { electronics: boolean; creator: boolean };
  registerCreatorPartsHandler: (handler?: CreatorPartsHandler) => void;
  setCreatorPartsContext: (parts: any[]) => void;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  clearChatHistory: (ctx: ChatContextType, initialText: string) => void;
  sendChatMessage: (params: {
    context: ChatContextType;
    text: string;
    imageBase64?: string;
  }) => Promise<void>;
  convertPhotoFromChat: (params: {
    imageBase64: string;
    promptText?: string;
  }) => Promise<void>;
  toast: ToastMessage | null;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  serialLogs: string[];
  addSerialLog: (line: string) => void;
  clearSerialLogs: () => void;
}

const EditorContext = createContext<EditorContextType | undefined>(undefined);

function dedupeElementsById<T extends { id: string }>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length <= 1) return items;
  const seen = new Set<string>();
  let changed = false;
  const result = items.map((item, idx) => {
    if (!item || typeof item !== 'object') return item;
    const base = (item.id || `el_${idx}`).trim() || `el_${idx}`;
    let nextId = base;
    let suffix = 1;
    while (seen.has(nextId)) {
      nextId = `${base}_${suffix++}`;
    }
    seen.add(nextId);
    if (nextId !== item.id) {
      changed = true;
      return { ...item, id: nextId };
    }
    return item;
  });
  return changed ? result : items;
}

export function EditorProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<EditorMode>('schematic');
  const [elements, setRawElements] = useState<SchemaElement[]>([]);
  const [pcbElements, setRawPcbElements] = useState<PcbElement[]>([]);
  const setElements = useCallback<React.Dispatch<React.SetStateAction<SchemaElement[]>>>((action) => {
    setRawElements((prev) => dedupeElementsById(typeof action === 'function' ? action(prev) : action));
  }, []);
  const setPcbElements = useCallback<React.Dispatch<React.SetStateAction<PcbElement[]>>>((action) => {
    setRawPcbElements((prev) => dedupeElementsById(typeof action === 'function' ? action(prev) : action));
  }, []);
  const [activePcbLayer, setActivePcbLayer] = useState<'top' | 'bottom'>('top');
  const [tool, setTool] = useState<ToolType>('select');
  const [pcbTool, setPcbTool] = useState<PcbToolType>('select');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [boardTheme, setBoardTheme] = useState<'dark' | 'light'>('dark');
  const [showPcbComponents, setShowPcbComponents] = useState(true);
  const [diffPairActive, setDiffPairActive] = useState(false);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [currentProjectName, setCurrentProjectName] = useState<string>('');
  const [isSimulating, setIsSimulating] = useState(false);
  const [activeWireColor, setActiveWireColor] = useState<string>('#bcc2c2');
  const [is3DView, setIs3DView] = useState(false);
  const [code, setCode] = useState(DEFAULT_CODE);
  const [blocks, setBlocks] = useState<BlockNode[]>(DEFAULT_BLOCKS);
  const [isCodePanelOpen, setIsCodePanelOpen] = useState(false);
  const [userMode, setUserMode] = useState<'beginner' | 'pro'>('beginner');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [serialLogs, setSerialLogs] = useState<string[]>([]);
  const [hasSeenTutorial, setHasSeenTutorial] = useState(() => {
    try {
      return localStorage.getItem('hasSeenTutorial') === 'true';
    } catch (e) {
      return false;
    }
  });

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now();
    setToast({ id, message, type });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 3500);
  }, []);

  const addSerialLog = useCallback((line: string) => {
    setSerialLogs((prev) => [...prev.slice(-99), line]);
  }, []);

  const clearSerialLogs = useCallback(() => {
    setSerialLogs([]);
  }, []);

  const handleSetHasSeenTutorial = (v: boolean) => {
    setHasSeenTutorial(v);
    try {
      localStorage.setItem('hasSeenTutorial', String(v));
    } catch (e) {}
  };

  const [smartWiring, setSmartWiring] = useState(true);
  const [isBlockMode, setIsBlockMode] = useState(true);
  const [wireDirection, setWireDirection] = useState<"auto" | "h-first" | "v-first">("auto");
  const [activeTutorialId, setActiveTutorialId] = useState<string | null>(null);
  const [isAIChatOpen, setIsAIChatOpen] = useState(false);
  const [customComponents, setCustomComponents] = useState<any[]>([]);
  const [language, setLanguageState] = useState<AppLanguage>(() => {
    try {
      const saved = localStorage.getItem(LS_APP_LANG);
      return saved === 'en' ? 'en' : 'pt';
    } catch {
      return 'pt';
    }
  });
  const creatorPartsRef = useRef<any[]>([]);

  const setLanguage = useCallback((lang: AppLanguage) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(LS_APP_LANG, lang);
      if (typeof document !== 'undefined') {
        document.documentElement.lang = lang === 'en' ? 'en' : 'pt';
      }
    } catch {}
  }, []);

  const setCreatorPartsContext = useCallback((parts: any[]) => {
    creatorPartsRef.current = Array.isArray(parts) ? parts : [];
  }, []);

  // Persistent dual-context AI chat histories
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    readStoredMessages(LS_CHAT_ELECTRONICS, LS_CHAT_LEGACY)
  );
  const [creatorChatMessages, setCreatorChatMessages] = useState<ChatMessage[]>(() =>
    readStoredMessages(LS_CHAT_CREATOR)
  );
  const [aiWorking, setAiWorking] = useState<{ electronics: boolean; creator: boolean }>({
    electronics: false,
    creator: false,
  });

  const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);
  const creatorChatMessagesRef = useRef<ChatMessage[]>(creatorChatMessages);
  chatMessagesRef.current = chatMessages;
  creatorChatMessagesRef.current = creatorChatMessages;

  const elementsRef = useRef(elements);
  const pcbElementsRef = useRef(pcbElements);
  const modeRef = useRef(mode);
  elementsRef.current = elements;
  pcbElementsRef.current = pcbElements;
  modeRef.current = mode;

  const creatorPartsHandlerRef = useRef<CreatorPartsHandler | null>(null);
  const pendingCreatorPartsRef = useRef<{ parts: any[]; replace?: boolean; projectName?: string } | null>(null);
  const skipRemoteSyncRef = useRef(false);

  const registerCreatorPartsHandler = useCallback((handler?: CreatorPartsHandler) => {
    creatorPartsHandlerRef.current = handler || null;
    if (handler && pendingCreatorPartsRef.current) {
      const pending = pendingCreatorPartsRef.current;
      pendingCreatorPartsRef.current = null;
      handler(pending.parts, pending.replace, pending.projectName);
    }
  }, []);

  // Load persisted chats from Firestore when user signs in
  useEffect(() => {
    let unsubSnapshot = () => {};
    let isMounted = true;

    const attachSnapshot = (uid: string) => {
      unsubSnapshot();
      if (!isGoogleCloudReady()) return;
      const docRef = doc(db, 'user_chats', uid);
      unsubSnapshot = onSnapshot(
        docRef,
        (snap) => {
          if (!isMounted || !snap.exists()) return;
          const data = snap.data();
          skipRemoteSyncRef.current = true;
          if (Array.isArray(data.messages) && data.messages.length > 0) {
            setChatMessages(data.messages);
            try {
              localStorage.setItem(LS_CHAT_ELECTRONICS, JSON.stringify(data.messages));
            } catch (e) {}
          }
          if (Array.isArray(data.creatorMessages) && data.creatorMessages.length > 0) {
            setCreatorChatMessages(data.creatorMessages);
            try {
              localStorage.setItem(LS_CHAT_CREATOR, JSON.stringify(data.creatorMessages));
            } catch (e) {}
          }
          setTimeout(() => {
            skipRemoteSyncRef.current = false;
          }, 50);
        },
        (err) => {
          console.error('Error loading persisted chats:', err);
        }
      );
    };

    const unsubAuth = (auth as any)?.onAuthStateChanged?.((user: any) => {
      if (user?.uid) {
        attachSnapshot(user.uid);
      } else {
        unsubSnapshot();
      }
    });

    if (auth?.currentUser?.uid) {
      attachSnapshot(auth.currentUser.uid);
    }

    return () => {
      isMounted = false;
      unsubSnapshot();
      if (unsubAuth) unsubAuth();
    };
  }, []);

  // Save to localStorage immediately & debounce Firestore persistence
  useEffect(() => {
    try {
      if (chatMessages.length > 0) {
        localStorage.setItem(LS_CHAT_ELECTRONICS, JSON.stringify(chatMessages.slice(-100)));
      }
      if (creatorChatMessages.length > 0) {
        localStorage.setItem(LS_CHAT_CREATOR, JSON.stringify(creatorChatMessages.slice(-100)));
      }
    } catch (e) {}

    if (skipRemoteSyncRef.current) return;
    if (chatMessages.length === 0 && creatorChatMessages.length === 0) return;

    const user = auth?.currentUser;
    if (!user || !isGoogleCloudReady()) return;

    const timer = setTimeout(() => {
      const sanitizeList = (list: ChatMessage[]) =>
        list.slice(-100).map((m) => ({
          id: m.id,
          sender: m.sender,
          text: (m.text || '').slice(0, 8000),
        }));

      setDoc(
        doc(db, 'user_chats', user.uid),
        {
          messages: sanitizeList(chatMessages),
          creatorMessages: sanitizeList(creatorChatMessages),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(console.error);
    }, 1000);

    return () => clearTimeout(timer);
  }, [chatMessages, creatorChatMessages]);

  const addCustomComponent = (comp: any) => {
    setCustomComponents(prev => [...prev, comp]);
  };

  const [history, setHistory] = useState<{ elements: SchemaElement[], pcbElements: PcbElement[] }[]>([]);

  const takeSnapshot = () => {
    setHistory(prev => [...prev, { elements, pcbElements }]);
  };

  const undo = () => {
    if (history.length > 0) {
      const lastState = history[history.length - 1];
      setHistory(prev => prev.slice(0, prev.length - 1));
      setElements(lastState.elements);
      setPcbElements(lastState.pcbElements);
      setSelectedIds([]);
    }
  };

  const addElement = useCallback((el: AddElementPayload) => {
    setHistory(prev => [...prev, { elements: elementsRef.current, pcbElements: pcbElementsRef.current }]);
    const id = uuidv4();
    if (el.type === 'wire') {
      setElements(prev => [...prev, { ...el, id } as WireEntity]);
    } else if (el.type === 'component') {
      setElements(prev => [...prev, { ...el, id } as ComponentEntity]);
      setTool('select');
    } else if (el.type === 'trace') {
      setPcbElements(prev => [...prev, { ...el, id } as TraceEntity]);
    } else if (el.type === 'pcb_component') {
      setPcbElements(prev => [...prev, { ...el, id } as PcbComponentEntity]);
      setPcbTool('select');
    } else if (el.type === 'board') {
      setPcbElements(prev => [...prev, { ...el, id } as PcbBoardEntity]);
      setPcbTool('select');
    }
  }, []);

  const clearChatHistory = useCallback((ctx: ChatContextType, initialText: string) => {
    const initialMsg: ChatMessage = { id: Date.now().toString(), sender: 'ai', text: initialText };
    if (ctx === 'creator') {
      setCreatorChatMessages([initialMsg]);
    } else {
      setChatMessages([initialMsg]);
    }
  }, []);

  const convertPhotoFromChat = useCallback(async ({ imageBase64, promptText }: { imageBase64: string; promptText?: string }) => {
    setAiWorking(prev => ({ ...prev, electronics: true }));
    const controller = new AbortController();
    const requestTimeout = setTimeout(() => controller.abort(), 90000);

    try {
      const normalizedImage = await normalizeCircuitImage(imageBase64);
      const userMsg: ChatMessage = {
        id: Date.now().toString(),
        sender: 'user',
        text: promptText || 'Converter foto de circuito em esquemático e PCB 2D e 3D.',
        imageBase64: normalizedImage,
      };
      setChatMessages(prev => [...prev, userMsg]);

      const response = await fetch('/api/photo-to-circuit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: normalizedImage,
          description: promptText || 'Foto de circuito eletrônico',
        }),
      });

      if (!response.ok) {
        const msg = await parseApiErrorResponse(
          response,
          'Falha na análise da imagem do circuito.'
        );
        console.warn('[Convert Photo]:', msg);
        setChatMessages(prev => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            sender: 'ai',
            text: `⚠️ Não foi possível converter a foto: ${msg}`,
          },
        ]);
        showToast(msg, 'error');
        return;
      }

      const data = await response.json();
      if (Array.isArray(data.elements) && data.elements.length > 0) {
        setElements(data.elements);
      }
      if (Array.isArray(data.pcbElements) && data.pcbElements.length > 0) {
        setPcbElements(data.pcbElements);
      }

      setMode('schematic');
      setIs3DView(false);
      setIsCodePanelOpen(false);

      const detectedList = Array.isArray(data.detectedComponents)
        ? data.detectedComponents.map((c: any) => `• **${c.name}** (${c.type}): ${c.value || ''} - *${c.role || ''}*`).join('\n')
        : '';

      const schCount = (data.elements || []).filter((e: any) => e.type === 'component').length;
      const wireCount = (data.elements || []).filter((e: any) => e.type === 'wire').length;
      const pcbCompCount = (data.pcbElements || []).filter((e: any) => e.type === 'pcb_component').length;
      const traceCount = (data.pcbElements || []).filter((e: any) => e.type === 'trace').length;

      const aiReplyText = `✨ **Circuito Reconhecido e Desenhado com Sucesso!**\n\n**Projeto:** ${data.projectName || 'Circuito Convertido'}\n${data.description || ''}\n\n**Componentes Detectados:**\n${detectedList || 'Componentes identificados na foto.'}\n\n📊 **Estatísticas no Editor:**\n- **Esquemático 2D:** ${schCount} componentes, ${wireCount} conexões de fios desenhadas.\n- **Placa PCB 2D & 3D:** Placa base gerada com ${pcbCompCount} footprints e ${traceCount} trilhas de cobre.\n\n*O circuito já está desenhado na sua área de trabalho! Use os botões abaixo para alternar entre as visualizações:*`;

      setChatMessages(prev => [
        ...prev,
        { id: (Date.now() + 1).toString(), sender: 'ai', text: aiReplyText },
      ]);
      showToast('Allva AI concluiu a conversão da foto!', 'success');
    } catch (err: any) {
      console.warn('[Convert Photo Error]:', err?.message || err);
      const errMsg =
        err?.name === 'AbortError'
          ? 'Tempo limite excedido ao analisar a imagem. Tente uma foto mais nítida.'
          : err?.message || 'Erro de comunicação';
      setChatMessages(prev => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          sender: 'ai',
          text: `⚠️ Não foi possível converter a foto: ${errMsg}.`,
        },
      ]);
      showToast(errMsg, 'error');
    } finally {
      clearTimeout(requestTimeout);
      setAiWorking(prev => ({ ...prev, electronics: false }));
    }
  }, [showToast]);

  const sendChatMessage = useCallback(async ({
    context,
    text,
    imageBase64,
  }: {
    context: ChatContextType;
    text: string;
    imageBase64?: string;
  }) => {
    if (imageBase64 && context === 'electronics') {
      await convertPhotoFromChat({ imageBase64, promptText: text });
      return;
    }

    const userText = text.trim() || (imageBase64 ? 'Imagem anexada.' : '');
    const newUserMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: userText,
      ...(imageBase64 ? { imageBase64 } : {}),
    };

    const currentHistory = context === 'creator' ? creatorChatMessagesRef.current : chatMessagesRef.current;
    const setTargetMessages = context === 'creator' ? setCreatorChatMessages : setChatMessages;

    setTargetMessages(prev => [...prev, newUserMsg]);
    setAiWorking(prev => ({ ...prev, [context]: true }));

    const applyFinalReply = (rawReply: string, serverActionData?: any) => {
      let replyText = rawReply || 'Desculpe, não consegui gerar uma resposta.';
      const extracted = extractActionJsonFromReply(replyText);
      const actionData = serverActionData || extracted?.data;

      if (actionData) {
        if (actionData.action === 'build_3d' && context === 'creator') {
          const shouldReplace = actionData.replace !== false;
          const normalizedParts = Array.isArray(actionData.parts)
            ? normalizeBuild3DParts(actionData.parts, shouldReplace)
            : [];
          if (extracted?.fullMatch) {
            replyText = replyText.replace(
              extracted.fullMatch,
              `\n*(✨ Modelo 3D finalizado com ${normalizedParts.length} peças detalhadas na área de trabalho.)*\n`
            );
          } else {
            replyText = `${replyText.replace(/```(?:json)?[\s\S]*?(?:```|$)/i, '').trim()}\n\n*(✨ Modelo 3D finalizado com ${normalizedParts.length} peças detalhadas na área de trabalho.)*`;
          }
          if (normalizedParts.length > 0) {
            if (creatorPartsHandlerRef.current) {
              creatorPartsHandlerRef.current(normalizedParts, shouldReplace, actionData.projectName, false);
            } else {
              pendingCreatorPartsRef.current = {
                parts: normalizedParts,
                replace: shouldReplace,
                projectName: actionData.projectName,
              };
            }
          }
        } else if (actionData.action === 'autocomplete' && context === 'electronics') {
          if (extracted?.fullMatch) {
            replyText = replyText.replace(extracted.fullMatch, '\n*(Auto-completando circuito na tela...)*\n');
          }
          if (actionData.components) {
            actionData.components.forEach((c: any) => {
              addElement({
                type: 'component',
                componentType: c.type,
                x: c.x || 0,
                y: c.y || 0,
                rotation: 0,
                name: (c.type || 'comp').toUpperCase(),
                value: c.value,
              });
            });
          }
          if (actionData.wires) {
            actionData.wires.forEach((w: any) => {
              addElement({
                type: 'wire',
                points: w.points,
              });
            });
          }
        }
      } else if (replyText.includes('build_3d') && replyText.includes('```')) {
        replyText = replyText.replace(/```(?:json)?[\s\S]*?(?:```|$)/i, '\n*(A estrutura 3D foi processada na área de trabalho 3D...)*\n');
      }

      return replyText.trim();
    };

    try {
      const response = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          messages: [...currentHistory, newUserMsg],
          mode: modeRef.current,
          circuit: modeRef.current === 'schematic' ? elementsRef.current : pcbElementsRef.current,
          allvaCreatorMode: context === 'creator',
          creatorParts: context === 'creator' ? creatorPartsRef.current : undefined,
          stream: true,
        }),
      });

      if (!response.ok) {
        const rawErrMsg = await parseApiErrorResponse(
          response,
          language === 'en' ? 'Error communicating with Allva AI.' : 'Erro ao comunicar com a Allva AI.'
        );
        const errMsg =
          language === 'en' && rawErrMsg.includes('cota de IA esgotou')
            ? 'AI quota has been exhausted for all users. Please try again later.'
            : language === 'en' && rawErrMsg.includes('temporariamente indisponível')
              ? 'AI assistant is temporarily unavailable. Please try again shortly.'
              : rawErrMsg;
        console.warn('[Allva AI Chat]:', errMsg);
        setTargetMessages(prev => [
          ...prev,
          { id: (Date.now() + 1).toString(), sender: 'ai', text: `⚠️ ${errMsg}` },
        ]);
        showToast(errMsg, 'error');
        return;
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && response.body) {
        const aiMsgId = (Date.now() + 1).toString();
        setTargetMessages(prev => [
          ...prev,
          { id: aiMsgId, sender: 'ai', text: '...' },
        ]);

        const updateStreamBubble = (nextText: string) => {
          setTargetMessages(prev =>
            prev.map(m => (m.id === aiMsgId ? { ...m, text: nextText } : m))
          );
        };

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIdx: number;
          while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
            const rawEvent = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);
            if (!rawEvent.trim()) continue;

            let eventType = 'message';
            const dataLines: string[] = [];
            for (const line of rawEvent.split('\n')) {
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }

            if (dataLines.length === 0) continue;
            let payload: any = null;
            try {
              payload = JSON.parse(dataLines.join('\n'));
            } catch {
              continue;
            }

            if (eventType === 'delta' && payload) {
              const baseText = (payload.displayReply || '').trim();
              const statusHint = payload.inJsonBlock
                ? `\n\n*(⚡ Modelando geometria 3D em tempo real${payload.partCount ? `: ${payload.partCount} peças` : '...'})*`
                : '';
              const combined = `${baseText}${statusHint}`.trim();
              if (combined) updateStreamBubble(combined);
            } else if (eventType === 'part' && payload && context === 'creator') {
              if (Array.isArray(payload.parts) && payload.parts.length > 0 && creatorPartsHandlerRef.current) {
                creatorPartsHandlerRef.current(
                  payload.parts,
                  payload.replace !== false,
                  payload.projectName,
                  true
                );
              }
            } else if (eventType === 'error' && payload) {
              const rawErr = payload.error || (language === 'en' ? 'Error generating response.' : 'Erro ao gerar resposta com a Allva AI.');
              const errMsg =
                language === 'en' && rawErr.includes('cota de IA esgotou')
                  ? 'AI quota has been exhausted for all users. Please try again later.'
                  : language === 'en' && rawErr.includes('temporariamente indisponível')
                    ? 'AI assistant is temporarily unavailable. Please try again shortly.'
                    : rawErr;
              updateStreamBubble(`⚠️ ${errMsg}`);
              showToast(errMsg, 'error');
            } else if (eventType === 'done' && payload) {
              const finalReply = applyFinalReply(payload.reply, payload.actionData);
              updateStreamBubble(finalReply);
              showToast('Allva AI concluiu a resposta!', 'success');
            }
          }
        }
        return;
      }

      const data = await response.json();
      const finalReply = applyFinalReply(data.reply, data.actionData);
      setTargetMessages(prev => [
        ...prev,
        { id: (Date.now() + 1).toString(), sender: 'ai', text: finalReply },
      ]);
      showToast('Allva AI concluiu a resposta!', 'success');
    } catch (err: any) {
      console.warn('[Allva AI Chat Error]:', err?.message || err);
      let errorText = 'Ocorreu um erro ao comunicar com a IA. Por favor, tente novamente.';
      if (err?.message && (err.message.includes('503') || err.message.includes('overloaded') || err.message.includes('high demand'))) {
        errorText = 'A IA está com alta demanda no momento. Por favor, tente novamente em alguns instantes.';
      } else if (err?.message) {
        errorText = `⚠️ ${err.message}`;
      }
      setTargetMessages(prev => [
        ...prev,
        { id: (Date.now() + 1).toString(), sender: 'ai', text: errorText },
      ]);
    } finally {
      setAiWorking(prev => ({ ...prev, [context]: false }));
    }
  }, [addElement, convertPhotoFromChat, language, showToast]);

  const updateElement = (id: string, updates: Partial<AnyElement>) => {
    takeSnapshot();
    if (mode === 'schematic') {
      setElements(prev =>
        prev.map(el => (el.id === id ? ({ ...el, ...updates } as SchemaElement) : el))
      );
    } else {
      setPcbElements(prev =>
        prev.map(el => (el.id === id ? ({ ...el, ...updates } as PcbElement) : el))
      );
    }
  };

  const updateElements = (updateList: {id: string, updates: Partial<AnyElement>}[]) => {
    takeSnapshot();
    if (mode === 'schematic') {
      setElements(prev =>
        prev.map(el => {
          const u = updateList.find(ul => ul.id === el.id);
          return u ? ({ ...el, ...u.updates } as SchemaElement) : el;
        })
      );
    } else {
      setPcbElements(prev =>
        prev.map(el => {
          const u = updateList.find(ul => ul.id === el.id);
          return u ? ({ ...el, ...u.updates } as PcbElement) : el;
        })
      );
    }
  };

  const removeElement = (id: string) => {
    takeSnapshot();
    if (mode === 'schematic') {
      setElements(prev => prev.filter(el => el.id !== id));
    } else {
      setPcbElements(prev => prev.filter(el => el.id !== id));
    }
    setSelectedIds(prev => prev.filter(selectedId => selectedId !== id));
  };

  const clearElements = () => {
    takeSnapshot();
    if (mode === 'schematic') {
      setElements([]);
    } else {
      setPcbElements([]);
    }
    setSelectedIds([]);
  };

  return (
    <EditorContext.Provider
      value={{
        mode, setMode,
        elements, setElements,
        pcbElements, setPcbElements,
        activePcbLayer, setActivePcbLayer,
        tool, setTool,
        pcbTool, setPcbTool,
        zoom, setZoom,
        pan, setPan,
        selectedIds, setSelectedIds,
        addElement, updateElement, updateElements, removeElement, clearElements,
        currentProjectId, setCurrentProjectId,
        currentProjectName, setCurrentProjectName,
        boardTheme, setBoardTheme,
        showPcbComponents, setShowPcbComponents,
        diffPairActive, setDiffPairActive,
        isSimulating, setIsSimulating,
        activeWireColor, setActiveWireColor,
        is3DView, setIs3DView,
        code, setCode,
        blocks, setBlocks,
        isCodePanelOpen, setIsCodePanelOpen,
        undo, takeSnapshot,
        userMode, setUserMode,
        hasSeenTutorial, setHasSeenTutorial: handleSetHasSeenTutorial,
        smartWiring, setSmartWiring,
        isBlockMode, setIsBlockMode,
        wireDirection, setWireDirection,
        activeTutorialId, setActiveTutorialId,
        isAIChatOpen, setIsAIChatOpen,
        customComponents, setCustomComponents, addCustomComponent,
        chatMessages, setChatMessages,
        creatorChatMessages, setCreatorChatMessages,
        aiWorking,
        registerCreatorPartsHandler,
        setCreatorPartsContext,
        language,
        setLanguage,
        clearChatHistory,
        sendChatMessage,
        convertPhotoFromChat,
        toast, showToast,
        serialLogs, addSerialLog, clearSerialLogs
      }}
    >
      {children}
    </EditorContext.Provider>
  );
}

export function useEditor() {
  const context = useContext(EditorContext);
  if (!context) {
    throw new Error('useEditor must be used within an EditorProvider');
  }
  return context;
}
