document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    setupEventListeners();
    loadTheme();

    readPageFromUrl();
    setupMenu();
    window.addEventListener('pagehide', flushPendingSave);
    window.addEventListener('hashchange', () => {
        readPageFromUrl();
        closeOpenDialogs();
        window.scrollTo(0, 0);
        renderDashboard();
    });
    // A copy left open overnight should not keep showing yesterday's day counts
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && state.loaded && renderedDay !== getTodayString() && !isEditing()) renderDashboard();
    });

    // Initialize Firebase and observe Auth state
    if (isFirebaseConfigured()) {
        initFirebase();

        onAuthChange(async (user) => {
            clearTrackerData();
            resetSyncState();
            showSyncNotice('');
            state.currentUser = user;
            updateAuthUI(user);
            if (user) {
                console.log('[Auth] User signed in');
                renderDashboard(); // shows the loading message
                await loadAllData();
            } else {
                console.log('[Auth] User signed out');
                closeOpenDialogs();
            }
            renderDashboard();
        });
    } else {
        console.warn('[App] Firebase not configured — please check firebaseConfig in firebase-config.js');
        updateAuthUI(null);
        renderDashboard();
    }
}

// The page is kept in the address (#papers, #reviews, ...) so links and Back work.
// Overview blocks add the entry they stand for, as in #projects/0/2.
function readPageFromUrl() {
    const [name, ...entry] = window.location.hash.slice(1).split('/');
    state.linkedEntry = entry.length ? entry.map(Number) : null;
    state.page = PAGES.some(p => p.key === name) ? name : 'overview';
    if (state.page === 'papers' || state.page === 'grants') state.mode = state.page;
}

// On narrow windows the page links are in a menu that this button opens
function setupMenu() {
    const btn = document.getElementById('menuBtn');
    const nav = document.getElementById('pageNav');
    const setOpen = (open) => {
        nav.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', String(open));
    };
    btn.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));
    document.addEventListener('click', (e) => {
        if (!btn.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && nav.classList.contains('is-open')) {
            setOpen(false);
            btn.focus();
        }
    });
}

function closeOpenDialogs() {
    document.querySelectorAll('dialog[open]').forEach(el => el.close());
    document.querySelectorAll('.note-editor-overlay').forEach(el => el.remove());
    dismissDatePicker();
}

function updateAuthUI(user) {
    const headerSignInBtn = document.getElementById('googleSignInHeaderBtn');
    const userProfile = document.getElementById('userProfile');
    const userAvatar = document.getElementById('userAvatar');
    const boardControls = document.querySelectorAll('.board-controls');
    const authLanding = document.getElementById('authLanding');
    const boardContainer = document.getElementById('boardContainer');

    if (user) {
        if (headerSignInBtn) headerSignInBtn.style.display = 'none';
        if (userProfile) {
            userProfile.style.display = 'flex';
            if (userAvatar) {
                if (user.photoURL) {
                    userAvatar.src = user.photoURL;
                    userAvatar.alt = user.displayName || 'Avatar';
                    userAvatar.style.display = 'block';
                } else {
                    userAvatar.style.display = 'none';
                }
            }
        }
        boardControls.forEach(el => el.classList.remove('hidden'));
        if (authLanding) authLanding.style.display = 'none';
        if (boardContainer) boardContainer.style.display = 'flex';
    } else {
        if (headerSignInBtn) headerSignInBtn.style.display = 'inline-flex';
        if (userProfile) userProfile.style.display = 'none';
        boardControls.forEach(el => el.classList.add('hidden'));
        if (authLanding) authLanding.style.display = 'flex';
        if (boardContainer) boardContainer.style.display = 'none';
    }
}

async function handleGoogleSignIn() {
    clearAuthError();
    setSignInLoading(true);
    try {
        await signInWithGoogle();
        // onAuthChange listener handles data loading and dashboard rendering
    } catch (error) {
        console.error('[Google Sign-In Error]', error);
        handleAuthError(error);
    } finally {
        setSignInLoading(false);
    }
}

async function handleSignOut() {
    try {
        await flushPendingSave();
        await signOutUser();
    } catch (error) {
        console.error('[Sign-Out Error]', error);
    }
}

function setSignInLoading(isLoading) {
    const heroBtn = document.getElementById('googleSignInHeroBtn');
    const headerBtn = document.getElementById('googleSignInHeaderBtn');

    if (heroBtn) {
        const spinner = heroBtn.querySelector('.auth-btn-spinner');
        const label = heroBtn.querySelector('.auth-btn-label');
        if (spinner) spinner.style.display = isLoading ? 'inline-block' : 'none';
        if (label) label.textContent = isLoading ? 'Connecting...' : 'Continue with Google';
        heroBtn.disabled = isLoading;
    }
    if (headerBtn) {
        headerBtn.disabled = isLoading;
    }
}

function clearAuthError() {
    const errorBox = document.getElementById('authErrorBox');
    const errorMsg = document.getElementById('authErrorMessage');
    if (errorBox) errorBox.style.display = 'none';
    if (errorMsg) errorMsg.innerHTML = '';
}

function handleAuthError(error) {
    const errorBox = document.getElementById('authErrorBox');
    const errorMsg = document.getElementById('authErrorMessage');
    if (!errorBox || !errorMsg) return;

    if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') {
        return; // User dismissed popup intentionally
    }

    let messageHtml = '';
    const currentHost = window.location.hostname || 'localhost';

    if (error.code === 'auth/unauthorized-domain') {
        messageHtml = `<strong>Domain not authorized:</strong> The current domain (<code>${currentHost}</code>) is not yet in your Firebase Authorized Domains.<br>To fix this, open <a href="https://console.firebase.google.com/u/0/project/paper-tracker-99293/authentication/settings" target="_blank" style="color: var(--brand-primary); text-decoration: underline;">Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains</a> and add <code>${currentHost}</code>.`;
    } else if (error.code === 'auth/operation-not-allowed') {
        messageHtml = `<strong>Google Sign-In is not enabled:</strong> Please enable Google as a sign-in provider in your <a href="https://console.firebase.google.com/u/0/project/paper-tracker-99293/authentication/providers" target="_blank" style="color: var(--brand-primary); text-decoration: underline;">Firebase Console &gt; Authentication &gt; Sign-in method</a>.`;
    } else if (error.code === 'auth/popup-blocked') {
        messageHtml = `<strong>Popup Blocked:</strong> Your browser prevented the Google Sign-In popup from opening. Please allow popups for this site and try again.`;
    } else {
        messageHtml = `<strong>Sign-in failed:</strong> ${error.message || 'An unexpected error occurred during Google Sign-In.'}`;
    }

    errorMsg.innerHTML = messageHtml;
    errorBox.style.display = 'block';
}

function setupEventListeners() {
    // Auth listeners
    const headerSignInBtn = document.getElementById('googleSignInHeaderBtn');
    if (headerSignInBtn) headerSignInBtn.addEventListener('click', handleGoogleSignIn);

    const heroSignInBtn = document.getElementById('googleSignInHeroBtn');
    if (heroSignInBtn) heroSignInBtn.addEventListener('click', handleGoogleSignIn);

    const signOutBtn = document.getElementById('signOutBtn');
    if (signOutBtn) signOutBtn.addEventListener('click', handleSignOut);

    document.getElementById('themeToggle').addEventListener('click', toggleTheme);

    document.getElementById('sortDeadlineBtn').addEventListener('click', sortCurrentPage);

    document.getElementById('archiveBtn').addEventListener('click', showArchiveModal);

    document.getElementById('addPaperBtn').addEventListener('click', addToCurrentPage);

    setupEntryModal();

    const paperModal = document.getElementById('paperModal');
    document.getElementById('cancelPaperModalBtn').addEventListener('click', () => paperModal.close());
    document.getElementById('paperModalForm').addEventListener('submit', (e) => {
        e.preventDefault();
        savePaperEdits();
    });

    const modal = document.getElementById('cardModal');
    modal.addEventListener('close', () => {
        editingCard.isNew = false;
    });
    document.getElementById('closeModalBtn').addEventListener('click', () => modal.close());
    document.getElementById('cancelModalBtn').addEventListener('click', () => modal.close());

    document.getElementById('modalForm').addEventListener('submit', (e) => {
        e.preventDefault();
        saveCardEdits();
    });

    document.getElementById('deleteCardBtn').addEventListener('click', () => {
        triggerDeleteConfirmation(editingCard.paperIndex, editingCard.sectionIndex);
    });

    document.getElementById('confirmCancelBtn').addEventListener('click', () => {
        document.getElementById('confirmDialog').close();
    });

    document.getElementById('confirmYesBtn').addEventListener('click', () => {
        if (confirmCallback) {
            try {
                confirmCallback();
            } catch (e) {
                console.error('Confirmation callback error:', e);
            }
        }
        document.getElementById('confirmDialog').close();
    });
}

function toggleTheme() {
    const body = document.body;
    if (body.classList.contains('dark-theme')) {
        body.classList.remove('dark-theme');
        body.classList.add('light-theme');
        state.theme = 'light';
    } else {
        body.classList.remove('light-theme');
        body.classList.add('dark-theme');
        state.theme = 'dark';
    }
    localStorage.setItem('paper_tracker_theme', state.theme);
}

function loadTheme() {
    const savedTheme = localStorage.getItem('paper_tracker_theme');
    if (savedTheme === 'light') {
        document.body.classList.remove('dark-theme');
        document.body.classList.add('light-theme');
        state.theme = 'light';
    }
}

function addToCurrentPage() {
    if (AREAS[state.page]) openGroupEditor(state.page, null);
    else addNewPaper();
}

function sortCurrentPage() {
    if (AREAS[state.page]) sortAreaByDeadline(state.page);
    else sortByDeadline();
}

function sortByDeadline() {
    const items = getItems();
    items.sort((a, b) => {
        if (!a.deadline_date && !b.deadline_date) return a.name.localeCompare(b.name);
        if (!a.deadline_date) return 1;
        if (!b.deadline_date) return -1;
        const cmp = a.deadline_date.localeCompare(b.deadline_date);
        if (cmp !== 0) return cmp;
        return a.name.localeCompare(b.name);
    });
    saveToLocalStorage();
    renderDashboard();
}
