import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db =
  typeof window !== 'undefined'
    ? initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: {
            timeoutSeconds: 20,
          },
        },
        firebaseConfig.firestoreDatabaseId,
      )
    : getFirestore(app, firebaseConfig.firestoreDatabaseId);

export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

const emulatorGlobal = globalThis as typeof globalThis & {
  __sinaFirebaseEmulatorsConnected?: boolean;
};
if (
  import.meta.env.DEV &&
  import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true' &&
  !emulatorGlobal.__sinaFirebaseEmulatorsConnected
) {
  emulatorGlobal.__sinaFirebaseEmulatorsConnected = true;
  connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 18080);
}

let connectionChecked = false;

export async function testFirestoreConnection(): Promise<void> {
  if (connectionChecked) {
    return;
  }
  connectionChecked = true;
  try {
    await enableNetwork(db).catch(() => undefined);
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: Firestore client is offline.');
    }
  }
}
