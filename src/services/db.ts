import { collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, getDoc, serverTimestamp, query, orderBy, increment } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, auth, storage } from '../lib/firebase';
import { Project, UserProfile } from '../types';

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
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// USER PROFILE LOGIC
export const ensureUserProfile = async (userId: string, email: string | null) => {
  const userRef = doc(db, 'users', userId);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const newUser: UserProfile = {
        uid: userId,
        email: email || undefined,
        tier: 'Free',
        credits: 5,
        lifetimeGenerations: 0,
      };
      await setDoc(userRef, {
        ...newUser,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${userId}`);
  }
};

export const subscribeToProfile = (userId: string, callback: (profile: UserProfile | null) => void) => {
  if (!userId) return () => {};
  return onSnapshot(doc(db, 'users', userId), async (docSnap) => {
    if (docSnap.exists()) {
      const data = docSnap.data() as UserProfile;
      // Daily refill logic
      if (data.tier === 'Free' && data.updatedAt) {
        const lastUpdate = (data.updatedAt as any).toDate ? (data.updatedAt as any).toDate() : new Date(data.updatedAt);
        const now = new Date();
        const diffHours = Math.abs(now.getTime() - lastUpdate.getTime()) / 36e5;
        if (diffHours >= 24 && data.credits < 3) {
          // Refill to 3
          await updateDoc(doc(db, 'users', userId), {
            credits: 3,
            updatedAt: serverTimestamp()
          });
          return; // Wait for next snapshot
        }
      }
      callback(data);
    } else {
      callback(null);
    }
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, `users/${userId}`);
  });
};

export const deductCredit = async (userId: string, amount: number) => {
  const userRef = doc(db, 'users', userId);
  try {
    await updateDoc(userRef, {
      credits: increment(-amount),
      lifetimeGenerations: increment(amount >= 1 ? 1 : 0),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
};

// PROJECT LOGIC
export const subscribeToProjects = (userId: string, callback: (projects: Project[]) => void) => {
  if (!userId) return () => {};
  const q = query(
    collection(db, `users/${userId}/projects`),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(q, (snapshot) => {
    const projects: Project[] = [];
    snapshot.forEach((doc) => {
      projects.push({ id: doc.id, ...doc.data() } as Project);
    });
    callback(projects);
  }, (error) => {
    handleFirestoreError(error, OperationType.LIST, `users/${userId}/projects`);
  });
};

export const createProject = async (userId: string, projectData: Omit<Project, 'id' | 'createdAt' | 'uid'>) => {
  const newProjectRef = doc(collection(db, `users/${userId}/projects`));
  const newProject = {
    ...projectData,
    uid: userId,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(newProjectRef, newProject);
    return newProjectRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${userId}/projects/${newProjectRef.id}`);
  }
};

export const updateProject = async (userId: string, projectId: string, updates: Partial<Project>) => {
  const projectRef = doc(db, `users/${userId}/projects`, projectId);
  try {
    await updateDoc(projectRef, updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}/projects/${projectId}`);
  }
};

export const uploadVideoToStorage = async (userId: string, projectId: string, videoUri: string) => {
  try {
    const proxyUrl = `/api/proxy-video?url=${encodeURIComponent(videoUri)}`;
    const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY;
    const response = await fetch(proxyUrl, {
      headers: apiKey ? { 'x-goog-api-key': apiKey } : {}
    });
    const blob = await response.blob();
    
    const storageRef = ref(storage, `users/${userId}/projects/${projectId}.mp4`);
    await uploadBytes(storageRef, blob);
    
    const downloadUrl = await getDownloadURL(storageRef);
    return downloadUrl;
  } catch (err) {
    console.error("Failed to upload to Firebase Storage, falling back to proxy...", err);
    return null;
  }
};

