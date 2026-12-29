let state = {
    papers: [],
    archivedPapers: [],
    grants: [],
    archivedGrants: [],
    reviews: [],
    projects: [],
    courses: [],
    events: [],
    service: [],
    theme: 'dark',
    page: 'overview',
    mode: 'papers',   // which of papers/grants the section board is showing
    loaded: false,
    currentUser: null
};

// localStorage key for each stored list (suffixed with the user id)
const LOCAL_KEYS = {
    papers: 'paper_tracker_data',
    archivedPapers: 'paper_tracker_archive',
    grants: 'grant_tracker_data',
    archivedGrants: 'grant_tracker_archive',
    reviews: 'reviews_tracker_data',
    projects: 'projects_tracker_data',
    courses: 'courses_tracker_data',
    events: 'events_tracker_data',
    service: 'service_tracker_data'
};

let editingCard = {
    paperIndex: null,
    sectionIndex: null,
    isNew: false
};

let confirmCallback = null;

function getItems() {
    return state.mode === 'grants' ? state.grants : state.papers;
}

function getArchivedItems() {
    return state.mode === 'grants' ? state.archivedGrants : state.archivedPapers;
}

function setItems(val) {
    if (state.mode === 'grants') state.grants = val;
    else state.papers = val;
}

function setArchivedItems(val) {
    if (state.mode === 'grants') state.archivedGrants = val;
    else state.archivedPapers = val;
}

// ── Persistence: user-scoped localStorage + Firestore ────────────

function getTrackerData() {
    const data = {};
    ALL_DOCS.forEach(key => { data[key] = state[key]; });
    return data;
}

function clearTrackerData() {
    ALL_DOCS.forEach(key => { state[key] = []; });
    state.loaded = false;
}

function writeLocalCache(uid) {
    ALL_DOCS.filter(key => !blockedDocs.has(key)).forEach(key => {
        localStorage.setItem(`${LOCAL_KEYS[key]}_${uid}`, JSON.stringify(state[key]));
    });
}

function saveToLocalStorage() {
    if (!state.currentUser || !state.loaded) {
        // Not signed in, or data still loading; do not persist
        return;
    }

    const uid = state.currentUser.uid;
    writeLocalCache(uid);

    // Also persist to Firestore (debounced for current user)
    saveAllToFirestore(getTrackerData(), uid);
}

function showConfirmation(title, message, callback) {
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    confirmCallback = callback;
    document.getElementById('confirmDialog').showModal();
}

function parseList(json) {
    if (!json) return null;
    try {
        const list = JSON.parse(json);
        return Array.isArray(list) ? list : null;
    } catch (e) {
        console.error('Error parsing saved data:', e);
        return null;
    }
}

// Load every list from Firestore, falling back to this browser's copy
async function loadAllData() {
    const uid = state.currentUser.uid;
    resetSyncState();
    const { docs, failed, denied } = await loadAllFromFirestore(uid);
    if (!state.currentUser || state.currentUser.uid !== uid) return; // signed out while loading

    // Data saved before accounts existed belongs to whoever has no papers or grants yet
    const isNewAccount = CORE_DOCS.every(key => docs[key] === null);
    let missing = false;

    ALL_DOCS.forEach(key => {
        if (Array.isArray(docs[key])) {
            state[key] = docs[key];
            syncedJson[key] = JSON.stringify(docs[key]);
            return;
        }

        // Not in the cloud, or could not be read
        const couldNotRead = failed.includes(key);
        let local = parseList(localStorage.getItem(`${LOCAL_KEYS[key]}_${uid}`));
        if (!local && isNewAccount && CORE_DOCS.includes(key)) {
            local = parseList(localStorage.getItem(LOCAL_KEYS[key]));
        }
        state[key] = local || [];

        if (couldNotRead) {
            syncedJson[key] = JSON.stringify(state[key]);
            // With no copy here either, an edit would replace whatever is in the cloud
            if (!local && !denied.includes(key)) { blockedDocs.add(key); missing = true; }
        } else if (!local) {
            syncedJson[key] = '[]';
        }
    });

    state.loaded = true;
    writeLocalCache(uid);
    if (denied.length) {
        showSyncNotice(RULES_NOTICE);
    } else if (failed.length) {
        showSyncNotice(missing
            ? 'Some of your saved data could not be loaded. Reload the page before making changes.'
            : 'Could not reach your account, so this is the copy saved in this browser.');
    } else {
        showSyncNotice('');
        saveAllToFirestore(getTrackerData(), uid); // uploads anything that was only stored here
    }
}

const RULES_NOTICE = 'Your Firebase security rules are blocking some pages, so their changes are only saved in this browser.';

// A strip at the top of the page for load and save problems; empty text hides it
function showSyncNotice(text) {
    const el = document.getElementById('syncNotice');
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
}
