(() => {
  "use strict";
  if (location.pathname !== "/") return;

  const { icon, layer } = Pangwen;
  const temporaryLabel = /^(?:temporary(?: chat(?: is on)?)?|(?:已开启)?临时(?:聊天|对话|会话)(?:模式)?|(?:已開啟)?臨時(?:聊天|對話|交談)(?:模式)?)$/i;
  const exitLabel = /^(?:(?:turn off|disable|leave|exit|end) temporary chat|(?:关闭|退出|结束|停用)临时(?:聊天|对话|会话)(?:模式)?|(?:關閉|退出|結束|停用)臨時(?:聊天|對話)(?:模式)?)$/i;
  const personalizedLabel = /^(?:personalized|personalization(?: is)? on|个性化|已开启个性化|個人化|已開啟個人化)$/i;
  const activeSelector = '[aria-pressed=true],[aria-checked=true],[aria-selected=true],[data-state=checked],[data-state=on],:checked';

  function visible(el) {
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible" &&
      !el.closest('[hidden],[inert],[aria-hidden=true],aside,nav,[role=tooltip],[data-message-author-role]');
  }
  function label(el) {
    return (el.getAttribute("aria-label") || el.title || el.innerText || "").trim();
  }

  // A query parameter requests a mode. It is not evidence that the mode is active.
  function checkMode() {
    let temporary = false, personalized = false;
    const candidates = document.querySelectorAll(
      'button,[role=button],[role=radio],[role=switch],h1,h2,h3,[role=heading],' +
      '[data-testid*="temporary"],[aria-checked],[aria-selected],input:checked'
    );
    for (const el of candidates) {
      if (!visible(el)) continue;
      const title = label(el);
      const selected = el.matches(activeSelector);
      if (exitLabel.test(title) || (temporaryLabel.test(title) &&
          (selected || el.matches('h1,h2,h3,[role=heading]')))) temporary = true;
      if (personalizedLabel.test(title) && (selected || el.matches('button[aria-haspopup]') ||
          /^(personalization|已)/i.test(title))) personalized = true;
    }
    // Some versions use a plain title instead of an accessible heading.
    if (!temporary) {
      for (const el of document.querySelectorAll("main div,main span,header span,header div")) {
        if (el.childElementCount || el.closest('button,a,[role=button],form,[contenteditable],[role=menu],dialog')) continue;
        if (temporaryLabel.test(el.textContent.trim()) && visible(el)) {
          temporary = true;
          break;
        }
      }
    }
    return { temporary, personalized };
  }

  function composer() {
    return Array.from(document.querySelectorAll(
      '#prompt-textarea,main .ProseMirror[contenteditable=true],main textarea[data-testid="prompt-textarea"]'
    )).find(el => visible(el) && (el.isContentEditable || (el.tagName === "TEXTAREA" && !el.disabled && !el.readOnly)));
  }

  function value(el) {
    return el.tagName === "TEXTAREA" ? el.value : el.innerText;
  }

  function insert(el, question) {
    el.focus({ preventScroll: true });
    if (value(el).trim()) return;
    if (el.tagName === "TEXTAREA") {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(el, question);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: question }));
    } else {
      // Let ProseMirror process plain text through its own paste handler.
      // A synthetic DataTransfer never reads or replaces the system clipboard.
      const data = new DataTransfer();
      data.setData("text/plain", question);
      const unhandled = el.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true, cancelable: true, clipboardData: data
      }));
      if (unhandled && !value(el).trim() && document.activeElement === el) {
        document.execCommand("insertText", false, question);
      }
    }
  }

  function guide(question) {
    const { host, panel } = layer("guide", [
      "section{top:min(68px,12vh);right:14px;width:min(385px,calc(100vw - 28px));padding:14px 16px;max-height:72vh;overflow:auto;}",
      ".row{display:flex;align-items:center;gap:8px;}",
      ".badge{display:flex;align-items:center;color:#087961;gap:4px;font-size:13px;font-weight:650;white-space:nowrap;}",
      "strong{font-weight:600;font-size:14px;flex:1;}",
      ".close{width:26px;height:26px;flex-shrink:0;}",
      "p{margin:5px 0 0;font-size:13px;line-height:1.6;color:#4a605b;}",
      ".tools{margin-top:10px;display:flex;gap:6px;align-items:center;}",
      ".tools button{font-size:13px;padding:5px 10px;}",
      ".copy{background:#146954;color:white;}.copy:hover{background:#095644;}",
      "textarea{margin-top:10px;resize:vertical;width:100%;height:110px;padding:9px;font-size:13px;line-height:1.6;font-family:inherit;",
      "border:1px solid #829d9577;background:transparent;color:inherit;border-radius:8px;}",
      "@media(prefers-color-scheme:dark){.badge{color:#75dfbf;}p{color:#c4d5d0;}.copy{background:#187b65;}}"
    ].join(""));
    const row = document.createElement("div");
    row.className = "row";
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.append(icon("shield", 16), "旁问");
    const title = document.createElement("strong");
    title.setAttribute("role", "status");
    const close = document.createElement("button");
    close.className = "close";
    close.setAttribute("aria-label", "关闭提示");
    close.append(icon("close", 16));
    row.append(badge, title, close);
    const note = document.createElement("p");
    const tools = document.createElement("div");
    tools.className = "tools";
    const copy = document.createElement("button");
    copy.className = "copy";
    const show = document.createElement("button");
    show.textContent = "查看问题";
    const preview = document.createElement("textarea");
    preview.setAttribute("aria-label", "待提问内容");
    preview.readOnly = true;
    preview.hidden = true;
    preview.value = question;
    copy.append(icon("copy", 15), "复制问题");
    tools.append(copy, show);
    panel.append(row, note, tools, preview);
    tools.hidden = true;
    show.onclick = () => {
      preview.hidden = !preview.hidden;
      show.textContent = preview.hidden ? "查看问题" : "收起问题";
    };
    copy.onclick = async () => {
      stop();
      try {
        await navigator.clipboard.writeText(question);
        copy.replaceChildren(icon("check", 15), "已复制");
        setTimeout(() => copy.replaceChildren(icon("copy", 15), "复制问题"), 2200);
      } catch {
        if (preview.hidden) show.click();
        preview.select();
        copy.textContent = "请按 Ctrl+C";
      }
    };

    let poll, hiding, settled = false, state = "";
    function stop() {
      clearInterval(poll);
      settled = true;
    }
    function remove() {
      stop();
      clearTimeout(hiding);
      host.remove();
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pagehide", remove);
    }
    function onKey(e) {
      if (e.key === "Enter" && !e.isComposing && !e.shiftKey) remove();
    }
    close.onclick = remove;
    window.addEventListener("pagehide", remove);
    function update(name, heading, body, fallback = false) {
      if (state === name) return;
      state = name;
      title.textContent = heading;
      note.textContent = body;
      tools.hidden = !fallback || !question;
      if (tools.hidden) preview.hidden = true;
    }

    const reminder = "如有个性化选项，发送前请选择「非个性化」。";
    const started = Date.now();
    let readyAt = 0;
    update("waiting", "正在确认临时聊天…", reminder);

    function inspect() {
      if (settled) return;
      if (location.pathname !== "/" || document.querySelector("main [data-message-author-role]")) return remove();
      const elapsed = Date.now() - started;
      if (elapsed > 45000) {
        update("timeout", "已停止自动填入", "请确认临时聊天与非个性化设置后，手动输入或粘贴问题。", true);
        stop();
        return;
      }
      const el = composer();
      const { temporary, personalized } = checkMode();
      if (!temporary || !el || personalized) {
        readyAt = 0;
        if (elapsed < 1800) return;
        if (!temporary) {
          update("unknown", "请确认已开启临时聊天", "未识别到临时标识，暂未填入。请先开启临时聊天，并在有选项时选择「非个性化」。", true);
        } else if (personalized) {
          update("personalized", "请先选择「非个性化」", "切换后再提问，避免使用已有记忆。", true);
        } else {
          update("missing", "还没找到输入框", "请检查登录状态，确认是非个性化临时聊天后再粘贴。", true);
        }
        return;
      }
      if (!question) {
        update("empty", "临时聊天已打开", reminder);
        stop();
        hiding = setTimeout(remove, 9000);
        return;
      }
      if (value(el).trim() || el.querySelector("img,[contenteditable=false]")) {
        update("draft", "已保留输入框中的草稿", "旁问不会覆盖已有内容。确认非个性化后，可以手动复制问题。", true);
        stop();
        return;
      }
      if (!readyAt) readyAt = Date.now();
      if (Date.now() - readyAt < 450) return; // Wait for hydration and restored drafts.
      stop();
      try { insert(el, question); } catch { /* Retain the copy option below. */ }
      setTimeout(() => {
        if (!host.isConnected) return;
        const normalize = text => text.replace(/\s/g, "");
        const current = composer();
        if (current && normalize(value(current)) === normalize(question)) {
          update("ready", "问题已填好，按回车发送", reminder);
          hiding = setTimeout(remove, 9500);
          document.addEventListener("keydown", onKey, true);
        } else if (document.querySelector("main [data-message-author-role]")) {
          remove();
        } else {
          update("failed", "请手动复制问题", "未能确认填入结果，请先检查输入框。" + reminder, true);
        }
      }, 240);
    }
    poll = setInterval(inspect, 350);
    inspect();
  }

  async function receive() {
    if (location.pathname !== "/" || document.querySelector("#challenge-running, #challenge-form")) return;
    try {
      const job = await chrome.runtime.sendMessage({ type: "take" });
      if (typeof job?.question === "string") guide(job.question);
    } catch { /* The extension may have been reloaded during navigation. */ }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", receive, { once: true });
  else receive();
})();
