import { useEffect, useState } from 'react';
import { Icon } from '../icons.tsx';
import { Modal } from '../ui.tsx';
import {
  APPRECIATION_POSTER_SRC,
  readAppreciationFloatPreferences,
  setAppreciationFloatVisible,
  subscribeAppreciationFloatPreferences,
} from '../appreciation.ts';

const MIT_LICENSE = [
  'MIT License',
  '',
  'Copyright (c) 2026 Quanah Tracker contributors',
  '',
  'Permission is hereby granted, free of charge, to any person obtaining a copy',
  'of this software and associated documentation files (the "Software"), to deal',
  'in the Software without restriction, including without limitation the rights',
  'to use, copy, modify, merge, publish, distribute, sublicense, and/or sell',
  'copies of the Software, and to permit persons to whom the Software is',
  'furnished to do so, subject to the following conditions:',
  '',
  'The above copyright notice and this permission notice shall be included in all',
  'copies or substantial portions of the Software.',
  '',
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR',
  'IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,',
  'FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE',
  'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER',
  'LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,',
  'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE',
  'SOFTWARE.',
].join('\n');

export function AboutSettings() {
  const [sponsorOpen, setSponsorOpen] = useState(false);
  const [sponsorMissing, setSponsorMissing] = useState(false);
  const [floatVisible, setFloatVisible] = useState(
    () => readAppreciationFloatPreferences().visible,
  );
  const sponsorSrc = APPRECIATION_POSTER_SRC;
  useEffect(
    () => subscribeAppreciationFloatPreferences((preferences) => setFloatVisible(preferences.visible)),
    [],
  );
  return (
    <section className="card settings-card about-card">
      <div className="settings-card-head">
        <div className="settings-icon"><Icon name="info" size={21} /></div>
        <div>
          <div className="eyebrow">ABOUT · OPEN SOURCE · APPRECIATION</div>
          <h2>关于 / 开源声明 / 支持作者 / 赞赏</h2>
        </div>
      </div>
      <div className="about-disclaimer">
        <strong>非官方粉丝工具声明</strong>
        <p>
          Quanah Tracker 是玩家自发制作的本地记录工具，与 Nexon、冒险岛（MapleStory）官方
          以及 GMS Quanah World 运营方没有任何隶属、授权或合作关系。
          游戏名称、物品图标和其他素材的版权归原权利方所有；请勿直接分发未获授权的素材。
        </p>
        <p>
          应用只在本机运行，全部数量与统计来自手动录入。不登录游戏账号、不读取游戏内存、
          不拦截或修改封包、不自动操作游戏，也不上传任何数据到远端服务器。
        </p>
      </div>
      <div className="about-license-row">
        <span><strong>开源许可：</strong>MIT License · 版权 2026 Quanah Tracker contributors</span>
        <details>
          <summary>查看 MIT 许可证</summary>
          <pre>{MIT_LICENSE}</pre>
        </details>
      </div>
      <div className="about-contact">
        <strong>反馈与联系作者</strong>
        <span>邮箱：<a href="mailto:ciccicham@outlook.com">ciccicham@outlook.com</a></span>
        <span>QQ：724504353</span>
      </div>
      <div className="sponsor-block">
        <div>
          <strong>支持作者 / 赞赏</strong>
          <p>如果这个工具对你有帮助，可以自愿扫码赞赏作者继续维护。赞赏完全自愿，不影响任何功能。</p>
        </div>
        {sponsorMissing ? (
          <div className="sponsor-placeholder">
            赞赏码图片暂未找到；可先通过邮箱或 QQ 联系作者。
          </div>
        ) : (
          <button
            type="button"
            className="sponsor-image-button"
            aria-label="放大查看赞赏码"
            onClick={() => setSponsorOpen(true)}
          >
            <img
              src={sponsorSrc}
              alt="支持作者的赞赏码"
              loading="lazy"
              onError={() => setSponsorMissing(true)}
            />
            <small>点击放大</small>
          </button>
        )}
      </div>
      <label className="forge-check appreciation-toggle">
        <input
          type="checkbox"
          checked={floatVisible}
          onChange={(event) => setAppreciationFloatVisible(event.target.checked)}
        />
        <span>显示右侧悬浮赞赏入口</span>
      </label>
      {sponsorOpen && !sponsorMissing && (
        <Modal
          open
          wide
          title="支持作者 / 赞赏码"
          eyebrow="APPRECIATION"
          onClose={() => setSponsorOpen(false)}
          footer={
            <button type="button" className="button button-quiet" onClick={() => setSponsorOpen(false)}>
              关闭预览
            </button>
          }
        >
          <div className="sponsor-modal-image">
            <img src={sponsorSrc} alt="支持作者的赞赏码放大图" />
          </div>
        </Modal>
      )}
    </section>
  );
}
