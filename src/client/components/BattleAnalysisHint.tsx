import { useEffect, useState } from 'react';
import { Icon } from '../icons.tsx';

export const BATTLE_ANALYSIS_HINT_KEY = 'quanah-craze.battle-analysis-hint-dismissed';

/**
 * 刷怪录入区与爬塔开始计时按钮附近的轻量提示条，不阻塞操作。
 * 默认显示；可在设置中重新开启，或点“不再提示”永久关闭（仅本机浏览器）。
 */
export function BattleAnalysisHint() {
  const [dismissed, setDismissed] = useState(false);
  const [hiddenThisTime, setHiddenThisTime] = useState(false);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(BATTLE_ANALYSIS_HINT_KEY) === '1');
    } catch {
      // 本地存储不可用时保持显示默认提示。
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === BATTLE_ANALYSIS_HINT_KEY || event.key === null) {
        try {
          setDismissed(localStorage.getItem(BATTLE_ANALYSIS_HINT_KEY) === '1');
        } catch {
          // 忽略。
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  if (dismissed || hiddenThisTime) return null;

  function dismissForever() {
    try {
      localStorage.setItem(BATTLE_ANALYSIS_HINT_KEY, '1');
    } catch {
      // 本地存储不可用时只在本次页面隐藏。
    }
    setDismissed(true);
  }

  return (
    <div className="battle-analysis-hint" role="note">
      <Icon name="info" size={17} />
      <p>
        刷图 / 爬塔前建议打开游戏内 <strong>BATTLE ANALYSIS</strong>（快捷键 <kbd>F9</kbd>），
        结束后方便截图识别或填写击杀、经验、金币与用时。
      </p>
      <div className="battle-analysis-hint-actions">
        <button
          type="button"
          className="text-action subtle"
          onClick={() => setHiddenThisTime(true)}
        >
          本次不再显示
        </button>
        <button type="button" className="text-action subtle" onClick={dismissForever}>
          不再提示
        </button>
      </div>
    </div>
  );
}
