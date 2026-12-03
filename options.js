const DEFAULTS = { webhook: '', startTime: '08:00', endTime: '18:00', days: [1, 2, 3, 4, 5] };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const $ = (id) => document.getElementById(id);

function say(text, isError) {
  $('msg').textContent = text;
  $('msg').className = isError ? 'err' : '';
}

function send(type) {
  return new Promise((resolve) => chrome.runtime.sendMessage({ type }, resolve));
}

async function load() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = { ...DEFAULTS, ...(settings || {}) };
  $('webhook').value = s.webhook;
  $('startTime').value = s.startTime;
  $('endTime').value = s.endTime;
  $('days').innerHTML = DAY_NAMES.map(
    (d, i) => `<label><input type="checkbox" value="${i}" ${s.days.includes(i) ? 'checked' : ''}> ${d}</label>`
  ).join('');
  renderStatus();
}

async function save() {
  const webhook = $('webhook').value.trim();
  if (webhook && !webhook.startsWith('https://hooks.slack.com/')) {
    say('That does not look like a Slack webhook URL.', true);
    return false;
  }
  const days = [...document.querySelectorAll('#days input:checked')].map((c) => Number(c.value));
  await chrome.storage.local.set({
    settings: {
      webhook,
      startTime: $('startTime').value || '08:00',
      endTime: $('endTime').value || '18:00',
      days
    }
  });
  say('Saved.');
  return true;
}

async function renderStatus() {
  const { status, seen } = await chrome.storage.local.get(['status', 'seen']);
  const next = await send('nextCheck');
  const fmt = (t) => (t ? new Date(t).toLocaleString('en-GB') : '-');
  const st = status || {};
  $('status').innerHTML = `
    <div><b>Last check:</b> ${fmt(st.lastCheck)}</div>
    <div><b>Result:</b> ${st.lastResult || 'Not run yet'}</div>
    ${st.lastError ? `<div class="err"><b>Error:</b> ${st.lastError}</div>` : ''}
    <div><b>Connections tracked:</b> ${Array.isArray(seen) ? seen.length : 'none yet (baseline not taken)'}</div>
    <div><b>Next scheduled check:</b> ${fmt(next && next.next)} (skipped outside your hours)</div>`;
}

$('save').addEventListener('click', save);

$('test').addEventListener('click', async () => {
  if (!(await save())) return;
  say('Sending...');
  const r = await send('test');
  say(r.message, !r.ok);
});

$('check').addEventListener('click', async () => {
  if (!(await save())) return;
  say('Checking LinkedIn...');
  const r = await send('checkNow');
  say(r.message, !r.ok);
  renderStatus();
});

$('replay').addEventListener('click', async () => {
  if (!(await save())) return;
  say('Re-posting...');
  const r = await send('replayNewest');
  say(r.message, !r.ok);
  renderStatus();
});

$('reset').addEventListener('click', async (e) => {
  e.preventDefault();
  const r = await send('resetBaseline');
  say(r.message, !r.ok);
  renderStatus();
});

load();
