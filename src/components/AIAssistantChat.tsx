import React, { useState, useRef, useEffect } from 'react';
import { Bot, Send, X, Sparkles, Copy, Check, MessageSquarePlus, Trash2, Paperclip, Camera, Loader2 } from 'lucide-react';
import { useEditor } from '../store';
import Markdown from 'react-markdown';
import { CircuitPhotoConverterModal } from './CircuitPhotoConverterModal';

const CodeBlock = ({ inline, className, children, ...props }: any) => {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const isBlock = match || String(children).includes('\n');
  const codeString = String(children).replace(/\n$/, '');

  const handleCopy = () => {
    navigator.clipboard.writeText(codeString);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (isBlock) {
    return (
      <div className="relative my-3 bg-white/5 border border-white/10 rounded-lg overflow-hidden shadow-sm">
        <div className="flex justify-between items-center px-3 py-1.5 bg-black/40 border-b border-white/10">
          <span className="text-[10px] text-gray-400 font-mono uppercase tracking-wider">{match ? match[1] : 'Code'}</span>
          <button
            onClick={handleCopy}
            className="flex items-center space-x-1.5 text-gray-400 hover:text-white transition-colors p-1 rounded hover:bg-white/10"
            title="Copiar código"
          >
            {copied ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
            <span className="text-[10px] font-medium">{copied ? 'Copiado!' : 'Copiar'}</span>
          </button>
        </div>
        <div className="p-3 overflow-x-auto text-xs font-mono text-gray-200">
          <code className={className} {...props}>{children}</code>
        </div>
      </div>
    );
  }

  return <code className="bg-black/30 px-1.5 py-0.5 rounded text-teal-300 font-mono text-xs border border-white/5" {...props}>{children}</code>;
};

export function AIAssistantChat({ onClose, inline, onAddParts }: { onClose: () => void, inline?: boolean, onAddParts?: (parts: any[], replace?: boolean, projectName?: string) => void }) {
  const {
    setMode,
    setIs3DView,
    setIsCodePanelOpen,
    userMode,
    activeTutorialId,
    chatMessages,
    setChatMessages,
    creatorChatMessages,
    setCreatorChatMessages,
    aiWorking,
    registerCreatorPartsHandler,
    clearChatHistory,
    sendChatMessage,
    convertPhotoFromChat,
  } = useEditor();

  const ctx = onAddParts ? 'creator' : 'electronics';
  const messages = ctx === 'creator' ? creatorChatMessages : chatMessages;
  const setMessages = ctx === 'creator' ? setCreatorChatMessages : setChatMessages;
  const isWorking = aiWorking[ctx];

  const [showPhotoConverter, setShowPhotoConverter] = useState(false);
  const [converterInitialImage, setConverterInitialImage] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const getInitialMessage = () => {
    if (activeTutorialId === 'blink') {
      return 'Olá! Bem-vindo ao exemplo Pisca LED! Vamos ligar o LED ao Arduino e programá-lo passo-a-passo.\n1. Adicione um resistor em série com o LED.\n2. Ligue o resistor ao pino 13 do Arduino.\n3. Ligue o GND do LED ao GND do Arduino.\nDiga "próximo" quando quiser avançar, ou pergunte se tiver dúvidas.';
    } else if (activeTutorialId === 'motor') {
      return 'Olá! Exemplo de Controle de Motor DC carregado. O motor precisa de mais energia, por isso temos uma bateria de 9V.\nLigue a bateria ao motor e intercale o botão (Switch) para poder ligar e desligar. Diga "ajuda" para ver mais passos.';
    } else if (activeTutorialId === 'simple') {
      return 'Olá! Circuito simples com LED e bateria. Tente ligar o pólo positivo (+) da bateria ao resistor, e do resistor ao ânodo (pino longo) do LED. Dúvidas? Pergunte-me!';
    }
    if (onAddParts) {
      return 'Olá! Sou a **Allva AI** no **AllvaCreator**. Descreva o produto ou peça 3D que deseja modelar (ex: *"Cria um super carro"*, *"Projeta um drone com câmera 4K"*, *"Óculos inteligentes AR"*) e eu gero a montagem detalhada na área de trabalho.';
    }
    return 'Olá! Sou a sua Assistente IA de Eletrónica. Envie mensagens com suas dúvidas ou anexe uma foto de circuito para eu desenhar o esquemático e PCB em 2D e 3D diretamente na sua tela!';
  };

  useEffect(() => {
    if (onAddParts) {
      registerCreatorPartsHandler(onAddParts);
    }
  }, [onAddParts, registerCreatorPartsHandler]);

  useEffect(() => {
    if (messages.length === 0) {
      setMessages([{ id: Date.now().toString(), sender: 'ai', text: getInitialMessage() }]);
    }
  }, [ctx]);

  useEffect(() => {
    if (activeTutorialId && ctx === 'electronics') {
      setMessages([{ id: Date.now().toString(), sender: 'ai', text: getInitialMessage() }]);
    }
  }, [activeTutorialId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isWorking]);

  const handleNewChat = () => {
    clearChatHistory(ctx, getInitialMessage());
  };

  const handleConvertPhotoToCircuit = async (imgData: string, promptText?: string) => {
    setAttachedImage(null);
    setInputValue('');
    await convertPhotoFromChat({ imageBase64: imgData, promptText });
  };

  const handleSend = async () => {
    if ((!inputValue.trim() && !attachedImage) || isWorking) return;

    const text = inputValue.trim();
    const img = attachedImage || undefined;
    setInputValue('');
    setAttachedImage(null);

    await sendChatMessage({
      context: ctx,
      text,
      imageBase64: img,
    });
  };

  return (
    <div className={`flex flex-col ${inline ? "h-full w-full" : "h-[40vh] md:h-full bg-[#16161a] border-t md:border-t-0 md:border-r border-[#2d2d33] w-full md:w-80 shrink-0 shadow-2xl relative z-40 rounded-t-xl md:rounded-none"}`}>
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#2d2d33] bg-[#121215] rounded-t-xl md:rounded-none">
        <div className="flex items-center text-teal-400">
          <Sparkles className="w-4 h-4 mr-2 shrink-0" />
          <h3 className="text-sm font-bold tracking-wide">
            {onAddParts ? "Allva AI" : "Assistente IA"}
          </h3>
          {isWorking && (
            <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-teal-500/15 text-teal-300 rounded border border-teal-500/30">
              <Loader2 className="w-3 h-3 animate-spin" />
              IA trabalhando
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {!onAddParts && (
            <button
              onClick={() => {
                setConverterInitialImage(attachedImage);
                setShowPhotoConverter(true);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded bg-teal-500/10 text-teal-300 hover:bg-teal-500/20 text-[11px] font-semibold border border-teal-500/30 transition shadow-sm"
              title="Converter Foto de Circuito em Esquemático e PCB (2D/3D)"
            >
              <Camera className="w-3.5 h-3.5 text-teal-400" />
              <span className="hidden sm:inline">Foto ➔ Circuito</span>
            </button>
          )}
          <button onClick={handleNewChat} className="text-gray-400 hover:text-teal-400 transition p-1 rounded hover:bg-[#2d2d33]" title="Novo Chat">
            <MessageSquarePlus className="w-4 h-4" />
          </button>
          <button onClick={handleNewChat} className="text-gray-400 hover:text-red-400 transition p-1 rounded hover:bg-[#2d2d33]" title="Limpar Histórico">
            <Trash2 className="w-4 h-4" />
          </button>
          {!inline && (
            <button onClick={onClose} className="text-gray-400 hover:text-white transition p-1 rounded hover:bg-[#2d2d33]" title="Fechar">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar bg-[#0f0f13]">
        {messages.map(msg => (
          <div key={msg.id} className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-lg p-3 text-sm leading-relaxed ${msg.sender === 'user' ? 'bg-teal-600 text-white rounded-tr-none' : 'bg-[#2d2d33] text-gray-200 rounded-tl-none border border-[#3d3d45]'}`}>
              {msg.sender === 'ai' && (
                <div className="flex items-center mb-1 text-teal-400 text-[10px] font-bold uppercase tracking-wider">
                  <Bot className="w-3 h-3 mr-1" />
                  Allva AI
                </div>
              )}
              {msg.imageBase64 && (
                <div className="mb-2 max-w-[200px] rounded overflow-hidden border border-black/20">
                  <img src={msg.imageBase64} alt="Attached" className="w-full h-auto" />
                </div>
              )}
              <div className="whitespace-pre-wrap break-words markdown-body text-[13px]">
                {msg.sender === 'user' ? (
                  msg.text
                ) : (
                  <Markdown
                    components={{
                      code: CodeBlock,
                      p: ({ node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                      strong: ({ node, ...props }) => <strong className="font-bold text-teal-300" {...props} />,
                      ul: ({ node, ...props }) => <ul className="list-disc pl-4 mb-2 space-y-1" {...props} />,
                      ol: ({ node, ...props }) => <ol className="list-decimal pl-4 mb-2 space-y-1" {...props} />,
                      li: ({ node, ...props }) => <li {...props} />,
                    }}
                  >
                    {msg.text}
                  </Markdown>
                )}
              </div>
              {msg.sender === "ai" && msg.text.includes("Circuito Reconhecido e Desenhado") && (
                <div className="mt-3 pt-2.5 border-t border-[#3d3d45] flex flex-wrap gap-1.5">
                  <button
                    onClick={() => {
                      setMode("schematic");
                      setIs3DView(false);
                      if (setIsCodePanelOpen) setIsCodePanelOpen(false);
                    }}
                    className="px-2.5 py-1 bg-blue-600/40 hover:bg-blue-600 text-blue-200 hover:text-white rounded text-[11px] font-semibold border border-blue-500/40 transition flex items-center gap-1 shadow-sm"
                    title="Ver Esquemático 2D"
                  >
                    <span>👁️ Esquemático 2D</span>
                  </button>
                  <button
                    onClick={() => {
                      setMode("pcb");
                      setIs3DView(false);
                      if (setIsCodePanelOpen) setIsCodePanelOpen(false);
                    }}
                    className="px-2.5 py-1 bg-emerald-600/40 hover:bg-emerald-600 text-emerald-200 hover:text-white rounded text-[11px] font-semibold border border-emerald-500/40 transition flex items-center gap-1 shadow-sm"
                    title="Ver Placa PCB 2D"
                  >
                    <span>🟩 Placa PCB 2D</span>
                  </button>
                  <button
                    onClick={() => {
                      setIs3DView(true);
                      if (setIsCodePanelOpen) setIsCodePanelOpen(false);
                    }}
                    className="px-2.5 py-1 bg-purple-600/40 hover:bg-purple-600 text-purple-200 hover:text-white rounded text-[11px] font-semibold border border-purple-500/40 transition flex items-center gap-1 shadow-sm"
                    title="Ver Placa PCB em 3D"
                  >
                    <span>🧊 Vista 3D Realista</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
        {isWorking && (
          <div className="flex justify-start">
            <div className="bg-[#2d2d33] text-teal-300 rounded-lg px-3.5 py-2.5 rounded-tl-none border border-teal-500/30 flex items-center gap-2.5 shadow-sm">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-400" />
              <span className="text-xs font-medium">Allva AI trabalhando...</span>
              <span className="flex items-center space-x-1">
                <span className="w-1.5 h-1.5 bg-teal-400 rounded-full animate-bounce"></span>
                <span className="w-1.5 h-1.5 bg-teal-400 rounded-full animate-bounce" style={{ animationDelay: '0.15s' }}></span>
                <span className="w-1.5 h-1.5 bg-teal-400 rounded-full animate-bounce" style={{ animationDelay: '0.3s' }}></span>
              </span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="p-3 bg-[#121215] border-t border-[#2d2d33]">
        {onAddParts && (
          <div className="mb-2 flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1">
            {[
              { label: "🏎️ Supercarro Completo", prompt: "Cria um super carro esportivo completo com faróis bi-LED, para-brisa, teto, janelas, interior com bancos esportivos, rodas cromadas com pinças de freio, aerofólio e escapamento." },
              { label: "🛸 Drone Tático 4K", prompt: "Projeta um drone quadricóptero tático completo com gimbal estabilizado, câmera 4K, 4 motores brushless, hélices, trem de pouso e bateria LiPo." },
              { label: "👓 Smart Glasses", prompt: "Projeta óculos inteligentes smart glasses completos com armação frontal de titânio, lentes polarizadas, visor HUD holográfico, microcâmera e hastes ergonômicas com curvatura contínua atrás das orelhas." },
              { label: "🤖 Braço Robótico", prompt: "Projeta um braço robótico industrial articulado completo com base giratória de aço, servomotores cilíndricos, antebraço treliçado e garra dupla." },
              { label: "🎮 Console Gamer", prompt: "Projeta um console portátil gamer completo com tela OLED widescreen, analógicos, botões e saídas de ar." },
              { label: "⌚ Smartwatch Luxo", prompt: "Projeta um smartwatch de luxo completo com caixa em aço escovado, coroa lateral, tela AMOLED curva e sensor cardíaco." },
            ].map((sug, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setInputValue(sug.prompt)}
                className="whitespace-nowrap px-2.5 py-1 text-[10px] font-medium bg-[#1e1e24] hover:bg-teal-500/20 text-gray-300 hover:text-teal-300 border border-[#33333d] hover:border-teal-500/40 rounded-md transition-all shrink-0 active:scale-95"
              >
                {sug.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col bg-[#0f0f13] border border-[#2d2d33] rounded-lg p-1 focus-within:border-teal-500 transition-colors">
          {attachedImage && (
            <div className="m-2 p-2 rounded-lg bg-[#16161a] border border-[#2d2d33] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="relative w-12 h-12 rounded border border-[#3d3d45] overflow-hidden">
                    <img src={attachedImage} alt="attachment" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <span className="text-[11px] text-gray-300 font-medium block">Imagem de circuito anexada</span>
                    <span className="text-[9px] text-gray-500">Pronta para envio ou conversão</span>
                  </div>
                </div>
                <button
                  onClick={() => setAttachedImage(null)}
                  className="bg-black/60 hover:bg-black/90 rounded p-1 text-gray-400 hover:text-white transition"
                  title="Remover imagem"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {!onAddParts && (
                <button
                  type="button"
                  onClick={() => handleConvertPhotoToCircuit(attachedImage, inputValue.trim())}
                  className="w-full py-2 px-3 bg-gradient-to-r from-teal-600 via-emerald-600 to-blue-600 hover:from-teal-500 hover:to-blue-500 text-white rounded text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-teal-500/20 transition active:scale-98"
                >
                  <Sparkles className="w-4 h-4 text-teal-200 animate-pulse" />
                  Desenhar Circuito na Tela (Esquemático & PCB 2D/3D)
                </button>
              )}
            </div>
          )}
          <div className="flex items-center w-full">
            <button
              type="button"
              className="p-1.5 text-gray-500 hover:text-teal-400 transition-colors rounded-md hover:bg-[#2d2d33]"
              title="Anexar imagem"
              onClick={() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = 'image/*';
                input.onchange = (e: any) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      setAttachedImage(ev.target?.result as string);
                    };
                    reader.readAsDataURL(file);
                  }
                };
                input.click();
              }}
            >
              <Paperclip className="w-4 h-4" />
            </button>
            {!onAddParts && (
              <button
                type="button"
                className="p-1.5 text-gray-500 hover:text-teal-400 transition-colors rounded-md hover:bg-[#2d2d33]"
                title="Fotografar circuito com câmera do celular ou anexar foto"
                onClick={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.accept = "image/*";
                  (input as any).capture = "environment";
                  input.onchange = (e: any) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (ev) => {
                        setAttachedImage(ev.target?.result as string);
                      };
                      reader.readAsDataURL(file);
                    }
                  };
                  input.click();
                }}
              >
                <Camera className="w-4 h-4" />
              </button>
            )}
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder={onAddParts ? "Peça um design 3D (ex: Carro esportivo, Drone, Óculos)..." : "Pergunte sobre o circuito..."}
              className="flex-1 bg-transparent border-none text-sm text-white px-3 py-1.5 focus:outline-none placeholder-gray-500"
            />
            <button
              onClick={handleSend}
              disabled={(!inputValue.trim() && !attachedImage) || isWorking}
              className="p-1.5 text-teal-500 hover:text-teal-400 disabled:text-gray-600 disabled:hover:text-gray-600 transition-colors rounded-md hover:bg-[#2d2d33]"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
        {userMode === 'beginner' && (
          <p className="text-[9px] text-gray-500 text-center mt-2">Dica: A IA pode sugerir ligações e código para os componentes.</p>
        )}
      </div>

      {/* Modal de Conversão Foto para Circuito */}
      <CircuitPhotoConverterModal
        isOpen={showPhotoConverter}
        onClose={() => setShowPhotoConverter(false)}
        initialImage={converterInitialImage}
        onLaunchEditor={() => {
          setShowPhotoConverter(false);
          setAttachedImage(null);
          setMode('schematic');
          setMessages((prev) => [
            ...prev,
            {
              id: Date.now().toString(),
              sender: 'ai',
              text: '⚡ **Circuito importado com sucesso a partir da foto!**\n\nO esquemático 2D e o layout da placa PCB (2D e 3D) estão agora carregados no seu projeto. Você pode alternar entre as abas **Esquemático**, **PCB** e **Vista 3D** no topo do editor para inspecionar, testar e editar o circuito.'
            }
          ]);
        }}
      />
    </div>
  );
}
