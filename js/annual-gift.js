// ===== 暦年贈与シミュレーター(Opus.31 相続・事業承継シリーズ) =====
// 毎年の暦年贈与を続けたとき、「贈与税+相続税」の合計が贈与しない場合と
// 比べてどれだけ減るかを、1年目〜20年目まで年ごとに計算して示す。
// 計算ロジックは法人エキスパートレター第32号で検算済み(単位:万円)。
// 生前贈与加算は実際の暦年で判定する(経過措置対応):
//   相続が2026年末まで: 3年分 / 2027〜2030年: 2024年1月1日以後の贈与すべて / 2031年以後: 7年分
//   3年より前の延長部分は、子1人あたり合計100万円を控除して足し戻す。
(function () {
  'use strict';

  var FREE_YEARS = 20; // 無料版の年数(固定)
  var MAX_YEARS = 50;  // 有料版は1年単位で最大50年

  // 有料版/無料版(このページはトライアルのため切替ボタンで両方試せる)
  var PLAN_KEY = 'bpl_annualgift_plan';
  var planMode = 'free';
  try { if (localStorage.getItem(PLAN_KEY) === 'pro') planMode = 'pro'; } catch (e) {}
  // 無料版専用ページ(<body data-free-only="1">)では常に無料版として動かす
  var FREE_ONLY = !!(document.body && document.body.getAttribute('data-free-only') === '1');
  if (FREE_ONLY) planMode = 'free';
  function isPro() { return planMode === 'pro'; }
  function simYears() {
    if (!isPro()) return FREE_YEARS;
    var el = document.getElementById('agYears');
    var v = el ? parseInt(el.value, 10) : FREE_YEARS;
    return (v >= 1 && v <= MAX_YEARS) ? v : FREE_YEARS;
  }
  // 課税方式(暦年課税/相続時精算課税)。精算課税は有料版の機能
  var TAXMODE_KEY = 'bpl_annualgift_taxmode';
  var taxMode = 'calendar';
  try { if (localStorage.getItem(TAXMODE_KEY) === 'settlement') taxMode = 'settlement'; } catch (e) {}
  function isSettlement() { return isPro() && taxMode === 'settlement'; }

  // 二次相続(配偶者取得分+固有財産を、配偶者死亡時に子が相続)。有料版・配偶者ありのみ
  // 保険差益を税額差の上に積んで表示するか
  var INS_KEY = 'bpl_annualgift_insstack';
  var insStack = true;
  try { if (localStorage.getItem(INS_KEY) === '0') insStack = false; } catch (e) {}

  var SEC_KEY = 'bpl_annualgift_secondary';
  var secondaryOn = false;
  try { if (localStorage.getItem(SEC_KEY) === '1') secondaryOn = true; } catch (e) {}
  function spouseSelected() { var el = document.getElementById('agSpouse'); return el && el.value === '1'; }
  function isSecondary() { return isPro() && secondaryOn && spouseSelected(); }

  // 保険料の払込期間(短期払い対応。無料版と「全期間」選択時は試算年数と同じ)
  function payYears(years) {
    if (!isPro()) return years;
    var el = document.getElementById('agPayYears');
    if (!el || el.value === 'all') return years;
    var v = parseInt(el.value, 10);
    return (v >= 1 && v <= MAX_YEARS) ? v : years;
  }

  function $(id) { return document.getElementById(id); }
  function nval(id) {
    var el = $(id);
    if (!el) return NaN;
    var v = window.numClean ? window.numClean(el.value) : parseFloat(String(el.value || '').replace(/,/g, ''));
    return v;
  }
  function fmt(v) {
    var x = Math.round(v);
    return window.numFmt ? window.numFmt(x) : String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function man(v) { return fmt(v) + '万円'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

  // ---- 贈与税(特例税率: 18歳以上の子・孫への贈与) ----
  function giftTaxPerPerson(g) {
    var x = g - 110;
    if (x <= 0) return 0;
    var r, c;
    if (x <= 200) { r = 0.10; c = 0; }
    else if (x <= 400) { r = 0.15; c = 10; }
    else if (x <= 600) { r = 0.20; c = 30; }
    else if (x <= 1000) { r = 0.30; c = 90; }
    else if (x <= 1500) { r = 0.40; c = 190; }
    else if (x <= 3000) { r = 0.45; c = 265; }
    else if (x <= 4500) { r = 0.50; c = 415; }
    else { r = 0.55; c = 640; }
    return x * r - c;
  }

  // ---- 相続税の速算表(法定相続分の取得金額に対して) ----
  function inhBracket(y) {
    if (y <= 1000) return y * 0.10;
    if (y <= 3000) return y * 0.15 - 50;
    if (y <= 5000) return y * 0.20 - 200;
    if (y <= 10000) return y * 0.30 - 700;
    if (y <= 20000) return y * 0.40 - 1700;
    if (y <= 30000) return y * 0.45 - 2700;
    if (y <= 60000) return y * 0.50 - 4200;
    return y * 0.55 - 7200;
  }

  // ---- 子が納める相続税(相続税法16条、配偶者は税額軽減で0・一次相続のみ) ----
  function childrenInhTax(taxable, hasSpouse, children) {
    var heirs = children + (hasSpouse ? 1 : 0);
    var base = 3000 + 600 * heirs;
    var y = Math.max(0, taxable - base);
    if (y <= 0) return 0;
    var total = 0;
    if (hasSpouse) {
      total += inhBracket(y / 2); // 配偶者の法定相続分1/2
      for (var i = 0; i < children; i++) total += inhBracket(y / 2 / children);
      return total * 0.5; // 子の取得割合1/2に対応する税額のみ納付
    }
    for (var j = 0; j < children; j++) total += inhBracket(y / children);
    return total;
  }

  // ---- 二次相続: 配偶者が法定相続分(1/2)を取得し、固有財産と合わせて子が相続(加算なしの簡易計算) ----
  function secondaryInhTax(firstEstate, spouseOwn, children) {
    return childrenInhTax(spouseOwn + firstEstate / 2, false, children);
  }

  // ---- k年目の年末に相続が発生した場合の生前贈与加算の年数 ----
  // 返り値: { total: 加算対象の年数, within3: うち直近3年, ext: 3年より前の延長部分 }
  function addbackYears(k, startYear) {
    var deathYear = startYear + k - 1;
    var m3, mTot;
    if (deathYear <= 2026) {
      mTot = Math.min(k, 3); m3 = mTot;
    } else if (deathYear <= 2030) {
      var firstAdd = Math.max(startYear, 2024); // 2024年1月1日以後の贈与がすべて対象
      mTot = Math.min(k, deathYear - firstAdd + 1);
      m3 = Math.min(mTot, 3);
    } else {
      mTot = Math.min(k, 7); m3 = Math.min(k, 3);
    }
    return { total: mTot, within3: m3, ext: mTot - m3 };
  }

  // ---- 全体計算。rows[k-1]に各年の結果を入れる ----
  function compute(p, years) {
    years = years || FREE_YEARS;
    var gTaxPer = giftTaxPerPerson(p.gift);
    var recipients = p.children + p.grand;
    var baseline = childrenInhTax(p.asset, p.spouse, p.children);
    var rows = [];
    for (var k = 1; k <= years; k++) {
      var outflow = p.gift * recipients * k;
      if (outflow > p.asset) { rows.push({ k: k, exhausted: true }); continue; }
      var remain = p.asset - outflow;
      var ab = addbackYears(k, p.startYear);
      var perChildAdd = p.gift * ab.within3 + Math.max(0, p.gift * ab.ext - (ab.ext > 0 ? 100 : 0));
      var addTotal = perChildAdd * p.children;
      var taxTotal = childrenInhTax(remain + addTotal, p.spouse, p.children);
      var perChildTax = taxTotal / p.children;
      var credit = Math.min(gTaxPer * ab.total, perChildTax); // 加算された年分の贈与税を控除(その子の相続税額が上限)
      var inhTax = Math.max(0, perChildTax - credit) * p.children;
      var giftCum = gTaxPer * recipients * k;
      var total = inhTax + giftCum;
      rows.push({
        k: k, deathYear: p.startYear + k - 1, remain: remain, addback: addTotal,
        inhTax: inhTax, giftCum: giftCum, total: total, diff: baseline - total
      });
    }
    return { baseline: baseline, giftTaxPer: gTaxPer, recipients: recipients, rows: rows };
  }

  // ---- 相続時精算課税(10年払いモード) ----
  // 払込期間中は入力した贈与額G、払込期間後は基礎控除110万円の贈与を継続する前提(保険期間は終身)。
  // 毎年110万円の基礎控除分は相続財産に加算されない(いわば永久非課税)。
  // 110万円超過分は累計2,500万円まで特別控除、超過は20%の贈与税を前払(相続時に精算・還付あり)。
  // 加算は年数にかかわらず超過分の全額(贈与時の評価額)。対象は相続人である子のみ。
  function computeSettlement(p, years, payP) {
    var recipients = p.children;
    var baseline = childrenInhTax(p.asset, p.spouse, p.children);
    var over = Math.max(0, p.gift - 110);
    var rows = [];
    for (var k = 1; k <= years; k++) {
      var py = Math.min(k, payP);
      var giftPerPerson = p.gift * py + 110 * Math.max(0, k - py);
      var outflow = giftPerPerson * recipients;
      if (outflow > p.asset) { rows.push({ k: k, exhausted: true }); continue; }
      var remain = p.asset - outflow;
      var excessCum = over * py;
      var addTotal = excessCum * recipients;
      var giftCum = Math.max(0, excessCum - 2500) * 0.20 * recipients;
      var inhTotal = childrenInhTax(remain + addTotal, p.spouse, p.children);
      var total = Math.max(inhTotal, 0); // 前払贈与税は相続時に全額精算(還付あり)のため合計=加算後の相続税
      rows.push({
        k: k, deathYear: p.startYear + k - 1, remain: remain, addback: addTotal,
        inhTax: Math.max(0, inhTotal - giftCum), giftCum: giftCum, total: total,
        diff: baseline - total, basicCum: 110 * recipients * k
      });
    }
    return { baseline: baseline, giftTaxPer: 0, recipients: recipients, rows: rows };
  }

  // ---- グラフ(「税額差」と「税の合計」を切り替え表示) ----
  var MODE_KEY = 'bpl_annualgift_chartmode';
  var chartMode = 'total'; // 既定は「税の合計で見る」(税額差ビューは有料版の機能)
  try { if (localStorage.getItem(MODE_KEY) === 'diff') chartMode = 'diff'; } catch (e) {}
  if (!isPro()) chartMode = 'total';
  var lastRes = null;

  function updateChartTabs() {
    document.querySelectorAll('#agChartTabs .ag-tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mode') === chartMode);
    });
    var title = $('agChartTitle');
    if (title) {
      title.textContent = chartMode === 'total'
        ? '贈与を続けた年数ごとの「税の合計」(贈与しない場合との比較)'
        : '贈与を続けた年数ごとの「税額差」';
    }
    var insBtn = $('agInsToggle');
    if (insBtn) {
      insBtn.style.display = (chartMode === 'diff' && lastRes && lastRes.benefit > 0) ? '' : 'none';
      insBtn.classList.toggle('ins-on', insStack);
    }
  }

  function renderChart(res) {
    lastRes = res;
    updateChartTabs();
    if (chartMode === 'total') { renderChartTotal(res); return; }
    renderChartDiff(res);
  }

  // ---- 描画の共通部品(配色はdatavizバリデータ検証済み: #8a4070 / #a07518) ----
  var INK = '#1f2937';       // 数値ラベル(テキストはテキスト色で。系列色を使わない)
  var AXIS = '#8a94a3';      // 軸・目盛りの文字
  var GRID = '#f0f2f5';      // グリッド線(控えめに)
  var ZERO = '#d7dbe1';      // ゼロ線
  var PLUM = '#8a4070';      // 棒(税額差・税の合計ともシリーズ色のプラムで統一)
  var GOLD = '#a07518';      // 基準線(贈与しない場合の相続税)

  // スマホ(狭い表示幅)ではSVG内の文字・線を太らせて読みやすくする
  function chartEnv(box) {
    var narrow = (box.clientWidth || 760) < 480;
    return narrow
      ? { H: 400, padL: 92, padB: 56, fs: 16, fsSmall: 15, stroke: 2.5, minH: 2.5 }
      : { H: 320, padL: 70, padB: 44, fs: 11, fsSmall: 11, stroke: 1.5, minH: 1.5 };
  }

  // 上角だけ丸い棒(ベースラインに接地)
  function barPath(x, y, w, h, fill, stroke, tip, sw, minH) {
    if (h < (minH || 1.5)) h = (minH || 1.5);
    var r = Math.min(4, w / 2, h);
    var d = 'M' + x.toFixed(1) + ',' + (y + h).toFixed(1) +
      ' L' + x.toFixed(1) + ',' + (y + r).toFixed(1) +
      ' Q' + x.toFixed(1) + ',' + y.toFixed(1) + ' ' + (x + r).toFixed(1) + ',' + y.toFixed(1) +
      ' L' + (x + w - r).toFixed(1) + ',' + y.toFixed(1) +
      ' Q' + (x + w).toFixed(1) + ',' + y.toFixed(1) + ' ' + (x + w).toFixed(1) + ',' + (y + r).toFixed(1) +
      ' L' + (x + w).toFixed(1) + ',' + (y + h).toFixed(1) + ' Z';
    return '<path d="' + d + '" fill="' + fill + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="' + (sw || 1.5) + '"' : '') + '>' +
      (tip ? '<title>' + esc(tip) + '</title>' : '') + '</path>';
  }
  function gridLines(env, maxV, padL, padT, innerW, innerH, W, padR) {
    var out = '';
    for (var t = 0; t <= 4; t++) {
      var v = maxV / 4 * t;
      var y = padT + innerH - innerH * (v / maxV);
      out += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + (t === 0 ? ZERO : GRID) + '" stroke-width="1"/>';
      out += '<text x="' + (padL - 8) + '" y="' + (y + env.fs * 0.36).toFixed(1) + '" font-size="' + env.fs + '" fill="' + AXIS + '" text-anchor="end">' + fmt(v) + '</text>';
    }
    return out;
  }

  // 表示1: 税額差(贈与しない場合との差。年数とともに増えていく)
  function renderChartDiff(res) {
    var box = $('agChart');
    if (!box) return;
    var rows = res.rows.filter(function (r) { return !r.exhausted; });
    if (!rows.length) { box.innerHTML = ''; return; }
    var env = chartEnv(box);
    var W = 760, H = env.H, padL = env.padL, padR = 16, padT = 30, padB = env.padB;
    var innerW = W - padL - padR, innerH = H - padT - padB;
    var yrs = res.rows.length;
    var maxDiff = 0;
    rows.forEach(function (r) { maxDiff = Math.max(maxDiff, r.diff); });
    if (maxDiff <= 0) maxDiff = 1;
    // 保険差益の積み上げ(プラス分のみ)。積む高さは最大税額差の半分までに抑え、超える年は波線でカットして実額をラベル表示
    // (主役の税額差を潰さず、差益は「頭を出す」程度にバランスよく見せる)
    var premBase0 = (res.premiumPer != null ? res.premiumPer : res.gift);
    var showStack = insStack && res.benefit > 0;
    var goldCap = maxDiff * 0.5;
    var profitOf = function (k) { return res.benefit - premBase0 * res.recipients * Math.min(k, res.payPeriod || yrs); };
    var maxV = maxDiff;
    if (showStack) {
      rows.forEach(function (r) {
        var pr = Math.max(0, profitOf(r.k));
        maxV = Math.max(maxV, r.diff + Math.min(pr, goldCap));
      });
      maxV *= 1.08; // 上のラベルぶんの余白
    }
    var step = innerW / yrs;
    var bw = Math.min(26, step * 0.62);
    var s = gridLines(env, maxV, padL, padT, innerW, innerH, W, padR);
    // 暦年課税: 贈与の全額が足し戻される期間に薄い背景帯を敷く
    if (!res.settlement) {
      var kIn = 0;
      rows.forEach(function (r) { var ab0 = addbackYears(r.k, res.startYear); if (r.k <= ab0.total) kIn = Math.max(kIn, r.k); });
      if (kIn > 0) {
        var bandW = step * kIn;
        s += '<rect x="' + padL + '" y="' + padT + '" width="' + bandW.toFixed(1) + '" height="' + innerH + '" fill="#f3e9ef"/>';
        s += '<text x="' + (padL + bandW / 2).toFixed(1) + '" y="' + (padT + env.fs + 2) + '" font-size="' + env.fsSmall + '" font-weight="bold" fill="#a87c99" text-anchor="middle">全額が足し戻される期間</text>';
      }
    }
    rows.forEach(function (r) {
      var outside = true;
      if (!res.settlement) {
        var ab = addbackYears(r.k, res.startYear);
        outside = r.k > ab.total; // 加算の外に出た贈与がある年
      }
      var h = innerH * (r.diff / maxV);
      var x = padL + step * (r.k - 1) + (step - bw) / 2;
      var y = padT + innerH - h;
      var pr = showStack ? Math.max(0, profitOf(r.k)) : 0;
      var tip = r.k + '年目(' + r.deathYear + ')　税額差 ' + man(r.diff) + (pr > 0 ? '　保険差益 +' + man(pr) : '');
      // 足し戻し期間内の年は「枠だけ」、加算の外に出た年は塗り(同じ色相で状態を描き分け)
      s += outside
        ? barPath(x, y, bw, h, PLUM, null, tip, 0, env.minH)
        : barPath(x, y, bw, h, '#ffffff', PLUM, tip, env.stroke, env.minH);
      var milestone = (r.k % 5 === 0 || r.k === 1 || r.k === yrs);
      if (pr > 0) {
        var disp = Math.min(pr, goldCap);
        var ph2 = innerH * (disp / maxV);
        var clipped = pr > disp + 0.5;
        var gy = y - 2 - ph2; // 2pxの隙間を空けて上に積む
        if (ph2 > 1) {
          if (clipped) {
            var amp = env.stroke < 2 ? 2.5 : 4;
            var n = 4, stw = bw / n;
            var d = 'M' + x.toFixed(1) + ',' + (y - 2).toFixed(1) + ' L' + x.toFixed(1) + ',' + (gy + amp).toFixed(1);
            for (var i2 = 0; i2 < n; i2++) { d += ' L' + (x + stw * (i2 + 0.5)).toFixed(1) + ',' + (gy + (i2 % 2 ? amp : -amp)).toFixed(1); }
            d += ' L' + (x + bw).toFixed(1) + ',' + (gy + amp).toFixed(1) + ' L' + (x + bw).toFixed(1) + ',' + (y - 2).toFixed(1) + ' Z';
            s += '<path d="' + d + '" fill="' + GOLD + '"><title>' + esc(tip) + '</title></path>';
          } else {
            s += barPath(x, gy, bw, ph2, GOLD, null, tip, 0, 1);
          }
        }
        if (milestone) {
          s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (gy - env.fs * 0.6 - 2).toFixed(1) + '" font-size="' + env.fsSmall + '" font-weight="bold" fill="#8a6516" text-anchor="middle">' + (clipped ? '〜+' : '+') + fmt(pr) + '</text>';
        }
      } else if (milestone) {
        s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - env.fs * 0.6 - 2).toFixed(1) + '" font-size="' + env.fs + '" font-weight="bold" fill="' + INK + '" text-anchor="middle">' + fmt(r.diff) + '</text>';
      }
      if (milestone) {
        s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (padT + innerH + env.fs + 6) + '" font-size="' + env.fs + '" fill="#5a6472" text-anchor="middle">' + r.k + '年</text>';
      }
    });
    var insLegend = '';
    if (showStack) {
      insLegend = '　<span style="display:inline-block;width:10px;height:10px;background:' + GOLD + ';border-radius:2px;vertical-align:-1px"></span> 保険差益(死亡保険金−払込保険料のプラス分)。「〜」付きは差益が大きいため途中を省略';
    }
    s += '<text x="' + (padL + innerW / 2) + '" y="' + (H - 8) + '" font-size="' + env.fsSmall + '" fill="' + AXIS + '" text-anchor="middle">贈与を続けた年数(その年の年末に相続が発生した場合)</text>';
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="w-full h-auto" role="img" aria-label="税額差の推移">' + s + '</svg>' +
      (res.settlement
        ? '<p class="text-[11px] text-gray-500 mt-1"><span style="display:inline-block;width:10px;height:10px;background:' + PLUM + ';border-radius:2px;vertical-align:-1px"></span> 税額差(相続時精算課税。毎年110万円の基礎控除分は加算されず効果が積み上がる)' + insLegend + '</p>'
        : '<p class="text-[11px] text-gray-500 mt-1"><span style="display:inline-block;width:10px;height:10px;border:1.5px solid ' + PLUM + ';border-radius:2px;vertical-align:-1px"></span> 贈与の全部が足し戻される年(枠のみ)　<span style="display:inline-block;width:10px;height:10px;background:' + PLUM + ';border-radius:2px;vertical-align:-1px"></span> 加算期間の外に出た贈与がある年 — ここから効果が伸びる' + insLegend + '</p>');
  }

  // 表示2: 税の合計(贈与税の累計+相続税。年数とともに減っていく)と、贈与しない場合の相続税(赤の点線)
  function renderChartTotal(res) {
    var box = $('agChart');
    if (!box) return;
    var rows = res.rows.filter(function (r) { return !r.exhausted; });
    if (!rows.length) { box.innerHTML = ''; return; }
    var env = chartEnv(box);
    var W = 760, H = env.H, padL = env.padL, padR = 16, padT = 30, padB = env.padB;
    var innerW = W - padL - padR, innerH = H - padT - padB;
    var maxV = res.baseline;
    rows.forEach(function (r) { maxV = Math.max(maxV, r.total); });
    if (maxV <= 0) maxV = 1;
    maxV *= 1.1; // 基準線のラベルぶん上に余白を取る
    var yrs = res.rows.length;
    var step = innerW / yrs;
    var bw = Math.min(26, step * 0.62);
    var s = gridLines(env, maxV, padL, padT, innerW, innerH, W, padR);
    // 棒(贈与した場合の税の合計)
    rows.forEach(function (r) {
      var h = innerH * (r.total / maxV);
      var x = padL + step * (r.k - 1) + (step - bw) / 2;
      var y = padT + innerH - h;
      var tip = r.k + '年目(' + r.deathYear + ')　税の合計 ' + man(r.total) + '(贈与しない場合との差 ' + man(r.diff) + ')';
      s += barPath(x, y, bw, h, PLUM, null, tip, 0, env.minH);
      if (r.k % 5 === 0 || r.k === 1 || r.k === yrs) {
        s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - env.fs * 0.6 - 2).toFixed(1) + '" font-size="' + env.fs + '" font-weight="bold" fill="' + INK + '" text-anchor="middle">' + fmt(r.total) + '</text>';
        s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (padT + innerH + env.fs + 6) + '" font-size="' + env.fs + '" fill="#5a6472" text-anchor="middle">' + r.k + '年</text>';
      }
    });
    // 贈与しない場合の相続税(水平の点線)
    var by = padT + innerH - innerH * (res.baseline / maxV);
    s += '<line x1="' + padL + '" y1="' + by.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + by.toFixed(1) + '" stroke="' + GOLD + '" stroke-width="' + (env.stroke < 2 ? 1.5 : 2) + '" stroke-dasharray="5 4"/>';
    s += '<text x="' + (W - padR) + '" y="' + (by - env.fs * 0.6 - 2).toFixed(1) + '" font-size="' + (env.fs + 0.5) + '" font-weight="bold" fill="' + GOLD + '" text-anchor="end">贈与しない場合の相続税 ' + fmt(res.baseline) + '万円</text>';
    s += '<text x="' + (padL + innerW / 2) + '" y="' + (H - 8) + '" font-size="' + env.fsSmall + '" fill="' + AXIS + '" text-anchor="middle">贈与を続けた年数(その年の年末に相続が発生した場合)</text>';
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="w-full h-auto" role="img" aria-label="税の合計の推移">' + s + '</svg>' +
      '<p class="text-[11px] text-gray-500 mt-1"><span style="display:inline-block;width:10px;height:10px;background:' + PLUM + ';border-radius:2px;vertical-align:-1px"></span> 贈与した場合の税の合計(贈与税の累計＋相続税)　<span style="color:' + GOLD + ';font-weight:bold">- - -</span> 贈与しない場合の相続税。点線との開きが、贈与で減った税額です。</p>';
  }

  // ---- 年次テーブル ----
  function renderTable(res) {
    var tb = $('agTableBody');
    if (!tb) return;
    var st = !!res.settlement;
    var head = $('agTableHead');
    if (head) {
      head.innerHTML = '<tr class="text-xs text-gray-500 border-b border-gray-200">' +
        '<th class="py-2 pr-2 text-right font-bold">経過年数<br/><span class="font-normal">(想定相続年)</span></th>' +
        '<th class="py-2 px-2 text-right font-bold">残った財産<br/><span class="font-normal">万円</span></th>' +
        '<th class="py-2 px-2 text-right font-bold">' + (st ? '相続財産への加算' : '生前贈与加算') + '<br/><span class="font-normal">万円</span></th>' +
        (st ? '<th class="py-2 px-2 text-right font-bold" style="color:#8a6516">基礎控除の累計<br/><span class="font-normal">非課税で移転・万円</span></th>' : '') +
        '<th class="py-2 px-2 text-right font-bold">相続税<br/><span class="font-normal">万円</span></th>' +
        '<th class="py-2 px-2 text-right font-bold">' + (st ? '前払贈与税の累計' : '贈与税の累計') + '<br/><span class="font-normal">万円</span></th>' +
        '<th class="py-2 px-2 text-right font-bold">税の合計<br/><span class="font-normal">万円</span></th>' +
        '<th class="py-2 pl-2 text-right font-bold" style="color:#7a3b63">税額差<br/><span class="font-normal">万円</span></th>' +
      '</tr>';
    }
    var cols = st ? 7 : 6;
    var html = '';
    res.rows.forEach(function (r) {
      if (r.exhausted) {
        html += '<tr class="text-gray-400"><td class="py-1.5 pr-2 text-right">' + r.k + '年</td><td colspan="' + cols + '" class="py-1.5 text-center text-xs">贈与の累計が相続財産を上回るため計算対象外</td></tr>';
        return;
      }
      html += '<tr>' +
        '<td class="py-1.5 pr-2 text-right font-bold text-[#0f2a4a]">' + r.k + '年<span class="text-[10px] font-normal text-gray-400 ml-1">(' + r.deathYear + ')</span></td>' +
        '<td class="py-1.5 px-2 text-right">' + fmt(r.remain) + '</td>' +
        '<td class="py-1.5 px-2 text-right">' + fmt(r.addback) + '</td>' +
        (st ? '<td class="py-1.5 px-2 text-right font-bold" style="color:#8a6516">' + fmt(r.basicCum) + '</td>' : '') +
        '<td class="py-1.5 px-2 text-right">' + fmt(r.inhTax) + '</td>' +
        '<td class="py-1.5 px-2 text-right">' + fmt(r.giftCum) + '</td>' +
        '<td class="py-1.5 px-2 text-right font-bold">' + fmt(r.total) + '</td>' +
        '<td class="py-1.5 pl-2 text-right font-black" style="color:#7a3b63">' + fmt(r.diff) + '</td>' +
      '</tr>';
    });
    tb.innerHTML = html;
  }

  // ---- 印刷シート ----
  function fillPrint(p, res) {
    var set = function (id, s) { var el = $(id); if (el) el.textContent = s; };
    set('pDate', new Date().toLocaleDateString('ja-JP'));
    var inp = $('pInputsBody');
    if (inp) {
      inp.innerHTML =
        '<tr><td class="lbl">課税方式</td><td>' + (res.settlement ? '相続時精算課税(払込期間' + res.payPeriod + '年・以後は年110万円の贈与を継続する前提)' : '暦年課税') + '</td></tr>' +
        '<tr><td class="lbl">相続財産(課税価格)</td><td>' + man(p.asset) + '</td></tr>' +
        '<tr><td class="lbl">家族構成</td><td>配偶者' + (p.spouse ? 'あり' : 'なし') + '・子' + p.children + '人' + (p.grand > 0 ? '・相続人でない受贈者' + p.grand + '人' : '') + '</td></tr>' +
        '<tr><td class="lbl">年間贈与額(1人あたり)</td><td>' + man(p.gift) + '(贈与税 ' + man(res.giftTaxPer) + '/人・年)</td></tr>' +
        '<tr><td class="lbl">贈与の開始年</td><td>' + p.startYear + '年(毎年' + p.recipientsLabel + 'へ贈与)</td></tr>' +
        '<tr><td class="lbl">試算した年数</td><td>' + res.rows.length + '年</td></tr>' +
        (p.benefit > 0 ? '<tr><td class="lbl">想定死亡保険金</td><td>' + man(p.benefit) + '(払込期間' + res.payPeriod + '年・' + res.rows.length + '年時点の保険差益 ' + man(p.benefit - (res.premiumPer != null ? res.premiumPer : p.gift) * res.recipients * Math.min(res.rows.length, res.payPeriod)) + ')</td></tr>' : '') +
        (p.benefit > 0 && res.premiumPer != null && res.premiumPer < p.gift ? '<tr><td class="lbl">手出しゼロの振り分け</td><td>贈与' + fmt(p.gift) + '万円/人＝保険料' + fmt(res.premiumPer) + '万円＋贈与税の納税資金' + fmt(res.giftTaxPer) + '万円</td></tr>' : '') +
        '<tr><td class="lbl">贈与しない場合の相続税</td><td>' + man(res.baseline) + (res.secondary ? '(二次相続まで含めると ' + man(res.baseline2) + ')' : '') + '</td></tr>' +
        (res.secondary ? '<tr><td class="lbl">二次相続まで含めた税額差</td><td>配偶者の固有財産 ' + man(res.spouseOwn) + '・' + res.rows.length + '年時点で ' + man((res.rows[res.rows.length - 1] || {}).diff2 || 0) + '(配偶者は法定相続分を取得・配偶者からの贈与なしの簡易計算)</td></tr>' : '');
    }
    var ph = $('pTableHead');
    if (ph) {
      ph.innerHTML = '<tr><th class="lbl">経過年数(相続年)</th><th>残った財産</th><th>' + (res.settlement ? '相続財産への加算' : '生前贈与加算') + '</th>' +
        (res.settlement ? '<th>基礎控除の累計</th>' : '') +
        '<th>相続税</th><th>' + (res.settlement ? '前払贈与税' : '贈与税の累計') + '</th><th>税の合計</th><th>税額差</th></tr>';
    }
    var tb = $('pTableBody');
    if (tb) {
      var pcols = res.settlement ? 7 : 6;
      var html = '';
      res.rows.forEach(function (r) {
        if (r.exhausted) {
          html += '<tr><td class="lbl">' + r.k + '年目</td><td colspan="' + pcols + '">贈与の累計が相続財産を上回るため計算対象外</td></tr>';
          return;
        }
        html += '<tr><td class="lbl">' + r.k + '年目(' + r.deathYear + ')</td>' +
          '<td>' + fmt(r.remain) + '</td><td>' + fmt(r.addback) + '</td>' +
          (res.settlement ? '<td>' + fmt(r.basicCum) + '</td>' : '') +
          '<td>' + fmt(r.inhTax) + '</td>' +
          '<td>' + fmt(r.giftCum) + '</td><td>' + fmt(r.total) + '</td><td><b>' + fmt(r.diff) + '</b></td></tr>';
      });
      tb.innerHTML = html;
    }
  }

  // ---- 再計算 ----
  var KEY = (document.body && document.body.getAttribute('data-store-key')) || 'bpl_annualgift_v1';
  var REQUIRED = ['agAsset', 'agGift', 'agStartYear'];

  function persist() {
    try {
      var o = {};
      document.querySelectorAll('#agForm input[id], #agForm select[id]').forEach(function (el) { o[el.id] = el.value; });
      localStorage.setItem(KEY, JSON.stringify(o));
    } catch (e) {}
  }
  function restore() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var o = JSON.parse(raw);
      document.querySelectorAll('#agForm input[id], #agForm select[id]').forEach(function (el) {
        if (o[el.id] !== undefined && o[el.id] !== '') el.value = o[el.id];
      });
    } catch (e) {}
  }

  function recalc() {
    // 未入力チェック(あと〇項目。該当欄を薄い赤で示す)
    var blanks = 0;
    REQUIRED.forEach(function (id) {
      var el = $(id);
      var blank = isNaN(nval(id));
      el.classList.toggle('input-error', blank);
      if (blank) blanks++;
    });
    var msg = $('agMsg');
    var stats = ['agStat10', 'agStat20', 'agStatBase'];
    if (blanks > 0) {
      msg.textContent = 'あと' + blanks + '項目入力してください。';
      msg.style.color = '#b43d3d';
      $('agChart').innerHTML = '';
      $('agTableBody').innerHTML = '';
      if ($('agInsMsg')) $('agInsMsg').textContent = '';
      stats.forEach(function (id) { $(id).textContent = '-'; });
      persist();
      return;
    }
    var p = {
      asset: Math.min(Math.abs(nval('agAsset')), 9999999),
      spouse: $('agSpouse').value === '1',
      children: parseInt($('agChildren').value, 10),
      grand: parseInt($('agGrand').value, 10),
      gift: Math.min(Math.abs(nval('agGift')), 99999),
      startYear: Math.min(Math.max(Math.round(nval('agStartYear')), 2024), 2100),
      benefit: (function () { var b = nval('agBenefit'); return isNaN(b) ? 0 : Math.min(Math.abs(b), 9999999); })()
    };
    p.recipientsLabel = '子' + p.children + '人' + (p.grand > 0 ? '+相続人でない' + p.grand + '人' : '');
    var years = simYears();
    var payP0 = payYears(years);
    if (isSettlement()) p.grand = 0; // 精算課税モードは子への贈与のみ
    var res = isSettlement() ? computeSettlement(p, years, payP0) : compute(p, years);
    res.settlement = isSettlement();
    // 二次相続まで含めた税額差(併記用)
    res.secondary = isSecondary();
    if (res.secondary) {
      var own = (function () { var v = nval('agSpouseOwn'); return isNaN(v) ? 0 : Math.min(Math.abs(v), 9999999); })();
      res.spouseOwn = own;
      res.baseline2 = res.baseline + secondaryInhTax(p.asset, own, p.children);
      res.rows.forEach(function (r) {
        if (r.exhausted) return;
        r.total2 = r.total + secondaryInhTax(r.remain, own, p.children);
        r.diff2 = res.baseline2 - r.total2;
      });
    }
    res.startYear = p.startYear;
    res.gift = p.gift;
    res.benefit = p.benefit;
    res.payPeriod = payYears(years);

    // 統計カードは選択した年数に追従(中間年と最終年)
    // 中間のカードは切りのよい年(10年以上なら5年刻み。25年→10年、30年→15年)
    var midYear = years >= 10 ? Math.max(5, Math.floor(years / 2 / 5) * 5) : Math.max(1, Math.round(years / 2));
    var rMid = res.rows[midYear - 1], rLast = res.rows[res.rows.length - 1];
    var setBig = function (id, r) {
      $(id).innerHTML = (r && !r.exhausted) ? fmt(r.diff) + '<span class="unit">万円</span>' : '—';
    };
    if ($('agStat10Label')) $('agStat10Label').textContent = midYear + '年続けた場合の税額差';
    if ($('agStat20Label')) $('agStat20Label').textContent = years + '年続けた場合の税額差';
    setBig('agStat10', rMid);
    setBig('agStat20', rLast);
    $('agStatBase').innerHTML = fmt(res.baseline) + '<span class="unit">万円</span>';
    if (res.secondary) {
      var sub = function (id, r) {
        if (r && !r.exhausted && r.diff2 != null) $(id).innerHTML += '<span style="display:block;font-size:11px;font-weight:bold;color:#8a6516;margin-top:2px">二次相続まで含めると ' + fmt(r.diff2) + '万円</span>';
      };
      sub('agStat10', rMid); sub('agStat20', rLast);
      $('agStatBase').innerHTML += '<span style="display:block;font-size:11px;font-weight:bold;color:#8a6516;margin-top:2px">二次相続まで含めると ' + fmt(res.baseline2) + '万円</span>';
    }

    if (rLast && !rLast.exhausted && rLast.diff > 0) {
      msg.textContent = '毎年' + fmt(p.gift) + '万円 × ' + res.recipients + '人の贈与を' + years + '年続けると、贈与税と相続税の合計は ' + man(rLast.diff) + ' 少なくなります。'
        + (res.secondary && rLast.diff2 != null ? '二次相続まで含めると ' + man(rLast.diff2) + ' 少なくなります。' : '');
      msg.style.color = '#0f2a4a';
    } else {
      msg.textContent = '';
    }
    // 保険差益(任意入力。死亡保険金 − 払込保険料の累計)
    // 有料版では贈与額を「保険料」と「その年の贈与税の納税資金」に自動で振り分け、
    // 受贈者の手出しゼロを前提に保険料ベースで払込累計を計算する
    var premiumPer = isPro() && !res.settlement ? Math.max(0, p.gift - res.giftTaxPer) : p.gift;
    res.premiumPer = premiumPer;
    var insEl = $('agInsMsg');
    if (insEl) {
      if (p.benefit > 0) {
        var payP = res.payPeriod;
        var paidY = premiumPer * res.recipients * Math.min(years, payP);
        var profitY = p.benefit - paidY;
        insEl.textContent = '想定死亡保険金 ' + fmt(p.benefit) + '万円の場合、' + years + '年時点の払込保険料累計は ' + fmt(paidY) + '万円' + (payP < years ? '(払込期間' + payP + '年で払済)' : '') + '、保険差益は ' + fmt(profitY) + '万円です。';
      } else {
        insEl.textContent = '';
      }
    }
    // 手出しゼロの振り分け表示(有料版・保険金入力時)
    var splitEl = $('agSplitMsg');
    if (splitEl) {
      splitEl.className = 'ag-pro-box';
      if (res.settlement) {
        splitEl.innerHTML = ''; splitEl.className = '';
      } else if (isPro() && p.benefit > 0 && res.giftTaxPer > 0) {
        splitEl.innerHTML = '<span class="pro-badge">PRO</span> 受贈者の手出しゼロの振り分け：贈与 ' + fmt(p.gift) + '万円/人 ＝ 保険料 ' + fmt(premiumPer) + '万円 ＋ 贈与税の納税資金 ' + fmt(res.giftTaxPer) + '万円(' + res.recipients + '人分では保険料 ' + fmt(premiumPer * res.recipients) + '万円 ＋ 納税資金 ' + fmt(res.giftTaxPer * res.recipients) + '万円)';
      } else if (isPro() && p.benefit > 0) {
        splitEl.innerHTML = '<span class="pro-badge">PRO</span> 贈与 ' + fmt(p.gift) + '万円/人は基礎控除内のため贈与税0円。全額を保険料に充てられます。';
      } else {
        splitEl.innerHTML = ''; splitEl.className = '';
      }
    }
    // 精算課税: 贈与税ゼロで済む年間贈与額の自動判定
    var autoEl = $('agAutoMsg');
    if (autoEl) {
      autoEl.className = res.settlement ? 'ag-pro-box' : '';
      if (res.settlement) {
        var maxZero = Math.floor(110 + 2500 / payP0);
        autoEl.innerHTML = '<span class="pro-badge">PRO</span> 贈与税ゼロの自動判定：払込期間' + payP0 + '年なら1人あたり<b>年' + fmt(maxZero) + '万円</b>まで贈与税ゼロ(基礎控除110万円＋特別控除2,500万円÷' + payP0 + '年)。' +
          (p.gift > maxZero
            ? '<span style="color:#b43d3d">現在の贈与額はこれを超えており、超過分に20%の贈与税を前払します(相続時に精算)。</span>'
            : '払込期間の終了後は年110万円(基礎控除内)の贈与に切り替えれば、手出しゼロのまま毎年110万円×人数が加算されずに移転し続けます。') +
          '　<button type="button" id="agUseMax" class="ag-plan-btn" style="padding:2px 10px;font-size:11px">この額を入力</button>';
        var useBtn = $('agUseMax');
        if (useBtn) useBtn.addEventListener('click', function () {
          var g = $('agGift');
          g.value = String(Math.floor(110 + 2500 / payYears(simYears())));
          g.dispatchEvent(new Event('change', { bubbles: true }));
        });
      } else {
        autoEl.innerHTML = '';
      }
    }
    updateSecondaryUI();
    if ($('agTableTitle')) $('agTableTitle').textContent = '1〜' + years + '年';
    renderChart(res);
    renderTable(res);
    fillPrint(p, res);
    persist();
  }

  // ---- 検算(コンソール用。第32号の値と一致するか) ----
  window.__agTest = function () {
    var cases = [
      { p: { asset: 50000, spouse: false, children: 2, grand: 0, gift: 110, startYear: 2031 }, k: 10, want: 387 },
      { p: { asset: 50000, spouse: false, children: 2, grand: 0, gift: 110, startYear: 2031 }, k: 20, want: 1377 },
      { p: { asset: 50000, spouse: false, children: 2, grand: 0, gift: 310, startYear: 2031 }, k: 10, want: 807 },
      { p: { asset: 50000, spouse: false, children: 2, grand: 0, gift: 310, startYear: 2031 }, k: 20, want: 3074 },
      { p: { asset: 50000, spouse: false, children: 2, grand: 0, gift: 710, startYear: 2031 }, k: 10, want: 1467 },
      { p: { asset: 50000, spouse: false, children: 2, grand: 0, gift: 710, startYear: 2031 }, k: 20, want: 5414 }
    ];
    var out = [];
    cases.forEach(function (c) {
      var r = compute(c.p).rows[c.k - 1];
      out.push({ gift: c.p.gift, k: c.k, got: Math.round(r.diff), want: c.want, ok: Math.round(r.diff) === c.want });
    });
    out.push({ check: 'baseline 5億/子2', got: Math.round(childrenInhTax(50000, false, 2)), want: 15210 });
    out.push({ check: '5億/配偶者あり/子2', got: Math.round(childrenInhTax(50000, true, 2)), want: 6555 });
    out.push({ check: '3億/子2', got: Math.round(childrenInhTax(30000, false, 2)), want: 6920 });
    var sp = { asset: 50000, spouse: false, children: 2, grand: 0, gift: 360, startYear: 2026 };
    var sr = computeSettlement(sp, 20, 10).rows;
    out.push({ check: '精算360×10年払 k10 税額差', got: Math.round(sr[9].diff), want: 990 });
    out.push({ check: '精算360×10年払 k20 税額差', got: Math.round(sr[19].diff), want: 1980 });
    out.push({ check: '精算 基礎控除累計 k20', got: sr[19].basicCum, want: 4400 });
    out.push({ check: '二次込み基準 5億/配あり/子2/固有0', got: Math.round(childrenInhTax(50000, true, 2) + secondaryInhTax(50000, 0, 2)), want: 11475 });
    out.push({ check: '二次込み基準 固有5,000', got: Math.round(childrenInhTax(50000, true, 2) + secondaryInhTax(50000, 5000, 2)), want: 13475 });
    return out;
  };

  // 課税方式タブの表示更新(精算課税は有料版のみ)
  function updateTaxTabs() {
    document.querySelectorAll('#agTaxTabs .ag-tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tax') === (isSettlement() ? 'settlement' : 'calendar'));
      if (b.getAttribute('data-tax') === 'settlement') b.classList.toggle('pro-locked', !isPro());
    });
    var gf = $('agGrandField');
    if (gf) gf.classList.toggle('pro-locked', isSettlement());
    if (isSettlement()) { var ge = $('agGrand'); if (ge) ge.value = '0'; }
    updateSecondaryUI();
  }

  // 二次相続トグルの表示(配偶者なし・無料版では使えない)
  function updateSecondaryUI() {
    var fld = $('agSecondaryField'), ownFld = $('agSpouseOwnField'), btn = $('agSecondaryBtn');
    var usable = isPro() && spouseSelected();
    if (fld) fld.classList.toggle('pro-locked', !usable);
    if (btn) btn.classList.toggle('active', isSecondary());
    if (ownFld) ownFld.classList.toggle('pro-locked', !isSecondary());
  }

  // ---- 有料版/無料版の見た目とロック(無料版ではPRO機能をグレーアウトして押せなくする) ----
  function applyPlan() {
    var btn = $('agPlanToggle');
    if (btn) {
      btn.textContent = isPro() ? '有料版で表示中（無料版に戻す）' : '有料版を試す';
      btn.classList.toggle('is-pro', isPro());
    }
    var diffTab = document.querySelector('#agChartTabs .ag-tab[data-mode="diff"]');
    if (diffTab) diffTab.classList.toggle('pro-locked', !isPro());
    var yf = $('agYearsField');
    if (yf) yf.classList.toggle('pro-locked', !isPro());
    var pf = $('agPayYearsField');
    if (pf) pf.classList.toggle('pro-locked', !isPro());
    if (!isPro()) {
      var ysEl = $('agYears');
      if (ysEl) ysEl.value = String(FREE_YEARS);
      var pyEl = $('agPayYears');
      if (pyEl) pyEl.value = 'all';
      taxMode = 'calendar'; try { localStorage.setItem(TAXMODE_KEY, 'calendar'); } catch (e) {}
      if (chartMode === 'diff') { chartMode = 'total'; try { localStorage.setItem(MODE_KEY, 'total'); } catch (e) {} }
    }
  }

  // ---- 配線 ----
  document.addEventListener('DOMContentLoaded', function () {
    // 年数セレクト(1〜50年)を生成してから保存値を復元する
    var ysEl = $('agYears');
    if (ysEl && !ysEl.options.length) {
      for (var yy = 1; yy <= MAX_YEARS; yy++) {
        var op = document.createElement('option');
        op.value = String(yy); op.textContent = yy + '年';
        if (yy === FREE_YEARS) op.selected = true;
        ysEl.appendChild(op);
      }
    }
    var pyEl = $('agPayYears');
    if (pyEl && !pyEl.options.length) {
      var opAll = document.createElement('option');
      opAll.value = 'all'; opAll.textContent = '全期間(試算年数と同じ)'; opAll.selected = true;
      pyEl.appendChild(opAll);
      for (var pp = 1; pp <= MAX_YEARS; pp++) {
        var op2 = document.createElement('option');
        op2.value = String(pp); op2.textContent = pp + '年で払済';
        pyEl.appendChild(op2);
      }
    }
    restore();
    var form = $('agForm');
    if (!form) return;
    form.addEventListener('change', recalc);
    // 有料版/無料版の切替(トライアル)
    var planBtn = $('agPlanToggle');
    if (planBtn) {
      planBtn.addEventListener('click', function () {
        planMode = isPro() ? 'free' : 'pro';
        try { localStorage.setItem(PLAN_KEY, planMode); } catch (e) {}
        applyPlan(); updateTaxTabs(); updateChartTabs(); recalc();
      });
    }
    applyPlan();
    updateTaxTabs();
    // 課税方式の切替(暦年/相続時精算課税)
    document.querySelectorAll('#agTaxTabs .ag-tab').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-tax') === 'settlement' && !isPro()) return;
        taxMode = b.getAttribute('data-tax') === 'settlement' ? 'settlement' : 'calendar';
        try { localStorage.setItem(TAXMODE_KEY, taxMode); } catch (e) {}
        updateTaxTabs(); recalc();
      });
    });
    // 二次相続まで含めるトグル
    var secBtn = $('agSecondaryBtn');
    if (secBtn) {
      secBtn.addEventListener('click', function () {
        if (!isPro() || !spouseSelected()) return;
        secondaryOn = !secondaryOn;
        try { localStorage.setItem(SEC_KEY, secondaryOn ? '1' : '0'); } catch (e) {}
        updateSecondaryUI(); recalc();
      });
    }

    // カード単位の入力データクリア(2度押し確認はmenu.jsの共通関数)
    document.querySelectorAll('[data-clear-scope]').forEach(function (card) {
      var btn = card.querySelector('.section-clear-btn');
      if (btn && window.armClearBtn) {
        window.armClearBtn(btn, function () {
          card.querySelectorAll('input.num-input').forEach(function (el) { el.value = ''; });
          $('agSpouse').value = '0';
          $('agChildren').value = '2';
          $('agGrand').value = '0';
          $('agStartYear').value = '2026';
          recalc();
        });
      }
    });
    // ヒーローの全データクリア
    var heroClear = $('heroClearBtn');
    if (heroClear && window.armHeroClearBtn) {
      window.armHeroClearBtn(heroClear, function () {
        document.querySelectorAll('#agForm input.num-input').forEach(function (el) { el.value = ''; });
        $('agSpouse').value = '0';
        $('agChildren').value = '2';
        $('agGrand').value = '0';
        $('agStartYear').value = '2026';
        try { localStorage.removeItem(KEY); } catch (e) {}
        recalc();
      });
    }
    // 保険差益の積み上げ表示トグル
    var insBtn = $('agInsToggle');
    if (insBtn) {
      insBtn.addEventListener('click', function () {
        insStack = !insStack;
        try { localStorage.setItem(INS_KEY, insStack ? '1' : '0'); } catch (e) {}
        updateChartTabs();
        if (lastRes) renderChart(lastRes);
      });
    }
    // グラフ表示の切替(税額差/税の合計)
    document.querySelectorAll('#agChartTabs .ag-tab').forEach(function (b) {
      if (!b.getAttribute('data-mode')) return; // 保険差益トグルは別配線
      b.addEventListener('click', function () {
        if (b.getAttribute('data-mode') === 'diff' && !isPro()) return; // 税額差ビューは有料版
        chartMode = b.getAttribute('data-mode') === 'total' ? 'total' : 'diff';
        try { localStorage.setItem(MODE_KEY, chartMode); } catch (e) {}
        updateChartTabs();
        if (lastRes) renderChart(lastRes);
      });
    });
    updateChartTabs();
    // 画面幅が変わったら描画し直す(スマホ⇔PC・画面回転)
    var rszT = null;
    window.addEventListener('resize', function () {
      clearTimeout(rszT);
      rszT = setTimeout(function () { if (lastRes) renderChart(lastRes); }, 150);
    });
    // PDF
    document.querySelectorAll('.js-pdf-btn').forEach(function (b) {
      b.addEventListener('click', function () { recalc(); window.print(); });
    });
    recalc();
  });
})();
