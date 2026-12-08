import sys
import re
import wave

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

import argparse

import torch

DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'

_PARA_MODEL = None


def get_paraformer():
    global _PARA_MODEL
    if _PARA_MODEL is None:
        from funasr import AutoModel
        _PARA_MODEL = AutoModel(
            model="paraformer-zh",
            vad_model="fsmn-vad",
            punc_model="ct-punc",
            device=DEVICE,
        )
    return _PARA_MODEL


def fmt_time(ms):
    total_sec = int(ms / 1000)
    h = total_sec // 3600
    m = (total_sec % 3600) // 60
    s = total_sec % 60
    if h > 0:
        return f"{h:02d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def audio_duration(path):
    """返回音频时长（秒）；文件无效返回 0"""
    try:
        with wave.open(path, 'rb') as w:
            rate = w.getframerate()
            return w.getnframes() / rate if rate else 0
    except Exception:
        return 0


def transcribe_timed(path, label):
    """paraformer 转写 + 按标点切句，返回 [(start_ms, label, sentence)]"""
    m = get_paraformer()
    res = m.generate(input=path, batch_size_s=300)
    if not res:
        return []
    r = res[0]
    text = r.get("text") or ""
    ts = r.get("timestamp") or []
    sentences = []
    cur = ""
    cur_start = None
    n_text = max(len(text), 1)
    n_ts = len(ts)
    for i, ch in enumerate(text):
        # 按比例把 text 位置映射到 timestamp 索引（避免英文/标点导致越界错位）
        if cur_start is None and ch.strip() and n_ts > 0:
            ts_i = min(int(i * n_ts / n_text), n_ts - 1)
            cur_start = ts[ts_i][0]
        cur += ch
        if ch in "。？！；":
            if cur.strip():
                sentences.append((cur_start or 0, label, cur.strip()))
            cur = ""
            cur_start = None
    if cur.strip():
        sentences.append((cur_start or 0, label, cur.strip()))
    return sentences


def merge_timed(all_sentences):
    """按时间排序，输出：说话人 + 时间戳 + 分句"""
    all_sentences.sort(key=lambda x: x[0])
    lines = []
    for start, label, sentence in all_sentences:
        lines.append(f"[{label}] {fmt_time(start)}")
        lines.append(sentence)
        lines.append("")
    return "\n".join(lines).strip()


def run_whisper(audio, model):
    from faster_whisper import WhisperModel
    m = WhisperModel(model, device="cpu", compute_type="int8")
    segments, info = m.transcribe(audio, language="zh")
    return "".join(s.text for s in segments)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--remote-wav', default=None)
    ap.add_argument('--local-wav', default=None)
    ap.add_argument('--audio', default=None)
    ap.add_argument('--engine', default='dual', choices=['dual', 'funasr', 'whisper'])
    ap.add_argument('--model', default=None)
    args = ap.parse_args()

    if args.remote_wav and args.local_wav:
        dur_r = audio_duration(args.remote_wav)
        dur_l = audio_duration(args.local_wav)
        # 空录音（时长 < 0.5 秒）直接返回空文字，避免转写引擎报错
        if dur_r < 0.5 and dur_l < 0.5:
            text = ''
        else:
            remote = transcribe_timed(args.remote_wav, "对方") if dur_r >= 0.5 else []
            local = transcribe_timed(args.local_wav, "我") if dur_l >= 0.5 else []
            text = merge_timed(remote + local)
    elif args.audio:
        if args.engine == 'whisper':
            text = run_whisper(args.audio, args.model or '')
        else:
            text = merge_timed(transcribe_timed(args.audio, "语音"))
    else:
        raise SystemExit('需要 --remote-wav/--local-wav 或 --audio')

    # Whisper 中文训练语料偏繁体，统一转简体（其他引擎转换无害）
    try:
        from opencc import OpenCC
        text = OpenCC('t2s').convert(text)
    except Exception:
        pass

    with open(args.out, "w", encoding="utf-8") as f:
        f.write(text)
    print("TRANSCRIBE_DONE " + args.out)


if __name__ == '__main__':
    main()
