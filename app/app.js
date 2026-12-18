/* 秒级走势研究台 —— 纯浏览器逻辑，无任何后端、无交易功能 */
(() => {
'use strict';

const $ = id => document.getElementById(id);
const LS_RECORDS = 'srs_records_v1';
const LS_MODEL   = 'srs_model_v1';
const LS_PAPER   = 'srs_paper_v1';

const FEATURES = window.MODEL_DATA.feature_names;
let model = loadModel();
let records = load(LS_RECORDS, []);          // {t, price, x, dirPred, conf, actual, correct, symbol}
let paper = load(LS_PAPER, {cash:100000, pnlBp:0, trades:0});
let ticks = [];                               // 当前序列 [{t, price, vol, buy}]
let timer = null, dictTimer = null;
let pending = null;                           // 上一笔的预测，等下一笔到来时验证
let lastVerified = null;

function load(k, def){ try{ const v=localStorage.getItem(k); return v?JSON.parse(v):def; }catch(e){ return def; } }
function save(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){ setStatus('本地存储空间不足，请导出记录后清理'); } }
function defaultModel(){ return JSON.parse(JSON.stringify(window.MODEL_DATA)); }
function loadModel(){ const m = load(LS_MODEL, null); return (m && m.w && m.w.length===FEATURES.length) ? m : defaultModel(); }
function setStatus(s){ $('status').textContent = s; }
function fmt(t){ const h=Math.floor(t/3600)%24, m=Math.floor(t/60)%60, s=Math.floor(t)%60; return [h,m,s].map(x=>String(x).padStart(2,'0')).join(':'); }

/* ---------- 浏览器内特征计算（与训练代码一致） ---------- */
function calcFeatures(seq){
  const n = seq.length;
  if(n < 21) return null;
  const p = seq.map(d=>d.price), v = seq.map(d=>d.vol), t = seq.map(d=>d.t);
  const lr = new Array(n).fill(0);
  for(let i=1;i<n;i++) lr[i] = Math.log(p[i]/p[i-1]);
  const F = {};
  const put = (name, arr)=>{ F[name]=arr; };
  [1,2,3,5,10,20].forEach(k=>{
    const a = new Array(n).fill(0);
    for(let i=k;i<n;i++) a[i]=lr[i-k];
    put('ret_'+k, a);
    put('absret_'+k, a.map(Math.abs));
  });
  put('logvol', v.map(x=>Math.log1p(x)));
  const dv = new Array(n).fill(0);
  for(let i=1;i<n;i++) dv[i]=Math.log1p(v[i])-Math.log1p(v[i-1]);
  put('dvol', dv);
  const gp = new Array(n).fill(0);
  for(let i=1;i<n;i++) gp[i]=t[i]-t[i-1];
  put('gap', gp);
  put('is_buy', seq.map(d=>d.buy===1?1:0));
  put('is_sell', seq.map(d=>d.buy===-1?1:0));
  put('tod', t.map(x=>(x%86400)/86400));
  const diff = seq.map(d=>d.buy===1?1:(d.buy===-1?-1:0));
  const imb = new Array(n).fill(0);
  for(let i=0;i<n;i++){ let s=0,c=0; for(let j=Math.max(0,i-19);j<=i;j++){s+=diff[j];c++;} imb[i]=s/c; }
  put('imb20', imb);
  const pos = new Array(n).fill(.5);
  for(let i=0;i<n;i++){ let hi=-Infinity,lo=Infinity; for(let j=Math.max(0,i-19);j<=i;j++){hi=Math.max(hi,p[j]);lo=Math.min(lo,p[j]);} pos[i]=(p[i]-lo)/Math.max(hi-lo,1e-9); }
  put('pos20', pos);
  return F;
}
function featureVector(F, i){ return FEATURES.map(f=>F[f][i]); }
function sigmoid(z){ return z>=0 ? 1/(1+Math.exp(-z)) : Math.exp(z)/(1+Math.exp(z)); }
function predict(x){
  let z = model.b;
  for(let i=0;i<x.length;i++) z += model.w[i]*(x[i]-model.mu[i])/model.sigma[i];
  return sigmoid(z);
}

/* ---------- 处理新到的一笔 ---------- */
function onNewTick(bar, symbol, source){
  ticks.push(bar);
  if(ticks.length > 1200) ticks.splice(0, ticks.length-1200);
  const F = calcFeatures(ticks);
  if(!F) return;

  // 验证上一笔预测
  if(pending){
    const i = pending.i;
    const actualRet = Math.log(bar.price/pending.price);
    if(Math.abs(actualRet) > 1e-9){
      const actualUp = actualRet > 0;
      const correct = (actualUp === pending.predUp);
      pending.actual = actualUp; pending.correct = correct;
      records.push(pending);
      if(records.length > 20000) records.splice(0, records.length-20000);
      save(LS_RECORDS, records);
      // 模拟盘结算：只在"可交易"（自相关足够强）时记入；弱规律样本不交易
      if(pending.tradable!==false){
        const costBp = 0.01/pending.price*1e4;
        const grossBp = (correct?1:-1)*Math.abs(actualRet)*1e4;
        paper.pnlBp += grossBp - costBp; paper.trades++;
        save(LS_PAPER, paper);
      }
      lastVerified = {correct, actualUp, predUp:pending.predUp};
      $('verify').textContent = correct ? '✔ 命中' : '✘ 未中';
      $('verify').className = 'pval ' + (correct?'up':'down');
      $('verifyNote').textContent = `预测${pending.predUp?'涨':'跌'} / 实际${actualUp?'涨':'跌'}`;
      // 在线学习：单样本 SGD
      if($('onlineLearn').checked && !pending.learned){
        const p = pending.conf;
        const y = actualUp?1:0;
        const lrRate = 0.02;
        for(let i2=0;i2<xlen();i2++){
          const z = (pending.x[i2]-model.mu[i2])/model.sigma[i2];
          model.w[i2] += lrRate*(y-p)*z;
        }
        model.b += lrRate*(y-p);
        save(LS_MODEL, model);
        pending.learned = true;
      }
    }
    pending = null;
  }

  // 产生新预测（用最后一个已知特征位）
  const i = ticks.length-1;
  const x = featureVector(F, i);
  const pUp = predict(x);
  const predUp = pUp >= 0.5;
  const conf = predUp ? pUp : 1-pUp;
  const tradable = !model._noTrade && (model._lastAC||0) <= -0.12;  // 仅负自相关足够强时才交易
  pending = {t:bar.t, symbol, price:bar.price, i, x, dirPred:predUp?1:-1, predUp,
             conf:Number(conf.toFixed(4)), tradable};
  updatePredUI(bar, pending, source);
  updateStats();
  renderLog();
}
function xlen(){ return model.w.length; }

function updateStats(){
  const v = records.filter(r=>r.correct!==undefined);
  $('stTotal').textContent = v.length;
  if(v.length){
    const acc = v.filter(r=>r.correct).length/v.length;
    const ups = v.filter(r=>r.actual).length/v.length;
    $('stAcc').textContent = (acc*100).toFixed(1)+'%';
    $('stBase').textContent = (Math.max(ups,1-ups)*100).toFixed(1)+'%';
  } else { $('stAcc').textContent='—'; $('stBase').textContent='—'; }
  $('stPnl').textContent = paper.pnlBp.toFixed(0);
  $('modelInfo').textContent = `模型版本 ${model.version||1} · 训练样本 ${model.trained_n||0} · 本轮学习 ${records.length} 条`;
}

function renderLog(){
  const rows = records.slice(-12).reverse().map(r=>{
    const cls = r.correct?'up':'down';
    return `<tr><td>${fmt(r.t)}</td><td>${r.price.toFixed(2)}</td><td class="${r.dirPred>0?'up':'down'}">${r.dirPred>0?'涨':'跌'}</td><td>${(r.conf*100).toFixed(0)}%</td><td class="${r.actual?'up':'down'}">${r.actual?'涨':'跌'}</td><td class="${cls}">${r.correct?'✔':'✘'}</td></tr>`;
  }).join('');
  $('logTable').querySelector('tbody').innerHTML = rows || '<tr><td colspan="6" class="empty">暂无记录</td></tr>';
}

/* ---------- 数据抓取：腾讯逐笔（script 全局变量，稳定可跨域） ----------
   接口: https://stock.gtimg.cn/data/index.php?appn=detail&action=data&c=<sym>&p=<page>
   返回: v_detail_data_<sym> = [page, "序号/时间/价/变动/量/额/性质|..."]
   性质: B=买盘 S=卖盘 M=中性。p 从 0 开始，逐页递增到最新。 */
function normSymbol(code){
  let c = String(code).trim().toLowerCase().replace(/[^a-z0-9]/g,'');
  if(/^\d{6}$/.test(c)) c = (c.startsWith('60')||c.startsWith('68')||c.startsWith('9')?'sh':'sz')+c;
  return /^(sh|sz)\d{6}$/.test(c)?c:null;
}
function loadTxPage(sym, page){
  return new Promise((resolve,reject)=>{
    const g = 'v_detail_data_'+sym;
    const s = document.createElement('script');
    const done=(ok,v)=>{ s.remove(); ok?resolve(v):reject(new Error('页加载失败')); };
    s.onload = ()=>{ const v=window[g]; if(Array.isArray(v)&&v.length===2) done(true,v); else done(false); };
    s.onerror = ()=>done(false);
    s.src = `https://stock.gtimg.cn/data/index.php?appn=detail&action=data&c=${sym}&p=${page}&_=${Date.now()}`;
    document.head.appendChild(s);
    setTimeout(()=>{ if(s.parentNode) done(false); }, 8000);
  });
}
function parseTxRow(row){
  const a=String(row).split('/'); if(a.length<7) return null;
  const tm=a[1]; if(!/^\d{1,2}:\d{2}:\d{2}$/.test(tm)) return null;
  const [h,m,s]=tm.split(':').map(Number);
  const price=parseFloat(a[2]); if(!(price>0)) return null;
  return {t:h*3600+m*60+s, price, vol:parseFloat(a[4])||0, buy:a[6]==='B'?1:(a[6]==='S'?-1:0)};
}
async function fetchOnce(symbol, silent){
  const sym = normSymbol(symbol);
  if(!sym){ setStatus('股票代码无效。示例：600519 或 sz300308'); return; }
  try{
    // 找最后一页：先指数探测上界（盘中通常几页，全天约70页），再二分
    let hi=8;
    while(hi<512){
      try{ await loadTxPage(sym,hi); hi*=2; } catch(e){ break; }
    }
    let lo=Math.floor(hi/2);
    // 二分求最后一个有效页
    let lastGood=0;
    while(lo<=hi){
      const mid=(lo+hi)>>1;
      try{ await loadTxPage(sym,mid); lastGood=mid; lo=mid+1; }
      catch(e){ hi=mid-1; }
    }
    const totalPage=lastGood;
    if(totalPage<0){ setStatus('未获取到逐笔数据（代码有误或接口暂不可用）'); return; }
    // 取最近 3 页（约 210 笔）用于建立序列
    const pages=[];
    for(let p=Math.max(0,totalPage-2);p<=totalPage;p++){
      try{ pages.push(await loadTxPage(sym,p)); }catch(e){}
    }
    const bars=[];
    pages.forEach(v=>{ (v[1]||'').split('|').forEach(r=>{ const b=parseTxRow(r); if(b) bars.push(b); }); });
    bars.sort((a,b)=>a.t-b.t);
    if(!bars.length){ setStatus('逐笔解析失败'); return; }
    diagnoseRegime(bars, sym);   // 可预测性自检
    ticks=bars.slice(-200);
    pending=null;
    // 用历史序列喂给模型产生预测（最后一笔）
    const F=calcFeatures(ticks);
    if(F){ const i=ticks.length-1; const x=featureVector(F,i); const pUp=predict(x);
      const conf=pUp>=.5?pUp:1-pUp;
      pending={t:ticks[i].t,symbol:sym,price:ticks[i].price,i,x,dirPred:pUp>=.5?1:-1,predUp:pUp>=.5,conf:Number(conf.toFixed(4))};
      updatePredUI(ticks[i],pending,'实时');
    }
    setStatus(`已加载 ${bars.length} 笔 · ${sym} · 最新 ${fmt(ticks[ticks.length-1].t)}`);
  }catch(e){ setStatus('抓取失败：'+e.message); }
}

/* 可预测性自检：用最近序列算一阶自相关，弱规律时明确警告 */
function diagnoseRegime(bars, sym){
  if(bars.length<60) return;
  const p=bars.map(b=>b.price), lr=[];
  for(let i=1;i<p.length;i++) lr.push(Math.log(p[i]/p[i-1]));
  let sx=0,sy=0; const x=lr.slice(0,-1),y=lr.slice(1),n=x.length;
  for(let i=0;i<n;i++){sx+=x[i];sy+=y[i];} const mx=sx/n,my=sy/n;
  let num=0,dx=0,dy=0;
  for(let i=0;i<n;i++){num+=(x[i]-mx)*(y[i]-my);dx+=(x[i]-mx)**2;dy+=(y[i]-my)**2;}
  const ac=num/Math.sqrt(dx*dy||1e-12);
  model._lastAC=Number(ac.toFixed(3));
  const medianP=[...p].sort((a,b)=>a-b)[Math.floor(p.length/2)];
  model._lastPrice=medianP;
  let note;
  if(Math.abs(ac)<0.12) { note=`⚠ ${sym} 当前一阶自相关 ${ac.toFixed(3)}，接近 0 → 该股无可利用的价格规律，模型拒绝给出方向`; model._noTrade=true; }
  else if(ac>0) { note=`⚠ ${sym} 自相关 ${ac.toFixed(3)} 为正 → 与模型假设（负自相关）相反，模型在此股上是反向指标，已拒绝交易`; model._noTrade=true; }
  else { note=`${sym} 一阶自相关 ${ac.toFixed(3)}（负）→ 存在价差反弹结构，中位价 ${medianP.toFixed(2)} 元`; model._noTrade=false; }
  $('regimeNote').textContent=note;
}

/* 把预测结果显示到界面（抽出来供实时/回放共用） */
function updatePredUI(bar,pred,source){
  $('lastPrice').textContent=bar.price.toFixed(2);
  $('lastTime').textContent=fmt(bar.t)+' · '+pred.symbol;
  const weak=model._noTrade===true||(pred.conf<0.55)||((model._lastAC||0)>-0.12);
  $('predDir').textContent=weak?'信号弱 ≈':(pred.predUp?'偏涨 ▲':'偏跌 ▼');
  $('predDir').className='pval '+(weak?'flat':(pred.predUp?'up':'down'));
  $('predConf').textContent='置信度 '+(pred.conf*100).toFixed(1)+'%';
  $('confBar').style.width=(pred.conf*100)+'%';
  $('predSource').textContent=source;
}

/* ---------- 多尺度分析：新浪分钟K线（JSONP） ---------- */
function loadSinaMin(sym, scale){
  return new Promise((resolve,reject)=>{
    const cb='sina_'+Math.random().toString(36).slice(2);
    const s=document.createElement('script');
    const done=(ok,v)=>{ if(window[cb]){try{delete window[cb];}catch(e){} } s.remove(); ok?resolve(v):reject(new Error('加载失败')); };
    window[cb]=d=>done(true,d);
    s.onerror=()=>done(false);
    s.src=`https://quotes.sina.cn/cn/api/jsonp_v2.php/${cb}/CN_MarketDataService.getKLineData?symbol=${sym}&scale=${scale}&ma=no&datalen=1970&_=${Date.now()}`;
    document.head.appendChild(s);
    setTimeout(()=>{if(window[cb])done(false);},9000);
  });
}
async function analyzeScales(){
  const sym=normSymbol($('codeInput').value.trim());
  if(!sym){ $('scaleResults').textContent='请输入有效股票代码'; return; }
  $('scaleResults').textContent='正在抓取各尺度数据…';
  const scales=[['1','m1'],['5','m5'],['60','m60']];
  const out=[];
  for(const [period,key] of scales){
    try{
      const arr=await loadSinaMin(sym,period);
      if(!Array.isArray(arr)||arr.length<30){ out.push({key,err:'数据不足'}); continue; }
      const prices=arr.map(x=>parseFloat(x.close)).filter(x=>x>0);
      const r=window.ScaleEngine.estimate(prices,key);
      out.push(r);
    }catch(e){ out.push({key,err:'抓取失败'}); }
  }
  const html=out.map(o=>{
    if(o.err) return `<div class="scale-row"><span class="sl">${o.key}</span><span class="sst">${o.err}</span></div>`;
    const cls=o.strength>=3?'strong':(o.strength==2?'mid':(o.strength==0?'none':'warn'));
    const acTxt=(o.ac>=0?'+':'')+o.ac.toFixed(3);
    return `<div class="scale-row"><span class="sl">${o.label}</span><span class="sac">θ=${acTxt}</span><span class="sst">${o.strategy}</span><span class="badge ${cls}">${o.strength>=2?'可用':(o.strength==1?'谨慎':'观望')}</span></div>`;
  }).join('');
  $('scaleResults').innerHTML=html||'无结果';
}

/* ---------- 内置样本回放 ---------- */
function startDemo(){
  stopAll();
  const list = window.SAMPLES || [];
  const S = list[parseInt($('sampleSel').value||'0')] || window.SAMPLE_DATA || list[0];
  if(!S){ setStatus('无可用样本'); return; }
  ticks = []; pending = null;
  // 先用样本前 100 笔做可预测性自检
  const warm=S.ticks.slice(0,100).map(a=>({t:a[0],price:a[1],vol:a[2],buy:a[3]}));
  diagnoseRegime(warm, S.symbol);
  let idx = 0;
  $('btnStop').disabled = false;
  setStatus(`回放演示：${S.symbol}，共 ${S.n} 笔，每 120ms 一笔（已做可预测性自检）`);
  dictTimer = setInterval(()=>{
    if(idx>=S.ticks.length){ stopAll(); setStatus('回放完成。统计与留痕已更新，可导出记录测试融合功能。'); return; }
    const a = S.ticks[idx++];
    onNewTick({t:a[0], price:a[1], vol:a[2], buy:a[3]}, S.symbol, '回放');
  }, 120);
}
function stopAll(){
  if(timer){ clearInterval(timer); timer=null; }
  if(dictTimer){ clearInterval(dictTimer); dictTimer=null; }
  $('btnStop').disabled = true;
}

/* ---------- 导出 / 导入 / 融合 ---------- */
function download(name, obj){
  const blob = new Blob([JSON.stringify(obj,null,2)],{type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
}
function exportRecords(){
  download(`学习记录_${new Date().toISOString().slice(0,10)}.json`, {
    type:'srs_records', version:1, exportedAt:Date.now(),
    device: navigator.userAgent.slice(0,80),
    count: records.length, records
  });
  $('mergeNote').textContent = `已导出 ${records.length} 条记录`;
}
async function importRecords(files){
  const arr = [...files];
  let merged = records.slice();
  let added = 0;
  for(const f of arr){
    try{
      const obj = JSON.parse(await f.text());
      const rec = obj.records || (Array.isArray(obj)?obj:[]);
      for(const r of rec){
        const key = r.symbol+'|'+r.t+'|'+r.price;
        if(!merged.some(x=>x.symbol+'|'+x.t+'|'+x.price===key)){ merged.push(r); added++; }
      }
    }catch(e){ $('mergeNote').textContent = `文件 ${f.name} 解析失败`; }
  }
  merged.sort((a,b)=>a.t-b.t);
  records = merged.slice(-20000);
  save(LS_RECORDS, records);
  updateStats(); renderLog();
  $('mergeNote').textContent = `导入 ${arr.length} 个文件，新增 ${added} 条，去重后共 ${records.length} 条。建议点"重训模型"吸收新数据。`;
}
function retrain(){
  const train = records.filter(r=>r.correct!==undefined && r.actual!==undefined && r.x && r.x.length===FEATURES.length);
  if(train.length < 50){ $('mergeNote').textContent = `有效样本仅 ${train.length} 条，至少需要 50 条才能重训`; return; }
  const w = new Array(FEATURES.length).fill(0); let b = 0;
  const lrRate = 0.05;
  for(let epoch=0; epoch<12; epoch++){
    for(const r of train){
      const y = r.actual?1:0;
      let z=b; const zs=[];
      for(let i=0;i<w.length;i++){ const zv=(r.x[i]-model.mu[i])/model.sigma[i]; zs.push(zv); z+=w[i]*zv; }
      const e = y - sigmoid(z);
      for(let i=0;i<w.length;i++) w[i]+=lrRate*e*zs[i];
      b+=lrRate*e;
    }
  }
  let acc=0;
  for(const r of train){ let z=b; for(let i=0;i<w.length;i++) z+=w[i]*(r.x[i]-model.mu[i])/model.sigma[i]; if((sigmoid(z)>=0.5)===r.actual) acc++; }
  model = {...model, w, b, trained_n: train.length, version:(model.version||1)+1, retrain_acc:Number((acc/train.length).toFixed(4))};
  save(LS_MODEL, model);
  updateStats();
  $('mergeNote').textContent = `已用 ${train.length} 条记录重训，样本内准确率 ${(acc/train.length*100).toFixed(1)}%。可分发出去给其他设备导入。`;
}
function exportModel(){ download(`模型参数_v${model.version||1}.json`, {type:'srs_model', ...model}); $('mergeNote').textContent='模型参数已导出'; }
async function importModel(file){
  try{
    const m = JSON.parse(await file.text());
    if(!m.w || m.w.length!==FEATURES.length || !m.mu || !m.b){ $('mergeNote').textContent='模型文件格式不正确'; return; }
    model = m; save(LS_MODEL, model); updateStats();
    $('mergeNote').textContent = `已导入模型 v${m.version||1}，训练样本 ${m.trained_n||0}`;
  }catch(e){ $('mergeNote').textContent='模型导入失败'; }
}

/* ---------- 事件绑定 ---------- */
$('btnFetch').onclick = ()=>{ stopAll(); ticks=[]; pending=null; const code=$('codeInput').value.trim(); fetchOnce(code); };
$('btnDemo').onclick = startDemo;
$('btnScales').onclick = analyzeScales;
$('btnTimeEffect').onclick = ()=>{
  const base=window.INTRADAY_BASE;
  if(!base||!base.signals){ $('scaleResults').textContent='时段数据未加载'; return; }
  const now=new Date();
  const hm=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
  // 找最接近的时段信号(±3分钟)
  const sig=base.signals.map(s=>{
    const [h,m]=s.hm.split(':').map(Number);const [nh,nm]=hm.split(':').map(Number);
    return {...s,diff:Math.abs((h*60+m)-(nh*60+nm))};
  }).filter(s=>s.diff<=3).sort((a,b)=>a.diff-b.diff)[0];
  if(!sig){
    $('scaleResults').innerHTML=`<div class="scale-row"><span class="sst">当前 ${hm} 无显著时段偏向（历史上涨概率在47%-53%之间，接近随机）</span></div>`;
  }else{
    const up=sig.up>0.5;
    $('scaleResults').innerHTML=`<div class="scale-row"><span class="sl">${hm}</span><span class="sac">${(sig.up*100).toFixed(1)}%</span><span class="sst">${sig.hm}时段历史上涨概率（样本${sig.n}）· ${up?'偏涨':'偏跌'} ${Math.abs(sig.up-0.5)*100>3?'显著':'弱'}</span><span class="badge ${up?'mid':'warn'}">${up?'涨占优':'跌占优'}</span></div><div class="small" style="margin-top:6px">时段效应会随市况漂移，仅供统计参考，非买卖建议</div>`;
  }
};
$('btnScan').onclick = async ()=>{
  if(!window.CrossSection){ $('scanResults').textContent='选股模块未加载'; return; }
  $('scanResults').textContent='正在扫描观察池（约30只）…';
  try{
    const rows=await window.CrossSection.scan();
    if(!rows.length){ $('scanResults').textContent='未获取到数据'; return; }
    const top=rows.slice(0,10);
    $('scanResults').innerHTML=top.map((r,i)=>{
      const cls=r.r5<-0.05?'warn':(r.r5<0?'mid':'none');
      return `<div class="scale-row"><span class="sl">${i+1}. ${r.name}</span><span class="sac">${r.price.toFixed(2)}</span><span class="sst">5日 ${(r.r5*100).toFixed(1)}%</span><span class="badge ${cls}">${r.r5<0?'超跌':'上涨'}</span></div>`;
    }).join('')+`<div class="small" style="margin-top:6px">扫描 ${rows.length} 只 · 仅统计信号，非买卖建议</div>`;
  }catch(e){ $('scanResults').textContent='扫描失败：'+e.message; }
};
$('btnStop').onclick = ()=>{ stopAll(); setStatus('已停止'); };
$('btnAbout').onclick = ()=>$('aboutModal').classList.remove('hidden');
$('btnCloseAbout').onclick = ()=>$('aboutModal').classList.add('hidden');
$('btnClearLog').onclick = ()=>{ if(confirm('清空本机全部预测留痕与统计？此操作不可撤销。')){ records=[]; paper={cash:100000,pnlBp:0,trades:0}; save(LS_RECORDS,records); save(LS_PAPER,paper); updateStats(); renderLog(); } };
$('btnExportRecords').onclick = exportRecords;
$('btnImportRecords').onclick = ()=>$('fileRecords').click();
$('fileRecords').onchange = e=>{ importRecords(e.target.files); e.target.value=''; };
$('btnRetrain').onclick = retrain;
$('btnExportModel').onclick = exportModel;
$('btnImportModel').onclick = ()=>$('fileModel').click();
$('fileModel').onchange = e=>{ if(e.target.files[0]) importModel(e.target.files[0]); e.target.value=''; };
$('btnResetModel').onclick = ()=>{ if(confirm('恢复初始模型？在线学习与重训的参数将丢失。')){ model=defaultModel(); save(LS_MODEL,model); updateStats(); $('mergeNote').textContent='已恢复初始模型'; } };

// 初始化样本下拉
(function(){
  const sel=$('sampleSel'); if(!sel) return;
  const list=window.SAMPLES||[];
  sel.innerHTML=list.map((s,i)=>`<option value="${i}">${s.name}</option>`).join('');
})();
updateStats(); renderLog();
if('serviceWorker' in navigator){ window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{})); }
})();
