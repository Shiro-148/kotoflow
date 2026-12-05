import type { AiSuggestedReplyDto } from './dto/ai.dto';

export interface CuratedAiScenario {
  code: string;
  title: string;
  descriptionVi: string;
  jlptLevel: 'N5' | 'N4' | 'N3' | 'N2';
  persona: string;
  systemPromptContext: string;
  starterJp: string;
  starterVi: string;
  starterSuggestions: AiSuggestedReplyDto[];
}

export const CURATED_AI_SCENARIOS: readonly CuratedAiScenario[] = [
  {
    code: 'konbini_n5',
    title: 'Mua đồ tại cửa hàng tiện lợi (Konbini)',
    descriptionVi:
      'Luyện giao tiếp JLPT N5 cơ bản khi mua cơm hộp, nhờ hâm nóng và thanh toán tại Konbini Nhật Bản.',
    jlptLevel: 'N5',
    persona: 'Nhân viên Konbini tại Tokyo (thân thiện, nói chậm và rõ ràng)',
    systemPromptContext:
      'Bạn là nhân viên cửa hàng tiện lợi (Konbini) tại Tokyo. Giao tiếp tiếng Nhật trình độ N5 ngắn gọn, thân thiện.',
    starterJp: 'いらっしゃいませ！お弁当を温めますか？',
    starterVi: 'Xin chào quý khách! Quý khách có muốn hâm nóng cơm hộp không ạ?',
    starterSuggestions: [
      {
        tone: 'basic',
        toneLabelVi: 'Cơ bản',
        jp: 'はい、お願いします。',
        reading: 'はい、おねがいします。',
        vi: 'Vâng, nhờ anh/chị ạ.',
      },
      {
        tone: 'polite',
        toneLabelVi: 'Lịch sự',
        jp: 'はい、温めていただけますか。',
        reading: 'はい、あたためていただけますか。',
        vi: 'Vâng, anh/chị hâm nóng giúp tôi được không ạ?',
      },
      {
        tone: 'advanced',
        toneLabelVi: 'Mở rộng',
        jp: 'お願いします。あと、お箸とレジ袋もいただけますか。',
        reading: 'おねがいします。あと、おはしとれじぶくろもいただけますか。',
        vi: 'Nhờ anh/chị hâm giúp ạ. Ngoài ra cho tôi xin thêm đũa và túi ni-lông được không?',
      },
    ],
  },
  {
    code: 'restaurant_n4',
    title: 'Gọi món tại nhà hàng Nhật',
    descriptionVi:
      'Thực hành gọi món, hỏi món gợi ý, điều chỉnh khẩu vị và thanh toán ở mức độ JLPT N4.',
    jlptLevel: 'N4',
    persona: 'Nhân viên phục vụ nhà hàng Nhật tại Osaka (nhiệt tình, lịch sự)',
    systemPromptContext:
      'Bạn là nhân viên phục vụ tại nhà hàng Nhật Bản. Dùng tiếng Nhật trình độ N4 lịch sự, rõ ràng.',
    starterJp: 'いらっしゃいませ！何名様でしょうか？おすすめメニューもございますよ。',
    starterVi:
      'Xin chào quý khách! Quý khách đi mấy người ạ? Quán cũng có thực đơn món đặc biệt gợi ý nữa ạ.',
    starterSuggestions: [
      {
        tone: 'basic',
        toneLabelVi: 'Cơ bản',
        jp: '二人です。メニューを見せてください。',
        reading: 'ふたりです。めにゅーをみせてください。',
        vi: 'Chúng tôi đi 2 người. Cho tôi xem thực đơn nhé.',
      },
      {
        tone: 'polite',
        toneLabelVi: 'Lịch sự',
        jp: '二人です。今日のおすすめは何ですか。',
        reading: 'ふたりです。きょうのおすすめはなんですか。',
        vi: 'Chúng tôi đi 2 người ạ. Món gợi ý hôm nay của quán là gì thế ạ?',
      },
      {
        tone: 'advanced',
        toneLabelVi: 'Mở rộng',
        jp: '二人でお願いします。辛くないおすすめ料理はありますか。',
        reading: 'ふたりでおねがいします。からくないおすすめりょうりはありますか。',
        vi: 'Cho bàn 2 người giúp tôi ạ. Quán có món gợi ý nào không cay không ạ?',
      },
    ],
  },
  {
    code: 'office_n3',
    title: 'Trao đổi công việc tại văn phòng Nhật',
    descriptionVi:
      'Luyện hội thoại JLPT N3 với đồng nghiệp về lịch họp, tài liệu và phối hợp xử lý đầu việc hàng ngày.',
    jlptLevel: 'N3',
    persona: 'Đồng nghiệp Sato tại công ty công nghệ ở Tokyo (gần gũi, lịch sự)',
    systemPromptContext:
      'Bạn là đồng nghiệp người Nhật (Sato) làm việc cùng phòng ban. Dùng tiếng Nhật N3 tự nhiên trong môi trường văn phòng.',
    starterJp: 'おはようございます！今日の午後のミーティングの資料、もう確認しましたか？',
    starterVi:
      'Chào buổi sáng! Bạn đã kiểm tra tài liệu cho cuộc họp chiều nay chưa?',
    starterSuggestions: [
      {
        tone: 'basic',
        toneLabelVi: 'Cơ bản',
        jp: 'おはようございます。はい、確認しました。',
        reading: 'おはようございます。はい、かくにんしました。',
        vi: 'Chào buổi sáng. Vâng, tôi đã kiểm tra rồi ạ.',
      },
      {
        tone: 'polite',
        toneLabelVi: 'Lịch sự',
        jp: 'おはようございます。今確認しているところですが、あと10分ほどで終わります。',
        reading:
          'おはようございます。いまかくにんしているところですが、あとじゅっぷんほどでおわります。',
        vi: 'Chào buổi sáng. Tôi đang xem đây ạ, khoảng 10 phút nữa sẽ xong.',
      },
      {
        tone: 'advanced',
        toneLabelVi: 'Mở rộng',
        jp: 'おはようございます。一通り目を通しましたが、3ページ目の数値について少し相談したいです。',
        reading:
          'おはようございます。ひととおりめをとおしましたが、さんぺーじめのすうちについてすこしそうだんしたいです。',
        vi: 'Chào buổi sáng. Tôi đã xem qua một lượt rồi, nhưng muốn trao đổi chút về số liệu ở trang 3 ạ.',
      },
    ],
  },
  {
    code: 'keigo_report_n2',
    title: 'Báo cáo tiến độ dự án bằng Kính ngữ (Keigo N2)',
    descriptionVi:
      'Luyện hội thoại công sở bằng kính ngữ chuẩn N2 khi báo cáo tiến độ (Horenso) và xin ý kiến cấp trên.',
    jlptLevel: 'N2',
    persona: 'Trưởng nhóm dự án Tanaka (chuyên nghiệp, dùng kính ngữ chuẩn công sở)',
    systemPromptContext:
      'Bạn là trưởng nhóm dự án người Nhật (Tanaka). Giao tiếp chuyên nghiệp, dùng kính ngữ chuẩn công sở JLPT N2.',
    starterJp: 'お疲れ様です。今週のプロジェクトの進捗はいかがでしょうか。',
    starterVi:
      'Cảm ơn bạn đã vất vả. Tiến độ dự án tuần này của bạn thế nào rồi?',
    starterSuggestions: [
      {
        tone: 'basic',
        toneLabelVi: 'Cơ bản',
        jp: 'お疲れ様です。予定通り進んでいます。',
        reading: 'おつかれさまです。よていどおりすすんでいます。',
        vi: 'Chào anh/chị ạ. Công việc đang tiến triển đúng kế hoạch ạ.',
      },
      {
        tone: 'polite',
        toneLabelVi: 'Lịch sự',
        jp: 'お疲れ様です。おかげさまで、現在8割ほど完了いたしました。',
        reading:
          'おつかれさまです。おかげさまで、げんざいはちわりほどかんりょういたしました。',
        vi: 'Chào anh/chị ạ. Nhờ anh/chị hỗ trợ, hiện tại tôi đã hoàn thành khoảng 80% rồi ạ.',
      },
      {
        tone: 'advanced',
        toneLabelVi: 'Mở rộng',
        jp: 'お疲れ様です。概ね順調でございますが、仕様について1点ご相談させていただきたい件がございます。',
        reading:
          'おつかれさまです。おおむねじゅんちょうでございますが、しようについていってんごそうだんさせていただきたいけんがございます。',
        vi: 'Chào anh/chị ạ. Nhìn chung tiến độ khá thuận lợi, nhưng có 1 điểm về đặc tả tôi muốn xin ý kiến anh/chị ạ.',
      },
    ],
  },
  {
    code: 'it_interview_n2',
    title: 'Phỏng vấn kỹ sư IT tại công ty Nhật (N2)',
    descriptionVi:
      'Luyện trả lời phỏng vấn tiếng Nhật thương mại N2 về kinh nghiệm dự án, điểm mạnh kỹ thuật và mục tiêu nghề nghiệp.',
    jlptLevel: 'N2',
    persona: 'Nhà tuyển dụng kỹ thuật Yamamoto (chuyên nghiệp, lịch sự, đặt câu hỏi sâu)',
    systemPromptContext:
      'Bạn là người phỏng vấn kỹ thuật (Yamamoto) tại công ty IT Nhật Bản. Dùng tiếng Nhật thương mại trình độ N2.',
    starterJp:
      '本日はお時間をいただきありがとうございます。まずは簡単に自己紹介をお願いできますでしょうか。',
    starterVi:
      'Cảm ơn bạn đã dành thời gian hôm nay. Trước hết, bạn có thể giới thiệu ngắn gọn về bản thân được không ạ?',
    starterSuggestions: [
      {
        tone: 'basic',
        toneLabelVi: 'Cơ bản',
        jp: '本日はありがとうございます。バックエンド開発を勉強しています。',
        reading: 'ほんじつはありがとうございます。ばっくえんどかいはつをべんきょうしています。',
        vi: 'Cảm ơn quý công ty hôm nay ạ. Tôi đang học và làm về phát triển backend ạ.',
      },
      {
        tone: 'polite',
        toneLabelVi: 'Lịch sự',
        jp: '本日は貴重なお時間をいただき感謝いたします。Webアプリケーション開発を中心に学んでまいりました。',
        reading:
          'ほんじつはきちょうなおじかんをいただきかんしゃいたします。うぇぶあぷりけーしょんかいはつをちゅうしんにまなんでまいりました。',
        vi: 'Tôi xin cảm ơn quý công ty đã dành thời gian quý báu hôm nay. Tôi chủ yếu tập trung học và phát triển ứng dụng Web ạ.',
      },
      {
        tone: 'advanced',
        toneLabelVi: 'Mở rộng',
        jp: '本日はこのような機会をいただき誠にありがとうございます。これまでTypeScriptとPythonを用いたWeb開発に携わり、特に性能改善に注力してまいりました。',
        reading:
          'ほんじつはこのようないきかいをいただきまことにありがとうございます。これまでたいぷすくりぷととぱいそんをもちいたうぇぶかいはつにたずさわり、とくにせいのうかいぜんにちゅうりょくしてまいりました。',
        vi: 'Tôi xin chân thành cảm ơn quý công ty đã trao cơ hội này. Từ trước đến nay tôi tham gia phát triển Web bằng TypeScript và Python, đặc biệt chú trọng tối ưu hiệu năng ạ.',
      },
    ],
  },
];

export const CURATED_SCENARIO_BY_CODE = new Map<string, CuratedAiScenario>(
  CURATED_AI_SCENARIOS.map((s) => [s.code, s]),
);
