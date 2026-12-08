import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

// Verifying ID tokens with adminAuth.verifyIdToken() requires no GCP IAM grants.
export const adminAuth: Auth = getAuth(adminApp);
