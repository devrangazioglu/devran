/**
 * App Store metinleri: sitenin desteklediği 8 dil.
 *
 * Sınırlar (Apple): alt başlık 30, anahtar kelimeler 100, promosyon metni
 * 170, açıklama 4000 karakter. `tests/magaza-metinleri.test.ts` bunları
 * denetler. Anahtar kelimeler virgülle ayrılır, boşluk bırakılmaz; ad ve alt
 * başlıktaki kelimeler Apple'ın aramasında zaten sayıldığı için tekrar
 * yazılmaz.
 *
 * Dil kodları App Store Connect'in kodlarıdır (ör. "zh-Hans", "ar-SA").
 * Açıklamalarda kâr vaadi, "al/sat" önerisi ya da sinyal garantisi yoktur;
 * sitedeki tarafsız dil korunur.
 */

const SITE = "https://www.fibonex360.com";

export const DILLER = {
  tr: {
    altBaslik: "Borsa ve kripto teknik analiz",
    promosyon:
      "Yeni: analiz asistanı, 100.000 $ demo işlem ve balina hareketleri. Kripto, BIST, ABD ve 11 dünya borsası için 20+ göstergeyle 360° teknik analiz.",
    anahtarKelimeler:
      "bist,bitcoin,hisse,grafik,rsi,macd,döviz,altın,nasdaq,sinyal,demo,balina,trend,endeks,coin,yatırım",
    aciklama: `Fibonex360, piyasaya 360 derece bakmanızı sağlayan teknik analiz uygulamasıdır. Kripto paralar, Amerikan borsası, Borsa İstanbul, 11 büyük dünya borsası, döviz ve emtia için 20'den fazla teknik göstergeyi tek bir skorda birleştirir ve sonucu herkesin anlayacağı sade bir dille anlatır.

YENİ
• Analiz asistanı: sayfada anlamadığınız terimi ya da sayıyı sorun, sade dille açıklasın
• Demo işlem: 100.000 $ sanal bakiyeyle gerçek fiyatlardan risksiz alım satım, cüzdan ve pozisyonlar
• Balina hareketleri: olağandışı hacmin yönü ve büyük işlemler analize dahil
• Haberler: analiz ettiğiniz varlığın güncel haberleri aynı sayfada
• Kripto Röntgeni: emir defteri, fonlama, açık pozisyon ve uzun/kısa oranı
• Gölge Piyasa: borsa kapalıyken ertesi açılışa dair ipucu
• Gece ve gündüz teması

ANALİZ
• Yükseliş / düşüş / nötr teknik görünüm ve −100…+100 arası tek skor
• 360° Bakış: trend, momentum, yapı, hacim, oynaklık, zaman dilimleri, göreli güç ve temel analiz tek halkada
• "Kısaca" özeti: teknik analiz bilmeyenler için tek paragrafta ne olduğu
• Destek ve direnç seviyeleri, formasyonlar
• RSI, MACD, Bollinger, ADX, Stokastik, OBV, MFI, VWAP ve daha fazlası
• Yakınlaştırılıp kaydırılabilen mum grafiği, 1 dakikadan haftalığa 8 zaman dilimi
• Teknik tarayıcı ve takip listesi

ŞEFFAFLIK
Her gün kaydedilen görünümlerin gerçekte tutup tutmadığı Şeffaflık sayfasında herkese açık yayımlanır. Kayıtlar sonradan değiştirilemez.

PİYASALAR
Kripto (canlı) · ABD hisseleri (canlı) · Borsa İstanbul · Almanya · İngiltere · Fransa · Japonya · Çin · Hong Kong · Hindistan · Kanada · Güney Kore · Tayvan · Suudi Arabistan · Döviz (canlı) · Altın, gümüş, petrol ve diğer emtialar

ÜCRETSİZ BAŞLAYIN
Yeni üyelere 30 analiz kredisi hediye, kart gerekmez. Ücretsiz planda ayrıca her ay 10 analiz.

GİZLİLİK
Borsa hesabınıza bağlanmayız, emir göndermeyiz, verinizi satmayız. Hesabınızı uygulamanın içinden tek dokunuşla silebilirsiniz.

ÖNEMLİ
Fibonex360 bir teknik analiz aracıdır; burada yer alan bilgi, yorum ve görünümler yatırım danışmanlığı kapsamında değildir. Analizler geçmiş fiyatlardan otomatik hesaplanır, herkese aynı gösterilir ve kâr garantisi vermez. Bazı borsaların fiyatları borsa kuralı gereği 15–20 dakika gecikmelidir.

Kullanım koşulları: ${SITE}/kosullar
Gizlilik: ${SITE}/gizlilik`,
  },

  "en-US": {
    altBaslik: "Stock & crypto chart analysis",
    promosyon:
      "New: analysis assistant, $100,000 demo trading and whale activity. 360° technical analysis with 20+ indicators for crypto, US stocks and 12 world exchanges.",
    anahtarKelimeler:
      "technical,bitcoin,trading,rsi,macd,forex,gold,nasdaq,indicator,trend,whale,signals,btc,paper,invest",
    aciklama: `Fibonex360 gives you a 360° view of the market. It combines 20+ technical indicators into a single score for crypto, US stocks, Borsa Istanbul, 11 major world exchanges, FX and commodities, and explains the result in plain language.

NEW
• Analysis assistant: ask about any term or number on the page and get a plain-language answer
• Demo trading: trade at real prices with a $100,000 virtual balance, with wallet and positions
• Whale activity: the direction of unusual volume and large trades feeds the analysis
• News: the latest headlines for the asset you are analysing, on the same page
• Crypto X-Ray: order book, funding, open interest and long/short ratio
• Shadow Market: a hint for the next open while the exchange is closed
• Dark and light themes

ANALYSIS
• Bullish / bearish / neutral technical outlook and a single −100…+100 score
• 360° View: trend, momentum, structure, volume, volatility, timeframes, relative strength and fundamentals in one ring
• Plain-language summary for people new to technical analysis
• Support and resistance levels, chart patterns
• RSI, MACD, Bollinger Bands, ADX, Stochastic, OBV, MFI, VWAP and more
• Zoomable, scrollable candlestick chart with 8 timeframes from 1 minute to weekly
• Technical scanner and watchlist

TRANSPARENCY
Whether the outlooks recorded every day actually played out is published openly on the Transparency page. Records cannot be changed afterwards.

START FREE
New members get 30 free analysis credits, no card required, plus 10 analyses every month on the free plan.

PRIVACY
We never connect to your brokerage account, never place orders and never sell your data. Delete your account from inside the app at any time.

IMPORTANT
Fibonex360 is a technical analysis tool, not investment advice. Analyses are calculated automatically from past prices, are identical for every user and do not guarantee profit. Some exchanges are delayed by 15–20 minutes under exchange rules.

Terms: ${SITE}/kosullar
Privacy: ${SITE}/gizlilik`,
  },

  "de-DE": {
    altBaslik: "Aktien- & Krypto-Chartanalyse",
    promosyon:
      "Neu: Analyse-Assistent, Demo-Handel mit 100.000 $ und Wal-Bewegungen. 360°-Chartanalyse mit über 20 Indikatoren für Krypto, US-Aktien und Weltbörsen.",
    anahtarKelimeler:
      "technische,börse,bitcoin,indikator,rsi,macd,devisen,gold,dax,nasdaq,trend,demo,signale,trading,wale",
    aciklama: `Fibonex360 bietet Ihnen einen 360°-Blick auf den Markt. Die App fasst über 20 technische Indikatoren für Kryptowährungen, US-Aktien, die Börse Istanbul, 11 große Weltbörsen, Devisen und Rohstoffe zu einem einzigen Score zusammen und erklärt das Ergebnis in einfacher Sprache.

NEU
• Analyse-Assistent: Fragen Sie nach jedem Begriff oder Wert auf der Seite und erhalten Sie eine verständliche Antwort
• Demo-Handel: mit 100.000 $ virtuellem Guthaben zu echten Kursen handeln, mit Depot und Positionen
• Wal-Bewegungen: die Richtung ungewöhnlich hoher Umsätze und große Trades fließen in die Analyse ein
• Nachrichten: aktuelle Meldungen zum analysierten Wert auf derselben Seite
• Krypto-Röntgen: Orderbuch, Funding, Open Interest und Long/Short-Verhältnis
• Schattenmarkt: ein Hinweis auf die nächste Eröffnung, während die Börse geschlossen ist
• Dunkles und helles Design

ANALYSE
• Technischer Ausblick steigend / fallend / neutral und ein Score von −100 bis +100
• 360°-Ansicht: Trend, Momentum, Struktur, Volumen, Volatilität, Zeiteinheiten, relative Stärke und Fundamentaldaten in einem Ring
• Kurzfassung in einfacher Sprache für Einsteiger
• Unterstützungen und Widerstände, Chartmuster
• RSI, MACD, Bollinger-Bänder, ADX, Stochastik, OBV, MFI, VWAP und mehr
• Zoombarer Kerzenchart mit 8 Zeiteinheiten von 1 Minute bis wöchentlich
• Technischer Scanner und Beobachtungsliste

TRANSPARENZ
Ob die täglich gespeicherten Ausblicke eingetroffen sind, wird auf der Transparenz-Seite öffentlich gezeigt. Einträge können nachträglich nicht geändert werden.

KOSTENLOS STARTEN
Neue Mitglieder erhalten 30 kostenlose Analyse-Credits ohne Karte, dazu 10 Analysen pro Monat im kostenlosen Tarif.

DATENSCHUTZ
Wir verbinden uns nie mit Ihrem Depot, geben keine Orders auf und verkaufen keine Daten. Ihr Konto können Sie jederzeit in der App löschen.

WICHTIG
Fibonex360 ist ein Werkzeug für technische Analyse und keine Anlageberatung. Die Analysen werden automatisch aus vergangenen Kursen berechnet, sind für alle Nutzer gleich und garantieren keinen Gewinn. Einige Börsen sind regelbedingt um 15–20 Minuten verzögert.

Bedingungen: ${SITE}/kosullar
Datenschutz: ${SITE}/gizlilik`,
  },

  "es-ES": {
    altBaslik: "Análisis de bolsa y cripto",
    promosyon:
      "Nuevo: asistente de análisis, trading demo con 100.000 $ y movimientos de ballenas. Análisis técnico 360° con más de 20 indicadores para cripto y bolsas.",
    anahtarKelimeler:
      "técnico,bitcoin,acciones,gráfico,rsi,macd,forex,oro,nasdaq,indicador,tendencia,demo,ballenas,señales",
    aciklama: `Fibonex360 te ofrece una visión de 360° del mercado. Combina más de 20 indicadores técnicos en una sola puntuación para criptomonedas, acciones de EE. UU., la Bolsa de Estambul, 11 grandes bolsas mundiales, divisas y materias primas, y explica el resultado con un lenguaje sencillo.

NOVEDADES
• Asistente de análisis: pregunta por cualquier término o cifra de la página y recibe una respuesta clara
• Trading demo: opera a precios reales con un saldo virtual de 100.000 $, con cartera y posiciones
• Movimientos de ballenas: la dirección del volumen inusual y las grandes operaciones entran en el análisis
• Noticias: los últimos titulares del activo que analizas, en la misma página
• Rayos X cripto: libro de órdenes, financiación, interés abierto y ratio largos/cortos
• Mercado en la sombra: una pista sobre la próxima apertura mientras la bolsa está cerrada
• Tema oscuro y claro

ANÁLISIS
• Perspectiva técnica alcista / bajista / neutral y una puntuación de −100 a +100
• Vista 360°: tendencia, momento, estructura, volumen, volatilidad, temporalidades, fuerza relativa y fundamentales en un solo anillo
• Resumen sencillo para quien empieza en el análisis técnico
• Niveles de soporte y resistencia, patrones gráficos
• RSI, MACD, Bandas de Bollinger, ADX, Estocástico, OBV, MFI, VWAP y más
• Gráfico de velas con zoom y 8 temporalidades, de 1 minuto a semanal
• Escáner técnico y lista de seguimiento

TRANSPARENCIA
Si las perspectivas registradas cada día se cumplieron o no se publica abiertamente en la página de Transparencia. Los registros no se pueden modificar después.

EMPIEZA GRATIS
Los nuevos miembros reciben 30 créditos de análisis gratis, sin tarjeta, y 10 análisis al mes en el plan gratuito.

PRIVACIDAD
Nunca nos conectamos a tu cuenta de bróker, no enviamos órdenes ni vendemos tus datos. Puedes eliminar tu cuenta desde la app cuando quieras.

IMPORTANTE
Fibonex360 es una herramienta de análisis técnico, no asesoramiento de inversión. Los análisis se calculan automáticamente a partir de precios pasados, son iguales para todos los usuarios y no garantizan beneficios. Algunas bolsas tienen un retraso de 15–20 minutos por sus normas.

Condiciones: ${SITE}/kosullar
Privacidad: ${SITE}/gizlilik`,
  },

  "fr-FR": {
    altBaslik: "Analyse bourse et crypto",
    promosyon:
      "Nouveau : assistant d'analyse, trading démo avec 100 000 $ et mouvements des baleines. Analyse technique 360° avec plus de 20 indicateurs pour crypto et bourses.",
    anahtarKelimeler:
      "technique,bitcoin,actions,graphique,rsi,macd,forex,or,nasdaq,indicateur,tendance,démo,baleines",
    aciklama: `Fibonex360 vous offre une vue à 360° du marché. L'application combine plus de 20 indicateurs techniques en un seul score pour les cryptomonnaies, les actions américaines, la Bourse d'Istanbul, 11 grandes places mondiales, les devises et les matières premières, et explique le résultat en langage simple.

NOUVEAUTÉS
• Assistant d'analyse : posez une question sur n'importe quel terme ou chiffre de la page et obtenez une réponse claire
• Trading démo : négociez aux prix réels avec un solde virtuel de 100 000 $, portefeuille et positions inclus
• Mouvements des baleines : la direction des volumes inhabituels et les grosses transactions sont intégrées à l'analyse
• Actualités : les derniers titres sur l'actif analysé, sur la même page
• Radiographie crypto : carnet d'ordres, financement, intérêt ouvert et ratio long/court
• Marché fantôme : un indice sur la prochaine ouverture lorsque la bourse est fermée
• Thème sombre et clair

ANALYSE
• Perspective technique haussière / baissière / neutre et un score de −100 à +100
• Vue 360° : tendance, momentum, structure, volume, volatilité, unités de temps, force relative et fondamentaux dans un seul anneau
• Résumé simple pour les débutants en analyse technique
• Supports et résistances, figures chartistes
• RSI, MACD, bandes de Bollinger, ADX, stochastique, OBV, MFI, VWAP et plus
• Graphique en chandeliers zoomable avec 8 unités de temps, de 1 minute à hebdomadaire
• Scanner technique et liste de suivi

TRANSPARENCE
Si les perspectives enregistrées chaque jour se sont réalisées est publié ouvertement sur la page Transparence. Les enregistrements ne peuvent pas être modifiés après coup.

COMMENCEZ GRATUITEMENT
Les nouveaux membres reçoivent 30 crédits d'analyse gratuits, sans carte, plus 10 analyses par mois avec l'offre gratuite.

CONFIDENTIALITÉ
Nous ne nous connectons jamais à votre compte de courtage, ne passons aucun ordre et ne vendons pas vos données. Vous pouvez supprimer votre compte depuis l'application à tout moment.

IMPORTANT
Fibonex360 est un outil d'analyse technique, pas un conseil en investissement. Les analyses sont calculées automatiquement à partir des prix passés, identiques pour tous les utilisateurs, et ne garantissent aucun gain. Certaines places affichent un retard de 15 à 20 minutes selon leurs règles.

Conditions : ${SITE}/kosullar
Confidentialité : ${SITE}/gizlilik`,
  },

  ru: {
    altBaslik: "Теханализ акций и криптовалют",
    promosyon:
      "Новое: ассистент анализа, демо-торговля с $100 000 и движения китов. Технический анализ 360° по 20+ индикаторам для крипты, акций США и мировых бирж.",
    anahtarKelimeler:
      "биржа,биткоин,трейдинг,график,rsi,macd,форекс,золото,nasdaq,индикатор,тренд,демо,киты,сигналы",
    aciklama: `Fibonex360 даёт обзор рынка на 360°. Приложение объединяет более 20 технических индикаторов в одну оценку для криптовалют, акций США, Стамбульской биржи, 11 крупных мировых бирж, валют и сырья и объясняет результат простым языком.

НОВОЕ
• Ассистент анализа: спросите о любом термине или числе на странице и получите понятный ответ
• Демо-торговля: сделки по реальным ценам с виртуальным балансом $100 000, портфель и позиции
• Движения китов: направление аномального объёма и крупные сделки учитываются в анализе
• Новости: свежие заголовки по анализируемому активу на той же странице
• Крипто-рентген: стакан заявок, ставка финансирования, открытый интерес и соотношение лонгов и шортов
• Теневой рынок: подсказка о следующем открытии, пока биржа закрыта
• Тёмная и светлая темы

АНАЛИЗ
• Технический прогноз: рост / снижение / нейтрально и единая оценка от −100 до +100
• Обзор 360°: тренд, моментум, структура, объём, волатильность, таймфреймы, относительная сила и фундаментальные данные в одном кольце
• Краткое объяснение простыми словами для новичков
• Уровни поддержки и сопротивления, графические фигуры
• RSI, MACD, полосы Боллинджера, ADX, стохастик, OBV, MFI, VWAP и другие
• Свечной график с масштабированием и 8 таймфреймами — от 1 минуты до недели
• Технический сканер и список наблюдения

ПРОЗРАЧНОСТЬ
Сбылись ли ежедневно записанные прогнозы, открыто публикуется на странице «Прозрачность». Записи нельзя изменить задним числом.

НАЧНИТЕ БЕСПЛАТНО
Новые пользователи получают 30 бесплатных кредитов анализа без карты и 10 анализов в месяц на бесплатном тарифе.

КОНФИДЕНЦИАЛЬНОСТЬ
Мы не подключаемся к вашему брокерскому счёту, не отправляем заявки и не продаём ваши данные. Аккаунт можно удалить прямо в приложении.

ВАЖНО
Fibonex360 — инструмент технического анализа, а не инвестиционная рекомендация. Анализ рассчитывается автоматически по прошлым ценам, одинаков для всех пользователей и не гарантирует прибыль. Котировки некоторых бирж задерживаются на 15–20 минут по правилам биржи.

Условия: ${SITE}/kosullar
Конфиденциальность: ${SITE}/gizlilik`,
  },

  "ar-SA": {
    altBaslik: "تحليل فني للأسهم والكريبتو",
    promosyon:
      "جديد: مساعد التحليل، تداول تجريبي برصيد 100,000 دولار وتحركات الحيتان. تحليل فني 360° بأكثر من 20 مؤشرًا للعملات الرقمية والأسهم الأمريكية والبورصات العالمية.",
    anahtarKelimeler:
      "بورصة,بيتكوين,أسهم,تداول,مؤشرات,rsi,macd,فوركس,ذهب,ناسداك,اتجاه,تجريبي,حيتان,إشارات",
    aciklama: `يمنحك Fibonex360 رؤية شاملة بزاوية 360° للسوق. يجمع التطبيق أكثر من 20 مؤشرًا فنيًا في درجة واحدة للعملات الرقمية والأسهم الأمريكية وبورصة إسطنبول و11 بورصة عالمية كبرى والعملات والسلع، ويشرح النتيجة بلغة بسيطة.

الجديد
• مساعد التحليل: اسأل عن أي مصطلح أو رقم في الصفحة واحصل على إجابة واضحة
• التداول التجريبي: تداول بالأسعار الحقيقية برصيد افتراضي قدره 100,000 دولار مع المحفظة والمراكز
• تحركات الحيتان: اتجاه الأحجام غير المعتادة والصفقات الكبيرة جزء من التحليل
• الأخبار: آخر العناوين عن الأصل الذي تحلله في الصفحة نفسها
• أشعة الكريبتو: دفتر الأوامر والتمويل والفائدة المفتوحة ونسبة الشراء إلى البيع
• السوق الظل: تلميح عن الافتتاح التالي أثناء إغلاق البورصة
• مظهر داكن وفاتح

التحليل
• نظرة فنية صاعدة / هابطة / محايدة ودرجة واحدة من −100 إلى +100
• رؤية 360°: الاتجاه والزخم والبنية والحجم والتقلب والأطر الزمنية والقوة النسبية والتحليل الأساسي في حلقة واحدة
• ملخص بلغة بسيطة للمبتدئين في التحليل الفني
• مستويات الدعم والمقاومة والنماذج الفنية
• RSI وMACD وبولينجر وADX والاستوكاستيك وOBV وMFI وVWAP وغيرها
• رسم شموع قابل للتكبير مع 8 أطر زمنية من دقيقة واحدة إلى أسبوع
• ماسح فني وقائمة متابعة

الشفافية
تُنشر نتائج النظرات المسجلة يوميًا بشكل علني في صفحة الشفافية، ولا يمكن تعديل السجلات لاحقًا.

ابدأ مجانًا
يحصل الأعضاء الجدد على 30 رصيد تحليل مجاني دون بطاقة، بالإضافة إلى 10 تحليلات شهريًا في الخطة المجانية.

الخصوصية
لا نتصل بحساب الوساطة الخاص بك، ولا نرسل أوامر، ولا نبيع بياناتك. يمكنك حذف حسابك من داخل التطبيق في أي وقت.

مهم
Fibonex360 أداة للتحليل الفني وليست نصيحة استثمارية. تُحسب التحليلات تلقائيًا من الأسعار السابقة، وهي واحدة لجميع المستخدمين ولا تضمن الربح. بعض البورصات متأخرة بمقدار 15–20 دقيقة وفق قواعدها.

الشروط: ${SITE}/kosullar
الخصوصية: ${SITE}/gizlilik`,
  },

  "zh-Hans": {
    altBaslik: "股票与加密货币技术分析",
    promosyon:
      "新功能：分析助手、10万美元模拟交易和巨鲸动向。用20多个指标对加密货币、美股和全球交易所进行360°技术分析。",
    anahtarKelimeler:
      "股票,比特币,加密,K线,图表,指标,rsi,macd,外汇,黄金,纳斯达克,趋势,模拟交易,巨鲸,信号",
    aciklama: `Fibonex360 为您提供360°的市场视角。它将20多个技术指标合成为一个评分，覆盖加密货币、美股、伊斯坦布尔证券交易所、全球11个主要交易所、外汇和大宗商品，并用通俗易懂的语言解释结果。

新功能
• 分析助手：对页面上的任何术语或数字提问，获得通俗的解答
• 模拟交易：以10万美元虚拟资金按真实价格交易，含钱包和持仓
• 巨鲸动向：异常成交量的方向和大额成交纳入分析
• 新闻：所分析资产的最新资讯，就在同一页面
• 加密透视：订单簿、资金费率、未平仓量和多空比
• 影子市场：交易所休市时，提示下一次开盘的方向
• 深色与浅色主题

分析
• 看涨 / 看跌 / 中性的技术观点，以及 −100 到 +100 的单一评分
• 360°视图：趋势、动量、结构、成交量、波动率、时间周期、相对强度和基本面集于一环
• 面向新手的简明摘要
• 支撑位与阻力位、形态识别
• RSI、MACD、布林带、ADX、随机指标、OBV、MFI、VWAP 等
• 可缩放的K线图，8个时间周期，从1分钟到周线
• 技术扫描器和自选列表

透明度
每天记录的观点是否应验，会在"透明度"页面公开发布，记录事后无法修改。

免费开始
新会员可获得30个免费分析额度，无需绑卡；免费计划每月另有10次分析。

隐私
我们从不连接您的券商账户，不下单，也不出售您的数据。您可以随时在应用内删除账户。

重要提示
Fibonex360 是技术分析工具，不构成投资建议。分析根据历史价格自动计算，对所有用户相同，不保证盈利。部分交易所的行情依规则延迟15–20分钟。

条款：${SITE}/kosullar
隐私：${SITE}/gizlilik`,
  },
};
