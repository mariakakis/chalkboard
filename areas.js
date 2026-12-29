/*
 * The Reviews, Projects, Courses, Events and Service pages.
 *
 * Every page is a row of groups (a batch, project, course, event or role), each
 * holding a list of items:
 *   group: { name, notes, items: [ ... ] }
 *   item:  { name, notes, deadline_date, done_date }
 *
 * Reviews differ: the deadline belongs to the batch, along with your role in it.
 *   group: { ..., role: 'reviewer' | 'meta', deadline_date, find_reviewers_date }
 *   item (meta-reviewer only): { ..., reviewers_found_date, reviews_in_date }
 */

const AREAS = {
    reviews: { group: 'Batch', item: 'Submission', empty: 'No reviews yet', hint: 'Add a batch for each conference or panel you are reviewing for.' },
    projects: { group: 'Project', item: 'Item', empty: 'No projects yet', hint: 'Add a project, then list what needs doing. Deadlines are optional.' },
    courses: { group: 'Course', item: 'Item', empty: 'No courses yet', hint: 'Add a course, then list what needs doing. Deadlines are optional.' },
    events: { group: 'Event', item: 'Item', empty: 'No events yet', hint: 'Add an event, then list what needs doing. Deadlines are optional.' },
    service: { group: 'Role', item: 'Item', empty: 'No service roles yet', hint: 'Add a role, then list what needs doing. Deadlines are optional.' }
};

// The three steps of a meta-review, and where each one's completion date is kept
const META_STEPS = [
    { label: 'Reviewers found', field: 'reviewers_found_date' },
    { label: 'Reviews in', field: 'reviews_in_date' },
    { label: 'Meta-review done', field: 'done_date' }
];

function isMeta(group) {
    return group.role === 'meta';
}

function allHave(group, field) {
    return group.items.length > 0 && group.items.every(item => item[field]);
}

// The deadlines a review batch works towards
function getBatchDeadlines(group) {
    const main = { label: isMeta(group) ? 'Write meta-reviews' : '', field: 'deadline_date', step: 'done_date' };
    const list = isMeta(group)
        ? [{ label: 'Find reviewers', field: 'find_reviewers_date', step: 'reviewers_found_date' }, main]
        : [main];
    return list.map(d => ({ ...d, date: group[d.field], done: allHave(group, d.step) }));
}

// Earliest deadline that still has work left, or null
function getNextDeadline(areaKey, group) {
    const dates = areaKey === 'reviews'
        ? getBatchDeadlines(group).filter(d => !d.done).map(d => d.date)
        : group.items.filter(item => !item.done_date).map(item => item.deadline_date);
    return dates.filter(Boolean).sort()[0] || null;
}

function compareDates(a, b) {
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    return a.localeCompare(b);
}

function sortAreaByDeadline(areaKey) {
    const groups = state[areaKey];
    groups.sort((a, b) =>
        compareDates(getNextDeadline(areaKey, a), getNextDeadline(areaKey, b)) || a.name.localeCompare(b.name));
    if (areaKey !== 'reviews') {
        groups.forEach(group => group.items.sort((a, b) => compareDates(a.deadline_date, b.deadline_date)));
    }
    saveAndRender();
}

function saveAndRender() {
    saveToLocalStorage();
    renderDashboard();
}

// ── Rendering ────────────────────────────────────────────────────

function renderArea(container, areaKey) {
    const area = AREAS[areaKey];
    if (state[areaKey].length === 0) {
        container.appendChild(createEmptyState(
            area.empty, area.hint, PAGES.find(p => p.key === areaKey).add, () => openGroupEditor(areaKey, null)));
        return;
    }
    state[areaKey].forEach((group, gIdx) => container.appendChild(createGroupColumn(areaKey, group, gIdx)));
}

function createGroupColumn(areaKey, group, gIdx) {
    const area = AREAS[areaKey];
    const column = createEl('section', 'board-column');
    const header = createEl('div', 'column-header');
    const top = createEl('div', 'column-header-top');

    const title = createEl('h3', '', group.name);
    title.title = group.name;
    enableInlineEdit(title, (name) => {
        group.name = name;
        saveAndRender();
    });

    const actions = createEl('div', 'column-header-actions');
    actions.appendChild(createIconButton('add-card-btn', ICONS.add, `Add ${area.item.toLowerCase()} to ${group.name}`,
        `add-${gIdx}`, () => openItemEditor(areaKey, gIdx, null)));
    actions.appendChild(createEditButton(group, `edit-${gIdx}`, () => openGroupEditor(areaKey, gIdx)));
    top.append(title, actions);
    header.appendChild(top);

    if (areaKey === 'reviews') {
        header.appendChild(createEl('span', `role-tag ${isMeta(group) ? 'role-meta' : ''}`, isMeta(group) ? 'Meta-reviewer' : 'Reviewer'));
        getBatchDeadlines(group).forEach(d => header.appendChild(createBatchDeadline(group, d)));
    } else {
        const next = getNextDeadline(areaKey, group);
        const text = next ? `Next: ${formatShortDate(next)}`
            : group.items.length === 0 ? 'Nothing added yet'
            : allHave(group, 'done_date') ? 'All done'
            : 'No deadlines';
        const line = createEl('div', 'column-subheader');
        line.appendChild(createEl('span', 'card-date', text));
        header.appendChild(line);
    }

    const cards = createEl('div', 'column-cards');
    group.items.forEach((item, iIdx) => cards.appendChild(createItemCard(areaKey, group, item, gIdx, iIdx)));
    column.append(header, cards);
    return column;
}

function createBatchDeadline(group, deadline) {
    const line = createEl('div', 'column-subheader batch-deadline');
    if (deadline.label) line.appendChild(createEl('span', 'batch-deadline-label', deadline.label));
    line.appendChild(createDateButton(deadline.date, 'Set a deadline', (val) => {
        group[deadline.field] = val;
    }));
    if (deadline.done) line.appendChild(createEl('span', 'deadline-indicator status-gray', 'All done'));
    else if (deadline.date) line.appendChild(createDeadlinePill(deadline.date));
    return line;
}

function createDeadlinePill(date) {
    const status = getPaperDeadlineStatus({ deadline_date: date });
    return createEl('span', `deadline-indicator ${status.class}`, status.text);
}

// A date that opens the date picker, with a choice to remove the deadline
function createDateButton(date, emptyText, onChange, prefix = '') {
    const btn = createEl('button', 'date-btn', date ? prefix + formatShortDate(date) : emptyText);
    btn.type = 'button';
    btn.title = 'Change deadline';
    btn.addEventListener('click', () => {
        showCustomDatePicker(btn, date || getTodayString(), (val) => {
            onChange(val);
            saveAndRender();
        }, 'No deadline');
    });
    return btn;
}

function createIconButton(className, icon, label, focusKey, onClick) {
    const btn = createEl('button', `card-action-btn ${className}`);
    btn.type = 'button';
    btn.innerHTML = icon;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.dataset.focusKey = focusKey;
    btn.addEventListener('click', onClick);
    return btn;
}

function createEditButton(entry, focusKey, onClick) {
    const btn = createIconButton('note-btn', ICONS.edit, `Edit ${entry.name}`, focusKey, onClick);
    if (entry.notes) {
        btn.title = entry.notes;
        btn.appendChild(createEl('span', 'note-badge-dot'));
    }
    return btn;
}

// A tick that stores today's date in the given field, or clears it
function createTick(item, field, label, focusKey) {
    const btn = createIconButton('tick-btn', ICONS.check, label, focusKey, () => {
        item[field] = item[field] ? null : getTodayString();
        saveAndRender();
    });
    btn.setAttribute('aria-pressed', String(Boolean(item[field])));
    return btn;
}

function createItemCard(areaKey, group, item, gIdx, iIdx) {
    const key = `${gIdx}-${iIdx}`;
    const card = createEl('div', `kanban-card item-card${item.done_date ? ' is-done' : ''}`);
    const text = createEl('div', 'card-text');
    const title = createEl('div', 'card-title', item.name);
    enableInlineEdit(title, (name) => {
        item.name = name;
        saveAndRender();
    });
    text.appendChild(title);
    const editBtn = createEditButton(item, `edit-${key}`, () => openItemEditor(areaKey, gIdx, iIdx));

    if (areaKey === 'reviews' && isMeta(group)) {
        card.classList.add('meta-card');
        const top = createEl('div', 'meta-card-top');
        top.append(text, editBtn);
        const steps = createEl('div', 'meta-steps');
        META_STEPS.forEach((step, sIdx) => {
            const cell = createEl('div', `meta-step${item[step.field] ? ' is-done' : ''}`);
            cell.append(createTick(item, step.field, `${step.label}: ${item.name}`, `tick-${key}-${sIdx}`), createEl('span', '', step.label));
            steps.appendChild(cell);
        });
        card.append(top, steps);
        return card;
    }

    const details = createEl('div', 'card-details');
    if (areaKey === 'reviews') {
        if (item.done_date) details.appendChild(createEl('span', 'card-date', `Done ${formatShortDate(item.done_date)}`));
    } else {
        if (item.deadline_date || !item.done_date) {
            details.appendChild(createDateButton(item.deadline_date, 'No deadline', (val) => {
                item.deadline_date = val;
            }, item.done_date ? 'Due ' : ''));
        }
        if (item.done_date) details.appendChild(createEl('span', 'deadline-indicator status-gray', `Done ${formatShortDate(item.done_date)}`));
        else if (item.deadline_date) details.appendChild(createDeadlinePill(item.deadline_date));
    }
    if (details.children.length) text.appendChild(details);

    const actions = createEl('div', 'card-actions');
    actions.append(createTick(item, 'done_date', `Done: ${item.name}`, `tick-${key}`), editBtn);
    card.append(text, actions);
    return card;
}

// ── Add / edit dialog ────────────────────────────────────────────

let entryDialog = null; // { onSave(values), onDelete }

function setupEntryModal() {
    const modal = document.getElementById('entryModal');
    document.getElementById('entryCancelBtn').addEventListener('click', () => modal.close());
    document.getElementById('entryDeleteBtn').addEventListener('click', () => {
        const { onDelete } = entryDialog;
        modal.close();
        onDelete();
    });
    document.getElementById('entryForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const values = {};
        new FormData(e.target).forEach((value, name) => { values[name] = value.trim() || null; });
        if (!values.name) {
            document.getElementById('entry-name').focus();
            return;
        }
        entryDialog.onSave(values);
        modal.close();
        saveAndRender();
    });
}

// fields: [{ name, label, type: 'text' | 'date' | 'notes' | 'role', value }]
function openEntryDialog(title, fields, onSave, onDelete) {
    entryDialog = { onSave, onDelete };
    document.getElementById('entryModalTitle').textContent = title;
    document.getElementById('entryDeleteBtn').style.display = onDelete ? '' : 'none';
    const body = document.getElementById('entryFields');
    body.innerHTML = '';
    fields.forEach(field => body.appendChild(createField(field)));
    document.getElementById('entryModal').showModal();
    document.getElementById('entry-name').focus();
}

function createField(field) {
    const wrap = createEl('div', 'form-group');
    wrap.dataset.field = field.name;
    const label = createEl('label', '', field.label);
    label.htmlFor = `entry-${field.name}`;
    const input = document.createElement(field.type === 'notes' ? 'textarea' : field.type === 'role' ? 'select' : 'input');
    if (field.type === 'role') {
        input.append(new Option('Reviewer: I write the reviews', 'reviewer'), new Option('Meta-reviewer: I find reviewers and write the meta-review', 'meta'));
    } else if (field.type === 'notes') {
        input.rows = 3;
    } else {
        input.type = field.type;
        input.autocomplete = 'off';
    }
    input.id = `entry-${field.name}`;
    input.name = field.name;
    input.required = field.name === 'name';
    input.value = field.value || '';
    wrap.append(label, input);
    return wrap;
}

function openGroupEditor(areaKey, gIdx) {
    const area = AREAS[areaKey];
    const isNew = gIdx === null;
    const group = isNew ? { name: '', notes: null, items: [] } : state[areaKey][gIdx];
    const fields = [{ name: 'name', label: `${area.group} name`, type: 'text', value: group.name }];
    if (areaKey === 'reviews') {
        fields.push(
            { name: 'role', label: 'Your role', type: 'role', value: group.role || 'reviewer' },
            { name: 'find_reviewers_date', label: 'Deadline to find reviewers', type: 'date', value: group.find_reviewers_date },
            { name: 'deadline_date', label: 'Deadline', type: 'date', value: group.deadline_date }
        );
    }
    fields.push({ name: 'notes', label: 'Notes', type: 'notes', value: group.notes });

    openEntryDialog(isNew ? `New ${area.group.toLowerCase()}` : `Edit ${group.name}`, fields, (values) => {
        Object.assign(group, values);
        if (isNew) state[areaKey].push(group);
    }, isNew ? null : () => {
        showConfirmation(`Delete ${area.group.toLowerCase()}?`,
            `Are you sure you want to delete "${group.name}" and everything in it? This cannot be undone.`,
            () => {
                state[areaKey] = state[areaKey].filter(g => g !== group);
                saveAndRender();
            });
    });

    if (areaKey === 'reviews') {
        // The reviewer-finding deadline only applies to meta-reviewers
        const role = document.getElementById('entry-role');
        const update = () => {
            const meta = role.value === 'meta';
            document.querySelector('[data-field="find_reviewers_date"]').style.display = meta ? '' : 'none';
            document.querySelector('[data-field="deadline_date"] label').textContent = meta ? 'Deadline for meta-reviews' : 'Deadline';
        };
        role.addEventListener('change', update);
        update();
    }
}

function openItemEditor(areaKey, gIdx, iIdx) {
    const area = AREAS[areaKey];
    const group = state[areaKey][gIdx];
    const isNew = iIdx === null;
    const item = isNew ? { name: '', notes: null, done_date: null } : group.items[iIdx];
    const fields = [{ name: 'name', label: `${area.item} name`, type: 'text', value: item.name }];
    if (areaKey !== 'reviews') {
        fields.push({ name: 'deadline_date', label: 'Deadline (optional)', type: 'date', value: item.deadline_date });
    }
    fields.push({ name: 'notes', label: 'Notes', type: 'notes', value: item.notes });

    openEntryDialog(isNew ? `New ${area.item.toLowerCase()} for ${group.name}` : `Edit ${item.name}`, fields, (values) => {
        Object.assign(item, values);
        if (isNew) group.items.push(item);
    }, isNew ? null : () => {
        showConfirmation(`Delete ${area.item.toLowerCase()}?`,
            `Are you sure you want to delete "${item.name}" from "${group.name}"?`,
            () => {
                group.items = group.items.filter(i => i !== item);
                saveAndRender();
            });
    });
}
