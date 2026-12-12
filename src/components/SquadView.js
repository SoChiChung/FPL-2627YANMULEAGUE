/* ============================================================
 * src/components/SquadView.js — 阵容展示（GK / DEF / MID / FWD / Bench）
 * 渲染到 Classic Weekly Winner 的展开面板内。
 * ============================================================ */

const POSITION_ORDER = ['GK', 'DEF', 'MID', 'FWD'];
const POSITION_LABELS = { GK: '门将', DEF: '后卫', MID: '中场', FWD: '前锋' };
const BENCH_LABEL = '替补（Bench）';

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function renderPlayerRow(p) {
  const marks =
    (p.isCaptain ? '<span class="mark mark-c" title="队长（得分×2）">C</span>' : '') +
    (p.isViceCaptain ? '<span class="mark mark-vc" title="副队长">VC</span>' : '');
  // 替补未计分时展示官方原始得分（uncountedPoints），而不是被乘成 0 的 points
  const uncounted = p.uncountedPoints !== undefined;
  const shown = uncounted ? p.uncountedPoints : p.points;
  const pointsCls = `player-points${uncounted ? ' is-uncounted' : ''}`;
  const pointsTitle = uncounted ? ' title="官方原始得分，替补未计入本轮总分"' : '';
  return `
    <li class="player">
      <span class="player-name">${escapeHtml(p.name)}${marks}</span>
      <span class="player-club">${escapeHtml(p.club)}</span>
      <span class="${pointsCls}"${pointsTitle}>${shown}分</span>
    </li>`;
}

/**
 * 渲染阵容到展开面板内。
 * @param {HTMLElement} container 展开面板的阵容容器（.cw-squad）
 * @param {object} squad 阵容数据（结构见 fplApiClient.transformPicksToSquad）
 * @param {string} sourceLabel 数据来源标注（数据来源 + 时效）
 */
export function renderSquad(container, squad, sourceLabel) {
  // 按位置分组；位置字段统一为 GK/DEF/MID/FWD
  const groups = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const p of squad.players || []) {
    if (groups[p.position]) groups[p.position].push(p);
  }
  const bench = squad.bench || [];

  // 单轮成绩 = 毛分 + 转会扣分（净值）。有扣分时把构成写清楚，
  // 避免「97 分」被误读成球员分之和。
  const cost = Number(squad.transferCost ?? 0);
  const gross = squad.grossPoints ?? squad.totalPoints;
  const costNote = cost > 0
    ? `<span class="squad-cost">（毛分 ${escapeHtml(String(gross))} · 扣转会 ${escapeHtml(String(cost))}）</span>`
    : '';

  let html = `
    <div class="squad-summary">
      总分 ${escapeHtml(String(squad.totalPoints ?? '—'))}${costNote}
      · 队长 ${escapeHtml(squad.captain ?? '—')}（C）
      · 副队长 ${escapeHtml(squad.viceCaptain ?? '—')}（VC）
    </div>`;

  for (const pos of POSITION_ORDER) {
    if (!groups[pos].length) continue;
    html += `
      <div class="squad-group">
        <h4 class="squad-group-title">${POSITION_LABELS[pos]}</h4>
        <ul class="player-list">${groups[pos].map(renderPlayerRow).join('')}</ul>
      </div>`;
  }
  if (bench.length) {
    // 官方口径：points_on_bench 是替补原始分之和；开 Bench Boost 时替补已计入总分
    const benchSum = Number.isFinite(squad.benchPoints)
      ? squad.benchPoints
      : bench.reduce((sum, p) => sum + (p.uncountedPoints ?? 0), 0);
    const benchNote = squad.benchCounted
      ? '本轮开 Bench Boost · 替补计入成绩'
      : `本轮替补共 ${benchSum} 分 · 不计入成绩`;
    html += `
      <div class="squad-group squad-group-bench">
        <h4 class="squad-group-title">${BENCH_LABEL}<span class="squad-group-note">${escapeHtml(benchNote)}</span></h4>
        <ul class="player-list">${bench.map(renderPlayerRow).join('')}</ul>
      </div>`;
  }

  html += `<div class="squad-source">${escapeHtml(sourceLabel)}</div>`;
  container.innerHTML = html;
}
