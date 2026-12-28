import { getSettings, getUsage, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);

(async () => {
  const [settings, usage] = await Promise.all([getSettings(), getUsage()]);
  $('setup').hidden = Boolean(settings.apiKey);
  $('today').hidden = !settings.apiKey;
  $('settings').classList.toggle('plain', Boolean(settings.apiKey));
  $('enabled').checked = settings.enabled;
  $('counts').textContent = `${usage.reviewed} of ${settings.dailyLimit} charts checked today, ${usage.flagged} flagged`;
  $('used').max = settings.dailyLimit;
  $('used').value = usage.reviewed;
  $('error').hidden = !usage.lastError;
  $('error').textContent = `Last problem: ${usage.lastError}`;
  $('enabled').addEventListener('change', (e) => saveSettings({ enabled: e.target.checked }));
  $('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
})();
