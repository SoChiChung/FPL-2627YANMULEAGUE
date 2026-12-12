/* ============================================================
 * src/services/weeklyReportService.js — AI 每轮数据周报读取
 *
 * 只读构建产物 data/weeklyReport.json（由 scripts/build-weekly-report.js
 * 在每轮 DDL 后生成一次，前端不发任何外部 AI 请求）。
 * ============================================================ */

const REPORT_URL = 'data/weeklyReport.json';

export async function loadWeeklyReport() {
  try {
    const res = await fetch(`${REPORT_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.gameweek || !data.content) return null;
    return data;
  } catch {
    return null;
  }
}
