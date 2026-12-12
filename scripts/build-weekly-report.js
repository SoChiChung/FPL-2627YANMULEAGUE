/* ============================================================
 * scripts/build-weekly-report.js — 每轮 AI 数据周报生成脚本（名家文风随机轮替）
 *
 * 设计原则（严格省额度）：
 *   1. 读取 public/data/managerStats.json（由 build-manager-stats.js 在官方 DDL 后生成）。
 *   2. 读取已有的 public/data/weeklyReport.json：
 *      - 若已有内容且 existing.gameweek === stats.gameweek，直接跳过，零 API 调用！
 *      - 仅当进入新轮次（或本地手动传入 --force）时才调用一次大模型。
 *   3. 每轮从 7 位作家池中随机抽取一位执笔（自动避开上一轮的作家）：
 *      太宰治 / 鲁迅 / 托尔斯泰 / 钱钟书 / 泉镜花 / 川端康成 / 江户川乱步。
 *   4. 兼容所有 OpenAI Chat Completions 格式接口（默认 DeepSeek）。
 *
 * 环境变量（本地 .env 或 GitHub Secrets）：
 *   - DS-KEY / DS_KEY / DEEPSEEK_API_KEY / LLM_API_KEY
 *   - LLM_BASE_URL（可选，默认 https://api.deepseek.com/v1）
 *   - LLM_MODEL（可选，默认 deepseek-chat）
 *
 * 用法：
 *   node scripts/build-weekly-report.js          # 正常模式：同轮次已生成则跳过
 *   node scripts/build-weekly-report.js --force  # 强制重生成当前轮次
 * ============================================================ */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const STATS_PATH = path.join(ROOT, 'public/data/managerStats.json');
const OUTPUT_PATH = path.join(ROOT, 'public/data/weeklyReport.json');

const FORCE = process.argv.includes('--force');
const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const DEFAULT_MODEL = 'deepseek-chat';
const TIMEOUT_MS = 45000;

/** 作家风格池：每周随机抽取一位（自动避开上一轮作家） */
const AUTHOR_STYLES = [
  {
    name: '太宰治',
    desc: '模仿日本作家太宰治（《人间失格》《斜阳》）的文风：克制的颓废、细腻的自嘲、敏锐的世态洞察与淡淡诗意，自然流露「生而为人」「大抵」「罢」等语感。',
  },
  {
    name: '鲁迅',
    desc: '模仿鲁迅（《呐喊》《野草》《热风》）的文风：冷峻犀利、反讽幽默、句式短促有力，善用白描与反诘剖开从众心理与人情世态，克制而有锋芒。',
  },
  {
    name: '托尔斯泰',
    desc: '模仿列夫·托尔斯泰（《战争与和平》《安娜·卡列尼娜》）的文风：宏阔沉静、悲悯而冷静，习惯以历史洪流与人性必然性的视角审视众人的选择与执念。',
  },
  {
    name: '钱钟书',
    desc: '模仿钱钟书（《围城》《写在人生边上》）的文风：机智渊博、妙喻连珠、优雅而辛辣的讽刺，善以精巧贴切的比喻点破玩家心理与足球江湖的微妙。',
  },
  {
    name: '泉镜花',
    desc: '模仿日本作家泉镜花（《高野圣》《外科室》）的文风：幽玄唯美、幻想浪漫、略带妖异朦胧的古典物语气息，把绿茵选人与转会沉浮写得如梦似幻。',
  },
  {
    name: '川端康成',
    desc: '模仿日本作家川端康成（《雪国》《古都》）的文风：清冷空灵、细腻留白、注重光影与瞬间的感官之美，在淡淡物哀中呈现赛场数据的起伏。',
  },
  {
    name: '江户川乱步',
    desc: '模仿日本推理作家江户川乱步（《人间椅子》《D坂杀人事件》）的文风：悬疑诡谲、侦探推理与心理窥探视角，将每轮转入转出与队长选择视作一场耐人寻味的密室谜案。',
  },
];

/**
 * 轻量读取本地 .env / env 文件（仅填充未在 process.env 中设置的键，零外部依赖）。
 * 支持含连字符的键名（如 DS-KEY）。
 */
async function loadLocalEnv() {
  for (const filename of ['.env', 'env']) {
    const filePath = path.join(ROOT, filename);
    let raw;
    try {
      raw = await fs.readFile(filePath, 'utf-8');
    } catch {
      continue;
    }

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

function resolveApiKey() {
  return (
    process.env['DS-KEY'] ||
    process.env.DS_KEY ||
    process.env.DEEPSEEK_API_KEY ||
    process.env.LLM_API_KEY ||
    ''
  ).trim();
}

function pickRandomAuthor(previousAuthorName) {
  const candidates = AUTHOR_STYLES.filter((a) => a.name !== previousAuthorName);
  const pool = candidates.length ? candidates : AUTHOR_STYLES;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}

async function readJsonIfExists(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function summarizeTop(list, limit = 5, isPct = false) {
  if (!Array.isArray(list) || !list.length) return '暂无';
  return list
    .slice(0, limit)
    .map((item) => {
      const val = isPct ? `${item.pct}%（${item.count}人）` : `${item.count}人`;
      return `${item.name}(${item.club}/${item.position}, £${Number(item.price).toFixed(1)}m): ${val}`;
    })
    .join('；');
}

function buildPrompts(statsData, author) {
  const { gameweek, participantCount, transferSampleCount, stats = {} } = statsData;

  const systemPrompt = [
    `你是「2627烟幕二群联赛」的 FPL 足球数据观察员。`,
    `本轮请采用【${author.name}】的文风撰写数据周报：${author.desc}`,
    '写作要求：',
    '1. 严格基于提供的真实数据，自然流畅地依次点评：转入最多、选择队长最多、转出最多、持有率最高，并在结尾给出一段余味悠长的总结点评。',
    '2. 全文字数严格控制在 300～500 个汉字之间，分成 3 段自然散文（不要使用 Markdown 标题、不要使用项目符号列表、不要用引号包裹全文、不要写「各位读者好」之类的开场白）。',
    '3. 球员名字保留英文原名，数字与百分比务必与输入一致，绝不编造任何未提供的比赛结果或数据。',
  ].join('\n');

  const userPrompt = [
    `请根据以下 GW${gameweek} 真实选人统计数据，以「${author.name}」的语气撰写 300～500 字的数据周报：`,
    `- 统计轮次：GW${gameweek}`,
    `- 参与成员：${participantCount} 人（其中本轮发生转会：${transferSampleCount} 人）`,
    `- 转入最多：${summarizeTop(stats.transfersIn, 4)}`,
    `- 选择队长最多：${summarizeTop(stats.captains, 4)}`,
    `- 转出最多：${summarizeTop(stats.transfersOut, 4)}`,
    `- 持有率最高：${summarizeTop(stats.ownership, 6, true)}`,
  ].join('\n');

  return { systemPrompt, userPrompt };
}

async function callLlm({ apiKey, baseUrl, model, systemPrompt, userPrompt }) {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.9,
        max_tokens: 1000,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }

    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('模型返回内容为空');
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  await loadLocalEnv();

  const statsData = await readJsonIfExists(STATS_PATH);
  if (!statsData || !statsData.gameweek) {
    console.log('[build-weekly-report] 未找到有效的 managerStats.json，跳过周报生成。');
    return;
  }

  const targetGw = Number(statsData.gameweek);
  const existing = await readJsonIfExists(OUTPUT_PATH);

  // 核心省额度逻辑：同一轮次只要已经生成过，就绝不重复调用 API
  if (
    !FORCE &&
    existing &&
    Number(existing.gameweek) === targetGw &&
    typeof existing.content === 'string' &&
    existing.content.trim().length > 0
  ) {
    console.log(`[build-weekly-report] GW${targetGw} 周报已存在（${existing.style || 'AI'}），跳过 API 调用。`);
    return;
  }

  const apiKey = resolveApiKey();
  if (!apiKey) {
    console.log('[build-weekly-report] 未配置 DS-KEY / DS_KEY / LLM_API_KEY，跳过本轮 AI 周报生成。');
    return;
  }

  const baseUrl = (process.env.LLM_BASE_URL || DEFAULT_BASE_URL).trim() || DEFAULT_BASE_URL;
  const model = (process.env.LLM_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const author = pickRandomAuthor(existing?.style);
  const { systemPrompt, userPrompt } = buildPrompts(statsData, author);

  console.log(`[build-weekly-report] 本轮随机抽中【${author.name}】，正在为 GW${targetGw} 调用模型（${model}）生成 300~500 字周报…`);
  const content = await callLlm({ apiKey, baseUrl, model, systemPrompt, userPrompt });

  const payload = {
    _generatedBy: 'scripts/build-weekly-report.js',
    _generatedAt: new Date().toISOString(),
    gameweek: targetGw,
    style: author.name,
    model,
    title: `GW${targetGw} 总结`,
    content,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
  console.log(`[build-weekly-report] 已生成 GW${targetGw} 周报（${author.name}风，${content.length} 字）-> public/data/weeklyReport.json`);
}

main().catch((err) => {
  // 不阻断主数据流水线：打印告警即可
  console.error('[build-weekly-report] 生成失败（不影响其它缓存）：', err?.message || err);
  process.exitCode = 0;
});
