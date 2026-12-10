"""Generates the alert sounds (run: python3 scripts/make-sounds.py). Output is committed in assets/sounds/.
new_order.wav: a two-tone siren (880/660 Hz, 4 beats) that loops cleanly; near full scale so it is
audible over warehouse noise. beep_ok.wav: short high beep. beep_err.wav: harsh low double buzz."""
import wave, struct, math, os
RATE = 44100
out = os.path.join(os.path.dirname(__file__), '..', 'assets', 'sounds')

def tone(freq, ms, amp, square=0.0):
    n = int(RATE * ms / 1000); fade = int(RATE * 0.008); s = []
    for i in range(n):
        v = math.sin(2 * math.pi * freq * i / RATE)
        if square: v = (1 - square) * v + square * (1.0 if v >= 0 else -1.0)
        env = min(1, i / fade, (n - i) / fade)
        s.append(v * amp * env)
    return s

def silence(ms): return [0.0] * int(RATE * ms / 1000)

def save(name, samples):
    with wave.open(os.path.join(out, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, x)) * 32767)) for x in samples))

siren = []
for _ in range(2):
    siren += tone(880, 280, 0.95, 0.5) + tone(660, 280, 0.95, 0.5)
siren += silence(120)
save('new_order.wav', siren)
save('beep_ok.wav', tone(1320, 110, 0.6))
save('beep_err.wav', tone(180, 170, 0.9, 0.8) + silence(60) + tone(180, 170, 0.9, 0.8))
