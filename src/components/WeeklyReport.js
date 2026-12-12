/* ============================================================
 * src/components/WeeklyReport.js — 每轮 AI 数据周报（太宰治风格）
 *
 * 位于顶部导航 tab bar 与每轮选人统计之间，
 * 只读构建产物 data/weeklyReport.json；无数据时静默隐藏。
 * ============================================================ */

import { loadWeeklyReport } from '../services/weeklyReportService.js';

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export async function renderWeeklyReport(container) {
  if (!container) return;

  const data = await loadWeeklyReport();
  if (!data) {
    container.innerHTML = '';
    container.hidden = true;
    return;
  }

  const paragraphs = String(data.content)
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (!paragraphs.length) {
    container.innerHTML = '';
    container.hidden = true;
    return;
  }

  const title = `GW${data.gameweek} 总结`;

  container.hidden = false;
  container.innerHTML = `
    <section class="wr-card" aria-labelledby="wrTitle">
      <div class="wr-head">
        <div class="wr-head-left">
          <span class="wr-badge">GW${escapeHtml(String(data.gameweek))}</span>
          <h2 class="wr-title" id="wrTitle">${escapeHtml(title)}</h2>
        </div>
        <span class="wr-meta">AI 数据周报</span>
      </div>
      <div class="wr-body">
        ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
      </div>
    </section>`;
}
