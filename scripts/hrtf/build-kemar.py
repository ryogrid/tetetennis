#!/usr/bin/env python3
"""Makes src/sound/kemar.bin, the ears of the game, from the MIT KEMAR measurements.

    python3 scripts/hrtf/build-kemar.py [MIT_KEMAR_normal_pinna.sofa]

Needs numpy and libmysofa (Debian/Ubuntu: libmysofa1, which brings the data along).
Only needed to change the table; the result is kept in the repository.

What is done to the measurements (Gardner and Martin 1994, see src/sound/CREDIT.md):
 - the average over all directions is taken out, so that the measuring loudspeaker, the
   ear canal and the headphones' own tuning do not colour the sound (diffuse-field
   equalisation); below 150 Hz and above 15 kHz, where they hold little, the level is kept;
 - what tells front from back is made BOLD times as large. Ears that are not the
   listener's own mix the two up, and exaggerating the difference helps against it;
 - each response is stored as minimum phase, with its arrival time beside it.

File, little endian: int16 header [azimuths, elevations, taps, sample rate / 100,
lowest elevation, step of elevation], then for every elevation and azimuth of the LEFT
ear (the head is symmetric) int16 arrival in 1/10 us, then int16 taps / 8192.
Azimuth 0 is ahead and grows to the right.
"""
import ctypes as C
import os
import sys

import numpy as np

AZ, ELEV, TAPS, SR, N = 72, (-30, 0, 30), 96, 44100, 2048
BOLD, MOST = 2.0, 6.0  # factor, and dB that one direction is changed at most


class Attribute(C.Structure):
    pass


class Array(C.Structure):
    _fields_ = [('values', C.POINTER(C.c_float)), ('elements', C.c_uint), ('attributes', C.POINTER(Attribute))]


class Hrtf(C.Structure):
    _fields_ = [(k, C.c_uint) for k in 'ICRENM'] + [
        (k, Array) for k in ('listener', 'receiver', 'source', 'emitter', 'up', 'view', 'ir', 'rate', 'delay')]


def load(path):
    lib = C.CDLL('libmysofa.so.1')
    lib.mysofa_load.restype = C.POINTER(Hrtf)
    lib.mysofa_load.argtypes = [C.c_char_p, C.POINTER(C.c_int)]
    err = C.c_int()
    h = lib.mysofa_load(path.encode(), C.byref(err))[0]
    values = lambda a: np.ctypeslib.as_array(a.values, (a.elements,)).copy()
    assert values(h.rate)[0] == SR
    return values(h.source).reshape(h.M, 3), values(h.ir).reshape(h.M, h.R, h.N)


place, ir = load(sys.argv[1] if len(sys.argv) > 1 else '/usr/share/libmysofa/MIT_KEMAR_normal_pinna.sofa')
freq = np.fft.rfftfreq(N, 1 / SR)


def smooth(db, share=1 / 6):
    """Averages over a band of `share` of an octave around each frequency."""
    total = np.concatenate([[0], np.cumsum(db)])
    k = np.arange(len(db))
    lo = np.floor(k * 2 ** (-share / 2)).astype(int)
    hi = np.minimum(np.ceil(k * 2 ** (share / 2)).astype(int), len(db) - 1)
    return (total[hi + 1] - total[lo]) / (hi + 1 - lo)


def arrival(x):
    """Seconds until the sound is there: a tenth of the peak, between samples."""
    fine = np.fft.irfft(np.fft.rfft(x, N), N * 16) * 16
    return np.argmax(np.abs(fine) > 0.1 * np.abs(fine).max()) / (SR * 16)


# loudness of the average direction, each weighted by its share of the sphere
weight = np.array([np.cos(np.radians(min(e, 88))) / np.sum(np.abs(place[:, 1] - e) < 1) for e in place[:, 1]])
power = np.abs(np.fft.rfft(ir, N, axis=2)) ** 2
average = smooth(10 * np.log10((power.mean(1) * (weight / weight.sum())[:, None]).sum(0)))
lo, hi = np.argmin(np.abs(freq - 150)), np.argmin(np.abs(freq - 15000))


def left(az, el):
    """dB and arrival at the left ear, between the two nearest measured directions."""
    ring = np.flatnonzero(np.abs(place[:, 1] - el) < 1)
    off = (360 - place[ring, 0] - az + 180) % 360 - 180  # the data counts to the left
    a, b = ring[off <= 0][np.argmax(off[off <= 0])], ring[off >= 0][np.argmin(off[off >= 0])]
    da, db = -off[off <= 0].max(), off[off >= 0].min()
    t = 0 if da + db == 0 else da / (da + db)
    out = []
    for i in (a, b):
        level = smooth(10 * np.log10(power[i, 0] + 1e-9) - average, 1 / 12)
        level[:lo] = level[lo]
        level[hi:] = level[hi]
        out.append((level, arrival(ir[i, 0])))
    return out[0][0] * (1 - t) + out[1][0] * t, out[0][1] * (1 - t) + out[1][1] * t


table = {(e, a): left(a * 360 / AZ, e) for e in ELEV for a in range(AZ)}


def both(e, a):
    """dB of the two ears together."""
    return 10 * np.log10(sum(10 ** (table[e, k % AZ][0] / 10) for k in (a, -a)))


first = min(at for _, at in table.values())
delays, taps = [], []
for e in ELEV:
    for a in range(AZ):
        level, at = table[e, a]
        # against the same place with front and back exchanged; alike for both ears, so
        # that left and right stay as they were measured
        differ = smooth(both(e, a) - both(e, AZ // 2 - a), 1 / 3) * (BOLD - 1) / 2
        level = level + np.clip(differ, -MOST, MOST) * (freq > 500)
        cepstrum = np.fft.irfft(level * np.log(10) / 20, N)  # minimum phase of this level
        cepstrum[1:N // 2] *= 2
        cepstrum[N // 2 + 1:] = 0
        x = np.fft.irfft(np.exp(np.fft.rfft(cepstrum)), N)[:TAPS]
        x[-16:] *= np.cos(np.linspace(0, np.pi / 2, 16)) ** 2
        delays.append(round((at - first) * 1e7))
        taps.append(x)

taps = np.array(taps)
assert np.abs(taps).max() < 3.99, np.abs(taps).max()
out = os.path.join(os.path.dirname(__file__), '../../src/sound/kemar.bin')
with open(out, 'wb') as f:
    f.write(np.array([AZ, len(ELEV), TAPS, SR // 100, ELEV[0], ELEV[1] - ELEV[0]], '<i2').tobytes())
    f.write(np.array(delays, '<i2').tobytes())
    f.write(np.round(taps * 8192).astype('<i2').tobytes())
print(os.path.getsize(out), 'bytes; largest tap', np.abs(taps).max().round(2),
      '; latest arrival', max(delays) / 10, 'us')
