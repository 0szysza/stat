export function createSortMenu(root, initialValue, onChange) {
  const trigger = root.querySelector("button");
  const label = trigger.querySelector("span");
  const menu = root.querySelector('[role="menu"]');
  const items = Array.from(menu.querySelectorAll("button"));
  let selected = items.find(item => item.dataset.sort === initialValue) || items[0];

  function syncSelection() {
    label.textContent = selected.textContent;
    trigger.setAttribute("aria-label", `Sort accounts: ${selected.textContent}`);
    for (const item of items) item.setAttribute("aria-checked", String(item === selected));
  }

  function close(restoreFocus = false) {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus();
  }

  function open(item = selected) {
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    item.focus();
  }

  trigger.addEventListener("click", () => menu.hidden ? open() : close(true));
  root.addEventListener("keydown", event => {
    if (event.key === "Escape" && !menu.hidden) {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.target === trigger && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      open(event.key === "ArrowDown" ? items[0] : items.at(-1));
      return;
    }
    if (menu.hidden || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = items.indexOf(event.target);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  });
  menu.addEventListener("click", event => {
    const item = event.target.closest("[data-sort]");
    if (!item) return;
    selected = item;
    syncSelection();
    close(true);
    onChange(selected.dataset.sort);
  });
  root.addEventListener("focusout", event => {
    if (!root.contains(event.relatedTarget)) close();
  });
  document.addEventListener("pointerdown", event => {
    if (!root.contains(event.target)) close();
  });

  syncSelection();
  return { get value() { return selected.dataset.sort; } };
}
