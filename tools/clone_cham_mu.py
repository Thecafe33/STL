"""Đóng gói trang chấm mù – gọi từ tools/clone-cham-mu.mjs."""
import base64
import io
import json
import sys

import numpy as np
from PIL import Image

tmp, out = sys.argv[1:3]
M = np.linalg.inv(np.array([[0.82259287, 0.17753395, 0.0], [0.03319951, 0.9667835, 0.0], [0.01708535, 0.07239572, 0.91030148]]))
cases = json.load(open(tmp + '/cases.json'))


def jpg(p, w, h):   # Display P3 → sRGB để màn hình nào cũng hiện đúng
    x = np.fromfile(p, np.uint8).reshape(h, w, 4)[..., :3] / 255.0
    lin = np.clip(np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4) @ M.T, 0, 1)
    a = np.clip(np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055) * 255 + 0.5, 0, 255).astype(np.uint8)
    b = io.BytesIO()
    Image.fromarray(a).save(b, 'JPEG', quality=88, subsampling=0)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()


for i, c in enumerate(cases):
    for k in 'dab':
        c[k] = jpg(f'{tmp}/{i}_{k}.rgba', c['w'], c['h'])
key = base64.b64encode(json.dumps([c.pop('k') for c in cases]).encode()).decode()
html = '''<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chấm mù Clone màu</title>
<style>:root{color-scheme:dark}body{margin:0;background:#777;color:#fff;font:15px/1.45 system-ui,sans-serif}main{max-width:1200px;margin:auto;padding:12px 16px 40px}
.g{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}figure{margin:0}img{width:100%;max-height:58vh;object-fit:contain;display:block}figcaption{padding:6px 0;font-weight:600;text-align:center}
@media(max-width:700px){.g{grid-template-columns:1fr 1fr}.g figure:first-child{grid-column:1/-1}img{max-height:36vh}}
button{min-height:44px;padding:8px 14px;border:0;border-radius:10px;background:#444;color:#fff;font:inherit;cursor:pointer}button.on{background:#0a6b3d}button.no.on{background:#a32626}button:disabled{opacity:.4}
.r{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin:4px 0}.bar{display:flex;justify-content:space-between;align-items:center;margin-top:14px}select,input{min-height:40px;border-radius:8px;border:0;padding:0 8px;background:#444;color:#fff;font:inherit}a{color:#fff}details{margin-top:28px;font-size:13px}</style>
<main><p id="t"></p><div id="m"></div><details><summary>Nguồn ảnh (CC BY 2.0, đã đổi màu và thu nhỏ)</summary><div id="s"></div></details></main>
<script>const C=__C__,K="__K__";let i=0,R={},ten='';try{const o=JSON.parse(localStorage.chamMu||'{}');R=o.R||{};ten=o.ten||'';i=Math.min(o.i||0,C.length)}catch{}
const $=q=>document.querySelector(q),luu=()=>{try{localStorage.chamMu=JSON.stringify({R,ten,i})}catch{}},LY=['','Khác màu rõ','Da sai màu','Ám màu vùng xám','Cháy sáng','Mất chi tiết tối','Gãy dải màu'];
$('#s').innerHTML=C.map(c=>'<a target="_blank" rel="noopener"></a>').join(' · ');[...$('#s').children].forEach((a,n)=>{a.textContent=C[n].tg||C[n].id;a.href=C[n].url});
function ve(){if(i>=C.length)return xong();const c=C[i],r=R[i]||(R[i]={});$('#t').innerHTML='<b>Ca '+(i+1)+'/'+C.length+'</b> – So từng kết quả với <b>Ảnh đích</b>. Kết quả nào giống đủ để bạn dùng thì chọn “Đạt”.';
const o=(k,n)=>'<figure><img src="'+c[k]+'" alt="'+n+'"><figcaption>'+n+'</figcaption>'+(k=='d'?'':'<div class="r"><button data-k="'+k+'" data-v="1" class="'+(r[k]===1?'on':'')+'">Đạt</button><button data-k="'+k+'" data-v="0" class="no '+(r[k]===0?'on':'')+'">Không đạt</button></div>'+(r[k]===0?'<div class="r"><select aria-label="Lý do" data-l="'+k+'">'+LY.map(x=>'<option'+(r['l'+k]===x?' selected':'')+' value="'+x+'">'+(x||'Lý do…')+'</option>').join('')+'</select></div>':''))+'</figure>';
$('#m').innerHTML='<div class="g">'+o('d','Ảnh đích')+o('a','Kết quả A')+o('b','Kết quả B')+'</div><div class="bar"><button id="p" '+(i?'':'disabled')+'>Trước</button><button id="n" '+(r.a==null||r.b==null?'disabled':'')+'>Tiếp</button></div>';
document.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{r[b.dataset.k]=+b.dataset.v;luu();ve()});document.querySelectorAll('[data-l]').forEach(e=>e.onchange=()=>{r['l'+e.dataset.l]=e.value;luu()});$('#p').onclick=()=>{i--;luu();ve()};$('#n').onclick=()=>{i++;luu();ve();scrollTo(0,0)}}
function xong(){const k=JSON.parse(atob(K));let m=0,c=0;const ca=C.map((x,n)=>{const r=R[n],a=k[n]?'a':'b',b=k[n]?'b':'a';m+=r[a];c+=r[b];return{id:x.id,lut:x.lut,moi:r[a],cu:r[b],ly_do_moi:r['l'+a]||'',ly_do_cu:r['l'+b]||''}});
$('#t').innerHTML='<b>Xong.</b> Bản mới đạt '+m+'/'+C.length+' · bản 1.10.3 đạt '+c+'/'+C.length+'. Cần ít nhất 3 người chấm, tính theo đa số mỗi ca.';$('#m').innerHTML='<div class="r"><input id="ten" placeholder="Tên người chấm" aria-label="Tên người chấm"><button id="x">Tải tệp kết quả</button><button id="lai">Người khác chấm</button></div>';$('#ten').value=ten;$('#ten').oninput=e=>{ten=e.target.value;luu()};
$('#x').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({nguoi:ten,ca},null,1)],{type:'application/json'}));a.download='cham-mu-'+(ten||'ket-qua')+'.json';a.click()};$('#lai').onclick=()=>{if(confirm('Xoá phần chấm hiện tại để người khác chấm? Hãy tải tệp kết quả trước.')){R={};i=0;ten='';luu();ve()}}}
ve()</script></html>'''
with open(out, 'w', encoding='utf-8') as f:
    f.write(html.replace('__K__', key).replace('__C__', json.dumps(cases, ensure_ascii=False).replace('<', '\\u003c')))
print(out, round(len(html) / 1e3 + sum(len(c['d']) + len(c['a']) + len(c['b']) for c in cases) / 1e6, 1), 'MB')
