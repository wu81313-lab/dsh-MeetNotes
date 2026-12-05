import sys
import re

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

import argparse


def run_funasr_spk(audio):
    """FunASR + 说话人分离（paraformer-zh + cam++），输出每句话带说话人编号"""
    from funasr import AutoModel
    m = AutoModel(
        model="paraformer-zh",
        vad_model="fsmn-vad",
        punc_model="ct-punc",
        spk_model="cam++",
    )
    res = m.generate(input=audio, batch_size_s=300)
    lines = []
    if res and res[0].get("sentence_info"):
        for seg in res[0]["sentence_info"]:
            spk = seg.get("spk", 0)
            text = (seg.get("text") or "").strip()
            if text:
                lines.append(f"[说话人{spk + 1}] {text}")
    if not lines:
        lines.append((res[0].get("text") or "") if res else "")
    return "\n".join(lines)


def run_funasr(audio):
    """FunASR SenseVoice（快速，无说话人分离）"""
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
    # SenseVoice 输出带 <|zh|><|NEUTRAL|> 等标签，清掉
    return re.sub(r'<\|[^|]*\|>', '', text)


def run_whisper(audio, model):
    from faster_whisper import WhisperModel
    m = WhisperModel(model, device="cpu", compute_type="int8")
    segments, info = m.transcribe(audio, language="zh")
    return "".join(s.text for s in segments)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--audio', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--engine', default='funasr-spk', choices=['funasr-spk', 'funasr', 'whisper'])
    ap.add_argument('--model', default=None)
    args = ap.parse_args()

    if args.engine == 'funasr-spk':
        text = run_funasr_spk(args.audio)
    elif args.engine == 'funasr':
        text = run_funasr(args.audio)
    else:
        text = run_whisper(args.audio, args.model or '')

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
