"""Nén trọng số Depth Anything V2 Small (ONNX) sang int8 theo kênh (DequantizeLinear, gấp hằng lúc nạp -> chạy fp32).
python3 tools/depth_pack.py depth_anything_v2_vits.onnx ai/depth_anything_v2_small_w8.onnx"""
import onnx, numpy as np, sys
from onnx import inliner
from onnx import numpy_helper, helper, TensorProto
m=inliner.inline_local_functions(onnx.load(sys.argv[1])); g=m.graph
new_init=[]; new_nodes=[]
for t in list(g.initializer):
    a=numpy_helper.to_array(t)
    if a.dtype!=np.float32 or a.size<4096 or a.ndim<2:
        new_init.append(t); continue
    ax=0
    red=tuple(i for i in range(a.ndim) if i!=ax)
    sc=np.abs(a).max(axis=red)/127.0; sc[sc==0]=1e-8
    q=np.clip(np.round(a/sc.reshape([-1]+[1]*(a.ndim-1))),-127,127).astype(np.int8)
    n=t.name
    new_init+= [numpy_helper.from_array(q,n+'_q'), numpy_helper.from_array(sc.astype(np.float32),n+'_s')]
    new_nodes.append(helper.make_node('DequantizeLinear',[n+'_q',n+'_s'],[n],axis=ax))
del g.initializer[:]; g.initializer.extend(new_init)
nodes=list(g.node); del g.node[:]; g.node.extend(new_nodes+nodes)
onnx.save(m, sys.argv[2])
