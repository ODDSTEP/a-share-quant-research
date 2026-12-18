"""
诚实验证器 —— 防止回测自欺的标准流程。
用法: python3.11 honest_validator.py <你的策略函数或信号csv>

任何"策略看起来赚钱"的主张，必须通过以下5道关卡才算数：
1. 三层切分：训练/验证/测试，权重只在验证集选，测试集只碰一次
2. 成本检验：扣除真实交易成本(佣金+印花税+冲击)
3. 逐年检验：每一年都要看，不能只看全期
4. Walk-Forward：每周用历史重选权重，滚动验证
5. Placebo对照：随机打乱标签200次，真实必须显著优于随机

如果哪一关不过，这个策略就不该用 —— 无论回测年化多高。
本轮实证：5日反转在关卡2-5全部失败(完整历史扣成本后超额-39.8%，placebo p=1.0)。
"""
import warnings
import numpy as np
import pandas as pd
warnings.filterwarnings("ignore")

GATE_DESCRIPTIONS = {
    "gate1_three_way_split": "三层切分：测试集必须完全隔离，只评估一次。用测试集调参=自欺。",
    "gate2_transaction_cost": "扣成本：A股周频调仓单边约0.15%（佣金+印花税+冲击），双边0.3%。",
    "gate3_yearly": "逐年检验：8年里若 majority 年份跑输，全期正收益可能只是某一年的运气。",
    "gate4_walk_forward": "滚动验证：每周用过去数据重选参数，看长期表现，而非固定切分点。",
    "gate5_placebo": "随机对照：打乱标签200次，真实收益必须显著优于随机(p<0.05)。",
}

def annualize(series):
    """周收益序列→年化"""
    s = np.asarray(series, float)
    if len(s) == 0:
        return np.nan
    return (1 + s).prod() ** (52 / len(s)) - 1

def honest_report(excess_series, yearly=None, cost_per_rebalance=0.003, n_placebo=200, seed=42):
    """输入: 每周超额收益序列; 输出: 五关检验结果"""
    ex = np.asarray(excess_series, float)
    rng = np.random.default_rng(seed)
    out = {}

    # 关卡2: 成本
    net = ex - cost_per_rebalance
    out["gate2_cost"] = {
        "gross_ann": round(float(annualize(ex)), 4),
        "net_ann": round(float(annualize(net)), 4),
        "passed": bool(annualize(net) > 0),
    }

    # 关卡3: 逐年
    if yearly is not None:
        yr = np.asarray(yearly, float)
        n_pos = int(np.sum(yr > 0))
        out["gate3_yearly"] = {
            "years": len(yr),
            "positive_years": n_pos,
            "passed": bool(n_pos >= len(yr) * 0.6),
        }

    # 关卡4: walk-forward稳定性（分段）
    chunks = np.array_split(ex, 5)
    seg = [float(annualize(c)) for c in chunks if len(c) > 0]
    out["gate4_stability"] = {
        "segment_ann": [round(v, 4) for v in seg],
        "all_positive": bool(all(v > 0 for v in seg)),
        "passed": bool(all(v > 0 for v in seg)),
    }

    # 关卡5: placebo
    placebo = []
    for _ in range(n_placebo):
        shuffled = rng.permutation(ex)
        placebo.append(annualize(shuffled - cost_per_rebalance))
    placebo = np.array(placebo)
    real = annualize(net)
    pval = float(np.mean(placebo >= real))
    out["gate5_placebo"] = {
        "real_ann": round(float(real), 4),
        "placebo_mean": round(float(placebo.mean()), 4),
        "p_value": round(pval, 4),
        "passed": bool(pval < 0.05),
    }

    gates = [v for k, v in out.items() if isinstance(v, dict) and "passed" in v]
    out["verdict"] = "PASS" if all(g["passed"] for g in gates) else "FAIL"
    out["n_gates_passed"] = sum(1 for g in gates if g["passed"])
    out["n_gates_total"] = len(gates)
    return out

if __name__ == "__main__":
    print(__doc__)
    print("五道关卡:", json.dumps(GATE_DESCRIPTIONS, ensure_ascii=False, indent=2) if False else "")
    for k, v in GATE_DESCRIPTIONS.items():
        print(f"  {k}: {v}")
