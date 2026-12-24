import React, { useEffect, useState } from "react";
import { getProjects, deleteProject, ProjectData } from "../services/projects";
import { auth, isGoogleCloudReady, signInWithGoogle } from "../firebase";
import { onAuthStateChanged } from "firebase/auth";
import { useEditor, DEFAULT_BLOCKS, DEFAULT_CODE } from "../store";
import { Trash2, Edit, Layers, Plus, CheckCircle2, Cloud } from "lucide-react";

export function ProjectManager({
  onLaunchEditor,
}: {
  onLaunchEditor: () => void;
}) {
  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const {
    setElements,
    setPcbElements,
    setCurrentProjectId,
    setCurrentProjectName,
    setCode,
    setBlocks,
    setZoom,
    setPan,
    userMode,
    setUserMode,
    setActiveTutorialId,
    setIsAIChatOpen,
    showToast,
  } = useEditor();

  const fetchProjects = async () => {
    try {
      const uid = auth?.currentUser?.uid || "guest_user";
      const data = await getProjects(uid);
      setProjects(data);
      setErrorMsg(null);
    } catch (error: any) {
      console.warn("Could not fetch projects from cloud:", error);
      setErrorMsg("Não foi possível carregar os projetos da nuvem no momento.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let unsub = () => {};
    let isMounted = true;

    try {
      if (auth && !auth.isDummy) {
        unsub = onAuthStateChanged(auth, async (user) => {
          if (!isMounted) return;
          setCurrentUserEmail(user && !user.isAnonymous ? (user.email || user.phoneNumber || null) : null);
          try {
            const data = await getProjects(user ? user.uid : "guest_user");
            if (isMounted) {
              setProjects(data);
              setErrorMsg(null);
            }
          } catch (err) {
            console.warn("Could not fetch projects for user:", err);
          } finally {
            if (isMounted) setLoading(false);
          }
        });
      } else {
        fetchProjects();
      }
    } catch (e) {
      console.warn("Auth state listener error in ProjectManager", e);
      fetchProjects();
    }
    return () => {
      isMounted = false;
      unsub();
    };
  }, []);

  const handleGoogleConnect = async () => {
    setSigningIn(true);
    try {
      const user = await signInWithGoogle();
      if (user) {
        setCurrentUserEmail(user.email || user.phoneNumber || null);
        const data = await getProjects(user.uid);
        setProjects(data);
        showToast(`Sessão Google iniciada (${user.email})!`, "success");
      }
    } catch (err: any) {
      const msg =
        err?.code === "auth/popup-closed-by-user"
          ? "Janela Google fechada antes de concluir."
          : err?.message || "Não foi possível entrar com o Google.";
      showToast(msg, "error");
    } finally {
      setSigningIn(false);
    }
  };

  const handleOpenProject = (project: ProjectData) => {
    try {
      setElements(
        project.elements && project.elements !== "undefined"
          ? JSON.parse(project.elements)
          : [],
      );
      setPcbElements(
        project.pcbElements && project.pcbElements !== "undefined"
          ? JSON.parse(project.pcbElements)
          : [],
      );
      setCode(project.code || DEFAULT_CODE);
      if (project.blocks) {
        try {
          setBlocks(JSON.parse(project.blocks));
        } catch {
          setBlocks(DEFAULT_BLOCKS);
        }
      } else {
        setBlocks(DEFAULT_BLOCKS);
      }
      setCurrentProjectId(project.id!);
      setCurrentProjectName(project.name || "Meu Projeto");
      setActiveTutorialId(null);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      onLaunchEditor();
    } catch (e) {
      console.error("Failed to parse project data", e);
      showToast("Erro ao carregar o projeto: dados corrompidos.", "error");
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      await deleteProject(id);
      setProjects((p) => p.filter((x) => x.id !== id));
      setConfirmDeleteId(null);
      setErrorMsg(null);
      showToast("Projeto excluído.", "info");
    } catch (e: any) {
      console.warn("Could not delete project:", e);
      setConfirmDeleteId(null);
      setErrorMsg("Não foi possível excluir este projeto na nuvem. Verifique se a sessão Google é a proprietária do projeto.");
    }
  };

  const handleNewProject = () => {
    setElements([]);
    setPcbElements([]);
    setCode(DEFAULT_CODE);
    setBlocks(DEFAULT_BLOCKS);
    setCurrentProjectId(null);
    setCurrentProjectName("");
    setActiveTutorialId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    onLaunchEditor();
  };

  const openExampleProject = (type: "blink" | "motor" | "simple") => {
    setActiveTutorialId(type);
    setIsAIChatOpen(true);
    setCurrentProjectId(null);
    if (type === "blink") {
      setCurrentProjectName("Exemplo: Pisca LED");
      setElements([
        { id: "1", type: "component", x: 200, y: 200, rotation: 0, componentType: "arduino_uno", name: "Arduino" },
        { id: "2", type: "component", x: 500, y: 200, rotation: 0, componentType: "led", name: "LED 1" },
      ]);
      setPcbElements([
        { id: "1", type: "pcb_component", x: 300, y: 200, rotation: 0, componentType: "pinheader", name: "Arduino" },
      ]);
      setBlocks(DEFAULT_BLOCKS);
      setCode(DEFAULT_CODE);
    } else if (type === "motor") {
      setCurrentProjectName("Exemplo: Controle de Motor DC");
      setElements([
        { id: "1", type: "component", x: 200, y: 200, rotation: 0, componentType: "battery", name: "B1", value: "9V" },
        { id: "2", type: "component", x: 400, y: 200, rotation: 0, componentType: "switch", name: "SW1" },
        { id: "3", type: "component", x: 600, y: 200, rotation: 0, componentType: "motor", name: "M1" },
        { id: "4", type: "component", x: 400, y: 350, rotation: 0, componentType: "transistor", name: "Q1" },
      ]);
      setPcbElements([
        { id: "1", type: "pcb_component", x: 200, y: 200, rotation: 0, componentType: "pinheader", name: "BATT" },
      ]);
    } else {
      setCurrentProjectName("Exemplo: Circuito Simples");
      setElements([
        { id: "1", type: "component", x: 200, y: 200, rotation: 0, componentType: "battery", name: "B1", value: "3V" },
        { id: "2", type: "component", x: 400, y: 200, rotation: 0, componentType: "resistor", name: "R1" },
        { id: "3", type: "component", x: 550, y: 200, rotation: 0, componentType: "led", name: "LED 1" },
      ]);
      setPcbElements([
        { id: "1", type: "pcb_component", x: 200, y: 200, rotation: 0, componentType: "cr2032", name: "BATT" },
        { id: "2", type: "pcb_component", x: 300, y: 200, rotation: 0, componentType: "pad", name: "R1" },
      ]);
    }
    // Ampliação padrão de 80% exclusivamente para os projetos de exemplo (Esquemático e PCB 2D)
    setZoom(0.8);
    setPan({ x: 0, y: 0 });
    onLaunchEditor();
  };

  if (loading) {
    return <div className="text-gray-400">Carregando projetos...</div>;
  }

  const cloudReady = isGoogleCloudReady();

  return (
    <div className="max-w-4xl mx-auto">
      {/* Cloud Sync / Google Account Banner */}
      <div className="bg-[#16161a] border border-[#2d2d33] rounded-xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
        {cloudReady && currentUserEmail ? (
          <div className="flex items-center gap-2.5 text-xs text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Sincronização na nuvem ativa:{" "}
              <strong className="text-white">{currentUserEmail}</strong>
            </span>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2.5 text-xs text-amber-300">
              <Cloud className="w-4 h-4 shrink-0" />
              <span>
                Inicie sessão com o Google para guardar os seus projetos na nuvem em qualquer dispositivo.
              </span>
            </div>
            <button
              onClick={handleGoogleConnect}
              disabled={signingIn}
              className="bg-white hover:bg-gray-100 text-gray-900 font-semibold px-3.5 py-2 rounded-lg text-xs flex items-center justify-center gap-2 shrink-0 shadow transition disabled:opacity-50"
            >
              {signingIn ? "Conectando..." : "Entrar com Google"}
            </button>
          </>
        )}
      </div>

      <div className="bg-[#16161a] border border-[#2d2d33] rounded-xl p-6 mb-8 flex flex-col md:flex-row items-center justify-between shadow-xl">
        <div className="mb-4 md:mb-0">
          <h2 className="text-xl font-bold text-white mb-1">Como quer utilizar a AllvaTronics?</h2>
          <p className="text-sm text-gray-400">Pode alterar a qualquer momento no editor.</p>
        </div>
        <div className="flex bg-[#0f0f13] border border-[#2d2d33] rounded-lg p-1">
          <button
            onClick={() => setUserMode("beginner")}
            className={`px-6 py-2 text-sm font-medium rounded-md transition-all ${userMode === "beginner" ? "bg-teal-600 text-white shadow-md" : "text-gray-400 hover:text-white hover:bg-[#2d2d33]"}`}
          >
            Modo Iniciante
          </button>
          <button
            onClick={() => setUserMode("pro")}
            className={`px-6 py-2 text-sm font-medium rounded-md transition-all ${userMode === "pro" ? "bg-purple-600 text-white shadow-md" : "text-gray-400 hover:text-white hover:bg-[#2d2d33]"}`}
          >
            Modo Pro
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-white mb-2">Meus Projetos</h1>
          <p className="text-gray-400 text-sm">
            Gerencie seus arquivos de esquemático e PCB 2D/3D.
          </p>
        </div>
        <div>
          <button
            onClick={handleNewProject}
            className="bg-teal-600 hover:bg-teal-500 text-white px-4 py-2 rounded-lg font-medium transition flex items-center shadow-lg shadow-teal-500/20 text-xs"
          >
            <Plus className="w-4 h-4 mr-1.5" /> Novo Projeto
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-4 rounded-lg mb-6 text-sm">
          {errorMsg}
        </div>
      )}

      {projects.length === 0 ? (
        <div className="bg-[#16161a] border border-[#2d2d33] rounded-xl p-12 text-center shadow-xl">
          <Layers className="w-12 h-12 text-gray-600 mx-auto mb-4" />
          <h3 className="text-xl font-bold text-white mb-2">Nenhum projeto</h3>
          <p className="text-gray-400 mb-6">
            Você ainda não tem nenhum projeto salvo.
          </p>
          <button
            onClick={handleNewProject}
            className="bg-[#2d2d33] hover:bg-teal-600 hover:text-white text-gray-300 px-6 py-2.5 rounded-lg font-medium transition text-xs"
          >
            Criar meu primeiro projeto
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pb-4">
          {projects.map((p) => (
            <div
              key={p.id}
              className="bg-[#16161a] border border-[#2d2d33] rounded-lg p-4 hover:border-teal-500/50 transition duration-300 shadow-xl flex flex-col h-full group"
            >
              <div className="flex-1">
                <h3
                  className="text-md font-bold text-white mb-1 truncate"
                  title={p.name}
                >
                  {p.name}
                </h3>
                <p className="text-[10px] text-gray-500 mb-4">
                  Atualizado:{" "}
                  {p.updateAt?.toDate
                    ? p.updateAt.toDate().toLocaleDateString()
                    : "N/A"}
                </p>
                <div className="flex gap-3 mb-4">
                  <div className="bg-[#0f0f13] px-2 py-1 rounded text-[10px] text-gray-400 font-mono border border-[#2d2d33]">
                    SCH/PARTS:{" "}
                    {(() => {
                      try {
                        if (p.parts) return p.parts.length;
                        return p.elements && p.elements !== "undefined" ? JSON.parse(p.elements).length : 0;
                      } catch {
                        return 0;
                      }
                    })()}
                  </div>
                  <div className="bg-[#0f0f13] px-2 py-1 rounded text-[10px] text-gray-400 font-mono border border-[#2d2d33]">
                    PCB/WIRING:{" "}
                    {(() => {
                      try {
                        if (p.wiringConnections) return p.wiringConnections.length;
                        return p.pcbElements && p.pcbElements !== "undefined" ? JSON.parse(p.pcbElements).length : 0;
                      } catch {
                        return 0;
                      }
                    })()}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#2d2d33]">
                <button
                  onClick={() => handleOpenProject(p)}
                  className="text-teal-400 hover:text-teal-300 text-xs font-medium flex items-center transition"
                >
                  <Edit className="w-3 h-3 mr-1" /> Abrir no Editor
                </button>
                {confirmDeleteId === p.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleDeleteProject(p.id!)}
                      className="text-[10px] bg-red-600 hover:bg-red-500 text-white px-2 py-0.5 rounded font-semibold"
                    >
                      Excluir
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(null)}
                      className="text-[10px] text-gray-400 hover:text-white px-1"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmDeleteId(p.id!)}
                    className="text-gray-500 hover:text-red-500 transition p-1"
                    title="Deletar Projeto"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {userMode === "beginner" && (
        <div className="mt-12">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold text-white mb-2">Projetos de Exemplo</h2>
              <p className="text-gray-400">Circuitos prontos com Esquemático e PCB para estudar e aprender.</p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pb-4">
            <div className="bg-[#16161a] border border-[#2d2d33] rounded-lg p-4 hover:border-teal-500/50 transition duration-300 shadow-xl flex flex-col h-full group">
              <div className="flex-1">
                <h3 className="text-md font-bold text-white mb-1">Pisca LED (Blink)</h3>
                <p className="text-[10px] text-gray-500 mb-4">Exemplo Básico</p>
                <p className="text-xs text-gray-400 mb-4">Um projeto simples com Arduino e um LED para aprender o fluxo básico.</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-[#2d2d33]">
                <button
                  onClick={() => openExampleProject("blink")}
                  className="text-teal-400 hover:text-teal-300 text-xs font-medium flex items-center transition"
                >
                  <Edit className="w-3 h-3 mr-1" /> Estudar Exemplo
                </button>
              </div>
            </div>

            <div className="bg-[#16161a] border border-[#2d2d33] rounded-lg p-4 hover:border-blue-500/50 transition duration-300 shadow-xl flex flex-col h-full group">
              <div className="flex-1">
                <h3 className="text-md font-bold text-white mb-1">Controle de Motor DC</h3>
                <p className="text-[10px] text-gray-500 mb-4">Exemplo Intermediário</p>
                <p className="text-xs text-gray-400 mb-4">Usa um Transistor e um Switch para controlar um Motor de alta potência.</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-[#2d2d33]">
                <button
                  onClick={() => openExampleProject("motor")}
                  className="text-blue-400 hover:text-blue-300 text-xs font-medium flex items-center transition"
                >
                  <Edit className="w-3 h-3 mr-1" /> Estudar Exemplo
                </button>
              </div>
            </div>

            <div className="bg-[#16161a] border border-[#2d2d33] rounded-lg p-4 hover:border-green-500/50 transition duration-300 shadow-xl flex flex-col h-full group">
              <div className="flex-1">
                <h3 className="text-md font-bold text-white mb-1">Circuito Simples</h3>
                <p className="text-[10px] text-gray-500 mb-4">Exemplo Básico</p>
                <p className="text-xs text-gray-400 mb-4">O ponto de partida da eletrónica: Bateria, Resistor e LED.</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-[#2d2d33]">
                <button
                  onClick={() => openExampleProject("simple")}
                  className="text-green-400 hover:text-green-300 text-xs font-medium flex items-center transition"
                >
                  <Edit className="w-3 h-3 mr-1" /> Estudar Exemplo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
