import { EVERYWHERE, getSettings, runEverywhere, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);

(async () => {
  const settings = await getSettings();
  for (const name of ['apiKey', 'model', 'dailyLimit']) $('form').elements[name].value = settings[name];
  $('everywhere').checked = (await chrome.scripting.getRegisteredContentScripts({ ids: ['everywhere'] })).length > 0;
})();

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  await saveSettings({ apiKey: $('apiKey').value.trim(), model: $('form').elements.model.value, dailyLimit: $('dailyLimit').valueAsNumber });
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
