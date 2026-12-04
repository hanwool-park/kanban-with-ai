# Kanvas Studio

팀이 함께 쓰는 칸반 업무 보드입니다 (Kanban + Canvas). 컴퓨터 한 대에 설치하고, 팀원은 같은 네트워크에서 브라우저로 접속합니다.

각자 내려받아 실행하면 데이터가 따로 저장됩니다. 서버 컴퓨터는 한 대만 정하세요.

## 준비물

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) 설치 후 실행 (큰 회사에서는 유료 라이선스가 필요할 수 있습니다)
- [Git](https://git-scm.com/downloads)

## 설치

처음 실행하면 관리자(아이디 `user`)의 새 비밀번호를 묻고, 팀원 가입용 초대 코드를 보여 줍니다.

### Mac

터미널에서 실행합니다.

```bash
git clone https://github.com/hanwool-park/kanvas-studio.git
```

```bash
cd kanvas-studio && ./scripts/start.sh
```

- 팀원 접속 주소: 실행이 끝나면 `http://192.168.x.x:8000` 형태로 표시됩니다.
- 중지: `./scripts/stop.sh`
- 백업: `./scripts/backup.sh`

### Windows

PowerShell 또는 명령 프롬프트에서 실행합니다.

```bat
git clone https://github.com/hanwool-park/kanvas-studio.git
cd kanvas-studio
scripts\start.bat
```

- 팀원 접속 주소: `ipconfig`를 실행해 IPv4 주소를 확인하고 `http://그주소:8000`으로 안내합니다. 방화벽 허용 창이 뜨면 '개인 네트워크'만 허용합니다.
- 중지: `scripts\stop.bat`
- 백업: `scripts\backup.bat`

## 팀원 시작하기

1. 접속 주소를 열고 '계정 만들기'를 누릅니다.
2. 초대 코드, 아이디, 비밀번호(8자 이상)를 입력합니다.
3. 보드 주인이 '보드 설정'에서 아이디로 초대하면 같은 보드를 함께 씁니다.

초대 코드는 서버 컴퓨터의 홈 폴더 `.kanvas-studio/team.env` 파일에 있습니다. 바꾸려면 이 파일을 지우고 다시 `start`를 실행합니다.

## 휴대폰·태블릿에서 쓰기

설치할 것은 없습니다. 같은 와이파이에서 접속 주소를 열고 앱처럼 추가합니다. 앱의 설정(오른쪽 위 내 프로필)에 아래 방법과 접속 주소 QR 코드가 있습니다.

- iPhone·iPad: Safari의 공유 버튼 → 홈 화면에 추가
- Mac: Safari의 파일 메뉴 → Dock에 추가
- Chrome·Edge: 주소창의 설치 아이콘이나 메뉴 → 앱으로 설치

홈 화면에 추가한 앱은 Safari와 로그인 정보를 따로 가져서 처음 한 번 다시 로그인합니다. 이 앱에는 브라우저 버튼이 없어서 앱 위쪽의 뒤로·앞으로 버튼으로 보던 보드와 카드를 오갑니다. 변경 사항은 자동으로 저장되고, 저장 버튼이나 `Ctrl+S`(Mac은 `⌘S`)로 바로 저장할 수도 있습니다. 보드 데이터는 서버 컴퓨터에만 저장됩니다.

## AI 채팅 설정

API 키가 없어도 됩니다. AI 채팅 창 도움말의 '무료 AI로 카드 만들기'에서 프롬프트를 복사해 ChatGPT·Claude·Gemini 무료 버전에 붙여 넣고, 회의 메모나 대화 내용을 함께 보내세요. 돌아온 답을 AI 채팅에 붙여 넣으면 카드가 만들어집니다. 무료 AI에 넣은 내용은 그 회사로 전송되니 회사 기밀과 개인정보는 넣지 마세요.

API 키를 쓰려면 관리자로 로그인해 AI 채팅 창의 톱니바퀴에서 제공자, 모델, API 키를 저장합니다. 키는 GitHub에 올라가지 않고 서버 컴퓨터의 `.kanvas-studio` 폴더에만 저장됩니다. 팀원의 요청도 이 키로 처리되고 비용이 청구됩니다.

## 백업과 복구

`backup`은 `backups/` 폴더에 데이터 파일을 만듭니다. 다른 디스크나 클라우드에도 복사해 두세요. 복구는 앱을 잠시 멈추고 파일을 덮어쓴 뒤 다시 켭니다 (`파일이름`은 실제 백업 파일로 바꿉니다).

```bash
docker stop kanvas-studio
docker cp backups/파일이름.db kanvas-studio:/app/data/kanban.db
docker start kanvas-studio
```

## 업데이트

```bash
git pull
```

그다음 `start` 스크립트를 다시 실행합니다. 데이터는 유지됩니다.

## 주의

- HTTPS가 없습니다. 믿을 수 있는 사내망에서만 쓰고 인터넷에는 공개하지 마세요.
- 서버 컴퓨터가 켜져 있고 Docker가 실행 중일 때만 접속됩니다.
- 회사 업무 데이터를 넣기 전에 회사 보안 정책을 확인하세요. 외부 AI 제공자를 쓰면 보드 내용이 그 제공자에게 전송됩니다.

## 만든 사람

박한울 ([hanwool-park](https://github.com/hanwool-park)). 도움이 되었다면 앱의 설정에서 커피 한 잔으로 응원해 주세요.
