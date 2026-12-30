/*
 * The one date picker used across the site.
 *
 * createDateButton: a date shown as text that opens the picker (boards)
 * createDateField:  a form field that opens the picker (dialogs)
 */

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_NAMES = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

let openPicker = null; // { overlay, anchor }

// currentDate is YYYY-MM-DD or null; onSelect receives the same
function showDatePicker(anchor, currentDate, onSelect) {
    dismissDatePicker();

    const today = getTodayString();
    let focused = new Date((currentDate || today) + 'T00:00:00');

    const overlay = createEl('div', 'date-picker-overlay');
    const popup = createEl('div', 'date-picker-popup');
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'Choose a date');
    overlay.appendChild(popup);

    const choose = (value) => {
        dismissDatePicker();
        onSelect(value);
    };

    const button = (className, text, label, onClick) => {
        const btn = createEl('button', className, text);
        btn.type = 'button';
        if (label) btn.setAttribute('aria-label', label);
        btn.addEventListener('click', onClick);
        return btn;
    };

    // Same day in another month, or that month's last day if it is shorter
    const changeMonth = (delta) => {
        const lastDay = new Date(focused.getFullYear(), focused.getMonth() + delta + 1, 0).getDate();
        focused = new Date(focused.getFullYear(), focused.getMonth() + delta, Math.min(focused.getDate(), lastDay));
        render();
    };

    function render() {
        const year = focused.getFullYear();
        const month = focused.getMonth();

        const header = createEl('div', 'dp-header');
        const prev = button('dp-nav-btn', '\u25C0', 'Previous month', () => {
            changeMonth(-1);
            popup.querySelector('.dp-nav-btn').focus();
        });
        const next = button('dp-nav-btn', '\u25B6', 'Next month', () => {
            changeMonth(1);
            popup.querySelectorAll('.dp-nav-btn')[1].focus();
        });
        header.append(prev, createEl('span', 'dp-title', `${MONTH_NAMES[month]} ${year}`), next);

        const weekdays = createEl('div', 'dp-days-row');
        WEEKDAY_NAMES.forEach(d => weekdays.appendChild(createEl('span', 'dp-day-header', d)));

        const grid = createEl('div', 'dp-days-row dp-days-grid');
        const blanks = new Date(year, month, 1).getDay();
        for (let i = 0; i < blanks; i++) grid.appendChild(createEl('span'));
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        for (let day = 1; day <= daysInMonth; day++) {
            const date = new Date(year, month, day);
            const value = toDateString(date);
            const label = date.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
            const el = button('dp-day', String(day), label, () => choose(value));
            el.tabIndex = day === focused.getDate() ? 0 : -1;
            if (value === today) el.classList.add('dp-today');
            if (value === currentDate) {
                el.classList.add('dp-selected');
                el.setAttribute('aria-current', 'date');
            }
            grid.appendChild(el);
        }

        const footer = createEl('div', 'dp-footer');
        const clear = button('dp-footer-btn', 'Clear', 'Remove the date', () => choose(null));
        clear.disabled = !currentDate;
        footer.append(clear, button('dp-footer-btn', 'Today', '', () => choose(today)));

        popup.replaceChildren(header, weekdays, grid, footer);
    }

    const focusDay = () => popup.querySelector('.dp-day[tabindex="0"]').focus();

    overlay.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.target === overlay) dismissDatePicker();
    });
    overlay.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            // Close only the picker, not a dialog behind it
            e.preventDefault();
            e.stopPropagation();
            dismissDatePicker();
            return;
        }
        if (e.key === 'Tab') {
            // Keep the focus inside the picker
            const stops = [...popup.querySelectorAll('button:not(:disabled)')].filter(b => b.tabIndex === 0);
            const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
            if (document.activeElement === edge) {
                e.preventDefault();
                (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
            }
            return;
        }
        if (!e.target.classList.contains('dp-day')) return;
        const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (days) {
            focused = new Date(focused.getFullYear(), focused.getMonth(), focused.getDate() + days);
            render();
        } else if (e.key === 'PageUp' || e.key === 'PageDown') {
            changeMonth(e.key === 'PageUp' ? -1 : 1);
        } else {
            return;
        }
        e.preventDefault();
        focusDay();
    });

    render();
    // Inside an open dialog the picker has to live in the dialog to appear above it
    (anchor.closest('dialog') || document.body).appendChild(overlay);
    openPicker = { overlay, anchor };

    const rect = anchor.getBoundingClientRect();
    const size = popup.getBoundingClientRect();
    const below = rect.bottom + 4;
    const top = below + size.height > window.innerHeight - 8 ? rect.top - size.height - 4 : below;
    popup.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - size.width - 8)) + 'px';
    popup.style.top = Math.max(8, Math.min(top, window.innerHeight - size.height - 8)) + 'px';
    focusDay();
}

function dismissDatePicker() {
    if (!openPicker) return;
    const { overlay, anchor } = openPicker;
    openPicker = null;
    overlay.remove();
    if (anchor.isConnected) anchor.focus({ preventScroll: true });
}

// A date on a board. onChange stores the new value; the page is then saved and redrawn.
function createDateButton(date, emptyText, onChange, { prefix = '', title = 'Change deadline', focusKey } = {}) {
    const btn = createEl('button', 'date-btn', date ? prefix + formatShortDate(date) : emptyText);
    btn.type = 'button';
    btn.title = title;
    if (focusKey) btn.dataset.focusKey = focusKey;
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        showDatePicker(btn, date, (value) => {
            onChange(value);
            saveToLocalStorage();
            renderDashboard();
        });
    });
    return btn;
}

// A date in a form. The value is in a hidden input with the given name.
function createDateField(id, name, value) {
    const wrap = createEl('div', 'date-field');
    const input = createEl('input');
    input.type = 'hidden';
    input.id = `${id}-value`;
    input.name = name;

    const btn = createEl('button', 'date-field-btn');
    btn.type = 'button';
    btn.id = id;
    const text = createEl('span');
    const icon = createEl('span', 'date-field-icon');
    icon.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18"></path></svg>';
    btn.append(text, icon);

    const setValue = (date) => {
        input.value = date || '';
        text.textContent = date ? formatDisplayDate(date) : 'No deadline';
        btn.classList.toggle('is-empty', !date);
        btn.setAttribute('aria-label', `${text.textContent}, choose a date`);
    };
    setValue(value);
    btn.addEventListener('click', () => showDatePicker(btn, input.value || null, setValue));

    wrap.append(btn, input);
    return wrap;
}
