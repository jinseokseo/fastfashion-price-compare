import { getApps, initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';

const ADMIN_EMAIL = 'zz515056@gmail.com';

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: applicationDefault(),
      projectId: firebaseConfig.projectId,
    });

export const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
export const adminAuth = getAuth(adminApp);
export const DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export async function verifyBearerUser(request: Request): Promise<DecodedIdToken | null> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    return await adminAuth.verifyIdToken(token);
  } catch {
    return null;
  }
}

export function isAdminDecodedToken(user: DecodedIdToken | null): boolean {
  return Boolean(user && user.email === ADMIN_EMAIL && user.email_verified === true);
}
