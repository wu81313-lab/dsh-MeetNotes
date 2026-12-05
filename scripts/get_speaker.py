import soundcard as sc
import sys

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass
print(sc.default_speaker().name)
