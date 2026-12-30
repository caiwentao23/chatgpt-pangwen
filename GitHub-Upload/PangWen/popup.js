(() => {
  "use strict";
  const { icon, modes, limit } = Pangwen;
  const field = document.querySelector("#question");
  const clear = document.querySelector("#clear");
  const submit = document.querySelector("#submit");
  const error = document.querySelector("#error");
  const form = document.querySelector("form");
  let edited = false;

  document.querySelector("footer").prepend(icon("shield", 14));
  for (const [key, mode] of Object.entries(modes)) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    const option = document.createElement("span");
    input.type = "radio";
    input.name = "mode";
    input.value = key;
    input.checked = key === "explain";
    option.className = "option";
    option.append(icon(mode.icon, 17), mode.label, icon("check", 15));
    label.append(input, option);
    document.querySelector("#modes").append(label);
  }

  function refresh() {
    clear.hidden = !field.value;
    error.hidden = field.value.trim().length <= limit;
    error.textContent = error.hidden ? "" : "内容超过 12,000 个字符，请缩短后重试。";
    submit.disabled = !error.hidden;
    submit.replaceChildren(field.value.trim() ? "打开临时小窗" : "打开空白临时小窗", icon("open", 16));
  }
  field.oninput = () => { edited = true; refresh(); };
  clear.onclick = () => {
    edited = true;
    field.value = "";
    refresh();
    field.focus();
  };
  field.onkeydown = e => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing && !submit.disabled) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({
        type: "open", mode: form.elements.mode.value, text: field.value.trim()
      });
      if (!result?.ok) throw new Error(result?.error || "无法打开小窗，请重试。");
      window.close();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      submit.disabled = false;
    }
  };

  refresh();
  chrome.commands.getAll().then(commands => {
    const shortcut = commands.find(c => c.name === "explain")?.shortcut;
    if (!shortcut) return;
    for (const key of shortcut.split("+")) {
      const cap = document.createElement("kbd");
      cap.textContent = key;
      document.querySelector("#shortcut").append(cap);
    }
  });
  chrome.tabs.query({ active: true, currentWindow: true })
    .then(([tab]) => chrome.tabs.sendMessage(tab.id, { type: "readSelection" }, { frameId: 0 }))
    .then(selected => {
      if (!edited && selected) {
        field.value = selected;
        refresh();
      }
    }).catch(() => { /* The toolbar also works on pages without the content script. */ });
})();
