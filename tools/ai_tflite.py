# Chuyển mô hình ONNX của STL sang TFLite cho bản Android (StlAiPlugin chạy bằng LiteRT + GPU của máy).
# Cần: pip install onnx onnxsim onnxruntime onnx2tf tensorflow ai-edge-litert flatbuffers
#   python tools/ai_tflite.py depth   → ai/depth_v2s_fp16.tflite   (Depth Anything V2 Small, 518×518)
#   python tools/ai_tflite.py up      → ai/upscale_x4v3_t256.tflite (Real-ESRGAN x4v3, ô 256×256, đầu ra NHWC)
# Các bước: bung trọng số int8 → float32, bỏ GATHER/tensor 5 chiều (GPU không nhận), onnx2tf, rồi nén trọng số
# float32 → float16 + DEQUANTIZE (chuẩn fp16 của TFLite, chạy cả CPU lẫn GPU). Sai khác so với ONNX: độ sâu ~0,2%, phóng to < 1/255.
import sys, os, subprocess, tempfile, glob, numpy as np, onnx
from onnx import numpy_helper, helper, inliner, shape_inference
from onnxsim import simplify
ROOT = os.path.join(os.path.dirname(__file__), '..', 'ai')

def fold_depth(src, dst):
    m = inliner.inline_local_functions(onnx.load(src)); m, _ = simplify(m)
    inits = {i.name: numpy_helper.to_array(i) for i in m.graph.initializer}; new = {}; keep = []
    g = lambda k: new.get(k, inits.get(k))
    for n in m.graph.node:
        ins = list(n.input)
        if n.op_type == 'DequantizeLinear' and all(g(i) is not None for i in ins if i):
            x, s = g(ins[0]).astype(np.float32), g(ins[1]).astype(np.float32)
            z = g(ins[2]).astype(np.float32) if len(ins) > 2 and ins[2] else np.float32(0)
            ax = [a.i for a in n.attribute if a.name == 'axis']; ax = ax[0] if ax else 1
            if s.ndim == 1 and x.ndim > 1 and s.size > 1:
                sh = [1] * x.ndim; sh[ax] = -1; s = s.reshape(sh); z = z.reshape(sh) if np.ndim(z) else z
            new[n.output[0]] = ((x - z) * s).astype(np.float32); continue
        if n.op_type == 'CastLike' and all(g(i) is not None for i in ins):
            new[n.output[0]] = g(ins[0]).astype(g(ins[1]).dtype); continue
        keep.append(n)
    del m.graph.node[:]; m.graph.node.extend(keep)
    for k, v in new.items(): m.graph.initializer.append(numpy_helper.from_array(v, k))
    mi = shape_inference.infer_shapes(m)
    ty = {v.name: v.type.tensor_type.elem_type for v in list(mi.graph.value_info) + list(mi.graph.input)}
    ty.update({i.name: i.data_type for i in m.graph.initializer})
    for n in m.graph.node:
        if n.op_type == 'CastLike':
            same = ty.get(n.input[0]) == ty.get(n.input[1])
            n.op_type = 'Identity' if same else 'Cast'; del n.input[1]
            if not same: n.attribute.append(helper.make_attribute('to', 1))
    m, _ = simplify(m)
    # q,k,v: Reshape 5D → Transpose → Gather  ⇒  Slice + Reshape 4D + Transpose
    m = shape_inference.infer_shapes(m)
    vi = {v.name: [d.dim_value for d in v.type.tensor_type.shape.dim] for v in m.graph.value_info}
    ini = {i.name: numpy_helper.to_array(i) for i in m.graph.initializer}
    prod = {o: n for n in m.graph.node for o in n.output}
    G = m.graph; out = []; rm = set(); c = 0
    def const(name, arr): G.initializer.append(numpy_helper.from_array(np.array(arr, np.int64), name)); return name
    for n in list(G.node):
        if n.op_type != 'Gather': out.append(n); continue
        k = int(ini[n.input[1]]); ax = [a.i for a in n.attribute if a.name == 'axis'][0]; t = prod.get(n.input[0]); p = f'g{c}'; c += 1
        if t is not None and t.op_type == 'Transpose' and list(t.attribute[0].ints) == [2, 0, 3, 1, 4]:
            r = prod[t.input[0]]; _, L, _, H, D = vi[t.input[0]]; C = H * D
            out.append(helper.make_node('Slice', [r.input[0], const(p + 's', [k * C]), const(p + 'e', [(k + 1) * C]), const(p + 'a', [1])], [p + '_sl']))
            out.append(helper.make_node('Reshape', [p + '_sl', const(p + 'sh', [1, L, H, D])], [p + '_r']))
            out.append(helper.make_node('Transpose', [p + '_r'], [n.output[0]], perm=[0, 2, 1, 3]))
            rm.update([t.name, r.name])
        else:
            sh = list(vi[n.input[0]]); sh.pop(ax)
            out.append(helper.make_node('Reshape', [n.input[0], const(p, sh)], [n.output[0]]))
    del G.node[:]; G.node.extend([n for n in out if not n.name or n.name not in rm])
    m, _ = simplify(m); onnx.save(m, dst)

def fix_up(src, dst, T=256):
    m = onnx.load(src)
    for d in m.graph.input[0].type.tensor_type.shape.dim[2:]: d.ClearField('dim_param'); d.dim_value = T
    ini = {i.name: i for i in m.graph.initializer}
    conv = [n for n in m.graph.node if n.op_type == 'Conv'][-1]
    order = [c * 16 + d for d in range(16) for c in range(3)]   # CRD → DCR (TFLite DEPTH_TO_SPACE)
    for nm in conv.input[1:]:
        a = numpy_helper.to_array(ini[nm]); ini[nm].CopyFrom(numpy_helper.from_array(a[order].copy(), nm))
    for n in m.graph.node:
        if n.op_type == 'DepthToSpace':
            for a in n.attribute:
                if a.name == 'mode': a.s = b'DCR'
    m.graph.node.append(helper.make_node('Transpose', [m.graph.output[0].name], ['out_nhwc'], perm=[0, 2, 3, 1]))
    o = m.graph.output[0]; o.name = 'out_nhwc'; o.type.tensor_type.ClearField('shape')
    onnx.save(m, dst)

def fp16w(src, dst, S):
    import flatbuffers
    m = S.ModelT.InitFromObj(S.Model.GetRootAsModel(open(src, 'rb').read(), 0))
    codes = [c.builtinCode or c.deprecatedBuiltinCode for c in m.operatorCodes]
    if S.BuiltinOperator.DEQUANTIZE not in codes:
        oc = S.OperatorCodeT(); oc.builtinCode = oc.deprecatedBuiltinCode = S.BuiltinOperator.DEQUANTIZE; oc.version = 3
        m.operatorCodes.append(oc); codes.append(S.BuiltinOperator.DEQUANTIZE)
    dq = codes.index(S.BuiltinOperator.DEQUANTIZE); g = m.subgraphs[0]; cons = {}
    for oi, op in enumerate(g.operators):
        for t in (op.inputs if op.inputs is not None else []): cons.setdefault(int(t), []).append(oi)
    newops = {}
    for ti, t in enumerate(list(g.tensors)):
        if t.type != S.TensorType.FLOAT32 or not t.buffer or ti not in cons: continue
        b = m.buffers[t.buffer]
        if b.data is None or len(b.data) < 4096: continue
        h = S.BufferT(); h.data = np.frombuffer(np.frombuffer(bytes(bytearray(b.data)), np.float32).astype(np.float16).tobytes(), np.uint8)
        m.buffers.append(h)
        t16 = S.TensorT(); t16.shape = t.shape; t16.type = S.TensorType.FLOAT16; t16.buffer = len(m.buffers) - 1
        t16.name = (t.name.decode() if isinstance(t.name, bytes) else t.name) + '_fp16'
        g.tensors.append(t16); b.data = None; t.buffer = 0
        op = S.OperatorT(); op.opcodeIndex = dq; op.inputs = np.array([len(g.tensors) - 1], np.int32); op.outputs = np.array([ti], np.int32)
        newops.setdefault(min(cons[ti]), []).append(op)
    g.operators = [x for oi, op in enumerate(g.operators) for x in newops.get(oi, []) + [op]]
    b = flatbuffers.Builder(1 << 20); b.Finish(m.Pack(b), file_identifier=b'TFL3'); open(dst, 'wb').write(b.Output())

def convert(onnx_path, out_name):
    with tempfile.TemporaryDirectory() as td:
        subprocess.run(['onnx2tf', '-i', onnx_path, '-o', td], check=True)
        sys.path.insert(0, td); import schema_generated as S   # onnx2tf ghi kèm schema TFLite
        f32 = glob.glob(os.path.join(td, '*_float32.tflite'))[0]
        fp16w(f32, os.path.join(ROOT, out_name), S)
    print('→ ai/' + out_name)

if __name__ == '__main__':
    what = sys.argv[1] if len(sys.argv) > 1 else 'all'
    with tempfile.TemporaryDirectory() as td:
        if what in ('depth', 'all'):
            p = os.path.join(td, 'depth.onnx'); fold_depth(os.path.join(ROOT, 'depth_anything_v2_small_w8.onnx'), p); convert(p, 'depth_v2s_fp16.tflite')
        if what in ('up', 'all'):
            p = os.path.join(td, 'up256.onnx'); fix_up(os.path.join(ROOT, 'upscale_x4v3.onnx'), p); convert(p, 'upscale_x4v3_t256.tflite')
