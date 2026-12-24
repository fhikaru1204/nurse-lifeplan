/* 看護師ライフプラン試算 — 計算エンジン（結果ページと面談用ページで共用）
   window.LP_CALC.calc(answers, opts) → 結果オブジェクト（rows に年ごとの収支）
   opts（面談用の切替。省略時は回答どおり）:
     nightStop   夜勤をやめる年齢を上書き（例: 今すぐなら現在の年齢）
     shortYears  時短の年数を上書き（子1人につき）
     jobChange   true で転職あり（退職金の勤続を転職の年からやり直し。年収は変えない＝キャリアアップ転職もあるため）
     jobYear     転職の年齢（既定 今の年齢＋1）
     invest      { monthly, rate, from }  積立の月額（万）・年利（%）・開始年齢 → 65歳時点の評価額を上乗せ
     rent        { monthly, from }        家賃収入の月額（万）・開始年齢 → 手取りに加算
     marryYear   結婚の年齢を上書き（結婚希望ありの独身のみ）
     childStart  第1子の出産年齢を上書き（これから欲しい子がいる場合。2人目以降は2年おき）
     homeYear    マイホーム購入の年齢を上書き（買いたい人のみ）
     hhCouple    結婚後の世帯生活費の倍率（既定 1.9・住居と教養娯楽を除いたベースでの単身→夫婦の比）
     hhChild     同居の子1人あたりの上乗せ倍率（既定 0.2） */
(function () {
  'use strict';
  const D = window.LP_DATA;

  function ageFrom(dob) { if (!dob) return null; const b = new Date(dob); if (isNaN(b)) return null; const t = new Date(); let a = t.getFullYear() - b.getFullYear(); const m = t.getMonth() - b.getMonth(); if (m < 0 || (m === 0 && t.getDate() < b.getDate())) a--; return a; }
  // 「未定」は平均的なケースとして計算する（2026-10-15 光さん判断）：結婚したい→4年後・子ども欲しい→1人を5年後・マイホーム買いたい→6年後に3,800万（頭金10%）
  function undecidedItems(a) { const u = []; if (a && a.marital !== '既婚' && a.marryWish === 'undecided') u.push('結婚'); if (a && a.childWish === 'undecided') u.push('子ども'); if (a && a.homeWish === 'undecided') u.push('マイホーム'); return u; }
  function norm(a) { if (!a || !undecidedItems(a).length) return a; const b = Object.assign({}, a); if (b.marital !== '既婚' && b.marryWish === 'undecided') b.marryWish = 'yes'; if (b.childWish === 'undecided') b.childWish = 'yes'; if (b.homeWish === 'undecided') b.homeWish = 'yes'; return b; }
  function kidsNew(a) { a = norm(a); return a.childWish === 'yes' ? ({ '1人': 1, '2人': 2, '3人以上': 3 }[a.childNum] || 1) : 0; }
  function kidsNow(a) { return a.childNow && a.childNow !== 'いない' ? ({ '1人': 1, '2人': 2, '3人以上': 3 }[a.childNow] || 0) : 0; }
  function isCouple(a) { a = norm(a); return a.marital === '既婚' || /^既婚/.test(a.household || '') || a.household === '独身・同棲' || (a.marital !== '既婚' && a.marryWish === 'yes'); }

  // 住所の文字列からエリアを判定し、参考表（二人以上・勤労者の大人一人あたり）の値を返す。主要都市 → 都道府県→地方（家計調査の地方区分）。判定できなければ null
  const AREA_CITY = [['東京都区部', /東京都.*区/], ['さいたま市', /さいたま市/], ['千葉市', /千葉市/], ['横浜市', /横浜市/], ['川崎市', /川崎市/], ['相模原市', /相模原市/], ['札幌市', /札幌市/], ['仙台市', /仙台市/], ['名古屋市', /名古屋市/], ['京都市', /京都市/], ['大阪市', /大阪市/], ['神戸市', /神戸市/], ['広島市', /広島市/], ['福岡市', /福岡市/], ['那覇市', /那覇市/]];
  const AREA_PREF = [['北海道地方', /北海道/], ['東北地方', /青森|岩手|宮城|秋田|山形|福島/], ['関東地方', /茨城|栃木|群馬|埼玉|千葉|東京|神奈川|山梨|長野/], ['北陸地方', /新潟|富山|石川|福井/], ['東海地方', /岐阜|静岡|愛知|三重/], ['近畿地方', /滋賀|京都|大阪|兵庫|奈良|和歌山/], ['中国地方', /鳥取|島根|岡山|広島|山口/], ['四国地方', /徳島|香川|愛媛|高知/], ['九州地方', /福岡|佐賀|長崎|熊本|大分|宮崎|鹿児島/], ['沖縄地方', /沖縄/]];
  function areaFromAddress(addr) {
    const s = String(addr || '').replace(/s+/g, '');
    if (!s) return null;
    const hit = AREA_CITY.find(x => x[1].test(s)) || AREA_PREF.find(x => x[1].test(s));
    if (!hit) return null;
    const row = (D.livingByArea && D.livingByArea.multi || []).find(x => x.a === hit[0]);
    return row ? { name: hit[0], v: row.ad } : null;
  }

  function statAt(y) { const c = D.incomeCurve; if (y <= c[0].age) return c[0].income; for (let i = 1; i < c.length; i++) { if (y <= c[i].age) { const p = c[i - 1], q = c[i]; return p.income + (q.income - p.income) * (y - p.age) / (q.age - p.age); } } return c[c.length - 1].income; }

  function calc(a, opts) {
    opts = opts || {};
    const undecided = undecidedItems(a); a = norm(a);
    const age = ageFrom(a.dob) || 30;
    const yearsTo65 = Math.max(0, 65 - age);
    const kNew = kidsNew(a), kNow = kidsNow(a), kids = kNew + kNow;
    const couple = isCouple(a);
    const shareVal = couple ? ({ all: 1, more: 0.7, half: 0.5, less: 0.3 }[a.shareMode] || 1) : 1;
    const shareLabel = couple ? ({ all: 'ほぼ自分が全部', more: '自分が多め（7割）', half: '半々', less: '相手が多め（3割）' }[a.shareMode] || 'ほぼ自分が全部') : '一人で払う';
    const marryYearBase = (a.marital === '既婚' || a.household === '独身・同棲') ? age : (a.marryWish === 'yes' ? age + ({ '1〜2年以内': 2, '3〜5年以内': 4, '5年より先': 7 }[a.marryWhen] || 4) : 999);
    const marryYear = (opts.marryYear != null && marryYearBase !== 999 && a.marital !== '既婚' && a.household !== '独身・同棲') ? Number(opts.marryYear) : marryYearBase;
    const shortYearsBase = (a.leavePlan === '予定あり（1〜2年以内）' || a.leavePlan === '将来的に') ? 3 : 0;
    const shortYears = opts.shortYears != null ? opts.shortYears : shortYearsBase;
    const childStart0 = kNew ? (opts.childStart != null ? Number(opts.childStart) : age + ({ '1〜2年以内': 2, '3〜5年以内': 4, '5年より先': 7 }[a.childWhen] || 5)) : 999;
    const shortAt = y => { for (let k = 0; k < kNew; k++) { const st = childStart0 + k * 2; if (y >= st && y < st + shortYears) return true; } return false; };
    // 夜勤をやめると減る年収（2026-12-24：それまでは回数に関係なく年収の15%一律だった → 回答の夜勤回数 × 1回あたりの手当 × 12か月）
    const incomeNow = D.incomeMid[a.income] || 475;
    const alreadyDayOnly = a.shift === '日勤のみ' || a.nightUntil === 'もう夜勤はしていない';
    const night3 = a.shift === '三交代';
    const nightsAns = D.nightsMid[a.nights];
    const nightsN = nightsAns != null ? nightsAns : (night3 ? D.nightsAvg.three : D.nightsAvg.two);
    const nightUnit = night3 ? D.nightShiftAllowance3 : D.nightShiftAllowance;
    const nightAnnual = alreadyDayOnly ? 0 : nightsN * nightUnit * 12 / 10000;   // 万円/年（額面）
    const shortF = (1 - Math.min(D.nightCutMax, nightAnnual / incomeNow)) * (1 - D.shortHoursCut);   // 時短の年の年収比（夜勤手当なし × 働く時間ぶん）
    // 家計の分担：結婚後は回答の割合。産休育休で収入が落ちる年は、落ちた手取り比に自動調整（半々なら 0.625/(0.625+1)＝39%）
    const shareAuto = opts.shareAuto !== false;
    const shareAt = y => { if (!(couple && y >= marryYear)) return 1; if (shareAuto && shareVal < 1 && shortAt(y)) { const f = shortF; return shareVal * f / (shareVal * f + (1 - shareVal)); } return shareVal; };

    const homePrice = a.homeWish === 'yes' ? (D.housingBudgetMid[a.homeBudget || 'undecided'] || 3800) : 0;
    const homeYear = a.homeWish === 'yes' ? (opts.homeYear != null ? Number(opts.homeYear) : age + ({ '1〜2年以内': 2, '3〜5年以内': 4, '5年より先': 8 }[a.homeWhen] || 6)) : 999;
    const childStart = kNew ? (opts.childStart != null ? Number(opts.childStart) : age + ({ '1〜2年以内': 2, '3〜5年以内': 4, '5年より先': 7 }[a.childWhen] || 5)) : 999;
    // 車：購入・買い替えの年に一時支出。持っている人は今のローン返済も引く
    const carCycleY = D.carCycle[a.carCycle || 'none'] || 0;
    const carPrice = (a.carHave === 'yes' || a.carHave === 'plan') ? (D.carBudgetMid[a.carBudget || 'c300'] || 220) : 0;
    const carFirst = a.carHave === 'plan' ? age + ({ '1〜2年以内': 2, '3〜5年以内': 4, '5年より先': 7 }[a.carWantWhen] || 3) : (a.carHave === 'yes' && carCycleY ? age + carCycleY : 999);
    const carBuyYears = [];
    if (carPrice && carFirst !== 999) { for (let y = carFirst; y < 65; y += (carCycleY || 999)) { carBuyYears.push(y); if (!carCycleY) break; } }
    const carPayYears = { '現金で一括': 1, 'ローン（5年）': 5, 'ローン（7年）': 7 }[a.carPay] || 1; // 買い方：一括 or ローン年数で均等払い（金利なし）
    const carLoanYear = a.carHave === 'yes' ? Number(a.carLoanMonthly || 0) * 12 : 0;
    const carLoanUntil = a.carHave === 'yes' ? age + ({ '1年以内': 1, '2〜3年': 3, '4〜5年': 5, '6年以上': 7 }[a.carLoanLeft] || 0) : age;
    const tripYearHH = (D.tripCount[a.tripDomesticCount || 'n0'] || 0) * (D.tripDomesticMid[a.tripDomestic || 'none'] || 0) +
      (D.tripCount[a.tripAbroadCount || 'n0'] || 0) * (D.tripAbroadMid[a.tripAbroad || 'none'] || 0);
    const hobbyYear = (D.hobbyMonthlyMid[a.hobbyMonthly] || 0) * 12;

    // 一時支出
    const marryHH = (a.marital !== '既婚' && a.marryWish === 'yes') ? (D.weddingSelfMid[a.weddingPlan || 'undecided'] || 0) + 199 : 0;
    const marry = marryHH * (couple ? shareVal : 1);
    const birthHH = kNew * D.birthPerChild;
    let birth = birthHH * (couple ? shareVal : 1); let birthPaid = 0; // 実際の分担（産休育休の年は自動調整後）で年ごとに集計し直す
    const downPay = a.homeWish === 'yes' ? Math.min(homePrice, D.downPayMid[a.homeDown] != null ? D.downPayMid[a.homeDown] : Math.round(homePrice * 0.1)) : 0; // 頭金（設問。未回答なら10%）
    const homeUpHH = downPay; // 一時支出＝頭金のみ（諸費用はローンに組み込む・2026-09-13）
    const homeUp = Math.round(homeUpHH * shareAt(homeYear));
    const oneTime = marry + birth + homeUp;

    // 教育費：子の年齢ごとに段階別の年額（学校費＋塾・習い事の平均＋チェックした上乗せ−児童手当）
    const pathKey = D.eduPaths[a.eduPath] ? a.eduPath : 'undecided';
    const path = D.eduPaths[pathKey];
    const lessonSet = (a.lessons || []).filter(k => D.lessonSchedule[k] && k !== 'none');
    const useAverage = lessonSet.length === 0; // 何も選んでいない（or「特に決めていない」）なら平均の塾・習い事費
    const eduCostAt = ca => {  // ca = 子の年齢（0〜21）
      if (ca < 0 || ca > 21) return 0;
      const S = D.eduStages; let c = 0;
      if (ca <= 2) c += S.nursery.pub.school;
      else if (ca <= 5) { const v = S.kinder[path.kinder]; c += v.school + (useAverage ? v.extra : 0); }
      else if (ca <= 11) { const v = S.elem[path.elem]; c += v.school + (useAverage ? v.extra : 0); }
      else if (ca <= 14) { const v = S.junior[path.junior]; c += v.school + (useAverage ? v.extra : 0); }
      else if (ca <= 17) { const v = S.high[path.high]; c += v.school + (useAverage ? v.extra : 0); }
      else { c += S.univ[path.univ] + (a.uniLiving === 'alone' ? S.univ.aloneAdd : 0); }
      lessonSet.forEach(k => { const l = D.lessonSchedule[k];
        if (l.yearly && ca >= l.ages[0] && ca <= l.ages[1]) c += l.yearly;
        if (l.stages && ca >= l.ages[0] && ca <= l.ages[1]) c += ca <= 11 ? l.stages.elem : ca <= 14 ? l.stages.junior : l.stages.high;
        if (l.once) { const at = (k === 'exam' && path.junior === 'pri') ? l.atIfPriJunior : l.at; if (ca === at) c += l.once; } });
      if (ca <= 2) c -= D.childAllowanceYearly.under3; else if (ca <= 17) c -= D.childAllowanceYearly.upto17;
      return Math.max(0, c);
    };
    let eduPer = 0; for (let ca = 0; ca <= 21; ca++) eduPer += eduCostAt(ca);   // 子1人・0〜21歳の総額（世帯）
    const eduTotalHH = eduPer * kids;


    // 住まい
    // これから買う家のローン：借入＝（予算＋諸費用8%）−頭金。金利は D.loanRate（1.5%・2026-12-23 光さん。それまで1%＝今の変動金利の最低水準より低かった）・元利均等。
    // 期間は35年。ただし完済が80歳を超えないように短くする（46歳以降に買う人は年数が短くなり、毎年の返済が増える）。65歳より後に残る分は老後に用意したい額に足す
    const loanRate = opts.loanRate != null ? Number(opts.loanRate) : (D.loanRate != null ? D.loanRate : 0.015);
    const loanTerm = a.homeWish === 'yes' ? Math.max(1, Math.min(35, 80 - homeYear)) : 35;
    const loanFactorYear = (() => { const r = loanRate / 12, n = loanTerm * 12; return (r > 0 ? r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : 1 / n) * 12; })();
    const loanYearHH = Math.max(0, homePrice * (1 + D.housingFeeRate) - downPay) * loanFactorYear;
    const homeLoanEnd = homeYear + loanTerm;   // この年齢になる年に払い終わる
    const rentNetYear = (a.housing === '賃貸' || a.housing === '社宅・寮') ? Math.max(0, Number(a.housingCost || 0) - (D.subsidyMid[a.subsidy || 'none'] || 0)) * 12 : 0;
    // 持ち家（2026-11-09 光さん指示）：それまで「持ち家（ローンあり）」の返済額は計算に入っていなかった。ローン（住宅手当を引いた額）を完済予定年齢まで、維持費（固定資産税＋修繕・管理の平均 D.homeUpkeepYear）を持ち家の人と購入後の人に入れる。
    // 結婚まで（今の使い残しで生活費を出す期間）は家賃と同じくすでに含まれているので足さない。65歳より先のローンは老後に必要な額に足す
    const ownerLoan = a.housing === '持ち家（ローンあり）';
    const owner = ownerLoan || a.housing === '持ち家（完済）';
    const loanEndAge = ownerLoan ? (opts.loanEndAge != null ? Number(opts.loanEndAge) : (D.loanEndAgeMid[a.loanEndAge] || D.loanEndAgeAvg)) : 0;
    const ownLoanYear = ownerLoan ? Math.max(0, Number(a.housingCost || 0) - (D.subsidyMid[a.subsidy || 'none'] || 0)) * 12 : 0;
    const upkeepYear = D.homeUpkeepYear || 0;
    const housingHHAt = y => (y < homeYear ? rentNetYear : 0) + (ownerLoan && y < loanEndAge ? ownLoanYear : 0) + ((owner || y >= homeYear) ? upkeepYear : 0);

    // 収入
    const nightStopBase = { '35歳まで': 35, '40歳まで': 40, '45歳まで': 45, '50歳まで': 50, '55歳まで': 55 }[a.nightUntil] || (a.nightUntil === 'もう夜勤はしていない' ? age : 60);
    const nightStop = opts.nightStop != null ? opts.nightStop : nightStopBase;
    const NET = 0.77;
    // 年収の土台：フルタイムで働き続けた場合の伸び率（D.wageGrowth・年齢帯ごとの年率）を今の年収に複利で掛ける。統計の年齢カーブ（横断面・産休や時短の混在で凹む）は個人には使わない。60歳以降は再雇用カーブ（59歳比）で下げる。転職ありなら−5%
    const growthAt = t => { const g = D.wageGrowth.find(w => t <= w.until); return g ? g.rate : 0; };
    const baseCache = {};
    const baseAt = y => {
      if (baseCache[y] != null) return baseCache[y];
      let v = incomeNow;
      if (age >= 60) v *= statAt(y) / statAt(age);
      else { for (let t = age + 1; t <= Math.min(y, 59); t++) v *= 1 + growthAt(t); if (y >= 60) v *= statAt(y) / statAt(59); }
      baseCache[y] = v; return v;
    };
    const nightLossAt = y => Math.min(nightAnnual, baseAt(y) * D.nightCutMax);
    const incomeAt = y => {
      let inc = baseAt(y);
      const st = shortAt(y);
      if (!alreadyDayOnly && (y >= nightStop || st)) inc -= nightLossAt(y);   // 夜勤をやめた年から／時短の年は、夜勤手当の分がなくなる
      if (st) inc *= (1 - D.shortHoursCut);                                    // 時短の年は、残りが働く時間ぶん（6÷8）になる
      return inc;
    };
    // 結婚後の一人あたり生活費（統計・住居と教養娯楽を除く・万円/年）。住所（なければ勤務先の住所）からエリアを判定して参考表の値を初期値に。判定できなければ全国。面談パネルで上書き可
    const livingArea = areaFromAddress(a.address) || areaFromAddress(a.employerAddr);
    const livStatYear = (opts.livingStat != null ? Number(opts.livingStat) : (livingArea ? livingArea.v : D.livingStatSingle)) * 12;
    const netNow = (D.incomeMid[a.income] || 475) * NET;
    const savingNow = (D.savingMonthlyMid[a.savingMonthly || 's0'] || 0) * 12;
    const tripYearNow = tripYearHH * shareAt(age);
    const living = Math.max(netNow * 0.4, netNow - savingNow - tripYearNow - hobbyYear);
    const livingRate = living / netNow;

    // 年ごとの収支
    const rows = [];
    // 余ったお金のうち貯まる割合（既定0＝余りは使ってしまう・貯まるのは回答の貯金ペースだけ）。面談パネルで0/0.5/1
    const keepRate = opts.surplusKeep != null ? Number(opts.surplusKeep) : 0;
    let leaked = 0;
    let tripHHPaid = 0;
    let netIn = 0, livingPaid = 0, tripPaid = 0, hobbyPaid = 0, loanPaid = 0, eduPaid = 0, carPaid = 0, savedByYear = 0, incomeLost = 0, rentIn = 0, investPaid = 0;
    const now = Number(a.savings || 0) + Number(a.investAssets || 0);
    const debtAll = a.debtHas === 'yes' ? Number(a.debtTotal || 0) : 0; // 「借入なし」なら以前入力した残高が残っていても無視
    // 借入の二重引きをやめる（2026-12-23）：結婚前（今の使い残しで生活費を出している期間）は、毎月の返済が生活費の中にすでに入っている。
    // その期間に返し終わる分は残高から引かない。引くのは、その期間では返しきれない分と、結婚後（統計の生活費を使う期間）に残る分だけ
    const soloYears = Math.max(0, Math.min(couple ? marryYear : 999, 65) - age);
    const debtInLiving = Math.min(debtAll, Math.max(0, Number(a.debtMonthly || 0)) * 12 * soloYears);
    const debt = debtAll - debtInLiving;
    // 退職金
    const yearsNow = { '1年未満': 0.5, '1〜2年': 1.5, '3〜5年': 4, '6〜9年': 7.5, '10〜14年': 12, '15〜19年': 17, '20年以上': 22 }[a.years] || 0;
    const stopAge = { '55歳まで': 55, '60歳まで': 60, '65歳まで': 65, '70歳まで': 70, '働ける限り': 65 }[a.workUntil] || 60;
    const fullTime = /^常勤/.test(a.employ || '');   // 「非常勤・パート」は含めない（2026-12-23：それまで「常勤」の文字を含むかで判定していて、非常勤にも退職金が出ていた）
    // 転職の既定：「予定あり（1年以内）」→来年。「考え中」「わからない」→統計に合わせて45歳で1回（50代の看護職は勤務先3か所以上が62.6%・平均3.6か所＝看護協会2021。「考え中」の44〜56歳は2年後）。「予定なし」→転職なし
    const jobAuto = a.jobChange === '予定あり（1年以内）' ? age + 1 : a.jobChange === '考え中' ? (age < 44 ? 45 : age < 57 ? age + 2 : null) : a.jobChange === 'わからない' ? (age < 44 ? 45 : null) : null;   // 「わからない」の44歳以上と「考え中」の57歳以上は転職なしで計算
    const jobAssumed = opts.jobChange == null && opts.jobYear == null && jobAuto != null && a.jobChange !== '予定あり（1年以内）';   // 統計から置いた転職（本人の予定ではない）
    const jobChange = opts.jobChange != null ? !!opts.jobChange : jobAuto != null;
    const jobYear = jobChange ? (opts.jobYear != null ? Number(opts.jobYear) : (opts.jobChange == null && jobAuto != null ? jobAuto : age + 1)) : 999;   // 転職の年齢
    // 勤続：転職ありなら転職の年から60歳までだけ数える（転職前の分は退職金に入れない）。年収は転職で変えない
    // 何歳まで働くか（2026-12-23 光さん指示「すぐ反映」）：それまで回答は退職金の有無にしか使っておらず、全員64歳まで給料が入る計算だった。
    //   workStop ＝給料が止まる年齢。「55歳まで」→55・「60歳まで」→60・それ以外（65歳まで／70歳まで／働ける限り／わからない）→65。すでにその年齢を過ぎている人は来年まで働く扱い
    //   workLate ＝65歳より先も働く年齢。「70歳まで」だけ70（65〜69歳の手取りを老後に必要な額から引く）。「働ける限り」「わからない」は65のまま（多めに見ない）
    //   退職金は働き終える年に受け取る（勤続は60歳または働き終える年の早いほうまで）。60歳より前にやめる人は厚生年金の加入年数もその分短くする
    const workStopAns = opts.workStop != null ? Number(opts.workStop) : ({ '55歳まで': 55, '60歳まで': 60 }[a.workUntil] || 65);
    const workStop = Math.min(65, Math.max(age + 1, workStopAns));
    const workLate = a.workUntil === '70歳まで' && opts.workStop == null ? 70 : 65;
    const sevEnd = Math.min(60, workStop);
    const jobMoves = jobChange && jobYear < workStop;   // 働き終える年より前の転職だけを、転職として扱う
    // 退職金の制度（2026-12-23 設問 sevSystem を追加）：pub＝公立・国立（国家公務員の退職手当の支給率×基本給。地方公務員も同じ率に準じる）／pri＝民間の病院の目安（従来の表）／none＝制度なし。
    //   未回答・「わからない」は民間の目安。転職後の職場は分からないので民間の目安。月給（年収×0.84÷12）は手当込みなので、公立は基本給の割合 D.sevPub.basicRatio を掛ける
    const sevSys = !fullTime ? 'none' : (a.sevSystem === 'pub' ? 'pub' : a.sevSystem === 'none' ? 'none' : 'pri');
    const interp = (pts, t) => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) { if (t <= pts[i][0]) { const p = pts[i - 1], q = pts[i]; return p[1] + (q[1] - p[1]) * (t - p[0]) / (q[0] - p[0]); } } return pts[pts.length - 1][1]; };
    const sevMonthsOf = (sys, t, self) => sys === 'pub' ? Math.round(interp(self ? D.sevPub.self : D.sevPub.retire, t) * D.sevPub.basicRatio * 10) / 10 : sys === 'pri' ? (t >= 30 ? 24 : t >= 20 ? 14 : t >= 10 ? 8 : t >= 5 ? 2.5 : 0) : 0;
    const sevSysFinal = !fullTime ? 'none' : (jobMoves ? 'pri' : sevSys);
    const tenure = fullTime ? (jobMoves ? Math.max(0, sevEnd - jobYear) : yearsNow + Math.max(0, sevEnd - age)) : 0;
    const monthlyPay60 = baseAt(Math.min(58, workStop - 1)) / 12 * 0.84;
    const sevMonths = sevMonthsOf(sevSysFinal, tenure, workStop < 60);   // 60歳より前にやめる人は自己都合の率
    const severance = Math.round(monthlyPay60 * sevMonths);
    // 転職前の職場の退職金（2026-12-23 光さん「支給するように計算に入れて」）：それまで転職すると前の職場の分は0だった。転職の年に、それまでの勤続ぶん（自己都合の率）を受け取る
    const tenurePre = (fullTime && jobMoves) ? yearsNow + Math.max(0, jobYear - age) : 0;
    const monthlyPayPre = jobMoves ? baseAt(Math.max(age, jobYear - 1)) / 12 * 0.84 : 0;
    const sevMonthsPre = jobMoves ? sevMonthsOf(sevSys, tenurePre, true) : 0;
    const severancePre = Math.round(monthlyPayPre * sevMonthsPre);
    // 退職金の税金：退職所得控除（勤続20年以下 40万×年[最低80万]・20年超 800万＋70万×(年−20)）→ 超えた分の1/2に所得税（速算表×復興税1.021）＋住民税10%。看護師の勤続なら大半は控除内で税0
    const incomeTaxOn = t => { const b = [[195, 0.05, 0], [330, 0.10, 9.75], [695, 0.20, 42.75], [900, 0.23, 63.6], [1800, 0.33, 153.6], [4000, 0.40, 279.6], [Infinity, 0.45, 479.6]]; const r = b.find(x => t <= x[0]); return (t * r[1] - r[2]) * 1.021; };
    const sevTaxOf = (amount, t) => { const yrs = Math.max(1, Math.ceil(t)); const ded = yrs <= 20 ? Math.max(80, 40 * yrs) : 800 + 70 * (yrs - 20); const taxable = Math.max(0, amount - ded) / 2; return { deduct: ded, tax: taxable > 0 ? Math.round(incomeTaxOn(taxable) + taxable * 0.10) : 0 }; };
    const sevDeduct = sevTaxOf(severance, tenure).deduct, severanceTax = sevTaxOf(severance, tenure).tax;
    const severanceNet = severance - severanceTax;
    const severancePreTax = sevTaxOf(severancePre, tenurePre).tax;
    const severancePreNet = severancePre - severancePreTax;

    let balance = now - debt;
    let investValue = 0;
    // 64歳までが「65歳までの年」。65歳の行は退職金（65歳まで働く人）だけを入れる。
    // 65歳の年の支出は引かない（2026-12-23：老後の25年＝65〜89歳に入っているので、ここでも引くと1年ぶん二重になっていた）
    let oncePaid = 0;
    for (let y = age; y <= 65; y++) {
      const sh = shareAt(y);
      const spendYear = y < 65;
      const retireYear = y === 65;
      const working = y < workStop;    // 給料がある年
      const sevYear = y === workStop;  // 退職金を受け取る年（65歳まで働く人は65歳の行）。働き終えたあとの年は収入0で、支出はそのまま引く
      const inc = sevYear ? severance : (working ? incomeAt(y) : 0); let net = sevYear ? severanceNet : inc * NET;
      let rent = 0; if (opts.rent && opts.rent.monthly && y >= (opts.rent.from || age)) { rent = opts.rent.monthly * 12; rentIn += rent; }
      if (working) { netIn += net; incomeLost += Math.max(0, baseAt(y) - inc) * NET; }
      // 生活費：半分は固定（家賃・光熱・保険など）、半分は手取りに連動
      // 生活費：一人の生活費を基準に、世帯なら×1.9、同居の子1人につき＋0.2（食費・日用品・医療など教育費に入らない分）。その世帯生活費を家計の分担で分ける。年収には連動させない。購入後は今の家賃分（分担後）を引く
      const partnerHere = couple && y >= marryYear;
      let kidsHome = 0;
      for (let k = 0; k < kNew; k++) { const ca = y - (childStart + k * 2); if (ca >= 0 && ca <= 21) kidsHome++; }
      for (let k = 1; k <= kNow; k++) { const ca = Number(a['childAge' + k] || 0) + (y - age); if (ca >= 0 && ca <= 21) kidsHome++; }
      const hhFactor = (partnerHere ? (opts.hhCouple != null ? Number(opts.hhCouple) : D.hhCouple) : 1.0) + (opts.hhChild != null ? Number(opts.hhChild) : 0.2) * kidsHome;
      // 結婚まで＝今の使い残し（購入後は家賃分を落とす）／結婚後＝統計の一人あたり生活費×世帯倍率＋今の家賃（購入まで）を分担で割る
      let liv;
      if (partnerHere) { liv = (livStatYear * hhFactor + housingHHAt(y)) * sh; }
      else {
        liv = living * hhFactor * sh; if (y >= homeYear) liv = Math.max(0, liv - rentNetYear * sh) + upkeepYear * sh;
        if (ownerLoan && y >= loanEndAge) liv = Math.max(0, liv - ownLoanYear * sh);   // 独身の持ち家：ローンを払い終えた年から、その分を生活費から外す（2026-12-23・それまで65歳まで払い続ける計算だった）
      }
      if (!spendYear) liv = 0;
      livingPaid += liv;
      // 旅行：1回の予算は本人1人分なので、人数で膨らませてから分担（結婚後は2人分＋同居の子1人につき0.5人分・子は独立で戻る）
      const tripFactor = (partnerHere ? 2 : 1) + 0.5 * kidsHome;
      const tripHH = spendYear ? tripYearHH * tripFactor : 0; tripHHPaid += tripHH;
      const trip = tripHH * sh; tripPaid += trip;
      // 自分のために使うお金（趣味・推し活・美容など）：年収と同じ割合で増減。分担しない
      const hobby = spendYear ? hobbyYear * ((working ? net : incomeAt(workStop - 1) * NET) / netNow) : 0; hobbyPaid += hobby;   // 働き終えたあとは、最後に働いた年の水準のまま
      const loan = (spendYear && y >= homeYear && y < homeLoanEnd) ? loanYearHH * sh : 0; loanPaid += loan;
      let kidsInSchool = 0, eduHH = 0;
      for (let k = 0; k < kNew; k++) { const ca = y - (childStart + k * 2); if (ca >= 0 && ca <= 21) { kidsInSchool++; eduHH += eduCostAt(ca); } }
      for (let k = 1; k <= kNow; k++) { const ca = Number(a['childAge' + k] || 0) + (y - age); if (ca >= 0 && ca <= 21) { kidsInSchool++; eduHH += eduCostAt(ca); } }
      const edu = spendYear ? eduHH * sh : 0; eduPaid += edu;
      let car = 0;
      if (carLoanYear && y < carLoanUntil && y < carFirst) car += carLoanYear;
      carBuyYears.forEach(by => { if (y >= by && y < by + carPayYears) car += carPrice / carPayYears * sh; });
      if (!spendYear) car = 0;
      carPaid += car;
      // 一時支出（発生年）
      let once = 0; const ev = [];
      if (spendYear && marry && y === marryYear) { once += marry; ev.push('結婚'); }
      for (let k = 0; k < kNew; k++) { if (spendYear && y === childStart + k * 2) { once += D.birthPerChild * sh; birthPaid += D.birthPerChild * sh; ev.push('出産'); } }
      if (spendYear && homeUp && y === homeYear) { once += homeUp; ev.push('マイホーム'); }
      oncePaid += once;
      if (!alreadyDayOnly && y === nightStop && nightStop < workStop) ev.push('夜勤をやめる');
      if (sevYear && workStop < 65) ev.push('退職');
      if (carBuyYears.indexOf(y) >= 0) ev.push(a.carHave === 'plan' && y === carFirst ? '車を買う' : '車の買い替え');
      // 積立（面談用レバー）
      let inv = 0;
      if (spendYear && opts.invest && opts.invest.monthly && y >= (opts.invest.from || age)) { inv = opts.invest.monthly * 12; investPaid += inv; investValue = (investValue + inv) * (1 + (opts.invest.rate || 0) / 100); }
      // 貯金：回答の貯金ペース（月額×12）を固定で積み、年間収支は「その貯金を続けた上での余り／不足」
      const save = working ? savingNow : 0;
      if (sevYear) ev.push(severanceTax ? '退職金（税引後）' : '退職金');
      const preNet = (jobMoves && y === jobYear) ? severancePreNet : 0;   // 前の職場の退職金（余りの「使途未定」には入れず、全額残す）
      if (jobMoves && y === jobYear) ev.push(severancePre ? '転職（前の職場の退職金）' : '転職');
      const flow = net + rent - liv - trip - hobby - loan - edu - car - once - inv - save;
      const leak = (working && flow > 0) ? flow * (1 - keepRate) : 0; leaked += leak;   // 余った年の「使途未定」（残高に足さない分。退職金の年と働き終えたあとの年は全額残す）
      savedByYear += save + flow - leak + preNet;
      balance += save + flow - leak + preNet;
      rows.push({ age: y, income: inc, net: net, rent: rent, living: liv, trip: trip, hobby: hobby, loan: loan, edu: edu, car: car, once: once, sevPre: preNet, surplus: flow + save, saving: Math.min(save, Math.max(0, flow + save)), leak: leak, invest: inv, investValue: investValue, flow: flow, cash: balance, balance: balance + investValue, kids: kidsInSchool, events: ev });
    }

    if (kNew) birth = birthPaid;

    const totalIn = netIn + rentIn + now + severanceNet + severancePreNet;
    const bigPersonal = oncePaid + loanPaid + eduPaid + carPaid;   // 64歳までに実際に払った分（65歳より後の予定は after65Big として老後の側に足す）
    const totalOut = livingPaid + tripPaid + hobbyPaid + bigPersonal + debt + leaked;
    const at65raw = balance + investPaid;   // 65歳の行（退職金の手取り−その年の支出）まで積んだ現金＋積立に回した元本（積立の増減は investValue で反映）
    const at65 = Math.max(0, at65raw - investPaid + investValue);

    // 老後
    const avgIncomeForPension = Math.min(780, incomeNow * (alreadyDayOnly ? 1 : 0.93));
    const pensionYears = 40 - Math.max(0, 60 - workStop);   // 厚生年金の加入年数（60歳より前にやめる人はその分短い。基礎年金は60歳まで国民年金を払う前提で満額のまま）
    const pensionFull = Math.round((avgIncomeForPension * 0.005481 * pensionYears / 12 + 7.06) * 10) / 10;   // 今の制度どおりの目安
    const pensionLevel = opts.pensionLevel != null ? Number(opts.pensionLevel) : D.pensionLevel;      // 将来の給付水準（既定0.8）
    const pension = Math.round(pensionFull * pensionLevel * 10) / 10;
    const livingRetire = D.retireLivingMid[a.retireLiving || 'r20'] || 20;
    // 老後：希望の月額は世帯の額として、結婚後の分担割合をかけた本人負担分から本人の年金を引く。介護は本人分
    const retireShare = couple ? shareVal : 1;
    // 配偶者の年金（2026-12-23 光さん「Bで」）：それまで「希望×分担−自分の年金」で、分担が「ほぼ自分が全部」の人は配偶者の年金が0の扱いだった。
    //   世帯の不足＝希望（世帯）−自分の年金−配偶者の年金。その不足を分担で割る。
    //   配偶者の年収：設問「パートナーの年収」の回答（帯の中央）。「300万未満」は基礎年金だけ（扶養内・自営などで厚生年金が少ない場合があるため、多めに見ない）。
    //   「わからない」・未回答（これから結婚する人を含む）は、家計の分担から推定＝自分の年収×（相手の割合÷自分の割合）。半々なら自分と同じ・「ほぼ自分が全部」なら0（基礎年金だけ）
    const spouseAns = { '300万未満': 0, '300〜499万': 400, '500〜699万': 600, '700〜999万': 850, '1,000万以上': 1100 }[a.partnerIncome];
    const spouseBasis = !couple ? 'none' : (spouseAns != null ? 'answer' : 'share');
    const spouseIncome = !couple ? 0 : (spouseAns != null ? spouseAns : incomeNow * (1 - shareVal) / shareVal);
    const spousePension = couple ? Math.round((Math.min(780, spouseIncome) * 0.005481 * 40 / 12 + 7.06) * pensionLevel * 10) / 10 : 0;
    const retireShortMonthly = couple ? Math.max(0, livingRetire - pension - spousePension) * retireShare : Math.max(0, livingRetire - pension);   // 老後の毎月の不足（自分の負担分）
    const loanAfter65Own = ownerLoan ? Math.round(Math.max(0, loanEndAge - 65) * ownLoanYear * retireShare) : 0;   // 今の持ち家：65歳より先に残るローン（完済予定年齢まで・分担後）
    const loanAfter65New = a.homeWish === 'yes' ? Math.round(Math.max(0, homeLoanEnd - Math.max(65, homeYear)) * loanYearHH * retireShare) : 0;   // これから買う家：65歳より先に残るローン（2026-12-23・それまで65歳で消えていた）
    const loanAfter65 = loanAfter65Own + loanAfter65New;
    // 65歳より後に払う大きなお金（老後に用意したい額に足す）：65歳以降の教育費、65歳以降に予定している結婚・出産・頭金
    let eduAfter65 = 0, birthsAfter65 = 0;
    for (let y = 65; y <= 90; y++) {
      for (let k = 0; k < kNew; k++) { const ca = y - (childStart + k * 2); if (ca === 0) birthsAfter65++; if (ca >= 0 && ca <= 21) eduAfter65 += eduCostAt(ca); }
      for (let k = 1; k <= kNow; k++) { const ca = Number(a['childAge' + k] || 0) + (y - age); if (ca >= 0 && ca <= 21) eduAfter65 += eduCostAt(ca); }
    }
    eduAfter65 = Math.round(eduAfter65 * retireShare);
    const onceAfter65 = Math.round((marry && marryYear >= 65 ? marry : 0) + (homeUp && homeYear >= 65 ? homeUp : 0) + birthsAfter65 * D.birthPerChild * retireShare);
    const after65Big = eduAfter65 + onceAfter65;
    // 老後の住居費（2026-11-09 光さん指示「よりリアルに」）：希望の月額とは別に 65〜90歳の25年分を足す。賃貸・社宅・寮（買う予定なし）＝今の家賃（補助なしの額）／持ち家・購入予定＝維持費（固定資産税＋修繕・管理）。実家・その他は 0（分からないので足さない）
    const willOwn = owner || a.homeWish === 'yes';
    const retireHousingYear = willOwn ? upkeepYear : ((a.housing === '賃貸' || a.housing === '社宅・寮') ? Number(a.housingCost || 0) * 12 : 0);
    const retireHousing = Math.round(retireHousingYear * 25 * retireShare);
    // 65歳より先も働く人（「70歳まで」）：65〜69歳の手取りを、老後に必要な額から引く
    let workAfter65 = 0; for (let y = 65; y < workLate; y++) workAfter65 += incomeAt(y) * NET;
    workAfter65 = Math.round(workAfter65);
    const retireNeed = Math.max(0, Math.round(retireShortMonthly * 12 * 25 + D.careCost + loanAfter65 + retireHousing + after65Big) - workAfter65);
    const gap = at65 - retireNeed;
    const verdict = gap >= 300 ? 'ok' : gap >= -300 ? 'tight' : 'short';
    const bigHH = marryHH + birthHH + eduTotalHH + homeUpHH + carBuyYears.length * carPrice + Math.round(tripHHPaid) + Math.round(hobbyYear * yearsTo65);

    const nightFrom = Math.max(nightStop, age);   // 夜勤をやめる年（回答の年齢をもう過ぎていれば今年）
    const nightLossYear = (alreadyDayOnly || nightFrom >= workStop) ? 0 : nightLossAt(nightFrom);   // やめた年に減る年収（額面・万円）
    return { nightAnnual: Math.round(nightAnnual * 10) / 10, nightsN, nightUnit, night3, nightBasis: nightsAns != null ? 'answer' : 'avg', nightFrom, nightLossYear: Math.round(nightLossYear * 10) / 10, nightLossNetYear: Math.round(nightLossYear * NET * 10) / 10, nightLossNetMonth: Math.round(nightLossYear * NET / 12 * 10) / 10, ownerLoan, loanEndAge, ownLoanYear, loanAfter65, retireHousing, retireHousingYear, upkeepYear: (owner ? upkeepYear : 0), undecided, savingYear: savingNow, jobChange: jobMoves, jobYear, jobAssumed: jobAssumed && jobMoves, severancePre, severancePreNet, severancePreTax, tenurePre, sevMonthsPre, monthlyPayPre: Math.round(monthlyPayPre * 10) / 10, sevSys, sevSysFinal, loanRate, loanTerm, homeLoanEnd, loanAfter65Own, loanAfter65New, eduAfter65, onceAfter65, after65Big, debtAll, debtInLiving, severanceTax, severanceNet, sevMonths, monthlyPay60: Math.round(monthlyPay60 * 10) / 10, sevDeduct, yearsNow, stopAge, workStop, workLate, workAfter65, pensionYears, fullTime, leaked, keepRate, pensionFull, pensionLevel, livingArea: livingArea ? livingArea.name : null, livingStat: Math.round(livStatYear / 12 * 10) / 10, shareAuto, age, yearsTo65, kids, kNew, couple, shareVal, shareLabel, marryYear, marry, birth, homeUp, oneTime, eduTotalHH, eduPaid, carPaid, tripPaid, hobbyPaid, loanPaid, livingPaid, livingRate, livingNow: living, rentNetYear, incomeNow, netIn, rentIn, incomeLost, now, savedByYear, severance, tenure, debt, totalIn, totalOut, bigPersonal, bigHH, at65raw, at65, investPaid, investValue, pension, spousePension, spouseBasis, spouseIncome: Math.round(spouseIncome), retireShortMonthly, living: livingRetire, retireShare, retireNeed, gap, verdict, nightStop, homeYear, childStart, carBuyYears, downPay, loanYearHH, rows };
  }

  window.LP_CALC = { calc, ageFrom, kidsNew, kidsNow, isCouple, statAt, areaFromAddress, undecidedItems };
})();
