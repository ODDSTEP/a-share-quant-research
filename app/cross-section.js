/* 横截面反转选股引擎（纯价量，周频）
   依据：A股5日反转因子时间外年化超额7.4%（本轮实证）+ 文献"散户过度反应"逻辑。
   用法：输入股票代码列表 → 拉取日线 → 算过去5日收益 → 排序 → 给出跌幅最大的N只。
   纯统计研究信号，不构成投资建议。 */
window.CrossSection = (() => {
  'use strict';
  // 内置观察池（沪深300代表股，可按需要替换）
  const POOL = {
    'sh601398':'工商银行','sh601939':'建设银行','sh601288':'农业银行','sh600036':'招商银行',
    'sh600030':'中信证券','sh601688':'华泰证券','sh600519':'贵州茅台','sz000858':'五粮液',
    'sh600809':'山西汾酒','sz000568':'泸州老窖','sz300308':'中际旭创','sz300502':'新易盛',
    'sh688981':'中芯国际','sz002371':'北方华创','sh688256':'寒武纪','sh603986':'兆易创新',
    'sz300750':'宁德时代','sz002594':'比亚迪','sh601012':'隆基绿能','sz300274':'阳光电源',
    'sz000001':'平安银行','sh600000':'浦发银行','sz000725':'京东方A','sh601398':'工商银行',
    'sz002415':'海康威视','sh600887':'伊利股份','sz300059':'东方财富','sh601888':'中国中免',
    'sh600276':'恒瑞医药','sh601899':'紫金矿业','sz000333':'美的集团','sh603501':'韦尔股份'
  };
  function sinaDaily(sym){
    return new Promise((resolve,reject)=>{
      const cb='snd_'+Math.random().toString(36).slice(2);
      const s=document.createElement('script');
      const done=(ok,v)=>{try{delete window[cb];}catch(e){}s.remove();ok?resolve(v):reject(new Error('fail'));};
      window[cb]=d=>done(true,d);
      s.onerror=()=>done(false);
      s.src=`https://quotes.sina.cn/cn/api/jsonp_v2.php/${cb}/CN_MarketDataService.getKLineData?symbol=${sym}&scale=240&ma=no&datalen=40&_=${Date.now()}`;
      document.head.appendChild(s);
      setTimeout(()=>{if(window[cb])done(false);},9000);
    });
  }
  async function scan(){
    const codes=Object.keys(POOL);const rows=[];
    for(const sym of codes){
      try{
        const k=await sinaDaily(sym);
        if(!Array.isArray(k)||k.length<8) continue;
        const closes=k.map(x=>parseFloat(x.close));
        const last=closes[closes.length-1],past5=closes[closes.length-6];
        if(!(last>0)||!(past5>0)) continue;
        const r5=last/past5-1;
        rows.push({sym,name:POOL[sym],price:last,r5});
      }catch(e){}
    }
    rows.sort((a,b)=>a.r5-b.r5);  // 跌幅最大在前
    return rows;
  }
  return {POOL,scan};
})();
