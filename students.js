/*
 * Assigning students to papers and projects, and showing that work on the
 * Students page. A paper or project keeps the names in its students list, so a
 * name does not need a box on the Students page. A student's photo is kept with
 * them as a small JPEG data URL.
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

// A round photo, or initials for anyone without one
function createStudentIcon(name) {
    const student = state.students.find(s => isSameName(s.name, name));
    let icon;
    if (student && student.photo) {
        icon = createEl('img', 'student-icon');
        icon.src = student.photo;
        icon.alt = name;
        icon.draggable = false;
    } else {
        const words = name.trim().split(/\s+/);
        const letters = [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])].map(w => [...w][0] || '');
        icon = createEl('span', 'student-icon', letters.join('').toUpperCase());
        icon.setAttribute('role', 'img');
        icon.setAttribute('aria-label', name);
    }
    icon.title = name;
    return icon;
}

// The icons under a paper or project title, or null if nobody is assigned
function createStudentIcons(entry) {
    if (!entry.students || !entry.students.length) return null;
    const list = createEl('div', 'student-icons');
    entry.students.forEach(name => list.appendChild(createStudentIcon(name)));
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
    if (!cards.children.length) cards.appendChild(createEl('p', 'card-date', student.items.length ? 'All done' : 'Nothing added yet'));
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

const PHOTO_SIZE = 128; // pixels, enough to stay sharp as an icon

// Crop to a square and shrink, so the photo is a few KB and can be saved with the student
async function shrinkPhoto(file) {
    const image = await createImageBitmap(file);
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PHOTO_SIZE;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    context.imageSmoothingQuality = 'high';
    // Faces sit above the middle of a tall photo
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 4, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
    image.close();
    return canvas.toDataURL('image/jpeg', 0.85);
}

// Choose or remove a photo. It is in a hidden input with the given name.
function createPhotoField(id, name, value) {
    const wrap = createEl('div', 'photo-field');
    const input = createEl('input');
    input.type = 'hidden';
    input.name = name;
    const file = createEl('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    const preview = createEl('img', 'student-icon');
    preview.alt = 'Current photo';
    const choose = createEl('button', 'modal-btn secondary');
    choose.type = 'button';
    choose.id = id;
    const remove = createEl('button', 'modal-btn secondary', 'Remove');
    remove.type = 'button';
    const error = createEl('p', 'photo-error');
    error.setAttribute('role', 'alert');

    const setValue = (photo) => {
        input.value = photo || '';
        preview.hidden = remove.hidden = !photo;
        if (photo) preview.src = photo;
        choose.textContent = photo ? 'Change photo' : 'Choose photo';
        error.textContent = '';
    };
    setValue(value);

    choose.addEventListener('click', () => file.click());
    remove.addEventListener('click', () => {
        setValue(null);
        choose.focus();
    });
    file.addEventListener('change', async () => {
        const [picked] = file.files;
        file.value = ''; // so the same file can be chosen again
        if (!picked) return;
        try {
            setValue(await shrinkPhoto(picked));
        } catch (e) {
            console.error('Could not read the photo:', e);
            error.textContent = 'This photo could not be opened. Try a JPEG or PNG.';
        }
    });

    wrap.append(preview, choose, remove, file, input, error);
    return wrap;
}
