import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  ConfirmationResult,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { getFirestore, initializeFirestore, doc, getDoc, setDoc, updateDoc, getDocFromServer, serverTimestamp } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const configAny = firebaseConfig as any;
export const isRemixed = configAny?.apiKey?.includes('remixed') || !configAny?.apiKey;

export let app: any = null;
export let db: any = null;
export let auth: any = null;

if (!isRemixed) {
  try {
    const isExistingApp = getApps().length > 0;
    app = isExistingApp ? getApp() : initializeApp(firebaseConfig);
    const dbId = configAny.firestoreDatabaseId || undefined;
    try {
      db = initializeFirestore(app, { experimentalForceLongPolling: true }, dbId);
    } catch {
      db = dbId ? getFirestore(app, dbId) : getFirestore(app);
    }
    auth = getAuth(app);
    try {
      auth.useDeviceLanguage?.();
    } catch {}
  } catch (e) {
    console.warn("Firebase Init Error", e);
  }
}

// Validate connection to Firestore on boot per SDK guide
async function testConnection(retried = false) {
  if (isRemixed || !db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error: any) {
    const msg = error instanceof Error ? error.message : String(error || '');
    const code = error?.code || '';
    if (code === 'not-found' || msg.includes('NOT_FOUND')) {
      console.warn("Firestore database '(default)' is not enabled yet in project allvatronics-proto.");
      return;
    }
    if (msg.includes('the client is offline')) {
      if (!retried) {
        setTimeout(() => { testConnection(true); }, 1500);
        return;
      }
      console.warn("Firestore offline warning: verify that Cloud Firestore is enabled in the Firebase Console.");
    }
  }
}
if (typeof window !== 'undefined') {
  testConnection();
}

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
    const safeName = (
      fallbackName ||
      user.displayName ||
      user.email?.split("@")[0] ||
      user.phoneNumber ||
      "Utilizador"
    ).slice(0, 120);
    const safeEmail = (user.email || "").slice(0, 320);
    const safePhone = (user.phoneNumber || "").slice(0, 32);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        phoneNumber: safePhone,
        name: safeName,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email: safeEmail,
        phoneNumber: safePhone,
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

export const resetPhoneRecaptcha = (containerId = 'sign-in-button') => {
  if (typeof window === 'undefined') return;
  const win = window as any;
  if (win.recaptchaVerifier) {
    try {
      win.recaptchaVerifier.clear();
    } catch {}
    win.recaptchaVerifier = null;
  }
  if (containerId === 'recaptcha-container') {
    const el = document.getElementById(containerId);
    if (el) {
      el.innerHTML = '';
    }
  }
};

export const sendPhoneVerificationCode = async (
  rawPhoneNumber: string,
  containerId = 'sign-in-button',
  onRecaptchaSolved?: (response: string) => void
): Promise<ConfirmationResult | null> => {
  if (isRemixed || auth?.isDummy) return null;
  const cleanedPhone = rawPhoneNumber.replace(/[\s()-]/g, '').trim();
  if (!/^\+[1-9]\d{6,14}$/.test(cleanedPhone)) {
    const err: any = new Error('Invalid phone number format');
    err.code = 'auth/invalid-phone-number';
    throw err;
  }

  resetPhoneRecaptcha(containerId);
  try {
    auth.useDeviceLanguage?.();
  } catch {}

  const win = window as any;
  const appVerifier = new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
    callback: (response: string) => {
      onRecaptchaSolved?.(response);
    },
  });
  win.recaptchaVerifier = appVerifier;

  try {
    const confirmationResult = await signInWithPhoneNumber(auth, cleanedPhone, appVerifier);
    win.confirmationResult = confirmationResult;
    return confirmationResult;
  } catch (err) {
    resetPhoneRecaptcha(containerId);
    throw err;
  }
};

export const confirmPhoneVerificationCode = async (
  confirmationResult: ConfirmationResult,
  code: string,
  fallbackName?: string
): Promise<User | null> => {
  if (isRemixed || auth?.isDummy) return null;
  const cleanedCode = code.trim();
  const result = await confirmationResult.confirm(cleanedCode);
  (window as any).guestAuthBypass = false;
  if (result.user) {
    await ensureUserProfile(
      result.user,
      fallbackName?.trim() || result.user.phoneNumber || 'Utilizador'
    );
  }
  return result.user;
};

export const isGoogleCloudReady = () => {
  if (isRemixed || !db || !auth || auth.isDummy) return false;
  const user = auth.currentUser;
  return Boolean(
    user &&
      !user.isAnonymous &&
      (user.emailVerified || Boolean(user.phoneNumber))
  );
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
