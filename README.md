# dsh-MeetNotes

DSH（DeepSeek Harness）插件：**会议录音 + 自动转写 + 说话人分离**。

在腾讯会议 / 钉钉会议中一键开始录制双方对话，结束后自动转写成带说话人标注的文字稿，保存到指定目录。

## 功能特性

- **双路录音**：同时录制「对方声音」（VB-Cable 虚拟声卡）和「自己声音」（物理麦克风），不遗漏任何一方
- **说话人分离**：FunASR `paraformer-zh` + `cam++` 说话人模型，自动标注 `[说话人1]`、`[说话人2]`…
- **快速转写**：CPU 约 8.5 倍实时（1 小时会议约 7 分钟）
- **自动落盘**：Markdown 格式，保存到可配置目录
- **面板操作**：侧边栏入口 + 完整面板（开始/结束录制、保存地址、音频设备、一键切换扬声器、打开侦听设置）

## 系统要求

- Windows 10/11
- 已安装 [VB-Cable](https://vb-audio.com/Cable/) 虚拟声卡
- DSH（DeepSeek Harness）
- Python 3.10+，依赖：
  ```bash
  pip install soundcard faster-whisper funasr torch torchaudio opencc-python-reimplemented pycaw
  ```

## 安装

1. 克隆到 DSH 插件目录：
   ```bash
   git clone https://github.com/wu81313-lab/dsh-MeetNotes.git
   ```
2. 在插件目录内安装依赖：
   ```bash
   pnpm install
   ```
3. 在 DSH 中启用插件（插件管理 → 安装本地插件，选择该目录）
4. 刷新 DSH 页面，左侧导航栏出现「MeetNotes」入口

## 音频配置（关键）

### 腾讯会议设置

| 项 | 设置 |
|---|---|
| 选择扬声器 | `CABLE Input (VB-Audio Virtual Cable)` |
| 选择麦克风 | 物理麦克风（如 `麦克风阵列`） |

### 侦听回放（听到对方声音）

`CABLE Output` 属性 → **侦听** → ✅ 勾选「侦听此设备」→「通过此设备播放」选 **默认播放设备**。

这样换蓝牙耳机/扬声器时自动跟随，无需手动改。

> 面板里有「打开 CABLE Output 侦听设置」按钮，可快速跳转到系统声音设置。

## 使用

1. 打开 MeetNotes 面板
2. 设置「文字稿目录」（保存地址）
3. 点「● 开始录制」
4. 会议结束后点「■ 结束录制并转写」
5. 文字稿自动保存到目录，格式：
   ```markdown
   # 会议记录 2026-12-05T14-50-54

   [说话人1] 今天下午三点，
   [说话人2] 我们开项目评审会议讨论新版本的发布时间。
   ```

## 技术实现

| 模块 | 说明 |
|---|---|
| `scripts/record.py` | soundcard 双路录音（CABLE Output + 麦克风），混音保存 WAV |
| `scripts/transcribe.py` | FunASR 说话人分离转写（paraformer-zh + cam++ + fsmn-vad + ct-punc） |
| `scripts/list_devices.py` | 音频设备枚举 |
| `scripts/get_speaker.py` | 查询当前默认播放设备 |
| `scripts/nircmdc.exe` | 切换默认播放设备（NirSoft 工具） |
| `index.js` | Host：录音状态机、转写调度、HTTP API、配置持久化 |
| `client.js` | Client：侧边栏入口 + 主面板 UI |

## 说明

- 说话人分离是**按声音聚类**（区分「声音A/声音B」），不是「认出具体人名」。要认出具体人名需额外做声纹注册。
- 录音他人需遵守当地法律法规，务必获得对方同意。

## License

MIT
