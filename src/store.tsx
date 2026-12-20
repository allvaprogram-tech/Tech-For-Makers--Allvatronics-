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

export type CreatorPartsHandler = (parts: any[], replace?: boolean, projectName?: string) => void;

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

export function EditorProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<EditorMode>('schematic');
  const [elements, setElements] = useState<SchemaElement[]>([]);
  const [pcbElements, setPcbElements] = useState<PcbElement[]>([]);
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
    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: promptText || 'Converter foto de circuito em esquemático e PCB 2D e 3D.',
      imageBase64,
    };
    setChatMessages(prev => [...prev, userMsg]);

    try {
      const response = await fetch('/api/photo-to-circuit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          description: promptText || 'Foto de circuito eletrônico',
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Falha na análise da imagem do circuito.');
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
      console.error('[Convert Photo Error]:', err);
      setChatMessages(prev => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          sender: 'ai',
          text: `⚠️ Não foi possível converter a foto: ${err.message || 'Erro de comunicação'}.`,
        },
      ]);
      showToast(err.message || 'Erro na conversão da foto', 'error');
    } finally {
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

    try {
      const response = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [...currentHistory, newUserMsg],
          mode: modeRef.current,
          circuit: modeRef.current === 'schematic' ? elementsRef.current : pcbElementsRef.current,
          allvaCreatorMode: context === 'creator',
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        let errMsg = 'Erro na API';
        try {
          errMsg = JSON.parse(errText).error || errMsg;
        } catch (e) {}
        throw new Error(errMsg);
      }

      const data = await response.json();
      let replyText = data.reply || 'Desculpe, não consegui gerar uma resposta.';

      let jsonStr = '';
      const fenceMatch = replyText.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
      if (fenceMatch) {
        jsonStr = fenceMatch[1].trim();
      } else {
        const rawJsonMatch = replyText.match(/(\{[\s\S]*"action"\s*:\s*"(?:build_3d|autocomplete)"[\s\S]*\})/);
        if (rawJsonMatch) jsonStr = rawJsonMatch[1].trim();
      }

      if (jsonStr) {
        let actionData: any = null;
        try {
          actionData = JSON.parse(jsonStr);
        } catch (e) {
          try {
            const lastBracket = jsonStr.lastIndexOf('}');
            if (lastBracket !== -1) {
              actionData = JSON.parse(jsonStr.substring(0, lastBracket + 1) + '\n  ]\n}');
            }
          } catch (err2) {
            console.error('Could not repair JSON:', err2);
          }
        }

        if (actionData) {
          if (actionData.action === 'build_3d' && context === 'creator') {
            const partsCount = Array.isArray(actionData.parts) ? actionData.parts.length : 0;
            if (fenceMatch) {
              replyText = replyText.replace(
                fenceMatch[0],
                `\n*(✨ Modelo 3D gerado com ${partsCount} peças detalhadas na área de trabalho...)*\n`
              );
            }
            if (actionData.parts && actionData.parts.length > 0) {
              if (creatorPartsHandlerRef.current) {
                creatorPartsHandlerRef.current(actionData.parts, actionData.replace !== false, actionData.projectName);
              } else {
                pendingCreatorPartsRef.current = {
                  parts: actionData.parts,
                  replace: actionData.replace !== false,
                  projectName: actionData.projectName,
                };
              }
            }
          } else if (actionData.action === 'autocomplete' && context === 'electronics') {
            if (fenceMatch) {
              replyText = replyText.replace(fenceMatch[0], '\n*(Auto-completando circuito na tela...)*\n');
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
        } else if (fenceMatch && jsonStr.includes('build_3d')) {
          replyText = replyText.replace(fenceMatch[0], '\n*(A estrutura 3D foi gerada na área de trabalho 3D...)*\n');
        }
      }

      setTargetMessages(prev => [
        ...prev,
        { id: (Date.now() + 1).toString(), sender: 'ai', text: replyText },
      ]);
      showToast('Allva AI concluiu a resposta!', 'success');
    } catch (err: any) {
      console.error(err);
      let errorText = 'Ocorreu um erro ao comunicar com a IA. Por favor, tente novamente.';
      if (err.message && (err.message.includes('503') || err.message.includes('overloaded') || err.message.includes('high demand'))) {
        errorText = 'A IA está com alta demanda no momento. Por favor, tente novamente em alguns instantes.';
      } else if (err.message) {
        errorText = 'Erro: ' + err.message;
      }
      setTargetMessages(prev => [
        ...prev,
        { id: (Date.now() + 1).toString(), sender: 'ai', text: errorText },
      ]);
    } finally {
      setAiWorking(prev => ({ ...prev, [context]: false }));
    }
  }, [addElement, convertPhotoFromChat, showToast]);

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
