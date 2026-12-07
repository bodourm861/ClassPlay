// Mock of firebase-auth for tests. Each browser context = one device.
const KEY = 'mockauth_user';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export function getAuth() { const a = { currentUser: load() }; return Object.assign(a, { authStateReady: async () => {} }); }
const set = (auth, u) => { auth.currentUser = u; if (u) localStorage.setItem(KEY, JSON.stringify(u)); else localStorage.removeItem(KEY); return { user: u }; };
const idOf = e => 'T_' + [...e].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
export async function signInWithEmailAndPassword(auth, email) { return set(auth, { uid: idOf(email), email, isAnonymous: false }); }
export async function createUserWithEmailAndPassword(auth, email) { return set(auth, { uid: idOf(email), email, isAnonymous: false }); }
export async function signInAnonymously(auth) { return set(auth, { uid: 'A_' + Math.random().toString(36).slice(2, 10), email: null, isAnonymous: true }); }
export async function sendPasswordResetEmail() {}
export async function updatePassword() {}
export async function signOut(auth) { set(auth, null); }
