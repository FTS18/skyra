import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User
} from "firebase/auth";

export interface SkyraAuthUser {
  readonly uid: string;
  readonly displayName: string | null;
  readonly email: string | null;
}

function readFirebaseConfig() {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim();
  const authDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim();
  const projectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim();
  const storageBucket = (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim();
  const messagingSenderId = (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim();
  const appId = (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim();
  const measurementId = (import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined)?.trim();
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain,
    projectId,
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
    appId,
    ...(measurementId ? { measurementId } : {})
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

function ensureFirebaseAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const cfg = readFirebaseConfig();
  if (!cfg) return null;
  cachedApp = initializeApp(cfg);
  cachedAuth = getAuth(cachedApp);
  return cachedAuth;
}

function toSkyraUser(user: User | null): SkyraAuthUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName ?? (user.email ? user.email.split("@")[0] ?? null : null),
    email: user.email
  };
}

export function isFirebaseAuthConfigured(): boolean {
  return readFirebaseConfig() !== null;
}

export function subscribeAuthState(cb: (user: SkyraAuthUser | null) => void): () => void {
  const auth = ensureFirebaseAuth();
  if (!auth) {
    cb(null);
    return () => undefined;
  }
  return onAuthStateChanged(auth, (u) => {
    cb(toSkyraUser(u));
  });
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const auth = ensureFirebaseAuth();
  const user = auth?.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function signInWithGoogle(): Promise<SkyraAuthUser> {
  const auth = ensureFirebaseAuth();
  if (!auth) throw new Error("Firebase Auth is not configured.");
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  const mapped = toSkyraUser(cred.user);
  if (!mapped) throw new Error("Google sign-in did not return a user.");
  return mapped;
}

export async function signInWithEmail(email: string, password: string): Promise<SkyraAuthUser> {
  const auth = ensureFirebaseAuth();
  if (!auth) throw new Error("Firebase Auth is not configured.");
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const mapped = toSkyraUser(cred.user);
  if (!mapped) throw new Error("Sign-in failed.");
  return mapped;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName?: string
): Promise<SkyraAuthUser> {
  const auth = ensureFirebaseAuth();
  if (!auth) throw new Error("Firebase Auth is not configured.");
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName?.trim();
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => undefined);
  }
  const mapped = toSkyraUser(cred.user);
  if (!mapped) throw new Error("Account creation failed.");
  return mapped;
}

export async function signOutSkyra(): Promise<void> {
  const auth = ensureFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}
