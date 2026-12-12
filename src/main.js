/* ============================================================
 * src/main.js — 应用入口（组合根）
 *
 * 职责：
 *   1. 驱动开屏加载动画（2627烟幕二群联赛），数据就绪后优雅退场
 *   2. 读取主配置（configService：只读 config.json，读不到直接报错）
 *   3. 解析当前轮次与倒计时（utils/gameweek.js）
 *   4. 渲染 Header / 选人统计 / Classic Winner / Picks3 / 排行榜 / 联赛排名 / 规则
 *   5. 驱动每秒倒计时、板块导航高亮与周最佳筛选
 * ============================================================ */

import { loadConfig } from './services/configService.js';
import { resolveCurrentGameweek } from './utils/gameweek.js';
import { renderHeader, updateCountdownText } from './components/Header.js';
import { renderWeeklyReport } from './components/WeeklyReport.js';
import { renderClassicWinnerList } from './components/ClassicWinnerList.js';
import { renderManagerStats } from './components/ManagerStats.js';
import { renderPicks3Module } from './components/Picks3Module.js';
import { renderPredictionLeaderboard } from './components/PredictionLeaderboard.js';
import { renderLeagueStandings } from './components/LeagueStandings.js';
import { renderLeagueRules } from './components/LeagueRules.js';

/* ---------- 全局状态 ---------- */
let config = null;            // 主配置
let gwState = null;           // 当前轮次解析结果
let countdownTimer = null;    // 倒计时定时器

const els = {
  leagueName: null,
  leagueSeason: null,
  gwNumber: null,
  gwStatus: null,
  gwDeadlineLine: null,
  gwCountdown: null,
  weeklyReportView: null,
  classicWinnerList: null,
  managerStatsView: null,
  picks3View: null,
  prizePoolAmount: null,
  leaderboardView: null,
  leagueStandingsView: null,
  leagueRulesView: null,
  footerNote: null,
};

const SPLASH_MIN_MS = 1450;
const SPLASH_REDUCED_MS = 280;
const SPLASH_FAILSAFE_MS = 4500;

// 允许在 Node 环境导入做语法校验（无 DOM 时不启动）
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const splashController = createSplashController();
    init()
      .catch(showFatalError)
      .finally(() => splashController.finish());
  });
}

/* ---------- 开屏加载动画控制 ---------- */
function createSplashController() {
  const splashEl = document.getElementById('splashScreen');
  if (!splashEl) {
    document.body.classList.remove('is-splashing');
    return { finish() {} };
  }

  const startedAt = performance.now();
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const minDuration = reducedMotion ? SPLASH_REDUCED_MS : SPLASH_MIN_MS;
  let dismissed = false;

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    splashEl.classList.add('is-hidden');
    document.body.classList.remove('is-splashing');
    setTimeout(() => {
      splashEl.remove();
    }, 700);
  };

  // 安全兜底：防止极端异常下开屏滞留
  const failsafeTimer = setTimeout(dismiss, SPLASH_FAILSAFE_MS);

  return {
    finish() {
      const elapsed = performance.now() - startedAt;
      const wait = Math.max(0, minDuration - elapsed);
      setTimeout(() => {
        clearTimeout(failsafeTimer);
        dismiss();
      }, wait);
    },
  };
}

async function init() {
  const { config: loaded } = await loadConfig();
  config = loaded;

  gwState = resolveCurrentGameweek(config.gameweeks, new Date());

  Object.assign(els, {
    leagueName: document.getElementById('leagueName'),
    leagueSeason: document.getElementById('leagueSeason'),
    gwNumber: document.getElementById('gwNumber'),
    gwStatus: document.getElementById('gwStatus'),
    gwDeadlineLine: document.getElementById('gwDeadlineLine'),
    gwCountdown: document.getElementById('gwCountdown'),
    weeklyReportView: document.getElementById('weeklyReportView'),
    classicWinnerList: document.getElementById('classicWinnerList'),
    managerStatsView: document.getElementById('managerStatsView'),
    picks3View: document.getElementById('picks3View'),
    prizePoolAmount: document.getElementById('prizePoolAmount'),
    leaderboardView: document.getElementById('leaderboardView'),
    leagueStandingsView: document.getElementById('leagueStandingsView'),
    leagueRulesView: document.getElementById('leagueRulesView'),
    footerNote: document.getElementById('footerNote'),
  });

  renderAll();
  startCountdown();
  setupSectionNav();
  setupClassicFilter();
}

function renderAll() {
  renderHeader(els, { league: config.league, gwState });
  renderWeeklyReport(els.weeklyReportView);
  renderClassicWinnerList(els.classicWinnerList, {
    config,
    currentGameweek: gwState.gameweek,
  });
  renderManagerStats(els.managerStatsView);
  renderPicks3Module(els.picks3View, {
    config,
    currentGameweek: gwState.gameweek,
  });
  renderPredictionLeaderboard(els.leaderboardView, els.prizePoolAmount, config);
  renderLeagueStandings(els.leagueStandingsView, config);
  renderLeagueRules(els.leagueRulesView, config.league.totalGameweeks);
}

function startCountdown() {
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    const target = gwState.countdownTarget;
    if (!target) return; // 赛季已完成，无需倒计时

    if (target.deadline.getTime() <= Date.now()) {
      // Deadline 刚过：重新解析当前轮次，刷新 Header
      gwState = resolveCurrentGameweek(config.gameweeks, new Date());
      renderHeader(els, { league: config.league, gwState });
      return;
    }
    updateCountdownText(els.gwCountdown, gwState);
  }, 1000);
}

/* ---------- 快捷板块导航联动 ---------- */
function setupSectionNav() {
  const nav = document.getElementById('sectionNav');
  if (!nav) return;

  const links = [...nav.querySelectorAll('.nav-pill')];
  const pairs = links
    .map((link) => {
      const id = link.getAttribute('href')?.slice(1);
      const section = id ? document.getElementById(id) : null;
      return section ? { link, section } : null;
    })
    .filter(Boolean);

  if (!pairs.length) return;

  const setActive = (activeLink) => {
    links.forEach((l) => l.classList.toggle('is-active', l === activeLink));
    activeLink.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  };

  pairs.forEach(({ link }) => {
    link.addEventListener('click', () => setActive(link));
  });

  if (typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const matched = pairs.find((p) => p.section === visible.target);
        if (matched) {
          links.forEach((l) => l.classList.toggle('is-active', l === matched.link));
        }
      },
      { rootMargin: '-25% 0px -60% 0px', threshold: [0, 0.25, 0.5] },
    );
    pairs.forEach(({ section }) => observer.observe(section));
  }
}

/* ---------- Classic Weekly Winner 全部 / 已公布筛选 ---------- */
function setupClassicFilter() {
  const buttons = [...document.querySelectorAll('[data-cw-filter]')];
  const list = els.classicWinnerList;
  if (!buttons.length || !list) return;

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.cwFilter;
      buttons.forEach((b) => b.classList.toggle('is-active', b === btn));
      list.classList.toggle('is-published-only', mode === 'published');
    });
  });
}

function showFatalError(err) {
  console.error('初始化失败：', err);
  if (els.leagueName) els.leagueName.textContent = '配置加载失败';
  if (els.classicWinnerList) {
    els.classicWinnerList.innerHTML = `
      <div class="empty-state">
        <p class="empty-title">配置加载失败</p>
        <p>未能读取 config.json：${escapeHtml(err?.message || String(err))}</p>
        <p>请通过本地服务器预览（npm start），或部署到 GitHub Pages 后访问。</p>
      </div>`;
  }
}

/** 极简 HTML 转义，仅用于错误提示文案 */
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}
