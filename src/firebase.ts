import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, User } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, updateDoc, getDocFromServer, serverTimestamp } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const configAny = firebaseConfig as any;
export const isRemixed = configAny?.apiKey?.includes('remixed') || !configAny?.apiKey;

export let app: any = null;
export let db: any = null;
export let auth: any = null;

if (!isRemixed) {
  try {
    if (!getApps().length) {
      app = initializeApp(firebaseConfig);
    } else {
      app = getApp();
    }
    if (configAny.firestoreDatabaseId) {
      db = getFirestore(app, configAny.firestoreDatabaseId);
    } else {
      db = getFirestore(app);
    }
    auth = getAuth(app);
  } catch (e) {
    console.warn("Firebase Init Error", e);
  }
}

// Validate connection to Firestore on boot per SDK guide
async function testConnection() {
  if (isRemixed || !db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();

// Ensure auth is at least a valid dummy if not initialized
if (!auth) {
  auth = {
    isDummy: true,
    currentUser: null,
    onAuthStateChanged: (cb: any) => {
      cb(null);
      return () => {};
    }
  };
}

export const googleProvider = !isRemixed ? new GoogleAuthProvider() : null;
if (googleProvider) {
  googleProvider.setCustomParameters({
    prompt: 'select_account'
  });
}

export let cachedAccessToken: string | null = null;
export const setCachedAccessToken = (token: string | null) => {
  cachedAccessToken = token;
};
export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const ensureUserProfile = async (user: User, fallbackName?: string) => {
  if (isRemixed || !db || !user || user.isAnonymous) return;
  try {
    const userRef = doc(db, "users", user.uid);
    const snap = await getDoc(userRef);
    const safeName = (fallbackName || user.displayName || user.email?.split("@")[0] || "Utilizador").slice(0, 120);
    const safeEmail = (user.email || "").slice(0, 320);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        name: safeName,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email: safeEmail,
        name: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn("User profile sync warning:", err);
  }
};

export const signInWithGoogle = async (): Promise<User | null> => {
  if (isRemixed || auth?.isDummy) return null;
  if (!googleProvider) throw new Error("Provedor Google não configurado.");
  const result = await signInWithPopup(auth, googleProvider);
  (window as any).guestAuthBypass = false;
  if (result.user) {
    await ensureUserProfile(result.user, result.user.displayName || "Utilizador");
  }
  return result.user;
};

export const isGoogleCloudReady = () => {
  if (isRemixed || !db || !auth || auth.isDummy) return false;
  const user = auth.currentUser;
  return Boolean(user && !user.isAnonymous && user.emailVerified);
};

// clear token on sign out
if (!isRemixed && auth && !auth.isDummy) {
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
    }
  });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const user = auth?.currentUser;
  const rawMsg = error instanceof Error ? error.message : String(error);
  const errCode = (error as any)?.code || '';

  const errInfo: FirestoreErrorInfo = {
    error: rawMsg,
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo: user?.providerData?.map((p: any) => ({
        providerId: p.providerId,
        email: p.email,
      })) || [],
    },
    operationType,
    path
  };

  const isPermissionError =
    errCode === 'permission-denied' ||
    rawMsg.toLowerCase().includes('permission') ||
    rawMsg.toLowerCase().includes('insufficient');

  if (isPermissionError) {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    if (!isRemixed) {
      throw new Error(JSON.stringify(errInfo));
    }
  } else {
    console.warn(`Firestore [${operationType}] at [${path}] connection warning:`, rawMsg);
  }
}
