"""Chuyển Real-ESRGAN SRVGGNetCompact (realesr-general-x4v3.pth, BSD-3, xinntao/Real-ESRGAN) sang ONNX – không cần PyTorch.

Đọc file .pth (zip + pickle) bằng unpickler tự viết, dựng đồ thị ONNX: conv 3x3 -> PReLU ... -> conv -> PixelShuffle(4)
+ cộng ảnh phóng to "lân cận gần nhất" (giống forward() gốc của SRVGGNetCompact).
python3 tools/upscale_onnx.py realesr-general-x4v3.pth ai/upscale_x4v3.onnx
"""
import sys, zipfile, pickle, io
import numpy as np
import onnx
from onnx import helper, numpy_helper, TensorProto


class _Storage:
    def __init__(self, key, dtype): self.key, self.dtype = key, dtype


def load_pth(path):
    z = zipfile.ZipFile(path)
    root = z.namelist()[0].split('/')[0]
    DT = {'FloatStorage': np.float32, 'HalfStorage': np.float16, 'LongStorage': np.int64}

    def rebuild(storage, offset, size, stride, *a):
        buf = np.frombuffer(z.read(f'{root}/data/{storage.key}'), storage.dtype)
        n = int(np.prod(size)) if size else 1
        arr = np.lib.stride_tricks.as_strided(buf[offset:], shape=size, strides=[s * buf.itemsize for s in stride]) if size else buf[offset:offset + 1]
        return np.array(arr[:n] if not size else arr)

    class U(pickle.Unpickler):
        def find_class(self, mod, name):
            if name == '_rebuild_tensor_v2': return rebuild
            if name in DT: return name
            return super().find_class(mod, name)

        def persistent_load(self, pid):
            _, storage_type, key, loc, n = pid
            return _Storage(key, DT[storage_type if isinstance(storage_type, str) else storage_type.__name__])
    d = U(io.BytesIO(z.read(f'{root}/data.pkl'))).load()
    return d.get('params', d.get('params_ema', d))


def build(sd, scale=4):
    # PReLU xen giữa các conv: body.{i}.weight 1D
    nodes2, x, inits2 = [], 'input', []
    for i in sorted({int(k.split('.')[1]) for k in sd}):
        w = sd[f'body.{i}.weight']
        if w.ndim == 4:
            b = sd[f'body.{i}.bias']
            inits2 += [numpy_helper.from_array(w.astype(np.float32), f'w{i}'), numpy_helper.from_array(b.astype(np.float32), f'b{i}')]
            nodes2.append(helper.make_node('Conv', [x, f'w{i}', f'b{i}'], [f'y{i}'], pads=[1, 1, 1, 1], kernel_shape=[3, 3]))
        else:   # PReLU, hệ số theo kênh
            inits2.append(numpy_helper.from_array(w.reshape(-1, 1, 1).astype(np.float32), f'a{i}'))
            nodes2.append(helper.make_node('PRelu', [x, f'a{i}'], [f'y{i}']))
        x = f'y{i}'
    nodes2.append(helper.make_node('DepthToSpace', [x], ['ps'], blocksize=scale, mode='CRD'))   # = PixelShuffle
    inits2.append(numpy_helper.from_array(np.array([1, 1, scale, scale], np.float32), 'sc'))
    nodes2.append(helper.make_node('Resize', ['input', '', 'sc'], ['base'], mode='nearest'))
    nodes2.append(helper.make_node('Add', ['ps', 'base'], ['output']))
    g = helper.make_graph(nodes2, 'srvgg_x4', [helper.make_tensor_value_info('input', TensorProto.FLOAT, [1, 3, 'h', 'w'])],
                          [helper.make_tensor_value_info('output', TensorProto.FLOAT, [1, 3, 'H', 'W'])], inits2)
    m = helper.make_model(g, opset_imports=[helper.make_opsetid('', 17)])
    m.ir_version = 8
    onnx.checker.check_model(m)
    return m


if __name__ == '__main__':
    # python3 tools/upscale_onnx.py general-x4v3.pth out.onnx [general-wdn-x4v3.pth độ_khử_nhiễu]
    # trộn trọng số như "dni" trong inference_realesrgan.py: 0.5 = giữ kết cấu da/vải, vẫn sạch nhiễu
    sd = load_pth(sys.argv[1])
    if len(sys.argv) > 4:
        s, wdn = float(sys.argv[4]), load_pth(sys.argv[3])
        sd = {k: s * sd[k] + (1 - s) * wdn[k] for k in sd}
    print(len(sd), 'tensor', sum(v.size for v in sd.values()), 'tham số')
    onnx.save(build(sd), sys.argv[2])
