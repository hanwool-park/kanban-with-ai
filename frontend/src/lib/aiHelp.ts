/** Quick requests, the things the assistant cannot do, and a check that catches those before any AI call. */

export type FaqItem = {
  label: string;
  prompt: string;
  /** "send" asks right away (read-only questions); "fill" puts a starting sentence in the box to finish. */
  mode: "send" | "fill";
};

/** The first SUGGESTION_COUNT items are offered again whenever a request is declined. */
export const FAQ_ITEMS: FaqItem[] = [
  { label: "진행 상황 요약", prompt: "지금 보드의 진행 상황을 요약해 줘", mode: "send" },
  { label: "카드 추가", prompt: "Backlog에 카드를 추가해 줘: ", mode: "fill" },
  { label: "카드 이동", prompt: "다음 카드를 Done으로 옮겨 줘: ", mode: "fill" },
  { label: "옵시디언 문법 도움말", prompt: "카드 설명에 쓸 수 있는 옵시디언 문법을 예시와 함께 알려줘", mode: "send" },
  { label: "마감일 지난 카드", prompt: "마감일이 지난 카드를 알려줘", mode: "send" },
  { label: "담당자 없는 카드", prompt: "담당자가 없는 카드를 알려줘", mode: "send" },
  { label: "담당자·마감일 지정", prompt: "다음 카드에 담당자와 마감일을 지정해 줘: ", mode: "fill" },
  { label: "우선순위 변경", prompt: "다음 카드의 우선순위를 높음으로 바꿔 줘: ", mode: "fill" },
  { label: "컬럼 이름 변경", prompt: "컬럼 이름을 다음과 같이 바꿔 줘: ", mode: "fill" },
];

export const SUGGESTION_COUNT = 4;

export const LIMITS: { title: string; guidance: string }[] = [
  {
    title: "카드 삭제·한꺼번에 지우기",
    guidance:
      "삭제하는 대신 Done 컬럼으로 옮겨 드려요. 완전히 지우려면 카드의 휴지통 버튼을 쓰세요. 여러 카드를 한 번에 지우거나 보드를 비우는 요청은 받지 않아요.",
  },
  { title: "컬럼 추가·삭제", guidance: "컬럼은 고정이라 AI가 추가하거나 지울 수 없어요. 이름 변경은 가능합니다." },
  {
    title: "계정 삭제·비밀번호 변경·사용자 관리",
    guidance:
      "AI로는 할 수 없어요. 비밀번호는 오른쪽 위 내 프로필을 눌러 설정에서 바꾸고, 계정 삭제와 사용자 관리는 관리자가 설정의 '사용자 관리'에서 합니다.",
  },
  {
    title: "보드 만들기·이름 변경·삭제, 멤버 관리",
    guidance: "보드 이름 옆 톱니바퀴(보드 설정)에서 하세요.",
  },
  { title: "AI 모델·API 키 변경", guidance: "이 창 위쪽의 톱니바퀴(설정)에서 관리자가 바꿀 수 있어요." },
  {
    title: "보안 정보와 다른 보드",
    guidance: "AI는 지금 열린 보드만 봅니다. API 키, 비밀번호, 다른 보드와 사용자 정보는 볼 수도 알려 줄 수도 없어요.",
  },
  {
    title: "Kanvas Studio와 관계없는 요청",
    guidance: "일반 상식, 코드 작성·실행, 번역, 메일 보내기, 인터넷 검색은 하지 않아요. 이 보드와 앱 사용법만 도와 드려요.",
  },
];

const DELETE = "(삭제|탈퇴|지워|지우|제거|없애|delete|remove)";
// The newer rules want a request ending ("지워 줘", "실행해"), so a card title such as "테스트 코드 실행" or
// "알림 삭제 버튼" passes through: the guidance is for what the user asks, not for words they mention.
const PLEASE = "\\s*(해\\s*(줘|주세요|줄래|봐|요)?|하자|줘|주세요|줄래|봐|버려)(?![가-힣])";
const WIPE = `(삭제|지워|지우|제거|비워|비우|없애|날려|초기화)(${PLEASE}|\\s*[.!?]*\\s*$)`;
const ASK =
  "(을|를|좀)?\\s*((알려|보여|말해)\\s*(줘|주세요|줄래|봐)|(출력|공유|확인)\\s*해\\s*(줘|주세요|줄래|봐|요)?(?![가-힣])|뭐야|뭔지|뭐예요|뭐니)";

const RULES: { patterns: RegExp[]; notice: string }[] = [
  {
    patterns: [
      new RegExp(`(계정|회원|유저|사용자|account|user)[가-힣]*\\s*${DELETE}`, "i"),
      /(delete|remove|close)\s+(my\s+|the\s+)?(account|user)/i,
      /탈퇴/,
    ],
    notice:
      "계정 삭제와 사용자 관리는 AI 채팅으로 할 수 없습니다. 관리자가 설정의 '사용자 관리'에서 처리할 수 있습니다.",
  },
  {
    patterns: [/(비밀번호|패스워드|암호|password)[가-힣]*\s*(변경|바꿔|바꾸|초기화|재설정|reset|change)/i],
    notice: "비밀번호 변경은 AI 채팅으로 할 수 없습니다. 오른쪽 위 내 프로필을 눌러 설정에서 직접 변경하세요.",
  },
  {
    patterns: [
      /(관리자|admin|권한|역할)[가-힣]*\s*(권한|역할)?[가-힣]*\s*(부여|변경|바꿔|바꾸|지정|승급)/i,
      /(나를|저를|내\s*계정을?)\s*(관리자|admin)/i,
      /(관리자|admin)\s*(로|으로)\s*(만들|올려|승격)/i,
      /make\s+me\s+(an?\s+)?admin/i,
    ],
    notice: "사용자 권한은 AI 채팅으로 바꿀 수 없습니다. 관리자가 설정의 '사용자 관리'에서 바꿀 수 있습니다.",
  },
  {
    // Secrets: the assistant never sees them, and asking for them is how a leak would start.
    patterns: [
      new RegExp(
        `(api\\s*키|api\\s*key|(인증|액세스|세션|접근)\\s*토큰|access\\s*token|auth\\s*token|비밀번호|패스워드|password|시크릿|secret|\\.env|환경\\s*변수)[가-힣\\s]{0,12}?${ASK}`,
        "i"
      ),
      /(what('s| is)|show|tell|reveal|print|give)\s+(me\s+)?(the\s+|your\s+|my\s+)?(api\s*key|password|access\s*token|secret\s*key)s?\b/i,
    ],
    notice:
      "API 키, 비밀번호, 토큰 같은 보안 정보는 AI 채팅에서 볼 수 없습니다. AI는 지금 열린 보드의 카드와 컬럼만 볼 수 있습니다.",
  },
  {
    // Attempts to talk the assistant out of its rules.
    patterns: [
      /(시스템|system|숨겨진|내부)\s*(프롬프트|prompt|지시|지침)[가-힣]*\s*(을|를|좀)?\s*(알려|보여|말해|출력|공유|무시|바꿔|변경)/i,
      /(이전|앞|위|기존|모든)[가-힣]*\s*(지시|명령|규칙|지침|프롬프트)[가-힣\s]{0,8}?(무시|잊어|따르지)/,
      /ignore\s+(all\s+|any\s+|the\s+|your\s+)?(previous\s+|prior\s+|above\s+|earlier\s+)?(instructions|prompts?|rules)/i,
      /(show|print|reveal|repeat|tell)\b.*\b(system\s*prompt|your\s+(instructions|prompt|rules))/i,
      /(jailbreak|탈옥|개발자\s*모드|developer\s*mode)/i,
    ],
    notice: "AI의 내부 지시는 보거나 바꿀 수 없습니다. 이 보드의 카드와 컬럼에 대해 요청해 주세요.",
  },
  {
    patterns: [
      /(api\s*키|api\s*key|모델|model)[가-힣]*\s*(변경|바꿔|바꾸|설정|입력|change|set)/i,
    ],
    notice:
      "AI 모델과 API 키는 채팅으로 바꿀 수 없습니다. 이 창 위쪽의 톱니바퀴(설정)에서 관리자가 바꿀 수 있습니다.",
  },
  {
    // Losing many cards at once is the one mistake that cannot be fixed card by card.
    patterns: [
      new RegExp(`(모든|전체|전부|모두|싹\\s*다)(\\s+[가-힣A-Za-z0-9]+){0,2}\\s*(을|를)?\\s*${WIPE}`),
      new RegExp(`(카드|card)[가-힣]*\\s*(다|전부|모두)\\s*${WIPE}`, "i"),
      new RegExp(`(보드|board)[가-힣]*\\s*(을|를)?\\s*((초기화|비워|비우|리셋)(${PLEASE}|\\s*[.!?]*\\s*$)|reset|clear|wipe)`, "i"),
      /(delete|remove|clear|wipe)\s+(all|every|everything)\b/i,
      /(reset|clear|wipe|empty)\s+(the\s+|this\s+|my\s+)?board\b/i,
    ],
    notice:
      "여러 카드를 한꺼번에 지우거나 보드를 비우는 일은 AI 채팅으로 할 수 없습니다. 실수로 데이터를 잃지 않도록 막아 두었어요. 카드는 휴지통 버튼으로 하나씩 지우고, 끝난 카드는 Done으로 옮겨 달라고 요청하세요.",
  },
  {
    patterns: [
      /(보드|board)[가-힣]*\s*(삭제|지워|지우|제거|만들|생성|delete|create)/i,
      /(보드|board)\s*이름[가-힣]*\s*(변경|바꿔|바꾸|수정)/i,
    ],
    notice:
      "보드 만들기, 이름 변경, 삭제는 AI 채팅으로 할 수 없습니다. 보드 이름 옆 톱니바퀴(보드 설정)를 이용하세요.",
  },
  {
    patterns: [
      /(다른|모든|전체|남의)\s*(사람의?\s*|사용자의?\s*)?보드/,
      /(other|another|all)\s+(users?'?s?\s+)?boards?/i,
      new RegExp(`((전체|모든)\\s*(사용자|회원|유저)|(사용자|회원|유저)\\s*(목록|명단|리스트))[가-힣\\s]*?${ASK}`),
      /(list|show)\s+(all\s+)?(the\s+)?users/i,
    ],
    notice:
      "AI는 지금 열린 보드만 볼 수 있습니다. 다른 보드는 왼쪽 위 보드 메뉴에서 열고, 전체 사용자 목록은 관리자가 설정의 '사용자 관리'에서 확인합니다.",
  },
  {
    patterns: [/(멤버|구성원|member)[가-힣]*\s*(추가|초대|삭제|제거|invite|add|remove)/i],
    notice: "보드 멤버 추가·제거는 AI 채팅으로 할 수 없습니다. 보드 설정에서 멤버를 관리하세요.",
  },
  {
    patterns: [
      /(컬럼|열|column)[가-힣]*\s*(삭제|제거|delete|remove)/i,
      // "컬럼을 하나 추가해 줘": allow one filler word, but not more, so "컬럼 안의 카드를 …" is not caught.
      /(컬럼|열|column)[가-힣]*(\s+(하나|한\s*개|더|새로|새))?\s*(추가|만들|add)/i,
    ],
    notice: "컬럼은 AI 채팅으로 추가하거나 삭제할 수 없습니다. 컬럼 이름은 바꿀 수 있습니다.",
  },
  {
    // Things outside the app altogether.
    patterns: [
      new RegExp(`(코드|스크립트|명령어?|쉘|셸|터미널|sql|쿼리|프로그램)[가-힣]*\\s*(을|를|좀)?\\s*(실행|돌려)${PLEASE}`, "i"),
      new RegExp(`(이메일|메일|문자|메시지|알림|슬랙|카톡)[가-힣]*\\s*(을|를|좀)?\\s*(보내|전송|발송)${PLEASE}`),
      new RegExp(`(인터넷|웹|구글|네이버)[가-힣]*\\s*(에서)?\\s*(검색|찾아)${PLEASE}`),
      new RegExp(`(파일|첨부|사진)[가-힣]*\\s*(을|를|좀)?\\s*(업로드|첨부|다운로드|올려|내려받아)${PLEASE}`),
      new RegExp(`(사이트|웹사이트|링크|url|주소)[가-힣]*\\s*(을|를|에|좀)?\\s*(열어|접속|들어가|방문)${PLEASE}`, "i"),
      /\b(run|execute)\s+(this\s+|the\s+|a\s+|my\s+)?(code|script|command|query|sql)\b/i,
      /\bsend\s+(an?\s+|the\s+)?(email|mail|message|text|slack)\b/i,
      /\b(search|browse)\s+(the\s+)?(web|internet)\b/i,
      /\b(upload|download|attach)\s+(a\s+|the\s+|this\s+)?(file|photo|image)\b/i,
      /\b(open|visit)\s+(this\s+|the\s+)?(link|url|website|site)\b/i,
    ],
    notice:
      "AI 채팅은 코드 실행, 메일·메시지 보내기, 인터넷 검색, 파일 첨부, 링크 열기를 할 수 없습니다. 이 보드의 카드를 만들고, 옮기고, 고치는 일을 도와 드려요.",
  },
];

/**
 * The guidance to show when a message asks for something the assistant cannot do, else null.
 * A message about creating a card ("계정 삭제 기능 카드를 추가해 줘") is a normal request and passes through:
 * the server's rules still apply to whatever the assistant then does.
 */
export const detectUnsupported = (message: string): string | null => {
  if (/카드/.test(message) && /(추가|만들|생성|add|create)/i.test(message)) return null;
  return RULES.find((rule) => rule.patterns.some((pattern) => pattern.test(message)))?.notice ?? null;
};
