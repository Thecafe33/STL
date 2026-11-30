"""So sánh số đo: Poco gốc -> ảnh mẫu -> kết quả. In bảng dễ đọc."""
import json, sys, os, glob
sys.path.insert(0, os.path.dirname(__file__))
import analyze

cfg = json.load(open(sys.argv[1])); outdir = sys.argv[2]
sel = cfg['poco_nang'] + cfg['poco_may_cua_ban']
res_items = []
for it in sel:
    stem = os.path.splitext(os.path.basename(it['path']))[0]
    res_items.append({'path': os.path.join(outdir, f'p3_{stem}.png'), 'wm': it.get('wm', False), 'prof': 'p3'})
groups = {'goc': sel, 'mau': cfg[sys.argv[3] if len(sys.argv) > 3 else 'S1_mau'], 'kq': res_items}
st = {}
for g, items in groups.items():
    lab, pct = analyze.collect([(i['path'], i.get('box'), i.get('wm', False), i.get('prof')) for i in items])
    st[g] = analyze.stats(lab, pct)
rows = []
for k in ['p1', 'p5', 'p25', 'p50', 'p75', 'p95', 'p99']:
    rows.append((f'Độ sáng {k}', *(st[g]['L_pct_mean_per_image'][k] for g in groups)))
for z in st['mau']['ngai_mau_trung_tinh']:
    for c in 'ab':
        rows.append((f'Ám {c} vùng {z}', *(st[g]['ngai_mau_trung_tinh'].get(z, {}).get(c) for g in groups)))
for n in analyze.SECTORS:
    for f in ['hue', 'C_med', 'L_med']:
        rows.append((f'{n} {f}', *((st[g]['nhom_mau'][n] or {}).get(f) for g in groups)))
for z in st['mau']['do_dam_theo_do_sang']:
    rows.append((f'Độ đậm L {z}', *(st[g]['do_dam_theo_do_sang'].get(z) for g in groups)))
print(f"{'chỉ số':28s}{'Poco gốc':>10s}{'Mẫu S1':>10s}{'Kết quả':>10s}")
for r in rows:
    print(f'{r[0]:28s}' + ''.join(f'{(v if v is not None else float("nan")):10.4f}' for v in r[1:]))
json.dump(st, open(os.path.join(outdir, 'so_do.json'), 'w'), ensure_ascii=False, indent=1)
