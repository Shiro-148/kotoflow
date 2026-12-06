import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function kanjiSvgKey(ch: string): string {
  const hex = ch.codePointAt(0)!.toString(16).padStart(5, '0');
  return `kanjivg/${hex}.svg`;
}

async function ensureCustomPostgresIndexes() {
  await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_lemma_trgm
    ON dict_entries USING GIN (lemma gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_reading_trgm
    ON dict_entries USING GIN (reading gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_romaji_trgm
    ON dict_entries USING GIN (romaji gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_kanji_forms_gin
    ON dict_entries USING GIN (kanji_forms);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_kana_forms_gin
    ON dict_entries USING GIN (kana_forms);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_lemma_lower
    ON dict_entries (lower(lemma));
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_reading_lower
    ON dict_entries (lower(reading));
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_dict_romaji_lower
    ON dict_entries (lower(romaji));
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_kanji_han_viet_trgm
    ON kanji_entries USING GIN (han_viet gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_kanji_meaning_vi_trgm
    ON kanji_entries USING GIN (meaning_vi gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_kanji_meaning_en_trgm
    ON kanji_entries USING GIN (meaning_en gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_vocab_word_trgm
    ON vocab_items USING GIN (word gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_vocab_reading_trgm
    ON vocab_items USING GIN (reading gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_grammar_title_trgm
    ON grammar_points USING GIN (title gin_trgm_ops);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_srs_cards_leech
    ON srs_cards (user_id, is_leech) WHERE is_leech = true;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_srs_cards_source
    ON srs_cards (user_id, source_type, source_ref_id)
    WHERE source_ref_id IS NOT NULL;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_srs_cards_tags
    ON srs_cards USING GIN (tags);
  `);
}

async function main() {
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    throw new Error(
      '[Security] Refusing to run prisma/seed.ts in NODE_ENV=production. Set ALLOW_PRODUCTION_SEED=true with explicit strong SEED_ADMIN_PASSWORD and SEED_LEARNER_PASSWORD (>= 12 chars) if you intentionally want to seed production.',
    );
  }

  const adminPassword = isProduction
    ? (process.env.SEED_ADMIN_PASSWORD ?? '').trim()
    : (process.env.SEED_ADMIN_PASSWORD?.trim() || 'Admin123!');
  const learnerPassword = isProduction
    ? (process.env.SEED_LEARNER_PASSWORD ?? '').trim()
    : (process.env.SEED_LEARNER_PASSWORD?.trim() || 'Learner123!');

  if (isProduction) {
    const isWeakSeedPassword = (pwd: string) => {
      const lower = pwd.toLowerCase();
      return (
        pwd.length < 12 ||
        pwd === 'Admin123!' ||
        pwd === 'Learner123!' ||
        lower.startsWith('change-me') ||
        lower.startsWith('replace_with_') ||
        lower.startsWith('dev-')
      );
    };

    if (
      isWeakSeedPassword(adminPassword) ||
      isWeakSeedPassword(learnerPassword)
    ) {
      throw new Error(
        '[Security] Production seed aborted: explicit non-default SEED_ADMIN_PASSWORD and SEED_LEARNER_PASSWORD (>= 12 chars) are required.',
      );
    }
  }

  console.log('🌱 Seeding KotoFlow (JLPT N5–N2)...');
  await ensureCustomPostgresIndexes();

  // 1. Demo Users (Admin + Learner)
  const adminHash = await bcrypt.hash(adminPassword, 10);
  const learnerHash = await bcrypt.hash(learnerPassword, 10);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@kotoflow.local' },
    update: {},
    create: {
      email: 'admin@kotoflow.local',
      passwordHash: adminHash,
      role: 'admin',
      profile: {
        create: {
          displayName: 'Quản trị viên KotoFlow',
          currentLevel: 'N2',
          targetLevel: 'N2',
          dailyNewCards: 20,
          dailyXpGoal: 100,
        },
      },
    },
  });

  const learner = await prisma.user.upsert({
    where: { email: 'learner@kotoflow.local' },
    update: {},
    create: {
      email: 'learner@kotoflow.local',
      passwordHash: learnerHash,
      role: 'learner',
      profile: {
        create: {
          displayName: 'Minh Anh',
          currentLevel: 'N5',
          targetLevel: 'N4',
          dailyNewCards: 15,
          dailyXpGoal: 50,
          currentStreak: 5,
          longestStreak: 12,
          totalXp: 420,
        },
      },
    },
  });

  // Default SRS Deck for demo learner
  const existingDeck = await prisma.srsDeck.findFirst({
    where: { userId: learner.id, isDefault: true },
  });
  const defaultDeck =
    existingDeck ??
    (await prisma.srsDeck.create({
      data: {
        userId: learner.id,
        name: 'Bộ thẻ chính JLPT N5–N2',
        isDefault: true,
        requestRetention: 0.9,
      },
    }));

  // 2. Dictionary Entries (24 realistic items across N5–N2)
  const dictSamples = [
    // N5
    {
      jmdictSeq: 1358280,
      lemma: '食べる',
      reading: 'たべる',
      romaji: 'taberu',
      kanjiForms: ['食べる'],
      kanaForms: ['たべる'],
      partOfSpeech: ['v1', 'vt'],
      meaningsVi: ['ăn'],
      meaningsEn: ['to eat'],
      jlptLevel: 'N5',
      frequencyRank: 120,
      exampleJp: '毎日朝ごはんを食べます。',
      exampleVi: 'Mỗi ngày tôi đều ăn sáng.',
    },
    {
      jmdictSeq: 1445220,
      lemma: '図書館',
      reading: 'としょかん',
      romaji: 'toshokan',
      kanjiForms: ['図書館'],
      kanaForms: ['としょかん'],
      partOfSpeech: ['n'],
      meaningsVi: ['thư viện'],
      meaningsEn: ['library'],
      jlptLevel: 'N5',
      frequencyRank: 840,
      exampleJp: '週末は図書館で日本語を勉強します。',
      exampleVi: 'Cuối tuần tôi học tiếng Nhật ở thư viện.',
    },
    {
      jmdictSeq: 1525680,
      lemma: '毎日',
      reading: 'まいにち',
      romaji: 'mainichi',
      kanjiForms: ['毎日'],
      kanaForms: ['まいにち'],
      partOfSpeech: ['n', 'adv'],
      meaningsVi: ['mỗi ngày', 'hằng ngày'],
      meaningsEn: ['every day'],
      jlptLevel: 'N5',
      frequencyRank: 210,
      exampleJp: '毎日20分漢字を練習しています。',
      exampleVi: 'Mỗi ngày tôi luyện Kanji 20 phút.',
    },
    {
      jmdictSeq: 1208290,
      lemma: '学校',
      reading: 'がっこう',
      romaji: 'gakkou',
      kanjiForms: ['学校'],
      kanaForms: ['がっこう'],
      partOfSpeech: ['n'],
      meaningsVi: ['trường học'],
      meaningsEn: ['school'],
      jlptLevel: 'N5',
      frequencyRank: 180,
      exampleJp: 'うちから学校まで歩いて10分です。',
      exampleVi: 'Từ nhà đến trường đi bộ mất 10 phút.',
    },
    {
      jmdictSeq: 1441840,
      lemma: '電車',
      reading: 'でんしゃ',
      romaji: 'densha',
      kanjiForms: ['電車'],
      kanaForms: ['でんしゃ'],
      partOfSpeech: ['n'],
      meaningsVi: ['tàu điện'],
      meaningsEn: ['train', 'electric train'],
      jlptLevel: 'N5',
      frequencyRank: 360,
      exampleJp: '毎朝電車で会社へ行きます。',
      exampleVi: 'Mỗi sáng tôi đi làm bằng tàu điện.',
    },
    {
      jmdictSeq: 1172290,
      lemma: '飲む',
      reading: 'のむ',
      romaji: 'nomu',
      kanjiForms: ['飲む'],
      kanaForms: ['のむ'],
      partOfSpeech: ['v5m', 'vt'],
      meaningsVi: ['uống'],
      meaningsEn: ['to drink'],
      jlptLevel: 'N5',
      frequencyRank: 245,
      exampleJp: '朝は温かいお茶を飲みます。',
      exampleVi: 'Buổi sáng tôi uống trà nóng.',
    },
    // N4
    {
      jmdictSeq: 1511870,
      lemma: '便利',
      reading: 'べんり',
      romaji: 'benri',
      kanjiForms: ['便利'],
      kanaForms: ['べんり'],
      partOfSpeech: ['adj-na'],
      meaningsVi: ['tiện lợi', 'thuận tiện'],
      meaningsEn: ['convenient', 'handy'],
      jlptLevel: 'N4',
      frequencyRank: 920,
      exampleJp: '駅の近くにコンビニがあって便利です。',
      exampleVi: 'Gần nhà ga có cửa hàng tiện lợi nên rất tiện.',
    },
    {
      jmdictSeq: 1252930,
      lemma: '経験',
      reading: 'けいけん',
      romaji: 'keiken',
      kanjiForms: ['経験'],
      kanaForms: ['けいけん'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['kinh nghiệm', 'trải nghiệm'],
      meaningsEn: ['experience'],
      jlptLevel: 'N4',
      frequencyRank: 640,
      exampleJp: '日本でアルバイトをした経験があります。',
      exampleVi: 'Tôi có kinh nghiệm làm thêm ở Nhật.',
    },
    {
      jmdictSeq: 1339050,
      lemma: '準備',
      reading: 'じゅんび',
      romaji: 'junbi',
      kanjiForms: ['準備'],
      kanaForms: ['じゅんび'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['chuẩn bị'],
      meaningsEn: ['preparation', 'arrangements'],
      jlptLevel: 'N4',
      frequencyRank: 710,
      exampleJp: '旅行の前に荷物を準備しておきます。',
      exampleVi: 'Trước chuyến du lịch tôi chuẩn bị sẵn hành lý.',
    },
    {
      jmdictSeq: 1384840,
      lemma: '説明',
      reading: 'せつめい',
      romaji: 'setsumei',
      kanjiForms: ['説明'],
      kanaForms: ['せつめい'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['giải thích', 'thuyết minh'],
      meaningsEn: ['explanation', 'exposition'],
      jlptLevel: 'N4',
      frequencyRank: 680,
      exampleJp: '先生が文法を分かりやすく説明してくれました。',
      exampleVi: 'Thầy giáo đã giải thích ngữ pháp rất dễ hiểu cho tôi.',
    },
    {
      jmdictSeq: 1538900,
      lemma: '約束',
      reading: 'やくそく',
      romaji: 'yakusoku',
      kanjiForms: ['約束'],
      kanaForms: ['やくそく'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['lời hứa', 'cuộc hẹn'],
      meaningsEn: ['promise', 'appointment'],
      jlptLevel: 'N4',
      frequencyRank: 790,
      exampleJp: '友達と土曜日に会う約束をしました。',
      exampleVi: 'Tôi đã hẹn gặp bạn vào thứ Bảy.',
    },
    {
      jmdictSeq: 1451120,
      lemma: '届ける',
      reading: 'とどける',
      romaji: 'todokeru',
      kanjiForms: ['届ける'],
      kanaForms: ['とどける'],
      partOfSpeech: ['v1', 'vt'],
      meaningsVi: ['gửi đến', 'giao tới', 'báo cáo'],
      meaningsEn: ['to deliver', 'to forward', 'to report'],
      jlptLevel: 'N4',
      frequencyRank: 1120,
      exampleJp: '忘れ物を交番に届けました。',
      exampleVi: 'Tôi đã mang đồ bị bỏ quên đến đồn cảnh sát.',
    },
    // N3
    {
      jmdictSeq: 1324450,
      lemma: '習慣',
      reading: 'しゅうかん',
      romaji: 'shuukan',
      kanjiForms: ['習慣'],
      kanaForms: ['しゅうかん'],
      partOfSpeech: ['n'],
      meaningsVi: ['thói quen', 'tập quán'],
      meaningsEn: ['habit', 'custom'],
      jlptLevel: 'N3',
      frequencyRank: 1550,
      exampleJp: '毎朝単語を復習する習慣をつけました。',
      exampleVi: 'Tôi đã tạo thói quen ôn từ vựng mỗi sáng.',
    },
    {
      jmdictSeq: 1173970,
      lemma: '影響',
      reading: 'えいきょう',
      romaji: 'eikyou',
      kanjiForms: ['影響'],
      kanaForms: ['えいきょう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['ảnh hưởng', 'tác động'],
      meaningsEn: ['influence', 'effect'],
      jlptLevel: 'N3',
      frequencyRank: 1210,
      exampleJp: '睡眠不足は勉強の効率に大きな影響を与えます。',
      exampleVi: 'Thiếu ngủ gây ảnh hưởng lớn đến hiệu suất học tập.',
    },
    {
      jmdictSeq: 1201120,
      lemma: '解決',
      reading: 'かいけつ',
      romaji: 'kaiketsu',
      kanjiForms: ['解決'],
      kanaForms: ['かいけつ'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['giải quyết'],
      meaningsEn: ['settlement', 'solution', 'resolution'],
      jlptLevel: 'N3',
      frequencyRank: 1340,
      exampleJp: 'チームで話し合って問題を解決しました。',
      exampleVi: 'Cả nhóm đã thảo luận và giải quyết vấn đề.',
    },
    {
      jmdictSeq: 1207600,
      lemma: '確認',
      reading: 'かくにん',
      romaji: 'kakunin',
      kanjiForms: ['確認'],
      kanaForms: ['かくにん'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['xác nhận', 'kiểm tra lại'],
      meaningsEn: ['confirmation', 'verification'],
      jlptLevel: 'N3',
      frequencyRank: 1090,
      exampleJp: 'メールを送る前に内容をもう一度確認してください。',
      exampleVi: 'Trước khi gửi email, hãy kiểm tra lại nội dung một lần nữa.',
    },
    {
      jmdictSeq: 1301980,
      lemma: '参加',
      reading: 'さんか',
      romaji: 'sanka',
      kanjiForms: ['参加'],
      kanaForms: ['さんか'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['tham gia'],
      meaningsEn: ['participation'],
      jlptLevel: 'N3',
      frequencyRank: 1180,
      exampleJp: '来月の日本語スピーチ大会に参加することにしました。',
      exampleVi: 'Tôi quyết định sẽ tham gia cuộc thi hùng biện tiếng Nhật tháng tới.',
    },
    {
      jmdictSeq: 1456870,
      lemma: '努力',
      reading: 'どりょく',
      romaji: 'doryoku',
      kanjiForms: ['努力'],
      kanaForms: ['どりょく'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['nỗ lực', 'cố gắng'],
      meaningsEn: ['effort', 'endeavor'],
      jlptLevel: 'N3',
      frequencyRank: 1410,
      exampleJp: '合格するために毎日努力しています。',
      exampleVi: 'Tôi nỗ lực mỗi ngày để thi đỗ.',
    },
    // N2
    {
      jmdictSeq: 1455200,
      lemma: '導入',
      reading: 'どうにゅう',
      romaji: 'dounyuu',
      kanjiForms: ['導入'],
      kanaForms: ['どうにゅう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['áp dụng', 'đưa vào sử dụng'],
      meaningsEn: ['introduction', 'adoption'],
      jlptLevel: 'N2',
      frequencyRank: 1890,
      exampleJp: '近年、企業のリモートワーク導入が急速に進んでいる。',
      exampleVi: 'Những năm gần đây, việc doanh nghiệp áp dụng làm việc từ xa tiến triển nhanh chóng.',
    },
    {
      jmdictSeq: 1365150,
      lemma: '進捗',
      reading: 'しんちょく',
      romaji: 'shinchoku',
      kanjiForms: ['進捗'],
      kanaForms: ['しんちょく'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['tiến độ', 'sự tiến triển'],
      meaningsEn: ['progress', 'advance'],
      jlptLevel: 'N2',
      frequencyRank: 2450,
      exampleJp: '今週のプロジェクトの進捗をご報告いたします。',
      exampleVi: 'Tôi xin phép báo cáo tiến độ dự án tuần này ạ.',
    },
    {
      jmdictSeq: 1203280,
      lemma: '改善',
      reading: 'かいぜん',
      romaji: 'kaizen',
      kanjiForms: ['改善'],
      kanaForms: ['かいぜん'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['cải thiện', 'cải tiến'],
      meaningsEn: ['improvement', 'betterment'],
      jlptLevel: 'N2',
      frequencyRank: 1720,
      exampleJp: '業務フローを見直し、作業効率を改善した。',
      exampleVi: 'Chúng tôi đã rà soát quy trình nghiệp vụ và cải thiện hiệu suất công việc.',
    },
    {
      jmdictSeq: 1435720,
      lemma: '提案',
      reading: 'ていあん',
      romaji: 'teian',
      kanjiForms: ['提案'],
      kanaForms: ['ていあん'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['đề xuất', 'kiến nghị'],
      meaningsEn: ['proposal', 'suggestion'],
      jlptLevel: 'N2',
      frequencyRank: 1680,
      exampleJp: '会議で新しい学習機能について提案しました。',
      exampleVi: 'Tôi đã đề xuất về tính năng học tập mới trong cuộc họp.',
    },
    {
      jmdictSeq: 1297600,
      lemma: '削減',
      reading: 'さくげん',
      romaji: 'sakugen',
      kanjiForms: ['削減'],
      kanaForms: ['さくげん'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['cắt giảm', 'giảm thiểu'],
      meaningsEn: ['reduction', 'cutback'],
      jlptLevel: 'N2',
      frequencyRank: 2110,
      exampleJp: '在宅勤務によって通勤時間が大幅に削減された。',
      exampleVi: 'Nhờ làm việc tại nhà mà thời gian đi lại đã được cắt giảm đáng kể.',
    },
    {
      jmdictSeq: 1472280,
      lemma: '把握',
      reading: 'はあく',
      romaji: 'haaku',
      kanjiForms: ['把握'],
      kanaForms: ['はあく'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['nắm bắt', 'hiểu rõ tình hình'],
      meaningsEn: ['grasp', 'comprehension', 'understanding'],
      jlptLevel: 'N2',
      frequencyRank: 2230,
      exampleJp: 'まずは全体の課題を正確に把握する必要があります。',
      exampleVi: 'Trước hết cần nắm bắt chính xác toàn bộ vấn đề tồn đọng.',
    },
  ];

  const dictByLemma = new Map<string, string>();
  const vocabByWord = new Map<string, string>();

  for (const d of dictSamples) {
    const { exampleJp, exampleVi, ...dictPayload } = d;
    const entry = await prisma.dictEntry.upsert({
      where: { jmdictSeq: d.jmdictSeq },
      update: {
        lemma: dictPayload.lemma,
        reading: dictPayload.reading,
        romaji: dictPayload.romaji,
        kanjiForms: dictPayload.kanjiForms,
        kanaForms: dictPayload.kanaForms,
        partOfSpeech: dictPayload.partOfSpeech,
        meaningsVi: dictPayload.meaningsVi,
        meaningsEn: dictPayload.meaningsEn,
        jlptLevel: dictPayload.jlptLevel,
        frequencyRank: dictPayload.frequencyRank,
      },
      create: dictPayload,
    });
    dictByLemma.set(entry.lemma, entry.id);

    // Upsert corresponding VocabItem idempotently
    const existingVocab = await prisma.vocabItem.findFirst({
      where: { word: d.lemma, jlptLevel: d.jlptLevel },
    });
    if (existingVocab) {
      await prisma.vocabItem.update({
        where: { id: existingVocab.id },
        data: {
          dictEntryId: entry.id,
          reading: d.reading,
          meaningVi: d.meaningsVi.join(', '),
          partOfSpeech: d.partOfSpeech[0] ?? 'n',
          exampleJp,
          exampleVi,
        },
      });
      vocabByWord.set(d.lemma, existingVocab.id);
    } else {
      const createdVocab = await prisma.vocabItem.create({
        data: {
          dictEntryId: entry.id,
          word: d.lemma,
          reading: d.reading,
          meaningVi: d.meaningsVi.join(', '),
          partOfSpeech: d.partOfSpeech[0] ?? 'n',
          jlptLevel: d.jlptLevel,
          exampleJp,
          exampleVi,
        },
      });
      vocabByWord.set(d.lemma, createdVocab.id);
    }
  }

  // 2b. Additional Dictionary Entries for Reading & Shadowing Articles (N5–N2)
  const readingDictSamples = [
    // N5 Cafe Dialogue
    {
      jmdictSeq: 1425770,
      lemma: '注文',
      reading: 'ちゅうもん',
      romaji: 'chuumon',
      kanjiForms: ['注文'],
      kanaForms: ['ちゅうもん'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['gọi món', 'đặt hàng'],
      meaningsEn: ['order', 'request'],
      jlptLevel: 'N4',
      frequencyRank: 1150,
    },
    {
      jmdictSeq: 1051090,
      lemma: 'コーヒー',
      reading: 'こーひー',
      romaji: 'koohii',
      kanjiForms: [],
      kanaForms: ['コーヒー', 'こーひー'],
      partOfSpeech: ['n'],
      meaningsVi: ['cà phê'],
      meaningsEn: ['coffee'],
      jlptLevel: 'N5',
      frequencyRank: 430,
    },
    {
      jmdictSeq: 1442480,
      lemma: '店内',
      reading: 'てんない',
      romaji: 'tennai',
      kanjiForms: ['店内'],
      kanaForms: ['てんない'],
      partOfSpeech: ['n'],
      meaningsVi: ['bên trong cửa hàng', 'tại quán'],
      meaningsEn: ['inside a store', 'in-store'],
      jlptLevel: 'N3',
      frequencyRank: 1620,
    },
    {
      jmdictSeq: 1317420,
      lemma: '持ち帰り',
      reading: 'もちかえり',
      romaji: 'mochikaeri',
      kanjiForms: ['持ち帰り'],
      kanaForms: ['もちかえり'],
      partOfSpeech: ['n'],
      meaningsVi: ['mang về', 'đồ mang đi'],
      meaningsEn: ['takeout', 'takeaway'],
      jlptLevel: 'N4',
      frequencyRank: 1750,
    },
    {
      jmdictSeq: 1370260,
      lemma: '水',
      reading: 'みず',
      romaji: 'mizu',
      kanjiForms: ['水'],
      kanaForms: ['みず'],
      partOfSpeech: ['n'],
      meaningsVi: ['nước', 'nước lọc'],
      meaningsEn: ['water'],
      jlptLevel: 'N5',
      frequencyRank: 150,
    },
    {
      jmdictSeq: 1199180,
      lemma: '会計',
      reading: 'かいけい',
      romaji: 'kaikei',
      kanjiForms: ['会計'],
      kanaForms: ['かいけい'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['thanh toán', 'tính tiền', 'kế toán'],
      meaningsEn: ['bill', 'checkout', 'accounting'],
      jlptLevel: 'N3',
      frequencyRank: 1380,
    },
    {
      jmdictSeq: 1164720,
      lemma: '一つ',
      reading: 'ひとつ',
      romaji: 'hitotsu',
      kanjiForms: ['一つ'],
      kanaForms: ['ひとつ'],
      partOfSpeech: ['n'],
      meaningsVi: ['một cái', 'một phần'],
      meaningsEn: ['one'],
      jlptLevel: 'N5',
      frequencyRank: 140,
    },
    {
      jmdictSeq: 1223250,
      lemma: 'お願い',
      reading: 'おねがい',
      romaji: 'onegai',
      kanjiForms: ['お願い'],
      kanaForms: ['おねがい'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['nhờ vả', 'xin vui lòng', 'lời yêu cầu'],
      meaningsEn: ['request', 'favor', 'please'],
      jlptLevel: 'N5',
      frequencyRank: 290,
    },
    // N4 Konbini Article
    {
      jmdictSeq: 1463770,
      lemma: '日本',
      reading: 'にほん',
      romaji: 'nihon',
      kanjiForms: ['日本'],
      kanaForms: ['にほん', 'にっぽん'],
      partOfSpeech: ['n'],
      meaningsVi: ['Nhật Bản'],
      meaningsEn: ['Japan'],
      jlptLevel: 'N5',
      frequencyRank: 30,
    },
    {
      jmdictSeq: 1052480,
      lemma: 'コンビニ',
      reading: 'こんびに',
      romaji: 'konbini',
      kanjiForms: [],
      kanaForms: ['コンビニ', 'こんびに'],
      partOfSpeech: ['n'],
      meaningsVi: ['cửa hàng tiện lợi'],
      meaningsEn: ['convenience store'],
      jlptLevel: 'N5',
      frequencyRank: 610,
    },
    {
      jmdictSeq: 1174880,
      lemma: '営業',
      reading: 'えいぎょう',
      romaji: 'eigyou',
      kanjiForms: ['営業'],
      kanaForms: ['えいぎょう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['kinh doanh', 'mở cửa phục vụ'],
      meaningsEn: ['business', 'trade', 'operations'],
      jlptLevel: 'N3',
      frequencyRank: 980,
    },
    {
      jmdictSeq: 1511890,
      lemma: '弁当',
      reading: 'べんとう',
      romaji: 'bentou',
      kanjiForms: ['弁当', 'お弁当'],
      kanaForms: ['べんとう', 'おべんとう'],
      partOfSpeech: ['n'],
      meaningsVi: ['cơm hộp', 'bento'],
      meaningsEn: ['bento', 'boxed lunch'],
      jlptLevel: 'N5',
      frequencyRank: 760,
    },
    {
      jmdictSeq: 1184270,
      lemma: '温かい',
      reading: 'あたたかい',
      romaji: 'atatakai',
      kanjiForms: ['温かい', '暖かい'],
      kanaForms: ['あたたかい'],
      partOfSpeech: ['adj-i'],
      meaningsVi: ['ấm áp', 'nóng ấm'],
      meaningsEn: ['warm', 'mild'],
      jlptLevel: 'N5',
      frequencyRank: 540,
    },
    {
      jmdictSeq: 1475940,
      lemma: '買う',
      reading: 'かう',
      romaji: 'kau',
      kanjiForms: ['買う'],
      kanaForms: ['かう'],
      partOfSpeech: ['v5u', 'vt'],
      meaningsVi: ['mua'],
      meaningsEn: ['to buy'],
      jlptLevel: 'N5',
      frequencyRank: 195,
    },
    {
      jmdictSeq: 1293770,
      lemma: '最近',
      reading: 'さいきん',
      romaji: 'saikin',
      kanjiForms: ['最近'],
      kanaForms: ['さいきん'],
      partOfSpeech: ['n', 'adv'],
      meaningsVi: ['gần đây', 'dạo này'],
      meaningsEn: ['recently', 'lately'],
      jlptLevel: 'N4',
      frequencyRank: 260,
    },
    {
      jmdictSeq: 1200450,
      lemma: '荷物',
      reading: 'にもつ',
      romaji: 'nimotsu',
      kanjiForms: ['荷物'],
      kanaForms: ['にもつ'],
      partOfSpeech: ['n'],
      meaningsVi: ['hành lý', 'bưu kiện', 'đồ đạc'],
      meaningsEn: ['luggage', 'baggage', 'package'],
      jlptLevel: 'N4',
      frequencyRank: 730,
    },
    {
      jmdictSeq: 1402420,
      lemma: '送る',
      reading: 'おくる',
      romaji: 'okuru',
      kanjiForms: ['送る'],
      kanaForms: ['おくる'],
      partOfSpeech: ['v5r', 'vt'],
      meaningsVi: ['gửi đi', 'tiễn đưa'],
      meaningsEn: ['to send', 'to dispatch'],
      jlptLevel: 'N4',
      frequencyRank: 310,
    },
    {
      jmdictSeq: 1502230,
      lemma: '払う',
      reading: 'はらう',
      romaji: 'harau',
      kanjiForms: ['払う'],
      kanaForms: ['はらう'],
      partOfSpeech: ['v5u', 'vt'],
      meaningsVi: ['trả tiền', 'thanh toán'],
      meaningsEn: ['to pay'],
      jlptLevel: 'N4',
      frequencyRank: 450,
    },
    {
      jmdictSeq: 1368460,
      lemma: '人気',
      reading: 'にんき',
      romaji: 'ninki',
      kanjiForms: ['人気'],
      kanaForms: ['にんき'],
      partOfSpeech: ['n'],
      meaningsVi: ['được ưa chuộng', 'nổi tiếng'],
      meaningsEn: ['popularity'],
      jlptLevel: 'N4',
      frequencyRank: 490,
    },
    {
      jmdictSeq: 1175040,
      lemma: '駅',
      reading: 'えき',
      romaji: 'eki',
      kanjiForms: ['駅'],
      kanaForms: ['えき'],
      partOfSpeech: ['n'],
      meaningsVi: ['nhà ga'],
      meaningsEn: ['railway station'],
      jlptLevel: 'N5',
      frequencyRank: 230,
    },
    {
      jmdictSeq: 1244050,
      lemma: '近く',
      reading: 'ちかく',
      romaji: 'chikaku',
      kanjiForms: ['近く'],
      kanaForms: ['ちかく'],
      partOfSpeech: ['n', 'adv'],
      meaningsVi: ['ở gần', 'vùng lân cận'],
      meaningsEn: ['near', 'neighborhood', 'vicinity'],
      jlptLevel: 'N5',
      frequencyRank: 270,
    },
    {
      jmdictSeq: 1521980,
      lemma: '忙しい',
      reading: 'いそがしい',
      romaji: 'isogashii',
      kanjiForms: ['忙しい'],
      kanaForms: ['いそがしい'],
      partOfSpeech: ['adj-i'],
      meaningsVi: ['bận rộn'],
      meaningsEn: ['busy', 'occupied'],
      jlptLevel: 'N5',
      frequencyRank: 520,
    },
    {
      jmdictSeq: 1208440,
      lemma: '学生',
      reading: 'がくせい',
      romaji: 'gakusei',
      kanjiForms: ['学生'],
      kanaForms: ['がくせい'],
      partOfSpeech: ['n'],
      meaningsVi: ['học sinh', 'sinh viên'],
      meaningsEn: ['student'],
      jlptLevel: 'N5',
      frequencyRank: 250,
    },
    {
      jmdictSeq: 1199370,
      lemma: '会社員',
      reading: 'かいしゃいん',
      romaji: 'kaishain',
      kanjiForms: ['会社員'],
      kanaForms: ['かいしゃいん'],
      partOfSpeech: ['n'],
      meaningsVi: ['nhân viên công ty'],
      meaningsEn: ['company employee', 'office worker'],
      jlptLevel: 'N5',
      frequencyRank: 590,
    },
    {
      jmdictSeq: 1551780,
      lemma: '利用',
      reading: 'りよう',
      romaji: 'riyou',
      kanjiForms: ['利用'],
      kanaForms: ['りよう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['sử dụng', 'tận dụng'],
      meaningsEn: ['use', 'utilization'],
      jlptLevel: 'N4',
      frequencyRank: 460,
    },
    {
      jmdictSeq: 1554820,
      lemma: '旅行',
      reading: 'りょこう',
      romaji: 'ryokou',
      kanjiForms: ['旅行'],
      kanaForms: ['りょこう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['du lịch', 'chuyến đi'],
      meaningsEn: ['travel', 'trip'],
      jlptLevel: 'N5',
      frequencyRank: 420,
    },
    {
      jmdictSeq: 1221060,
      lemma: '機会',
      reading: 'きかい',
      romaji: 'kikai',
      kanjiForms: ['機会'],
      kanaForms: ['きかい'],
      partOfSpeech: ['n'],
      meaningsVi: ['cơ hội', 'dịp'],
      meaningsEn: ['chance', 'opportunity'],
      jlptLevel: 'N4',
      frequencyRank: 670,
    },
    {
      jmdictSeq: 1221300,
      lemma: '季節',
      reading: 'きせつ',
      romaji: 'kisetsu',
      kanjiForms: ['季節'],
      kanaForms: ['きせつ'],
      partOfSpeech: ['n'],
      meaningsVi: ['mùa', 'thời tiết theo mùa'],
      meaningsEn: ['season'],
      jlptLevel: 'N4',
      frequencyRank: 650,
    },
    {
      jmdictSeq: 1261190,
      lemma: '限定',
      reading: 'げんてい',
      romaji: 'gentei',
      kanjiForms: ['限定'],
      kanaForms: ['げんてい'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['giới hạn', 'phiên bản giới hạn'],
      meaningsEn: ['limit', 'restriction', 'limited edition'],
      jlptLevel: 'N2',
      frequencyRank: 1580,
    },
    {
      jmdictSeq: 1197950,
      lemma: '菓子',
      reading: 'かし',
      romaji: 'kashi',
      kanjiForms: ['菓子', 'お菓子'],
      kanaForms: ['かし', 'おかし'],
      partOfSpeech: ['n'],
      meaningsVi: ['bánh kẹo', 'đồ ngọt'],
      meaningsEn: ['sweets', 'snacks', 'confectionery'],
      jlptLevel: 'N5',
      frequencyRank: 690,
    },
    {
      jmdictSeq: 1311440,
      lemma: '試す',
      reading: 'ためす',
      romaji: 'tamesu',
      kanjiForms: ['試す'],
      kanaForms: ['ためす'],
      partOfSpeech: ['v5s', 'vt'],
      meaningsVi: ['thử', 'kiểm nghiệm'],
      meaningsEn: ['to attempt', 'to test', 'to try out'],
      jlptLevel: 'N3',
      frequencyRank: 1140,
    },
    // N3 Study Habits Dialogue
    {
      jmdictSeq: 1213190,
      lemma: '漢字',
      reading: 'かんじ',
      romaji: 'kanji',
      kanjiForms: ['漢字'],
      kanaForms: ['かんじ'],
      partOfSpeech: ['n'],
      meaningsVi: ['chữ Hán', 'Kanji'],
      meaningsEn: ['kanji', 'Chinese characters'],
      jlptLevel: 'N5',
      frequencyRank: 510,
    },
    {
      jmdictSeq: 1207980,
      lemma: '覚える',
      reading: 'おぼえる',
      romaji: 'oboeru',
      kanjiForms: ['覚える'],
      kanaForms: ['おぼえる'],
      partOfSpeech: ['v1', 'vt'],
      meaningsVi: ['nhớ', 'ghi nhớ', 'học thuộc'],
      meaningsEn: ['to memorize', 'to remember', 'to learn'],
      jlptLevel: 'N5',
      frequencyRank: 340,
    },
    {
      jmdictSeq: 1288890,
      lemma: '困る',
      reading: 'こまる',
      romaji: 'komaru',
      kanjiForms: ['困る'],
      kanaForms: ['こまる'],
      partOfSpeech: ['v5r', 'vi'],
      meaningsVi: ['gặp khó khăn', 'lúng túng'],
      meaningsEn: ['to be troubled', 'to be in difficulty'],
      jlptLevel: 'N5',
      frequencyRank: 470,
    },
    {
      jmdictSeq: 1498180,
      lemma: '復習',
      reading: 'ふくしゅう',
      romaji: 'fukushuu',
      kanjiForms: ['復習'],
      kanaForms: ['ふくしゅう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['ôn tập', 'ôn bài'],
      meaningsEn: ['review (of learned material)'],
      jlptLevel: 'N4',
      frequencyRank: 1190,
    },
    {
      jmdictSeq: 1451770,
      lemma: '読む',
      reading: 'よむ',
      romaji: 'yomu',
      kanjiForms: ['読む'],
      kanaForms: ['よむ'],
      partOfSpeech: ['v5m', 'vt'],
      meaningsVi: ['đọc'],
      meaningsEn: ['to read'],
      jlptLevel: 'N5',
      frequencyRank: 170,
    },
    {
      jmdictSeq: 1432840,
      lemma: '通学',
      reading: 'つうがく',
      romaji: 'tsuugaku',
      kanjiForms: ['通学'],
      kanaForms: ['つうがく'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['đi học hằng ngày'],
      meaningsEn: ['commuting to school'],
      jlptLevel: 'N3',
      frequencyRank: 1640,
    },
    {
      jmdictSeq: 1419180,
      lemma: '単語',
      reading: 'たんご',
      romaji: 'tango',
      kanjiForms: ['単語'],
      kanaForms: ['たんご'],
      partOfSpeech: ['n'],
      meaningsVi: ['từ vựng', 'từ đơn'],
      meaningsEn: ['word', 'vocabulary'],
      jlptLevel: 'N4',
      frequencyRank: 960,
    },
    {
      jmdictSeq: 1188240,
      lemma: '音声',
      reading: 'おんせい',
      romaji: 'onsei',
      kanjiForms: ['音声'],
      kanaForms: ['おんせい'],
      partOfSpeech: ['n'],
      meaningsVi: ['âm thanh', 'giọng nói'],
      meaningsEn: ['voice', 'audio', 'speech'],
      jlptLevel: 'N3',
      frequencyRank: 1480,
    },
    {
      jmdictSeq: 1505390,
      lemma: '聞く',
      reading: 'きく',
      romaji: 'kiku',
      kanjiForms: ['聞く', '聴く'],
      kanaForms: ['きく'],
      partOfSpeech: ['v5k', 'vt'],
      meaningsVi: ['nghe', 'hỏi'],
      meaningsEn: ['to hear', 'to listen', 'to ask'],
      jlptLevel: 'N5',
      frequencyRank: 135,
    },
    {
      jmdictSeq: 1378200,
      lemma: '声',
      reading: 'こえ',
      romaji: 'koe',
      kanjiForms: ['声'],
      kanaForms: ['こえ'],
      partOfSpeech: ['n'],
      meaningsVi: ['giọng nói', 'tiếng nói'],
      meaningsEn: ['voice'],
      jlptLevel: 'N5',
      frequencyRank: 280,
    },
    {
      jmdictSeq: 1559130,
      lemma: '練習',
      reading: 'れんしゅう',
      romaji: 'renshuu',
      kanjiForms: ['練習'],
      kanaForms: ['れんしゅう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['luyện tập', 'thực hành'],
      meaningsEn: ['practice', 'training'],
      jlptLevel: 'N5',
      frequencyRank: 480,
    },
    {
      jmdictSeq: 1277000,
      lemma: '効果的',
      reading: 'こうかてき',
      romaji: 'koukateki',
      kanjiForms: ['効果的'],
      kanaForms: ['こうかてき'],
      partOfSpeech: ['adj-na'],
      meaningsVi: ['hiệu quả', 'có tác dụng tốt'],
      meaningsEn: ['effective', 'successful'],
      jlptLevel: 'N3',
      frequencyRank: 1420,
    },
    {
      jmdictSeq: 1288850,
      lemma: '今日',
      reading: 'きょう',
      romaji: 'kyou',
      kanjiForms: ['今日'],
      kanaForms: ['きょう'],
      partOfSpeech: ['n', 'adv'],
      meaningsVi: ['hôm nay'],
      meaningsEn: ['today'],
      jlptLevel: 'N5',
      frequencyRank: 95,
    },
    {
      jmdictSeq: 1359470,
      lemma: '寝る',
      reading: 'ねる',
      romaji: 'neru',
      kanjiForms: ['寝る'],
      kanaForms: ['ねる'],
      partOfSpeech: ['v1', 'vi'],
      meaningsVi: ['ngủ', 'đi ngủ'],
      meaningsEn: ['to sleep', 'to go to bed'],
      jlptLevel: 'N5',
      frequencyRank: 330,
    },
    // N2 Remote Work Article
    {
      jmdictSeq: 1244230,
      lemma: '近年',
      reading: 'きんねん',
      romaji: 'kinnen',
      kanjiForms: ['近年'],
      kanaForms: ['きんねん'],
      partOfSpeech: ['n', 'adv'],
      meaningsVi: ['những năm gần đây'],
      meaningsEn: ['recent years'],
      jlptLevel: 'N2',
      frequencyRank: 1520,
    },
    {
      jmdictSeq: 1221770,
      lemma: '企業',
      reading: 'きぎょう',
      romaji: 'kigyou',
      kanjiForms: ['企業'],
      kanaForms: ['きぎょう'],
      partOfSpeech: ['n'],
      meaningsVi: ['doanh nghiệp', 'công ty'],
      meaningsEn: ['enterprise', 'business', 'company'],
      jlptLevel: 'N3',
      frequencyRank: 440,
    },
    {
      jmdictSeq: 1230270,
      lemma: '急速',
      reading: 'きゅうそく',
      romaji: 'kyuusoku',
      kanjiForms: ['急速'],
      kanaForms: ['きゅうそく'],
      partOfSpeech: ['adj-na', 'n'],
      meaningsVi: ['nhanh chóng', 'cấp tốc'],
      meaningsEn: ['rapid', 'swift'],
      jlptLevel: 'N2',
      frequencyRank: 1760,
    },
    {
      jmdictSeq: 1365100,
      lemma: '進む',
      reading: 'すすむ',
      romaji: 'susumu',
      kanjiForms: ['進む'],
      kanaForms: ['すすむ'],
      partOfSpeech: ['v5m', 'vi'],
      meaningsVi: ['tiến triển', 'tiến lên'],
      meaningsEn: ['to advance', 'to progress'],
      jlptLevel: 'N4',
      frequencyRank: 390,
    },
    {
      jmdictSeq: 1295370,
      lemma: '在宅',
      reading: 'ざいたく',
      romaji: 'zaitaku',
      kanjiForms: ['在宅'],
      kanaForms: ['ざいたく'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['ở nhà', 'tại nhà'],
      meaningsEn: ['being at home', 'working from home'],
      jlptLevel: 'N2',
      frequencyRank: 2040,
    },
    {
      jmdictSeq: 1244890,
      lemma: '勤務',
      reading: 'きんむ',
      romaji: 'kinmu',
      kanjiForms: ['勤務'],
      kanaForms: ['きんむ'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['làm việc', 'công tác'],
      meaningsEn: ['service', 'duty', 'work'],
      jlptLevel: 'N3',
      frequencyRank: 1280,
    },
    {
      jmdictSeq: 1432940,
      lemma: '通勤',
      reading: 'つうきん',
      romaji: 'tsuukin',
      kanjiForms: ['通勤'],
      kanaForms: ['つうきん'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['đi làm', 'di chuyển đi làm'],
      meaningsEn: ['commuting to work'],
      jlptLevel: 'N3',
      frequencyRank: 1360,
    },
    {
      jmdictSeq: 1315840,
      lemma: '時間',
      reading: 'じかん',
      romaji: 'jikan',
      kanjiForms: ['時間'],
      kanaForms: ['じかん'],
      partOfSpeech: ['n'],
      meaningsVi: ['thời gian', 'tiếng đồng hồ'],
      meaningsEn: ['time', 'hour'],
      jlptLevel: 'N5',
      frequencyRank: 75,
    },
    {
      jmdictSeq: 1164830,
      lemma: '一方',
      reading: 'いっぽう',
      romaji: 'ippou',
      kanjiForms: ['一方'],
      kanaForms: ['いっぽう'],
      partOfSpeech: ['n', 'conj'],
      meaningsVi: ['mặt khác', 'một phía'],
      meaningsEn: ['on the other hand', 'one side'],
      jlptLevel: 'N3',
      frequencyRank: 580,
    },
    {
      jmdictSeq: 1495740,
      lemma: '不足',
      reading: 'ふそく',
      romaji: 'fusoku',
      kanjiForms: ['不足'],
      kanaForms: ['ふそく'],
      partOfSpeech: ['n', 'vs', 'adj-na'],
      meaningsVi: ['thiếu hụt', 'không đủ'],
      meaningsEn: ['insufficiency', 'shortage', 'lack'],
      jlptLevel: 'N3',
      frequencyRank: 1110,
    },
    {
      jmdictSeq: 1196840,
      lemma: '課題',
      reading: 'かだい',
      romaji: 'kadai',
      kanjiForms: ['課題'],
      kanaForms: ['かだい'],
      partOfSpeech: ['n'],
      meaningsVi: ['thách thức', 'vấn đề cần giải quyết', 'bài tập'],
      meaningsEn: ['issue', 'challenge', 'assignment'],
      jlptLevel: 'N3',
      frequencyRank: 890,
    },
    {
      jmdictSeq: 1436670,
      lemma: '定期的',
      reading: 'ていきてき',
      romaji: 'teikiteki',
      kanjiForms: ['定期的'],
      kanaForms: ['ていきてき'],
      partOfSpeech: ['adj-na'],
      meaningsVi: ['định kỳ', 'thường xuyên theo chu kỳ'],
      meaningsEn: ['periodic', 'regular'],
      jlptLevel: 'N2',
      frequencyRank: 1790,
    },
    {
      jmdictSeq: 1199060,
      lemma: '会議',
      reading: 'かいぎ',
      romaji: 'kaigi',
      kanjiForms: ['会議'],
      kanaForms: ['かいぎ'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['cuộc họp', 'hội nghị'],
      meaningsEn: ['meeting', 'conference'],
      jlptLevel: 'N4',
      frequencyRank: 410,
    },
    {
      jmdictSeq: 1384780,
      lemma: '設ける',
      reading: 'もうける',
      romaji: 'moukeru',
      kanjiForms: ['設ける'],
      kanaForms: ['もうける'],
      partOfSpeech: ['v1', 'vt'],
      meaningsVi: ['thiết lập', 'sắp xếp', 'tổ chức'],
      meaningsEn: ['to establish', 'to set up', 'to provide'],
      jlptLevel: 'N2',
      frequencyRank: 1650,
    },
    {
      jmdictSeq: 1236990,
      lemma: '業務',
      reading: 'ぎょうむ',
      romaji: 'gyoumu',
      kanjiForms: ['業務'],
      kanaForms: ['ぎょうむ'],
      partOfSpeech: ['n'],
      meaningsVi: ['nghiệp vụ', 'công việc chuyên môn'],
      meaningsEn: ['business', 'operations', 'duties'],
      jlptLevel: 'N2',
      frequencyRank: 1320,
    },
    {
      jmdictSeq: 1375680,
      lemma: '正確',
      reading: 'せいかく',
      romaji: 'seikaku',
      kanjiForms: ['正確'],
      kanaForms: ['せいかく'],
      partOfSpeech: ['adj-na', 'n'],
      meaningsVi: ['chính xác', 'đúng đắn'],
      meaningsEn: ['accurate', 'precise', 'exact'],
      jlptLevel: 'N3',
      frequencyRank: 1050,
    },
    {
      jmdictSeq: 1272270,
      lemma: '工夫',
      reading: 'くふう',
      romaji: 'kufuu',
      kanjiForms: ['工夫'],
      kanaForms: ['くふう'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['sáng kiến', 'tìm cách khéo léo'],
      meaningsEn: ['device', 'ingenuity', 'scheme'],
      jlptLevel: 'N3',
      frequencyRank: 1240,
    },
    {
      jmdictSeq: 1234040,
      lemma: '求める',
      reading: 'もとめる',
      romaji: 'motomeru',
      kanjiForms: ['求める'],
      kanaForms: ['もとめる'],
      partOfSpeech: ['v1', 'vt'],
      meaningsVi: ['yêu cầu', 'tìm kiếm', 'đòi hỏi'],
      meaningsEn: ['to seek', 'to demand', 'to require'],
      jlptLevel: 'N3',
      frequencyRank: 530,
    },
    {
      jmdictSeq: 1289400,
      lemma: '今後',
      reading: 'こんご',
      romaji: 'kongo',
      kanjiForms: ['今後'],
      kanaForms: ['こんご'],
      partOfSpeech: ['n', 'adv'],
      meaningsVi: ['từ nay về sau', 'trong tương lai'],
      meaningsEn: ['from now on', 'hereafter'],
      jlptLevel: 'N3',
      frequencyRank: 630,
    },
    {
      jmdictSeq: 1411420,
      lemma: '多様化',
      reading: 'たようか',
      romaji: 'tayouka',
      kanjiForms: ['多様化'],
      kanaForms: ['たようか'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['sự đa dạng hóa'],
      meaningsEn: ['diversification'],
      jlptLevel: 'N2',
      frequencyRank: 2290,
    },
    {
      jmdictSeq: 1378870,
      lemma: '生産性',
      reading: 'せいさんせい',
      romaji: 'seisansei',
      kanjiForms: ['生産性'],
      kanaForms: ['せいさんせい'],
      partOfSpeech: ['n'],
      meaningsVi: ['năng suất'],
      meaningsEn: ['productivity'],
      jlptLevel: 'N2',
      frequencyRank: 2180,
    },
    {
      jmdictSeq: 1322450,
      lemma: '社員',
      reading: 'しゃいん',
      romaji: 'shain',
      kanjiForms: ['社員'],
      kanaForms: ['しゃいん'],
      partOfSpeech: ['n'],
      meaningsVi: ['nhân viên công ty'],
      meaningsEn: ['company employee'],
      jlptLevel: 'N4',
      frequencyRank: 740,
    },
    {
      jmdictSeq: 1526920,
      lemma: '満足度',
      reading: 'まんぞくど',
      romaji: 'manzokudo',
      kanjiForms: ['満足度'],
      kanaForms: ['まんぞくど'],
      partOfSpeech: ['n'],
      meaningsVi: ['mức độ hài lòng'],
      meaningsEn: ['level of satisfaction'],
      jlptLevel: 'N2',
      frequencyRank: 2340,
    },
    {
      jmdictSeq: 1555710,
      lemma: '両立',
      reading: 'りょうりつ',
      romaji: 'ryouritsu',
      kanjiForms: ['両立'],
      kanaForms: ['りょうりつ'],
      partOfSpeech: ['n', 'vs'],
      meaningsVi: ['dung hòa', 'cân bằng cả hai mặt'],
      meaningsEn: ['compatibility', 'coexistence', 'balancing both'],
      jlptLevel: 'N2',
      frequencyRank: 2090,
    },
    {
      jmdictSeq: 1380280,
      lemma: '制度',
      reading: 'せいど',
      romaji: 'seido',
      kanjiForms: ['制度'],
      kanaForms: ['せいど'],
      partOfSpeech: ['n'],
      meaningsVi: ['chế độ', 'hệ thống quy định'],
      meaningsEn: ['system', 'institution', 'policy'],
      jlptLevel: 'N3',
      frequencyRank: 780,
    },
    {
      jmdictSeq: 1495230,
      lemma: '不可欠',
      reading: 'ふかけつ',
      romaji: 'fukaketsu',
      kanjiForms: ['不可欠'],
      kanaForms: ['ふかけつ'],
      partOfSpeech: ['adj-na', 'n'],
      meaningsVi: ['không thể thiếu', 'thiết yếu'],
      meaningsEn: ['indispensable', 'essential'],
      jlptLevel: 'N2',
      frequencyRank: 1960,
    },
  ];

  for (const d of readingDictSamples) {
    const entry = await prisma.dictEntry.upsert({
      where: { jmdictSeq: d.jmdictSeq },
      update: {
        lemma: d.lemma,
        reading: d.reading,
        romaji: d.romaji,
        kanjiForms: d.kanjiForms,
        kanaForms: d.kanaForms,
        partOfSpeech: d.partOfSpeech,
        meaningsVi: d.meaningsVi,
        meaningsEn: d.meaningsEn,
        jlptLevel: d.jlptLevel,
        frequencyRank: d.frequencyRank,
      },
      create: d,
    });
    dictByLemma.set(entry.lemma, entry.id);
  }

  // 3. Kanji Entries (16 items across N5–N2)
  const kanjiSamples = [
    // N5
    {
      character: '食',
      hanViet: 'THỰC',
      meaningVi: 'ăn, thực phẩm',
      onyomi: ['ショク', 'ジキ'],
      kunyomi: ['た.べる', 'く.う'],
      strokeCount: 9,
      radicals: ['食'],
      jlptLevel: 'N5',
    },
    {
      character: '学',
      hanViet: 'HỌC',
      meaningVi: 'học tập, khoa học',
      onyomi: ['ガク'],
      kunyomi: ['まな.ぶ'],
      strokeCount: 8,
      radicals: ['子', '⺍'],
      jlptLevel: 'N5',
    },
    {
      character: '電',
      hanViet: 'ĐIỆN',
      meaningVi: 'điện, tia chớp',
      onyomi: ['デン'],
      kunyomi: [],
      strokeCount: 13,
      radicals: ['雨', '电'],
      jlptLevel: 'N5',
    },
    {
      character: '飲',
      hanViet: 'ẨM',
      meaningVi: 'uống',
      onyomi: ['イン'],
      kunyomi: ['の.む'],
      strokeCount: 12,
      radicals: ['飠', '欠'],
      jlptLevel: 'N5',
    },
    // N4
    {
      character: '便',
      hanViet: 'TIỆN',
      meaningVi: 'tiện lợi, thư tín, chuyến bay',
      onyomi: ['ベン', 'ビン'],
      kunyomi: ['たよ.り'],
      strokeCount: 9,
      radicals: ['亻', '更'],
      jlptLevel: 'N4',
    },
    {
      character: '験',
      hanViet: 'NGHIỆM',
      meaningVi: 'kiểm nghiệm, trải nghiệm, kỳ thi',
      onyomi: ['ケン', 'ゲン'],
      kunyomi: ['ため.す'],
      strokeCount: 18,
      radicals: ['馬', '僉'],
      jlptLevel: 'N4',
    },
    {
      character: '準',
      hanViet: 'CHUẨN',
      meaningVi: 'tiêu chuẩn, chuẩn bị',
      onyomi: ['ジュン'],
      kunyomi: ['なぞら.える'],
      strokeCount: 13,
      radicals: ['氵', '隹', '十'],
      jlptLevel: 'N4',
    },
    {
      character: '説',
      hanViet: 'THUYẾT',
      meaningVi: 'giải thích, học thuyết',
      onyomi: ['セツ', 'ゼイ'],
      kunyomi: ['と.く'],
      strokeCount: 14,
      radicals: ['言', '兌'],
      jlptLevel: 'N4',
    },
    // N3
    {
      character: '習',
      hanViet: 'TẬP',
      meaningVi: 'học tập, luyện tập, thói quen',
      onyomi: ['シュウ'],
      kunyomi: ['なら.う'],
      strokeCount: 11,
      radicals: ['羽', '白'],
      jlptLevel: 'N3',
    },
    {
      character: '響',
      hanViet: 'HƯỞNG',
      meaningVi: 'vang vọng, ảnh hưởng',
      onyomi: ['キョウ'],
      kunyomi: ['ひび.く'],
      strokeCount: 20,
      radicals: ['郷', '音'],
      jlptLevel: 'N3',
    },
    {
      character: '決',
      hanViet: 'QUYẾT',
      meaningVi: 'quyết định, giải quyết',
      onyomi: ['ケツ'],
      kunyomi: ['き.める', 'き.まる'],
      strokeCount: 7,
      radicals: ['氵', '夬'],
      jlptLevel: 'N3',
    },
    {
      character: '確',
      hanViet: 'XÁC',
      meaningVi: 'chắc chắn, xác thực',
      onyomi: ['カク'],
      kunyomi: ['たし.か', 'たし.かめる'],
      strokeCount: 15,
      radicals: ['石', '隺'],
      jlptLevel: 'N3',
    },
    // N2
    {
      character: '導',
      hanViet: 'ĐẠO',
      meaningVi: 'dẫn dắt, chỉ đạo, đưa vào',
      onyomi: ['ドウ'],
      kunyomi: ['みちび.く'],
      strokeCount: 15,
      radicals: ['道', '寸'],
      jlptLevel: 'N2',
    },
    {
      character: '捗',
      hanViet: 'BỘ',
      meaningVi: 'tiến triển, thuận lợi',
      onyomi: ['チョク', 'ホ'],
      kunyomi: ['はかど.る'],
      strokeCount: 10,
      radicals: ['扌', '歩'],
      jlptLevel: 'N2',
    },
    {
      character: '改',
      hanViet: 'CẢI',
      meaningVi: 'sửa đổi, cải tiến',
      onyomi: ['カイ'],
      kunyomi: ['あらた.める', 'あらた.まる'],
      strokeCount: 7,
      radicals: ['己', '攵'],
      jlptLevel: 'N2',
    },
    {
      character: '削',
      hanViet: 'TƯỚC',
      meaningVi: 'gọt, cắt giảm',
      onyomi: ['サク'],
      kunyomi: ['けず.る'],
      strokeCount: 9,
      radicals: ['肖', '刂'],
      jlptLevel: 'N2',
    },
  ];

  for (const k of kanjiSamples) {
    await prisma.kanjiEntry.upsert({
      where: { character: k.character },
      update: {
        hanViet: k.hanViet,
        meaningVi: k.meaningVi,
        onyomi: k.onyomi,
        kunyomi: k.kunyomi,
        strokeCount: k.strokeCount,
        radicals: k.radicals,
        jlptLevel: k.jlptLevel,
        svgPathKey: kanjiSvgKey(k.character),
      },
      create: {
        ...k,
        svgPathKey: kanjiSvgKey(k.character),
      },
    });
  }

  // 4. Grammar Points (10 items across N5–N2)
  const grammarSamples = [
    // N5
    {
      slug: 'n5-masu-form',
      title: '〜ます / 〜ません (Thể lịch sự hiện tại & tương lai)',
      structure: 'Động từ bỏ đuôi + ます (khẳng định) / ません (phủ định)',
      meaningVi: 'Diễn tả hành động thói quen hoặc dự định ở thể lịch sự.',
      explanationVi:
        'Thể ます là dạng cơ bản nhất trong giao tiếp lịch sự (Teineigo). Dùng để mô tả thói quen hằng ngày hoặc hành động sẽ xảy ra trong tương lai.',
      jlptLevel: 'N5',
      examplesJson: [
        { jp: '毎日朝ごはんを食べます。', vi: 'Mỗi ngày tôi đều ăn sáng.' },
        { jp: '夜はコーヒーを飲みません。', vi: 'Buổi tối tôi không uống cà phê.' },
      ],
    },
    {
      slug: 'n5-te-imasu',
      title: '〜ています (Đang diễn ra / Thói quen lặp lại)',
      structure: 'V-て + います',
      meaningVi: 'Đang làm gì đó hoặc diễn tả trạng thái/thói quen kéo dài.',
      explanationVi:
        'Dùng với động từ hành động để chỉ việc đang diễn ra ngay lúc nói, hoặc chỉ thói quen lặp lại thường xuyên (ví dụ: mỗi ngày đều luyện Kanji).',
      jlptLevel: 'N5',
      examplesJson: [
        { jp: '今、図書館で勉強しています。', vi: 'Bây giờ tôi đang học ở thư viện.' },
        { jp: '毎日電車で学校へ通っています。', vi: 'Mỗi ngày tôi đều đi học bằng tàu điện.' },
      ],
    },
    // N4
    {
      slug: 'n4-koto-ga-dekiru',
      title: '〜ことができる (Có thể làm gì)',
      structure: 'V-る (thể từ điển) + ことができる / できます',
      meaningVi: 'Diễn tả khả năng hoặc sự cho phép làm một việc gì đó.',
      explanationVi:
        'Cấu trúc trang trọng và rõ ràng hơn so với thể khả năng rút gọn. Thường dùng trong bài giới thiệu bản thân hoặc thông báo quy định.',
      jlptLevel: 'N4',
      examplesJson: [
        { jp: '日本語で簡単に説明することができます。', vi: 'Tôi có thể giải thích đơn giản bằng tiếng Nhật.' },
        { jp: 'このアプリで漢字を練習することができます。', vi: 'Bạn có thể luyện Kanji bằng ứng dụng này.' },
      ],
    },
    {
      slug: 'n4-te-oku',
      title: '〜ておく (Làm sẵn trước)',
      structure: 'V-て + おく / おきます',
      meaningVi: 'Làm chuẩn bị trước điều gì đó cho mục đích sắp tới.',
      explanationVi:
        'Nhấn mạnh hành động hoàn tất trước một mốc thời gian hoặc sự kiện để mọi thứ sẵn sàng. Trong văn nói thường rút gọn thành 〜とく.',
      jlptLevel: 'N4',
      examplesJson: [
        { jp: '会議の前に資料を準備しておきます。', vi: 'Tôi sẽ chuẩn bị sẵn tài liệu trước cuộc họp.' },
        { jp: 'ホテルを予約しておきました。', vi: 'Tôi đã đặt sẵn khách sạn rồi.' },
      ],
    },
    // N3
    {
      slug: 'n3-you-ni-naru',
      title: '〜ようになる (Trở nên có thể / Dần hình thành thói quen)',
      structure: 'V-る / V-ない + ようになる',
      meaningVi: 'Diễn tả sự biến đổi trạng thái hoặc năng lực theo thời gian.',
      explanationVi:
        'Thường đi kèm động từ thể khả năng để chỉ việc từ không làm được chuyển sang làm được, hoặc hình thành một thói quen mới.',
      jlptLevel: 'N3',
      examplesJson: [
        { jp: '毎日復習して、漢字が読めるようになりました。', vi: 'Nhờ ôn mỗi ngày nên tôi đã dần đọc được Kanji.' },
        { jp: '早起きする習慣がつくようになった。', vi: 'Tôi đã dần hình thành thói quen dậy sớm.' },
      ],
    },
    {
      slug: 'n3-koto-ni-suru',
      title: '〜ことにする (Quyết định làm gì)',
      structure: 'V-る / V-ない + ことにする',
      meaningVi: 'Diễn tả quyết định xuất phát từ ý chí cá nhân của người nói.',
      explanationVi:
        'Phân biệt với 〜ことになる (quyết định khách quan/từ bên ngoài). Khi dùng 〜ことにしている thì mang nghĩa duy trì một nguyên tắc/thói quen tự đặt ra.',
      jlptLevel: 'N3',
      examplesJson: [
        { jp: '来月のJLPT N3に参加することにしました。', vi: 'Tôi quyết định sẽ tham gia kỳ thi JLPT N3 tháng sau.' },
        { jp: '寝る前に必ず15枚復習することにしています。', vi: 'Tôi luôn giữ thói quen ôn 15 thẻ trước khi ngủ.' },
      ],
    },
    // N2
    {
      slug: 'n2-ippou-de',
      title: '〜一方で (Mặt khác / Trong khi đó)',
      structure: 'Thể thông thường + 一方で / Nである + 一方で',
      meaningVi: 'Đặt hai mặt đối lập hoặc hai xu hướng song song cạnh nhau.',
      explanationVi:
        'Rất phổ biến trong văn báo chí và đọc hiểu JLPT N2 để phân tích hai khía cạnh (ưu điểm và nhược điểm) của cùng một hiện tượng.',
      jlptLevel: 'N2',
      examplesJson: [
        {
          jp: '在宅勤務で通勤時間が削減される一方、コミュニケーション不足も課題となっている。',
          vi: 'Một mặt làm việc tại nhà giúp cắt giảm thời gian đi lại, mặt khác thiếu giao tiếp cũng trở thành vấn đề.',
        },
        {
          jp: '新システムの導入は効率を上げる一方で、初期コストがかかる。',
          vi: 'Việc áp dụng hệ thống mới một mặt tăng hiệu suất, nhưng mặt khác tốn chi phí ban đầu.',
        },
      ],
    },
    {
      slug: 'n2-ni-kansuru',
      title: '〜に関して / 〜に関する (Liên quan đến)',
      structure: 'N + に関して（は） / N + に関する + N',
      meaningVi: 'Đề cập trang trọng đến một chủ đề hoặc phạm vi vấn đề.',
      explanationVi:
        'Trang trọng hơn 〜について, thường xuất hiện trong báo cáo công sở, email thương mại và bài đọc học thuật N2.',
      jlptLevel: 'N2',
      examplesJson: [
        {
          jp: '業務改善に関する提案をまとめました。',
          vi: 'Tôi đã tổng hợp các đề xuất liên quan đến việc cải thiện nghiệp vụ.',
        },
        {
          jp: '進捗に関して、1点確認したいことがあります。',
          vi: 'Liên quan đến tiến độ, có 1 điểm tôi muốn xác nhận.',
        },
      ],
    },
    {
      slug: 'n2-kenjougo-itasu',
      title: 'お／ご〜いたします (Khiêm nhường ngữ chuẩn công sở)',
      structure: 'お + V-ます(bỏ ます) + いたします / ご + Danh động từ + いたします',
      meaningVi: 'Hạ thấp hành động của bản thân để bày tỏ sự tôn trọng với cấp trên/khách hàng.',
      explanationVi:
        'Mẫu kính ngữ cốt lõi cho JLPT N2 và giao tiếp doanh nghiệp Nhật Bản (ví dụ: ご報告いたします, ご確認いたします).',
      jlptLevel: 'N2',
      examplesJson: [
        {
          jp: '今週の進捗をご報告いたします。',
          vi: 'Tôi xin phép báo cáo tiến độ tuần này ạ.',
        },
        {
          jp: 'すぐに状況を把握し、改めてご連絡いたします。',
          vi: 'Tôi sẽ nắm bắt tình hình ngay và xin phép liên hệ lại sau ạ.',
        },
      ],
    },
  ];

  const grammarBySlug = new Map<string, string>();
  for (const g of grammarSamples) {
    const row = await prisma.grammarPoint.upsert({
      where: { slug: g.slug },
      update: {
        title: g.title,
        structure: g.structure,
        meaningVi: g.meaningVi,
        explanationVi: g.explanationVi,
        jlptLevel: g.jlptLevel,
        examplesJson: g.examplesJson,
      },
      create: g,
    });
    grammarBySlug.set(row.slug, row.id);
  }

  // 5. JLPT N5–N2 Courses, Units, 2 Lessons per level + lesson_items + quizJson
  const coursesSpec = [
    {
      code: 'JLPT-N5',
      title: 'JLPT N5 — Nền tảng Tiếng Nhật Sơ cấp',
      description:
        'Từ vựng cốt lõi, 100+ Kanji căn bản, trợ từ và mẫu câu giao tiếp hàng ngày.',
      jlptLevel: 'N5',
      sortOrder: 1,
      lessons: [
        {
          sortOrder: 1,
          title: 'Bài 1: Sinh hoạt hằng ngày & Động từ thể ます',
          lessonType: 'mixed',
          estimatedMinutes: 15,
          vocabWords: ['食べる', '毎日', '飲む'],
          kanjiChars: ['食', '飲'],
          grammarSlugs: ['n5-masu-form'],
          quizJson: [
            {
              id: 'n5-l1-q1',
              prompt: 'Từ 「食べる」 có cách đọc Hiragana đúng là gì?',
              options: ['たべる', 'のむ', 'みる', 'いく'],
              correctOptionIndex: 0,
              explanationVi: '食べる (THỰC) đọc là たべる, mang nghĩa "ăn".',
            },
            {
              id: 'n5-l1-q2',
              prompt: 'Chọn nghĩa đúng của từ 「毎日 (まいにち)」:',
              options: ['Hôm qua', 'Mỗi ngày', 'Tuần sau', 'Buổi sáng'],
              correctOptionIndex: 1,
              explanationVi: '毎日 (まいにち) nghĩa là "mỗi ngày / hằng ngày".',
            },
            {
              id: 'n5-l1-q3',
              prompt: 'Hoàn thành câu: 「朝は温かいお茶を＿＿＿。」',
              options: ['食べます', '飲みます', '行きます', '見ます'],
              correctOptionIndex: 1,
              explanationVi: 'お茶 (trà) đi với động từ 飲みます (uống).',
            },
          ],
        },
        {
          sortOrder: 2,
          title: 'Bài 2: Trường học, Di chuyển & Mẫu câu 〜ています',
          lessonType: 'mixed',
          estimatedMinutes: 15,
          vocabWords: ['図書館', '学校', '電車'],
          kanjiChars: ['学', '電'],
          grammarSlugs: ['n5-te-imasu'],
          quizJson: [
            {
              id: 'n5-l2-q1',
              prompt: '「図書館」 đọc là gì và có nghĩa là gì?',
              options: [
                'としょかん — Thư viện',
                'がっこう — Trường học',
                'でんしゃ — Tàu điện',
                'びょういん — Bệnh viện',
              ],
              correctOptionIndex: 0,
              explanationVi: '図書館 (としょかん - ĐỒ THƯ QUÁN) nghĩa là thư viện.',
            },
            {
              id: 'n5-l2-q2',
              prompt: 'Âm Hán Việt của chữ 「学」 là gì?',
              options: ['ĐIỆN', 'HỌC', 'THỰC', 'TẬP'],
              correctOptionIndex: 1,
              explanationVi: '学 có âm Hán Việt là HỌC (trong 学校, 学生).',
            },
            {
              id: 'n5-l2-q3',
              prompt: 'Mẫu câu 「V-て + います」 dùng để diễn tả điều gì?',
              options: [
                'Hành động đã kết thúc trong quá khứ',
                'Hành động đang diễn ra hoặc thói quen kéo dài',
                'Lời cấm đoán nghiêm ngặt',
                'Thể bị động',
              ],
              correctOptionIndex: 1,
              explanationVi: 'V-ています diễn tả hành động đang diễn ra hoặc thói quen lặp lại.',
            },
          ],
        },
      ],
    },
    {
      code: 'JLPT-N4',
      title: 'JLPT N4 — Giao tiếp & Ngữ pháp Sơ trung cấp',
      description:
        'Thể khả năng, thể bị động/sai khiến, 300+ Kanji và đọc hiểu đoạn ngắn.',
      jlptLevel: 'N4',
      sortOrder: 2,
      lessons: [
        {
          sortOrder: 1,
          title: 'Bài 1: Kinh nghiệm, Khả năng & 〜ことができる',
          lessonType: 'mixed',
          estimatedMinutes: 18,
          vocabWords: ['便利', '経験', '説明'],
          kanjiChars: ['便', '験'],
          grammarSlugs: ['n4-koto-ga-dekiru'],
          quizJson: [
            {
              id: 'n4-l1-q1',
              prompt: 'Từ 「便利 (べんり)」 thuộc loại tính từ nào?',
              options: ['Tính từ đuôi い', 'Tính từ đuôi な', 'Động từ nhóm 1', 'Phó từ'],
              correctOptionIndex: 1,
              explanationVi: '便利 là tính từ đuôi な (な-adjective), nghĩa là tiện lợi.',
            },
            {
              id: 'n4-l1-q2',
              prompt: 'Cách đọc đúng của 「経験」 là gì?',
              options: ['けいけん', 'せつめい', 'じゅんび', 'やくそく'],
              correctOptionIndex: 0,
              explanationVi: '経験 (KINH NGHIỆM) đọc là けいけん.',
            },
            {
              id: 'n4-l1-q3',
              prompt: 'Động từ đứng trước 「ことができる」 chia ở thể nào?',
              options: ['Thể て', 'Thể た', 'Thể từ điển (V-る)', 'Thể ます'],
              correctOptionIndex: 2,
              explanationVi: 'Cấu trúc chuẩn: V-る (thể từ điển) + ことができる.',
            },
          ],
        },
        {
          sortOrder: 2,
          title: 'Bài 2: Chuẩn bị kế hoạch & Mẫu câu 〜ておく',
          lessonType: 'mixed',
          estimatedMinutes: 18,
          vocabWords: ['準備', '約束', '届ける'],
          kanjiChars: ['準', '説'],
          grammarSlugs: ['n4-te-oku'],
          quizJson: [
            {
              id: 'n4-l2-q1',
              prompt: 'Mẫu câu 「〜ておく」 mang sắc thái ý nghĩa gì?',
              options: [
                'Làm thử xem sao',
                'Làm sẵn trước để chuẩn bị cho việc sắp tới',
                'Lỡ làm hỏng việc gì đó',
                'Vừa mới làm xong',
              ],
              correctOptionIndex: 1,
              explanationVi: 'V-ておく diễn tả hành động chuẩn bị sẵn trước.',
            },
            {
              id: 'n4-l2-q2',
              prompt: 'Chọn từ phù hợp: 「旅行の前に荷物を＿＿＿しておきます。」',
              options: ['準備', '説明', '約束', '便利'],
              correctOptionIndex: 0,
              explanationVi: '準備 (じゅんび) nghĩa là chuẩn bị (hành lý).',
            },
            {
              id: 'n4-l2-q3',
              prompt: 'Nghĩa của động từ 「届ける (とどける)」 là gì?',
              options: ['Đánh mất', 'Giao đến, gửi tới', 'Hủy bỏ', 'Quên mất'],
              correctOptionIndex: 1,
              explanationVi: '届ける nghĩa là giao đến, gửi tới (hoặc trình báo).',
            },
          ],
        },
      ],
    },
    {
      code: 'JLPT-N3',
      title: 'JLPT N3 — Tiền Trung cấp & Đời sống Nhật Bản',
      description:
        '650+ Kanji, sắc thái ngữ pháp trung cấp, đọc báo ngắn và luyện Shadowing tự nhiên.',
      jlptLevel: 'N3',
      sortOrder: 3,
      lessons: [
        {
          sortOrder: 1,
          title: 'Bài 1: Thói quen học tập & Biến đổi 〜ようになる',
          lessonType: 'mixed',
          estimatedMinutes: 20,
          vocabWords: ['習慣', '影響', '努力'],
          kanjiChars: ['習', '響'],
          grammarSlugs: ['n3-you-ni-naru'],
          quizJson: [
            {
              id: 'n3-l1-q1',
              prompt: 'Cách đọc đúng của 「習慣」 là gì?',
              options: ['しゅうかん', 'えいきょう', 'どりょく', 'かいけつ'],
              correctOptionIndex: 0,
              explanationVi: '習慣 (TẬP QUÁN) đọc là しゅうかん, nghĩa là thói quen.',
            },
            {
              id: 'n3-l1-q2',
              prompt: '「影響を与える」 có nghĩa tiếng Việt là gì?',
              options: ['Tạo thói quen', 'Gây ảnh hưởng', 'Giải quyết vấn đề', 'Xác nhận nội dung'],
              correctOptionIndex: 1,
              explanationVi: '影響 (えいきょう - ẢNH HƯỞNG) + を与える = gây ảnh hưởng.',
            },
            {
              id: 'n3-l1-q3',
              prompt: 'Hoàn thành câu: 「毎日練習して、漢字が読める＿＿＿。」',
              options: ['ようになりました', 'ことにしました', 'ておきました', 'はずです'],
              correctOptionIndex: 0,
              explanationVi: 'V(khả năng) + ようになる diễn tả sự thay đổi năng lực theo thời gian.',
            },
          ],
        },
        {
          sortOrder: 2,
          title: 'Bài 2: Giải quyết vấn đề & Quyết định 〜ことにする',
          lessonType: 'mixed',
          estimatedMinutes: 20,
          vocabWords: ['解決', '確認', '参加'],
          kanjiChars: ['決', '確'],
          grammarSlugs: ['n3-koto-ni-suru'],
          quizJson: [
            {
              id: 'n3-l2-q1',
              prompt: 'Âm Hán Việt và nghĩa của 「確認 (かくにん)」 là gì?',
              options: [
                'XÁC NHẬN — kiểm tra lại, xác nhận',
                'GIẢI QUYẾT — tháo gỡ vấn đề',
                'THAM GIA — góp mặt vào sự kiện',
                'NỖ LỰC — cố gắng hết mình',
              ],
              correctOptionIndex: 0,
              explanationVi: '確認 (かくにん) là XÁC NHẬN, rất hay dùng trong công việc và đời sống.',
            },
            {
              id: 'n3-l2-q2',
              prompt: '「〜ことにする」 khác 「〜ことになる」 ở điểm nào?',
              options: [
                'ことにする là quyết định do chính bản thân lựa chọn',
                'ことにする là quyết định bắt buộc từ cấp trên',
                'Hai cấu trúc hoàn toàn giống nhau',
                'ことにする chỉ dùng cho quá khứ',
              ],
              correctOptionIndex: 0,
              explanationVi: '〜ことにする thể hiện ý chí chủ động của người nói.',
            },
            {
              id: 'n3-l2-q3',
              prompt: 'Chọn từ đúng: 「チームで話し合って問題を＿＿＿しました。」',
              options: ['解決', '習慣', '影響', '便利'],
              correctOptionIndex: 0,
              explanationVi: '問題を解決する = giải quyết vấn đề.',
            },
          ],
        },
      ],
    },
    {
      code: 'JLPT-N2',
      title: 'JLPT N2 — Trung cấp, Công sở & Kính ngữ (Keigo)',
      description:
        '1000+ Kanji, ngữ pháp văn viết/báo chí, kính ngữ thương mại và đề thi thử chuẩn N2.',
      jlptLevel: 'N2',
      sortOrder: 4,
      lessons: [
        {
          sortOrder: 1,
          title: 'Bài 1: Chuyển đổi số & Cấu trúc đối chiếu 〜一方で',
          lessonType: 'mixed',
          estimatedMinutes: 25,
          vocabWords: ['導入', '削減', '改善'],
          kanjiChars: ['導', '削'],
          grammarSlugs: ['n2-ippou-de'],
          quizJson: [
            {
              id: 'n2-l1-q1',
              prompt: 'Cách đọc đúng của từ N2 「導入」 là gì?',
              options: ['どうにゅう', 'とうにゅう', 'どういり', 'さくげん'],
              correctOptionIndex: 0,
              explanationVi: '導入 (ĐẠO NHẬP) đọc là どうにゅう, nghĩa là áp dụng / đưa vào sử dụng.',
            },
            {
              id: 'n2-l1-q2',
              prompt: '「通勤時間が削減された」 có nghĩa là gì?',
              options: [
                'Thời gian đi lại đã tăng gấp đôi',
                'Thời gian đi lại đã được cắt giảm',
                'Thời gian đi lại không thay đổi',
                'Tàu điện bị trễ giờ',
              ],
              correctOptionIndex: 1,
              explanationVi: '削減 (さくげん - TƯỚC GIẢM) nghĩa là cắt giảm.',
            },
            {
              id: 'n2-l1-q3',
              prompt: 'Cấu trúc 「A一方で、B」 dùng khi nào?',
              options: [
                'Khi A là nguyên nhân duy nhất gây ra B',
                'Khi trình bày hai mặt đối lập hoặc song song của cùng sự việc',
                'Khi đưa ra ví dụ liệt kê đơn thuần',
                'Khi bày tỏ sự hối tiếc',
              ],
              correctOptionIndex: 1,
              explanationVi: '〜一方で tương đương "một mặt..., mặt khác..." trong văn viết N2.',
            },
          ],
        },
        {
          sortOrder: 2,
          title: 'Bài 2: Báo cáo tiến độ & Khiêm nhường ngữ (Keigo)',
          lessonType: 'mixed',
          estimatedMinutes: 25,
          vocabWords: ['進捗', '提案', '把握'],
          kanjiChars: ['捗', '改'],
          grammarSlugs: ['n2-ni-kansuru', 'n2-kenjougo-itasu'],
          quizJson: [
            {
              id: 'n2-l2-q1',
              prompt: 'Từ công sở 「進捗 (しんちょく)」 mang nghĩa nào?',
              options: ['Tiến độ công việc', 'Ngân sách dự án', 'Hợp đồng lao động', 'Kỳ nghỉ phép'],
              correctOptionIndex: 0,
              explanationVi: '進捗 (TIẾN BỘ) nghĩa là tiến độ, mức độ tiến triển công việc.',
            },
            {
              id: 'n2-l2-q2',
              prompt: 'Câu nào dùng Khiêm nhường ngữ (Kenjougo) đúng chuẩn khi báo cáo sếp?',
              options: [
                '今週の進捗をご報告いたします。',
                '今週の進捗をご報告なさいます。',
                '今週の進捗を報告されます。',
                '今週の進捗を報告してあげます。',
              ],
              correctOptionIndex: 0,
              explanationVi: 'ご + Danh động từ + いたします là mẫu khiêm nhường ngữ chuẩn mực.',
            },
            {
              id: 'n2-l2-q3',
              prompt: '「課題を正確に把握する」 có nghĩa là gì?',
              options: [
                'Bỏ qua vấn đề tồn đọng',
                'Nắm bắt chính xác vấn đề',
                'Đề xuất cắt giảm nhân sự',
                'Hoãn lịch họp sang tuần sau',
              ],
              correctOptionIndex: 1,
              explanationVi: '把握 (はあく - BẢ ÁC) nghĩa là nắm bắt, hiểu rõ tình hình.',
            },
          ],
        },
      ],
    },
  ];

  for (const c of coursesSpec) {
    const course = await prisma.course.upsert({
      where: { code: c.code },
      update: {
        title: c.title,
        description: c.description,
        jlptLevel: c.jlptLevel,
        sortOrder: c.sortOrder,
      },
      create: {
        code: c.code,
        title: c.title,
        description: c.description,
        jlptLevel: c.jlptLevel,
        sortOrder: c.sortOrder,
      },
    });

    let unit = await prisma.unit.findFirst({
      where: { courseId: course.id, sortOrder: 1 },
    });
    if (!unit) {
      unit = await prisma.unit.create({
        data: {
          courseId: course.id,
          title: `Chương 1: Nền tảng cốt lõi ${c.jlptLevel}`,
          description: `Chinh phục từ vựng, Kanji và ngữ pháp trọng tâm cấp ${c.jlptLevel} kèm mini-quiz.`,
          sortOrder: 1,
        },
      });
    } else {
      unit = await prisma.unit.update({
        where: { id: unit.id },
        data: {
          title: `Chương 1: Nền tảng cốt lõi ${c.jlptLevel}`,
          description: `Chinh phục từ vựng, Kanji và ngữ pháp trọng tâm cấp ${c.jlptLevel} kèm mini-quiz.`,
        },
      });
    }

    for (const lessonSpec of c.lessons) {
      let lesson = await prisma.lesson.findFirst({
        where: { unitId: unit.id, sortOrder: lessonSpec.sortOrder },
      });
      if (!lesson) {
        lesson = await prisma.lesson.create({
          data: {
            unitId: unit.id,
            title: lessonSpec.title,
            lessonType: lessonSpec.lessonType,
            estimatedMinutes: lessonSpec.estimatedMinutes,
            sortOrder: lessonSpec.sortOrder,
            quizJson: lessonSpec.quizJson,
          },
        });
      } else {
        lesson = await prisma.lesson.update({
          where: { id: lesson.id },
          data: {
            title: lessonSpec.title,
            lessonType: lessonSpec.lessonType,
            estimatedMinutes: lessonSpec.estimatedMinutes,
            quizJson: lessonSpec.quizJson,
          },
        });
      }

      // Sync lesson_items idempotently
      let order = 1;
      for (const word of lessonSpec.vocabWords) {
        const vocabId = vocabByWord.get(word);
        if (!vocabId) continue;
        await prisma.lessonItem.upsert({
          where: {
            lessonId_itemType_itemId: {
              lessonId: lesson.id,
              itemType: 'vocab',
              itemId: vocabId,
            },
          },
          update: { sortOrder: order },
          create: {
            lessonId: lesson.id,
            itemType: 'vocab',
            itemId: vocabId,
            sortOrder: order,
          },
        });
        order += 1;
      }

      for (const ch of lessonSpec.kanjiChars) {
        await prisma.lessonItem.upsert({
          where: {
            lessonId_itemType_itemId: {
              lessonId: lesson.id,
              itemType: 'kanji',
              itemId: ch,
            },
          },
          update: { sortOrder: order },
          create: {
            lessonId: lesson.id,
            itemType: 'kanji',
            itemId: ch,
            sortOrder: order,
          },
        });
        order += 1;
      }

      for (const slug of lessonSpec.grammarSlugs) {
        const grammarId = grammarBySlug.get(slug);
        if (!grammarId) continue;
        await prisma.lessonItem.upsert({
          where: {
            lessonId_itemType_itemId: {
              lessonId: lesson.id,
              itemType: 'grammar',
              itemId: grammarId,
            },
          },
          update: { sortOrder: order },
          create: {
            lessonId: lesson.id,
            itemType: 'grammar',
            itemId: grammarId,
            sortOrder: order,
          },
        });
        order += 1;
      }
    }
  }

  // 6. Sample SRS Cards for Learner (4 cards ready for FSRS-5 review)
  const srsSamples = [
    {
      sourceType: 'lesson',
      sourceRefId: 'seed-vocab-taberu',
      frontText: '食べる',
      reading: 'たべる',
      meaningVi: 'ăn',
      contextSentence: '毎日朝ごはんを食べます。',
    },
    {
      sourceType: 'reading',
      sourceRefId: 'seed-vocab-dounyuu',
      frontText: '導入',
      reading: 'どうにゅう',
      meaningVi: 'áp dụng, đưa vào sử dụng',
      contextSentence: '近年、企業のリモートワーク導入が急速に進んでいる。',
    },
    {
      sourceType: 'lesson',
      sourceRefId: 'seed-vocab-toshokan',
      frontText: '図書館',
      reading: 'としょかん',
      meaningVi: 'thư viện',
      contextSentence: '週末は図書館で日本語を勉強します。',
    },
    {
      sourceType: 'lesson',
      sourceRefId: 'seed-vocab-shuukan',
      frontText: '習慣',
      reading: 'しゅうかん',
      meaningVi: 'thói quen, tập quán',
      contextSentence: '毎朝単語を復習する習慣をつけました。',
    },
  ];

  for (const card of srsSamples) {
    const exists = await prisma.srsCard.findFirst({
      where: {
        userId: learner.id,
        sourceType: card.sourceType,
        sourceRefId: card.sourceRefId,
      },
    });
    if (!exists) {
      await prisma.srsCard.create({
        data: {
          userId: learner.id,
          deckId: defaultDeck.id,
          ...card,
        },
      });
    }
  }

  // 7. Smart Reading & Shadowing Articles / Dialogues (4 complete items across N5–N2)
  const readingArticlesSpec = [
    {
      title: 'カフェでの注文',
      titleVi: 'Gọi đồ uống tại quán cà phê',
      jlptLevel: 'N5',
      topic: 'daily_life',
      contentFormat: 'dialogue',
      wordCount: 42,
      sentences: [
        {
          index: 0,
          speaker: '店員',
          text: 'いらっしゃいませ！ご注文はお決まりですか。',
          meaning_vi: 'Xin chào quý khách! Quý khách đã chọn được món chưa ạ?',
          start_ms: 0,
          end_ms: 3200,
        },
        {
          index: 1,
          speaker: '客',
          text: 'ホットコーヒーを一つと、サンドイッチをお願いします。',
          meaning_vi:
            'Cho tôi một ly cà phê nóng và một chiếc bánh mì sandwich ạ.',
          start_ms: 3550,
          end_ms: 7200,
        },
        {
          index: 2,
          speaker: '店員',
          text: '店内で召し上がりますか、それともお持ち帰りですか。',
          meaning_vi: 'Quý khách dùng tại quán hay mang đi ạ?',
          start_ms: 7550,
          end_ms: 11400,
        },
        {
          index: 3,
          speaker: '客',
          text: 'ここで食べます。お水も一ついただけますか。',
          meaning_vi:
            'Tôi ăn ở đây. Cho tôi xin thêm một ly nước lọc được không ạ?',
          start_ms: 11750,
          end_ms: 15100,
        },
        {
          index: 4,
          speaker: '店員',
          text: 'かしこまりました。お会計は六百円になります。',
          meaning_vi:
            'Vâng, tôi hiểu rồi ạ. Tổng hóa đơn của quý khách là 600 yên ạ.',
          start_ms: 15450,
          end_ms: 19200,
        },
      ],
    },
    {
      title: '日本のコンビニ',
      titleVi: 'Cửa hàng tiện lợi ở Nhật Bản',
      jlptLevel: 'N4',
      topic: 'culture',
      contentFormat: 'article',
      wordCount: 68,
      sentences: [
        {
          index: 0,
          speaker: null,
          text: '日本のコンビニは二十四時間営業していて、とても便利です。',
          meaning_vi:
            'Cửa hàng tiện lợi ở Nhật mở cửa 24 giờ và vô cùng tiện lợi.',
          start_ms: 0,
          end_ms: 4300,
        },
        {
          index: 1,
          speaker: null,
          text: 'お弁当やおにぎりだけでなく、温かいコーヒーも買うことができます。',
          meaning_vi:
            'Không chỉ có cơm hộp và cơm nắm, bạn còn có thể mua cả cà phê nóng.',
          start_ms: 4650,
          end_ms: 9300,
        },
        {
          index: 2,
          speaker: null,
          text: '最近では、荷物を送ったり公共料金を払ったりするサービスも人気があります。',
          meaning_vi:
            'Gần đây, các dịch vụ như gửi bưu kiện hay thanh toán hóa đơn điện nước cũng rất được ưa chuộng.',
          start_ms: 9650,
          end_ms: 15100,
        },
        {
          index: 3,
          speaker: null,
          text: '駅の近くや住宅街にたくさんあるため、忙しい学生や会社員がよく利用します。',
          meaning_vi:
            'Vì có rất nhiều cửa hàng ở gần nhà ga và khu dân cư nên sinh viên và nhân viên bận rộn thường xuyên sử dụng.',
          start_ms: 15450,
          end_ms: 21000,
        },
        {
          index: 4,
          speaker: null,
          text: '日本へ旅行する機会があれば、ぜひ季節限定のお菓子を試してみてください。',
          meaning_vi:
            'Nếu có dịp du lịch Nhật Bản, bạn nhất định hãy thử các món bánh kẹo giới hạn theo mùa nhé.',
          start_ms: 21350,
          end_ms: 26800,
        },
      ],
    },
    {
      title: '日本語の勉強習慣について',
      titleVi: 'Lời khuyên về thói quen học tiếng Nhật',
      jlptLevel: 'N3',
      topic: 'daily_life',
      contentFormat: 'dialogue',
      wordCount: 74,
      sentences: [
        {
          index: 0,
          speaker: '健太',
          text: '美咲さん、最近漢字がなかなか覚えられなくて困っているんだ。',
          meaning_vi:
            'Misaki ơi, dạo này mình gặp khó khăn vì mãi không nhớ nổi chữ Kanji.',
          start_ms: 0,
          end_ms: 4400,
        },
        {
          index: 1,
          speaker: '美咲',
          text: '毎日少しずつ復習する習慣をつけると、だんだん読めるようになるよ。',
          meaning_vi:
            'Nếu cậu tạo thói quen ôn lại mỗi ngày một chút, dần dần sẽ đọc được thôi.',
          start_ms: 4750,
          end_ms: 9400,
        },
        {
          index: 2,
          speaker: '健太',
          text: 'やっぱり通学の電車の中で単語帳を確認したほうがいいかな。',
          meaning_vi:
            'Quả nhiên mình nên xem lại sổ từ vựng trên tàu điện lúc đi học nhỉ?',
          start_ms: 9750,
          end_ms: 14100,
        },
        {
          index: 3,
          speaker: '美咲',
          text: 'うん、音声を聞きながら声に出して練習するのもすごく効果的だよ。',
          meaning_vi:
            'Ừ, vừa nghe âm thanh vừa đọc thành tiếng luyện tập cũng cực kỳ hiệu quả đấy.',
          start_ms: 14450,
          end_ms: 19200,
        },
        {
          index: 4,
          speaker: '健太',
          text: 'ありがとう！今日から寝る前に十五分だけシャドーイングをしてみることにするよ。',
          meaning_vi:
            'Cảm ơn cậu! Từ hôm nay mình sẽ quyết định luyện Shadowing 15 phút trước khi đi ngủ.',
          start_ms: 19550,
          end_ms: 24900,
        },
      ],
    },
    {
      title: 'リモートワークの普及',
      titleVi: 'Sự phổ cập của hình thức làm việc từ xa',
      jlptLevel: 'N2',
      topic: 'business',
      contentFormat: 'article',
      wordCount: 76,
      sentences: [
        {
          index: 0,
          speaker: null,
          text: '近年、企業のリモートワーク導入が急速に進んでいる。',
          meaning_vi:
            'Những năm gần đây, việc các doanh nghiệp áp dụng làm việc từ xa đang tiến triển nhanh chóng.',
          start_ms: 0,
          end_ms: 4200,
        },
        {
          index: 1,
          speaker: null,
          text: '在宅勤務によって通勤時間が削減される一方、コミュニケーション不足も課題となっている。',
          meaning_vi:
            'Một mặt làm việc tại nhà giúp cắt giảm thời gian đi lại, mặt khác tình trạng thiếu giao tiếp cũng đang trở thành thách thức.',
          start_ms: 4550,
          end_ms: 10800,
        },
        {
          index: 2,
          speaker: null,
          text: 'そのため、定期的なオンライン会議を設け、業務の進捗を正確に把握する工夫が求められている。',
          meaning_vi:
            'Vì vậy, các doanh nghiệp cần tổ chức họp trực tuyến định kỳ và tìm cách nắm bắt chính xác tiến độ công việc.',
          start_ms: 11150,
          end_ms: 17900,
        },
        {
          index: 3,
          speaker: null,
          text: '今後は働き方の多様化に合わせ、生産性と社員の満足度を両立させる制度の改善が不可欠である。',
          meaning_vi:
            'Trong tương lai, đi đôi với sự đa dạng hóa cách làm việc, việc cải thiện chế độ để dung hòa năng suất và sự hài lòng của nhân viên là không thể thiếu.',
          start_ms: 18250,
          end_ms: 25400,
        },
      ],
    },
  ];

  for (const spec of readingArticlesSpec) {
    const rawContent = spec.sentences.map((s) => s.text).join('\n');
    const existingArticle = await prisma.readingArticle.findFirst({
      where: { title: spec.title },
    });

    if (!existingArticle) {
      await prisma.readingArticle.create({
        data: {
          title: spec.title,
          titleVi: spec.titleVi,
          jlptLevel: spec.jlptLevel,
          topic: spec.topic,
          contentFormat: spec.contentFormat,
          rawContent,
          tokensJson: [],
          sentencesJson: spec.sentences.map((s) => ({
            ...s,
            tokens: [],
          })),
          wordCount: spec.wordCount,
          isPublished: true,
        },
      });
    } else {
      const sameContent = existingArticle.rawContent === rawContent;
      const alreadyEnriched =
        sameContent &&
        Array.isArray(existingArticle.tokensJson) &&
        existingArticle.tokensJson.length > 0;

      await prisma.readingArticle.update({
        where: { id: existingArticle.id },
        data: {
          titleVi: spec.titleVi,
          jlptLevel: spec.jlptLevel,
          topic: spec.topic,
          contentFormat: spec.contentFormat,
          isPublished: true,
          ...(alreadyEnriched
            ? {}
            : {
                rawContent,
                tokensJson: [],
                sentencesJson: spec.sentences.map((s) => ({
                  ...s,
                  tokens: [],
                })),
                wordCount: spec.wordCount,
              }),
        },
      });
    }
  }

  // 8. Sample AI Roleplay Scenarios (N5 & N2)
  const scenarios = [
    {
      slug: 'n5-konbini-checkout',
      titleVi: 'Mua đồ tại cửa hàng tiện lợi (Konbini)',
      descriptionVi:
        'Luyện giao tiếp cơ bản khi thanh toán và nhờ hâm nóng đồ ăn ở Konbini Nhật Bản.',
      jlptLevel: 'N5',
      aiRoleName: 'Nhân viên Konbini',
      systemPromptContext:
        'Bạn là nhân viên cửa hàng tiện lợi tại Tokyo. Nói tiếng Nhật N5 ngắn gọn, thân thiện.',
      starterMessageJp: 'いらっしゃいませ！お弁当を温めますか？',
      starterSuggestionsJson: [
        {
          style: 'basic',
          labelVi: 'Cơ bản / Ngắn gọn',
          textJp: 'はい、お願いします。',
          meaningVi: 'Vâng, nhờ anh/chị hâm giúp ạ.',
        },
        {
          style: 'polite',
          labelVi: 'Lịch sự chuẩn mực',
          textJp: 'はい、温めていただけますか。',
          meaningVi: 'Vâng, anh/chị có thể hâm nóng giúp tôi được không ạ?',
        },
        {
          style: 'natural_followup',
          labelVi: 'Tự nhiên & Mở rộng',
          textJp: 'お願いします。あと、お箸もいただけますか。',
          meaningVi:
            'Nhờ anh/chị nhé. Ngoài ra cho tôi xin thêm đũa được không ạ?',
        },
      ],
    },
    {
      slug: 'n2-project-progress-keigo',
      titleVi: 'Báo cáo tiến độ dự án với Trưởng nhóm (Keigo N2)',
      descriptionVi:
        'Luyện hội thoại công sở bằng kính ngữ chuẩn N2 khi báo cáo tiến độ và xin ý kiến cấp trên.',
      jlptLevel: 'N2',
      aiRoleName: 'Trưởng nhóm dự án (Tanaka)',
      systemPromptContext:
        'Bạn là trưởng nhóm dự án người Nhật. Giao tiếp lịch sự chuẩn môi trường công sở Nhật Bản (N2).',
      starterMessageJp: 'お疲れ様です。今週の進捗はいかがでしょうか。',
      starterSuggestionsJson: [
        {
          style: 'basic',
          labelVi: 'Cơ bản / Ngắn gọn',
          textJp: '順調に進んでいます。',
          meaningVi: 'Công việc đang tiến triển thuận lợi ạ.',
        },
        {
          style: 'polite',
          labelVi: 'Lịch sự / Kính ngữ (Keigo)',
          textJp: 'おかげさまで、現在8割ほど完了いたしました。',
          meaningVi:
            'Nhờ anh/chị hỗ trợ, hiện tại tôi đã hoàn thành khoảng 80% rồi ạ.',
        },
        {
          style: 'natural_followup',
          labelVi: 'Tự nhiên & Mở rộng',
          textJp: '概ね順調ですが、1点ご相談したい件がございます。',
          meaningVi:
            'Nhìn chung khá thuận lợi, nhưng có 1 vấn đề tôi muốn xin ý kiến anh/chị ạ.',
        },
      ],
    },
  ];

  for (const s of scenarios) {
    await prisma.aiScenario.upsert({
      where: { slug: s.slug },
      update: {},
      create: s,
    });
  }

  // 9. Real JLPT Mock Exams are imported privately via `pnpm db:import-exams`
  // from `data/seeds/exams/<level>/*.json` (gitignored). Remove legacy 1-question sample if present.
  await prisma.exam.deleteMany({
    where: {
      slug: null,
      title: 'Đề thi thử mẫu JLPT N2 — Số 01',
    },
  });

  // 10. Daily Quests & Badges
  const quests = [
    {
      code: 'daily_srs_15',
      titleVi: 'Ôn tập 15 thẻ FSRS',
      metricType: 'srs_reviews',
      targetCount: 15,
      rewardXp: 20,
    },
    {
      code: 'daily_reading_1',
      titleVi: 'Hoàn thành 1 bài đọc hiểu thông minh',
      metricType: 'reading',
      targetCount: 1,
      rewardXp: 20,
    },
    {
      code: 'daily_shadowing_180',
      titleVi: 'Luyện Shadowing tối thiểu 3 phút',
      metricType: 'shadowing',
      targetCount: 180,
      rewardXp: 25,
    },
    {
      code: 'daily_ai_3',
      titleVi: 'Hoàn thành 3 lượt hội thoại AI Roleplay',
      metricType: 'ai_turns',
      targetCount: 3,
      rewardXp: 30,
    },
  ];
  for (const q of quests) {
    await prisma.questDefinition.upsert({
      where: { code: q.code },
      update: {},
      create: q,
    });
  }

  const badges = [
    {
      code: 'streak_7',
      titleVi: 'Kiên trì 7 ngày',
      descriptionVi: 'Duy trì chuỗi học liên tiếp 7 ngày.',
      iconKey: 'flame',
      ruleJson: { streak: 7 },
    },
    {
      code: 'shadowing_pro',
      titleVi: 'Bậc thầy Shadowing',
      descriptionVi: 'Hoàn thành 10 phiên luyện nói Shadowing.',
      iconKey: 'mic',
      ruleJson: { shadowingSessions: 10 },
    },
    {
      code: 'jlpt_n2_pass',
      titleVi: 'Chinh phục JLPT N2',
      descriptionVi:
        'Đạt tối thiểu 90/180 và không điểm liệt bài thi thử N2.',
      iconKey: 'award',
      ruleJson: { examLevel: 'N2', passed: true },
    },
  ];
  for (const b of badges) {
    await prisma.badge.upsert({
      where: { code: b.code },
      update: {},
      create: b,
    });
  }

  console.log(
    `✅ Seed completed! Admin: ${admin.email} | Learner: ${learner.email} | Dict: ${dictSamples.length + readingDictSamples.length} | Kanji: ${kanjiSamples.length} | Grammar: ${grammarSamples.length} | Readings: ${readingArticlesSpec.length}`,
  );
}

main()
  .catch((err) => {
    console.error('❌ Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
