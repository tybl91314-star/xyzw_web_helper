// ==UserScript==
// @name         AI之王一键消耗助手
// @namespace    http://tampermonkey.net/
// @version      1.3.5
// @description  消耗活动一键执行：招募令招募、黄金鱼竿高级捕获、开启宝箱（可选种类）。实时显示活动任务当前进度与下一档要求（如 30/80），目标设置为累计任务进度，自动补差额。
// @author       xyzw_web_helper 参考
// @match        *://*/*
// @grant        none
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  if (window.__aiKingConsumeHelperLoaded) return;
  window.__aiKingConsumeHelperLoaded = true;

  // ===================== 配置 =====================
  const CFG = {
    panelId: 'akc-panel',
    recruitBatch: 10,        // 招募每批次数
    captureBatch: 10,        // 捕获每批次数（黄金鱼竿）
    boxBatch: 100,           // 开宝箱每批个数
    // 执行间隔/限流等待在目标设置里配置（targets.interval / targets.rateWait，单位秒）
  };

  // 物品ID（与咸鱼之王协议一致）
  const ITEM = {
    RECRUIT_TICKET: 1001,    // 招募令
    ROD_NORMAL: 1011,        // 普通鱼竿
    ROD_GOLD: 1012,          // 黄金鱼竿
    BOX_WOOD: 2001,          // 木质宝箱 1分
    BOX_BRONZE: 2002,        // 青铜宝箱 10分
    BOX_GOLD: 2003,          // 黄金宝箱 20分
    BOX_PLATINUM: 2004,      // 铂金宝箱 50分
    BOX_DIAMOND: 2005,       // 钻石宝箱（不计消耗活动进度，不自动开）
    ACT_ITEM: 5261,          // 活动普通道具（玉盏）
    ACT_GOLD_ITEM: 5262,     // 活动金道具（金樽）
  };

  // 宝箱定义（key 用于多选配置）
  const BOXES = [
    { key: 'wood',     id: ITEM.BOX_WOOD,     name: '木箱',   pts: 1 },
    { key: 'bronze',   id: ITEM.BOX_BRONZE,   name: '铜箱',   pts: 10 },
    { key: 'gold',     id: ITEM.BOX_GOLD,     name: '金箱',   pts: 20 },
    { key: 'platinum', id: ITEM.BOX_PLATINUM, name: '铂金箱', pts: 50 },
  ];

  // 消耗活动任务ID
  const TASK = { RECRUIT: 1, BOX: 2, CAPTURE: 3, JAR: 4, GOLD: 5 };
  const TASK_NAMES = { 1: '招募', 2: '宝箱积分', 3: '高级捕获', 4: '收获盐罐', 5: '金砖消耗' };
  const TASK_UNITS = { 1: '次', 2: '分', 3: '次', 4: '次', 5: '' };

  // 任务档位配置（累计消耗阈值，每期消耗活动通用；来源：ConsumptionTask 配置）
  // activity_get 只返回累计进度，档位要求靠此表推算「本档/满档」
  const MISSION_TIERS = {
    1: [80, 160, 240, 320, 400, 560, 720, 880, 1040, 1200, 1440, 1680, 1920, 2160, 2400, 2720, 3040, 3360, 3680, 4000],
    2: [2000, 4000, 6000, 8000, 10000, 14000, 18000, 22000, 26000, 30000, 36000, 42000, 48000, 54000, 60000, 68000, 76000, 84000, 92000, 100000],
    3: [25, 50, 75, 125, 175, 225, 300, 375, 450, 525, 625, 725, 825, 925, 1050, 1175, 1300, 1450, 1600, 1750],
    4: [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60],
    5: [10000, 20000, 30000, 40000, 50000, 70000, 90000, 110000, 130000, 150000, 180000, 210000, 240000, 270000, 300000, 340000, 380000, 420000, 460000, 500000],
  };

  // 各任务每档的普通道具奖励（来源：悬赏活动一览表；合计 400+200+280+20+150=1050）
  const REWARD_CONFIGS = {
    1: [8, 8, 8, 8, 8, 16, 16, 16, 16, 16, 24, 24, 24, 24, 24, 32, 32, 32, 32, 32],
    2: [4, 4, 4, 4, 4, 8, 8, 8, 8, 8, 12, 12, 12, 12, 12, 16, 16, 16, 16, 16],
    3: [4, 4, 4, 8, 8, 8, 12, 12, 12, 12, 16, 16, 16, 16, 20, 20, 20, 24, 24, 24],
    4: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    5: [3, 3, 3, 3, 3, 6, 6, 6, 6, 6, 9, 9, 9, 9, 9, 12, 12, 12, 12, 12],
  };

  // 按已完成档位计算某任务累计获得的普通道具数
  function calcObtainedForTask(id, consumed) {
    const rewards = REWARD_CONFIGS[id] || [];
    const tiers = MISSION_TIERS[id] || [];
    if (!rewards.length || !consumed || consumed <= 0) return 0;
    let rounds = 0;
    for (let i = 0; i < tiers.length; i++) {
      if (consumed >= tiers[i]) rounds++; else break;
    }
    let total = 0;
    for (let i = 0; i < rounds; i++) total += rewards[i] ?? rewards[rewards.length - 1] ?? 0;
    return total;
  }
  // 累计获得的普通道具总数（5 个任务求和）
  const totalObtainedNormal = () =>
    [1, 2, 3, 4, 5].reduce((s, id) => s + calcObtainedForTask(id, taskCurrent(id)), 0);

  // 按服务端已领取档位计算累计获得的普通道具数（已领到手的才算）；解析不到返回 null
  function claimedObtainedNormal() {
    const map = claimedCountMap();
    if (!map) return null;
    let sum = 0;
    for (const id of [1, 2, 3, 4, 5]) {
      const rewards = REWARD_CONFIGS[id] || [];
      const claimed = map[id] || 0;
      for (let i = 0; i < claimed; i++) sum += rewards[i] ?? rewards[rewards.length - 1] ?? 0;
    }
    return sum;
  }

  // 从活动数据解析「已领取档位数」（服务端事实）。
  // 游戏界面「累计招募160次 / 1000/160」中的 160 = 下一档可领门槛，低于它的档位必然已领取。
  // 例：招募 next=160 → 已领1档(80) → 8个道具；捕获 next=175 → 已领4档(25/50/75/125) → 4+4+4+8=20个。
  // 兼容两种字段语义：A) 值=已领取档数（小整数）  B) 值=下一档门槛（在档位表中）
  // 并用「已领数 ≤ 已完成数」做强校验（不可能领到未完成的档位），所有可行候选都记录用于诊断。
  const claimCandidates = []; // 本轮扫描发现的全部可行候选（诊断用）
  let claimCandidatesDumped = false;
  // 【精确规则】record 字段 = 领取记录：key = (任务ID-1)*20 + 档位序号(1-based)，值 = 领取时间戳
  // 实测：1→招募第1档；21→宝箱第1档；41~44→捕获第1~4档；61,62→盐罐第1~2档
  function claimedFromRecord() {
    const rec = state.activity?.record;
    if (!rec || typeof rec !== 'object') return null;
    const out = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let hit = 0;
    for (const k of Object.keys(rec)) {
      const K = Number(k);
      if (!Number.isFinite(K) || K < 1) continue;
      const taskId = Math.ceil(K / 20);
      if (taskId < 1 || taskId > 5) continue;
      const tier = K - (taskId - 1) * 20;
      if (tier < 1 || tier > 20) continue;
      out[taskId] = Math.max(out[taskId], tier); // 领取是连续的，取最大档序号
      hit++;
    }
    // 校验：已领数不能超过已完成数
    for (const id of [1, 2, 3, 4, 5]) {
      const tiers = MISSION_TIERS[id] || [];
      if (out[id] > tiers.filter((t) => taskCurrent(id) >= t).length) return null;
    }
    return hit ? out : null;
  }
  function claimedCountMap() {
    const a = state.activity;
    if (!a || typeof a !== 'object') return null;
    // 0) record 领取记录（精确规则，最优先）
    const fromRecord = claimedFromRecord();
    if (fromRecord) {
      fromRecord.__src = 'record领取记录';
      return fromRecord;
    }
    const build = (m, requireObj, sourceKey) => {
      const keys = Object.keys(m).filter((n) => Number(n) >= 1 && Number(n) <= 5);
      if (keys.length < 3) return null; // 至少覆盖 3 个任务才算候选
      const out = {};
      for (const n of keys) {
        const id = Number(n);
        const tiers = MISSION_TIERS[id] || [];
        const completed = tiers.filter((t) => taskCurrent(id) >= t).length;
        const e = m[n];
        if (requireObj && (typeof e !== 'object' || !e)) return null;
        const raw = (e && typeof e === 'object')
          ? (e.num ?? e.count ?? e.claimed ?? e.claimNum ?? e.getNum ?? e.gotNum ?? e.tier ?? e.target ?? e.need ?? e.condition ?? e.cur ?? 0)
          : Number(e) || 0;
        const N = Number(raw) || 0;
        let claimed;
        if (N === 0) claimed = 0;                                       // 都没领
        else if (N <= tiers.length) claimed = N;                        // 语义A：已领档数
        else if (tiers.includes(N)) claimed = tiers.indexOf(N);         // 语义B：下一档门槛
        else return null;                                               // 语义不明 → 候选作废
        if (claimed > completed) return null;                           // 领过未完成档位？不可能 → 作废
        out[id] = claimed;
      }
      out.__src = sourceKey;
      return out;
    };
    claimCandidates.length = 0;
    const objs = Object.keys(a).filter((k) => a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]));
    // 1) 名字像奖励/领取的字段（最可信）
    for (const k of objs.filter((k) => /reward|prize|claim|receive|got|bonus/i.test(k))) {
      const r = build(a[k], false, k);
      if (r) claimCandidates.push(r);
    }
    // 2) 其他按任务1~5键控的字段
    for (const k of objs.filter((k) => !/^task/i.test(k))) {
      const r = build(a[k], false, k);
      if (r) claimCandidates.push(r);
    }
    // 3) 兜底：task 条目本身带 target/need（= 下一可领档门槛，如 {cur:1000, target:160}）
    const tm = taskMap();
    if (Object.keys(tm).length >= 3) {
      const r = build(tm, true, '(task条目target)');
      if (r) claimCandidates.push(r);
    }
    if (!claimCandidates.length) return null;
    // 选择：优先奖励类命名的来源；并列时取已领档数之和更大的候选（更接近"已领真相"）
    claimCandidates.sort((x, y) => {
      const sx = /reward|prize|claim|receive|got|bonus/i.test(x.__src) ? 0 : 1;
      const sy = /reward|prize|claim|receive|got|bonus/i.test(y.__src) ? 0 : 1;
      if (sx !== sy) return sx - sy;
      const sum = (c) => [1, 2, 3, 4, 5].reduce((s, id) => s + (c[id] || 0), 0);
      return sum(y) - sum(x);
    });
    return claimCandidates[0];
  }

  // 错误码
  const ERR = {
    400010: '物品数量不足',
    200400: '触发服务器限流',
    200160: '模块未开启',
    200020: '服务器开小差了',
    3200020: '档位条件未满足（服务器门槛高于当前进度）',
  };
  // 限流类错误码：遇到后等待重试；其余错误一律停止
  // 400340 = 请求过于频繁（开箱/查活动连续快速请求时服务器返回），与 200400 同类
  const RATE_LIMIT_CODES = [200400, 400340];

  // 资源图标（base64 内嵌，来源：xyzw_web_helper public/resource-icons）
  const ICON = {
    1001: 'data:image/png;base64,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',
    1011: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAMAAAC5zwKfAAAABGdBTUEAALGPC/xhBQAAAAFzUkdCAK7OHOkAAAFfUExURQAAAEgIIEgIH0YGHS0GFS8FFUYIHzEJGDIHFy4HFEIBGScGEkEBGD8FGkcHIEcIH0QFHEcGHT8BFwYBAksNJBYFCysGEzYEFTAGFSIFEFAVKFggL2k4P42JFlpPTI2dmYOJiUQAFkQCHEkIIUwOJVAaLT8AEk4UKYmWk6mDWZCinVxWUIaRkIyZllorPYWNjFYhNHFgaF40RF1eVIpTPFlDRoCDhODQxnd/gJNfQk4kMXZqcGtRXFIHIlItOHlydm1YYX16fWI7SlQ4P66KXGdrZGNiXDYACmZBUEIQItbHv5SrpVoWK+TWzGFaWEwBG2dKVWMrMr60iMm+t6mno+vg1PHo23A7O39IObSzrXhNTfv36JxsSZucmp2EbLangcG1r2xzbJR3ZJq0rMrGk6eGioBZV4xsXdDPmKqWdo9ocbGVlph1e7iXYsGpp4hbZqN5UsrTyJ6QkAAEFQAAADGZCdgAAAB1dFJOUwBwn44vSloLIxfcPPGq77aAzsFT426ay7WFzOno////////////////////////////////////////////////////////////////////////////////////////////////////////////////////AOdS3doAAArxSURBVFjD7FdpU+JKG5UdEQQsa+bWzC2S7iSdGLIDYUlMWBzZRNkRUHFfx5m58/8/vA3M4lxQvr4fbltlQdI5OX3O6acf1tb+G/+N/9fh9jpD76OO9VXz/A5XxOFyrJi17ogixI5uGRB0+t6Yt+HaApBRpCLjfGtWJBxkc6ObTq9/rmow4H1lns8bBbRWNGVeNJjwqyt1BSCt5W19OO7XGuMhaTBg6Xp8jm1KMQscccWpCoLO1wQBUFILAs/z+mNFqXz+TvCyBPxL4AJI0jkC/5kMYlQtuExsvwtAzeYIniCNCrsViWyVaZUTBcW5CMdKuaomc3xBQYDlripgCaCfVoqGyBOc3VSosHcuOsqLRBP+aYwnAIoZ7vzpSOFVKrDh2SxW2OgS7yJls06IslGkAs6NnxdDikCocONlAkJAUYVurT82kQadmNkHhOiNRTwvM2CFekGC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',
    1012: 'data:image/png;base64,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',
    2001: 'data:image/png;base64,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',
    2002: 'data:image/png;base64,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',
    2003: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAMAAAC5zwKfAAAABGdBTUEAALGPC/xhBQAAAAFzUkdCAK7OHOkAAAIBUExURQAAABABARgDAw0CAhMDAhoCAh4BAQEAABMAAGQmGQAAAH09D5hZFkEQDgAAAAAAAEldbE8UDEEJCUgzN00SCyEEBFEUC08YEEQPDVIWC0kUDUoPCTkODn5JHrN8IXIzD1wgEMKGIlgcDkUJCWIkEm0uE3g5JgsAAE5yg0s9RItNFUUuNUdEUUsiH7R6INmnLCZdcs2BEZlZN0ymx/2/LOSmF2orG5ZWNm8wHh5NZF0gEXU2IY1NMP3eQpRUNMl+EohHLYREEIJDKGAiFjiAnXY4ElEVDk675EuoyvDzCDAzQWcqDkKOrvy8K0ukxZBQM7x7GEKkz3w8J7FtEZpZNlIxLsR5EXAzDlcbEZ9cEYxRFZdTDy4+Tfa4KFIlIqZpFqpjDydfiYxKJblxEChWbUeWtv/DLDUoMn8+HjqHpUc/RkuHoUWbu6BbMaxhNkROWkqdvEigwmQ1Jjl0jZdRLFspH0l5knZEEms7Iy5HW/zNNUu96R9ddeCiGcWJFvzYPsyVHEAgJS1PY5djJFdbXFNLTNeZHkyx1lI+OY5JDUFidIhaHOmuJ9yeG0cKCW9HMT1sg/zUOU223PK0JbVvH49xDu3HOV09MmZPQsSVLbytCs+SFmt2aqptIn5YOca+CkWz4tHMCvT4Bs+oM9rWCeDkDK2YC9ytLejpBVaHlwAAAGNfaboAAACrdFJOUwA8GREvIwpZBP5F//2yTVP+lmH+gHLx3KHmxNCM/f7f0v22Te3x/mL+1djm7+zU7v//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////AKjaAaoAAAtpSURBVFjD7JbpUxprFsYTNVYoSBWKMxoTd8cy2ww00LTdgNBNty37IrLIoiiigLIJKsZ9x33fosnNdmf+y3nf9sYx8c4kt+58zPnCF/pX5zzPeU73vXs/62f9rP93lT6431RRVlVVXnTv4Z+nlZQ11tfVPa89+7XheX3940dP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',
    2004: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAMAAAC5zwKfAAAABGdBTUEAALGPC/xhBQAAAAFzUkdCAK7OHOkAAAFTUExURQAAACAEBEkWFQEAACAEBBkCAksaGgAAACEFBRoAAEYSEhACAkkUFD8NDUoXF0AODlIoJzkKCkcMDFo9O2pNTGA2NlUmJRABAXheXX5oZmxkYX4cJltjYX6Lh00bHE4lJZ6hoU8uLVVJR3F5dlNBQKNuzllgXlZTUVI3NmA+PVUpKFgvMICOiVZZV24va1g5OJmbmpNkuHiBfWlLSXBTUmBHRlsiO0kQD2MrR24maaJwysPU0FdeXF81NnyIhNB76Il9fXpjY1QdLGZAQ3VbWsDPzKKlpG5qaGZTUXJzcGw5WZONjIJxcPHyCJeUko6FhGcmWoV3dZppvn9paoyYlHQ/b1tbWZNdvm1hX6esqoZQmK61tbfDwMN43q1zzn9Ig2paWXNOHpBYoY9csNzXC+flBV9nZbGcCfX2AnhTZ41yGc3DCr6wD56MH2FgZwABFAAAAM/SfmUAAABxdFJOUwBD5k4sINtYEgeuN8l18pfqg13w6N7JZuPv+f////////////////////////////////////////////////////////////////////////////////////////////////////////////////8A4F0mPQAACv1JREFUWMPslutT2loXxqujjFIvrVWnZybs7IRIsrPBBBKSFAhNSLhHKDdfEESweuz1/P8f37WxtbY97+300ztz1vjBccZf1trPep69nzz5u/6u/8faXts/Pvrt5fFOfHdj69dxB/H1Z7918GyKu9HhUSx+sPGLvHWiuj7Gkxke6l5I0V7sV3BrcTtWKsmaGk5rfuAavtfxfgG4FbfXYwLHcSlZUcNBW+9ERmCu/2Xe5s4zsSTyKSByGVrrhMTNRx18uP+Xmnt68HzPFgKrZYmZTIoTVd+M2mm9hoEY3/4fYRu78eOjw7Db6Ya01aIaAwZU7WCs+wQF7Zc7m/8NZm1tk315+2B9j5rtGmbV7nqu41TOOYkQEXm1YcP1TBVH8f+0uk+fHx+/PDw+ju/HK5WKRRVCBjrGnSD0Jk7rwiKS62ZEFAJx4LldfLT75N+Mvba/c/QSF2c1rLc9HzlvL1qWoGjUn03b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',
    diamond: 'data:image/png;base64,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',
  };

  // ===================== 状态 =====================
  const state = {
    running: false,
    abort: false,      // 非限流错误时置 true，中止所有后续任务
    role: null,        // { items, gold, diamond, ... }
    activity: null,    // 消耗活动对象
    wsOk: false,
  };

  // 用户目标（持久化）：目标 = 累计任务进度（含已完成的）
  const DEFAULT_TARGETS = {
    recruit: 0, capture: 0, boxPoints: 0,
    boxTypes: ['wood', 'bronze', 'gold', 'platinum'],
    interval: 1,   // 每批命令间隔（秒）
    rateWait: 5,   // 限流后等待（秒）
    actNormalId: 0,    // 普通活动道具ID（自动从活动数据识别，设置弹框手动改后不再自动）
    actGoldId: 0,      // 金活动道具ID（0=未设置）
    actManual: false,  // true=用户手动设置过道具ID，跳过自动识别
  };
  let targets = loadTargets();
  function loadTargets() {
    try {
      const t = { ...DEFAULT_TARGETS, ...JSON.parse(localStorage.getItem('akc_targets') || '{}') };
      if (!Array.isArray(t.boxTypes)) t.boxTypes = [...DEFAULT_TARGETS.boxTypes];
      // 一次性迁移：铂金宝箱默认勾选（老用户已保存的勾选也补上）
      if (!localStorage.getItem('akc_ptmig1') && !t.boxTypes.includes('platinum')) {
        t.boxTypes = [...t.boxTypes, 'platinum'];
        localStorage.setItem('akc_ptmig1', '1');
      }
      return t;
    } catch (e) { return { ...DEFAULT_TARGETS, boxTypes: [...DEFAULT_TARGETS.boxTypes] }; }
  }
  function saveTargets() {
    localStorage.setItem('akc_targets', JSON.stringify(targets));
  }

  // ===================== 通信 =====================
  const getWs = () => window.ws || window.h5websocket?.ws || null;

  function decodeBon(data) {
    const utils = window.g_utils;
    if (!utils?.bon?.decode || data == null) return null;
    try {
      if (data instanceof Uint8Array) return utils.bon.decode(data);
      if (data instanceof ArrayBuffer) return utils.bon.decode(new Uint8Array(data));
      if (ArrayBuffer.isView(data)) {
        return utils.bon.decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      }
      if (typeof data === 'object' && data.type === 'Uint8Array' && Array.isArray(data.values)) {
        return utils.bon.decode(new Uint8Array(data.values));
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  // 从响应中提取解码后的 body
  function extractBody(resp) {
    const candidates = [resp?.body, resp?._rawData, resp];
    for (const c of candidates) {
      if (c == null) continue;
      if (c instanceof Uint8Array || ArrayBuffer.isView(c) || c instanceof ArrayBuffer ||
          (typeof c === 'object' && c.type === 'Uint8Array')) {
        const d = decodeBon(c);
        if (d) return d;
      } else if (typeof c === 'object') {
        return c;
      } else if (typeof c !== 'object') {
        break;
      }
    }
    return resp;
  }

  async function gameCall(cmd, params = {}) {
    const ws = getWs();
    if (!ws?.sendAsync) throw new Error('游戏未连接（未找到 window.ws）');
    const msg = window.g_utils?.bon?.encode
      ? { ack: 0, body: window.g_utils.bon.encode(params), cmd, seq: Date.now(), time: Date.now() }
      : { ack: 0, cmd, params, seq: Date.now(), time: Date.now() };
    msg.__akcSelf = true; // 标记脚本自身调用，嗅探器跳过（游戏自己发的同命令仍会被记录）
    const resp = await ws.sendAsync(msg);
    const code = resp?.code ?? 0;
    const body = extractBody(resp);
    if (code !== 0) {
      const err = new Error(ERR[code] || `命令失败 code=${code} (${cmd})`);
      err.code = code;
      throw err;
    }
    mergeRoleItems(body);
    return body;
  }

  // 响应里带 role.items 时合并进本地背包（开箱/领取/招募等响应都带最新物品数量，
  // 这样无需每批都 role_getroleinfo 也能拿到准确实时库存，降低请求频率防 400340）
  function mergeRoleItems(body) {
    const items = body?.role?.items;
    if (!items || typeof items !== 'object') return;
    if (!state.role) state.role = {};
    if (!state.role.items || typeof state.role.items !== 'object') state.role.items = {};
    for (const [k, v] of Object.entries(items)) {
      const q = Number(v && typeof v === 'object' ? v.quantity : v);
      if (!Number.isFinite(q)) continue;
      const key = Object.prototype.hasOwnProperty.call(state.role.items, k) ? k
        : Object.prototype.hasOwnProperty.call(state.role.items, String(k)) ? String(k) : k;
      if (state.role.items[key] && typeof state.role.items[key] === 'object') state.role.items[key].quantity = q;
      else state.role.items[key] = { quantity: q };
    }
  }

  // ===================== 协议嗅探（记录游戏内按钮触发的命令，用于抓领取接口）=====================
  const SNIFF_SKIP = new Set([
    'role_getroleinfo', 'activity_get', 'hero_recruit', 'artifact_lottery',
    'item_openbox', 'system_buygold', 'heartbeat', 'ping',
  ]);
  // 从游戏自己发的领取消息中捕获参数形态，校准自动领取
  function captureClaimShape(dec) {
    try { log(`[领取嗅探] activity_claimtaskreward 原始参数 ${JSON.stringify(dec)}`, 'warn'); } catch (e) { /* ignore */ }
    if (!dec || typeof dec !== 'object') return;
    const entries = Object.entries(dec).filter(([, v]) => Number.isFinite(Number(v)));
    if (!entries.length) return;
    // 形态A：{taskId(或task/type), index/num/tier/id} —— 第二个字段是档位序号
    const tEntry = entries.find(([k]) => /^(taskId|task|type)$/i.test(k));
    if (tEntry) {
      const taskId = Number(tEntry[1]);
      if (taskId >= 1 && taskId <= 5) {
        const idxEntry = entries.find(([k]) => k !== tEntry[0]);
        if (idxEntry) {
          const val = Number(idxEntry[1]);
          const cur = taskCurrent(taskId);
          const done = (MISSION_TIERS[taskId] || []).filter((t) => cur >= t).length;
          let base = null;
          if (val >= 0 && val < Math.max(done, 1)) base = 0;
          else if (val >= 1 && val <= Math.max(done, 1)) base = 1;
          if (base !== null) {
            claimShape = { field: idxEntry[0], base, template: { ...dec } };
            log(`[领取参数捕获] ${JSON.stringify(dec)} → 已校准自动领取（taskId + ${idxEntry[0]}，${base ? '1基' : '0基'}）✅`, 'ok');
            return;
          }
        }
      }
    }
    // 形态B：单字段复合序号 key=(任务ID-1)×20+档位(1基)，与活动数据 record 的 key 规则一致
    for (const [field, rawVal] of entries) {
      const val = Number(rawVal);
      if (val >= 1 && val <= 100) {
        const taskId = Math.ceil(val / 20);
        const idx = val - (taskId - 1) * 20 - 1; // 0基档位
        if (taskId >= 1 && taskId <= 5 && idx >= 0 && idx < 20) {
          claimShape = { field, base: 1, composite: true, template: { ...dec } };
          log(`[领取参数捕获] ${JSON.stringify(dec)} → 复合序号形态（${field}=(任务-1)×20+档位）✅`, 'ok');
          verifyGameClaim(val);
          return;
        }
      }
    }
    log('[领取参数捕获] 未能自动识别参数含义（原始参数已在上方 [领取嗅探] 记录），请把这条日志发给助手分析', 'warn');
  }
  // 验证游戏自己的领取是否真的成功：几秒后重查活动数据，看该行号是否出现在 record 里。
  // 游戏成功 → 脚本用相同参数却被拒，问题在请求本身；游戏也失败 → 服务器侧该档不可领（门槛与表不一致/显示残留）
  function verifyGameClaim(missionId) {
    setTimeout(async () => {
      try {
        await refreshActivity();
        const rec = (state.activity && state.activity.record) || {};
        const hit = rec[String(missionId)] != null || rec[missionId] != null;
        const taskId = Math.ceil(missionId / 20);
        const tier = missionId - (taskId - 1) * 20;
        if (hit) {
          log(`[领取验证] 游戏点击 missionId=${missionId} 后 record 中已出现 → 游戏领取成功。脚本用相同参数却被拒，需对比请求差异`, 'warn');
        } else {
          log(`[领取验证] 游戏点击 missionId=${missionId}（${TASK_NAMES[taskId]}第${tier}档）后 record 中没有它 → 游戏自己的领取同样被服务器拒绝。说明这一档在服务器侧不可领（服务器门槛与Excel不一致，或面板红!是残留显示）`, 'warn');
        }
      } catch (e) { /* ignore */ }
    }, 3000);
  }
  function sniffMsg(msg) {
    try {
      if (!msg || typeof msg !== 'object' || !msg.cmd) return;
      if (msg.__akcSelf) return; // 脚本自身的调用不记录
      if (SNIFF_SKIP.has(msg.cmd)) return;
      let body = msg.body ?? msg.params;
      let dec = decodeBon(body);
      if (!dec && body && typeof body === 'object' && !(body instanceof Uint8Array)) dec = body;
      // 游戏内手动领取 → 捕获参数形态，校准自动领取
      if (msg.cmd === 'activity_claimtaskreward') captureClaimShape(dec);
      let extra = '';
      if (dec && typeof dec === 'object' && Object.keys(dec).length) {
        try { extra = ' ' + JSON.stringify(dec); } catch (e) { /* ignore */ }
      } else if (body instanceof Uint8Array && body.length) {
        try { extra = ' <bin:' + btoa(String.fromCharCode(...body)) + '>'; } catch (e) { /* ignore */ }
      }
      log(`[嗅探] ${msg.cmd}${extra}`, 'warn');
    } catch (e) { /* ignore */ }
  }
  function installSniffer() {
    const ws = getWs();
    if (!ws || ws.__akc_sniffed) return;
    ws.__akc_sniffed = true;
    if (typeof ws.sendAsync === 'function') {
      const origAsync = ws.sendAsync.bind(ws);
      ws.sendAsync = function (msg, ...rest) { sniffMsg(msg); return origAsync(msg, ...rest); };
    }
    if (typeof ws.send === 'function') {
      const origSend = ws.send;
      ws.send = function (msg, ...rest) { sniffMsg(msg); return origSend.call(this, msg, ...rest); };
    }
    log('协议嗅探已开启：游戏内点按钮后查看日志中的 [嗅探] 记录', 'warn');
  }

  // ===================== 数据查询 =====================
  const itemCount = (id) =>
    state.role?.items?.[id]?.quantity ?? state.role?.items?.[String(id)]?.quantity ?? 0;
  // 协议字段：role.diamond = 金砖，role.gold = 金币（注意区分！）
  const goldBrickAmount = () => state.role?.diamond ?? 0;

  // 在 activity_get 响应中查找包含任务1~5的消耗活动（兼容多种层级）
  function findConsumeActivity(body) {
    const pools = [body?.activity?.commonActivityInfo, body?.commonActivityInfo, body];
    for (const pool of pools) {
      if (!pool || typeof pool !== 'object') continue;
      const foundEntry = Object.entries(pool).find(([k, a]) => {
        if (!a || typeof a !== 'object') return false;
        return Object.keys(a).some((k) => {
          if (!/^task/i.test(k)) return false;
          const v = a[k];
          return v && typeof v === 'object' && Object.keys(v).some((n) => Number(n) >= 1 && Number(n) <= 5);
        });
      });
      if (foundEntry) {
        // 包装层的键通常就是活动ID（如 commonActivityInfo: {"2609251": {...}}），记下来供领取接口使用
        const kid = Number(foundEntry[0]);
        if (Number.isFinite(kid) && kid > 0) {
          if (state.activityId && state.activityId !== kid) log(`[活动ID] 变化 ${state.activityId} → ${kid}，领取存档将重置`, 'warn');
          state.activityId = kid;
        }
        return foundEntry[1];
      }
    }
    // 兜底：从响应原文里搜 activityId 字段
    if (!state.activityId) {
      try {
        const m = JSON.stringify(body).match(/"activityId"\s*:\s*(\d+)/);
        if (m) state.activityId = Number(m[1]);
      } catch (e) { /* ignore */ }
    }
    return null;
  }

  // 从活动对象中取任务进度表：兼容 task 为 {1: 30} 或 {1: {cur:30, target:80}} 等结构
  function taskMap() {
    const a = state.activity;
    if (!a) return {};
    for (const k of Object.keys(a)) {
      if (!/^task/i.test(k)) continue;
      const v = a[k];
      if (v && typeof v === 'object' && Object.keys(v).length) return v;
    }
    return {};
  }

  // 单个任务条目解析：返回 { cur, target }
  function parseTaskEntry(v) {
    if (typeof v === 'number') return { cur: v, target: 0 };
    if (v && typeof v === 'object') {
      const cur = Number(v.cur ?? v.current ?? v.progress ?? v.num ?? v.value ?? v.count ?? 0) || 0;
      const target = Number(v.target ?? v.total ?? v.goal ?? v.max ?? v.need ?? v.condition ?? 0) || 0;
      return { cur, target };
    }
    return { cur: 0, target: 0 };
  }

  // 任务当前进度
  const taskCurrent = (id) => {
    const m = taskMap();
    const entry = m[id] ?? m[String(id)];
    const p = parseTaskEntry(entry);
    if (p.cur) return p.cur;
    // 进度可能单独存在（如 taskProgress）
    const a = state.activity;
    const prog = a?.taskProgress?.[id] ?? a?.taskProgress?.[String(id)];
    return Number(prog) || 0;
  };

  // 任务下一档要求（按本地档位表推算，如 30 -> 80）
  const taskGoal = (id) => {
    const cur = taskCurrent(id);
    const tiers = MISSION_TIERS[id] || [];
    const next = tiers.find((t) => t > cur);
    return next || 0; // 0 表示已满档
  };
  // 任务最终档位（满档要求）
  const taskFinalGoal = (id) => {
    const tiers = MISSION_TIERS[id] || [];
    return tiers.length ? tiers[tiers.length - 1] : 0;
  };

  // 限流类警告节流（15 秒内同一来源只提示一次，避免刷屏）
  const lastWarnTs = {};
  function throttledWarn(key, msg) {
    const now = Date.now();
    if (now - (lastWarnTs[key] || 0) < 15000) return;
    lastWarnTs[key] = now;
    log(msg, 'warn');
  }

  async function refreshRole() {
    try {
      const body = await gameCall('role_getroleinfo');
      state.role = body?.role || body || null;
    } catch (e) {
      if (RATE_LIMIT_CODES.includes(e.code)) throttledWarn('role', '刷新角色触发限流，稍后自动重试');
      else log('刷新角色信息失败: ' + e.message, 'err');
    }
  }

  // ===================== 目标自动同步 =====================
  // 招募/高级捕获/宝箱积分的目标默认=「下一档要求值」（当前进度之后的第一个档位门槛），
  // 活动加载后与每次执行收尾各自动设置一次；满档（无下一档）时保持原值不动。
  function nextTierValue(id) {
    const cur = taskCurrent(id);
    return (MISSION_TIERS[id] || []).find((t) => t > cur) || 0;
  }
  // 目标下拉框：选项 = 档位表中 >= 下一档的所有档位；当前目标值不在列表时追加保底
  const TARGET_SELS = [
    ['akc-t-recruit', TASK.RECRUIT, 'recruit'],
    ['akc-t-capture', TASK.CAPTURE, 'capture'],
    ['akc-t-box', TASK.BOX, 'boxPoints'],
  ];
  function syncTargetOptions() {
    for (const [selId, taskId, key] of TARGET_SELS) {
      const sel = document.getElementById(selId);
      if (!sel) continue;
      const next = nextTierValue(taskId);
      const cur = Number(targets[key]) || 0;
      let opts = next > 0 ? (MISSION_TIERS[taskId] || []).filter((t) => t >= next) : [];
      if (cur > 0 && !opts.includes(cur)) { opts.push(cur); opts.sort((a, b) => a - b); }
      if (!opts.length) opts = [cur || 0];
      // 仅在选项集合变化时重建，避免刷新打断用户正在展开的下拉
      const sig = opts.join(',') + '|' + cur;
      if (sel.__akcSig !== sig) {
        sel.__akcSig = sig;
        sel.innerHTML = opts.map((t) =>
          `<option value="${t}">${fmt(t)}${t === next ? '（下一档）' : ''}</option>`).join('');
      }
      sel.value = String(cur || opts[0]);
      if (sel.selectedIndex < 0) sel.selectedIndex = 0;
    }
  }
  function syncTargetInputs() {
    syncTargetOptions();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v || ''); };
    set('akc-t-recruit', targets.recruit);
    set('akc-t-capture', targets.capture);
    set('akc-t-box', targets.boxPoints);
  }
  function autoSyncTargets() {
    if (!state.activity) return;
    const map = [['recruit', TASK.RECRUIT], ['capture', TASK.CAPTURE], ['boxPoints', TASK.BOX]];
    const ch = [];
    for (const [key, id] of map) {
      const v = nextTierValue(id);
      if (v > 0 && Number(targets[key]) !== v) {
        targets[key] = v;
        ch.push(`${TASK_NAMES[id]}→${v}`);
      }
    }
    if (ch.length) {
      saveTargets();
      syncTargetInputs();
      log(`[目标] 已自动设为下一档：${ch.join('  ')}`, 'ok');
    }
  }

  async function refreshActivity() {
    try {
      const body = await gameCall('activity_get');
      state.activityRaw = body;
      state.activity = findConsumeActivity(body);
      if (state.activity && !state.autoSynced) {
        state.autoSynced = true;
        autoSyncTargets(); // 首次拿到活动数据：目标默认设为下一档
      }
      return true;
    } catch (e) {
      if (RATE_LIMIT_CODES.includes(e.code)) throttledWarn('activity', '刷新活动触发限流，稍后自动重试');
      else log('刷新活动进度失败: ' + e.message, 'err');
      return false;
    }
  }

  // 执行前强制拿到一次成功的服务器进度（activity_get 成功即返回当前真实进度）。
  // 基准过时（上次收尾刷新被限流/手动开过箱）会导致整轮多开、恰好超过目标档位。
  async function ensureFreshBaseline() {
    for (let i = 0; i < 3; i++) {
      if (await refreshActivity()) return true;
      log(`进度基准刷新失败（第${i + 1}次），1秒后重试…`, 'warn');
      await sleep(1000);
    }
    return false;
  }

  // 收尾：正常结束/手动停止/限流/报错后，自动重试刷新服务器真实进度，保证下次执行起点不漂移
  async function finalRefreshProgress() {
    for (let i = 0; i < 3; i++) {
      await refreshAll();
      if (state.activity) { log('已刷新服务器真实进度', 'ok'); return true; }
      log(`收尾进度刷新失败（第${i + 1}次），1秒后重试…`, 'warn');
      await sleep(1000);
    }
    log('收尾进度刷新未成功，下次执行前会再次强制刷新基准', 'warn');
    return false;
  }

  // ===================== 活动道具自动识别 =====================
  // 深度扫描对象中 key 含 item 且值在 52xx 段的物品ID，记录路径
  function scanItemIds(obj, path = '', out = [], depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 12) return out;
    if (Array.isArray(obj)) { obj.forEach((v) => scanItemIds(v, path, out, depth + 1)); return out; }
    for (const [k, v] of Object.entries(obj)) {
      const p = path ? path + '.' + k : k;
      const n = Number(v);
      if (/item/i.test(k) && Number.isInteger(n) && n >= 5200 && n < 5400) {
        out.push({ id: n, path: p });
      }
      if (v && typeof v === 'object') scanItemIds(v, p, out, depth + 1);
    }
    return out;
  }

  // 从活动数据自动识别 普通/金活动道具ID
  // 规则：普通+1=金（5261/5262、5287/5288 均符合）。任一来源认出一个，另一个即可推出。
  async function autoDetectActItems() {
    if (targets.actManual) return;
    const scored = new Map(); // itemId -> 权重（来源越可靠权重越高）
    const add = (hits, w) => hits.forEach((h) => scored.set(h.id, (scored.get(h.id) || 0) + w));
    // 来源1：activity_get 原始数据（悬赏奖励道具）
    add(scanItemIds(state.activityRaw || {}), 1);
    // 来源2：珍宝阁/抽奖信息（普通/金道具的消耗入口，权重更高）
    try {
      const lot = await gameCall('activity_getlotteryinfo');
      if (lot) add(scanItemIds(lot), 3);
    } catch (e) { /* 协议不可用则忽略 */ }

    const ids = [...scored.keys()].sort((a, b) => a - b);
    let normal = 0, gold = 0;
    if (ids.length) {
      // 优先找相邻成对（普通n + 金n+1），按权重和取最高的一对
      let best = null;
      for (const n of ids) {
        if (scored.has(n + 1)) {
          const w = scored.get(n) + scored.get(n + 1);
          if (!best || w > best.w) best = { n, w };
        }
      }
      if (best) {
        normal = best.n; gold = best.n + 1;
      } else {
        // 没有成对出现：取权重最高的当普通，金=普通+1
        const top = [...scored.entries()].sort((a, b) => b[1] - a[1])[0][0];
        normal = top; gold = top + 1;
      }
    }
    if (normal) {
      targets.actNormalId = normal;
      targets.actGoldId = gold;
      saveTargets();
      log(`[道具识别] 普通=${normal}（持有${fmt(itemCount(normal))}） 金=${gold}（持有${fmt(itemCount(gold))}）✅ 自动识别（普通+1=金）`, 'ok');
    } else {
      log('[道具识别] 活动数据中未识别到 52xx 道具，可在⚙设置手动选择', 'warn');
    }
    updateUI();
  }

  // ===================== 悬赏奖励自动领取 =====================
  // 领取命令 activity_claimtaskreward，真实形态（已实测验证）：
  //   { activityId: <活动ID>, missionId: (任务ID-1)*20 + 档位(1基) }  与活动数据 record 的 key 规则一致
  // 注意：内部档位序号 tierIdx 是 0 基，所以 composite 换算 base=1（missionId = (任务-1)*20 + tierIdx + 1）
  // 默认直接内置该形态，无需校准；游戏内真实点击的参数仍会被嗅探学习（可覆盖内置默认）。
  // 【铁律】绝不盲发探测请求——错误参数服务器每次都会拒绝，游戏就弹一次「出了点小问题」。
  let claimShape = { field: 'missionId', base: 1, composite: true, template: {}, builtin: true };

  const activityId = () => {
    const a = state.activity;
    return a?.id ?? a?.activityId ?? a?.aid ?? null;
  };
  // 活动真实 ID：优先包装层键值，其次领取参数模板里的 activityId
  function curActivityId() {
    return activityId() ?? state.activityId ?? (claimShape?.template ? (Number(claimShape.template.activityId) || null) : null);
  }

  // 领取单个任务的某一档；成功 true，失败 false（不记账，状态以服务器 record 为准），限流抛出。
  let lastClaimParams = null;
  async function claimOne(taskId, tierIdx) {
    if (!claimShape) return false;
    state.lastClaimErrCode = null;
    const aid = state.activityId ?? (claimShape.template ? (Number(claimShape.template.activityId) || null) : null);
    if (!aid) {
      if (!state.claimAidMissing) {
        state.claimAidMissing = true;
        log('[领取] 未能确定活动ID（activityId），本次跳过自动领取；请在游戏内点一次领取让脚本学习参数', 'warn');
      }
      return false;
    }
    try {
      const val = claimShape.composite
        ? (taskId - 1) * 20 + (tierIdx + claimShape.base)
        : tierIdx + claimShape.base;
      // 以捕获的原始参数为模板重放（保留其他字段），并注入当前活动ID、替换档位字段
      const params = { ...(claimShape.template || {}), activityId: aid, [claimShape.field]: val };
      if (!claimShape.composite) params.taskId = taskId;
      lastClaimParams = params;
      const rbody = await gameCall('activity_claimtaskreward', params);
      // 采样一次成功响应：若服务器对「重复领取」也返回 code=0，响应体里不会有奖励信息，可据此识破假成功
      if (!state.claimBodyDumped) {
        state.claimBodyDumped = true;
        try {
          const js = JSON.stringify(rbody) || '';
          log(`[领取响应采样] ${js.slice(0, 300)}${js.length > 300 ? '…(截断)' : ''}`, 'warn');
        } catch (e) { /* ignore */ }
      }
      return true;
    } catch (e) {
      if (RATE_LIMIT_CODES.includes(e.code)) throw e;
      state.lastClaimErrCode = e.code;
      // 失败如实上报：不标记已领（网络抖动/服务器繁忙导致的失败下次还能重试），避免漏领
      log(`[领取] ${TASK_NAMES[taskId] || taskId} 第${tierIdx + 1}档未领到: ${e.message}（发送参数 ${JSON.stringify(lastClaimParams)}）`, 'warn');
      return false;
    }
  }

  // 领取所有可领的悬赏奖励（零记账，一切以服务器实时数据为准）：
  // 查询 activity_get → 用 record 精确算出「进度已达且未领」的档位 → 逐档领取 → 再查询 → 还有就继续（最多3轮）
  let claimMapDumped = false;
  // 实时计算待领取档位：record 的 key = (任务ID-1)*20+档位(1基)，有 key 即已领
  function pendingClaims() {
    const rec = state.activity?.record || {};
    const out = [];
    for (const id of [1, 2, 3, 4, 5]) {
      const cur = taskCurrent(id);
      const tiers = MISSION_TIERS[id] || [];
      const done = tiers.filter((t) => cur >= t).length;
      for (let i = 0; i < done; i++) {
        const key = (id - 1) * 20 + i + 1;
        if (rec[key] || rec[String(key)]) continue; // 服务器已有领取记录
        out.push({ id, tier: i, key });
      }
    }
    return out;
  }
  async function claimAllBounty() {
    if (!getWs()?.sendAsync) return 0;
    // 一次性诊断（仅首次）：活动ID、参数形态、原始活动数据
    if (!claimMapDumped && state.activity) {
      claimMapDumped = true;
      log(`[领取] activityId=${curActivityId() ?? '?'}，参数形态=${claimShape.composite ? 'missionId复合序号（内置规则）' : claimShape.field + '（学习）'}`, 'ok');
      try {
        const js = JSON.stringify(state.activity) || '';
        log(`[活动数据] ${js.slice(0, 1500)}${js.length > 1500 ? '…(截断)' : ''}`, 'warn');
      } catch (e) { /* ignore */ }
    }
    if (!claimShape) return 0;
    let total = 0;
    for (let round = 1; round <= 3; round++) {
      // 实时查询当前可领取情况
      await refreshActivity();
      const pending = pendingClaims();
      if (!pending.length) {
        if (round === 1) {
          const rec = state.activity?.record || {};
          const desc = [1, 2, 3, 4, 5].map((id) => {
            const cur = taskCurrent(id);
            const tiers = MISSION_TIERS[id] || [];
            const done = tiers.filter((t) => cur >= t).length;
            const got = Object.keys(rec).filter((k) => { const K = Number(k); return K >= 1 && Math.ceil(K / 20) === id; }).length;
            return `${TASK_NAMES[id]} 达${done}/领${got}`;
          }).join('  ');
          log(`暂无可领取的悬赏奖励（实时核对：${desc}）`, 'ok');
        }
        break;
      }
      if (round > 1) log(`实时复查：还有 ${pending.length} 个可领档位，继续领取`, 'warn');
      let roundOk = 0;
      let curTask = 0, taskBlocked = false;
      for (const p of pending) {
        if (p.id !== curTask) { curTask = p.id; taskBlocked = false; }
        if (taskBlocked) continue;
        // 限流自动等待重试（最多5次，仍限流则放弃该档等下轮）
        let rl = 0;
        for (;;) {
          try {
            if (await claimOne(p.id, p.tier)) { total++; roundOk++; }
            break;
          } catch (e) {
            if (!RATE_LIMIT_CODES.includes(e.code)) break;
            if (++rl > 5) { log(`领取限流${rl - 1}次未恢复，本档本轮跳过`, 'warn'); break; }
            const w = Math.max(1, Number(targets.rateWait) || 5);
            log(`领取触发限流(${e.code})，等待 ${w} 秒后重试（${rl}/5）…`, 'warn');
            await new Promise((r) => setTimeout(r, w * 1000));
          }
        }
        // 3200020 = 服务器判定该行不可领（门槛未到/行号不对）：档位单调递增，本任务后续档位本轮全部跳过
        if (state.lastClaimErrCode === 3200020) {
          taskBlocked = true;
          log(`${TASK_NAMES[p.id]} 从第${p.tier + 1}档起服务器暂不接受领取，本任务本轮跳过`, 'warn');
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      // 本轮一个都没领到，说明剩余档位服务器都不放行，无需再复查
      if (roundOk === 0) break;
    }
    if (total > 0) {
      log(`悬赏奖励已自动领取 ${total} 档 ✅`, 'ok');
      await refreshAll();
    }
    return total;
  }

  let itemDumped = false;
  async function refreshAll() {
    state.wsOk = !!getWs()?.sendAsync;
    installSniffer();
    await refreshRole();
    await refreshActivity();
    // 一次性调试：dump 52xx~53xx 段物品，用于核对活动道具的实际物品ID
    if (!itemDumped && state.role?.items && typeof state.role.items === 'object') {
      itemDumped = true;
      const rows = Object.entries(state.role.items)
        .map(([id, v]) => ({ id: Number(id), qty: Number(v?.quantity ?? v ?? 0) }))
        .filter((r) => r.id >= 5200 && r.id < 5400)
        .map((r) => `${r.id}:${r.qty}`);
      if (rows.length) log(`[物品核对] 活动段道具 ${rows.join('  ')}（含0数量的）`, 'warn');
      else log('[物品核对] 背包5200~5400段无道具，活动道具ID可能不在此范围', 'warn');
    }
    // 自动识别活动道具 + 领取悬赏（每次连接各执行一次，手动设置过道具则跳过识别）
    if (!state.actDetected) {
      state.actDetected = true;
      await autoDetectActItems();
      await claimAllBounty();
    }
    updateUI();
  }

  // 宝箱总积分（库存）
  const boxStockPoints = () =>
    BOXES.reduce((s, b) => s + itemCount(b.id) * b.pts, 0);

  // 动态扫描活动道具（52xx段）：每期活动道具ID/名称可能不同，不写死
  const actItemsList = () => {
    const items = state.role?.items;
    if (!items || typeof items !== 'object') return [];
    return Object.entries(items)
      .map(([id, v]) => ({ id: Number(id), qty: Number(v?.quantity ?? v ?? 0) }))
      .filter((r) => r.id >= 5200 && r.id < 5400 && r.qty > 0)
      .sort((a, b) => a.id - b.id);
  };

  // ===================== 执行器 =====================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 可中断的等待（停止按钮可立即打断）
  const sleepCancellable = async (ms) => {
    const step = 200;
    for (let t = 0; t < ms && state.running; t += step) await sleep(Math.min(step, ms - t));
  };
  // 每批命令之间的间隔（秒，用户可设置）
  const batchDelayMs = () => Math.max(200, (Number(targets.interval) || 1) * 1000);

  // 带限流重试的命令执行：
  // - 限流类错误：等待 rateWait 秒后重试（可设置）；连续 5 次仍限流则判定环境异常，中止
  // - 其他错误：置 abort 停止所有任务，返回 false
  async function callWithLimitRetry(fn, label, gracefulCodes = []) {
    let rlCount = 0;
    while (state.running) {
      try {
        await fn();
        return true;
      } catch (e) {
        if (RATE_LIMIT_CODES.includes(e.code)) {
          rlCount++;
          if (rlCount > 5) {
            log(`${label}连续 ${rlCount - 1} 次限流未恢复，停止执行`, 'err');
            state.abort = true;
            return false;
          }
          const w = Math.max(1, Number(targets.rateWait) || 5);
          log(`${label}触发限流(${e.code})，等待 ${w} 秒后重试（${rlCount}/5）…`, 'warn');
          await sleepCancellable(w * 1000);
          continue;
        }
        if (gracefulCodes.includes(e.code)) {
          // 可预期的终态（如宝箱实际已开完、库存数未同步），不算错误
          log(`${label}：${e.message}（按已用完处理）`, 'warn');
          return false;
        }
        log(`${label}失败: ${e.message}，停止执行`, 'err');
        state.abort = true;
        return false;
      }
    }
    return false;
  }

  // 通用执行：目标 = 累计任务进度，自动补差额
  async function runTask(id, batchCfg, doCall, stockFn, stockName) {
    const target = id === TASK.BOX ? (Number(targets.boxPoints) || 0) : (id === TASK.RECRUIT ? (Number(targets.recruit) || 0) : (Number(targets.capture) || 0));
    if (target <= 0) return;
    // 基准必须新鲜：拿不到准确进度就不执行（宁可不跑也不超过目标档位）
    if (!(await ensureFreshBaseline())) {
      log(`${TASK_NAMES[id]}：无法获取准确进度基准，为避免超过目标档位已停止，请稍后重试`, 'err');
      state.abort = true;
      return;
    }
    let cur = taskCurrent(id);
    if (cur >= target) {
      log(`${TASK_NAMES[id]}：当前 ${cur} 已达目标 ${target}，跳过`, 'ok');
      return;
    }
    log(`— 开始${TASK_NAMES[id]}：目标 ${target}，当前 ${cur}，还需 ${target - cur} —`);
    let guard = 0;
    let batches = 0;
    while (state.running && !state.abort && cur < target && guard < 500) {
      guard++;
      const stock = stockFn();
      if (stock <= 0) { log(`${stockName}已用完`, 'warn'); break; }
      // 接近目标（招募/捕获：差≤30次）：每批前刷新服务器实时进度，杜绝估算漂移超档
      if (target - cur <= 30) {
        await refreshActivity();
        cur = Math.max(taskCurrent(id), cur);
      }
      const n = Math.min(batchCfg, target - cur, stock);
      if (n < batchCfg) {
        // 尾数不足一批：协议只接受单发(1)或整批(10)，差几个就单发几次
        // （如差 6 次招募 = 单招 6 次，避免 recruitNumber:6 这类非法数量被服务器拒绝）
        let stopTask = false;
        for (let i = 0; i < n && state.running && !state.abort && cur < target; i++) {
          if (stockFn() <= 0) { log(`${stockName}已用完`, 'warn'); stopTask = true; break; }
          const okSingle = await callWithLimitRetry(() => doCall(1), TASK_NAMES[id]);
          if (!okSingle) { stopTask = true; break; }
          log(`${TASK_NAMES[id]} 单发 1 ${TASK_UNITS[id] || '次'} ✓（还差 ${Math.max(0, target - cur - 1)}）`);
          await sleepCancellable(batchDelayMs());
          cur = Math.max(taskCurrent(id), cur + 1);
        }
        if (stopTask) break;
      } else {
        const ok = await callWithLimitRetry(() => doCall(n), TASK_NAMES[id]);
        if (!ok) break;
        log(`${TASK_NAMES[id]} ${n} ${TASK_UNITS[id] || '次'} ✓（还差 ${Math.max(0, target - cur - n)}）`);
        batches++;
        await sleepCancellable(batchDelayMs());
        // 刷新降频：每3批才刷一次服务器进度（招募/捕获每单位恰好+1进度，本地估算足够准），
        // 降低 activity_get 请求频率避免 400340 限流；刷新失败时本地进度不回退
        if (batches % 3 === 0) {
          await refreshAll();
          cur = Math.max(taskCurrent(id), cur + n);
        } else {
          cur = cur + n;
        }
      }
    }
    await finalRefreshProgress();
    cur = Math.max(taskCurrent(id), cur);
    log(`${TASK_NAMES[id]}结束：当前 ${cur} / 目标 ${target}`, cur >= target ? 'ok' : 'warn');
  }

  async function runRecruit() {
    await runTask(TASK.RECRUIT, CFG.recruitBatch,
      (n) => gameCall('hero_recruit', { recruitType: 1, recruitNumber: n }),
      () => itemCount(ITEM.RECRUIT_TICKET), '招募令');
  }

  async function runCapture() {
    await runTask(TASK.CAPTURE, CFG.captureBatch,
      (n) => gameCall('artifact_lottery', { type: 2, lotteryNumber: n, newFree: true }),
      () => itemCount(ITEM.ROD_GOLD), '黄金鱼竿');
  }

  // 静默领取：限流等待重试，其他错误（无可领等）静默忽略
  async function claimSilent(fn, label) {
    for (;;) {
      try { await fn(); return true; }
      catch (e) {
        if (RATE_LIMIT_CODES.includes(e.code)) {
          const w = Math.max(1, Number(targets.rateWait) || 5);
          log(`${label}触发限流，等待 ${w} 秒后重试…`, 'warn');
          await sleepCancellable(w * 1000);
          continue;
        }
        return false;
      }
    }
  }

  // 检查邮箱里带可领附件的分类（参照批量助手 mailUtils：有附件且 state<3 才值得领取）
  // 先查再领，避免对空分类盲发请求触发游戏「出了点小问题」弹窗
  async function claimableMailCategories() {
    const cats = new Set();
    let lastId = 0;
    for (let page = 0; page < 5; page++) {
      let resp;
      try {
        resp = await gameCall('mail_getlist', { category: [0, 4, 5], lastId, size: 60 });
      } catch (e) { break; }
      const list = Array.isArray(resp?.list) ? resp.list : [];
      for (const m of list) {
        if (m?.haveAttachments && Number(m?.state || 0) < 3) cats.add(Number(m?.category) || 0);
      }
      if (list.length < 60) break;
      const nid = list[list.length - 1]?.id;
      if (nid == null || nid === lastId) break;
      lastId = nid;
    }
    return [...cats];
  }

  // 补充铂金宝箱的两个来源：宝箱积分奖励（item_batchclaimboxpointreward）+ 邮件附件（mail_claimallattachment）
  // 返回是否补充到了新的铂金宝箱
  let lastBoxPointClaimBP = null; // 上次尝试积分领奖时的宝箱积分（每80分一档，跨档才请求，避免无谓报错弹窗）
  async function replenishBoxes() {
    if (!getWs()?.sendAsync) return false;
    const platinum = BOXES.find((b) => b.key === 'platinum');
    const before = platinum ? itemCount(platinum.id) : 0;
    // 宝箱积分奖励批量领取：跨过新档位才发请求
    const bp = taskCurrent(TASK.BOX);
    if (lastBoxPointClaimBP === null || Math.floor(bp / 80) > Math.floor(lastBoxPointClaimBP / 80)) {
      if (await claimSilent(() => gameCall('item_batchclaimboxpointreward', {}), '领取宝箱积分奖励')) {
        log('宝箱积分奖励已领取 ✅');
      }
      lastBoxPointClaimBP = bp;
    }
    // 邮件附件：只领确认有未领附件的分类
    const cats = await claimableMailCategories();
    for (const cat of cats) {
      if (await claimSilent(() => gameCall('mail_claimallattachment', { category: cat }), '领取邮件附件')) {
        log(`邮件附件已领取（分类${cat}）✅`);
      }
    }
    await refreshAll();
    return platinum ? itemCount(platinum.id) > before : false;
  }

  // 开完某一种宝箱：铂金类型在缺货时会先走积分奖励+邮件补充，补到继续开，直到真没了
  async function exhaustBoxType(box, target) {
    let guard = 0;
    let replenished = false; // 铂金：本轮缺货后已尝试补充（开到新箱后重置，允许再次补充）
    let refillChecked = false; // 非铂金：开完后可能掉落同类型箱，刷新确认一次
    let openedAny = false;
    let batches = 0;
    // 本地积分估算：每开 n 个箱积分精确 +n*pts，无需每批都 activity_get（防 400340 限流）
    let est = Math.max(taskCurrent(TASK.BOX), 0);
    const effCur = () => Math.max(taskCurrent(TASK.BOX), est);
    while (state.running && !state.abort && effCur() < target && guard < 300) {
      guard++;
      if (itemCount(box.id) <= 0) {
        if (box.key === 'platinum') {
          if (replenished) { log('积分奖励与邮件均无新铂金宝箱，铂金阶段结束', 'warn'); break; }
          replenished = true;
          log('铂金宝箱用完，尝试领取积分奖励/邮件补充…', 'warn');
          const got = await replenishBoxes();
          if (got && itemCount(box.id) > 0) continue;
          log('未补充到新铂金宝箱', 'warn');
          break;
        }
        if (!refillChecked && openedAny) {
          refillChecked = true;
          log(`${box.name}已用完，刷新确认是否掉落新增…`, 'warn');
          await refreshAll();
          continue;
        }
        log(`${box.name}已用完${openedAny ? '且无新增' : ''}`, 'warn');
        break;
      }
      const stock = itemCount(box.id);
      // 接近目标（宝箱：差≤5000分）：每批前都刷新服务器实时进度，杜绝本地估算漂移导致超档
      if (target - effCur() <= 5000) {
        await refreshActivity();
        est = Math.max(taskCurrent(TASK.BOX), est);
      }
      // 尽量不超过目标：floor 先行，保证 n*pts ≤ 剩余分
      let n = Math.min(CFG.boxBatch, stock, Math.floor((target - effCur()) / box.pts));
      if (n <= 0) n = 1; // 剩余不足一箱时开1箱跨过档位（最多超出 pts-1 分，否则永远到不了档）
      const ok = await callWithLimitRetry(() => gameCall('item_openbox', { itemId: box.id, number: n }), '开宝箱', [400122]);
      if (!ok) break;
      openedAny = true;
      replenished = false;
      refillChecked = false;
      est += n * box.pts;
      log(`开启${box.name} x${n}（+${n * box.pts} 分）✓（还差 ${Math.max(0, target - effCur())}）`);
      batches++;
      await sleepCancellable(batchDelayMs());
      // 每3批才主动刷新一次服务器进度，其余用本地估算（开箱响应已自动同步背包库存）
      if (batches % 3 === 0) await refreshAll();
      est = Math.max(taskCurrent(TASK.BOX), est); // 刷新失败也不让进度回退
    }
    await finalRefreshProgress(); // 收尾刷新（无论因何停止），保证下次执行起点基于服务器真实进度
  }

  async function runBox() {
    const target = Number(targets.boxPoints) || 0;
    if (target <= 0) return;
    // 基准必须新鲜：宝箱积分按本地估算推进，起点过时会整轮多开（宁可不跑也不超档）
    if (!(await ensureFreshBaseline())) {
      log('宝箱积分：无法获取准确进度基准，为避免超过目标档位已停止，请稍后重试', 'err');
      state.abort = true;
      return;
    }
    // 只开选中的宝箱类型
    const selected = BOXES.filter((b) => targets.boxTypes.includes(b.key));
    if (!selected.length) { log('未选择任何宝箱种类', 'warn'); return; }
    let cur = taskCurrent(TASK.BOX);
    if (cur >= target) { log(`宝箱积分：当前 ${cur} 已达目标 ${target}，跳过`, 'ok'); return; }
    const platinum = selected.find((b) => b.key === 'platinum');
    const others = selected.filter((b) => b.key !== 'platinum');
    log(`— 开始开宝箱：目标 ${target} 分，当前 ${cur}，还需 ${target - cur}（种类：${selected.map((b) => b.name).join('/')}）—`);
    // 主循环：铂金优先 → 其他箱子 → 领取新产生的积分奖励 → 若又攒出铂金则回到铂金阶段
    let round = 0;
    while (state.running && !state.abort && taskCurrent(TASK.BOX) < target && round < 10) {
      round++;
      // 铂金优先：开完→领积分奖励→领邮件→再开，直到真没了
      if (platinum) await exhaustBoxType(platinum, target);
      if (!state.running || state.abort || taskCurrent(TASK.BOX) >= target) break;
      // 其他勾选的箱子
      for (const b of others) {
        if (!state.running || state.abort || taskCurrent(TASK.BOX) >= target) break;
        await exhaustBoxType(b, target);
      }
      if (!state.running || state.abort || taskCurrent(TASK.BOX) >= target) break;
      if (!platinum) break;
      // 开箱产生的积分可能够领新档奖励（含铂金箱），领取并检查
      const got = await replenishBoxes();
      if (!got || itemCount(platinum.id) <= 0) break;
      log('开箱攒的积分领到了新铂金宝箱，回到铂金阶段 🔁', 'ok');
    }
    const fin = taskCurrent(TASK.BOX);
    log(`宝箱结束：积分 ${fin} / 目标 ${target}`, fin >= target ? 'ok' : 'warn');
  }

  async function runAll() {
    if (state.running) return;
    if (!getWs()?.sendAsync) { log('游戏未连接，请先进入游戏', 'err'); return; }
    state.running = true;
    state.abort = false;
    updateUI();
    log('====== 一键执行开始 ======');
    try {
      await refreshAll();
      // 每个任务独立容错：单个任务失败（如限流/协议拒绝）不影响后续任务
      const steps = [
        ['招募', runRecruit],
        ['高级捕获', runCapture],
        ['宝箱积分', runBox],
      ];
      for (const [name, fn] of steps) {
        if (!state.running || state.abort) break;
        try {
          await fn();
        } catch (e) {
          log(`${name}执行失败：${e.message}`, 'err');
          log('继续执行后续任务…', 'warn');
        }
      }
      await claimAllBounty(); // 领取所有已达档位的悬赏奖励
      await refreshAll();
      autoSyncTargets(); // 目标自动滚动到下一档
      log(state.abort ? '====== 执行中止（发生错误）⛔ ======' :
        state.running ? '====== 全部执行完毕 ✅ ======' : '====== 已停止 ⏹ ======', state.abort ? 'err' : 'ok');
    } catch (e) {
      log('执行异常: ' + e.message, 'err');
    } finally {
      state.running = false;
      state.abort = false;
      updateUI();
    }
  }

  // 单独执行某一个任务
  async function runSingle(kind) {
    if (state.running) return;
    if (!getWs()?.sendAsync) { log('游戏未连接，请先进入游戏', 'err'); return; }
    readTargets();
    if (kind === 'recruit' && targets.recruit <= 0) { log('请先设置招募目标', 'warn'); return; }
    if (kind === 'capture' && targets.capture <= 0) { log('请先设置捕获目标', 'warn'); return; }
    if (kind === 'box') {
      if (targets.boxPoints <= 0) { log('请先设置宝箱积分目标', 'warn'); return; }
      if (!targets.boxTypes.length) { log('请至少勾选一种宝箱', 'warn'); return; }
    }
    saveTargets();
    state.running = true;
    state.abort = false;
    updateUI();
    const name = { recruit: '招募', capture: '高级捕获', box: '开宝箱' }[kind];
    log(`====== 单独执行：${name} ======`);
    try {
      await refreshAll();
      if (kind === 'recruit') await runRecruit();
      else if (kind === 'capture') await runCapture();
      else if (kind === 'box') await runBox();
      await claimAllBounty(); // 执行完顺手把可领的悬赏都领掉
      await refreshAll();
      autoSyncTargets(); // 目标自动滚动到下一档
      log(state.abort ? '====== 执行中止（发生错误）⛔ ======' :
        state.running ? `====== ${name}执行完毕 ✅ ======` : '====== 已停止 ⏹ ======', state.abort ? 'err' : 'ok');
    } catch (e) {
      log('执行异常: ' + e.message, 'err');
    } finally {
      state.running = false;
      state.abort = false;
      updateUI();
    }
  }

  // ===================== UI =====================
  const css = `
    #${CFG.panelId} { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%);
      width: 300px; transform-origin: center center; will-change: transform;
      display: flex; flex-direction: column;
      background: linear-gradient(145deg,#2d2d44,#1a1a2e); border-radius: 10px;
      box-shadow: 0 4px 20px rgba(0,0,0,.5); z-index: 99999; color: #e0e0e0;
      font: 12px/1.5 -apple-system,'Microsoft YaHei',sans-serif; overflow: hidden; }
    #${CFG.panelId} .hd { display:flex; justify-content:space-between; align-items:center;
      padding: .6em .9em; background: rgba(102,126,234,.3); cursor: pointer; user-select: none; }
    #${CFG.panelId} .hd b { font-size: 1.1em; }
    #${CFG.panelId} .hd .tg { color: #93a5fd; font-size: 1.15em; }
    #${CFG.panelId} .bd { padding: .6em .9em; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
    #${CFG.panelId}.min { width: auto; min-width: 150px; max-height: none; }
    #${CFG.panelId}.min .bd { display: none; }
    #${CFG.panelId}.min .hd b { font-size: 1em; white-space: nowrap; }
    .akc-sec { font-weight: 600; color: #a5b4fc; margin: .5em 0 .35em; }
    .akc-sec small { font-weight: 400; color: #9ca3af; }
    .akc-res { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: .35em .7em; }
    .akc-res div { background: rgba(255,255,255,.05); border-radius: .4em; padding: .25em .5em;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .akc-res b { color: #fbbf24; float: right; }
    .akc-res img { width: 1.3em; height: 1.3em; vertical-align: -.25em; margin-right: .15em; }
    .akc-task { margin: .4em 0; }
    .akc-task .row { display: flex; justify-content: space-between; }
    .akc-task .row .num b { color: #fbbf24; }
    .akc-bar { height: .65em; background: rgba(255,255,255,.1); border-radius: .35em; overflow: hidden; }
    .akc-bar i { display: block; height: 100%; background: linear-gradient(90deg,#667eea,#764ba2);
      border-radius: .35em; transition: width .3s; }
    .akc-bar i.done { background: linear-gradient(90deg,#22c55e,#16a34a); }
    .akc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .5em; }
    .akc-field { display: flex; align-items: center; gap: .3em; }
    .akc-field label { flex: 0 0 auto; color: #9ca3af; font-size: .92em; }
    .akc-field input { width: 100%; min-width: 0; padding: .25em .5em; border: 1px solid #444;
      border-radius: .35em; background: #1a1a2e; color: #fff; font-size: .92em; }
    .akc-row { display: flex; align-items: center; gap: .3em; margin: .35em 0; }
    .akc-row label { flex: 0 0 6.3em; color: #9ca3af; font-size: .92em; }
    .akc-row input { flex: 1; min-width: 0; padding: .25em .5em; border: 1px solid #444;
      border-radius: .35em; background: #1a1a2e; color: #fff; font-size: .92em; }
    .akc-mini { flex: 0 0 auto; padding: .25em .65em; border: none; border-radius: .35em;
      color: #fff; cursor: pointer; font-size: .92em; }
    .akc-mini:hover { opacity: .88; }
    .akc-mini:disabled { opacity: .45; cursor: not-allowed; }
    .akc-boxes { display: flex; gap: .65em; flex-wrap: wrap; margin-top: .35em; }
    .akc-boxes label { display: flex; align-items: center; gap: .25em; cursor: pointer;
      background: rgba(255,255,255,.06); padding: .15em .65em; border-radius: .4em; font-size: .92em; }
    .akc-boxes input { accent-color: #667eea; }
    .akc-btns { display: flex; gap: .65em; margin-top: .65em; }
    .akc-btn { flex: 1; padding: .5em 0; border: none; border-radius: .5em; color: #fff;
      cursor: pointer; font-size: 1em; }
    .akc-btn:hover { opacity: .88; }
    .akc-btn:disabled { opacity: .45; cursor: not-allowed; }
    .akc-b1 { background: #667eea; } .akc-b2 { background: #ef4444; } .akc-b3 { background: #475569; }
    .akc-log { margin-top: .35em; height: 10em; overflow-y: auto; background: rgba(0,0,0,.25);
      border-radius: .5em; padding: .4em .65em; font-size: .92em; }
    .akc-log div { padding: .08em 0; word-break: break-all; }
    .akc-log .ok { color: #4ade80; } .akc-log .warn { color: #fbbf24; } .akc-log .err { color: #f87171; }
    .akc-logbar { display: flex; justify-content: flex-end; margin-top: .3em; }
    .akc-logbar .akc-sbtn { flex: 0 0 auto; padding: .3em .9em; font-size: .92em; }
    .akc-mod { background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.08);
      border-radius: .65em; padding: .4em .65em; margin: .4em 0; }
    .akc-mod .ttl { font-weight: 600; color: #a5b4fc; font-size: .92em; margin-bottom: .25em; }
    .akc-mod .ttl img { width: 1.2em; height: 1.2em; vertical-align: -.2em; }
    .akc-res2 { display: flex; gap: .5em; }
    .akc-res2 div { flex: 1; background: rgba(255,255,255,.05); border-radius: .4em;
      padding: .25em .5em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .akc-res2 b { color: #fbbf24; float: right; }
    .akc-prow { display: flex; align-items: center; gap: .5em; font-size: .92em; margin: .15em 0; }
    .akc-prow .num { flex: 0 0 auto; color: #e0e0e0; }
    .akc-prow .num b { color: #fbbf24; }
    .akc-act { display: flex; align-items: center; gap: .3em; margin-top: .25em; }
    .akc-act .stock { flex: 0 0 auto; font-size: .92em; color: #93c5fd; white-space: nowrap; }
    .akc-act input, .akc-act select { flex: 1; min-width: 0; padding: .15em .4em; border: 1px solid #444;
      border-radius: .35em; background: #1a1a2e; color: #fff; font-size: .92em; }
    .akc-act select option { background: #1a1a2e; color: #fff; }
    .akc-boxsel { display: flex; gap: .3em; flex-wrap: wrap; margin: .25em 0; }
    .akc-boxsel label { display: flex; align-items: center; gap: .15em; cursor: pointer;
      background: rgba(255,255,255,.06); padding: .15em .4em; border-radius: .4em; font-size: .92em; }
    .akc-boxsel input { accent-color: #667eea; }
    .akc-boxsel img { width: 1.2em; height: 1.2em; }
    .akc-boxsel b { color: #fbbf24; font-weight: 400; }
    .akc-half { display: flex; gap: .65em; }
    .akc-half > div { flex: 1; min-width: 0; }
    .akc-half .hrow { display: flex; justify-content: space-between; font-size: .92em; margin-bottom: .15em; }
    .akc-half .hrow .num { color: #e0e0e0; }
    .akc-half .hrow .num b { color: #fbbf24; }
    .akc-btnrow { display: flex; gap: .3em; margin-top: .5em; }
    .akc-sbtn { flex: 1; padding: .35em 0; border: none; border-radius: .4em; color: #fff;
      cursor: pointer; font-size: .92em; white-space: nowrap; }
    .akc-sbtn:hover { opacity: .88; }
    .akc-sbtn:disabled { opacity: .45; cursor: not-allowed; }
    #akc-modal { display: none; position: fixed; inset: 0; background: rgba(0,0,0,.55);
      z-index: 100000; align-items: center; justify-content: center; }
    #akc-modal.show { display: flex; }
    .akc-mbox { width: min(80vw, 320px); background: linear-gradient(145deg,#2d2d44,#1a1a2e);
      border-radius: .8em; padding: 1em; color: #e0e0e0;
      font: 12px/1.5 -apple-system,'Microsoft YaHei',sans-serif;
      box-shadow: 0 4px 20px rgba(0,0,0,.6); }
    .akc-mbox .ttl { font-weight: 600; color: #a5b4fc; margin-bottom: .5em; }
    .akc-mbox select { flex: 1; min-width: 0; padding: .25em .4em; border: 1px solid #444;
      border-radius: .35em; background: #1a1a2e; color: #fff; font-size: 11px; }
    .akc-mhint { font-size: 10px; color: #9ca3af; margin-top: .35em; }
    .akc-status { font-size: .92em; color: #9ca3af; }
    .akc-status.on { color: #4ade80; }
  `;

  function buildPanel() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    const panel = document.createElement('div');
    panel.id = CFG.panelId;
    panel.innerHTML = `
      <div class="hd"><b>🎯 AI之王一键消耗</b><span class="tg" id="akc-toggle">━</span></div>
      <div class="bd">
        <div class="akc-status" id="akc-status">检查连接中…</div>

        <div class="akc-mod">
          <div class="ttl">📦 资源</div>
          <div class="akc-res2">
            <div>🎁 普通道具<b id="akc-actnorm">-</b></div>
            <div>🏆 金道具<b id="akc-actgold">-</b></div>
          </div>
          <div class="akc-res2" style="margin-top:.3em">
            <div title="已用普通道具/金道具。已用=已领取档位的道具获取量(服务端活动数据×奖励表) - 现有持有(实时背包)">💥 出金率<b id="akc-goldrate">-</b></div>
            <div><img src="${ICON.diamond}" style="width:1.1em;height:1.1em;vertical-align:-0.15em"> 金砖<b id="akc-diamond">-</b></div>
          </div>
        </div>

        <div class="akc-mod">
          <div class="ttl"><img src="${ICON[1012]}">高级捕获</div>
          <div class="akc-prow"><div class="akc-bar" style="flex:1"><i id="akc-bar-capture"></i></div><span class="num" id="akc-num-capture">-</span></div>
          <div class="akc-act"><span class="stock" id="akc-stock-rod">现有：-</span>目标：<select id="akc-t-capture"></select><button class="akc-mini akc-b1" id="akc-run-capture">▶执行</button></div>
        </div>

        <div class="akc-mod">
          <div class="ttl">📦 宝箱</div>
          <div class="akc-prow"><div class="akc-bar" style="flex:1"><i id="akc-bar-box"></i></div><span class="num" id="akc-num-box">-</span></div>
          <div class="akc-boxsel" id="akc-boxsel">
            ${BOXES.map((b) => `<label><input type="checkbox" value="${b.key}"><img src="${ICON[b.id]}">${b.name}<b id="akc-cnt-${b.key}">0</b></label>`).join('')}
          </div>
          <div class="akc-act"><span class="stock" id="akc-stock-boxpts">现有：-</span>目标：<select id="akc-t-box"></select><button class="akc-mini akc-b1" id="akc-run-box">▶执行</button></div>
        </div>

        <div class="akc-mod">
          <div class="ttl"><img src="${ICON[1001]}">招募</div>
          <div class="akc-prow"><div class="akc-bar" style="flex:1"><i id="akc-bar-recruit"></i></div><span class="num" id="akc-num-recruit">-</span></div>
          <div class="akc-act"><span class="stock" id="akc-stock-ticket">现有：-</span>目标：<select id="akc-t-recruit"></select><button class="akc-mini akc-b1" id="akc-run-recruit">▶执行</button></div>
        </div>

        <div class="akc-mod">
          <div class="ttl">⚙ 其他任务</div>
          <div class="akc-half">
            <div>
              <div class="hrow"><span>收获盐罐</span><span class="num" id="akc-num-jar">-</span></div>
              <div class="akc-bar"><i id="akc-bar-jar"></i></div>
            </div>
            <div>
              <div class="hrow"><span>金砖消耗</span><span class="num" id="akc-num-gold">-</span></div>
              <div class="akc-bar"><i id="akc-bar-gold"></i></div>
            </div>
          </div>
        </div>

        <div class="akc-btnrow">
          <button class="akc-sbtn akc-b3" id="akc-refresh">🔄刷新</button>
          <button class="akc-sbtn akc-b1" id="akc-run">▶全部</button>
          <button class="akc-sbtn akc-b2" id="akc-stop" disabled>⏹停止</button>
          <button class="akc-sbtn akc-b1" id="akc-claim">🎁领取奖励</button>
          <button class="akc-sbtn akc-b3" id="akc-logtg">📜日志</button>
          <button class="akc-sbtn akc-b3" id="akc-settings">⚙设置</button>
        </div>
        <div id="akc-logwrap" style="display:none">
          <div class="akc-log" id="akc-log"></div>
          <div class="akc-logbar"><button class="akc-sbtn akc-b3" id="akc-logcopy">📋复制日志</button></div>
        </div>
      </div>
    `;
    document.body.appendChild(panel);
    fitPanel();

    // 设置弹框
    const modal = document.createElement('div');
    modal.id = 'akc-modal';
    modal.innerHTML = `
      <div class="akc-mbox">
        <div class="ttl">⚙ 设置</div>
        <div class="akc-row"><label>执行间隔(秒)</label><input type="number" id="akc-t-interval" min="0" step="0.5"></div>
        <div class="akc-row"><label>限流等待(秒)</label><input type="number" id="akc-t-ratewait" min="1" step="1"></div>
        <div class="akc-row"><label>普通道具ID</label><select id="akc-sel-norm"></select></div>
        <div class="akc-row"><label>金道具ID</label><select id="akc-sel-gold"></select></div>
        <div class="akc-mhint">道具ID默认自动识别（悬赏奖励里带的）；手动选择后不再自动，两个都选「未设置」恢复自动</div>
        <div class="akc-btnrow">
          <button class="akc-sbtn akc-b1" id="akc-save">保存</button>
          <button class="akc-sbtn akc-b3" id="akc-close">关闭</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    // 点击交互：展开时点标题栏最小化；最小化时点面板任意位置还原
    panel.addEventListener('click', (e) => {
      if (panel.classList.contains('min')) {
        panel.classList.remove('min');
      } else if (e.target.closest('.hd')) {
        panel.classList.add('min');
      }
      fitPanel();
    });
    document.getElementById('akc-refresh').addEventListener('click', refreshAll);
    document.getElementById('akc-run').addEventListener('click', () => {
      readTargets();
      if (!targets.recruit && !targets.capture && !targets.boxPoints) {
        log('请先设置至少一个目标（>0）', 'warn');
        return;
      }
      if (targets.boxPoints > 0 && !targets.boxTypes.length) {
        log('设置了宝箱积分目标，请至少勾选一种宝箱', 'warn');
        return;
      }
      saveTargets();
      runAll();
    });
    document.getElementById('akc-stop').addEventListener('click', () => {
      state.running = false;
      log('已请求停止，当前批次完成后退出', 'warn');
    });
    // 单独执行按钮
    document.getElementById('akc-run-recruit').addEventListener('click', () => runSingle('recruit'));
    document.getElementById('akc-run-capture').addEventListener('click', () => runSingle('capture'));
    document.getElementById('akc-run-box').addEventListener('click', () => runSingle('box'));
    // 设置弹框
    document.getElementById('akc-settings').addEventListener('click', openSettings);
    document.getElementById('akc-save').addEventListener('click', saveSettings);
    document.getElementById('akc-close').addEventListener('click', () => {
      document.getElementById('akc-modal').classList.remove('show');
    });
    document.getElementById('akc-logtg').addEventListener('click', () => {
      const el = document.getElementById('akc-logwrap');
      el.style.display = el.style.display === 'none' ? 'block' : 'none';
      if (el.style.display === 'block') {
        const lg = document.getElementById('akc-log');
        lg.scrollTop = lg.scrollHeight;
      }
      fitPanel();
    });
    // 手动领取悬赏奖励
    document.getElementById('akc-claim').addEventListener('click', async () => {
      const btn = document.getElementById('akc-claim');
      if (state.running) { log('正在执行任务，请先停止或等待完成', 'warn'); return; }
      btn.disabled = true;
      try {
        await refreshAll();
        const n = await claimAllBounty();
        if (!n) log('暂无可领取的悬赏奖励', 'ok');
      } catch (e) {
        log('领取失败: ' + e.message, 'err');
      }
      btn.disabled = false;
    });
    // 一键复制日志
    document.getElementById('akc-logcopy').addEventListener('click', async () => {
      const el = document.getElementById('akc-log');
      const text = [...el.children].map((d) => d.textContent).join('\n');
      if (!text) { log('日志为空', 'warn'); return; }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.cssText = 'position:fixed;opacity:0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        log('日志已复制到剪贴板，可直接粘贴', 'ok');
      } catch (e) {
        log('复制失败: ' + e.message, 'err');
      }
    });
    // 宝箱种类勾选实时保存
    document.querySelectorAll('#akc-boxsel input').forEach((cb) => {
      cb.checked = targets.boxTypes.includes(cb.value);
      cb.addEventListener('change', () => {
        targets.boxTypes = [...document.querySelectorAll('#akc-boxsel input:checked')].map((c) => c.value);
        saveTargets();
      });
    });

    // 回填目标（下拉框：先填充选项再选中）
    syncTargetOptions();
    document.getElementById('akc-t-recruit').value = String(targets.recruit || '');
    document.getElementById('akc-t-capture').value = String(targets.capture || '');
    document.getElementById('akc-t-box').value = String(targets.boxPoints || '');
    document.getElementById('akc-t-interval').value = targets.interval ?? 1;
    document.getElementById('akc-t-ratewait').value = targets.rateWait ?? 5;
    // 目标下拉变化即保存
    ['akc-t-recruit', 'akc-t-capture', 'akc-t-box'].forEach((sid) => {
      const el = document.getElementById(sid);
      if (el) el.addEventListener('change', () => { readTargets(); saveTargets(); });
    });
  }

  // 打开设置弹框（填充执行间隔/限流等待/道具ID下拉）
  function openSettings() {
    const fill = (selId, cfgKey) => {
      const sel = document.getElementById(selId);
      const cur = Number(targets[cfgKey]) || 0;
      const items = actItemsList();
      if (cur && !items.some((i) => i.id === cur)) {
        items.push({ id: cur, qty: itemCount(cur) });
        items.sort((a, b) => a.id - b.id);
      }
      sel.innerHTML = '<option value="0">未设置</option>' +
        items.map((i) => `<option value="${i.id}"${i.id === cur ? ' selected' : ''}>${i.id}（持有 ${fmt(i.qty)}）</option>`).join('');
    };
    fill('akc-sel-norm', 'actNormalId');
    fill('akc-sel-gold', 'actGoldId');
    document.getElementById('akc-t-interval').value = targets.interval ?? 1;
    document.getElementById('akc-t-ratewait').value = targets.rateWait ?? 5;
    document.getElementById('akc-modal').classList.add('show');
  }

  function saveSettings() {
    const g = (id) => Number(document.getElementById(id)?.value) || 0;
    targets.interval = Math.max(0, g('akc-t-interval'));
    targets.rateWait = Math.max(1, g('akc-t-ratewait') || 5);
    targets.actNormalId = g('akc-sel-norm');
    targets.actGoldId = g('akc-sel-gold');
    // 手动选了道具则停止自动识别；两个都选「未设置」则恢复自动
    targets.actManual = targets.actNormalId > 0 || targets.actGoldId > 0;
    saveTargets();
    document.getElementById('akc-modal').classList.remove('show');
    const mode = targets.actManual ? '手动' : '自动识别';
    log(`设置已保存：间隔${targets.interval}s 限流等待${targets.rateWait}s 道具[${mode}] 普通${targets.actNormalId || '未设'}/金${targets.actGoldId || '未设'}`, 'ok');
    updateUI();
  }

  function readTargets() {
    const g = (id) => Number(document.getElementById(id)?.value) || 0;
    const boxTypes = [...document.querySelectorAll('#akc-boxsel input:checked')].map((cb) => cb.value);
    targets = {
      recruit: g('akc-t-recruit'),
      capture: g('akc-t-capture'),
      boxPoints: g('akc-t-box'),
      boxTypes,
      interval: Math.max(0, g('akc-t-interval')),
      rateWait: Math.max(1, g('akc-t-ratewait') || 5),
      // 保留道具配置（不在目标输入里，不能丢）
      actNormalId: targets.actNormalId || 0,
      actGoldId: targets.actGoldId || 0,
      actManual: !!targets.actManual,
    };
  }

  // 面板等比缩放：保持 300px 设计宽度，按窗口大小整体 scale，比例始终协调
  function fitPanel() {
    const panel = document.getElementById(CFG.panelId);
    if (!panel) return;
    if (panel.classList.contains('min')) {
      // 最小化时贴右上角
      panel.style.left = 'auto';
      panel.style.top = '8px';
      panel.style.right = '8px';
      panel.style.transform = 'none';
      return;
    }
    // 还原时恢复居中定位（由 CSS 控制）
    panel.style.left = '';
    panel.style.top = '';
    panel.style.right = '';
    const w = 300;
    const h = panel.offsetHeight || 520;
    const s = Math.min(
      (window.innerWidth * 0.96) / w,
      (window.innerHeight * 0.96) / h,
      1.5
    );
    panel.style.transform = `translate(-50%, -50%) scale(${s.toFixed(3)})`;
  }
  window.addEventListener('resize', fitPanel);

  function updateUI() {
    const st = document.getElementById('akc-status');
    if (st) {
      st.textContent = state.wsOk ? '● 已连接游戏' : '● 未连接（请先进入游戏）';
      st.className = 'akc-status' + (state.wsOk ? ' on' : '');
    }

    // 资源模块：普通/金活动道具（ID 自动识别或设置弹框配置）
    const normEl = document.getElementById('akc-actnorm');
    if (normEl) normEl.textContent = targets.actNormalId ? fmt(itemCount(targets.actNormalId)) : '未设置';
    const goldEl = document.getElementById('akc-actgold');
    if (goldEl) goldEl.textContent = targets.actGoldId ? fmt(itemCount(targets.actGoldId)) : '未设置';
    // 金砖（role.diamond 实时）
    const diaEl = document.getElementById('akc-diamond');
    if (diaEl) diaEl.textContent = fmt(goldBrickAmount());

    // 出金率：已用普通道具/金道具（三项均实时）
    // 已用 = 已领取档位获取量[服务端已领档数×奖励表] - 现有持有[背包实时]；已领档数解析不到时回退已完成档位口径（加 ? 标记）
    const rateEl = document.getElementById('akc-goldrate');
    if (rateEl) {
      const normCnt = targets.actNormalId ? itemCount(targets.actNormalId) : 0;
      const goldCnt = targets.actGoldId ? itemCount(targets.actGoldId) : 0;
      const claimedSum = claimedObtainedNormal();
      const obtained = claimedSum !== null ? claimedSum : totalObtainedNormal();
      const used = Math.max(0, obtained - normCnt);
      const rate = goldCnt > 0 ? (used / goldCnt).toFixed(1) : null;
      const mark = claimedSum !== null ? '' : '?';
      rateEl.textContent = targets.actNormalId
        ? `${fmt(used)}/${fmt(goldCnt)}${rate ? '=' + rate : ''}${mark}`
        : '-';
      rateEl.title = claimedSum !== null
        ? '已用=已领取档位的道具获取量-现有持有（领取状态来自服务端活动数据）'
        : '领取状态未解析到，暂按已完成档位口径估算（可能偏大）；显示带?标记';
    }

    // 宝箱行左侧：现有 = 背包宝箱库存折算积分
    const boxPtsEl = document.getElementById('akc-stock-boxpts');
    if (boxPtsEl) boxPtsEl.textContent = `现有：${fmt(boxStockPoints())}分`;

    // 目标下拉框选项随进度滚动刷新
    syncTargetOptions();

    // 任务进度条（当前/本档，满档变绿）
    const setTask = (id, barId, numId) => {
      const cur = taskCurrent(id);
      const goal = taskGoal(id);       // 本档要求
      const fin = taskFinalGoal(id);   // 满档要求
      const done = goal === 0 && fin > 0 && cur >= fin;
      const pct = done ? 100
        : goal > 0 ? Math.min(100, (cur / goal) * 100)
        : fin > 0 ? Math.min(100, (cur / fin) * 100) : 0;
      const bar = document.getElementById(barId);
      if (bar) { bar.style.width = pct + '%'; bar.className = done ? 'done' : ''; }
      const num = document.getElementById(numId);
      if (num) num.innerHTML = `<b>${fmt(cur)}</b>/${fmt(goal || fin)}${TASK_UNITS[id] || ''}`;
    };
    setTask(TASK.CAPTURE, 'akc-bar-capture', 'akc-num-capture');
    setTask(TASK.BOX, 'akc-bar-box', 'akc-num-box');
    setTask(TASK.RECRUIT, 'akc-bar-recruit', 'akc-num-recruit');
    setTask(TASK.JAR, 'akc-bar-jar', 'akc-num-jar');
    setTask(TASK.GOLD, 'akc-bar-gold', 'akc-num-gold');

    // 库存（现有 = 背包资源数量）
    const rod = document.getElementById('akc-stock-rod');
    if (rod) rod.textContent = `现有：${fmt(itemCount(ITEM.ROD_GOLD))}竿`;
    const ticket = document.getElementById('akc-stock-ticket');
    if (ticket) ticket.textContent = `现有：${fmt(itemCount(ITEM.RECRUIT_TICKET))}令`;
    // 宝箱数量
    BOXES.forEach((b) => {
      const el = document.getElementById('akc-cnt-' + b.key);
      if (el) el.textContent = itemCount(b.id);
    });

    // 按钮状态
    const runBtn = document.getElementById('akc-run');
    const stopBtn = document.getElementById('akc-stop');
    if (runBtn) runBtn.disabled = state.running;
    if (stopBtn) stopBtn.disabled = !state.running;
    ['akc-run-recruit', 'akc-run-capture', 'akc-run-box'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = state.running;
    });
    fitPanel();
  }

  const fmt = (n) => {
    // 精确到个位，千分位分隔（不用万/亿缩写，避免误读档位）
    n = Math.round(Number(n) || 0);
    return n.toLocaleString('en-US');
  };

  function log(msg, type = '') {
    const box = document.getElementById('akc-log');
    if (!box) return console.log('[一键消耗]', msg);
    const line = document.createElement('div');
    if (type) line.className = type;
    const t = new Date().toTimeString().slice(0, 8);
    line.textContent = `[${t}] ${msg}`;
    box.appendChild(line);
    while (box.childNodes.length > 200) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }

  // ===================== 启动 =====================
  function boot() {
    if (!document.body) { setTimeout(boot, 500); return; }
    buildPanel();
    log('脚本已加载，等待游戏连接…');
    // 轮询等待游戏 ws 就绪后自动刷新一次
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      if (getWs()?.sendAsync) {
        clearInterval(timer);
        log('游戏已连接，自动获取进度', 'ok');
        await refreshAll();
      } else if (tries > 60) {
        clearInterval(timer);
        log('长时间未检测到游戏连接，请进入游戏后手动点「刷新」', 'warn');
        updateUI();
      }
    }, 1000);
  }

  boot();
})();
