const byId = id => document.getElementById(id);
const formatTime = value => new Date(value).toLocaleString('zh-CN', {hour12: false});
const endpoints = {
  Google: 'https://www.google.com/generate_204',
  YouTube: 'https://www.youtube.com/generate_204',
  Codex: 'https://chatgpt.com/codex'
};
let current;

function draw(id, values, color) {
  const canvas = byId(id);
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  if (values.length < 2) return;
  const pen = canvas.getContext('2d');
  pen.scale(ratio, ratio);
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  pen.beginPath();
  values.forEach((value, index) => {
    const x = index * width / (values.length - 1);
    const y = height - 9 - (height - 18) * (value - min) / range;
    pen.lineTo(x, y);
  });
  pen.lineWidth = 2.2;
  pen.strokeStyle = color;
  pen.stroke();
  pen.lineTo(width, height);
  pen.lineTo(0, height);
  const fade = pen.createLinearGradient(0, 0, 0, height);
  fade.addColorStop(0, color + '42');
  fade.addColorStop(1, color + '02');
  pen.fillStyle = fade;
  pen.fill();
}

function charts() {
  if (!current) return;
  draw('pingChart', current.history.map(x => x.latency), '#008574');
  draw('speedChart', current.history.map(x => x.speed), '#3c69ba');
}

function table() {
  if (!current) return;
  const search = byId('search').value.trim().toLowerCase();
  const kind = byId('kind').value;
  const rows = current.nodes.filter(row => {
    if (kind !== 'all' && (kind === 'fixed') !== row.fixed) return false;
    return [row.ip,row.name,row.colo,row.region].join(' ').toLowerCase().includes(search);
  });
  if (byId('sort').value === 'latency') rows.sort((a,b) => (a.latency ?? Infinity) - (b.latency ?? Infinity));
  if (byId('sort').value === 'speed') rows.sort((a,b) => (b.speed ?? -1) - (a.speed ?? -1));
  byId('rows').replaceChildren();
  byId('count').textContent = rows.length + ' / ' + current.nodes.length;
  byId('empty').hidden = rows.length > 0;
  for (const row of rows) {
    const tr = byId('rows').insertRow();
    const title = tr.insertCell();
    title.textContent = (row.fixed ? row.name : row.region) + ' · ' + row.colo;
    if (row.fixed) title.appendChild(document.createElement('small')).textContent = '固定';
    tr.insertCell().textContent = row.ip;
    if (row.latency == null && row.speed == null) {
      const gap = tr.insertCell();
      gap.colSpan = 3;
      gap.className = 'gap';
      gap.textContent = '上游本轮未采样 · ';
      const link = gap.appendChild(document.createElement('a'));
      link.href = '#local';
      link.textContent = '查看本机实测 ↑';
      continue;
    }
    tr.insertCell().textContent = row.latency == null ? '—' : row.latency + ' ms';
    tr.insertCell().textContent = row.speed == null ? '—' : row.speed + ' MB/s';
    tr.insertCell().textContent = row.age == null ? '—' : new Date(Date.parse(current.updated) - row.age * 60000).toLocaleTimeString('zh-CN');
  }
}

async function update() {
  byId('refresh').disabled = true;
  const samples = loadMeasurements();
  try {
    const response = await fetch('status.json?t=' + Date.now(), {cache: 'no-store', signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw Error('snapshot');
    current = await response.json();
    const stats = current.nodes.filter(x => x.latency != null);
    const stale = Date.now() - Date.parse(current.updated) > 60 * 60 * 1000;
    byId('updated').textContent = (stale ? '数据已超过一小时 · ' : '') + '上游采样 ' + formatTime(current.updated) + ' · 同步 ' + formatTime(current.built);
    byId('latency').textContent = Math.min(...stats.map(x => x.latency)) + ' ms';
    byId('speed').textContent = Math.max(...stats.map(x => x.speed)) + ' MB/s';
    const history = current.history;
    byId('range').textContent = history.length ? '上游全网趋势 · ' + formatTime(history[0].time) + ' 至 ' + formatTime(history.at(-1).time) : '等待历史数据';
    charts();
    table();
  } catch {
    byId('updated').textContent = current ? '刷新失败，显示上次数据，采样于 ' + formatTime(current.updated) : '暂时无法读取数据，请稍后刷新';
  } finally {
    await samples;
    byId('refresh').disabled = false;
  }
}

function showTests(result) {
  byId('checks').replaceChildren();
  for (const site of Object.keys(endpoints)) {
    const box = document.createElement('div');
    box.textContent = site;
    box.appendChild(document.createElement('b')).textContent = result?.values[site] ?? '待测';
    byId('checks').append(box);
  }
  if (result) byId('note').textContent = formatTime(result.time) + ' · 仅测此浏览器收到响应的耗时。结果保存在本机，跨域状态码和登录能力需另行确认。';
}

async function measure(url) {
  const started = performance.now();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const result = await fetch(url, {mode: 'no-cors', cache:'no-store', credentials:'omit', signal:abort.signal});
    if (result.body) await result.body.cancel();
    return Math.round(performance.now() - started) + ' ms';
  } catch {
    return '未响应';
  } finally {
    clearTimeout(timer);
  }
}

byId('test').onclick = async () => {
  byId('test').disabled = true;
  byId('test').textContent = '测试中…';
  const values = {};
  await Promise.all(Object.entries(endpoints).map(async ([key,url]) => { values[key] = await measure(url); }));
  const latest = { time: Date.now(), values };
  showTests(latest);
  try { localStorage.setItem('cfst-last', JSON.stringify(latest)); } catch {}
  byId('test').disabled = false;
  byId('test').textContent = '测试当前网络';
};
byId('copy').onclick = async () => {
  const url = new URL('edge.txt', location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    byId('copy').textContent = '已复制';
    setTimeout(() => { byId('copy').textContent = '复制 ADDAPI'; }, 1800);
  } catch { window.prompt('复制优选源地址', url); }
};
byId('refresh').onclick = update;
for (const key of ['phase','rank']) byId(key).onchange = renderMeasurements;
for (const key of ['sort','search','kind']) byId(key).oninput = table;
window.addEventListener('resize', charts);
showTests();
try { showTests(JSON.parse(localStorage.getItem('cfst-last'))); } catch {}
update();
setInterval(update, 5 * 60 * 1000);
