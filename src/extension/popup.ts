import { cleanUrl } from "../core/clean";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function init(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const status = $("status");
  const cleanBox = $<HTMLTextAreaElement>("clean");
  const list = $("removed");
  const copyBtn = $<HTMLButtonElement>("copy");

  if (!tab?.url) {
    status.textContent = "No page to clean.";
    copyBtn.disabled = true;
    return;
  }

  const result = cleanUrl(tab.url);
  if (!result.valid) {
    status.textContent = "This page is not a web link.";
    copyBtn.disabled = true;
    return;
  }

  cleanBox.value = result.url;
  status.textContent = result.changed
    ? `Removed ${result.removed.length} tracking parameter${result.removed.length === 1 ? "" : "s"}`
    : "Already clean";

  for (const p of result.removed) {
    const li = document.createElement("li");
    li.textContent = p.value ? `${p.key} = ${p.value}` : p.key;
    list.appendChild(li);
  }

  copyBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(result.url);
    copyBtn.textContent = "Copied";
    setTimeout(() => window.close(), 700);
  });
}

void init();
