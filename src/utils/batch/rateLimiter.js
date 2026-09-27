/**
 * 全局发送限速器（模块级单例，所有账号并行任务共享）。
 *
 * 用途：一键英雄升星 / 一键图鉴升星等高频协议，多号并行时
 * 全局滑动窗口限速——任意 1 秒内最多发送 SEND_LIMIT 条，
 * 超出则排队等待，避免触发服务器限流（400340）。
 */
const SEND_LIMIT = 3; // 每窗口最大发送条数
const WINDOW_MS = 1000; // 窗口时长 1 秒

// 模块级共享：无论多少账号并行，都走同一个发送时间戳队列
const sendTimestamps = [];
let waitingChain = Promise.resolve();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 申请一个发送名额：1 秒窗口内满 3 条时阻塞，直到有名额释放。
 * 所有多账号并行的升星发送前都必须 await 此函数。
 */
export async function acquireSendSlot() {
  // 串行化等待链，避免并发时同时判断通过超发
  const run = waitingChain.then(async () => {
    for (;;) {
      const now = Date.now();
      // 清理窗口外的时间戳
      while (
        sendTimestamps.length > 0 &&
        now - sendTimestamps[0] >= WINDOW_MS
      ) {
        sendTimestamps.shift();
      }
      if (sendTimestamps.length < SEND_LIMIT) {
        sendTimestamps.push(now);
        return;
      }
      // 等到最早一条记录滑出窗口
      const waitMs = WINDOW_MS - (now - sendTimestamps[0]) + 5;
      await sleep(waitMs);
    }
  });
  waitingChain = run.catch(() => {});
  return run;
}
