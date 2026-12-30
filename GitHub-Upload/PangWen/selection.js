(() => {
  "use strict";
  const { modes, layer, icon } = Pangwen;
  const excluded = 'input,textarea,[contenteditable]:not([contenteditable="false"]),[role="textbox"],nav,aside,header,[data-pangwen]';
  let floating, notice, timer, dragging = false, opening = false;

  function selection() {
    const selected = window.getSelection();
    if (!selected?.rangeCount || selected.isCollapsed) return null;
    const range = selected.getRangeAt(0);
    for (const node of [range.startContainer, range.endContainer]) {
      const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
      if (!el || el.closest(excluded) || !el.closest("main,article,[role=main],[data-message-author-role]")) return null;
    }
    const text = selected.toString().trim();
    if (!text) return null;
    return { text, range };
  }

  function dismiss() {
    clearTimeout(timer);
    floating?.host.remove();
    floating = null;
  }

  function notify(text) {
    notice?.remove();
    const { host, panel } = layer("notice", `
      section { bottom:24px; left:50%; transform:translateX(-50%); max-width:90vw; padding:10px 16px; }
    `);
    notice = host;
    panel.setAttribute("role", "status");
    panel.textContent = text;
    setTimeout(() => host.remove(), 4000);
  }

  async function open(text, mode = "explain") {
    if (opening) return;
    opening = true;
    dismiss();
    try {
      const result = await chrome.runtime.sendMessage({ type: "open", text, mode });
      if (!result?.ok) notify(result?.error || "小窗打开失败，请重试。");
    } catch {
      notify("旁问需要重新连接，请刷新此页后重试。");
    } finally {
      opening = false;
    }
  }

  function show() {
    if (dragging || opening || !chrome.runtime?.id) return;
    const selected = selection();
    if (!selected) return dismiss();
    const { text, range } = selected;
    const rects = Array.from(range.getClientRects()).filter(r => r.width && r.height && r.bottom > 0 && r.top < innerHeight);
    const anchor = rects.at(-1);
    if (!anchor) return dismiss();
    dismiss();
    const { host, panel } = layer("selection", `
      section { border:none; background:none; box-shadow:none; width:max-content; }
      .bar { display:flex; align-items:center; padding:3px; border-radius:13px; background:#103d35;
        color:#fff; box-shadow:0 4px 16px #001f2b30,0 1px 3px #002a2233; }
      .bar button { height:31px; padding:0 10px; font-size:13px; font-weight:600; }
      .bar button:hover, .bar [aria-expanded=true] { background:#ffffff1f; }
      .bar button:first-child svg { color:#9df1d1; }
      .bar button:last-child { padding:0 7px; }
      .bar::after { content:""; height:15px; width:1px; background:#ffffff3d; order:1; }
      .bar button:last-child { order:2; }
      .choices { position:absolute; min-width:146px; top:calc(100% + 5px); right:0;
        background:#fff; padding:5px; border-radius:13px; box-shadow:0 6px 28px #102a2424;
        border:1px solid #dfe7e3; max-height:calc(100vh - 68px); overflow:auto; }
      .choices button { width:100%; height:36px; font-size:13px; justify-content:flex-start; gap:10px; padding:0 10px; }
      .choices svg { color:#258070; }
      @media(prefers-color-scheme:dark){
        .bar { outline:1px solid #477067; }
        .choices { background:#212b2a; border-color:#43504e; }
        .choices svg { color:#9df1d1; }
      }
    `);
    floating = { host, panel };
    panel.setAttribute("aria-label", "旁问");
    const bar = document.createElement("div");
    bar.className = "bar";
    const explain = document.createElement("button");
    explain.title = "在独立的 ChatGPT 小窗准备问题，由你确认发送";
    explain.append(icon("open", 15), "小窗解释");
    explain.onclick = () => open(text);
    const more = document.createElement("button");
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-label", "更多问法");
    more.append(icon("down", 15));
    const choices = document.createElement("div");
    choices.className = "choices";
    choices.hidden = true;
    for (const [mode, item] of Object.entries(modes)) {
      if (mode === "explain") continue;
      const button = document.createElement("button");
      button.append(icon(item.icon, 16), item.label);
      button.onclick = () => open(text, mode);
      choices.append(button);
    }
    bar.append(explain, more);
    panel.append(bar, choices);
    panel.onmousedown = e => e.preventDefault(); // Keep the source selection intact.
    const left = Math.max(10, Math.min(anchor.right - panel.offsetWidth / 2, innerWidth - panel.offsetWidth - 10));
    const below = anchor.bottom + 9;
    const top = below + panel.offsetHeight < innerHeight - 10 ? below :
      Math.max(8, rects[0].top - panel.offsetHeight - 10);
    panel.style.left = left + "px";
    panel.style.top = top + "px";
    more.onclick = () => {
      choices.hidden = !choices.hidden;
      more.setAttribute("aria-expanded", String(!choices.hidden));
      choices.style.right = left + panel.offsetWidth < 156 ? "auto" : "0";
      choices.style.left = left + panel.offsetWidth < 156 ? "0" : "auto";
      const up = top + panel.offsetHeight + choices.offsetHeight + 16 > innerHeight && top > choices.offsetHeight + 12;
      choices.style.top = up ? "auto" : "calc(100% + 5px)";
      choices.style.bottom = up ? "calc(100% + 5px)" : "auto";
    };
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(show, 90);
  }
  document.addEventListener("pointerdown", e => {
    if (e.target === floating?.host) return;
    dragging = e.button === 0;
    dismiss();
  }, true);
  document.addEventListener("pointerup", e => {
    dragging = false;
    if (e.button === 0 && e.target !== floating?.host) schedule();
  }, true);
  document.addEventListener("pointercancel", () => { dragging = false; }, true);
  document.addEventListener("selectionchange", () => {
    if (!dragging && !floating && !window.getSelection()?.isCollapsed) schedule();
    if (floating && window.getSelection()?.isCollapsed) dismiss();
  });
  document.addEventListener("keyup", e => {
    if (e.key === "Escape") dismiss();
    else if (e.shiftKey || (e.ctrlKey && e.key === "a")) schedule();
  }, true);
  window.addEventListener("scroll", dismiss, { capture: true, passive: true });
  window.addEventListener("resize", dismiss);
  window.addEventListener("pagehide", dismiss);

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "readSelection") respond(selection()?.text || "");
    if (message.type === "shortcut") open(selection()?.text || "");
    if (message.type === "error") notify(message.text);
  });
})();
