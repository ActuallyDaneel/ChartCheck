export const DEFAULTS = { enabled: true, apiKey: '', model: 'claude-sonnet-5-6', dailyLimit: 40 };

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...settings };
}

export async function saveSettings(changes) {
  await chrome.storage.local.set({ settings: { ...(await getSettings()), ...changes } });
}

export const EVERYWHERE = { origins: ['<all_urls>'] };

/** Runs the content script on every website. The user must have granted EVERYWHERE first. */
export async function runEverywhere() {
  if ((await chrome.scripting.getRegisteredContentScripts({ ids: ['everywhere'] })).length) return;
  const usual = chrome.runtime.getManifest().content_scripts[0].matches;
  await chrome.scripting.registerContentScripts([{ id: 'everywhere', js: ['content.js'], matches: ['<all_urls>'], excludeMatches: usual, runAt: 'document_idle' }]);
}

const today = () => new Date().toLocaleDateString('en-CA');

/** Counts for today. They start again from zero at midnight. */
export async function getUsage() {
  const { usage } = await chrome.storage.local.get('usage');
  return usage?.day === today() ? usage : { day: today(), reviewed: 0, flagged: 0, lastError: '' };
}

let queue = Promise.resolve();
/** Changes are applied one at a time so parallel reviews cannot lose a count. */
export function updateUsage(change) {
  const result = queue.then(async () => {
    const usage = await getUsage();
    const answer = change(usage);
    await chrome.storage.local.set({ usage });
    return answer;
  });
  queue = result.catch(() => {});
  return result;
}
