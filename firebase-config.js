/*
 * Firebase Configuration, Authentication & Firestore Persistence Layer
 * 
 * This file initializes Firebase (Auth & Firestore) and provides:
 * - Google Sign-In and Sign-Out via Firebase Authentication
 * - Auth state observation
 * - User-scoped Firestore read/write functions for the ChalkBoard app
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
const AREA_DOCS = ['reviews', 'projects', 'courses', 'events', 'service', 'students'];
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
let saving = Promise.resolve();  // settles when every save so far has finished
let saveFailed = false;
let stopListening = [];
let syncedJson = {};          // last content known to match the cloud, per document
let blockedDocs = new Set();  // could not be loaded and no copy here, so must not be written
let staleDocs = new Set();    // could not be loaded; showing this browser's copy
let deniedDocs = new Set();   // refused by the security rules
const SAVE_DEBOUNCE_MS = 1000;
const SAVE_RETRY_MS = 15000;

function resetSyncState() {
    clearTimeout(saveTimer);
    clearTimeout(arrivedTimer);
    stopListening.forEach(stop => stop());
    stopListening = [];
    saveTimer = null;
    saveFailed = false;
    arrivedDocs = {};
    syncedJson = {};
    blockedDocs = new Set();
    staleDocs = new Set();
    deniedDocs = new Set();
}

function hasUnsavedChanges(key) {
    return !blockedDocs.has(key) && toJson(state[key]) !== (syncedJson[key] ?? '[]');
}

function scheduleSave(delay = SAVE_DEBOUNCE_MS) {
    if (!firebaseReady || !db) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushPendingSave, delay);
}

// Write any waiting changes now, e.g. before signing out or leaving the page
function flushPendingSave() {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
        saving = saving.then(saveChanges);
    }
    return saving;
}

async function saveChanges() {
    if (!state.currentUser || !state.loaded) return;
    const { uid } = state.currentUser;

    // Only write documents that changed since they were last loaded or saved
    const writes = AREA_DOCS.filter(hasUnsavedChanges).map(key => [key]);
    const core = CORE_DOCS.filter(hasUnsavedChanges);
    if (core.length) writes.push(core);
    if (!writes.length) return;

    const sync = syncedJson;
    let failed = false;
    await Promise.all(writes.map(async (keys) => {
        try {
            await saveDocs(uid, keys);
            if (sync === syncedJson) keys.forEach(key => deniedDocs.delete(key));
        } catch (e) {
            console.error(`[Firebase] Failed to save ${keys.join(', ')}:`, e);
            if (sync !== syncedJson) return;
            if (e.code === 'permission-denied') keys.forEach(key => deniedDocs.add(key));
            else failed = true;
        }
    }));

    if (sync !== syncedJson) return; // signed out or switched user meanwhile
    saveFailed = failed;
    if (failed && !saveTimer) scheduleSave(SAVE_RETRY_MS);
    updateSyncNotice();
    if (!failed) saveUserProfile(uid);
}

// Writes the given documents together, unless one of them was changed elsewhere
// since we last saw it. Those changes are taken in first, then saved with ours.
async function saveDocs(uid, keys) {
    const sync = syncedJson;
    const json = {};
    const base = {};
    keys.forEach(key => {
        json[key] = toJson(state[key]);
        base[key] = sync[key];
    });

    const newer = await db.runTransaction(async (transaction) => {
        const found = {};
        for (const key of keys) {
            const snap = await transaction.get(trackerCollection(uid).doc(key));
            const items = snap.exists ? (snap.data().items || []) : null;
            if (items && toJson(items) !== base[key]) found[key] = items;
        }
        if (Object.keys(found).length) return found;
        keys.forEach(key => transaction.set(trackerCollection(uid).doc(key), { items: JSON.parse(json[key]) }));
        return null;
    });

    if (sync !== syncedJson) return;
    if (newer) {
        receiveCloudDocs(newer); // also schedules the next save
        return;
    }
    keys.forEach(key => { if (sync[key] === base[key]) sync[key] = json[key]; });
    writeLocalCache(uid);
}

// ── Live updates ─────────────────────────────────────────────────
// Passes on changes made in other open copies of the site as they happen
function listenForChanges(uid) {
    // Metadata changes tell us when a document is confirmed missing, not just unreachable
    const options = { includeMetadataChanges: true };
    stopListening = ALL_DOCS.filter(key => !deniedDocs.has(key)).map(key =>
        trackerCollection(uid).doc(key).onSnapshot(options, (snap) => {
            if (snap.exists) receiveCloudDocs({ [key]: snap.data().items || [] });
            else if (!snap.metadata.fromCache) receiveCloudDocs({ [key]: null });
        }, (e) => console.error(`[Firebase] Stopped receiving changes to "${key}":`, e)));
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
