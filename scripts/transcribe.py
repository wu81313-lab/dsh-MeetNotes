import sys
import re

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

import argparse


def run_diarize(path):
    """对方声音：paraformer-zh + cam++（说话人分离），返回 sentence_info"""
    from funasr import AutoModel
    m = AutoModel(
        model="paraformer-zh",
        vad_model="fsmn-vad",
        punc_model="ct-punc",
        spk_model="cam++",
    )
    res = m.generate(input=path, batch_size_s=300)
    if res and res[0].get("sentence_info"):
        return res[0]["sentence_info"]
    return []


def run_asr(path):
    """自己声音：paraformer-zh（不分离说话人），返回 sentence_info"""
    from funasr import AutoModel
    m = AutoModel(
        model="paraformer-zh",
        vad_model="fsmn-vad",
        punc_model="ct-punc",
    )
    res = m.generate(input=path, batch_size_s=300)
    if res and res[0].get("sentence_info"):
        return res[0]["sentence_info"]
    return []


def run_sensevoice(audio):
    """兼容：单路 SenseVoice 转写"""
    from funasr import AutoModel
    m = AutoModel(
        model="iic/SenseVoiceSmall",
        vad_model="fsmn-vad",
        vad_kwargs={"max_single_segment_time": 30000},
        device="cpu",
    )
    res = m.generate(
        input=audio,
        cache={},
        language="zh",
        use_itn=True,
        batch_size_s=60,
        merge_vad=True,
        merge_length_s=15,
    )
    text = res[0]["text"] if res else ""
    return re.sub(r'<\|[^|]*\|>', '', text)


def run_whisper(audio, model):
    from faster_whisper import WhisperModel
    m = WhisperModel(model, device="cpu", compute_type="int8")
    segments, info = m.transcribe(audio, language="zh")
    return "".join(s.text for s in segments)


def merge_dual(remote_segs, local_segs):
    """按时间戳合并两路结果：对方 -> [对方-N]，自己 -> [我]"""
    items = []
    for seg in remote_segs:
        text = (seg.get("text") or "").strip()
        if text:
            spk = seg.get("spk", 0)
            items.append({
                "start": seg.get("start", 0),
                "label": f"对方-{spk + 1}",
                "text": text,
            })
    for seg in local_segs:
        text = (seg.get("text") or "").strip()
        if text:
            items.append({
                "start": seg.get("start", 0),
                "label": "我",
                "text": text,
            })
    items.sort(key=lambda x: x["start"])
    return "\n".join(f"[{it['label']}] {it['text']}" for it in items)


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
        remote = run_diarize(args.remote_wav)
        local = run_diarize(args.local_wav)
        text = merge_dual(remote, local)
    elif args.audio:
        if args.engine == 'whisper':
            text = run_whisper(args.audio, args.model or '')
        else:
            text = run_sensevoice(args.audio)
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
