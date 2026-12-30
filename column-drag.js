/*
 * Reordering the boxes on a page by dragging their headers with a mouse,
 * trackpad or pen. Used by every page except the overview.
 */

const DRAG_THRESHOLD = 5;     // pixels to move before a press counts as a drag
const DRAG_SCROLL_EDGE = 60;  // distance from the side at which the page scrolls
const DRAG_SCROLL_STEP = 10;

let columnDrag = null;

function getPageList() {
    return AREAS[state.page] ? state[state.page] : getItems();
}

function setPageList(list) {
    if (AREAS[state.page]) state[state.page] = list;
    else setItems(list);
}

function makeColumnDraggable(column, header, index) {
    column.dataset.index = index;
    header.addEventListener('pointerdown', (e) => {
        // Touch is left alone so that swiping still scrolls the page
        if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest('button, input, a')) return;
        columnDrag = {
            column,
            container: column.parentNode,
            grabX: e.clientX - column.getBoundingClientRect().left,
            startX: e.clientX,
            startY: e.clientY,
            x: e.clientX,
            active: false
        };
        window.addEventListener('pointermove', onColumnDragMove);
        window.addEventListener('pointerup', onColumnDragEnd);
        window.addEventListener('pointercancel', cancelColumnDrag);
        window.addEventListener('keydown', onColumnDragKey, true);
    });
}

function onColumnDragMove(e) {
    const drag = columnDrag;
    if (e.buttons === 0) { // released outside the window
        onColumnDragEnd();
        return;
    }
    drag.x = e.clientX;
    if (!drag.active) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
        drag.active = true;
        drag.column.classList.add('dragging');
        document.body.classList.add('is-dragging-column');
        drag.frame = requestAnimationFrame(scrollWhileDragging);
    }
    updateColumnDrag();
}

function onColumnDragKey(e) {
    if (e.key !== 'Escape' || !columnDrag.active) return;
    e.preventDefault();
    e.stopPropagation();
    cancelColumnDrag();
}

// Keeps scrolling while the pointer rests near either side
function scrollWhileDragging() {
    if (!columnDrag) return;
    const { container, x } = columnDrag;
    const bounds = container.getBoundingClientRect();
    const before = container.scrollLeft;
    if (x > bounds.right - DRAG_SCROLL_EDGE) container.scrollLeft += DRAG_SCROLL_STEP;
    else if (x < bounds.left + DRAG_SCROLL_EDGE) container.scrollLeft -= DRAG_SCROLL_STEP;
    if (container.scrollLeft !== before) updateColumnDrag();
    columnDrag.frame = requestAnimationFrame(scrollWhileDragging);
}

// Move the box with the pointer and slide the others out of its way
function updateColumnDrag() {
    const { column, container, grabX, x } = columnDrag;
    if (!column.isConnected) { // the page was redrawn during the drag
        cancelColumnDrag();
        return;
    }
    const columns = [...container.querySelectorAll('.board-column')];
    const others = columns.filter(c => c !== column);
    // offsetLeft ignores the sliding animation, so the target stays steady
    const origin = columns[0].offsetLeft;
    const contentX = x - container.getBoundingClientRect().left + container.scrollLeft;
    const center = contentX - grabX + column.offsetWidth / 2;

    const width = column.offsetWidth;
    const position = columns.indexOf(column);
    const slot = columns.length > 1 ? columns[1].offsetLeft - origin : width;
    const target = Math.max(0, Math.min(columns.length - 1, Math.round((center - width / 2) / slot)));

    if (target !== position) {
        const from = others.map(c => c.offsetLeft);
        container.insertBefore(column, others[target] || null);
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            others.forEach((c, i) => {
                const distance = from[i] - c.offsetLeft;
                if (distance) c.animate([{ transform: `translateX(${distance}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
            });
        }
    }
    column.style.transform = `translateX(${contentX - grabX - (column.offsetLeft - origin)}px)`;
}

function stopColumnDrag() {
    const drag = columnDrag;
    columnDrag = null;
    cancelAnimationFrame(drag.frame);
    window.removeEventListener('pointermove', onColumnDragMove);
    window.removeEventListener('pointerup', onColumnDragEnd);
    window.removeEventListener('pointercancel', cancelColumnDrag);
    window.removeEventListener('keydown', onColumnDragKey, true);
    document.body.classList.remove('is-dragging-column');
    return drag;
}

function cancelColumnDrag() {
    if (stopColumnDrag().active) renderDashboard(); // puts the boxes back
}

function onColumnDragEnd() {
    const { active, column, container } = stopColumnDrag();
    if (!active) return;
    if (column.isConnected) {
        const list = getPageList();
        const order = [...container.querySelectorAll('.board-column')].map(c => Number(c.dataset.index));
        if (order.some((from, to) => from !== to)) {
            setPageList(order.map(i => list[i]));
            saveToLocalStorage();
        }
    }
    renderDashboard();
}
