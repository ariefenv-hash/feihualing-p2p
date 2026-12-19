import { ActionButtonGroup } from '../components/ActionButtonGroup';

export const Rules: React.FC = () => (
  <section className="panel">
    <div className="panel-title">玩法说明</div>
    <div className="rules-text">
      古人行酒令，每人吟出一句含指定字（令字）的诗句；本局只认教材与唐诗、宋词、元曲中的原句，
      歌词、白话、自造句一律不算；队内不重复；60 秒一回合；以诗会友，看谁记得多。
    </div>
    <div className="tag-row">
      {['令字词库', '诗词原句', '60秒一回合', '队内不重复'].map(t => <span className="tag" key={t}>{t}</span>)}
    </div>
    <ActionButtonGroup ariaLabel="说明页操作" items={[
      { label: '令字词库', act: 'to-library', variant: 'filled', onClick: () => { window.location.hash = '#/library'; } },
      { label: '返回大厅', act: 'to-lobby', onClick: () => { window.location.hash = '#/'; } },
    ]} />
  </section>
);
