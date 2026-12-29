let pickerOverlay = null;

// Pass clearLabel to offer a button that removes the date (onSelect receives null)
function showCustomDatePicker(anchor, currentDate, onSelect, clearLabel) {
    dismissDatePicker();

    const container = anchor.closest('dialog') || document.body;

    const overlay = document.createElement('div');
    overlay.className = 'date-picker-overlay';

    const popup = document.createElement('div');
    popup.className = 'date-picker-popup';

    let year = currentDate ? parseInt(currentDate.split('-')[0]) : new Date().getFullYear();
    let month = currentDate ? parseInt(currentDate.split('-')[1]) - 1 : new Date().getMonth();

    function renderPicker() {
        popup.innerHTML = '';
        const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDay = new Date(year, month, 1).getDay();

        const header = document.createElement('div');
        header.className = 'dp-header';

        const prev = document.createElement('button');
        prev.type = 'button';
        prev.className = 'dp-nav-btn';
        prev.innerHTML = '\u25C0';
        prev.addEventListener('click', (e) => { e.stopPropagation(); month--; if (month < 0) { month = 11; year--; } renderPicker(); });

        const title = document.createElement('span');
        title.className = 'dp-title';
        title.textContent = monthNames[month] + ' ' + year;

        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'dp-nav-btn';
        next.innerHTML = '\u25B6';
        next.addEventListener('click', (e) => { e.stopPropagation(); month++; if (month > 11) { month = 0; year++; } renderPicker(); });

        header.appendChild(prev);
        header.appendChild(title);
        header.appendChild(next);
        popup.appendChild(header);

        const dayHeaders = document.createElement('div');
        dayHeaders.className = 'dp-days-row dp-header-row';
        ['S','M','T','W','T','F','S'].forEach(d => {
            const el = document.createElement('span');
            el.className = 'dp-day-header';
            el.textContent = d;
            dayHeaders.appendChild(el);
        });
        popup.appendChild(dayHeaders);

        const grid = document.createElement('div');
        grid.className = 'dp-days-row dp-days-grid';

        for (let i = 0; i < firstDay; i++) {
            grid.appendChild(document.createElement('span'));
        }

        const todayStr = getTodayString();
        for (let day = 1; day <= daysInMonth; day++) {
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const el = document.createElement('span');
            el.className = 'dp-day';
            if (dateStr === todayStr) el.classList.add('dp-today');
            if (dateStr === currentDate) el.classList.add('dp-selected');
            el.textContent = day;
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                onSelect(dateStr);
                dismissDatePicker();
            });
            grid.appendChild(el);
        }

        popup.appendChild(grid);

        const todayBtn = document.createElement('button');
        todayBtn.type = 'button';
        todayBtn.className = 'dp-today-btn';
        todayBtn.textContent = 'Today';
        todayBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            onSelect(todayStr);
            dismissDatePicker();
        });
        popup.appendChild(todayBtn);

        if (clearLabel) {
            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.className = 'dp-today-btn';
            clearBtn.textContent = clearLabel;
            clearBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                onSelect(null);
                dismissDatePicker();
            });
            popup.appendChild(clearBtn);
        }
    }

    renderPicker();
    overlay.appendChild(popup);
    container.appendChild(overlay);

    const rect = anchor.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    let left = rect.left;
    let top = rect.bottom + 4;
    if (left + popupRect.width > window.innerWidth - 8) left = window.innerWidth - popupRect.width - 8;
    if (top + popupRect.height > window.innerHeight - 8) top = rect.top - popupRect.height - 4;
    popup.style.left = left + 'px';
    popup.style.top = top + 'px';

    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) dismissDatePicker();
    });
    overlay.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') dismissDatePicker();
    });

    pickerOverlay = overlay;
}

function dismissDatePicker() {
    if (pickerOverlay) {
        pickerOverlay.remove();
        pickerOverlay = null;
    }
}
