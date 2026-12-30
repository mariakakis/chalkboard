/*
 * Keeping every open copy of the site in step.
 *
 * Changes made elsewhere arrive while the site is open (see listenForChanges).
 * If the same list was also changed here, the two versions are combined instead
 * of one replacing the other.
 */

// JSON with fields in a fixed order, since Firestore does not keep ours
function toJson(value) {
    return JSON.stringify(value, (key, v) => v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
        : v);
}

function isSame(a, b) {
    return toJson(a ?? null) === toJson(b ?? null);
}

// ── Combining two versions ───────────────────────────────────────

// Entries have no ids, so they are matched by name; repeats of a name are numbered
function indexByName(list) {
    const counts = {};
    return new Map(list.map(entry => {
        const name = typeof entry === 'string' ? entry : entry.name || '';
        counts[name] = (counts[name] || 0) + 1;
        return [`${counts[name]}:${name}`, entry];
    }));
}

// A box that was only renamed still has the same contents, so list it under its old name
function followRenames(base, side) {
    const contents = ({ name, ...rest }) => toJson(rest);
    const gone = [...base].filter(([id, entry]) => !side.has(id) && (entry.items || entry.sections || []).length);
    return new Map([...side].map(([id, entry]) => {
        const i = base.has(id) ? -1 : gone.findIndex(([, was]) => contents(was) === contents(entry));
        return [i < 0 ? id : gone.splice(i, 1)[0][0], entry];
    }));
}

// base is the version both sides started from. Whatever only one side changed is
// taken from that side; if both changed the same detail, the change made here wins.
function mergeLists(base, here, there) {
    if (isSame(there, base)) return here;
    if (isSame(here, base)) return there;

    const b = indexByName(base);
    const [h, t] = [here, there].map(side => followRenames(b, indexByName(side)));
    const shared = (map) => [...map.keys()].filter(id => b.has(id) && h.has(id) && t.has(id));
    const movedHere = !isSame(shared(h), shared(b));
    const ids = new Set(movedHere ? [...h.keys(), ...t.keys()] : [...t.keys(), ...h.keys()]);

    return [...ids].map(id => {
        const [was, mine, theirs] = [b.get(id), h.get(id), t.get(id)];
        if (isSame(theirs, was)) return mine;
        if (isSame(mine, was)) return theirs;
        // Deleted on one side but changed on the other: keep it
        if (!mine || !theirs) return mine || theirs;
        return mergeEntries(was || {}, mine, theirs);
    }).filter(Boolean);
}

function mergeEntries(base, here, there) {
    const merged = {};
    new Set([...Object.keys(there), ...Object.keys(here)]).forEach(field => {
        const [was, mine, theirs] = [base[field], here[field], there[field]];
        if (Array.isArray(mine) && Array.isArray(theirs)) merged[field] = mergeLists(was || [], mine, theirs);
        else merged[field] = isSame(mine, was) ? theirs : mine;
    });
    return merged;
}

// ── Taking in changes from the cloud ─────────────────────────────

let arrivedDocs = {};     // content from the cloud that is not on screen yet
let arrivedTimer = null;

// Dialogs and drags refer to the entries on screen, so nothing is swapped under them
function isEditing() {
    return Boolean(columnDrag) || Boolean(document.querySelector(
        'dialog[open], .note-editor-overlay, .date-picker-popup, .inline-edit-input, .kanban-card.dragging'));
}

// docs[key] is the list now in the cloud, or null if that document does not exist
function receiveCloudDocs(docs) {
    if (!state.loaded) return;
    Object.assign(arrivedDocs, docs);
    clearTimeout(arrivedTimer);
    if (isEditing()) {
        arrivedTimer = setTimeout(() => receiveCloudDocs({}), 500);
        return;
    }
    const arrived = arrivedDocs;
    arrivedDocs = {};

    let redraw = false;
    Object.entries(arrived).forEach(([key, items]) => {
        const wasUnread = blockedDocs.has(key) || staleDocs.has(key);
        blockedDocs.delete(key);
        staleDocs.delete(key);
        if (items === null) {
            if (wasUnread) delete syncedJson[key]; // never stored, so upload what is here
        } else {
            const cloud = toJson(items);
            const here = toJson(state[key]);
            if (cloud !== syncedJson[key] && cloud !== here) {
                state[key] = hasUnsavedChanges(key)
                    ? mergeLists(JSON.parse(syncedJson[key] ?? '[]'), state[key], items)
                    : items;
                redraw = true;
            }
            syncedJson[key] = cloud;
        }
        if (hasUnsavedChanges(key)) scheduleSave();
    });

    writeLocalCache(state.currentUser.uid);
    updateSyncNotice();
    if (redraw) renderDashboard();
}
