"use strict";
importScripts("shared.js");

const home = "https://chatgpt.com/";
const menuId = "pangwen-explain";
// Only the new tab may collect its question. Nothing is written to disk, the URL,
// the clipboard or the original page. A worker restart simply forgets pending tabs.
const pending = new Map();

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: menuId,
      title: "旁问 · 在临时小窗解释所选文字",
      contexts: ["selection"],
      documentUrlPatterns: [home + "*"]
    });
  });
});

function bounds(win) {
  if (!win?.width || !win.height) return { width: 520, height: 760 };
  const width = Math.min(540, Math.max(360, win.width - 32));
  const height = Math.min(840, Math.max(400, win.height - 80));
  return {
    width, height,
    left: win.left + Math.max(0, win.width - width - 24),
    top: win.top + Math.max(0, Math.round((win.height - height) / 2))
  };
}

async function openQuestion(source, message) {
  const question = Pangwen.makeQuestion(message.mode, message.text);
  const original = await chrome.windows.get(source.windowId);
  // Register the destination BEFORE navigating it, even with a cached ChatGPT page.
  const config = { type: "popup", url: "about:blank", focused: true, incognito: original.incognito };
  const { width, height, left, top } = bounds(original);
  let popup;
  try {
    popup = await chrome.windows.create({ ...config, width, height, left, top });
  } catch (err) {
    // A source window can straddle displays or be partially outside the desktop.
    if (!/bounds|screen space/i.test(err.message)) throw err;
    popup = await chrome.windows.create({ ...config, width, height: Math.min(680, height) });
  }
  const id = popup.tabs?.[0]?.id;
  if (!Number.isInteger(id)) {
    await chrome.windows.remove(popup.id);
    throw new Error("创建小窗失败，请重试。");
  }
  pending.set(id, { question, windowId: popup.id, until: Date.now() + 60000 });
  setTimeout(() => pending.delete(id), 60000);
  try {
    await chrome.tabs.update(id, { url: home + "?temporary-chat=true" });
    return { ok: true };
  } catch {
    pending.delete(id);
    await chrome.windows.remove(popup.id).catch(() => {});
    throw new Error("小窗打开失败，请重试。");
  }
}

chrome.tabs.onRemoved.addListener(id => pending.delete(id));

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !msg) return;
  const fromPage = sender.frameId === 0 && sender.tab && sender.url?.startsWith(home);
  if (fromPage && msg.type === "take") {
    const job = pending.get(sender.tab.id);
    if (!job || job.windowId !== sender.tab.windowId || new URL(sender.url).pathname !== "/") {
      respond(null);
      return;
    }
    pending.delete(sender.tab.id);
    respond(job.until > Date.now() ? { question: job.question } : null);
    return;
  }
  if (msg.type !== "open") return;
  const toolbar = sender.url === chrome.runtime.getURL("popup.html");
  if (!fromPage && !toolbar) return;
  const source = toolbar ? chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => tab)
    : Promise.resolve(sender.tab);
  source.then(tab => openQuestion(tab, msg))
    .then(respond, err => respond({ ok: false, error: err.message }));
  return true;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== menuId || !tab || info.editable || !info.selectionText) return;
  openQuestion(tab, { mode: "explain", text: info.selectionText }).catch(error => {
    chrome.tabs.sendMessage(tab.id, { type: "error", text: error.message }).catch(() => {});
  });
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "explain" && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: "shortcut" }, { frameId: 0 }).catch(() => {});
  }
});
