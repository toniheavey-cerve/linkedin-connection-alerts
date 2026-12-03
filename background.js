// LinkedIn Connection Alerts
// Reads your LinkedIn connections list (newest first) from inside your own
// logged-in Chrome session and posts anyone new to a Slack incoming webhook.

const ALARM = 'li-check';
const MIN_GAP_MINS = 5;
const MAX_GAP_MINS = 11;
const PAGE_SIZE = 10;
const MAX_PAGES = 5;
const MAX_SEEN = 2000;
const FAILURES_BEFORE_ALERT = 3;

const DECORATIONS = [
  'com.linkedin.voyager.dash.deco.web.mynetwork.ConnectionListWithProfile-16',
  'com.linkedin.voyager.dash.deco.web.mynetwork.ConnectionListWithProfile-15',
  'com.linkedin.voyager.dash.deco.web.mynetwork.ConnectionListWithProfile-5'
];
const PROFILE_DECORATIONS = [
  'com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-93',
  'com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-92',
  'com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-35'
];

const DEFAULT_SETTINGS = {
  webhook: '',
  startTime: '08:00',
  endTime: '18:00',
  days: [1, 2, 3, 4, 5] // 0 = Sunday ... 6 = Saturday
};

// ---------- scheduling ----------

function scheduleNext() {
  const mins = MIN_GAP_MINS + Math.random() * (MAX_GAP_MINS - MIN_GAP_MINS);
  chrome.alarms.create(ALARM, { delayInMinutes: mins });
}

async function ensureScheduled() {
  const existing = await chrome.alarms.get(ALARM);
  if (!existing) scheduleNext();
}

chrome.runtime.onInstalled.addListener(scheduleNext);
chrome.runtime.onStartup.addListener(ensureScheduled);
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM) return;
  try {
    const settings = await getSettings();
    if (settings.webhook && inWorkingHours(settings)) {
      await runCheck(settings);
    }
  } catch (e) {
    // already recorded in status by runCheck
  } finally {
    scheduleNext();
  }
});

function inWorkingHours(s) {
  const now = new Date();
  if (!s.days.includes(now.getDay())) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = s.startTime.split(':').map(Number);
  const [eh, em] = s.endTime.split(':').map(Number);
  return mins >= sh * 60 + sm && mins < eh * 60 + em;
}

// ---------- storage ----------

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function setStatus(patch) {
  const { status } = await chrome.storage.local.get('status');
  await chrome.storage.local.set({ status: { ...(status || {}), ...patch } });
}

// ---------- LinkedIn ----------

async function csrfToken() {
  const c = await chrome.cookies.get({ url: 'https://www.linkedin.com', name: 'JSESSIONID' });
  if (!c) throw new Error('Not logged in to LinkedIn in this Chrome profile.');
  return c.value.replace(/"/g, '');
}

async function voyager(path) {
  const token = await csrfToken();
  const res = await fetch('https://www.linkedin.com/voyager/api/' + path, {
    credentials: 'include',
    headers: {
      'csrf-token': token,
      'accept': 'application/vnd.linkedin.normalized+json+2.1',
      'x-restli-protocol-version': '2.0.0'
    }
  });
  if (!res.ok) {
    const err = new Error('LinkedIn returned ' + res.status);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function ref(obj, key) {
  // Normalised LinkedIn JSON stores references as "*key": urn
  return obj['*' + key] || (typeof obj[key] === 'string' ? obj[key] : obj[key]?.entityUrn);
}

function parseConnections(json) {
  const included = json.included || [];
  const byUrn = {};
  for (const e of included) if (e.entityUrn) byUrn[e.entityUrn] = e;

  let conns;
  const order = json.data?.['*elements'] || json.data?.data?.['*elements'];
  if (Array.isArray(order) && order.length) {
    conns = order.map((u) => byUrn[u]).filter(Boolean);
  } else {
    conns = included.filter((e) => ref(e, 'connectedMember'));
    conns.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  return conns
    .map((c) => {
      const profile = byUrn[ref(c, 'connectedMember')];
      if (!profile || !profile.publicIdentifier) return null;
      return {
        id: profile.entityUrn,
        publicId: profile.publicIdentifier,
        name: [profile.firstName, profile.lastName].filter(Boolean).join(' '),
        headline: profile.headline || '',
        url: `https://www.linkedin.com/in/${profile.publicIdentifier}/`,
        createdAt: c.createdAt || null
      };
    })
    .filter(Boolean);
}

async function fetchConnectionsPage(start) {
  const { workingDecoration } = await chrome.storage.local.get('workingDecoration');
  const order = workingDecoration
    ? [workingDecoration, ...DECORATIONS.filter((d) => d !== workingDecoration)]
    : DECORATIONS;

  let lastErr;
  for (const deco of order) {
    try {
      const json = await voyager(
        `relationships/dash/connections?decorationId=${deco}` +
          `&count=${PAGE_SIZE}&q=search&sortType=RECENTLY_ADDED&start=${start}`
      );
      const people = parseConnections(json);
      if (people.length || start > 0) {
        if (deco !== workingDecoration) await chrome.storage.local.set({ workingDecoration: deco });
        return people;
      }
      lastErr = new Error('Read the connections page but found no people in it.');
    } catch (e) {
      lastErr = e;
      if (e.status === 401 || e.status === 403) throw new Error('LinkedIn session expired - log in to LinkedIn in Chrome.');
    }
  }
  throw lastErr;
}

async function currentRole(publicId) {
  for (const deco of PROFILE_DECORATIONS) {
    try {
      const json = await voyager(
        `identity/dash/profiles?q=memberIdentity&memberIdentity=${encodeURIComponent(publicId)}&decorationId=${deco}`
      );
      const positions = (json.included || []).filter(
        (e) => typeof e.$type === 'string' && e.$type.endsWith('.Position') && e.title
      );
      if (!positions.length) continue;
      const startKey = (p) => (p.dateRange?.start?.year || 0) * 12 + (p.dateRange?.start?.month || 0);
      const current = positions.filter((p) => !p.dateRange?.end);
      const pick = (current.length ? current : positions).sort((a, b) => startKey(b) - startKey(a))[0];
      return { title: pick.title, company: pick.companyName || '' };
    } catch (e) {
      // try next decoration, fall back to headline only
    }
  }
  return null;
}

// ---------- Slack ----------

function esc(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function timeAgo(ts) {
  if (!ts) return '';
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatMessage(settings, person, role) {
  const lines = [];
  const when = timeAgo(person.createdAt);
  lines.push(`*<${person.url}|${esc(person.name)}>*${when ? ' · ' + when : ''}`);
  if (role) lines.push(esc([role.title, role.company].filter(Boolean).join(', ')));
  if (person.headline) lines.push(`_${esc(person.headline)}_`);
  return lines.join('\n');
}

async function postSlack(webhook, text) {
  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
  });
  if (!res.ok) throw new Error('Slack returned ' + res.status);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the check ----------

async function runCheck(settings) {
  const store = await chrome.storage.local.get(['seen', 'failures', 'alerted']);
  const firstRun = !Array.isArray(store.seen);
  let seen = store.seen || [];
  const seenSet = new Set(seen);

  try {
    const fresh = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const people = await fetchConnectionsPage(page * PAGE_SIZE);
      const newOnes = people.filter((p) => !seenSet.has(p.id));
      fresh.push(...newOnes);
      if (firstRun || newOnes.length < people.length || people.length < PAGE_SIZE) break;
      if (page < MAX_PAGES - 1) await sleep(1500 + Math.random() * 2000);
    }

    if (firstRun) {
      seen = fresh.map((p) => p.id);
      await chrome.storage.local.set({ seen, failures: 0, alerted: false });
      await setStatus({
        lastCheck: Date.now(),
        lastResult: `Baseline saved: ${seen.length} recent connections recorded. New ones will post from now on.`,
        lastError: ''
      });
      return { baseline: true, count: seen.length };
    }

    // Post oldest first so the channel reads in order
    let posted = 0;
    for (const person of fresh.reverse()) {
      const role = await currentRole(person.publicId);
      await postSlack(settings.webhook, formatMessage(settings, person, role));
      seen.unshift(person.id);
      seen = seen.slice(0, MAX_SEEN);
      await chrome.storage.local.set({ seen });
      posted++;
      await sleep(1000 + Math.random() * 2000);
    }

    await chrome.storage.local.set({ failures: 0, alerted: false });
    await setStatus({
      lastCheck: Date.now(),
      lastResult: posted ? `Posted ${posted} new connection(s) to Slack.` : 'No new connections.',
      lastError: ''
    });
    return { posted };
  } catch (e) {
    const failures = (store.failures || 0) + 1;
    await chrome.storage.local.set({ failures });
    await setStatus({ lastCheck: Date.now(), lastResult: 'Check failed.', lastError: e.message });
    if (failures >= FAILURES_BEFORE_ALERT && !store.alerted && settings.webhook) {
      try {
        await postSlack(
          settings.webhook,
          `⚠️ *LinkedIn alerts can't read your connections.*\nOpen LinkedIn in Chrome and check you're logged in. Error: ${esc(e.message)}`
        );
        await chrome.storage.local.set({ alerted: true });
      } catch (_) {}
    }
    throw e;
  }
}

// ---------- messages from the settings page ----------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    const settings = await getSettings();
    if (msg.type === 'test') {
      if (!settings.webhook) throw new Error('Add your Slack webhook first.');
      await postSlack(
        settings.webhook,
        'Test message - LinkedIn alerts are connected to this channel.'
      );
      return { ok: true, message: 'Test message sent to Slack.' };
    }
    if (msg.type === 'checkNow') {
      if (!settings.webhook) throw new Error('Add your Slack webhook first.');
      const r = await runCheck(settings);
      return {
        ok: true,
        message: r.baseline
          ? `Baseline saved: ${r.count} recent connections recorded.`
          : r.posted
          ? `Posted ${r.posted} new connection(s).`
          : 'No new connections.'
      };
    }
    if (msg.type === 'replayNewest') {
      if (!settings.webhook) throw new Error('Add your Slack webhook first.');
      const { seen } = await chrome.storage.local.get('seen');
      if (!Array.isArray(seen) || !seen.length) throw new Error('Run "Check now" first to take a baseline.');
      await chrome.storage.local.set({ seen: seen.slice(1) });
      const r = await runCheck(settings);
      return { ok: true, message: r.posted ? 'Re-posted your newest connection to Slack.' : 'Nothing was posted.' };
    }
    if (msg.type === 'resetBaseline') {
      await chrome.storage.local.remove(['seen', 'failures', 'alerted']);
      return { ok: true, message: 'Baseline cleared. The next check will record your current connections.' };
    }
    if (msg.type === 'nextCheck') {
      const a = await chrome.alarms.get(ALARM);
      return { ok: true, next: a ? a.scheduledTime : null };
    }
    return { ok: false, message: 'Unknown request.' };
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, message: e.message }));
  return true;
});
