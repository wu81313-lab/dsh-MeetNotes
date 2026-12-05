import soundcard as sc
import json
import sys


def find_devices():
    speakers = [s.name for s in sc.all_speakers()]
    mics = [m.name for m in sc.all_microphones()]
    cable = None
    mic = None
    for m in sc.all_microphones():
        if cable is None and 'CABLE' in m.name:
            cable = m.name
        elif mic is None and '麦克风' in m.name:
            mic = m.name
    return {
        'speakers': speakers,
        'mics': mics,
        'cable': cable,      # 对方声音设备（VB-Cable CABLE Output）
        'mic': mic,          # 自己声音设备（麦克风阵列）
    }


result = find_devices()
try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass
print(json.dumps(result, ensure_ascii=False))
