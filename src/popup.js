import { getSettings, getUsage, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);

(async () => {
  const [settings, usage] = await Promise.all([getSettings(), getUsage()]);
  $('setup').hidden = Boolean(settings.apiKey);
  $('enabled').checked = settings.enabled;
  $('counts').textContent = `Today: ${usage.reviewed} of ${settings.dailyLimit} charts checked, ${usage.flagged} flagged.`;
  $('error').hidden = !usage.lastError;
  $('error').textContent = `Last problem: ${usage.lastError}`;
  $('enabled').addEventListener('change', (e) => saveSettings({ enabled: e.target.checked }));
  $('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
})();
