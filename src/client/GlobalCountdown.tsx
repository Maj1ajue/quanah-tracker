import { useEffect, useState } from 'react';
import {
  COUNTDOWN_TARGET_LABEL,
  countdownParts,
  readCountdownPreferences,
  subscribeCountdownPreferences,
  type CountdownPreferences,
} from './countdown.ts';

function two(value: number): string {
  return String(value).padStart(2, '0');
}

export function GlobalCountdown() {
  const [preferences, setPreferences] = useState<CountdownPreferences>(
    readCountdownPreferences,
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => subscribeCountdownPreferences(setPreferences), []);
  useEffect(() => {
    if (!preferences.enabled) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [preferences.enabled]);

  if (!preferences.enabled) return null;
  const parts = countdownParts(now);
  if (parts.ended) {
    return (
      <div
        className={`global-countdown countdown-${preferences.style} is-ended`}
        role="timer"
        aria-label="Q区活动已结束"
        title={`截止时间：${COUNTDOWN_TARGET_LABEL}`}
      >
        <span className="countdown-label">Q区活动</span>
        <strong>已结束</strong>
      </div>
    );
  }
  if (preferences.style === 'blocks') {
    return (
      <div
        className="global-countdown countdown-blocks"
        role="timer"
        aria-label={`Q区结束还剩 ${parts.days} 天 ${parts.hours} 小时 ${parts.minutes} 分 ${parts.seconds} 秒`}
        title={`截止时间：${COUNTDOWN_TARGET_LABEL}`}
      >
        <span className="countdown-label">Q区结束还剩</span>
        <span className="countdown-block"><strong>{parts.days}</strong><small>天</small></span>
        <span className="countdown-block"><strong>{two(parts.hours)}</strong><small>时</small></span>
        <span className="countdown-block"><strong>{two(parts.minutes)}</strong><small>分</small></span>
        <span className="countdown-block"><strong>{two(parts.seconds)}</strong><small>秒</small></span>
      </div>
    );
  }
  return (
    <div
      className="global-countdown countdown-pill"
      role="timer"
      aria-label={`Q区结束还剩 ${parts.days} 天 ${parts.hours} 小时 ${parts.minutes} 分 ${parts.seconds} 秒`}
      title={`截止时间：${COUNTDOWN_TARGET_LABEL}`}
    >
      <span className="countdown-pulse" />
      <span className="countdown-label">Q区结束还剩</span>
      <strong>
        {parts.days} 天 {two(parts.hours)}:{two(parts.minutes)}:{two(parts.seconds)}
      </strong>
    </div>
  );
}
