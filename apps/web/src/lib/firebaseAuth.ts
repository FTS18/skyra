import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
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

interface NativeGoogleSignInResult {
  readonly credential?: {
    readonly idToken?: string | null;
    readonly accessToken?: string | null;
  } | null;
}

interface NativeFirebaseAuthPlugin {
  signInWithGoogle(options?: {
    readonly skipNativeAuth?: boolean;
    readonly useCredentialManager?: boolean;
  }): Promise<NativeGoogleSignInResult>;
  signOut?(): Promise<void>;
}

interface CapacitorBridgeGlobal {
  isNativePlatform?: () => boolean;
  readonly Plugins?: {
    readonly FirebaseAuthentication?: NativeFirebaseAuthPlugin;
  };
}

function getCapacitorBridge(): CapacitorBridgeGlobal | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as { readonly Capacitor?: CapacitorBridgeGlobal }).Capacitor;
  return candidate ?? null;
}

function isNativeCapacitorRuntime(): boolean {
  const cap = getCapacitorBridge();
  return cap?.isNativePlatform?.() === true;
}

function getNativeFirebaseAuthPlugin(): NativeFirebaseAuthPlugin | null {
  return getCapacitorBridge()?.Plugins?.FirebaseAuthentication ?? null;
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

function formatNativeGoogleError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/WILL_BE_OVERRIDDEN|default_web_client_id|10:|DEVELOPER_ERROR/i.test(raw)) {
    return "Google Sign-In is not configured for this APK build yet (missing google-services.json or SHA-1/SHA-256). Use Email Sign-In for now.";
  }
  if (/cancel/i.test(raw)) {
    return "Google Sign-In was canceled.";
  }
  return raw || "Google sign-in failed.";
}

async function signInWithNativeGoogle(auth: Auth): Promise<SkyraAuthUser> {
  const plugin = getNativeFirebaseAuthPlugin();
  if (!plugin) {
    throw new Error(
      "This APK build does not include native Google Sign-In yet. Please update the app or use Email Sign-In."
    );
  }
  let res: NativeGoogleSignInResult;
  try {
    res = await plugin.signInWithGoogle({
      skipNativeAuth: true,
      useCredentialManager: true
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // Retry with legacy GoogleSignInClient on devices missing Credential Manager provider support.
    if (/no provider dependencies|GetCredentialProviderConfiguration|NoCredentialException/i.test(msg)) {
      try {
        res = await plugin.signInWithGoogle({
          skipNativeAuth: true,
          useCredentialManager: false
        });
      } catch (fallbackErr: unknown) {
        throw new Error(formatNativeGoogleError(fallbackErr));
      }
    } else {
      throw new Error(formatNativeGoogleError(err));
    }
  }
  const idToken = res.credential?.idToken;
  if (!idToken) {
    throw new Error("Google sign-in did not return an ID token.");
  }
  const firebaseCred = GoogleAuthProvider.credential(idToken, res.credential?.accessToken ?? undefined);
  const cred = await signInWithCredential(auth, firebaseCred);
  const mapped = toSkyraUser(cred.user);
  if (!mapped) throw new Error("Google sign-in did not return a user.");
  return mapped;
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
  if (isNativeCapacitorRuntime()) {
    return signInWithNativeGoogle(auth);
  }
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
  if (isNativeCapacitorRuntime()) {
    await getNativeFirebaseAuthPlugin()?.signOut?.().catch(() => undefined);
  }
  await signOut(auth);
}
