// Public measurements are independent of the CFST feed and browser spot tests.
const nodeTitles = {
  pages: '美国 · 原入口', lax: '美国 · 洛杉矶',
  nrt1: '日本 · 东京 01', nrt2: '日本 · 东京 02', icn: '韩国 · 首尔',
  ist1: '土耳其 · 伊斯坦布尔 01', ist2: '土耳其 · 伊斯坦布尔 02',
  ist3: '土耳其 · 伊斯坦布尔 03', dynamic: '动态优选'
};
const services = ['google', 'codex', 'youtube'];
let latestSample;
let failedRefresh = false;

function describeFailure(reason) {
  if (/^http-\d{3}$/.test(reason)) return 'HTTP ' + reason.slice(5);
  return ({timeout:'超时', tls:'TLS 失败', connection:'连接失败', invalid:'响应异常',
    missing:'缺少样本', unavailable:'未响应'})[reason] || '未采样';
}

function renderMeasurements() {
  if (!latestSample) return;
  const data = latestSample;
  const phase = byId('phase').value;
  const rank = byId('rank').value;
  const ago = Math.max(0, Math.floor((Date.now() - Date.parse(data.updated)) / 60000));
  const stale = ago >= 90 || failedRefresh;
  byId('fresh').className = stale ? 'old' : 'ok';
  byId('fresh').textContent = failedRefresh ? '刷新失败 · 保留上次结果' : ago >= 90 ? '已超过 90 分钟' : '最近一轮';
  byId('sample').textContent = formatTime(data.updated) + ' · 每小时测速 · ' +
    (data.source === 'cache' ? '使用缓存订阅' : '使用在线订阅');
  const rows = Object.keys(nodeTitles).map(id => {
    const row = data.nodes[id];
    const cells = services.flatMap(site => {
      const x = row?.[site] || {};
      return [
        {value: x[phase], reason: x.error, hint: '首次连接 ' + x.cold + ' ms · 第二次请求 ' + x.ms + ' ms'},
        {value: x.speed, reason: x.downloadError, hint: '下载 ' + Math.round(x.bytes / 1024) + ' KiB'}
      ];
    });
    const average = (offset, missing) => {
      const list = services.map((_,i) => cells[i * 2 + offset].value);
      return list.every(Number.isFinite) ? list.reduce((a,b) => a+b,0) / list.length : missing;
    };
    const speed = average(1, -1);
    const latency = average(0, Infinity);
    const score = rank === 'speed' ? -speed : rank === 'all' ? latency :
      (row?.[rank]?.[phase] ?? Infinity);
    return {id, cells, score, speed, latency, at:row?.at};
  });
  rows.sort((a,b) => a.score-b.score || a.latency-b.latency || b.speed-a.speed);
  const best = rows[0].cells.map((_,i) => {
    const values = rows.map(row => row.cells[i].value).filter(Number.isFinite);
    return i % 2 ? Math.max(...values) : Math.min(...values);
  });
  byId('samples').replaceChildren();
  let count = [0,0];
  for (const row of rows) {
    const tr = byId('samples').insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = nodeTitles[row.id];
    if (row.at) name.title = '本节点测完时间 ' + formatTime(row.at);
    if (row.id === 'dynamic' && data.dynamic)
      name.appendChild(document.createElement('small')).textContent = data.dynamic;
    tr.append(name);
    row.cells.forEach((x,i) => {
      const td = tr.insertCell();
      if (!Number.isFinite(x.value)) {
        td.textContent = describeFailure(x.reason);
        td.className = 'problem';
        return;
      }
      count[i%2]++;
      td.textContent = i % 2 ? (x.value < .01 ? '<0.01' : x.value.toFixed(2)) : x.value;
      td.title = x.hint;
      if (x.value === best[i]) td.className = 'best';
    });
  }
  byId('results').hidden = false;
  byId('coverage').textContent = '共 ' + rows.length + ' 个节点 · 延迟测得 ' + count[0] +
    '/27 · 下载测得 ' + count[1] + '/27 · 绿色为单项最佳 · Codex 仅测未登录响应';
}

async function loadMeasurements() {
  const urls = ['https://raw.githubusercontent.com/risingwen/cfst-pages/measurements/latest.json',
                'measurements.json'];
  for (const url of urls) {
    try {
      const response = await fetch(url + '?t=' + Date.now(), {
        cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(9500)
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (!Number.isFinite(Date.parse(data.updated)) || !data.nodes?.pages) continue;
      if (latestSample && Date.parse(data.updated) < Date.parse(latestSample.updated)) continue;
      latestSample = data;
      failedRefresh = false;
      renderMeasurements();
      return;
    } catch { /* Fall back to the same-origin snapshot. */ }
  }
  failedRefresh = true;
  if (latestSample) renderMeasurements();
  else byId('sample').textContent = '暂时无法读取本机样本，请稍后刷新。上游测速仍可单独查看。';
}
