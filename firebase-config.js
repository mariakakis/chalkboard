/*
 * Firebase Configuration, Authentication & Firestore Persistence Layer
 * 
 * This file initializes Firebase (Auth & Firestore) and provides:
 * - Google Sign-In and Sign-Out via Firebase Authentication
 * - Auth state observation
 * - User-scoped Firestore read/write functions for the Paper Tracker app
 */

// ── Firebase Config ──────────────────────────────────────────────
const firebaseConfig = {
    apiKey: "AIzaSyBATeyImkBE4yFTOAiAvOquymtxl_RXRec",
    authDomain: "paper-tracker-99293.firebaseapp.com",
    projectId: "paper-tracker-99293",
    storageBucket: "paper-tracker-99293.firebasestorage.app",
    messagingSenderId: "188411625744",
    appId: "1:188411625744:web:b2c580af9731af2d72a595"
};

// ── Initialize Firebase ──────────────────────────────────────────
let db = null;
let auth = null;
let firebaseReady = false;

function initFirebase() {
    try {
        if (!firebase.apps.length) {
            firebase.initializeApp(firebaseConfig);
        }
        db = firebase.firestore();
        auth = firebase.auth();
        firebaseReady = true;
        console.log('[Firebase] Initialized Auth and Firestore successfully');
    } catch (e) {
        console.error('[Firebase] Initialization failed:', e);
        firebaseReady = false;
    }
}

// ── Authentication Methods ───────────────────────────────────────

/**
 * Sign in using Google Auth Provider via Popup
 */
async function signInWithGoogle() {
    if (!firebaseReady || !auth) {
        throw new Error('Firebase Auth is not initialized yet.');
    }
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return await auth.signInWithPopup(provider);
}

/**
 * Sign out the currently authenticated user
 */
async function signOutUser() {
    if (!auth) return;
    return await auth.signOut();
}

/**
 * Register auth state change listener
 */
function onAuthChange(callback) {
    if (!auth) {
        console.warn('[Firebase] Auth not ready when registering onAuthChange');
        return () => {};
    }
    return auth.onAuthStateChanged(callback);
}

/**
 * Get current user object
 */
function getCurrentAuthUser() {
    return auth ? auth.currentUser : null;
}

// ── Per-User Firestore Structure ─────────────────────────────────
// Each user has their own private subcollection:
// users/{userId}/tracker/{docKey}
// Each document stores: { items: [ ... ] }

const USERS_COLLECTION = 'users';
const TRACKER_SUBCOLLECTION = 'tracker';

// Papers and grants move between the active and archived lists, so these
// documents are always written together. Each other area is written on its own,
// so a problem with one can never stop papers and grants from saving.
const CORE_DOCS = ['papers', 'grants', 'archivedPapers', 'archivedGrants'];
const AREA_DOCS = ['reviews', 'projects', 'courses', 'events', 'service'];
const ALL_DOCS = [...CORE_DOCS, ...AREA_DOCS];

function trackerCollection(userId) {
    return db.collection(USERS_COLLECTION).doc(userId).collection(TRACKER_SUBCOLLECTION);
}

// ── Read from Firestore (scoped by userId) ────────────────────────
// Returns { docs, failed }: docs[key] is the saved list, or null if that
// document does not exist yet; failed lists the keys that could not be read,
// and denied the ones among them that the security rules refused.
async function loadAllFromFirestore(userId) {
    if (!firebaseReady || !db || !userId) {
        console.warn('[Firebase] Not ready or missing userId, skipping Firestore load');
        return { docs: {}, failed: [...ALL_DOCS], denied: [] };
    }

    const docs = {};
    const failed = [];
    const denied = [];
    await Promise.all(ALL_DOCS.map(async (key) => {
        try {
            const snap = await trackerCollection(userId).doc(key).get();
            docs[key] = snap.exists ? (snap.data().items || []) : null;
        } catch (e) {
            console.error(`[Firebase] Failed to load "${key}":`, e);
            failed.push(key);
            if (e.code === 'permission-denied') denied.push(key);
        }
    }));
    return { docs, failed, denied };
}

// ── Write to Firestore (debounced, scoped by userId) ──────────────
let saveTimer = null;
let pendingSave = null;
let syncedJson = {};          // last content known to match the cloud, per document
let blockedDocs = new Set();  // documents that must not be written (see loadAllData)
const SAVE_DEBOUNCE_MS = 1000;

function resetSyncState() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    pendingSave = null;
    syncedJson = {};
    blockedDocs = new Set();
}

function saveAllToFirestore(data, userId) {
    if (!firebaseReady || !db || !userId) {
        console.warn('[Firebase] Not ready or missing userId, skipping Firestore save');
        return;
    }

    if (saveTimer) clearTimeout(saveTimer);
    pendingSave = () => _doFirestoreSave(data, userId);
    saveTimer = setTimeout(flushPendingSave, SAVE_DEBOUNCE_MS);
}

// Write any waiting changes now, e.g. before signing out or leaving the page
async function flushPendingSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    const save = pendingSave;
    pendingSave = null;
    if (save) await save();
}

async function _doFirestoreSave(data, userId) {
    // Only write documents that changed since they were last loaded or saved
    const json = {};
    ALL_DOCS.forEach(key => { json[key] = JSON.stringify(data[key] || []); });
    const changed = key => !blockedDocs.has(key) && json[key] !== syncedJson[key];

    const writes = [];
    const core = CORE_DOCS.filter(changed);
    if (core.length) writes.push(core);
    AREA_DOCS.filter(changed).forEach(key => writes.push([key]));
    if (!writes.length) return;

    const sync = syncedJson;
    let failure = null;
    await Promise.all(writes.map(async (keys) => {
        try {
            const batch = db.batch();
            keys.forEach(key => {
                batch.set(trackerCollection(userId).doc(key), { items: JSON.parse(json[key]) });
            });
            await batch.commit();
            keys.forEach(key => { sync[key] = json[key]; });
        } catch (e) {
            console.error(`[Firebase] Failed to save ${keys.join(', ')}:`, e);
            failure = e;
        }
    }));

    if (sync !== syncedJson) return; // signed out or switched user meanwhile
    if (failure) {
        showSyncNotice(failure.code === 'permission-denied'
            ? RULES_NOTICE
            : 'Your latest changes are saved in this browser, but could not be saved to your account.');
    } else if (!blockedDocs.size) {
        showSyncNotice('');
    }
    saveUserProfile(userId);
}

async function saveUserProfile(userId) {
    const currentUser = auth && auth.currentUser;
    if (!currentUser || currentUser.uid !== userId) return;
    try {
        await db.collection(USERS_COLLECTION).doc(userId).set({
            email: currentUser.email || '',
            displayName: currentUser.displayName || '',
            photoURL: currentUser.photoURL || '',
            lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
    } catch (e) {
        console.error('[Firebase] Failed to update the user profile:', e);
    }
}

// ── Connection check ─────────────────────────────────────────────
function isFirebaseConfigured() {
    return firebaseConfig.apiKey !== 'YOUR_API_KEY' &&
        firebaseConfig.projectId !== 'YOUR_PROJECT_ID';
}
