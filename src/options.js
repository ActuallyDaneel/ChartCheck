import { EVERYWHERE, getSettings, runEverywhere, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);

(async () => {
  const settings = await getSettings();
  for (const id of ['apiKey', 'model', 'dailyLimit']) $(id).value = settings[id];
  $('everywhere').checked = (await chrome.scripting.getRegisteredContentScripts({ ids: ['everywhere'] })).length > 0;
})();

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  await saveSettings({ apiKey: $('apiKey').value.trim(), model: $('model').value, dailyLimit: $('dailyLimit').valueAsNumber });
  $('saved').textContent = 'Saved. Reload any open feeds.';
});

$('everywhere').addEventListener('change', async (event) => {
  const box = event.target;
  if (box.checked) {
    box.checked = await chrome.permissions.request(EVERYWHERE);
    if (box.checked) await runEverywhere();
  } else {
    await chrome.scripting.unregisterContentScripts({ ids: ['everywhere'] });
    await chrome.permissions.remove(EVERYWHERE);
  }
});
