import { cleanUrl } from "../core/clean";

const MENU_PAGE = "mintylink-page";
const MENU_LINK = "mintylink-link";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_PAGE,
    title: "Copy clean link to this page",
    contexts: ["page"],
  });
  chrome.contextMenus.create({
    id: MENU_LINK,
    title: "Copy clean link",
    contexts: ["link"],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const target = info.menuItemId === MENU_LINK ? info.linkUrl : info.pageUrl;
  if (target && tab?.id !== undefined) void copyClean(tab.id, target);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "copy-clean-link") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined && tab.url) void copyClean(tab.id, tab.url);
});

async function copyClean(tabId: number, rawUrl: string): Promise<void> {
  const result = cleanUrl(rawUrl);
  try {
    // Service workers have no clipboard, so write it from inside the tab.
    await chrome.scripting.executeScript({
      target: { tabId },
      func: writeToClipboard,
      args: [result.url],
    });
    await flashBadge(result.removed.length > 0 ? String(result.removed.length) : "✓");
  } catch {
    // Pages like chrome:// cannot be scripted; nothing to copy from there.
    await flashBadge("!");
  }
}

/** Runs inside the page, so it must be fully self-contained. */
async function writeToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

async function flashBadge(text: string): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ color: "#2fbf8f" });
  await chrome.action.setBadgeText({ text });
  setTimeout(() => void chrome.action.setBadgeText({ text: "" }), 1500);
}
