import { acquireSendSlot } from "./rateLimiter.js";

const STAR_UPGRADE_FATAL_PATTERN = /400312|密码(?:解除)?失败|密码.*错误/i;
const STAR_UPGRADE_RETRY_PATTERN =
  /200400|400340|服务器错误:\s*429\b|触发服务器限流|操作太快|操作过快|请求过于频繁|too many requests|rate[ _-]?limit(?:ed|ing)?|请求超时|timeout|WebSocket|网络|连接(?:已关闭|断开|失败)/i;

export function shouldAbortStarUpgrade(error) {
  const errorMessage = String(error?.message || error || "");
  return (
    STAR_UPGRADE_FATAL_PATTERN.test(errorMessage) ||
    STAR_UPGRADE_RETRY_PATTERN.test(errorMessage)
  );
}

/**
 * 对一个武将持续升星，直到服务端明确拒绝或用户停止。
 * 不设置次数上限；游戏本身会在满星或材料不足时返回非 0 错误码。
 */
export async function upgradeStarUntilBlocked({
  sendUpgrade,
  shouldStop = () => false,
  canContinue = () => true,
  onSuccess = () => {},
  onRetry = () => {},
  waitAfterSuccess = () => Promise.resolve(),
  waitBeforeRetry = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
  // 限流/网络异常：等 5 秒后重试 1 次即可，不做多轮退避（用户约定）。
  maxRetries = 1,
}) {
  let upgraded = 0;
  let retryCount = 0;
  const RETRY_DELAY = 5000;

  while (!shouldStop()) {
    // 每次发送前（含第一次）检查本地碎片池是否还够升下一星；
    // 同名英雄共享碎片池，前面的英雄升完后池子会变，必须实时判断。
    if (!canContinue()) {
      return { upgraded, error: null, exhausted: true, abortAccount: false };
    }
    try {
      // 全局限速：多号并行时合计每秒最多 3 条（1 秒滑动窗口）
      await acquireSendSlot();
      await sendUpgrade();
      upgraded++;
      retryCount = 0;
      await onSuccess(upgraded);
      await waitAfterSuccess();
    } catch (error) {
      const errorMessage = String(error?.message || error || "");
      const isFatal = STAR_UPGRADE_FATAL_PATTERN.test(errorMessage);
      const isRetryable = STAR_UPGRADE_RETRY_PATTERN.test(errorMessage);

      if (!isFatal && isRetryable && retryCount < maxRetries) {
        retryCount++;
        await onRetry(error, retryCount, RETRY_DELAY);
        await waitBeforeRetry(RETRY_DELAY);
        continue;
      }

      return {
        upgraded,
        error,
        abortAccount: isFatal || isRetryable,
      };
    }
  }

  return { upgraded, error: null, abortAccount: false };
}
