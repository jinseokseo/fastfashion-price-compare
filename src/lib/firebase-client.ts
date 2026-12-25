import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Normalize 127.0.0.1 -> localhost so Firebase Auth authorized domains match
if (typeof window !== 'undefined' && window.location.hostname === '127.0.0.1') {
  const nextUrl = new URL(window.location.href);
  nextUrl.hostname = 'localhost';
  window.location.replace(nextUrl.toString());
}

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isEmbeddedFrame(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function shouldFallbackToExternalBrowser(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  return [
    'auth/popup-blocked',
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
    'auth/unauthorized-domain',
  ].includes(code);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, cb);
}

export interface SaveItemInput {
  sku: string;
  lookupCode: string;
  slug: string;
  brandId: string;
  brandName: string;
  productNameKo: string;
  color: string;
  targetKrwPrice?: number | null;
}

function savedDocId(uid: string, sku: string): string {
  return `${uid}__${sku}`;
}

export async function ensureSignedInAndSaveItem(input: SaveItemInput): Promise<void> {
  if (
    input.targetKrwPrice !== undefined &&
    input.targetKrwPrice !== null &&
    (!Number.isFinite(input.targetKrwPrice) ||
      input.targetKrwPrice <= 0 ||
      input.targetKrwPrice > 100000000)
  ) {
    throw new Error('목표가는 1원 이상 1억 원 이하로 입력해 주세요.');
  }

  const user = auth.currentUser ?? (await signInWithGoogle());
  const id = savedDocId(user.uid, input.sku);
  const path = `savedItems/${id}`;
  const ref = doc(db, 'savedItems', id);
  try {
    const existing = await getDoc(ref);
    const hasValidTarget =
      typeof input.targetKrwPrice === 'number' &&
      Number.isFinite(input.targetKrwPrice) &&
      input.targetKrwPrice > 0;

    if (existing.exists()) {
      const updates: Record<string, unknown> = {
        lookupCode: input.lookupCode.slice(0, 40),
        slug: input.slug.slice(0, 120),
        brandId: input.brandId.slice(0, 40),
        brandName: input.brandName.slice(0, 60),
        productNameKo: input.productNameKo.slice(0, 140),
        color: input.color.slice(0, 60),
        updatedAt: serverTimestamp(),
      };
      updates.targetKrwPrice = hasValidTarget
        ? Math.round(input.targetKrwPrice!)
        : deleteField();
      await updateDoc(ref, updates);
      return;
    }

    const payload: Record<string, unknown> = {
      ownerId: user.uid,
      sku: input.sku,
      lookupCode: input.lookupCode.slice(0, 40),
      slug: input.slug.slice(0, 120),
      brandId: input.brandId.slice(0, 40),
      brandName: input.brandName.slice(0, 60),
      productNameKo: input.productNameKo.slice(0, 140),
      color: input.color.slice(0, 60),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (hasValidTarget) {
      payload.targetKrwPrice = Math.round(input.targetKrwPrice!);
    }
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listMySavedItems(uid: string) {
  try {
    const q = query(collection(db, 'savedItems'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'savedItems');
  }
}

export async function removeMySavedItem(docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'savedItems', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `savedItems/${docId}`);
  }
}

export interface TrackRequestInput {
  brandId: string;
  skuCode: string;
  note: string;
}

export async function ensureSignedInAndCreateTrackRequest(
  input: TrackRequestInput
): Promise<string> {
  const user = auth.currentUser ?? (await signInWithGoogle());
  try {
    const ref = await addDoc(collection(db, 'trackRequests'), {
      ownerId: user.uid,
      brandId: input.brandId.slice(0, 40),
      skuCode: input.skuCode.trim().slice(0, 64),
      note: input.note.trim().slice(0, 300),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'trackRequests');
  }
}

export async function listMyTrackRequests(uid: string) {
  try {
    const q = query(collection(db, 'trackRequests'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'trackRequests');
  }
}

export async function removeMyTrackRequest(docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'trackRequests', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `trackRequests/${docId}`);
  }
}

export async function getCurrentIdToken(): Promise<string> {
  const user = auth.currentUser ?? (await signInWithGoogle());
  return user.getIdToken();
}
