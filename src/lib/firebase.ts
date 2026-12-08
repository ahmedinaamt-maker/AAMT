import { initializeApp, getApps, getApp } from 'firebase/app';
import { getDatabase, ref, get, query, orderByChild, equalTo } from 'firebase/database';
import { getStorage } from 'firebase/storage';

export const firebaseConfig = {
  apiKey: "AIzaSyAbB6Nj4Wk4IcI-dYYIMGsTEjoYC2_E9Ng",
  authDomain: "advance-auto-motor-tradin-g.firebaseapp.com",
  databaseURL: "https://advance-auto-motor-tradin-g-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "advance-auto-motor-tradin-g",
  storageBucket: "advance-auto-motor-tradin-g.firebasestorage.app",
  messagingSenderId: "894118784300",
  appId: "1:894118784300:web:811b2f6d755ea63bbf1089",
  measurementId: "G-TCRBZEJ59W"
};

import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';

// Initialize Firebase App singleton
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Firebase Realtime Database
export const database = getDatabase(app);

// Firebase Firestore
export const firestore = getFirestore(app);

// Firebase Authentication
export const auth = getAuth(app);

// Firebase Storage
export const storage = getStorage(app);

export { ref, get, query, orderByChild, equalTo };

