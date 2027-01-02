# 小鸭体映射便携复算包

在图 15.1 的 `source/` 目录运行以下命令。

```powershell
python solve.py
```

只需 Python、NumPy、SciPy，无需 meshio、其他工作区代码或网络。实际验证环境为 Python 3.11.9、NumPy 2.4.6、SciPy 1.17.1。需要安装相同依赖时可运行：

```powershell
python -m pip install numpy==2.4.6 scipy==1.17.1
```

随带文件：

- `official-duck2.mesh`：VOLMAP 官方 G6 原始体网格，2464 点、12601 四面体。
- `official-duck2_pc.txt`：官方 901 个边界顶点的目标坐标。
- `g6-duck2-volume-map.npz`：此前已验证的结果，只在本次求解完成后读入作数值比较，不向求解器提供内部目标坐标。
- `solve.py`：内嵌 Medit 读取、边界提取、P1 FEM 调和延拓及固定边界的局部 SLSQP 最小位移修复。所有文件路径相对于脚本，无绝对工作区路径。

输出仅写入同目录 `recomputed/`：`harmonic.npz`、最终 `data.npz`、`optimization-progress.json` 与 `validation.json`。再次运行会更新这些输出，不覆盖三个输入原件，也不改当前场景。

默认精确复现原 VTU 的两项格式转换：官方顶点先转 float32，再以 float64 求解；四面体索引顺序采用 `[0,2,1,3]`。最大坐标舍入为 1.4884e−8。这些约定已与历史 NPZ 逐项核对。可用 `python solve.py --source-precision float64` 直接使用官方原始双精度坐标，但该结果不要求与历史 float32 输入的求解完全相同。`--assemble-only` 可仅检查调和装配，不作修复。

已实际执行完整默认求解，约 1.44 秒。重新装配得到相同的 1563 个内部未知点与 3 个初始倒置单元；调和解与历史结果最大差 4.44e−16。最终修复结果最大坐标差 2.64e−11、RMS 误差 3.45e−13，边界误差 0，全部 12601 个四面体 Jacobian 为正，最小约 1e−4。浮点实现差异会影响末位和临界约束的活跃集合，不应要求 NPZ 二进制文件完全相同。导出边界三角形的排列/绕序可能不同，但无向边界三角形集合相同。

首轮 SLSQP 与历史计算一样可能返回线搜索状态未成功，但下一轮达到成功状态；最终是否通过以逐四面体 Jacobian 和固定边界检查为准。全部过程和与参考 NPZ 的比较保存在 `recomputed/validation.json`。

这是既有独立 FEM＋局部修复计算的可复算实现，不宣称复现 PolyCut、VOLMAP 全套算法或给出一般全局双射证明。原数据来源与许可沿用图 15.1 `source/README.md`；制作本求解包不改变 G6 原数据的许可状态。
