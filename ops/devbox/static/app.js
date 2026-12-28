'use strict';

const $ = id => document.getElementById(id);
const list = $('instances');
const logsLink = $('logs');
const branch = $('branch');
let timer, request, lastRows;
let posting = false;
let running = false;
let online = false;

function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function notice(node, text, state = '') {
  node.textContent = text;
  node.className = state;
  node.hidden = !text;
}

function updateButtons() {
  for (const button of document.querySelectorAll('form button, .actions button')) {
    button.disabled = !online || posting || running || button.classList.contains('current');
  }
}

function instanceRow(instance, selected) {
  const { name, branch, containers } = instance;
  const current = name === selected;
  const stopped = containers === 0;
  const row = element('article', '', current ? 'row selected' : 'row');
  const identity = element('div', '');
  identity.append(element('strong', name), element('p', branch || 'Detached HEAD', 'branch'));
  const services = element('div', '', 'services');
  for (const key of ['app', 'www', 'mail']) {
    if (stopped || !instance[key]) continue;
    const link = element('a', { app: 'App', www: 'WWW', mail: 'Mail' }[key]);
    link.href = instance[key];
    link.target = '_blank';
    link.rel = 'noopener';
    if (['http:', 'https:'].includes(link.protocol)) services.append(link);
  }
  const actions = element('div', '', 'actions');
  const select = element('button', current ? 'Focus' : 'Set focus', current ? 'current' : '');
  select.onclick = () => post('select', { name });
  actions.append(select);
  if (!stopped) {
    const sync = element('button', 'Sync website');
    sync.onclick = () => {
      const message = `One-way sync: prod projects/Nopal Web → instance ${name}\n\nThis updates imported files and keeps extra local files. Conflicts cause the sync to fail.\n\nSync website?`;
      if (confirm(message)) post('sync-website', { name });
    };
    const stop = element('button', 'Stop', 'stop');
    stop.onclick = () => {
      if (confirm(`Stop ${name}? Its data will be kept.`)) post('down', { name });
    };
    actions.append(sync, stop);
  } else if (branch) {
    const start = element('button', 'Start', 'primary');
    start.onclick = () => post('up', { branch });
    actions.append(start);
  }
  const summary = stopped ? 'Stopped' : `${containers} running`;
  row.append(identity, element('div', summary, 'containers'), services, actions);
  return row;
}

function render({ instances, selected, job, logs }) {
  logsLink.hidden = !/^https:\/\//i.test(logs);
  if (logsLink.hidden) logsLink.removeAttribute('href');
  else logsLink.href = logs;
  const rows = JSON.stringify([instances, selected]);
  if (rows !== lastRows) {
    list.replaceChildren(...instances.map(instance => instanceRow(instance, selected)));
    if (!instances.length) list.append(element('p', 'No instances yet. Enter a branch above to start one.', 'empty'));
    $('count').textContent = `(${instances.length})`;
    const redirects = instances.some(i => i.name === selected && i.containers > 0);
    for (const link of document.querySelectorAll('a[href^="/go/"]')) {
      link.target = redirects ? '_blank' : '_self';
      link.rel = 'noopener';
    }
    $('selection').textContent = selected
      ? `Current focus: ${selected}. These bookmarks follow your focus in this browser.`
      : 'Set focus on an instance to use these bookmarks.';
    lastRows = rows;
  }
  running = job?.status === 'running';
  const outcomes = { running: 'In progress', success: 'Succeeded', failed: 'Failed' };
  const labels = { up: 'Start', down: 'Stop', 'sync-website': 'Sync website for' };
  notice($('job'), job ? `${outcomes[job.status]} · ${labels[job.action]} ${job.target} — ${job.message}` : '', job?.status);

}

async function poll() {
  const controller = new AbortController();
  request = controller;
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch('/api', { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (request !== controller) return;
    render(data);
    online = true;
    notice($('connection'), running ? 'Busy' : 'Live', 'live');
  } catch {
    if (request !== controller) return;
    online = false;
    notice($('connection'), 'Offline · retrying');
    if (lastRows === undefined) list.replaceChildren(element('p', 'Waiting for the devbox…', 'empty'));
  } finally {
    clearTimeout(timeout);
    if (request === controller) {
      posting = false;
      updateButtons();
      timer = setTimeout(poll, running ? 1200 : 4000);
    }
  }
}

async function post(action, body) {
  if (posting || running || !online) return;
  posting = true;
  clearTimeout(timer);
  request?.abort();
  request = null;
  updateButtons();
  notice($('error'), '');
  notice($('connection'), 'Sending…');
  try {
    const response = await fetch(`/api/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Devbox': '1' },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
    if (action === 'up' && branch.value.trim() === body.branch) branch.value = '';
  } catch (error) {
    notice($('error'), error.message);
  } finally {
    poll();
  }
}

$('launch').onsubmit = event => {
  event.preventDefault();
  const value = branch.value.trim();
  if (value) post('up', { branch: value });
  else branch.focus();
};

poll();
