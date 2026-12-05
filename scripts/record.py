import soundcard as sc
import numpy as np
import wave
import sys
import threading
import time
import argparse
import os

SR = 44100


def find_devices():
    cable_out = None
    mic = None
    for m in sc.all_microphones():
        if 'CABLE' in m.name:
            cable_out = m
        elif '麦克风' in m.name:
            mic = m
    return cable_out, mic


def save_wav(path, data, sr):
    data = np.clip(data, -1, 1)
    pcm = (data * 32767).astype(np.int16)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--duration', type=float, default=0.0)
    ap.add_argument('--stop-file', default=None)
    args = ap.parse_args()

    cable_out, mic = find_devices()
    if cable_out is None or mic is None:
        print("DEVICE_ERROR", file=sys.stderr)
        sys.exit(2)

    os.makedirs(args.out_dir, exist_ok=True)
    chunks_cable = []
    chunks_mic = []
    stop = threading.Event()

    def record_loop(device, chunks):
        try:
            with device.recorder(samplerate=SR) as rec:
                while not stop.is_set():
                    chunks.append(rec.record(4410))
        except Exception as e:
            print("REC_ERROR " + repr(e), file=sys.stderr)

    t1 = threading.Thread(target=record_loop, args=(cable_out, chunks_cable), daemon=True)
    t2 = threading.Thread(target=record_loop, args=(mic, chunks_mic), daemon=True)
    t1.start()
    t2.start()

    if args.duration > 0:
        time.sleep(args.duration)
    elif args.stop_file:
        while not os.path.exists(args.stop_file) and not stop.is_set():
            time.sleep(0.3)
    else:
        sys.stdin.readline()

    stop.set()
    t1.join(timeout=5)
    t2.join(timeout=5)

    def to_mono(a):
        return a.mean(axis=1) if a.ndim > 1 else a

    arr_cable = to_mono(np.concatenate(chunks_cable)) if chunks_cable else np.zeros(0, dtype=np.float32)
    arr_mic = to_mono(np.concatenate(chunks_mic)) if chunks_mic else np.zeros(0, dtype=np.float32)

    def normalize(a):
        peak = float(np.abs(a).max()) if len(a) else 0.0
        return a / peak if peak > 1.0 else a

    # 双路独立保存（对方=cable/remote，自己=mic/local），不混音
    remote_path = os.path.join(args.out_dir, 'remote.wav')
    local_path = os.path.join(args.out_dir, 'local.wav')
    save_wav(remote_path, normalize(arr_cable), SR)
    save_wav(local_path, normalize(arr_mic), SR)
    print("RECORD_DONE " + remote_path + "|" + local_path)


if __name__ == '__main__':
    main()
