import React, { useState } from "react";
import { useEditor } from "../store";
import {
  Calculator,
  BookOpen,
  Layers,
  Cpu,
  Code,
  ArrowRight,
  LogOut,
  Info,
  Star,
  Copy,
  Box,
  List,
  Search,
  Settings,
  Image as ImageIcon,
  Sparkles
} from "lucide-react";
import { ResistorCalculator } from "./ResistorCalculator";
import { ProjectManager } from "./ProjectManager";
import { AllvaCreator } from "./AllvaCreator";
import { FootprintEditor } from "./FootprintEditor";
import { InteractiveTour, STUDY_HUB_TOUR_STEPS } from "./InteractiveTour";

export function Dashboard({ onLaunchEditor }: { onLaunchEditor: () => void }) {
  const { userMode, setUserMode, addCustomComponent, customComponents, setIsAIChatOpen } = useEditor();
  const [showCalculator, setShowCalculator] = useState(false);
  const [showFootprintEditor, setShowFootprintEditor] = useState(false);
  const [showTour, setShowTour] = useState(() => {
    try {
      return localStorage.getItem("tour_completed_studyhub") !== "true";
    } catch {
      return false;
    }
  });
  const [activeTab, setActiveTab] = useState<
    "home" | "components" | "projects" | "blueprint"
  >("projects");

  const [compSearch, setCompSearch] = useState("");
  const [compCategory, setCompCategory] = useState("all");

  const libraryComponents = [
    {
      name: "Arduino Uno",
      type: "Microcontrolador",
      desc: "Placa baseada no chip ATmega328P. Ideal para prototipagem.",
      spec1: "Voltagem: 5V",
      spec2: "Pinos: 14 Dig / 6 Ana",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/38/Arduino_Uno_-_R3.jpg/330px-Arduino_Uno_-_R3.jpg",
      illustration: "mcu" as const,
    },
    {
      name: "ESP32",
      type: "Microcontrolador WiFi/BT",
      desc: "Chip de rede e dual-core.",
      spec1: "Voltagem: 3.3V",
      spec2: "Frequência: 160-240 MHz",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/Espressif_ESP-WROOM-32_Wi-Fi_%26_Bluetooth_Module.jpg/330px-Espressif_ESP-WROOM-32_Wi-Fi_%26_Bluetooth_Module.jpg",
      illustration: "mcu" as const,
    },
    {
      name: "Raspberry Pi",
      type: "Microcontrolador",
      desc: "Mini computador completo (Linux).",
      spec1: "Voltagem: 5V",
      spec2: "GPIO: 40 pinos",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/73/Raspberry_Pi_1%2C_Pi_5%2C_Pi_400%2C_Pico_and_Zero_2_%28cropped%29.jpg/330px-Raspberry_Pi_1%2C_Pi_5%2C_Pi_400%2C_Pico_and_Zero_2_%28cropped%29.jpg",
      illustration: "mcu" as const,
    },
    {
      name: "Led",
      type: "Componente Ativo / Opto",
      desc: "Diodo Emissor de Luz.",
      spec1: "Corrente máx: 20mA",
      spec2: "Queda de tensão: 1.8-3.3V",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/5mm_Red_LED.jpg/330px-5mm_Red_LED.jpg",
      illustration: "led" as const,
    },
    {
      name: "Capacitor",
      type: "Componente Passivo",
      desc: "Armazena energia em campo elétrico.",
      spec1: "Unidade: Farads (F)",
      spec2: "Tipos: Cerâmico, Filme",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b9/Capacitors_%287189597135%29.jpg/330px-Capacitors_%287189597135%29.jpg",
      illustration: "capacitor" as const,
    },
    {
      name: "Capacitor Eletrolítico",
      type: "Componente Passivo",
      desc: "Capacitor polarizado de grande valor.",
      spec1: "Possui polaridade",
      spec2: "Alta capacitância",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f6/Electrolytic_capacitors-P1090328.JPG/330px-Electrolytic_capacitors-P1090328.JPG",
      illustration: "capacitor" as const,
    },
    {
      name: "Resistor",
      type: "Componente Passivo",
      desc: "Limita o fluxo de corrente (Lei de Ohm).",
      spec1: "Unidade: Ohms (Ω)",
      spec2: "Potência Típica: 1/4W",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/ce/Electronic-Axial-Lead-Resistors-Array.png/330px-Electronic-Axial-Lead-Resistors-Array.png",
      illustration: "resistor" as const,
    },
    {
      name: "Indutor",
      type: "Componente Passivo",
      desc: "Armazena energia em campo magnético.",
      spec1: "Unidade: Henrys (H)",
      spec2: "Reativo a corrente alternada",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a1/Electronic_component_inductors.jpg/330px-Electronic_component_inductors.jpg",
      illustration: "inductor" as const,
    },
    {
      name: "Diodo",
      type: "Semicondutor",
      desc: "Permite corrente em única direção.",
      spec1: "V de bloqueio",
      spec2: "Queda silício: 0.7V",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d5/Diode-closeup.jpg/330px-Diode-closeup.jpg",
      illustration: "diode" as const,
    },
    {
      name: "Transistor NPN",
      type: "Semicondutor",
      desc: "Amplificador / Chave controlada por corrente base.",
      spec1: "Polaridade: NPN",
      spec2: "Conduz quando Vb > Ve",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/21/Transistorer_%28cropped%29.jpg/330px-Transistorer_%28cropped%29.jpg",
      illustration: "transistor" as const,
    },
    {
      name: "Transistor PNP",
      type: "Semicondutor",
      desc: "Semelhante ao NPN, ativado com tensão invertida na base.",
      spec1: "Polaridade: PNP",
      spec2: "Conduz quando Ve > Vb",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/21/Transistorer_%28cropped%29.jpg/330px-Transistorer_%28cropped%29.jpg",
      illustration: "transistor" as const,
    },
    {
      name: "MOSFET Canal N",
      type: "Semicondutor",
      desc: "Chave controlada por tensão no gate.",
      spec1: "Canal: N",
      spec2: "Alta impedância de entrada",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4f/D2PAK.JPG/330px-D2PAK.JPG",
      illustration: "transistor" as const,
    },
    {
      name: "MOSFET Canal P",
      type: "Semicondutor",
      desc: "Chave controlada por tensão, inverso do N.",
      spec1: "Canal: P",
      spec2: "Liga com Gate em GND",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4f/D2PAK.JPG/330px-D2PAK.JPG",
      illustration: "transistor" as const,
    },
    {
      name: "Timer 555",
      type: "Circuito Integrado",
      desc: "Usado para osciladores e timers.",
      spec1: "Modos: Astável, Mono",
      spec2: "Faixa de tensão: 4.5V-15V",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/21/Signetics_NE555N.JPG/330px-Signetics_NE555N.JPG",
      illustration: "ic" as const,
    },
    {
      name: "Amplificador Op (OpAmp)",
      type: "Circuito Integrado",
      desc: "Amplificador diferencial de alta impedância.",
      spec1: "Ganho ideal: Infinito",
      spec2: "Pinos: Inversor / Não-Inv",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/43/Ua741_opamp.jpg/330px-Ua741_opamp.jpg",
      illustration: "ic" as const,
    },
    {
      name: "Portas Lógicas",
      type: "Circuito Integrado",
      desc: "Realiza álgebra booleana (AND, OR, NAND, XOR).",
      spec1: "Tecnologia: TTL/CMOS",
      spec2: "Série 74xx / 4000",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c6/TexasInstruments_7400_chip%2C_view_and_element_placement.jpg/330px-TexasInstruments_7400_chip%2C_view_and_element_placement.jpg",
      illustration: "ic" as const,
    },
    {
      name: "Protoboard",
      type: "Placas & PCB",
      desc: "Placa de ensaio reutilizável para montagem rápida sem solda.",
      spec1: "Barramentos de energia",
      spec2: "Trilhas de sinal",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e8/Breadboard.png/330px-Breadboard.png",
      illustration: "pcb" as const,
    },
    {
      name: "PCB Rígida (FR-4)",
      type: "Placas & PCB",
      desc: "Suporta e conecta componentes eletrônicos através de trilhas condutoras de cobre.",
      spec1: "Substrato: Fibra FR-4",
      spec2: "Trilhas: Cobre (Cu)",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a4/SEG_DVD_430_-_Printed_circuit_board-4276.jpg/330px-SEG_DVD_430_-_Printed_circuit_board-4276.jpg",
      illustration: "pcb" as const,
    },
    {
      name: "PCB Flexível (Poliimida)",
      type: "Placas & PCB",
      desc: "Circuitos montados em filme plástico flexível permitindo dobra em espaços apertados.",
      spec1: "Base: Poliimida (Kapton)",
      spec2: "Uso: Wearables e módulos",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c4/FPC_PANEL.pdf/page1-330px-FPC_PANEL.pdf.jpg",
      illustration: "pcb" as const,
    },
    {
      name: "Top Layer (Cobre Superior)",
      type: "Camada PCB",
      desc: "Camada de cobre na face superior da placa, representada em vermelho no editor.",
      spec1: "Cor no editor: Vermelho",
      spec2: "Roteamento SMD e sinais",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2a/Solderedjoint.jpg/330px-Solderedjoint.jpg",
      illustration: "layer_top" as const,
    },
    {
      name: "Bottom Layer (Cobre Inferior)",
      type: "Camada PCB",
      desc: "Camada de cobre na face inferior da placa, representada em azul no editor.",
      spec1: "Cor no editor: Azul",
      spec2: "Plano de terra e retornos",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f0/NatCopper.jpg/330px-NatCopper.jpg",
      illustration: "layer_bottom" as const,
    },
    {
      name: "Pads e Vias",
      type: "Camada PCB",
      desc: "Pads são pontos metálicos para soldar pinos; Vias são furos metalizados entre camadas.",
      spec1: "Pads: THT e SMD",
      spec2: "Vias: Conexão Top ↔ Bottom",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/57/Via_Types.svg/330px-Via_Types.svg.png",
      illustration: "via" as const,
    },
    {
      name: "USB-C",
      type: "Conectores e Placas",
      desc: "Conector reversível de alta potência e transmissão de dados.",
      spec1: "VCC e GND",
      spec2: "D+ / D- e CC1 / CC2",
      imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e8/USB-C_plug%2C_focus_stacked.jpg/330px-USB-C_plug%2C_focus_stacked.jpg",
      illustration: "connector" as const,
    }
  ];

  const customLibraryComponents = customComponents.map(c => ({
    name: c.label,
    type: "Componente Customizado",
    desc: "Footprint / Símbolo customizado pelo usuário.",
    spec1: `Pads: ${c.pads?.length || 0}`,
    spec2: "Gerado no editor",
    imageUrl: "",
    illustration: "ic" as const,
    isCustom: true
  }));

  const allLibraryItems = [...libraryComponents, ...customLibraryComponents];

  const filteredLibrary = allLibraryItems.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(compSearch.toLowerCase()) || 
                          item.type.toLowerCase().includes(compSearch.toLowerCase()) ||
                          item.desc.toLowerCase().includes(compSearch.toLowerCase());
    
    if (!matchesSearch) return false;
    if (compCategory === "all") return true;
    if (compCategory === "passive") return item.type.includes("Passivo");
    if (compCategory === "ic") return item.type.includes("Integrado") || item.type.includes("Microcontrolador") || item.type.includes("Semicondutor");
    if (compCategory === "pcb") return item.type.includes("PCB");
    if (compCategory === "connector") return item.type.includes("Conectores");
    if (compCategory === "custom") return (item as any).isCustom;
    return true;
  });

  return (
    <div className="h-[100dvh] w-full bg-[#0f0f13] flex flex-col md:flex-row overflow-hidden relative">
      {/* Sidebar Navigation */}
      <div className="w-full md:w-64 bg-[#16161a] border-b md:border-b-0 md:border-r border-[#2d2d33] flex flex-col pt-2 md:pt-6 shrink-0 z-20 shadow-xl md:shadow-none relative">
        <div className="px-3 md:px-6 mb-2 md:mb-8 flex items-center justify-between shrink-0">
          <div className="flex items-center">
            <div className="w-5 h-5 md:w-8 md:h-8 rounded-md flex items-center justify-center shadow-lg mr-2 md:mr-3 bg-gradient-to-br from-teal-400 to-teal-600 shadow-teal-500/20 p-[1px] md:p-1">
              <svg
                viewBox="0 0 100 100"
                className="w-full h-full text-white"
                fill="currentColor"
              >
                <path
                  d="M 50 25 L 75 70"
                  stroke="currentColor"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
                <path
                  d="M 37.5 47.5 L 75 70"
                  stroke="currentColor"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
                <circle cx="50" cy="25" r="12" />
                <circle cx="75" cy="70" r="12" />
                <circle cx="25" cy="70" r="12" />
                <circle cx="37.5" cy="47.5" r="6" />
              </svg>
            </div>
            <span className="font-bold text-white tracking-tight text-sm md:text-base hidden sm:inline">
              Hub de Estudo
            </span>
          </div>
          <button
            onClick={() => {
              import("../firebase").then(({ auth }) => {
                import("firebase/auth").then(({ signOut }) => {
                  signOut(auth).then(() => window.location.reload());
                });
              });
            }}
            className="flex items-center text-gray-400 hover:text-red-400 p-2 rounded hover:bg-[#2d2d33] transition-colors"
            title="Terminar Sessão"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex px-2 md:px-4 pb-2 md:pb-0 gap-1 md:gap-0 md:space-y-2 overflow-x-auto md:flex-col md:overflow-visible shrink-0 scrollbar-hide">
          <button
            onClick={() => setActiveTab("projects")}
            className={`flex-shrink-0 md:w-full flex items-center px-3 md:px-4 py-2 md:py-3 rounded-lg transition-colors ${activeTab === "projects" ? "bg-teal-500/10 text-teal-400" : "text-gray-400 hover:text-white hover:bg-[#2d2d33]"}`}
          >
            <Layers className="w-4 h-4 md:w-5 md:h-5 mr-1.5 md:mr-3 shrink-0" />
            <span className="font-medium text-xs md:text-sm whitespace-nowrap">
              Projetos
            </span>
          </button>

          <button
            onClick={() => setActiveTab("home")}
            className={`flex-shrink-0 md:w-full flex items-center px-3 md:px-4 py-2 md:py-3 rounded-lg transition-colors ${activeTab === "home" ? "bg-teal-500/10 text-teal-400" : "text-gray-400 hover:text-white hover:bg-[#2d2d33]"}`}
          >
            <BookOpen className="w-4 h-4 md:w-5 md:h-5 mr-1.5 md:mr-3 shrink-0" />
            <span className="font-medium text-xs md:text-sm whitespace-nowrap">
              Resistores
            </span>
          </button>

          <button
            onClick={() => setActiveTab("components")}
            className={`flex-shrink-0 md:w-full flex items-center px-3 md:px-4 py-2 md:py-3 rounded-lg transition-colors ${activeTab === "components" ? "bg-teal-500/10 text-teal-400" : "text-gray-400 hover:text-white hover:bg-[#2d2d33]"}`}
          >
            <Cpu className="w-4 h-4 md:w-5 md:h-5 mr-1.5 md:mr-3 shrink-0" />
            <span className="font-medium text-xs md:text-sm whitespace-nowrap">
              Biblioteca
            </span>
          </button>

          <button
            onClick={() => setActiveTab("blueprint")}
            className={`flex-shrink-0 md:w-full flex items-center px-3 md:px-4 py-2 md:py-3 rounded-lg transition-colors ${activeTab === "blueprint" ? "bg-teal-500/10 text-teal-400" : "text-gray-400 hover:text-white hover:bg-[#2d2d33]"}`}
          >
            <Code className="w-4 h-4 md:w-5 md:h-5 mr-1.5 md:mr-3 shrink-0" />
            <span className="font-medium text-xs md:text-sm whitespace-nowrap">
              AllvaCreator
            </span>
          </button>

          <button
            onClick={() => setShowCalculator(!showCalculator)}
            className="flex-shrink-0 md:w-full flex items-center px-3 md:px-4 py-2 md:py-3 rounded-lg text-gray-400 hover:text-white hover:bg-[#2d2d33] transition-colors relative"
          >
            <Calculator className="w-4 h-4 md:w-5 md:h-5 mr-1.5 md:mr-3 shrink-0" />
            <span className="font-medium text-xs md:text-sm whitespace-nowrap">
              Calculadora
            </span>
            {showCalculator && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2 w-1.5 h-1.5 bg-teal-500 rounded-full" />
            )}
          </button>

          <button
            onClick={() => setShowTour(true)}
            className="flex-shrink-0 md:w-full flex items-center px-3 md:px-4 py-2 md:py-3 rounded-lg text-teal-400 hover:text-teal-300 hover:bg-teal-500/10 transition-colors"
            title="Ver o tour explicativo do Hub de Estudo"
          >
            <Sparkles className="w-4 h-4 md:w-5 md:h-5 mr-1.5 md:mr-3 shrink-0 text-teal-400 animate-pulse" />
            <span className="font-medium text-xs md:text-sm whitespace-nowrap">
              Guia do Hub
            </span>
          </button>
        </nav>

        <div className="hidden md:block p-4 border-t border-[#2d2d33] mt-auto">
          <button
            onClick={onLaunchEditor}
            className="w-full bg-teal-600 hover:bg-teal-500 text-white flex items-center justify-center py-3 text-base rounded-lg font-medium transition shadow-lg shadow-teal-500/20"
          >
            <Layers className="w-5 h-5 mr-2 shrink-0" />
            Abrir Editor
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className={`flex-1 relative scroll-smooth ${activeTab === 'blueprint' ? 'flex flex-col bg-white overflow-hidden' : 'overflow-y-auto p-3 md:p-6 pb-24 md:pb-6'}`}>
        {activeTab === "projects" && (
          <ProjectManager onLaunchEditor={onLaunchEditor} />
        )}
        {activeTab === "home" && (
          <div className="max-w-4xl mx-auto">
            <h1 className="text-xl font-bold text-white mb-1">
              Código de Cores de Resistores
            </h1>
            <p className="text-xs text-gray-400 mb-4">
              Aprenda a decifrar a resistência usando as faixas coloridas.
            </p>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-6">
              <div className="bg-[#16161a] border border-[#2d2d33] rounded-lg p-3 shadow-lg">
                <h2 className="text-sm font-semibold text-white mb-1">
                  Como Ler as Faixas
                </h2>
                <div className="space-y-2 text-xs text-gray-300">
                  <p>
                    <strong>Resistores de 4 Faixas:</strong>
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-gray-400">
                    <li>1ª Faixa: Primeiro dígito da resistência</li>
                    <li>2ª Faixa: Segundo dígito</li>
                    <li>3ª Faixa: Multiplicador (número de zeros)</li>
                    <li>4ª Faixa: Tolerância (%)</li>
                  </ul>
                  <p>
                    A resistência pode ser calculada com nossa ferramenta de
                    calculadora clicando no menu lateral esquerdo.
                  </p>
                </div>
              </div>

              <div className="bg-[#16161a] border border-[#2d2d33] rounded-lg p-3 flex items-center justify-center shadow-lg">
                {/* Visual Resistor Example */}
                <div className="flex flex-col items-center">
                  <div className="w-40 h-8 bg-[#eee4d6] rounded-lg flex items-center justify-between px-3 shadow-inner border border-[#d6cfc5] mb-2 relative overflow-hidden isolate">
                    <div className="absolute h-1 w-full bg-gray-400 top-1/2 -mt-[2px] z-0 left-0" />
                    <div
                      className="w-3 h-full bg-[#8B4513] rounded-sm relative z-10"
                      title="Marrom (1)"
                    />
                    <div
                      className="w-3 h-full bg-[#000000] rounded-sm relative z-10"
                      title="Preto (0)"
                    />
                    <div
                      className="w-3 h-full bg-[#FF0000] rounded-sm relative z-10"
                      title="Vermelho (x100)"
                    />
                    <div className="flex-1" />
                    <div
                      className="w-3 h-full bg-[#FFD700] rounded-sm relative z-10"
                      title="Dourado (±5%)"
                    />
                  </div>
                  <div className="text-teal-400 font-mono text-sm font-bold">
                    1000 Ω (1kΩ)
                  </div>
                  <div className="text-gray-500 text-[9px] font-mono">
                    Tolerância ±5%
                  </div>
                </div>
              </div>
            </div>

            {/* Color Table */}
            <div className="bg-[#16161a] border border-[#2d2d33] rounded-lg shadow-lg max-h-[45vh] overflow-y-auto overflow-x-auto scrollbar-thin scrollbar-thumb-[#2d2d33]">
              <table className="w-full text-left text-xs text-gray-300 min-w-[500px]">
                <thead className="bg-[#0f0f13] border-b border-[#2d2d33] text-gray-400 uppercase text-[10px] sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Cor</th>
                    <th className="px-4 py-2 font-semibold">Dígito</th>
                    <th className="px-4 py-2 font-semibold">Multiplicador</th>
                    <th className="px-4 py-2 font-semibold">Tolerância</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2d2d33]">
                  {[
                    {
                      name: "Preto",
                      dig: 0,
                      mult: "x1",
                      tol: "-",
                      bg: "#000",
                      text: "#fff",
                    },
                    {
                      name: "Marrom",
                      dig: 1,
                      mult: "x10",
                      tol: "±1%",
                      bg: "#8B4513",
                      text: "#fff",
                    },
                    {
                      name: "Vermelho",
                      dig: 2,
                      mult: "x100",
                      tol: "±2%",
                      bg: "#FF0000",
                      text: "#fff",
                    },
                    {
                      name: "Laranja",
                      dig: 3,
                      mult: "x1k",
                      tol: "-",
                      bg: "#FFA500",
                      text: "#000",
                    },
                    {
                      name: "Amarelo",
                      dig: 4,
                      mult: "x10k",
                      tol: "-",
                      bg: "#FFFF00",
                      text: "#000",
                    },
                    {
                      name: "Verde",
                      dig: 5,
                      mult: "x100k",
                      tol: "±0.5%",
                      bg: "#008000",
                      text: "#fff",
                    },
                    {
                      name: "Azul",
                      dig: 6,
                      mult: "x1M",
                      tol: "±0.25%",
                      bg: "#0000FF",
                      text: "#fff",
                    },
                    {
                      name: "Violeta",
                      dig: 7,
                      mult: "x10M",
                      tol: "±0.1%",
                      bg: "#EE82EE",
                      text: "#000",
                    },
                    {
                      name: "Cinza",
                      dig: 8,
                      mult: "x100M",
                      tol: "±0.05%",
                      bg: "#808080",
                      text: "#fff",
                    },
                    {
                      name: "Branco",
                      dig: 9,
                      mult: "x1G",
                      tol: "-",
                      bg: "#FFFFFF",
                      text: "#000",
                    },
                    {
                      name: "Dourado",
                      dig: "-",
                      mult: "x0.1",
                      tol: "±5%",
                      bg: "#FFD700",
                      text: "#000",
                    },
                    {
                      name: "Prateado",
                      dig: "-",
                      mult: "x0.01",
                      tol: "±10%",
                      bg: "#C0C0C0",
                      text: "#000",
                    },
                  ].map((color) => (
                    <tr
                      key={color.name}
                      className="hover:bg-[#2d2d33] transition-colors"
                    >
                      <td className="px-4 py-1.5">
                        <span
                          className="inline-block px-2 py-0.5 rounded text-[10px] font-semibold"
                          style={{
                            backgroundColor: color.bg,
                            color: color.text,
                          }}
                        >
                          {color.name}
                        </span>
                      </td>
                      <td className="px-4 py-1.5 font-mono">{color.dig}</td>
                      <td className="px-4 py-1.5 font-mono">{color.mult}</td>
                      <td className="px-4 py-1.5 font-mono">{color.tol}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "components" && (
          <div className="max-w-5xl mx-auto">
            <h1 className="text-xl font-bold text-white mb-1">
              Biblioteca de Componentes & PCB
            </h1>
            <p className="text-xs text-gray-400 mb-4">
              Catálogo visual com componentes eletrônicos, placas de circuito impresso e materiais de PCB.
            </p>

            <div className="flex flex-col md:flex-row md:items-center justify-between mb-4 gap-3 bg-[#16161a] p-3 rounded-lg border border-[#2d2d33]">
              <div className="flex overflow-x-auto scrollbar-hide md:custom-scrollbar space-x-1 pb-1 md:pb-0">
                {['all', 'passive', 'ic', 'pcb', 'connector', 'custom'].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCompCategory(cat)}
                    className={`px-3 py-1.5 text-[10px] rounded-md uppercase font-bold whitespace-nowrap transition-colors ${
                      compCategory === cat ? "bg-teal-600 text-white" : "bg-[#2d2d33] text-gray-400 hover:bg-[#3d3d45]"
                    }`}
                  >
                    {cat === 'all' ? 'Todos' : cat === 'passive' ? 'Passivos' : cat === 'ic' ? 'CIs/Semicondutores' : cat === 'pcb' ? 'Placas & PCB' : cat === 'connector' ? 'Conectores' : 'Customizados'}
                  </button>
                ))}
              </div>
              <div className="relative w-full md:w-64 shrink-0">
                <Search className="w-4 h-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500" />
                <input
                  type="text"
                  placeholder="Buscar componente ou PCB..."
                  value={compSearch}
                  onChange={(e) => setCompSearch(e.target.value)}
                  className="w-full bg-[#0f0f13] border border-[#2d2d33] rounded-md pl-9 pr-3 py-1.5 text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-teal-500/50 transition-colors"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredLibrary.map((c, i) => (
                <ComponentCard key={c.name + i} {...c} />
              ))}
              
              {compCategory === 'custom' && (
                <button
                  onClick={() => setShowFootprintEditor(true)}
                  className="border-2 border-dashed border-[#2d2d33] rounded-lg p-4 flex flex-col items-center justify-center text-gray-400 hover:text-white hover:border-teal-500/50 transition-colors min-h-[120px]"
                >
                  <Box className="w-8 h-8 mb-2 opacity-50" />
                  <span className="text-xs font-bold uppercase tracking-wider text-teal-500 mb-1">Criar Símbolo</span>
                  <span className="text-[10px] text-gray-500 text-center">Abrir Editor de Footprint</span>
                </button>
              )}
            </div>

            <div className="mt-6 bg-teal-500/10 border border-teal-500/30 rounded-xl p-4 flex flex-col items-center justify-center text-center">
              <Layers className="w-6 h-6 text-teal-400 mb-2" />
              <h3 className="text-md font-bold text-white mb-1">
                Pronto para projetar seu circuito e PCB?
              </h3>
              <p className="text-teal-200/80 text-xs mb-4 max-w-md">
                Arraste os componentes no esquemático, roteie trilhas Top/Bottom e visualize tudo em 3D.
              </p>
              <button
                onClick={onLaunchEditor}
                className="bg-teal-600 hover:bg-teal-500 text-white px-4 py-1.5 rounded text-sm font-medium transition flex items-center"
              >
                Abrir Editor de Circuitos & PCB <ArrowRight className="w-3 h-3 ml-2" />
              </button>
            </div>
          </div>
        )}
        {activeTab === "blueprint" && (
          <div className="w-full h-full">
            <AllvaCreator />
          </div>
        )}
      </div>

      {showCalculator && (
        <ResistorCalculator onClose={() => setShowCalculator(false)} />
      )}

      {/* Mobile Floating Action Button (hidden in Projects and AllvaCreator tabs) */}
      {activeTab !== "blueprint" && activeTab !== "projects" && (
        <div className="md:hidden fixed bottom-4 left-4 right-4 z-50">
          <button
            onClick={onLaunchEditor}
            className="w-full bg-teal-600 hover:bg-teal-500 text-white flex items-center justify-center py-3 text-sm rounded-xl font-bold shadow-[0_4px_20px_rgba(20,184,166,0.4)] border border-teal-400/20 active:scale-95 transition-all"
          >
            <Layers className="w-5 h-5 mr-2 shrink-0" />
            ABRIR EDITOR DE CIRCUITOS
          </button>
        </div>
      )}

      {showFootprintEditor && (
        <FootprintEditor 
          onClose={() => setShowFootprintEditor(false)}
          onSave={(footprint) => {
            addCustomComponent({
              type: `custom_${Date.now()}`,
              label: `Custom Part ${Math.floor(Math.random() * 1000)}`,
              icon: Box, // use Box as it's already imported
              ...footprint
            });
            setShowFootprintEditor(false);
          }} 
        />
      )}

      {/* Tour Interativo do Hub de Estudo */}
      <InteractiveTour
        isOpen={showTour}
        onClose={() => setShowTour(false)}
        tourId="studyhub"
        title="Guia do Hub de Estudo"
        steps={STUDY_HUB_TOUR_STEPS}
      />
    </div>
  );
}

function ComponentIllustration({ kind }: { kind?: string }) {
  switch (kind) {
    case "resistor":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8 text-amber-400" fill="none">
          <line x1="2" y1="24" x2="11" y2="24" stroke="#9ca3af" strokeWidth="2.5" />
          <line x1="37" y1="24" x2="46" y2="24" stroke="#9ca3af" strokeWidth="2.5" />
          <rect x="11" y="16" width="26" height="16" rx="4" fill="#d6b48c" stroke="#a67c52" strokeWidth="1.5" />
          <rect x="15" y="16" width="3" height="16" fill="#7c2d12" />
          <rect x="21" y="16" width="3" height="16" fill="#111827" />
          <rect x="27" y="16" width="3" height="16" fill="#dc2626" />
          <rect x="32" y="16" width="2.5" height="16" fill="#eab308" />
        </svg>
      );
    case "led":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <line x1="19" y1="28" x2="19" y2="43" stroke="#9ca3af" strokeWidth="2" />
          <line x1="29" y1="28" x2="29" y2="41" stroke="#9ca3af" strokeWidth="2" />
          <path d="M15 28V19a9 9 0 0118 0v9H15z" fill="#ef4444" fillOpacity="0.85" stroke="#fca5a5" strokeWidth="1.5" />
          <rect x="13" y="26" width="22" height="4" rx="1.5" fill="#dc2626" />
          <circle cx="21" cy="17" r="2.2" fill="#fecaca" fillOpacity="0.7" />
        </svg>
      );
    case "capacitor":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <line x1="19" y1="29" x2="19" y2="43" stroke="#9ca3af" strokeWidth="2" />
          <line x1="29" y1="29" x2="29" y2="43" stroke="#9ca3af" strokeWidth="2" />
          <rect x="13" y="10" width="22" height="20" rx="3" fill="#0284c7" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="28" y="10" width="5" height="20" fill="#bae6fd" fillOpacity="0.45" />
          <ellipse cx="24" cy="10" rx="11" ry="2.5" fill="#cbd5e1" />
        </svg>
      );
    case "inductor":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <path d="M4 28h6c0-7 6-7 6 0c0-7 6-7 6 0c0-7 6-7 6 0c0-7 6-7 6 0h10" stroke="#f59e0b" strokeWidth="3" strokeLinecap="round" />
          <line x1="10" y1="15" x2="38" y2="15" stroke="#64748b" strokeWidth="2" />
        </svg>
      );
    case "diode":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <line x1="4" y1="24" x2="13" y2="24" stroke="#9ca3af" strokeWidth="2.5" />
          <line x1="35" y1="24" x2="44" y2="24" stroke="#9ca3af" strokeWidth="2.5" />
          <rect x="13" y="16" width="22" height="16" rx="2" fill="#1f2937" stroke="#4b5563" strokeWidth="1.5" />
          <rect x="29" y="16" width="4" height="16" fill="#e5e7eb" />
        </svg>
      );
    case "transistor":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <line x1="16" y1="26" x2="16" y2="42" stroke="#9ca3af" strokeWidth="2" />
          <line x1="24" y1="26" x2="24" y2="42" stroke="#9ca3af" strokeWidth="2" />
          <line x1="32" y1="26" x2="32" y2="42" stroke="#9ca3af" strokeWidth="2" />
          <path d="M13 13h22v14H13z" fill="#1e293b" stroke="#64748b" strokeWidth="1.5" />
          <rect x="15" y="7" width="18" height="6" fill="#94a3b8" rx="1" />
          <circle cx="24" cy="10" r="1.8" fill="#0f172a" />
        </svg>
      );
    case "pcb":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <rect x="6" y="10" width="36" height="28" rx="3" fill="#065f46" stroke="#34d399" strokeWidth="1.5" />
          <path d="M12 18h10l4 6h10" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 30h8l4-4h12" stroke="#34d399" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="12" cy="18" r="2.2" fill="#fbbf24" />
          <circle cx="36" cy="24" r="2.2" fill="#fbbf24" />
          <circle cx="12" cy="30" r="2.2" fill="#fbbf24" />
        </svg>
      );
    case "layer_top":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <rect x="8" y="10" width="32" height="28" rx="3" fill="#450a0a" stroke="#ef4444" strokeWidth="1.5" />
          <path d="M13 17h14l6 7v7" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="13" cy="17" r="2.5" fill="#fca5a5" />
          <circle cx="33" cy="31" r="2.5" fill="#fca5a5" />
        </svg>
      );
    case "layer_bottom":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <rect x="8" y="10" width="32" height="28" rx="3" fill="#172554" stroke="#3b82f6" strokeWidth="1.5" />
          <path d="M13 31h14l6-7v-7" stroke="#60a5fa" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="13" cy="31" r="2.5" fill="#bfdbfe" />
          <circle cx="33" cy="17" r="2.5" fill="#bfdbfe" />
        </svg>
      );
    case "via":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <circle cx="24" cy="24" r="14" fill="#ca8a04" fillOpacity="0.25" stroke="#eab308" strokeWidth="3" />
          <circle cx="24" cy="24" r="6" fill="#0f0f13" stroke="#9ca3af" strokeWidth="1.5" />
        </svg>
      );
    case "connector":
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <rect x="8" y="16" width="32" height="16" rx="7" fill="#334155" stroke="#94a3b8" strokeWidth="2" />
          <rect x="14" y="22" width="20" height="4" rx="2" fill="#0f172a" stroke="#fbbf24" strokeWidth="1" />
        </svg>
      );
    case "mcu":
    case "ic":
    default:
      return (
        <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none">
          <rect x="13" y="13" width="22" height="22" rx="2" fill="#1e293b" stroke="#2dd4bf" strokeWidth="1.5" />
          <path d="M18 8v5M24 8v5M30 8v5M18 35v5M24 35v5M30 35v5M8 18h5M8 24h5M8 30h5M35 18h5M35 24h5M35 30h5" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
          <circle cx="18" cy="18" r="1.5" fill="#2dd4bf" />
        </svg>
      );
  }
}

function ComponentCard({ name, type, desc, spec1, spec2, imageUrl, illustration }: any) {
  const [imgError, setImgError] = useState(false);

  return (
    <div className="bg-[#16161a] border border-[#2d2d33] rounded-lg p-3 hover:border-teal-500/50 transition duration-300 shadow-lg flex flex-col">
      <div className="flex items-start gap-2.5 mb-2">
        <div className="w-12 h-12 rounded-lg bg-[#0f0f13] border border-[#2d2d33] flex items-center justify-center overflow-hidden shrink-0">
          {imageUrl && !imgError ? (
            <img
              src={imageUrl}
              alt={name}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <ComponentIllustration kind={illustration} />
          )}
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          <h3 className="text-sm font-bold text-teal-400 leading-tight break-words">{name}</h3>
          <span className="text-[8px] uppercase font-bold tracking-wider text-gray-400 bg-[#0f0f13] px-1.5 py-0.5 mt-1 self-start rounded border border-[#2d2d33]">
            {type}
          </span>
        </div>
      </div>
      <p className="text-[10px] text-gray-300 mb-2 line-clamp-2 leading-snug flex-1">
        {desc}
      </p>
      <div className="space-y-0.5 border-t border-[#2d2d33]/50 pt-2">
        <div className="flex items-center text-[9px] text-gray-400 font-mono">
          <span className="w-1 h-1 rounded-full bg-gray-500 mr-1.5 shrink-0"></span>
          <span className="truncate">{spec1}</span>
        </div>
        <div className="flex items-center text-[9px] text-gray-400 font-mono">
          <span className="w-1 h-1 rounded-full bg-gray-500 mr-1.5 shrink-0"></span>
          <span className="truncate">{spec2}</span>
        </div>
      </div>
    </div>
  );
}
