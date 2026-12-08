window.__ModuleLoader__.load({
  id: 'dsh-meetnotes',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const API = '/meeting-transcriber-api';
    const PANEL_ID = 'dsh-meetnotes';

    async function call(path, method, body) {
      const response = await fetch(API + path, {
        method: method ?? 'GET',
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
      if (!response.ok) throw new Error(payload?.error ?? ('HTTP ' + response.status));
      return payload;
    }

    const CSS = `
.mt-root{box-sizing:border-box;height:100%;overflow-y:auto;padding:22px 24px 36px;display:flex;flex-direction:column;gap:16px;font-family:var(--dsw-font-family,inherit);font-size:14px;color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-bg-base,transparent)}
.mt-root *{box-sizing:border-box}
.mt-head{display:flex;align-items:center;gap:10px}
.mt-title{font-size:17px;font-weight:600;line-height:24px}
.mt-sub{font-size:12px;color:var(--dsw-alias-label-tertiary,#999)}
.mt-card{display:flex;flex-direction:column;gap:12px;padding:16px 18px;border-radius:14px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05))}
.mt-card-title{font-size:13px;font-weight:600}
.mt-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:40px;padding:0 16px;border-radius:10px;cursor:pointer;font:inherit;font-size:14px;font-weight:600;line-height:1;border:none;color:#fff;transition:opacity .14s ease}
.mt-btn:disabled{opacity:.5;cursor:default}
.mt-btn[data-variant="record"]{background:#247bbf}
.mt-btn[data-variant="stop"]{background:#d05252}
.mt-btn[data-variant="ghost"]{background:transparent;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.34));color:var(--dsw-alias-label-primary,inherit);font-weight:500;height:32px;font-size:13px}
.mt-btn[data-variant="ghost"]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.mt-field{display:flex;align-items:center;gap:10px}
.mt-field-label{flex:none;width:76px;font-size:13px;color:var(--dsw-alias-label-secondary,#888)}
.mt-input{flex:1;min-width:0;height:34px;padding:0 11px;border-radius:8px;font:inherit;font-size:13px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--dsw-specific-input-major,transparent);color:var(--dsw-alias-label-primary,inherit);outline:none}
.mt-input:focus{border-color:var(--dsw-alias-brand-primary,#4a7dff)}
.mt-input::placeholder{color:var(--dsw-alias-label-tertiary,#999)}
.mt-hint{font-size:12px;color:var(--dsw-alias-label-tertiary,#999)}
.mt-banner{padding:8px 11px;border-radius:8px;font-size:12.5px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));color:var(--dsw-alias-label-secondary,#888);word-break:break-all}
.mt-dev{display:flex;flex-direction:column;gap:5px}
.mt-dev-row{display:flex;gap:8px;font-size:12.5px}
.mt-dev-key{flex:none;min-width:76px;color:var(--dsw-alias-label-tertiary,#999)}
.mt-dev-val{color:var(--dsw-alias-label-secondary,#888);word-break:break-all}
`;

    function injectStyles() {
      const el = document.createElement('style');
      el.dataset.plugin = 'meeting-transcriber';
      el.textContent = CSS;
      document.head.appendChild(el);
      return el;
    }

    function Icon(props) {
      const size = props?.size ?? 18;
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { flex: 'none', display: 'block', color: 'var(--dsw-alias-brand-primary,#247bbf)' },
      },
        h('rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }),
        h('path', { d: 'M5 11a7 7 0 0 0 14 0' }),
        h('path', { d: 'M12 18v3' }));
    }

    function Panel() {
      const [status, setStatus] = React.useState('idle');
      const [outputDir, setOutputDir] = React.useState('');
      const [devices, setDevices] = React.useState(null);
      const [speaker, setSpeaker] = React.useState('');
      const [audioInfo, setAudioInfo] = React.useState(null);
      const [autoDelete, setAutoDelete] = React.useState(true);
      const [msg, setMsg] = React.useState(null);
      const [busy, setBusy] = React.useState(false);

      const refreshAll = async () => {
        try { const s = await call('/status'); setStatus(s?.status || 'idle'); } catch { /* 连接失败不阻塞 */ }
        try { const c = await call('/settings'); setOutputDir(c?.outputDir || ''); if (typeof c?.autoDeleteAudio === 'boolean') setAutoDelete(c.autoDeleteAudio); } catch { /* ignore */ }
        try { const d = await call('/devices'); setDevices(d); } catch { /* ignore */ }
        try { const sp = await call('/speaker'); setSpeaker(sp?.speaker || ''); } catch { /* ignore */ }
        try { const ai = await call('/audio-info'); setAudioInfo(ai); } catch { /* ignore */ }
      };
      React.useEffect(() => {
        void refreshAll();
        const timer = setInterval(() => {
          call('/status').then((s) => { if (s && s.status) setStatus(s.status); }).catch(() => {});
        }, 2000);
        return () => clearInterval(timer);
      }, []);

      const toggle = async () => {
        if (busy) return;
        setBusy(true);
        setMsg(null);
        try {
          if (status === 'recording') {
            const v = await call('/stop', 'POST');
            setStatus('idle');
            setMsg(v?.status === 'done' ? ('已保存：' + (v.outputFile || '')) : (v?.message || '已结束'));
          } else if (status === 'idle') {
            await call('/start', 'POST');
            setStatus('recording');
            setMsg('已开始录制');
          }
        } catch (e) {
          setMsg('失败：' + (e && e.message ? e.message : e));
          void refreshAll();
        } finally {
          setBusy(false);
        }
      };

      const saveDir = async () => {
        if (busy) return;
        setBusy(true);
        setMsg(null);
        try {
          const v = await call('/settings', 'POST', { outputDir });
          setOutputDir(v?.outputDir || outputDir);
          setMsg('保存地址已更新');
        } catch (e) {
          setMsg('保存失败：' + (e && e.message ? e.message : e));
        } finally {
          setBusy(false);
        }
      };

      const refreshDevices = async () => {
        try {
          const d = await call('/devices');
          setDevices(d);
          setMsg('设备列表已刷新');
        } catch (e) {
          setMsg('刷新失败：' + (e && e.message ? e.message : e));
        }
      };

      const switchSpeaker = async () => {
        try {
          const v = await call('/speaker/toggle', 'POST');
          setSpeaker(v?.current || '');
          setMsg(v?.switchedTo === 'CABLE Input' ? '已切到 CABLE Input（可录对方声音）' : '已切回电脑扬声器');
        } catch (e) {
          setMsg('切换失败：' + (e && e.message ? e.message : e));
        }
      };

      const openListen = async () => {
        try {
          await call('/open-sound-settings', 'POST');
          setMsg('已打开「声音」对话框的录制标签 → 双击 CABLE Output → 侦听');
        } catch (e) {
          setMsg('打开失败：' + (e && e.message ? e.message : e));
        }
      };

      const cleanupAudio = async () => {
        try {
          const v = await call('/cleanup-audio', 'POST');
          const mb = ((v?.bytes || 0) / 1024 / 1024).toFixed(1);
          setMsg(`已删除 ${v?.deleted || 0} 个录音目录，释放 ${mb} MB`);
          try { const ai = await call('/audio-info'); setAudioInfo(ai); } catch { /* ignore */ }
        } catch (e) {
          setMsg('清理失败：' + (e && e.message ? e.message : e));
        }
      };

      const toggleAutoDelete = async (next) => {
        try {
          const v = await call('/settings', 'POST', { autoDeleteAudio: next });
          setAutoDelete(v?.autoDeleteAudio !== false);
          setMsg(next ? '已开启：转写后自动删除录音' : '已关闭：录音文件保留');
        } catch (e) {
          setMsg('设置失败：' + (e && e.message ? e.message : e));
        }
      };

      const recording = status === 'recording';
      const transcribing = status === 'transcribing';

      return h('div', { className: 'mt-root' },
        h('div', { className: 'mt-head' },
          h(Icon, { size: 20 }),
          h('div', null,
            h('div', { className: 'mt-title' }, 'dsh-MeetNotes'),
            h('div', { className: 'mt-sub' }, '录制双方对话，结束后自动转写成文字稿'))),

        h('div', { className: 'mt-card' },
          h('div', { className: 'mt-card-title' }, transcribing ? '转写中…' : (recording ? '正在录制' : '准备就绪')),
          h('button', {
            type: 'button', className: 'mt-btn',
            'data-variant': recording ? 'stop' : 'record',
            disabled: busy || transcribing,
            onClick: () => void toggle(),
          }, recording ? '■ 结束录制并转写' : '● 开始录制'),
          msg !== null ? h('div', { className: 'mt-banner' }, msg) : null),

        h('div', { className: 'mt-card' },
          h('div', { className: 'mt-card-title' }, '保存地址'),
          h('div', { className: 'mt-field' },
            h('span', { className: 'mt-field-label' }, '文字稿目录'),
            h('input', {
              className: 'mt-input', type: 'text', value: outputDir,
              placeholder: '例如 D:\\会议记录（留空用工作目录）',
              onChange: e => setOutputDir(e.target.value),
            }),
            h('button', { type: 'button', className: 'mt-btn', 'data-variant': 'ghost', disabled: busy, onClick: () => void saveDir() }, '保存')),
          h('div', { className: 'mt-field' },
            h('span', { className: 'mt-field-label' }, '转写后删录音'),
            h('input', { type: 'checkbox', checked: autoDelete, onChange: (e) => void toggleAutoDelete(e.target.checked) }),
            h('span', { className: 'mt-hint' }, autoDelete ? '已开启（只保留文字稿）' : '已关闭（保留录音文件）')),
          h('div', { className: 'mt-hint' }, '开始录制前设置；会后转写结果自动保存到这里。')),

        h('div', { className: 'mt-card' },
          h('div', { className: 'mt-card-title' }, '音频设备'),
          h('div', { className: 'mt-dev' },
            h('div', { className: 'mt-dev-row' },
              h('span', { className: 'mt-dev-key' }, '对方声音'),
              h('span', { className: 'mt-dev-val' }, devices?.cable || '未检测到 VB-Cable')),
            h('div', { className: 'mt-dev-row' },
              h('span', { className: 'mt-dev-key' }, '自己声音'),
              h('span', { className: 'mt-dev-val' }, devices?.mic || '未检测到麦克风')),
            h('div', { className: 'mt-dev-row' },
              h('span', { className: 'mt-dev-key' }, '当前扬声器'),
              h('span', { className: 'mt-dev-val' }, speaker || '读取中…'))),
          h('div', { className: 'mt-field' },
            h('button', { type: 'button', className: 'mt-btn', 'data-variant': 'ghost', onClick: () => void openListen() }, '打开 CABLE Output 侦听设置'),
            h('button', { type: 'button', className: 'mt-btn', 'data-variant': 'ghost', onClick: () => void refreshDevices() }, '刷新设备列表'),
            h('button', { type: 'button', className: 'mt-btn', 'data-variant': 'ghost', onClick: () => void cleanupAudio() }, '删除全部录音文件')),
          audioInfo !== null && audioInfo.count > 0 ? h('div', { className: 'mt-hint' }, `录音临时文件：${audioInfo.count} 个，占用 ${(audioInfo.bytes / 1024 / 1024).toFixed(1)} MB`) : null,
          h('div', { className: 'mt-hint' }, '切到 CABLE Input 才能录对方声音；需在系统声音设置里对 CABLE Output 开一次「侦听回放」，才能边录边听到对方。')));
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const slots = ctx.slots;
        if (slots === undefined) return;

        ctx.effect(() => {
          const el = injectStyles();
          return () => el.remove();
        }, 'meeting-transcriber: styles');

        const mount = (slot, options, Component, label) => ctx.effect(() => slots.inject(slot, () => {
          try {
            return slots.register(options, Component);
          } catch (error) {
            console.error('[meeting-transcriber] 注册插槽失败 ' + slot + '：' + (error && error.message ? error.message : error));
            return () => {};
          }
        }), label);

        // 侧边栏入口（全局面板列表）
        mount('sidebar.panellist', {
          name: 'sidebar.panellist', id: PANEL_ID, order: 130, label: () => 'MeetNotes',
        }, props => h(Icon, { size: 16 }), 'meeting-transcriber: sidebar entry');

        // 主面板
        mount('main', {
          name: 'main', key: PANEL_ID,
        }, () => h(Panel), 'meeting-transcriber: main panel');
      },
    };
  },
});
