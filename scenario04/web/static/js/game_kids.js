/* 兒童版太空小遊戲 /game1～/game4（12 歲可自行操作；介面四語：繁中、English、日本語、Bahasa Melayu）
 * 每頁只有一個遊戲：大按鈕選情境 → 一個大按鈕執行 → 一句白話結果。
 * 不另寫計算：設定「大人模式」裡原本的面板欄位、按原本的執行鈕（或呼叫 COLLIDE_CORE／MEGA_CORE），
 * 所以數字與完整版（線上 /game、單機 /games）相同。線上版由 game_core.js、Rust 單機版由 game_kids_core.js 在遊戲程式載入後載入
 * （window.GAME_ONLY 指定遊戲）。線上版與單機版共用同一份檔案：以 Rust 單機版 web/ext/game_kids.js 為準，
 * scenario-advanced01 的 tools/sync_debris.py 複製到 scenario04/web/static/js/。
 * 語言切換：game_core.js 呼叫 window.KID_RELANG(lang)；選項、結果、紀錄都以新語言重畫。 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var ONLY = window.GAME_ONLY, host = $("kid");
  var LANG = window.SDG_LANG || "zh";
  var fmt = function (x, d) { return Number(x).toLocaleString("en-US", { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // ── 四語字串 ───────────────────────────────────────────────────────
  // 每個 key 依序為 [繁中, English, 日本語, Bahasa Melayu]；{n} 等為代入值
  var LI = { zh: 0, en: 1, ja: 2, ms: 3 };
  var S = {
    pageTitle: ["太空小遊戲", "Space Mini-Games", "宇宙ミニゲーム", "Permainan Angkasa Mini"],
    home: ["大人完整版 →", "Full version →", "大人向けフル版 →", "Versi penuh →"],
    homeTip: ["完整版：所有參數都可以調整", "Full version: every setting can be changed", "フル版：すべての設定を変えられます", "Versi penuh: semua tetapan boleh diubah"],
    adult: ["🔧 大人模式（全部參數）", "🔧 Grown-up mode (all settings)", "🔧 大人モード（全設定）", "🔧 Mod dewasa (semua tetapan)"],
    note: ["計算和大人完整版（{u}）相同；數字是模擬，用來比較「如果這樣會怎樣」，不是預測。線上版同時只算一個，人多時請等一下再按。",
      "Same calculations as the full version ({u}). The numbers are a simulation for comparing “what if…”, not a forecast. The site runs one calculation at a time, so wait a moment if it is busy.",
      "計算はフル版（{u}）と同じです。数字は「もし〜だったら」を比べるためのシミュレーションで、予測ではありません。オンライン版は一度に一つだけ計算するので、混んでいるときは少し待ってください。",
      "Pengiraan sama seperti versi penuh ({u}). Nombor ini simulasi untuk membandingkan “bagaimana jika…”, bukan ramalan. Laman ini mengira satu demi satu, jadi tunggu sebentar jika sibuk."],
    pick: ["選好之後，按上面的大按鈕！", "Make your choices, then press the big button above!", "選んだら、上の大きなボタンを押してね！", "Buat pilihan, kemudian tekan butang besar di atas!"],
    log: ["📒 我的紀錄（比比看）", "📒 My results (compare them!)", "📒 わたしの記録（くらべてみよう）", "📒 Rekod saya (bandingkan!)"],
    busy: ["現在有別人也在玩，等 10 秒再按一次就好 🙏", "Someone else is playing right now. Wait 10 seconds and press again 🙏",
      "いまほかの人も遊んでいます。10 秒待ってもう一度押してね 🙏", "Ada orang lain sedang bermain. Tunggu 10 saat dan tekan sekali lagi 🙏"],
    err: ["出了一點問題：{e}。等一下再試試看。", "Something went wrong: {e}. Please try again in a moment.", "うまくいきませんでした：{e}。少ししてからもう一度試してね。", "Ada masalah: {e}. Cuba lagi sebentar nanti."],
    g1: ["天文觀測夢魘", "Astronomer's Nightmare", "天体観測の悪夢", "Mimpi Ngeri Ahli Astronomi"],
    g2: ["衛星相撞", "Satellite Crash", "衛星の衝突", "Satelit Berlanggar"],
    g3: ["碎片連鎖", "Debris Chain Reaction", "デブリの連鎖", "Rantaian Serpihan"],
    g4: ["百萬顆衛星的未來", "A Million Satellites", "100 万機の衛星の未来", "Masa Depan Sejuta Satelit"],
    q1: ["衛星越來越多，望遠鏡拍到的星空會變怎樣？", "More and more satellites — what will a telescope's photo of the stars look like?",
      "衛星がどんどん増えたら、望遠鏡で撮る星空はどうなる？", "Satelit semakin banyak — bagaimana rupa gambar bintang dari teleskop?"],
    q2: ["兩顆衛星撞在一起，碎片會飛去哪裡？", "Two satellites crash — where does the debris go?", "2 機の衛星がぶつかったら、かけらはどこへ飛ぶ？", "Dua satelit berlanggar — ke mana serpihannya terbang?"],
    q3: ["一顆衛星爆炸，會不會引發一連串碰撞？", "A satellite explodes — will it set off a chain of crashes?", "衛星が爆発したら、次々に衝突が起きる？", "Sebuah satelit meletup — adakah ia mencetuskan rantaian perlanggaran?"],
    q4: ["天上有 100 萬顆衛星，50 年後太空還安全嗎？", "With 1 million satellites up there, will space still be safe in 50 years?",
      "空に 100 万機の衛星があったら、50 年後の宇宙は安全？", "Dengan sejuta satelit di angkasa, adakah angkasa masih selamat 50 tahun lagi?"],

    // game1 天文觀測夢魘
    a1: ["選一個地方", "Pick a place", "場所をえらぼう", "Pilih tempat"],
    aSite: [["鹿林天文台", "Lulin Observatory", "鹿林天文台", "Balai Cerap Lulin"], ["合歡山", "Hehuan Mountain", "合歓山", "Gunung Hehuan"], ["台北市區", "Taipei city", "台北の街なか", "Bandar Taipei"]],
    aSiteS: [["玉山旁 2,862 m", "2,862 m, near Yushan", "玉山のそば 2,862 m", "2,862 m, dekat Yushan"], ["暗空公園", "Dark-sky park", "星空保護区", "Taman langit gelap"], ["光害很多", "Lots of light pollution", "光害が多い", "Banyak pencemaran cahaya"]],
    a2: ["選一台望遠鏡", "Pick a telescope", "望遠鏡をえらぼう", "Pilih teleskop"],
    aTel: [["業餘望遠鏡", "Backyard telescope", "アマチュア望遠鏡", "Teleskop amatur"], ["鹿林一米", "Lulin 1-metre", "鹿林 1 m 望遠鏡", "Lulin 1 meter"], ["巨型巡天", "Giant survey telescope", "巨大サーベイ望遠鏡", "Teleskop tinjauan gergasi"]],
    aTelS: [["20 公分・看 1°", "20 cm · sees 1°", "20 cm・視野 1°", "20 cm · lihat 1°"], ["台灣最大・曝光 5 分鐘", "Taiwan's largest · 5-min exposure", "台湾最大・露出 5 分", "Terbesar di Taiwan · dedahan 5 min"], ["8.4 公尺・看 3.5°", "8.4 m · sees 3.5°", "8.4 m・視野 3.5°", "8.4 m · lihat 3.5°"]],
    a3: ["天上有多少衛星？", "How many satellites are up there?", "空に衛星はいくつ？", "Berapa banyak satelit di angkasa?"],
    aSky: [["現在", "Today", "いま", "Hari ini"], ["10 萬顆", "100,000", "10 万機", "100,000"], ["100 萬顆", "1,000,000", "100 万機", "1,000,000"]],
    aSkyS: [["約 1.7 萬顆", "about 17,000", "約 1 万 7 千機", "kira-kira 17,000"], ["未來幾年", "in a few years", "数年後", "beberapa tahun lagi"], ["已獲准的計畫", "an approved plan", "認可された計画", "rancangan yang diluluskan"]],
    aGo: ["📸 拍一張！", "📸 Take a photo!", "📸 1 枚撮ろう！", "📸 Ambil gambar!"],
    aGo2: ["📸 再拍一張！", "📸 Take another!", "📸 もう 1 枚！", "📸 Ambil lagi!"],
    aBusy: ["📸 拍照中…", "📸 Taking the photo…", "📸 撮影中…", "📸 Sedang mengambil gambar…"],
    aBusyM: ["（100 萬顆要算約 20 秒）", " (1 million takes about 20 s)", "（100 万機は約 20 秒）", " (sejuta ambil kira-kira 20 saat)"],
    aWait: ["望遠鏡正在曝光… ⏳", "The telescope is taking the picture… ⏳", "望遠鏡で露出中… ⏳", "Teleskop sedang mengambil gambar… ⏳"],
    aUnit: [" 條光跡", " streak(s)", " 本の光跡", " jalur"],
    aSay0: ["好乾淨！這張沒有被衛星劃到 🎉", "So clean! No satellite crossed this photo 🎉", "きれい！この写真には衛星が写っていません 🎉", "Bersih! Tiada satelit melintasi gambar ini 🎉"],
    aSay1: ["有 {n} 條白線，大部分星星還看得到。", "{n} white line(s) — you can still see most of the stars.", "白い線が {n} 本。星はまだほとんど見えます。", "{n} garis putih — kebanyakan bintang masih kelihatan."],
    aSay2: ["白線變多了，天文學家要花很多時間清理照片 😟", "More white lines — astronomers must spend a long time cleaning the photo 😟",
      "白い線が増えました。天文学者は写真の掃除に時間がかかります 😟", "Lebih banyak garis putih — ahli astronomi perlu masa lama untuk membersihkan gambar 😟"],
    aSay3: ["滿滿都是白線！很多星星被擋住了 😱", "White lines everywhere! Lots of stars are covered up 😱", "白い線だらけ！たくさんの星がかくれてしまいました 😱", "Garis putih di mana-mana! Banyak bintang terlindung 😱"],
    aTip: ["白線就是衛星被太陽照亮、飛過鏡頭留下的痕跡。點照片可以放大；換一台望遠鏡或改成 100 萬顆，再拍一張比比看。",
      "Each white line is a satellite lit by the Sun flying past the lens. Click the photo to enlarge it. Try another telescope or 1 million satellites and compare!",
      "白い線は、太陽に照らされた衛星がレンズの前を通ったあとです。写真をクリックすると大きくなります。望遠鏡を変えたり 100 万機にしたりして、くらべてみよう。",
      "Setiap garis putih ialah satelit yang disinari Matahari melintasi kanta. Klik gambar untuk besarkan. Cuba teleskop lain atau sejuta satelit dan bandingkan!"],

    // game2 衛星相撞
    c1: ["誰撞誰？", "Who crashes into whom?", "なにとなにがぶつかる？", "Siapa berlanggar dengan siapa?"],
    cWho: [["兩顆大衛星", "Two big satellites", "大きな衛星 2 機", "Dua satelit besar"], ["小碎片撞衛星", "Small debris hits a satellite", "小さなかけらが衛星に", "Serpihan kecil langgar satelit"], ["真實事件", "A real event", "本当にあった事故", "Kejadian sebenar"]],
    cWhoS: [["各 1 噸・550 km", "1 tonne each · 550 km", "各 1 トン・550 km", "1 tan setiap satu · 550 km"], ["1 公斤撞 1 噸", "1 kg hits 1 tonne", "1 kg が 1 トンに", "1 kg langgar 1 tan"], ["2009 年衛星相撞", "the 2009 satellite crash", "2009 年の衛星衝突", "perlanggaran satelit 2009"]],
    c2: ["怎麼撞？", "How do they crash?", "どうぶつかる？", "Bagaimana ia berlanggar?"],
    cAng: [["擦身而過", "Glancing blow", "かすめる", "Bergesel"], ["從側面撞", "Side hit", "横からぶつかる", "Langgar dari sisi"], ["正面對撞", "Head-on", "正面衝突", "Bertembung depan"]],
    cAngS: [["夾角 10°", "angle 10°", "角度 10°", "sudut 10°"], ["夾角 90°", "angle 90°", "角度 90°", "sudut 90°"], ["夾角 180°", "angle 180°", "角度 180°", "sudut 180°"]],
    cGo: ["💥 撞下去！", "💥 Crash!", "💥 ぶつけよう！", "💥 Langgar!"],
    cGo2: ["💥 換個方式再撞！", "💥 Try another crash!", "💥 別のぶつけ方で！", "💥 Cuba perlanggaran lain!"],
    cView: ["👀 看碎片散開（右邊 3D 地球）", "👀 Watch the debris spread (3D globe)", "👀 かけらが広がる様子（右の 3D 地球）", "👀 Lihat serpihan tersebar (glob 3D)"],
    cT: [["10 分鐘後", "after 10 min", "10 分後", "selepas 10 min"], ["1 天後", "after 1 day", "1 日後", "selepas 1 hari"], ["1 年後", "after 1 year", "1 年後", "selepas 1 tahun"]],
    cUnit: [" 塊碎片", " piece(s) of debris", " 個のかけら", " serpihan"],
    cCat: ["兩顆都碎掉了！", "Both satellites smashed to pieces!", "2 機ともこなごなに！", "Kedua-dua satelit hancur!"],
    cPart: ["大衛星只被打掉一小塊，但還是噴出碎片。", "The big satellite only lost a small piece, but debris still flew out.", "大きな衛星は一部が欠けただけですが、かけらは飛び散りました。", "Satelit besar cuma hilang sedikit, tetapi serpihan tetap tercampak."],
    cV: ["相對速度 km/s<br>（約子彈的 {n} 倍）", "crash speed km/s<br>(about {n}× a bullet)", "相対速度 km/s<br>（弾丸の約 {n} 倍）", "kelajuan km/s<br>(kira-kira {n}× peluru)"],
    cDown: ["1 年內掉回大氣燒掉", "burn up in the air within 1 year", "1 年以内に大気で燃えつきる", "terbakar di atmosfera dalam 1 tahun"],
    cStay: ["25 年後還在天上", "still in space after 25 years", "25 年後もまだ宇宙に", "masih di angkasa selepas 25 tahun"],
    cTip: ["只算 10 公分以上、能被雷達追蹤的碎片。碎片越高、越慢掉下來，就越久會威脅其他衛星。按下面的按鈕看碎片怎麼散開。",
      "Only pieces bigger than 10 cm (big enough for radar to track) are counted. The higher the debris, the slower it falls and the longer it threatens other satellites. Use the buttons below to watch it spread.",
      "レーダーで追える 10 cm 以上のかけらだけを数えています。高いところのかけらほどゆっくり落ちるので、長いあいだほかの衛星をおびやかします。下のボタンで広がり方を見てみよう。",
      "Hanya serpihan lebih 10 cm (cukup besar untuk dijejak radar) dikira. Lebih tinggi serpihan, lebih perlahan ia jatuh dan lebih lama ia mengancam satelit lain. Tekan butang di bawah untuk lihat ia tersebar."],

    // game3 碎片連鎖
    d1: ["選一顆衛星", "Pick a satellite", "衛星をえらぼう", "Pilih satelit"],
    dSat: [["Envisat 大衛星", "Envisat (big satellite)", "大型衛星 Envisat", "Envisat (satelit besar)"], ["2007 飛彈打衛星", "2007 missile test", "2007 年のミサイル実験", "Ujian peluru berpandu 2007"], ["2021 飛彈打衛星", "2021 missile test", "2021 年のミサイル実験", "Ujian peluru berpandu 2021"]],
    dSatS: [["8 噸・假想電池爆炸", "8 tonnes · imagined battery blast", "8 トン・電池爆発（仮定）", "8 tan · letupan bateri (andaian)"], ["865 km・碎片最多", "865 km · the most debris", "865 km・かけらが最多", "865 km · serpihan paling banyak"], ["480 km・比較低", "480 km · lower orbit", "480 km・低めの軌道", "480 km · orbit lebih rendah"]],
    d2: ["要怎麼看？", "How do you want to watch?", "どう見る？", "Bagaimana mahu lihat?"],
    dMode: [["真實世界", "Real world", "現実のまま", "Dunia sebenar"], ["放大 1,000 倍", "Zoom ×1,000", "1,000 倍に拡大", "Besarkan ×1,000"]],
    dModeS: [["碰撞機率照真的算", "real crash chances", "衝突確率は本物どおり", "peluang perlanggaran sebenar"], ["看得到連鎖反應", "so you can see a chain reaction", "連鎖反応が見える", "supaya tindak balas berantai kelihatan"]],
    dGo: ["💣 引爆！（看 10 年）", "💣 Explode! (watch 10 years)", "💣 爆発！（10 年分）", "💣 Letupkan! (10 tahun)"],
    dGo2: ["💣 換一顆再引爆！", "💣 Try another!", "💣 別の衛星で！", "💣 Cuba satelit lain!"],
    dBusy: ["💣 計算中…（約 10–60 秒）", "💣 Calculating… (10–60 s)", "💣 計算中…（約 10〜60 秒）", "💣 Mengira… (10–60 saat)"],
    dWait: ["正在模擬 10 年內碎片怎麼繞地球、會不會撞到別的東西… ⏳", "Simulating 10 years of debris circling Earth and whether it hits anything… ⏳",
      "かけらが 10 年間どう地球をまわり、ほかの物にぶつかるかを計算中… ⏳", "Mensimulasikan 10 tahun serpihan mengelilingi Bumi dan sama ada ia melanggar apa-apa… ⏳"],
    dSayC: ["碎片撞到別的衛星或碎片，又產生更多碎片——這就是「連鎖反應」！", "The debris hit other satellites or debris and made even more debris — that's a chain reaction!",
      "かけらがほかの衛星やかけらにぶつかり、さらにかけらが増えました。これが「連鎖反応」です！", "Serpihan melanggar satelit atau serpihan lain dan menghasilkan lebih banyak serpihan — itulah tindak balas berantai!"],
    dSayR: ["這 10 年沒有發生連鎖碰撞，但碎片會在天上待很久，其他衛星要一直閃躲。", "No chain of crashes in 10 years, but the debris stays up for a long time and other satellites must keep dodging it.",
      "この 10 年は連鎖衝突は起きませんでしたが、かけらは長く宇宙に残り、ほかの衛星はよけ続けなければなりません。", "Tiada rantaian perlanggaran dalam 10 tahun, tetapi serpihan kekal lama di angkasa dan satelit lain perlu terus mengelak."],
    dSayZ: ["放大 1,000 倍還是沒撞到，這個高度比較快被大氣清掉。", "Even zoomed ×1,000 nothing was hit — at this height the air clears debris faster.",
      "1,000 倍にしてもぶつかりませんでした。この高さでは大気が早くかけらを片づけます。", "Walaupun dibesarkan ×1,000 tiada perlanggaran — pada ketinggian ini udara membersihkan serpihan lebih cepat."],
    dAlive: ["10 年後還在天上", "still in space after 10 years", "10 年後もまだ宇宙に", "masih di angkasa selepas 10 tahun"],
    dCol: ["連鎖碰撞次數", "chain-reaction crashes", "連鎖衝突の回数", "perlanggaran berantai"],
    dGone: ["已經不在天上（燒掉或撞碎）", "gone (burned up or smashed)", "もう宇宙にない（燃えた・くだけた）", "sudah tiada (terbakar atau hancur)"],
    dTipZ: ["「放大 1,000 倍」是把碰撞機率放大，讓連鎖在 10 年內看得到，真實世界要很久才會發生。", "“Zoom ×1,000” makes crashes 1,000 times more likely so a chain reaction shows up within 10 years; in the real world it would take much longer. ",
      "「1,000 倍に拡大」は衝突の確率を大きくして、連鎖が 10 年で見えるようにしたものです。現実ではもっと長い時間がかかります。", "“Besarkan ×1,000” menjadikan perlanggaran 1,000 kali lebih mungkin supaya tindak balas berantai kelihatan dalam 10 tahun; di dunia sebenar ia mengambil masa lebih lama. "],
    dCap: ["碎片太多，模擬算到 {n} 塊就停止增加（上限）。", "So much debris that the simulation stopped adding pieces at its limit of {n}. ", "かけらが多すぎて、{n} 個（上限）で数えるのをやめました。", "Terlalu banyak serpihan — simulasi berhenti menambah pada had {n}. "],
    dTip: ["右邊 3D 地球可以看碎片的位置；拉動下方時間軸可以快轉。", "The 3D globe shows where the debris is; drag the timeline at the bottom to fast-forward.",
      "右の 3D 地球でかけらの位置が見えます。下のタイムラインを動かすと早送りできます。", "Glob 3D menunjukkan kedudukan serpihan; seret garis masa di bawah untuk mempercepat."],

    // game4 百萬顆衛星的未來
    m1: ["你是太空交通警察，選一個規則", "You're the space traffic police — pick a rule", "きみは宇宙の交通警察。ルールをえらぼう", "Anda polis trafik angkasa — pilih peraturan"],
    mRule: [["隨便管", "Relaxed", "ゆるいルール", "Longgar"], ["嚴格管", "Strict", "きびしいルール", "Ketat"], ["超級嚴格", "Super strict", "超きびしいルール", "Sangat ketat"]],
    mRuleS: [["壞了不一定收回", "broken ones may stay up", "こわれても回収しないことも", "yang rosak mungkin kekal"], ["99% 退役要收回", "99% removed when retired", "引退時に 99% 回収", "99% dibawa turun bila bersara"], ["99.9% 收回・只飛低空・清垃圾", "99.9% removed · low orbits only · clean-up", "99.9% 回収・低い軌道だけ・ごみ掃除", "99.9% dibawa turun · orbit rendah · pembersihan"]],
    mGo: ["⏩ 快轉 50 年！", "⏩ Fast-forward 50 years!", "⏩ 50 年早送り！", "⏩ Cepatkan 50 tahun!"],
    mGo2: ["⏩ 換個規則再快轉！", "⏩ Try another rule!", "⏩ 別のルールで早送り！", "⏩ Cuba peraturan lain!"],
    mBusy: ["⏩ 快轉中…", "⏩ Fast-forwarding…", "⏩ 早送り中…", "⏩ Sedang dipercepat…"],
    mSay0: ["規則很有用！50 年後的碎片跟沒有百萬顆衛星時差不多 👍", "The rule works! After 50 years there's about as much debris as without the million satellites 👍",
      "ルールが効いた！50 年後のかけらは、100 万機がないときとほぼ同じです 👍", "Peraturan berkesan! Selepas 50 tahun, serpihan hampir sama seperti tanpa sejuta satelit 👍"],
    mSay1: ["碎片多了 {n} 倍，太空變擠了，但還能用。要非常嚴格才做得到！", "{n}× more debris — space is crowded but still usable. Only very strict rules manage this!",
      "かけらが {n} 倍に。宇宙は混みましたが、まだ使えます。とてもきびしいルールでやっとです！", "Serpihan {n}× lebih banyak — angkasa sesak tetapi masih boleh digunakan. Hanya peraturan sangat ketat berjaya!"],
    mSay2: ["碎片變成 {n} 倍！很多軌道高度變得太危險、不能再用 😱", "{n}× more debris! Many orbit heights become too dangerous to use 😱",
      "かけらが {n} 倍に！たくさんの高さの軌道が危なすぎて使えなくなります 😱", "Serpihan {n}× lebih banyak! Banyak ketinggian orbit jadi terlalu bahaya untuk digunakan 😱"],
    mHead: ["10 公分以上的碎片數量", "Pieces of debris bigger than 10 cm", "10 cm 以上のかけらの数", "Bilangan serpihan lebih 10 cm"],
    mNow: ["現在", "Today", "いま", "Hari ini"],
    mBase: ["50 年後・沒有百萬顆", "In 50 years · no million satellites", "50 年後・100 万機なし", "50 tahun lagi · tanpa sejuta satelit"],
    mWith: ["50 年後・百萬顆「{r}」", "In 50 years · a million, “{r}”", "50 年後・100 万機「{r}」", "50 tahun lagi · sejuta, “{r}”"],
    mColl: ["每年碰撞次數", "crashes per year", "1 年の衝突回数", "perlanggaran setahun"],
    mAm: ["還在工作的衛星", "satellites still working", "動いている衛星", "satelit masih berfungsi"],
    mAb: ["被放棄的高度層", "orbit layers given up", "あきらめた高さの層", "lapisan orbit ditinggalkan"],
    mTip: ["這是統計模型的「如果…會怎樣」，用來比較不同規則，不是預測。換一個規則再快轉，比比看哪個最好。",
      "This is a “what if…” statistical model for comparing rules, not a forecast. Try another rule and see which works best.",
      "これは統計モデルによる「もし〜なら」で、ルールをくらべるためのもので予測ではありません。別のルールでも早送りして、どれがいちばんいいかくらべよう。",
      "Ini model statistik “bagaimana jika…” untuk membandingkan peraturan, bukan ramalan. Cuba peraturan lain dan lihat mana yang terbaik."],
  };
  function T(k, v) {
    var a = S[k], s = a ? (a[LI[LANG]] || a[0]) : k;
    if (v) Object.keys(v).forEach(function (x) { s = s.split("{" + x + "}").join(v[x]); });
    return s;
  }
  function Ti(k, i) { var a = S[k][i]; return a[LI[LANG]] || a[0]; }

  // ── 共用元件（狀態與畫面分開，換語言時整個重畫） ─────────────────────
  var groups = [], resFn = null, logs = [], goKey = null, goBusy = null, after = null;
  function group(title, labelKey, smallKey, items, defIdx, two) {
    var g = { title: title, labelKey: labelKey, smallKey: smallKey, items: items, i: defIdx, two: two };
    groups.push(g);
    return { get: function () { return items[g.i]; }, idx: function () { return g.i; } };
  }
  function render() {
    host.innerHTML = groups.map(function (g, n) {
      return "<div class='step'><b>" + (n + 1) + "</b>" + esc(T(g.title)) + "</div><div class='choices" + (g.two ? " two" : "") + "'>" +
        g.items.map(function (x, i) {
          return "<button type='button' class='ch" + (i === g.i ? " on" : "") + "' data-g='" + n + "' data-i='" + i + "'><span>" + x.icon + "</span>" +
            esc(Ti(g.labelKey, i)) + (g.smallKey ? "<small>" + esc(Ti(g.smallKey, i)) + "</small>" : "") + "</button>";
        }).join("") + "</div>";
    }).join("") +
      "<button type='button' class='big' id='k-go'></button><div class='kres' id='k-res'></div><div id='kid-after'></div><div id='kid-stage'></div><div class='log' id='k-log'></div>";
    host.querySelectorAll(".ch[data-g]").forEach(function (b) {
      b.onclick = function () {
        groups[+b.dataset.g].i = +b.dataset.i;
        b.parentNode.querySelectorAll(".ch").forEach(function (o) { o.classList.toggle("on", o === b); });
      };
    });
    $("k-go").onclick = function () { if (window.KID_GO) window.KID_GO(); };
    paintGo(); paintRes(); paintLog();
    if (after) after();
  }
  function paintGo() { var b = $("k-go"); b.disabled = !!goBusy; b.textContent = goBusy ? goBusy() : T(goKey); }
  function paintRes() { $("k-res").innerHTML = resFn ? resFn() : "<div class='say'>" + esc(T("pick")) + "</div>"; }
  function paintLog() {
    $("k-log").innerHTML = logs.length ? "<div style='color:var(--kid);font-weight:700;border:none'>" + esc(T("log")) + "</div>" +
      logs.map(function (f) { return "<div>" + esc(f()) + "</div>"; }).join("") : "";
  }
  function setRes(f) { resFn = f; paintRes(); }
  function addLog(f) { logs.unshift(f); logs.length = Math.min(logs.length, 8); paintLog(); }
  function busy(f) { goBusy = f; paintGo(); }
  function sayHtml(k, v) { return function () { return "<div class='say'>" + esc(T(k, v)) + "</div>"; }; }
  function errRes(t) {
    return /429|忙|busy/i.test(t) ? sayHtml("busy") : function () { return "<div class='say'>" + esc(T("err", { e: t })) + "</div>"; };
  }
  function card(v, k, kv) { return "<div class='card'><b>" + v + "</b><i>" + T(k, kv) + "</i></div>"; }
  // 等原本面板的按鈕計算完（按鈕恢復可按）
  function waitBtn(btn, maxMs) {
    return new Promise(function (ok) {
      var t0 = Date.now();
      (function w() { if (!btn.disabled || Date.now() - t0 > maxMs) ok(!btn.disabled); else setTimeout(w, 300); })();
    });
  }

  // ── game1 天文觀測夢魘 ─────────────────────────────────────────────
  function astro() {
    var site = group("a1", "aSite", "aSiteS", [{ v: "23.4686,120.8736,2.862,21.5", icon: "⛰️" }, { v: "24.1444,121.2722,3.0,21.6", icon: "🌌" }, { v: "25.03,121.56,0.01,18.5", icon: "🏙️" }], 0);
    var tel = group("a2", "aTel", "aTelS", [{ v: "1.0,0.2", exp: "30", icon: "🔭" }, { v: "0.233,1.0", exp: "300", icon: "🏛️" }, { v: "3.5,6.4", exp: "30", icon: "🛸" }], 1);
    var sky = group("a3", "aSky", "aSkyS", [{ v: "now", icon: "🛰️" }, { v: "mega", icon: "🛰️🛰️" }, { v: "million", icon: "🛰️🛰️🛰️" }], 0);
    goKey = "aGo";
    var img = $("s-img");
    after = function () { $("kid-stage").appendChild(img); };   // 原本面板的 CCD 畫布搬到這裡（程式以 id 找它，照常運作）
    window.KID_GO = function () {
      var s = site.get(), t = tel.get(), k = sky.get(), si = site.idx(), ti = tel.idx(), ki = sky.idx();
      $("s-site").value = s.v; $("s-tel").value = t.v; $("s-exp").value = t.exp; $("s-scen").value = k.v;
      $("s-target").value = "altaz"; $("s-az").value = 250; $("s-alt").value = 35;
      $("s-dusk").click();                     // 時間跳到今晚天剛黑（太陽 −13°）
      busy(function () { return T("aBusy") + (k.v === "million" ? T("aBusyM") : ""); });
      setRes(sayHtml("aWait"));
      $("s-run").click();
      waitBtn($("s-run"), 120000).then(function () {
        goKey = "aGo2"; busy(null);
        var m = $("s-res").innerHTML.match(/(\d+) 條光跡/);
        if (!m) { setRes(errRes($("s-res").textContent)); return; }
        var n = +m[1];
        setRes(function () {
          var say = n === 0 ? T("aSay0") : n <= 3 ? T("aSay1", { n: n }) : n <= 20 ? T("aSay2") : T("aSay3");
          return "<div class='num'>" + n + "<small>" + esc(T("aUnit")) + "</small></div><div class='say'>" + esc(say) + "</div><div class='tip'>" + esc(T("aTip")) + "</div>";
        });
        addLog(function () { return "📍" + Ti("aSite", si) + "・🔭" + Ti("aTel", ti) + "・" + Ti("aSky", ki) + " → " + n + T("aUnit"); });
      });
    };
  }

  // ── game2 衛星相撞 ─────────────────────────────────────────────────
  function collide() {
    var who = group("c1", "cWho", "cWhoS", [{ v: "leo550", icon: "🛰️💥🛰️" }, { v: "small", icon: "🪨💥🛰️" }, { v: "iridium", icon: "📜" }], 0);
    var ang = group("c2", "cAng", "cAngS", [{ v: 10, icon: "↗️↗️" }, { v: 90, icon: "➡️⬆️" }, { v: 180, icon: "➡️⬅️" }], 2);
    goKey = "cGo";
    after = function () {
      $("kid-after").innerHTML = "<div class='step' style='margin-top:12px'>" + esc(T("cView")) + "</div><div class='choices'>" +
        ["600", "86400", "31557600"].map(function (x, i) { return "<button type='button' class='ch' data-kt='" + x + "'>" + esc(Ti("cT", i)) + "</button>"; }).join("") + "</div>";
      $("kid-after").querySelectorAll("[data-kt]").forEach(function (b) {
        b.onclick = function () { var o = document.querySelector("[data-clt='" + b.dataset.kt + "']"); if (o) o.click(); };
      });
    };
    window.KID_GO = function () {
      var w = who.get(), a = ang.get(), wi = who.idx(), ai = ang.idx();
      $("cl-preset").value = w.v; $("cl-preset").onchange();
      $("cl-ang").value = String(a.v); $("cl-ns").value = "10";
      $("cl-run").click();
      var p = { h: +$("cl-h").value, incA: +$("cl-i").value, lat: +$("cl-lat").value, mA: +$("cl-ma").value, mB: +$("cl-mb").value,
        lc: +$("cl-lc").value, frame: $("cl-frame").value, seed: +$("cl-seed").value || 7, dvk: Infinity, ejecta: $("cl-ej").value, theta: a.v };
      var r = window.COLLIDE_CORE.simulate(p), st = r.stats;
      var down1 = Math.round(100 * (st.reentry_now + st.life_lt1)), stay25 = Math.round(100 * st.life_gt25);
      setRes(function () {
        return "<div class='num'>" + fmt(r.n_total) + "<small>" + esc(T("cUnit")) + "</small></div><div class='say'>" + esc(T(r.catastrophic ? "cCat" : "cPart")) + "</div>" +
          "<div class='cards'>" + card(fmt(r.vrel, 1), "cV", { n: Math.round(r.vrel / 0.9) }) + card(down1 + "%", "cDown") + card(stay25 + "%", "cStay") + "</div>" +
          "<div class='tip'>" + esc(T("cTip")) + "</div>";
      });
      if (!$("cl-3d").checked) { $("cl-3d").checked = true; $("cl-3d").onchange(); }
      addLog(function () { return Ti("cWho", wi) + "・" + Ti("cAng", ai) + " → " + fmt(r.n_total) + T("cUnit") + "・" + stay25 + "% " + T("cStay"); });
      goKey = "cGo2"; paintGo();
    };
  }

  // ── game3 碎片連鎖 ─────────────────────────────────────────────────
  function debris() {
    var sat = group("d1", "dSat", "dSatS", [{ v: "envisat", icon: "🛰️" }, { v: "fy1c", icon: "🚀" }, { v: "c1408", icon: "🎯" }], 0);
    var mode = group("d2", "dMode", "dModeS", [{ v: "1", icon: "🌍" }, { v: "1000", icon: "🔍" }], 1, true);
    goKey = "dGo";
    var H = window.SDG_DEBRIS || {}, orig = H.onResult, last = null;
    H.onResult = function (d, req) { last = d; if (orig) orig(d, req); };
    window.KID_GO = function () {
      var s = sat.get(), m = mode.get(), si = sat.idx(), mi = mode.idx();
      if ($("d-mission")) $("d-mission").selectedIndex = 0;
      $("d-tpl").value = s.v; $("d-tpl").onchange();
      $("d-acc").value = m.v; $("d-y").value = "10";
      last = null;
      busy(function () { return T("dBusy"); });
      setRes(sayHtml("dWait"));
      $("d-run").click();
      waitBtn($("d-run"), 240000).then(function () {
        goKey = "dGo2"; busy(null);
        if (!last) { setRes(errRes($("status").textContent || $("d-res").textContent)); return; }
        var Sm = last.summary, col = Sm.collisions || 0, gone = Math.max(0, Sm.fragments_total - Sm.alive_end);
        setRes(function () {
          var say = col > 0 ? T("dSayC") : m.v === "1" ? T("dSayR") : T("dSayZ");
          return "<div class='num'>" + fmt(Sm.fragments_total) + "<small>" + esc(T("cUnit")) + "</small></div><div class='say'>" + esc(say) + "</div>" +
            "<div class='cards'>" + card(fmt(Sm.alive_end), "dAlive") + card(fmt(col), "dCol") + card(fmt(gone), "dGone") + "</div>" +
            "<div class='tip'>" + esc((Sm.capped ? T("dCap", { n: fmt(Sm.fragments_total) }) : "") + (m.v === "1" ? "" : T("dTipZ")) + T("dTip")) + "</div>";
        });
        addLog(function () { return Ti("dSat", si) + "・" + Ti("dMode", mi) + " → " + fmt(Sm.fragments_total) + T("cUnit") + "・" + col + " " + T("dCol"); });
      });
    };
  }

  // ── game4 百萬顆衛星的未來 ─────────────────────────────────────────
  // 情境參數與 games_mega.js 的 PRESETS 相同（基準、寬鬆、嚴格、極嚴格）
  var MEGA_P = {
    base: { total: 0, fail: 0.01, pmd: 0.9, avoid: 0.99, adr: 0, cap: 1002, mass: 800, life: 5, launch_cap: 3e5 },
    loose: { total: 1e6, fail: 0.01, pmd: 0.9, avoid: 0.99, adr: 0, cap: 1002, mass: 800, life: 5, launch_cap: 3e5 },
    strict: { total: 1e6, fail: 0.001, pmd: 0.99, avoid: 0.999, adr: 50, cap: 1002, mass: 800, life: 5, launch_cap: 3e5 },
    extreme: { total: 1e6, fail: 0.0005, pmd: 0.999, avoid: 0.9999, adr: 200, cap: 600, mass: 800, life: 5, launch_cap: 3e5 },
  };
  function mega() {
    var rule = group("m1", "mRule", "mRuleS", [{ v: "loose", icon: "😎" }, { v: "strict", icon: "👮" }, { v: "extreme", icon: "🦸" }], 1);
    goKey = "mGo";
    var bg = null;
    window.KID_GO = function () {
      var r = rule.get(), ri = rule.idx();
      busy(function () { return T("mBusy"); });
      (bg ? Promise.resolve(bg) : fetch("/api/games/mega/background").then(function (x) { return x.json(); }))
        .then(function (b) {
          if (b.error) throw new Error(b.error);
          bg = b;
          var d = new Date(), t0 = d.getUTCFullYear() + (d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 31557600000;
          var sim = function (k) { return window.MEGA_CORE.simulate(bg, Object.assign({}, MEGA_P[k], { years: 50, t0: t0 })); };
          var A = sim("base"), B = sim(r.v), a0 = A.series[0], a1 = A.series[A.series.length - 1], b1 = B.series[B.series.length - 1];
          var ratio = b1.F / Math.max(1, a1.F), col = ratio < 1.5 ? "#3fb950" : ratio < 10 ? "#f2a73b" : "#ff7b72";
          var mx = Math.max(a0.F, a1.F, b1.F), w = function (v) { return Math.max(2, Math.sqrt(v / mx) * 100).toFixed(1) + "%"; };
          var bar = function (label, v, c) { return "<div>" + esc(label) + "：<b>" + fmt(v) + "</b></div><div class='bar'><i style='width:" + w(v) + ";background:" + c + "'></i></div>"; };
          setRes(function () {
            var say = ratio < 1.5 ? T("mSay0") : ratio < 10 ? T("mSay1", { n: fmt(ratio, 1) }) : T("mSay2", { n: fmt(ratio, 0) });
            return "<div class='say' style='font-size:19px;font-weight:700'>" + esc(say) + "</div><div style='margin-top:8px;font-size:14px'>" + esc(T("mHead")) + "</div>" +
              bar(T("mNow"), a0.F, "#8b949e") + bar(T("mBase"), a1.F, "#58a6ff") + bar(T("mWith", { r: Ti("mRule", ri) }), b1.F, col) +
              "<div class='cards'>" + card(fmt(b1.coll, b1.coll < 10 ? 1 : 0), "mColl") + card(fmt(b1.Am), "mAm") + card(b1.abandoned || 0, "mAb") + "</div>" +
              "<div class='tip'>" + esc(T("mTip")) + "</div>";
          });
          addLog(function () { return Ti("mRule", ri) + " → " + fmt(b1.F) + "（×" + fmt(ratio, 1) + "）"; });
          // 大人模式的圖表與 3D 殼層也一起畫（只勾基準與所選規則）
          document.querySelectorAll(".mg-sc").forEach(function (c) { c.checked = c.value === "base" || c.value === r.v; });
          $("mg-years").value = "50"; $("mg-3d").checked = true; $("mg-run").click();   // 計算完會自己畫 3D
          goKey = "mGo2"; busy(null);
        })
        .catch(function (e) { busy(null); setRes(errRes(e.message)); });
    };
  }

  // ── 頁面外框文字（標題、導覽、大人模式、說明） ─────────────────────
  function frame() {
    document.documentElement.lang = { zh: "zh-Hant", en: "en", ja: "ja", ms: "ms" }[LANG];
    var n = { astro: 1, collide: 2, debris: 3, mega: 4 }[ONLY];
    document.title = T("g" + n) + " — " + T("pageTitle");
    $("pg-title").textContent = "🚀 " + T("pageTitle");
    document.querySelectorAll("#nav a[data-n]").forEach(function (a) { a.querySelector("span").textContent = T("g" + a.dataset.n); });
    $("quest-text").textContent = T("q" + n);
    $("pg-home").textContent = T("home"); $("pg-home").title = T("homeTip");
    $("adult-sum").textContent = T("adult");
    $("kid-note").textContent = T("note", { u: window.GAME_FULL || "/game" });   // 完整版網址：線上版 /game、Rust 單機版 /games
  }
  window.KID_RELANG = function (l) { LANG = l; frame(); render(); };

  ({ astro: astro, collide: collide, debris: debris, mega: mega }[ONLY] || function () {})();
  frame(); render();
})();
