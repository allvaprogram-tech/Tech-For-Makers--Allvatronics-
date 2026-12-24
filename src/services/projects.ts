import {
  db,
  auth,
  isRemixed,
  isGoogleCloudReady,
  handleFirestoreError,
  OperationType,
} from "../firebase";
import {
  collection,
  addDoc,
  getDocs,
  getDoc,
  setDoc,
  doc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from "firebase/firestore";
import { v4 as uuidv4 } from "uuid";

export interface ProjectData {
  id?: string;
  ownerId: string;
  name: string;
  elements?: string;
  pcbElements?: string;
  code?: string;
  blocks?: string;
  parts?: any[];
  wiringConnections?: any[];
  updateAt?: any;
  updatedAt?: any;
}

const wrapLocalDate = (raw: any) => ({
  toDate: () => {
    if (typeof raw === "string" || typeof raw === "number") {
      const d = new Date(raw);
      return isNaN(d.getTime()) ? new Date() : d;
    }
    if (raw && typeof raw.seconds === "number") {
      return new Date(raw.seconds * 1000);
    }
    return new Date();
  },
});

const readLocalProjects = (ownerId?: string): ProjectData[] => {
  try {
    const lsData = localStorage.getItem("allvatronics_projects");
    const projects = lsData && lsData !== "undefined" ? JSON.parse(lsData) : [];
    const filtered = ownerId
      ? projects.filter((p: any) => p.ownerId === ownerId)
      : projects;
    return filtered.map((p: any) => ({
      ...p,
      updateAt: wrapLocalDate(p.updateAt || p.updatedAt),
    }));
  } catch {
    return [];
  }
};

export const saveProject = async (
  ownerId: string,
  name: string,
  elements: any,
  pcbElements: any,
  projectId?: string,
  code?: string,
  blocks?: any,
) => {
  const safeName = (name || `Projeto ${new Date().toLocaleDateString()}`).trim().slice(0, 150) || "Projeto Sem Título";
  const serializedElements = JSON.stringify(elements || []);
  const serializedPcb = JSON.stringify(pcbElements || []);
  const serializedCode = typeof code === "string" ? code.slice(0, 100000) : "";
  const serializedBlocks = blocks ? JSON.stringify(blocks).slice(0, 100000) : "";

  const currentUid = auth?.currentUser?.uid || ownerId || "guest_user";
  const cloudEnabled = isGoogleCloudReady() && currentUid !== "guest_user";

  if (!cloudEnabled) {
    const lsData = localStorage.getItem("allvatronics_projects");
    const projects = lsData && lsData !== "undefined" ? JSON.parse(lsData) : [];
    const nowIso = new Date().toISOString();
    let pid = projectId;
    if (pid) {
      const p = projects.find((x: any) => x.id === pid);
      if (p) {
        p.name = safeName;
        p.elements = serializedElements;
        p.pcbElements = serializedPcb;
        p.code = serializedCode;
        p.blocks = serializedBlocks;
        p.updateAt = nowIso;
      } else {
        projects.push({
          id: pid,
          ownerId: currentUid,
          name: safeName,
          elements: serializedElements,
          pcbElements: serializedPcb,
          code: serializedCode,
          blocks: serializedBlocks,
          updateAt: nowIso,
        });
      }
    } else {
      pid = uuidv4();
      projects.push({
        id: pid,
        ownerId: currentUid,
        name: safeName,
        elements: serializedElements,
        pcbElements: serializedPcb,
        code: serializedCode,
        blocks: serializedBlocks,
        updateAt: nowIso,
      });
    }
    localStorage.setItem("allvatronics_projects", JSON.stringify(projects));
    return pid;
  }

  const projectsRef = collection(db, "projects");
  const basePayload = {
    ownerId: auth.currentUser.uid,
    name: safeName,
    elements: serializedElements,
    pcbElements: serializedPcb,
    code: serializedCode,
    blocks: serializedBlocks,
  };

  try {
    let savedId = projectId;
    if (projectId && /^[a-zA-Z0-9_\-]+$/.test(projectId) && projectId.length <= 128) {
      const docRef = doc(db, "projects", projectId);
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists() && existingSnap.data()?.ownerId === auth.currentUser.uid) {
        await updateDoc(docRef, {
          name: safeName,
          elements: serializedElements,
          pcbElements: serializedPcb,
          code: serializedCode,
          blocks: serializedBlocks,
          updateAt: serverTimestamp(),
        });
      } else if (!existingSnap.exists()) {
        await setDoc(docRef, {
          ...basePayload,
          createdAt: serverTimestamp(),
          updateAt: serverTimestamp(),
        });
      } else {
        const createdRef = await addDoc(projectsRef, {
          ...basePayload,
          createdAt: serverTimestamp(),
          updateAt: serverTimestamp(),
        });
        savedId = createdRef.id;
      }
    } else {
      const createdRef = await addDoc(projectsRef, {
        ...basePayload,
        createdAt: serverTimestamp(),
        updateAt: serverTimestamp(),
      });
      savedId = createdRef.id;
    }

    // Keep local cache synchronized with ISO timestamps
    try {
      const lsData = localStorage.getItem("allvatronics_projects");
      const lsProjects = lsData && lsData !== "undefined" ? JSON.parse(lsData) : [];
      const pid = savedId!;
      const nowIso = new Date().toISOString();
      const existingIdx = lsProjects.findIndex((x: any) => x.id === pid);
      const cachedItem = { ...basePayload, id: pid, updateAt: nowIso };
      if (existingIdx >= 0) {
        lsProjects[existingIdx] = cachedItem;
      } else {
        lsProjects.push(cachedItem);
      }
      localStorage.setItem("allvatronics_projects", JSON.stringify(lsProjects));
    } catch {}

    return savedId!;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "projects");
    throw error;
  }
};

export const getProjects = async (ownerId: string) => {
  if (!isGoogleCloudReady() || !ownerId || ownerId === "guest_user") {
    return readLocalProjects(ownerId || "guest_user");
  }

  const uid = auth.currentUser.uid;
  const q = query(collection(db, "projects"), where("ownerId", "==", uid), limit(50));
  try {
    const querySnapshot = await getDocs(q);
    const projects: ProjectData[] = [];
    querySnapshot.forEach((docSnap) => {
      projects.push({ id: docSnap.id, ...docSnap.data() } as ProjectData);
    });
    projects.sort((a, b) => {
      const ta = a.updateAt?.toDate ? a.updateAt.toDate().getTime() : 0;
      const tb = b.updateAt?.toDate ? b.updateAt.toDate().getTime() : 0;
      return tb - ta;
    });

    // Synchronize local cache for this user so deleted/stale remote IDs are pruned
    try {
      const lsData = localStorage.getItem("allvatronics_projects");
      const allCached = lsData && lsData !== "undefined" ? JSON.parse(lsData) : [];
      const otherOwners = Array.isArray(allCached)
        ? allCached.filter((x: any) => x && x.ownerId !== uid)
        : [];
      const syncedForUser = projects.map((p) => ({
        ...p,
        updateAt: p.updateAt?.toDate ? p.updateAt.toDate().toISOString() : new Date().toISOString(),
      }));
      localStorage.setItem("allvatronics_projects", JSON.stringify([...otherOwners, ...syncedForUser]));
    } catch {}

    return projects;
  } catch (error) {
    console.warn("Firestore getProjects error, checking local storage fallback:", error);
    const localProjects = readLocalProjects(uid);
    if (localProjects.length > 0) return localProjects;
    handleFirestoreError(error, OperationType.LIST, "projects");
    return [];
  }
};

export const deleteProject = async (projectId: string) => {
  // Remove from local cache regardless
  try {
    const lsData = localStorage.getItem("allvatronics_projects");
    let projects = lsData && lsData !== "undefined" ? JSON.parse(lsData) : [];
    projects = projects.filter((x: any) => x.id !== projectId);
    localStorage.setItem("allvatronics_projects", JSON.stringify(projects));
  } catch {}

  if (!isGoogleCloudReady() || !projectId || !/^[a-zA-Z0-9_\-]+$/.test(projectId) || projectId.length > 128) {
    return;
  }

  try {
    const docRef = doc(db, "projects", projectId);
    const snap = await getDoc(docRef);
    // If document does not exist in Firestore (stale cache / already deleted) or belongs to another account, skip remote delete cleanly
    if (!snap.exists() || snap.data()?.ownerId !== auth.currentUser?.uid) {
      return;
    }
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
    throw error;
  }
};
