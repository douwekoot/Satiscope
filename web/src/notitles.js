// Ant Design's Segmented, Menu and Select put a native title on every text item, so Windows shows a second
// copy of the button's own name. Drop such a title as the pointer arrives. A title stays when it says more
// than the visible text, or when that text is cut off.
const PRESSABLE = 'button, [role="button"], [role="menuitem"], [role="tab"], .ant-segmented-item, .ant-menu-item, .ant-select-item-option';
const plain = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const cut = (el) => [el, ...el.querySelectorAll('*')].some((n) => n.clientWidth > 0 && n.scrollWidth > n.clientWidth);

document.addEventListener('mouseover', (e) => {
    for (let el = e.target.closest?.('[title]'); el; el = el.parentElement?.closest('[title]')) {
        if (el.closest(PRESSABLE) && plain(el.title) === plain(el.textContent) && !cut(el)) el.removeAttribute('title');
    }
}, true);
