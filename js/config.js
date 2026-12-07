// ===================================================================
//  ClassPlay settings — the ONLY file you need to edit when deploying.
//  Copy these two values from your Supabase project:
//    Project Settings → API (or "API Keys"): the Project URL, and the
//    "anon public" key (newer projects may call it the "publishable" key).
//  These keys are designed to be public and are safe in this file. NEVER put
//  the "service_role" / "secret" key here.
//  Leave them empty to run in DEMO MODE (everything stays in this
//  browser — good for trying it out, not for real classes).
// ===================================================================
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';

// ===================================================================
//  OR use FIREBASE (free Spark plan) instead of Supabase.
//  Firebase console → Project settings → General → “Your apps” → Web app
//  → copy the firebaseConfig values here. (These values are public by design.)
//  If apiKey is filled in, Firebase is used.
// ===================================================================
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAK1UYCF5gWnEx4sphhzUzc4NxyH8vEhi4',
  authDomain: 'classplay-fae7a.firebaseapp.com',
  projectId: 'classplay-fae7a',
  storageBucket: 'classplay-fae7a.firebasestorage.app',
  messagingSenderId: '475576704178',
  appId: '1:475576704178:web:8b075b4b4548a4ebfffdab',
};

export const APP_NAME = 'ClassPlay';
