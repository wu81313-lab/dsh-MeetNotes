# 会议录音转写

录制腾讯会议 / 钉钉会议的双方对话，结束后自动转写成文字稿，保存到指定目录。

## 用法

在对话里让助手调用工具 `meeting_record`：

- `action=start`（可选 `outputDir`）开始录制双方对话
- `action=stop` 结束录制并自动转写、落盘为 `会议记录_<时间戳>.md`
- `action=status` 查询当前状态

## 前提

- 已安装 VB-Cable 虚拟声卡（用于抓取对方声音，本机 SoundWire 声卡不支持 WASAPI loopback）
- 开会时把会议软件的扬声器输出设为 `CABLE Input`
- 本机已安装 Python + `soundcard` + `faster-whisper`

## 限制

- 录制他人对话前请确保已征得对方同意
- 转写为本地 faster-whisper base 模型，识别为简体/繁体混合，语义准确
