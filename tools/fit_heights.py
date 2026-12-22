#!/usr/bin/env python3
"""Подгонка geo (pivotX, pivotH, headExt) по высотам крюка из документа.
python3 tools/fit_heights.py <pivotX с чертежа, отрицательный> '[[стрела,вылет,высота],...]'
Результат сдвинут вниз так, чтобы высота нигде не завышалась более чем на 0,5 м."""
import sys,json,numpy as np
from scipy.optimize import least_squares
x0=float(sys.argv[1]); P=np.array(json.loads(sys.argv[2]),float)
H=lambda p:p[1]+np.sqrt(np.maximum((P[:,0]+p[2])**2-(P[:,1]-p[0])**2,0))
s=least_squares(lambda p:np.r_[H(p)-P[:,2],(p[0]-x0)*.4,p[2]*.3],[x0,.5,0]).x
e=H(s)-P[:,2]; d=max(0,e.max()-.5); s[1]-=d; e-=d
print(f"pivotX:{s[0]:.2f},pivotH:{s[1]:.2f},headExt:{s[2]:.2f}   отклонение {e.min():.2f} … {e.max():.2f} м")
