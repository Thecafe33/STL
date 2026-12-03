"""Thêm ánh tím hồng cho LUT: trời xanh -> lavender, vùng sáng/trung ửng hồng. python3 tint_lut.py vào.png ra_stem mức"""
import sys, numpy as np
sys.path.insert(0,'/home/user/STL/tools')
from colorlib import eotf, oetf, lin_to_oklab, M_P3, to_lch
from lookengine import to_gamut, write_cube
from render import write_png_strip
from soften_lut import read_strip
lut=read_strip(sys.argv[1]); k=float(sys.argv[3])
lab=lin_to_oklab(eotf(lut),M_P3); L,C,h=to_lch(lab)
d=(h-240+180)%360-180; sky=np.exp(-0.5*(d/35)**2)
h2=h+k*sky*12                                 # trời xanh -> xanh lavender
o=np.stack([L,C*np.cos(np.radians(h2)),C*np.sin(np.radians(h2))],-1)
m=np.clip((L-0.35)/0.4,0,1)                   # sáng/trung: ánh tím hồng
o[...,1]+=k*0.010*m; o[...,2]-=k*0.004*m
lut=oetf(to_gamut(o)); write_cube(lut,sys.argv[2]+'.cube','J2'); write_png_strip(lut,sys.argv[2]+'.png')
