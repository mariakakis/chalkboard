/*
 * Assigning students to papers and projects, and showing that work on the
 * Students page. A paper or project keeps the names in its students list, so a
 * name does not need a box on the Students page.
 */

function isSameName(a, b) {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function isAssigned(entry, name) {
    return (entry.students || []).some(s => isSameName(s, name));
}

function uniqueNames(names) {
    return names.filter((name, i) => names.findIndex(n => isSameName(n, name)) === i);
}

// Everyone who can be picked: the Students page first, then names typed in earlier
function getKnownStudents() {
    return uniqueNames([
        ...state.students.map(s => s.name),
        ...[...state.papers, ...state.projects].flatMap(entry => entry.students || [])
    ]);
}

// A student's papers and projects, as { name, date, prefix, empty, href }
function getAssignedWork(name) {
    const find = (key, describe) => state[key]
        .map((entry, i) => ({ entry, href: `#${key}/${i}` }))
        .filter(({ entry }) => isAssigned(entry, name))
        .map(({ entry, href }) => ({ name: entry.name, href, ...describe(entry) }));
    return {
        papers: find('papers', paper => ({ date: paper.deadline_date, prefix: '', empty: 'No deadline' })),
        projects: find('projects', project => ({
            date: getNextDeadline('projects', project),
            prefix: 'Next: ',
            empty: allHave(project, 'done_date') ? 'All done' : 'No deadlines'
        }))
    };
}

// Keeps a student's papers and projects with them when their name changes
function renameStudent(from, to) {
    [...state.papers, ...state.archivedPapers, ...state.projects].filter(entry => isAssigned(entry, from)).forEach(entry => {
        entry.students = uniqueNames(entry.students.map(s => (isSameName(s, from) ? to : s)));
    });
}

// ── On the pages ─────────────────────────────────────────────────

// The names under a paper or project title, or null if nobody is assigned
function createStudentChips(entry) {
    if (!entry.students || !entry.students.length) return null;
    const list = createEl('div', 'student-chips');
    entry.students.forEach(name => list.appendChild(createEl('span', 'student-chip', name)));
    return list;
}

function createAssignedCard(work) {
    const card = createEl('a', 'kanban-card item-card assigned-card');
    card.href = work.href;
    card.draggable = false;
    const text = createEl('div', 'card-text');
    const details = createEl('div', 'card-details');
    details.appendChild(createEl('span', 'card-date', work.date ? work.prefix + formatShortDate(work.date) : work.empty));
    if (work.date) details.appendChild(createDeadlinePill(work.date));
    text.append(createEl('div', 'card-title', work.name), details);
    const arrow = createEl('span', 'assigned-card-arrow', '›');
    arrow.setAttribute('aria-hidden', 'true');
    card.append(text, arrow);
    return card;
}

// Fills a student's box with their papers, projects and tasks
function renderStudentCards(cards, student, taskCards) {
    const { papers, projects } = getAssignedWork(student.name);
    const sections = [['Papers', papers.map(createAssignedCard)], ['Projects', projects.map(createAssignedCard)], ['Tasks', taskCards]];
    sections.filter(([, list]) => list.length).forEach(([title, list]) => {
        cards.append(createEl('h4', 'card-section-title', title), ...list);
    });
    if (!cards.children.length) cards.appendChild(createEl('p', 'card-date', 'Nothing added yet'));
}

// ── In the add / edit dialog ─────────────────────────────────────

// Pick any number of students. The names are in a hidden input, as JSON.
function createStudentsField(id, name, value) {
    let picked = [...(value || [])];
    const options = uniqueNames([...getKnownStudents(), ...picked]);

    const wrap = createEl('div', 'students-field');
    const input = createEl('input');
    input.type = 'hidden';
    input.name = name;

    const control = createEl('div', 'students-control');
    const toggle = createEl('button', 'students-toggle');
    toggle.type = 'button';
    toggle.id = id;
    const menu = createEl('div', 'students-menu');
    menu.id = `${id}-menu`;
    menu.hidden = true;
    toggle.setAttribute('aria-controls', menu.id);
    const list = createEl('div', 'students-options');

    const other = createEl('div', 'students-other');
    const otherInput = createEl('input');
    otherInput.type = 'text';
    otherInput.autocomplete = 'off';
    otherInput.placeholder = 'Someone else: type a name';
    otherInput.setAttribute('aria-label', 'Name of someone else');
    const otherBtn = createEl('button', 'modal-btn secondary', 'Add');
    otherBtn.type = 'button';
    other.append(otherInput, otherBtn);

    // The picked names plus whatever is still typed in the box
    const getNames = () => {
        const typed = otherInput.value.trim();
        const known = options.find(o => isSameName(o, typed));
        return typed ? uniqueNames([...picked, known || typed]) : picked;
    };
    const updateValue = () => { input.value = JSON.stringify(getNames()); };

    const render = () => {
        updateValue();
        control.replaceChildren(...picked.map(student => {
            const chip = createEl('button', 'student-chip', `${student} ×`);
            chip.type = 'button';
            chip.setAttribute('aria-label', `Remove ${student}`);
            chip.addEventListener('click', () => {
                picked = picked.filter(s => s !== student);
                render();
                toggle.focus();
            });
            return chip;
        }), toggle);
        toggle.textContent = picked.length ? '' : 'Choose students';
        toggle.setAttribute('aria-label', 'Choose students');

        list.replaceChildren(...options.map(student => {
            const row = createEl('label', 'students-option');
            const box = createEl('input');
            box.type = 'checkbox';
            box.checked = picked.some(s => isSameName(s, student));
            box.addEventListener('change', () => {
                picked = box.checked ? [...picked, student] : picked.filter(s => !isSameName(s, student));
                const index = options.indexOf(student);
                render();
                list.querySelectorAll('input')[index].focus();
            });
            row.append(box, createEl('span', '', student));
            if (!state.students.some(s => isSameName(s.name, student))) {
                row.appendChild(createEl('span', 'students-option-note', 'not on Students page'));
            }
            return row;
        }));
    };

    const setOpen = (open) => {
        menu.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
    };
    const addTyped = () => {
        picked = getNames();
        picked.forEach(s => { if (!options.some(o => isSameName(o, s))) options.push(s); });
        otherInput.value = '';
        render();
        otherInput.focus();
    };

    toggle.addEventListener('click', () => setOpen(menu.hidden));
    otherInput.addEventListener('input', updateValue);
    otherInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !otherInput.value.trim()) return;
        e.preventDefault(); // add the name instead of saving the form
        addTyped();
    });
    otherBtn.addEventListener('click', addTyped);
    wrap.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || menu.hidden) return;
        // Close only the list, not the dialog
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        toggle.focus();
    });

    setOpen(false);
    render();
    menu.append(list, other);
    wrap.append(control, menu, input);
    return wrap;
}
