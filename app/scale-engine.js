/* 多尺度研究引擎：估计股票在秒/分/时/日各尺度的一阶自相关，给出自适应策略。
   依据 2026-12-17 研究：θ 越负，反转策略越有效；θ>-0.05 时无规律，不应预测。
   纯统计计算，不构成投资建议。 */
window.ScaleEngine = (() => {
  'use strict';
  // 各尺度的时间外验证结论（来自 38 只股票 34.5 万行数据）
  const RESEARCH = {
    tick:  {label:'秒级逐笔', acRef:-0.30, rule:'θ<-0.15 反转强；θ>-0.05 放弃', maxAcc:0.72},
    m1:    {label:'1分钟',   acRef:-0.069, rule:'θ<-0.15 反转 66.5%；θ>-0.05 放弃', maxAcc:0.665},
    m5:    {label:'5分钟',   acRef:-0.040, rule:'θ<-0.10 反转 54.5%；接近随机', maxAcc:0.545},
    m15:   {label:'15分钟',  acRef:-0.015, rule:'无稳定规律，不建议', maxAcc:0.525},
    m60:   {label:'60分钟',  acRef:-0.002, rule:'无规律（正负各半），不建议', maxAcc:0.50},
    daily: {label:'日线',    acRef:+0.022, rule:'弱动量，θ>0 时顺势', maxAcc:0.525},
  };

  function ac1(x){
    x = x.filter(v=>isFinite(v) && Math.abs(v)>1e-10);
    if(x.length<20) return {ac:NaN,n:x.length};
    const a=x.slice(0,-1),b=x.slice(1),n=a.length;
    let sa=0,sb=0; for(let i=0;i<n;i++){sa+=a[i];sb+=b[i];}
    const ma=sa/n,mb=sb/n;let num=0,da=0,db=0;
    for(let i=0;i<n;i++){num+=(a[i]-ma)*(b[i]-mb);da+=(a[i]-ma)**2;db+=(b[i]-mb)**2;}
    return {ac:num/Math.sqrt(da*db||1e-12),n:x.length};
  }
  function logReturns(prices){
    const r=[];for(let i=1;i<prices.length;i++) r.push(Math.log(prices[i]/prices[i-1]));
    return r;
  }
  // 从分钟K线收盘价序列估计某尺度θ
  function estimate(prices, scale){
    const {ac,n}=ac1(logReturns(prices));
    let strategy, strength;
    if(!isFinite(ac)){ strategy='样本不足'; strength=0; }
    else if(ac<=-0.15){ strategy='反转策略（强）'; strength=3; }
    else if(ac<=-0.10){ strategy='反转策略（中）'; strength=2; }
    else if(ac<=-0.05){ strategy='反转策略（弱）'; strength=1; }
    else if(ac<=0.02){ strategy='无规律·观望'; strength=0; }
    else { strategy='动量策略（弱）'; strength=1; }
    return {scale,label:RESEARCH[scale]?.label||scale,ac:Number(ac.toFixed(4)),n,
            strategy,strength, rule:RESEARCH[scale]?.rule||'', maxAcc:RESEARCH[scale]?.maxAcc||0};
  }
  return {RESEARCH,ac1,logReturns,estimate};
})();
